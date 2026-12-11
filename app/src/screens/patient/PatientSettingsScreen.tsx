import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";
import * as Location from "expo-location";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { ArrowLeft, Info, Lock, MapPin, Navigation, ShieldCheck } from "lucide-react-native";
import {
  AuthUser,
  fetchNotificationPrefs,
  fetchPrivacyDeleteRequests,
  NotificationPrefs,
  PrivacyDeleteRequestItem,
  requestPrivacyDelete,
  updateNotificationPrefs,
  updatePatientProfile,
  upsertPatientHomeLocation,
} from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import { TextSizeSetting } from "../../storage/localState";
import { theme, useTextScale } from "../../theme";

const COLORS = {
  heroStart: "#3F1FA8",
  heroEnd: "#6D42E8",
  btnEnd: "#5B33D6",
  pageBg: "#F4F1FF",
  lightPurple: "#EDE7FF",
  text: "#1E1540",
  textSecondary: "#5B5478",
  confirmedText: "#14693A",
  confirmedBg: "#E6F6EC",
  urgent: "#B3261E",
  dangerBorder: "#F5C2C7",
  cardBg: "#FFFFFF",
  divider: "#EFEAF8",
  border: "#D8D2EC",
};

const FONT_FAMILY = Platform.select({
  web: "'Plus Jakarta Sans', 'Google Sans Flex', 'Google Sans', 'Roboto Flex', 'Segoe UI', Arial, sans-serif",
  default: theme.typography.fontFamily,
});

const CARD_SHADOW = {
  shadowColor: "#3F1FA8",
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.08,
  shadowRadius: 16,
  elevation: 3,
} as const;

