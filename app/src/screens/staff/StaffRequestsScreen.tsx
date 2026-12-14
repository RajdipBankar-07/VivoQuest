import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ArrowLeft, Briefcase, Calendar, Clock, MapPin, WifiOff } from "lucide-react-native";
import {
  acceptStaffRequest,
  declineStaffRequest,
  fetchOpenStaffRequests,
  StaffOpenRequest,
} from "../../api";
import { NurseTopBar } from "../../components/nurse/NurseTopBar";
import { AppLang, getNurseStr } from "../../i18n";
import { subscribeToStaffPushNotifications } from "../../notifications";
import { useNurseConnectivity } from "../../storage/nurseOffline";
import { nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

const CACHE_KEY = "vq_staff_open_requests_cache";

function formatCareTypeLabel(careType: string): string {
  const k = (careType || "").toUpperCase();
  if (k === "CHECKUP_VISIT") return "Checkup visit";
  if (k === "FEW_HOURS") return "Stay a few hours";
  if (k === "FULL_DAY") return "Full day care";
  if (k === "BED_CARE") return "Bed care";
  return careType || "Extra Care";
}

export default function StaffRequestsScreen({
  token,
  lang = "en",
  isFocused = true,
  onAccepted,
  onOpenNotifications,
  unreadNotifications = 0,
  onBack,
}: {
  token: string;
  lang?: AppLang;
  isFocused?: boolean;
  onAccepted?: (careRequestId: number, visitIds: number[]) => void;
  onOpenNotifications?: () => void;
  unreadNotifications?: number;
  onBack?: () => void;
}) {
  const [items, setItems] = useState<StaffOpenRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [bannerMsg, setBannerMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const { isOnline } = useNurseConnectivity(token);

  const loadRequests = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading((prev) => (items.length === 0 ? true : prev));
      setErrorMsg("");
      try {
        const res = await fetchOpenStaffRequests(token);
        const sorted = [...res].sort((a, b) => {
          const ta = a.notified_at ? Date.parse(a.notified_at) : 0;
          const tb = b.notified_at ? Date.parse(b.notified_at) : 0;
          return tb - ta;
        });
        setItems(sorted);
        AsyncStorage.setItem(CACHE_KEY, JSON.stringify(sorted)).catch(() => {});
      } catch (e: unknown) {
        try {
          const cached = await AsyncStorage.getItem(CACHE_KEY);
          if (cached) {
            setItems(JSON.parse(cached) as StaffOpenRequest[]);
          }
        } catch {}
        if (isOnline) {
          setErrorMsg(e instanceof Error ? e.message : "Could not load requests");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, isOnline, items.length]
  );

  useEffect(() => {
    if (!isFocused) return;
    loadRequests(false);
    const id = setInterval(() => {
      loadRequests(false);
    }, 20000);
    return () => clearInterval(id);
  }, [isFocused, loadRequests]);

  useEffect(() => {
    const unsub = subscribeToStaffPushNotifications((data) => {
      const typ = String(data?.type || "");
      if (typ === "extra_care_offer" || typ === "extra_care_taken" || typ === "extra_care_reminder") {
        loadRequests(false);
      }
    });
    return unsub;
  }, [loadRequests]);

  async function handleAccept(req: StaffOpenRequest) {
    if (!isOnline || busyId !== null) return;
    setBusyId(req.care_request_id);
    setBannerMsg("");
    setErrorMsg("");
    try {
      const res = await acceptStaffRequest(token, req.care_request_id);
      setItems((prev) => prev.filter((x) => x.care_request_id !== req.care_request_id));
      onAccepted?.(req.care_request_id, res.visit_ids || []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "";
      if (msg.toLowerCase().includes("409") || msg.toLowerCase().includes("already been taken")) {
        setBannerMsg(getNurseStr(lang, "requestAlreadyTaken"));
        setItems((prev) => prev.filter((x) => x.care_request_id !== req.care_request_id));
      } else {
        setErrorMsg(msg || "Could not accept request");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDecline(req: StaffOpenRequest) {
    if (!isOnline || busyId !== null) return;
    setBusyId(req.care_request_id);
    setBannerMsg("");
    setErrorMsg("");
    try {
      await declineStaffRequest(token, req.care_request_id);
      setItems((prev) => prev.filter((x) => x.care_request_id !== req.care_request_id));
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : "Could not decline request");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseTopBar
        lang={lang}
        unreadNotifs={unreadNotifications}
        onOpenNotifications={onOpenNotifications}
      />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadRequests(true)}
            tintColor={nurseTheme.colors.primary}
          />
        }
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 }}>
          {onBack ? (
            <TouchableOpacity
              onPress={onBack}
              accessibilityLabel="Back"
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: "#FFFFFF",
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
              }}
            >
              <ArrowLeft size={20} color={nurseTheme.colors.ink} />
            </TouchableOpacity>
          ) : null}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 22, fontWeight: "800", color: nurseTheme.colors.ink }}>
              {getNurseStr(lang, "requestsTitle")}
            </Text>
            <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 2 }}>
              {getNurseStr(lang, "requestsSubtitle")}
            </Text>
          </View>
        </View>

        {!isOnline ? (
          <View
            style={{
              backgroundColor: nurseTheme.colors.warnBg,
              borderRadius: 14,
              padding: 12,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginBottom: 12,
            }}
          >
            <WifiOff size={18} color={nurseTheme.colors.warnText} />
            <Text style={{ flex: 1, fontSize: 13, fontWeight: "700", color: nurseTheme.colors.warnText }}>
              {getNurseStr(lang, "offlineRequestsBanner")}
            </Text>
          </View>
        ) : null}

        {bannerMsg ? (
          <View
            style={{
              backgroundColor: nurseTheme.colors.warnBg,
              borderRadius: 14,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.warnText }}>
              {bannerMsg}
            </Text>
          </View>
        ) : null}

        {errorMsg ? (
          <View
            style={{
              backgroundColor: nurseTheme.colors.badBg,
              borderRadius: 14,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.badText }}>
              {errorMsg}
            </Text>
          </View>
        ) : null}

        {loading && items.length === 0 ? (
          <View style={{ paddingVertical: 40, alignItems: "center" }}>
            <ActivityIndicator size="large" color={nurseTheme.colors.primary} />
          </View>
        ) : items.length === 0 ? (
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 22,
              padding: 28,
              alignItems: "center",
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
              {getNurseStr(lang, "noNewRequests")}
            </Text>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {items.map((req) => {
              const earnRupees = Math.round((req.staff_amount_paise || 0) / 100);
              const isBusy = busyId === req.care_request_id;
              return (
                <View
                  key={req.offer_id}
                  style={{
                    backgroundColor: "#FFFFFF",
                    borderRadius: 22,
                    padding: 16,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    gap: 10,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <View
                      style={{
                        backgroundColor: nurseTheme.colors.lavender,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 999,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "800", color: nurseTheme.colors.primary }}>
                        {formatCareTypeLabel(req.care_type)}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.okText }}>
                      {getNurseStr(lang, "youWillEarn")} ₹{earnRupees}
                    </Text>
                  </View>

                  <View style={{ gap: 6 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Calendar size={16} color={nurseTheme.colors.muted} />
                      <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                        {formatFriendlyDate(req.start_date)} · {req.start_time}
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Clock size={16} color={nurseTheme.colors.muted} />
                      <Text style={{ fontSize: 14, color: nurseTheme.colors.muted }}>
                        {req.duration_text}
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <MapPin size={16} color={nurseTheme.colors.muted} />
                      <Text style={{ fontSize: 14, color: nurseTheme.colors.ink, fontWeight: "600" }}>
                        {req.area}
                      </Text>
                    </View>
                    {req.gender_preference && req.gender_preference !== "any" ? (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Briefcase size={16} color={nurseTheme.colors.muted} />
                        <Text style={{ fontSize: 13, color: nurseTheme.colors.muted }}>
                          {req.gender_preference}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                    <TouchableOpacity
                      disabled={!isOnline || busyId !== null}
                      onPress={() => handleDecline(req)}
                      style={{
                        flex: 1,
                        minHeight: 48,
                        borderRadius: 16,
                        backgroundColor: "#FFFFFF",
                        borderWidth: 1.5,
                        borderColor: nurseTheme.colors.line,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: !isOnline || busyId !== null ? 0.5 : 1,
                      }}
                    >
                      <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
                        {getNurseStr(lang, "notInterested")}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={!isOnline || busyId !== null}
                      onPress={() => handleAccept(req)}
                      style={{
                        flex: 1.4,
                        minHeight: 48,
                        borderRadius: 16,
                        backgroundColor: nurseTheme.colors.primary,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: !isOnline || busyId !== null ? 0.5 : 1,
                      }}
                    >
                      {isBusy ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={{ fontSize: 15, fontWeight: "800", color: "#FFFFFF" }}>
                          {getNurseStr(lang, "acceptRequest")}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
