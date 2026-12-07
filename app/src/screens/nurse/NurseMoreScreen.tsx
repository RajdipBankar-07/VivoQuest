import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import {
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Pencil,
  Phone,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Users,
} from "lucide-react-native";
import {
  AuthUser,
  confirmNursePhoneConsent,
  fetchNursePatients,
  fetchNurseProfile,
  NursePatient,
  patchNurseProfile,
} from "../../api";
import { getInitials, NurseSyncPill } from "../../components/nurse/NurseSyncPill";
import { IncomingCoverRequestsCard } from "../../components/nurse/IncomingCoverRequestsCard";
import { AppLang, getNurseStr } from "../../i18n";
import { TextSizeSetting } from "../../storage/localState";
import { getTotalPendingUploadCount } from "../../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../../theme";
import NurseLeaveScreen from "./NurseLeaveScreen";
import NurseSyncScreen from "./NurseSyncScreen";
import { isValidIndianMobile } from "./NurseWorkPhoneGateScreen";

type MoreSub = "menu" | "settings" | "sync" | "privacy" | "leave";

export default function NurseMoreScreen({
  token,
  user,
  lang,
  textSize,
  appLockEnabled,
  onChangeLang,
  onChangeTextSize,
  onToggleAppLock,
  onOpenPatientsTab,
  onOpenNurseChat,
  onProfileUpdated,
  onLogout,
}: {
  token: string;
  user: AuthUser;
  lang: AppLang;
  textSize: TextSizeSetting;
  appLockEnabled: boolean;
  onChangeLang: (l: AppLang) => void;
  onChangeTextSize: (s: TextSizeSetting) => void;
  onToggleAppLock: (enabled: boolean) => void;
  onOpenPatientsTab: () => void;
  onOpenNurseChat?: (
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) => Promise<void> | void;
  onProfileUpdated?: (phone: string) => void;
  onLogout: () => void;
}) {
  const [sub, setSub] = useState<MoreSub>("menu");
  const [hasBiometrics, setHasBiometrics] = useState(false);
  const [visitNotifs, setVisitNotifs] = useState(true);
  const [scheduleReminders, setScheduleReminders] = useState(true);
  const [patientsWithPhones, setPatientsWithPhones] = useState<NursePatient[]>([]);
  const [workPhone, setWorkPhone] = useState("");
  const [savedWorkPhone, setSavedWorkPhone] = useState<string | null>(null);
  const [savingContact, setSavingContact] = useState(false);
  const [contactMsg, setContactMsg] = useState("");
  const [contactErr, setContactErr] = useState("");

  useEffect(() => {
    Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ])
      .then(([hw, enrolled]) => setHasBiometrics(Boolean(hw && enrolled)))
      .catch(() => setHasBiometrics(false));

    fetchNursePatients(token)
      .then((list) => setPatientsWithPhones(list.filter((p) => Boolean(p.phone))))
      .catch(() => {});

    fetchNurseProfile(token)
      .then((prof) => {
        setWorkPhone(prof.work_phone || "");
        setSavedWorkPhone(prof.work_phone || null);
      })
      .catch(() => {});
  }, [token]);

  async function handleSaveContact() {
    if (savingContact) return;
    if (!isValidIndianMobile(workPhone)) {
      setContactErr(getNurseStr(lang, "workPhoneRequiredError"));
      setContactMsg("");
      return;
    }
    setSavingContact(true);
    setContactMsg("");
    setContactErr("");
    try {
      const updated = await patchNurseProfile(token, {
        work_phone: workPhone.trim(),
      });
      await confirmNursePhoneConsent(token);
      const normalized = updated.work_phone || workPhone.trim();
      setWorkPhone(normalized);
      setSavedWorkPhone(normalized);
      setContactMsg(getNurseStr(lang, "savedToast"));
      onProfileUpdated?.(normalized);
    } catch (e: unknown) {
      setContactErr(e instanceof Error ? e.message : getNurseStr(lang, "workPhoneRequiredError"));
    } finally {
      setSavingContact(false);
    }
  }

  async function confirmSignOut() {
    const pendingCount = await getTotalPendingUploadCount();
    if (pendingCount > 0) {
      Alert.alert(
        getNurseStr(lang, "signOut"),
        getNurseStr(lang, "logoutQueueWarning", { count: pendingCount }),
        [
          { text: getNurseStr(lang, "staySignedIn"), style: "cancel" },
          { text: getNurseStr(lang, "signOutAnyway"), style: "destructive", onPress: onLogout },
        ]
      );
      return;
    }
    Alert.alert("Sign out?", "Any unsaved drafts on this device will stay saved until your visits are completed.", [
      { text: "Cancel", style: "cancel" },
      { text: getNurseStr(lang, "signOut"), style: "destructive", onPress: onLogout },
    ]);
  }

  if (sub === "sync") {
    return <NurseSyncScreen token={token} lang={lang} onBack={() => setSub("menu")} />;
  }

  if (sub === "leave") {
    return (
      <NurseLeaveScreen
        token={token}
        userId={user.id}
        lang={lang}
        onBack={() => setSub("menu")}
      />
    );
  }

  if (sub === "privacy") {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      >
        <NurseSyncPill lang={lang} token={token} />
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 16 }}>
          <TouchableOpacity
            onPress={() => setSub("menu")}
            accessibilityLabel="Back"
            style={{
              width: 48,
              height: 48,
              borderRadius: 16,
              backgroundColor: nurseTheme.colors.surface,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ChevronLeft size={22} color={nurseTheme.colors.ink} />
          </TouchableOpacity>
          <Text
            style={{
              flex: 1,
              textAlign: "center",
              marginRight: 48,
              fontSize: 19,
              fontWeight: "700",
              color: nurseTheme.colors.ink,
            }}
          >
            Help, privacy and security
          </Text>
        </View>

        <Text style={{ fontSize: 18, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 8 }}>
          Privacy and data
        </Text>
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 16,
            marginBottom: 18,
            gap: 10,
            ...nurseTheme.shadow.card,
          }}
        >
          <Text style={{ fontSize: 16, color: nurseTheme.colors.ink, lineHeight: 23 }}>
            • You see a patient only while active visits remain for that patient.
          </Text>
          <Text style={{ fontSize: 16, color: nurseTheme.colors.ink, lineHeight: 23 }}>
            • Local copies and drafts are wiped automatically when all visits for a patient are done.
          </Text>
          <Text style={{ fontSize: 16, color: nurseTheme.colors.ink, lineHeight: 23 }}>
            • You never see doctor-only private notes.
          </Text>
        </View>

        <Text style={{ fontSize: 18, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 8 }}>
          Help &amp; contacts
        </Text>
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 16,
            gap: 10,
            ...nurseTheme.shadow.card,
          }}
        >
          <Text style={{ fontSize: 16, color: nurseTheme.colors.ink }}>
            Signed-in account: {user.email}
          </Text>
          {patientsWithPhones.length > 0 ? (
            patientsWithPhones.map((p) => (
              <View
                key={p.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingTop: 8,
                  borderTopWidth: 1,
                  borderTopColor: nurseTheme.colors.line,
                }}
              >
                <Phone size={16} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 16, color: nurseTheme.colors.ink }}>
                  {p.name}: {p.phone}
                </Text>
              </View>
            ))
          ) : (
            <Text style={{ fontSize: 15, color: nurseTheme.colors.muted }}>
              No patient phone contacts available right now.
            </Text>
          )}
        </View>
      </ScrollView>
    );
  }

  if (sub === "settings") {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      >
        <NurseSyncPill lang={lang} token={token} />
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 16 }}>
          <TouchableOpacity
            onPress={() => setSub("menu")}
            accessibilityLabel="Back"
            style={{
              width: 48,
              height: 48,
              borderRadius: 16,
              backgroundColor: nurseTheme.colors.surface,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ChevronLeft size={22} color={nurseTheme.colors.ink} />
          </TouchableOpacity>
          <Text
            style={{
              flex: 1,
              textAlign: "center",
              marginRight: 48,
              fontSize: 19,
              fontWeight: "700",
              color: nurseTheme.colors.ink,
            }}
          >
            Profile and settings
          </Text>
        </View>

        {/* Read-only Nurse Profile + Editable Mandatory Work Phone */}
        <Text style={{ fontSize: 18, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 8 }}>
          Profile
        </Text>
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 16,
            marginBottom: 18,
            gap: 10,
            ...nurseTheme.shadow.card,
          }}
        >
          <View>
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
              Full name
            </Text>
            <Text style={{ fontSize: 16.5, fontWeight: "700", color: nurseTheme.colors.ink, marginTop: 2 }}>
              {user.full_name}
            </Text>
          </View>
          <View>
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
              Email
            </Text>
            <Text style={{ fontSize: 15.5, color: nurseTheme.colors.ink, marginTop: 2 }}>
              {user.email}
            </Text>
          </View>
          <View>
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
              Role
            </Text>
            <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.primary, marginTop: 2 }}>
              {getNurseStr(lang, "nurseRoleLabel")}
            </Text>
          </View>

          <View style={{ borderTopWidth: 1, borderTopColor: nurseTheme.colors.line, paddingTop: 10, gap: 6 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
              {getNurseStr(lang, "workPhoneLabel")}{" "}
              <Text style={{ color: nurseTheme.colors.badText }}>*</Text>
            </Text>
            <TextInput
              value={workPhone}
              onChangeText={(val) => {
                setWorkPhone(val);
                setContactMsg("");
                setContactErr("");
              }}
              editable={!savingContact}
              keyboardType="phone-pad"
              placeholder={getNurseStr(lang, "workPhonePlaceholder")}
              placeholderTextColor={nurseTheme.colors.muted}
              accessibilityLabel={`${getNurseStr(lang, "workPhoneLabel")} required`}
              style={{
                minHeight: 48,
                borderWidth: 1.5,
                borderColor: contactErr ? nurseTheme.colors.badText : nurseTheme.colors.line,
                borderRadius: nurseTheme.radii.control,
                paddingHorizontal: 14,
                fontSize: 16,
                color: nurseTheme.colors.ink,
                backgroundColor: nurseTheme.colors.background,
              }}
            />
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: nurseTheme.colors.muted }}>
              {getNurseStr(lang, "phoneTeamVisibilityNotice")}
            </Text>
            {contactErr ? (
              <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.badText }}>
                {contactErr}
              </Text>
            ) : null}
            {contactMsg ? (
              <View style={{ backgroundColor: nurseTheme.colors.okBg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.okText }}>
                  {contactMsg}
                </Text>
              </View>
            ) : null}
            <TouchableOpacity
              disabled={savingContact}
              onPress={handleSaveContact}
              accessibilityLabel={getNurseStr(lang, "saveBtn")}
              style={{
                minHeight: 48,
                borderRadius: nurseTheme.radii.control,
                backgroundColor: nurseTheme.colors.primary,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                marginTop: 4,
                opacity: savingContact ? 0.65 : 1,
              }}
            >
              {savingContact ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
              <Text style={{ fontSize: 15.5, fontWeight: "700", color: "#FFFFFF" }}>
                {getNurseStr(lang, "saveBtn")}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Language */}
        <Text style={{ fontSize: 18, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 8 }}>
          Language
        </Text>
        <View
          style={{
            flexDirection: "row",
            backgroundColor: nurseTheme.colors.lavender,
            borderRadius: nurseTheme.radii.control,
            padding: 4,
            marginBottom: 18,
          }}
        >
          {(
            [
              { code: "en", label: "English" },
              { code: "mr", label: "मराठी" },
              { code: "hi", label: "हिंदी" },
            ] as { code: AppLang; label: string }[]
          ).map((opt) => {
            const active = lang === opt.code;
            return (
              <TouchableOpacity
                key={opt.code}
                onPress={() => onChangeLang(opt.code)}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 10,
                  backgroundColor: active ? nurseTheme.colors.surface : "transparent",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: active ? "700" : "500",
                    color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                  }}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Text size */}
        <Text style={{ fontSize: 18, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 8 }}>
          Text size
        </Text>
        <View
          style={{
            flexDirection: "row",
            backgroundColor: nurseTheme.colors.lavender,
            borderRadius: nurseTheme.radii.control,
            padding: 4,
            marginBottom: 18,
          }}
        >
          {(
            [
              { key: "default", label: "Default" },
              { key: "large", label: "Large" },
              { key: "xlarge", label: "Extra large" },
            ] as { key: TextSizeSetting; label: string }[]
          ).map((opt) => {
            const active = textSize === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                onPress={() => onChangeTextSize(opt.key)}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 10,
                  backgroundColor: active ? nurseTheme.colors.surface : "transparent",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 14.5,
                    fontWeight: active ? "700" : "500",
                    color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                  }}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Device & Privacy + Notifications */}
        <Text style={{ fontSize: 18, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 8 }}>
          Device and notifications
        </Text>
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            paddingHorizontal: 16,
            marginBottom: 20,
            ...nurseTheme.shadow.card,
          }}
        >
          {hasBiometrics ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderBottomColor: nurseTheme.colors.line,
              }}
            >
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={{ fontSize: 16, fontWeight: "600", color: nurseTheme.colors.ink }}>
                  Unlock with fingerprint or face
                </Text>
                <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                  Required after 1 minute in background
                </Text>
              </View>
              <Switch
                value={appLockEnabled}
                onValueChange={onToggleAppLock}
                trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
                thumbColor="#FFFFFF"
              />
            </View>
          ) : null}

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingVertical: 14,
              borderBottomWidth: 1,
              borderBottomColor: nurseTheme.colors.line,
            }}
          >
            <Text style={{ flex: 1, fontSize: 16, fontWeight: "600", color: nurseTheme.colors.ink }}>
              Visit updates
            </Text>
            <Switch
              value={visitNotifs}
              onValueChange={setVisitNotifs}
              trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingVertical: 14,
              borderBottomWidth: 1,
              borderBottomColor: nurseTheme.colors.line,
            }}
          >
            <Text style={{ flex: 1, fontSize: 16, fontWeight: "600", color: nurseTheme.colors.ink }}>
              Schedule reminders
            </Text>
            <Switch
              value={scheduleReminders}
              onValueChange={setScheduleReminders}
              trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingVertical: 14,
            }}
          >
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: "600", color: nurseTheme.colors.ink }}>
                Urgent clinical alerts
              </Text>
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                Always on for patient safety
              </Text>
            </View>
            <Switch
              value={true}
              disabled
              trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        <TouchableOpacity
          onPress={confirmSignOut}
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            borderRadius: nurseTheme.radii.control,
            minHeight: 52,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <LogOut size={18} color={nurseTheme.colors.badText} />
          <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.badText }}>
            {getNurseStr(lang, "signOut")}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  // More Menu (Prototype 16)
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
    >
      <NurseSyncPill lang={lang} token={token} onPress={() => setSub("sync")} />

      <Text
        style={{
          fontSize: 26,
          fontFamily: getNurseFont(lang, "extrabold"),
          fontWeight: "800",
          color: nurseTheme.colors.ink,
          marginBottom: 14,
        }}
      >
        {getNurseStr(lang, "tabMore")}
      </Text>

      {/* Nurse Profile Card */}
      <View
        style={{
          backgroundColor: nurseTheme.colors.surface,
          borderRadius: nurseTheme.radii.card,
          borderWidth: 1,
          borderColor: nurseTheme.colors.line,
          padding: 16,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          marginBottom: 14,
          ...nurseTheme.shadow.card,
        }}
      >
        <View
          style={{
            width: 52,
            height: 52,
            borderRadius: 26,
            backgroundColor: nurseTheme.colors.lavender,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.primary }}>
            {getInitials(user.full_name)}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
            {user.full_name}
          </Text>
          <Text style={{ fontSize: 14, color: nurseTheme.colors.muted, marginTop: 2 }}>
            {user.email}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4, gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.primary }}>
              {getNurseStr(lang, "nurseRoleLabel")}
            </Text>
            <TouchableOpacity
              onPress={() => setSub("settings")}
              accessibilityLabel={`${getNurseStr(lang, "profileAndSettings")} ${savedWorkPhone || ""}`}
              style={{
                minHeight: 36,
                paddingHorizontal: 8,
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                borderRadius: 8,
                backgroundColor: nurseTheme.colors.lavender,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.primary }}>
                {savedWorkPhone || getNurseStr(lang, "workPhoneLabel")}
              </Text>
              <Pencil size={13} color={nurseTheme.colors.primary} />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <IncomingCoverRequestsCard token={token} lang={lang} onOpenNurseChat={onOpenNurseChat} />

      {/* Compact Menu rows */}
      <View
        style={{
          backgroundColor: nurseTheme.colors.surface,
          borderRadius: nurseTheme.radii.card,
          borderWidth: 1,
          borderColor: nurseTheme.colors.line,
          paddingHorizontal: 16,
          marginBottom: 14,
          ...nurseTheme.shadow.card,
        }}
      >
        <TouchableOpacity
          onPress={() => setSub("settings")}
          accessibilityLabel={getNurseStr(lang, "profileAndSettings")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 13,
            minHeight: 54,
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: nurseTheme.colors.lavender,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <SlidersHorizontal size={18} color={nurseTheme.colors.primary} />
          </View>
          <Text style={{ flex: 1, fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
            {getNurseStr(lang, "profileAndSettings")}
          </Text>
          <ChevronRight size={18} color={nurseTheme.colors.muted} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onOpenPatientsTab}
          accessibilityLabel={getNurseStr(lang, "assignedPatientsMenu")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 13,
            minHeight: 54,
            borderTopWidth: 1,
            borderTopColor: nurseTheme.colors.line,
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: nurseTheme.colors.lavender,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Users size={18} color={nurseTheme.colors.primary} />
          </View>
          <Text style={{ flex: 1, fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
            {getNurseStr(lang, "assignedPatientsMenu")}
          </Text>
          <ChevronRight size={18} color={nurseTheme.colors.muted} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setSub("leave")}
          accessibilityLabel={getNurseStr(lang, "leaveAndAvailability")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 13,
            minHeight: 54,
            borderTopWidth: 1,
            borderTopColor: nurseTheme.colors.line,
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: nurseTheme.colors.lavender,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CalendarOff size={18} color={nurseTheme.colors.primary} />
          </View>
          <Text style={{ flex: 1, fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
            {getNurseStr(lang, "leaveAndAvailability")}
          </Text>
          <ChevronRight size={18} color={nurseTheme.colors.muted} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setSub("sync")}
          accessibilityLabel={getNurseStr(lang, "syncCentreMenu")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 13,
            minHeight: 54,
            borderTopWidth: 1,
            borderTopColor: nurseTheme.colors.line,
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: nurseTheme.colors.lavender,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <RefreshCw size={18} color={nurseTheme.colors.primary} />
          </View>
          <Text style={{ flex: 1, fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
            {getNurseStr(lang, "syncCentreMenu")}
          </Text>
          <ChevronRight size={18} color={nurseTheme.colors.muted} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setSub("privacy")}
          accessibilityLabel={getNurseStr(lang, "helpPrivacyMenu")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 13,
            minHeight: 54,
            borderTopWidth: 1,
            borderTopColor: nurseTheme.colors.line,
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: nurseTheme.colors.lavender,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Shield size={18} color={nurseTheme.colors.primary} />
          </View>
          <Text style={{ flex: 1, fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
            {getNurseStr(lang, "helpPrivacyMenu")}
          </Text>
          <ChevronRight size={18} color={nurseTheme.colors.muted} />
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        onPress={confirmSignOut}
        style={{
          backgroundColor: nurseTheme.colors.lavender,
          borderRadius: nurseTheme.radii.control,
          minHeight: 52,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        }}
      >
        <LogOut size={18} color={nurseTheme.colors.primary} />
        <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.primary }}>
          {getNurseStr(lang, "signOut")}
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
}