export default function PatientSettingsScreen({
  token,
  user,
  lang = "en",
  topInset = 0,
  onChangeLang,
  textSize = "default",
  onChangeTextSize,
  appLockEnabled = false,
  onChangeAppLock,
  onBack,
}: {
  token: string;
  user: AuthUser;
  lang?: AppLang;
  topInset?: number;
  onChangeLang?: (l: AppLang) => void;
  textSize?: TextSizeSetting;
  onChangeTextSize?: (sz: TextSizeSetting) => void;
  appLockEnabled?: boolean;
  onChangeAppLock?: (enabled: boolean) => void;
  onBack: () => void;
}) {
  const { s } = useTextScale();
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs | null>(null);
  const [deleteReqs, setDeleteReqs] = useState<PrivacyDeleteRequestItem[]>([]);
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingPrefKey, setSavingPrefKey] = useState<string | null>(null);
  const [confirmDeleteReq, setConfirmDeleteReq] = useState(false);
  const [sendingDeleteReq, setSendingDeleteReq] = useState(false);
  const [error, setError] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });

  const homeLocKey = `vq_patient_home_location_${user.id}`;
  const [homeLat, setHomeLat] = useState<number | null>(null);
  const [homeLng, setHomeLng] = useState<number | null>(null);
  const [homeLabel, setHomeLabel] = useState("Home");
  const [gettingLocation, setGettingLocation] = useState(false);
  const [savingHomeLoc, setSavingHomeLoc] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [prefs, delList, hasHw, enrolled] = await Promise.all([
          fetchNotificationPrefs(token),
          fetchPrivacyDeleteRequests(token).catch(() => []),
          LocalAuthentication.hasHardwareAsync().catch(() => false),
          LocalAuthentication.isEnrolledAsync().catch(() => false),
        ]);
        setNotifPrefs(prefs);
        setDeleteReqs(delList);
        setBiometricAvailable(Boolean(hasHw && enrolled));
        const savedLoc = await AsyncStorage.getItem(homeLocKey).catch(() => null);
        if (savedLoc) {
          try {
            const parsed = JSON.parse(savedLoc);
            if (typeof parsed?.home_lat === "number" && typeof parsed?.home_lng === "number") {
              setHomeLat(parsed.home_lat);
              setHomeLng(parsed.home_lng);
              if (parsed.label) setHomeLabel(parsed.label);
            }
          } catch {}
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load settings");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [homeLocKey, token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(""), 2500);
  }

  async function handleUseCurrentLocation() {
    if (gettingLocation) return;
    setError("");
    const existing = await Location.getForegroundPermissionsAsync();
    if (existing.status !== "granted") {
      const agreed = await new Promise<boolean>((resolve) => {
        Alert.alert(
          getStr(lang, "locationPermissionTitle"),
          getStr(lang, "locationPermissionBody"),
          [
            { text: getStr(lang, "cancel"), style: "cancel", onPress: () => resolve(false) },
            { text: "Continue", onPress: () => resolve(true) },
          ]
        );
      });
      if (!agreed) return;
      const req = await Location.requestForegroundPermissionsAsync();
      if (req.status !== "granted") {
        setError("Allow location for VivoQuest in your phone settings.");
        return;
      }
    }
    setGettingLocation(true);
    try {
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setHomeLat(pos.coords.latitude);
      setHomeLng(pos.coords.longitude);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not read current location");
    } finally {
      setGettingLocation(false);
    }
  }

  async function handleSaveHomeLocation() {
    if (savingHomeLoc || homeLat === null || homeLng === null) return;
    setSavingHomeLoc(true);
    setError("");
    try {
      const label = homeLabel.trim() || "Home";
      const res = await upsertPatientHomeLocation(token, {
        home_lat: homeLat,
        home_lng: homeLng,
        label,
      });
      await AsyncStorage.setItem(homeLocKey, JSON.stringify(res));
      showToast(getStr(lang, "homePinSaved"));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not save home location");
    } finally {
      setSavingHomeLoc(false);
    }
  }

  async function handleSelectLanguage(newLang: AppLang) {
    onChangeLang?.(newLang);
    try {
      await updatePatientProfile(token, { preferred_language: newLang });
      showToast(getStr(newLang, "savedToast"));
    } catch {
      // Local change still applies immediately
    }
  }

  async function handleToggleNotifPref(
    key: "medicine_reminders" | "visit_updates" | "alerts" | "daily_checkin_reminder",
    val: boolean
  ) {
    if (!notifPrefs || savingPrefKey) return;
    const prev = notifPrefs;
    setNotifPrefs({ ...notifPrefs, [key]: val });
    setSavingPrefKey(key);
    setError("");
    try {
      const updated = await updateNotificationPrefs(token, { [key]: val });
      setNotifPrefs(updated);
      showToast(getStr(lang, "savedToast"));
    } catch (e: unknown) {
      setNotifPrefs(prev);
      setError(e instanceof Error ? e.message : "Could not update preference");
    } finally {
      setSavingPrefKey(null);
    }
  }

  async function handleRequestDelete() {
    if (sendingDeleteReq) return;
    setSendingDeleteReq(true);
    setError("");
    try {
      const created = await requestPrivacyDelete(token, "Patient requested account and data deletion");
      setDeleteReqs((prev) => [created, ...prev]);
      setConfirmDeleteReq(false);
      showToast("Deletion request sent to VivoQuest.");
    } catch (e: unknown) {
      setConfirmDeleteReq(false);
      setError(e instanceof Error ? e.message : "Could not submit request");
    } finally {
      setSendingDeleteReq(false);
    }
  }

  const latestDeleteReq = deleteReqs[0] || null;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.pageBg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {/* Purple Gradient Header */}
        <View
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width !== heroSize.width || height !== heroSize.height) {
              setHeroSize({ width, height });
            }
          }}
          style={{
            borderBottomLeftRadius: 36,
            borderBottomRightRadius: 36,
            overflow: "hidden",
            paddingTop: topInset + 12,
            paddingBottom: 20,
            paddingHorizontal: 16,
            backgroundColor: COLORS.heroStart,
          }}
        >
          {heroSize.width > 0 && heroSize.height > 0 ? (
            <Svg width={heroSize.width} height={heroSize.height} style={{ position: "absolute", top: 0, left: 0 }}>
              <Defs>
                <LinearGradient id="settingsHeroGrad" x1="0.15" y1="0" x2="0.85" y2="1">
                  <Stop offset="0" stopColor={COLORS.heroStart} />
                  <Stop offset="1" stopColor={COLORS.heroEnd} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={heroSize.width} height={heroSize.height} fill="url(#settingsHeroGrad)" />
            </Svg>
          ) : null}

          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <TouchableOpacity
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                backgroundColor: "rgba(255,255,255,0.16)",
                borderWidth: 1,
                borderColor: "rgba(255,255,255,0.18)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ArrowLeft size={20} color="#FFFFFF" strokeWidth={2.2} />
            </TouchableOpacity>
            <Text
              style={{
                fontFamily: FONT_FAMILY,
                fontSize: 22,
                fontWeight: "800",
                color: "#FFFFFF",
                letterSpacing: -0.3,
              }}
            >
              {getStr(lang, "settingsTitle")}
            </Text>
          </View>
        </View>

        {/* Body */}
        <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 14 }}>
          {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
          {toastMsg ? (
            <View style={{ backgroundColor: COLORS.confirmedBg, borderRadius: 16, padding: 12 }}>
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "700", color: COLORS.confirmedText }}>
                {toastMsg}
              </Text>
            </View>
          ) : null}

          {loading ? (
            <LoadingState count={4} />
          ) : (
            <>
              {/* 1. HOME LOCATION */}
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(16), fontWeight: "800", color: COLORS.text }}>
                {getStr(lang, "homeLocation")}
              </Text>
              <View
                style={{
                  backgroundColor: COLORS.cardBg,
                  borderRadius: 24,
                  padding: 16,
                  gap: 12,
                  ...CARD_SHADOW,
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(13.5), color: COLORS.textSecondary, lineHeight: 19 }}>
                  {getStr(lang, "locationPermissionBody")}
                </Text>

                {homeLat !== null && homeLng !== null ? (
                  <View
                    style={{
                      backgroundColor: COLORS.lightPurple,
                      borderRadius: 14,
                      padding: 12,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <MapPin size={18} color={COLORS.btnEnd} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14.5), fontWeight: "700", color: COLORS.text }}>
                        {homeLabel || "Home"}
                      </Text>
                      <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(12.5), color: COLORS.textSecondary, marginTop: 2 }}>
                        {homeLat.toFixed(5)}, {homeLng.toFixed(5)}
                      </Text>
                    </View>
                  </View>
                ) : null}

                <TouchableOpacity
                  disabled={gettingLocation}
                  onPress={handleUseCurrentLocation}
                  accessibilityRole="button"
                  accessibilityLabel={getStr(lang, "useCurrentLocation")}
                  style={{
                    minHeight: 48,
                    borderRadius: 20,
                    borderWidth: 1.5,
                    borderColor: COLORS.border,
                    backgroundColor: COLORS.cardBg,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    opacity: gettingLocation ? 0.65 : 1,
                  }}
                >
                  {gettingLocation ? (
                    <ActivityIndicator size="small" color={COLORS.btnEnd} />
                  ) : (
                    <Navigation size={16} color={COLORS.btnEnd} />
                  )}
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14.5), fontWeight: "700", color: COLORS.btnEnd }}>
                    {getStr(lang, "useCurrentLocation")}
                  </Text>
                </TouchableOpacity>

                <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(13.5), fontWeight: "700", color: COLORS.text }}>
                  {getStr(lang, "homePinLabel")}
                </Text>
                <TextInput
                  value={homeLabel}
                  onChangeText={setHomeLabel}
                  placeholder="Home"
                  style={{
                    minHeight: 48,
                    borderWidth: 1,
                    borderColor: COLORS.border,
                    borderRadius: 16,
                    paddingHorizontal: 14,
                    fontSize: s(15),
                    backgroundColor: "#FFFFFF",
                    color: COLORS.text,
                  }}
                />

                <TouchableOpacity
                  disabled={savingHomeLoc || homeLat === null || homeLng === null}
                  onPress={handleSaveHomeLocation}
                  accessibilityRole="button"
                  accessibilityLabel={getStr(lang, "saveHomePin")}
                  style={{
                    minHeight: 48,
                    borderRadius: 24,
                    backgroundColor: homeLat === null || homeLng === null ? "#C7B8F5" : COLORS.heroEnd,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                >
                  {savingHomeLoc ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14.5), fontWeight: "700", color: "#FFFFFF" }}>
                    {getStr(lang, "saveHomePin")}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* 2. LANGUAGE */}
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(16), fontWeight: "800", color: COLORS.text }}>
                {getStr(lang, "languageSection")}
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {(
                  [
                    { key: "en", label: "English" },
                    { key: "hi", label: "हिंदी" },
                    { key: "mr", label: "मराठी" },
                  ] as Array<{ key: AppLang; label: string }>
                ).map((opt) => {
                  const active = lang === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      accessibilityRole="button"
                      accessibilityLabel={`Language ${opt.label}`}
                      onPress={() => handleSelectLanguage(opt.key)}
                      style={{
                        flex: 1,
                        minHeight: 46,
                        borderRadius: 20,
                        backgroundColor: active ? COLORS.heroEnd : COLORS.cardBg,
                        alignItems: "center",
                        justifyContent: "center",
                        ...CARD_SHADOW,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: FONT_FAMILY,
                          fontSize: s(14.5),
                          fontWeight: "700",
                          color: active ? "#FFFFFF" : COLORS.text,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 3. TEXT SIZE */}
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(16), fontWeight: "800", color: COLORS.text }}>
                {getStr(lang, "textSizeSection")}
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {(
                  [
                    { key: "default", label: getStr(lang, "textDefault") },
                    { key: "large", label: getStr(lang, "textLarge") },
                    { key: "xlarge", label: getStr(lang, "textExtraLarge") },
                  ] as Array<{ key: TextSizeSetting; label: string }>
                ).map((opt) => {
                  const active = textSize === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      accessibilityRole="button"
                      accessibilityLabel={`Text size ${opt.label}`}
                      onPress={() => onChangeTextSize?.(opt.key)}
                      style={{
                        flex: 1,
                        minHeight: 46,
                        paddingHorizontal: 6,
                        borderRadius: 20,
                        backgroundColor: active ? COLORS.heroEnd : COLORS.cardBg,
                        alignItems: "center",
                        justifyContent: "center",
                        ...CARD_SHADOW,
                      }}
                    >
                      <Text
                        numberOfLines={2}
                        style={{
                          fontFamily: FONT_FAMILY,
                          fontSize: s(14),
                          fontWeight: "700",
                          textAlign: "center",
                          color: active ? "#FFFFFF" : COLORS.text,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 4. PRIVACY AND SECURITY */}
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(16), fontWeight: "800", color: COLORS.text }}>
                {getStr(lang, "privacySection")}
              </Text>
              <View
                style={{
                  backgroundColor: COLORS.cardBg,
                  borderRadius: 24,
                  padding: 16,
                  gap: 12,
                  ...CARD_SHADOW,
                }}
              >
                {biometricAvailable && onChangeAppLock ? (
                  <View
                    style={{
                      minHeight: 46,
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      paddingBottom: 10,
                      borderBottomWidth: 1,
                      borderBottomColor: COLORS.divider,
                    }}
                  >
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(15), fontWeight: "700", color: COLORS.text, flex: 1 }}>
                      {getStr(lang, "appLock")}
                    </Text>
                    <Switch
                      accessibilityLabel={getStr(lang, "appLock")}
                      value={appLockEnabled}
                      onValueChange={onChangeAppLock}
                      trackColor={{ false: COLORS.border, true: COLORS.heroEnd }}
                    />
                  </View>
                ) : null}

                <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14.5), fontWeight: "700", color: COLORS.text }}>
                  Notifications
                </Text>
                {notifPrefs ? (
                  <>
                    {(
                      [
                        { key: "medicine_reminders", label: "Medicine reminders" },
                        { key: "visit_updates", label: "Visit updates" },
                        { key: "alerts", label: "Health alerts" },
                        { key: "daily_checkin_reminder", label: "Daily check-in reminder" },
                      ] as const
                    ).map((item) => (
                      <View
                        key={item.key}
                        style={{
                          minHeight: 44,
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14.5), color: COLORS.text, flex: 1 }}>
                          {item.label}
                        </Text>
                        <Switch
                          accessibilityLabel={item.label}
                          disabled={savingPrefKey === item.key}
                          value={notifPrefs[item.key] ?? true}
                          onValueChange={(v) => handleToggleNotifPref(item.key, v)}
                          trackColor={{ false: COLORS.border, true: COLORS.heroEnd }}
                        />
                      </View>
                    ))}
                    <View
                      style={{
                        minHeight: 44,
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        paddingTop: 6,
                        borderTopWidth: 1,
                        borderTopColor: COLORS.divider,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                        <Lock size={17} color={COLORS.btnEnd} />
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14.5), fontWeight: "700", color: COLORS.text }}>
                          Urgent health alerts
                        </Text>
                      </View>
                      <View
                        style={{
                          backgroundColor: COLORS.confirmedBg,
                          borderRadius: 999,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                        }}
                      >
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, fontWeight: "700", color: COLORS.confirmedText }}>
                          {getStr(lang, "urgentAlertsAlwaysOn")}
                        </Text>
                      </View>
                    </View>
                  </>
                ) : null}
              </View>

              {/* 5. MY DATA */}
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(16), fontWeight: "800", color: COLORS.text }}>
                My data
              </Text>
              <View
                style={{
                  backgroundColor: COLORS.cardBg,
                  borderRadius: 24,
                  padding: 16,
                  gap: 12,
                  ...CARD_SHADOW,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                  <ShieldCheck size={18} color={COLORS.btnEnd} style={{ marginTop: 2 }} />
                  <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: s(13.5), color: COLORS.textSecondary, lineHeight: 20 }}>
                    Only your assigned care team (doctor, nurse, and VivoQuest) can view your clinical records. Family members see only what you explicitly share.
                  </Text>
                </View>

                {latestDeleteReq ? (
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14), fontWeight: "700", color: theme.colors.warningText }}>
                    Deletion request #{latestDeleteReq.id}: {latestDeleteReq.status} (pending VivoQuest review)
                  </Text>
                ) : null}

                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Request account and data deletion"
                  disabled={sendingDeleteReq}
                  onPress={() => setConfirmDeleteReq(true)}
                  style={{
                    minHeight: 48,
                    borderRadius: 20,
                    borderWidth: 1.5,
                    borderColor: COLORS.dangerBorder,
                    backgroundColor: COLORS.cardBg,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 14,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14.5), fontWeight: "700", color: COLORS.urgent }}>
                    Request account and data deletion
                  </Text>
                </TouchableOpacity>
              </View>

              {/* 6. ABOUT VIVOQUEST */}
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(16), fontWeight: "800", color: COLORS.text }}>
                About VivoQuest
              </Text>
              <View
                style={{
                  backgroundColor: COLORS.cardBg,
                  borderRadius: 24,
                  padding: 16,
                  ...CARD_SHADOW,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                  <Info size={18} color={COLORS.btnEnd} strokeWidth={2.2} style={{ marginTop: 2 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(15), fontWeight: "700", color: COLORS.text }}>
                      VivoQuest Home Care App
                    </Text>
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(13.5), color: COLORS.textSecondary, marginTop: 4, lineHeight: 20 }}>
                      Follow your doctor&apos;s instructions. Contact the hospital directly if you feel worse or need urgent medical help.
                    </Text>
                  </View>
                </View>
              </View>
            </>
          )}
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={confirmDeleteReq}
        title="Request account and data deletion?"
        message="An administrator will review your request before any data is removed. Nothing is deleted immediately."
        confirmLabel="Send request"
        danger
        busy={sendingDeleteReq}
        onConfirm={handleRequestDelete}
        onCancel={() => setConfirmDeleteReq(false)}
      />
    </View>
  );
}
