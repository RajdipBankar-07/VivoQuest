import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Linking, Modal, Platform, Pressable, ScrollView, Text, TouchableOpacity, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  AlertTriangle,
  Bell,
  ChevronRight,
  ClipboardList,
  FileText,
  Headphones,
  HelpCircle,
  LogOut,
  MessageCircle,
  MoreVertical,
  Phone,
  Receipt,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Stethoscope,
  Trash2,
  User,
  Users,
} from "lucide-react-native";
import {
  fetchApprovedPlans,
  fetchPatientMe,
  fetchPrivacyDeleteRequests,
  PrivacyDeleteRequestItem,
  requestPrivacyDelete,
} from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import { cancelAllScheduledReminders } from "../../notifications";
import { theme } from "../../theme";
import { BUILD_LABEL } from "../../generated/buildInfo";

export type MoreDestination =
  | "reports"
  | "messages"
  | "alerts"
  | "support"
  | "charges"
  | "insurance"
  | "notifications"
  | "schedule"
  | "family"
  | "store"
  | "profile"
  | "settings";

type MoreSubView = "menu" | "privacy" | "about";
type MoreRowKey = "family" | "charges" | "insurance" | "settings" | "privacy" | "about";

const APP_VERSION = "1.0.0";
const ADMIN_SUPPORT_PHONE = "+918000000000";

const COLORS = {
  heroStart: "#3F1FA8",
  heroEnd: "#6D42E8",
  btnEnd: "#5B33D6",
  pageBg: "#F4F1FF",
  lightPurple: "#EDE7FF",
  text: "#1E1540",
  textSecondary: "#5B5478",
  urgent: "#B3261E",
  dangerBorder: "#F5C2C7",
  cardBg: "#FFFFFF",
  divider: "#EFEAF8",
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

function getInitials(name: string): string {
  return (
    (name || "VQ")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "VQ"
  );
}

export default function PatientMoreScreen({
  token,
  patientName,
  patientPhone,
  lang = "en",
  topInset = 0,
  unreadCount = 0,
  unreadMessagesCount = 0,
  unreadAlertsCount = 0,
  unreadSupportCount = 0,
  onNavigate,
  onOpenStore,
  onOpenNotifications,
  onOpenSettings,
  onLogout,
}: {
  token: string;
  patientName: string;
  patientPhone?: string | null;
  lang?: AppLang;
  topInset?: number;
  unreadCount?: number;
  unreadMessagesCount?: number;
  unreadAlertsCount?: number;
  unreadSupportCount?: number;
  onNavigate: (dest: MoreDestination) => void;
  onOpenStore?: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onLogout?: () => Promise<void> | void;
}) {
  const [subView, setSubView] = useState<MoreSubView>("menu");
  const [phone, setPhone] = useState<string>(patientPhone || "");
  const [treatingDoctor, setTreatingDoctor] = useState<string>("");
  const [loggingOut, setLoggingOut] = useState(false);

  // Privacy & my data state
  const [deleteReqs, setDeleteReqs] = useState<PrivacyDeleteRequestItem[]>([]);
  const [privacyLoading, setPrivacyLoading] = useState(false);
  const [privacyError, setPrivacyError] = useState("");
  const [confirmDeleteReq, setConfirmDeleteReq] = useState(false);
  const [sendingDeleteReq, setSendingDeleteReq] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    let active = true;
    fetchPatientMe(token)
      .then((me) => {
        if (!active) return;
        if (me.treating_doctor_name) setTreatingDoctor(me.treating_doctor_name);
        if (me.id && !me.treating_doctor_name) {
          fetchApprovedPlans(token, me.id)
            .then((plans) => {
              if (!active || !plans.length) return;
              const doc = plans[0]?.plan?.follow_up?.doctor || plans[0]?.approved_by_name;
              if (doc) setTreatingDoctor(doc);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token]);

  async function openPrivacyView() {
    setSubView("privacy");
    setPrivacyLoading(true);
    setPrivacyError("");
    try {
      const list = await fetchPrivacyDeleteRequests(token);
      setDeleteReqs(list);
    } catch (e: unknown) {
      setPrivacyError(e instanceof Error ? e.message : "Could not load privacy requests");
    } finally {
      setPrivacyLoading(false);
    }
  }

  async function handleRequestDelete() {
    if (sendingDeleteReq) return;
    setSendingDeleteReq(true);
    setPrivacyError("");
    try {
      const created = await requestPrivacyDelete(
        token,
        "Patient requested account and data deletion"
      );
      setDeleteReqs((prev) => [created, ...prev]);
      setConfirmDeleteReq(false);
    } catch (e: unknown) {
      setPrivacyError(e instanceof Error ? e.message : "Could not submit deletion request");
      setConfirmDeleteReq(false);
    } finally {
      setSendingDeleteReq(false);
    }
  }

  async function executeLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await cancelAllScheduledReminders();
      const keys = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
      const toClear = keys.filter(
        (k) =>
          k.startsWith("vq_local_ticks_") ||
          k.startsWith("vq_ack_alerts") ||
          k.startsWith("vq_patient_") ||
          k.startsWith("vq_draft_")
      );
      if (toClear.length > 0) {
        await AsyncStorage.multiRemove(toClear).catch(() => {});
      }
      await onLogout?.();
    } finally {
      setLoggingOut(false);
    }
  }

  async function handleLogoutPress() {
    if (loggingOut) return;
    const keys = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
    const hasPendingLocal = keys.some(
      (k) => k.startsWith("vq_local_ticks_") || k.startsWith("vq_pending_checkin_")
    );
    const body = hasPendingLocal
      ? getStr(lang, "logoutPendingWarning")
      : getStr(lang, "logoutConfirmBody");
    Alert.alert(getStr(lang, "logoutConfirmTitle"), body, [
      { text: getStr(lang, "cancel"), style: "cancel" },
      { text: getStr(lang, "logoutTitle"), style: "destructive", onPress: executeLogout },
    ]);
  }

  if (subView === "privacy") {
    const whoCanSeeRows = [
      {
        key: "doctor",
        icon: <Stethoscope size={19} color={COLORS.btnEnd} strokeWidth={2} />,
        title: "Your treating doctor",
        subtitle: treatingDoctor || "Assigned treating doctor",
      },
      {
        key: "nurses",
        icon: <User size={19} color={COLORS.btnEnd} strokeWidth={2} />,
        title: "Your assigned care nurses",
        subtitle: "Or an accepted cover nurse, for a single visit only",
      },
      {
        key: "coordinators",
        icon: <FileText size={19} color={COLORS.btnEnd} strokeWidth={2} />,
        title: "Authorized VivoQuest coordinators",
        subtitle: "Only people who help manage your care",
      },
      {
        key: "family",
        icon: <Users size={19} color={COLORS.btnEnd} strokeWidth={2} />,
        title: "Family members you invite",
        subtitle: "Read-only, and only what you allow",
      },
    ];

    function formatDeleteStatus(st: string): { label: string; bg: string; fg: string } {
      const s = (st || "PENDING").toUpperCase();
      if (s === "APPROVED") return { label: "Approved", bg: "#E8F5E9", fg: "#1B6E2D" };
      if (s === "REJECTED") return { label: "Rejected", bg: "#FDECEC", fg: "#B3261E" };
      return { label: "Pending", bg: "#FFF4E5", fg: "#B45309" };
    }

    return (
      <View style={{ flex: 1, backgroundColor: COLORS.pageBg }}>
        <PatientAppHeader
          title="Privacy and my data"
          patientName={patientName}
          lang={lang}
          topInset={topInset}
          unreadCount={unreadCount}
          onBack={() => setSubView("menu")}
          onOpenNotifications={onOpenNotifications}
        />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}>
          <View
            style={{
              backgroundColor: COLORS.cardBg,
              borderRadius: 24,
              padding: 18,
              gap: 12,
              ...CARD_SHADOW,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  backgroundColor: COLORS.btnEnd,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Shield size={20} color="#FFFFFF" strokeWidth={2.2} />
              </View>
              <Text style={{ flex: 1, fontSize: 17, fontWeight: "800", color: COLORS.text }}>
                Who can see your care records
              </Text>
            </View>

            <View>
              {whoCanSeeRows.map((row, idx) => (
                <View
                  key={row.key}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingVertical: 12,
                    borderBottomWidth: idx < whoCanSeeRows.length - 1 ? 1 : 0,
                    borderBottomColor: COLORS.divider,
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      backgroundColor: COLORS.lightPurple,
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {row.icon}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: COLORS.text }}>
                      {row.title}
                    </Text>
                    <Text style={{ fontSize: 13, color: COLORS.textSecondary, marginTop: 2, lineHeight: 18 }}>
                      {row.subtitle}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          <View
            style={{
              backgroundColor: COLORS.lightPurple,
              borderRadius: 18,
              padding: 14,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: COLORS.heroStart, lineHeight: 19 }}>
              No one else can see your records. You can remove a family member at any time from Family Management.
            </Text>
          </View>

          {privacyError ? <ErrorState message={privacyError} onRetry={openPrivacyView} /> : null}

          {privacyLoading ? (
            <LoadingState count={2} />
          ) : (
            <View
              style={{
                backgroundColor: COLORS.cardBg,
                borderRadius: 24,
                padding: 18,
                gap: 12,
                ...CARD_SHADOW,
              }}
            >
              <Text style={{ fontSize: 17, fontWeight: "800", color: COLORS.text }}>
                Delete my data
              </Text>
              <Text style={{ fontSize: 13.5, color: COLORS.textSecondary, lineHeight: 19 }}>
                You can request deletion of your account and data. An administrator reviews the request.
              </Text>

              {deleteReqs.length > 0 ? (
                <View style={{ gap: 8 }}>
                  {deleteReqs.map((req) => {
                    const badge = formatDeleteStatus(req.status);
                    const dateStr = req.created_at
                      ? new Date(req.created_at).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })
                      : "";
                    return (
                      <View
                        key={req.id}
                        style={{
                          borderWidth: 1,
                          borderColor: COLORS.divider,
                          borderRadius: 14,
                          padding: 12,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          backgroundColor: "#FAF9FE",
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontSize: 14, fontWeight: "700", color: COLORS.text }}>
                            Deletion request #{req.id}
                          </Text>
                          {dateStr ? (
                            <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginTop: 2 }}>
                              Requested {dateStr}
                            </Text>
                          ) : null}
                        </View>
                        <View
                          style={{
                            backgroundColor: badge.bg,
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 999,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: "700", color: badge.fg }}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View
                  style={{
                    borderWidth: 1,
                    borderStyle: "dashed",
                    borderColor: "#D8D0EC",
                    borderRadius: 16,
                    paddingVertical: 14,
                    paddingHorizontal: 12,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: "700", color: COLORS.textSecondary }}>
                    No deletion requests
                  </Text>
                </View>
              )}

              <TouchableOpacity
                disabled={sendingDeleteReq}
                onPress={() => setConfirmDeleteReq(true)}
                accessibilityRole="button"
                accessibilityLabel="Request data deletion"
                activeOpacity={0.75}
                style={{
                  minHeight: 48,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: COLORS.dangerBorder,
                  backgroundColor: "#FFFFFF",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  opacity: sendingDeleteReq ? 0.65 : 1,
                }}
              >
                {sendingDeleteReq ? (
                  <ActivityIndicator size="small" color={COLORS.urgent} />
                ) : (
                  <Trash2 size={18} color={COLORS.urgent} />
                )}
                <Text style={{ fontSize: 15, fontWeight: "700", color: COLORS.urgent }}>
                  Request data deletion
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>

        <ConfirmDialog
          visible={confirmDeleteReq}
          title="Request data deletion?"
          message="This asks the administrator to delete your account and data. This cannot be undone once approved."
          confirmLabel="Request deletion"
          danger
          busy={sendingDeleteReq}
          onConfirm={handleRequestDelete}
          onCancel={() => setConfirmDeleteReq(false)}
        />
      </View>
    );
  }

  if (subView === "about") {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.pageBg }}>
        <PatientAppHeader
          title="Help and about"
          patientName={patientName}
          lang={lang}
          topInset={topInset}
          unreadCount={unreadCount}
          onBack={() => setSubView("menu")}
          onOpenNotifications={onOpenNotifications}
        />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}>
          {/* In an emergency card first */}
          <View
            style={{
              backgroundColor: "#FDECEC",
              borderRadius: 22,
              padding: 16,
              flexDirection: "row",
              alignItems: "flex-start",
              gap: 12,
            }}
          >
            <AlertTriangle size={20} color={COLORS.urgent} style={{ marginTop: 2 }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 15.5, fontWeight: "800", color: COLORS.urgent }}>
                In an emergency
              </Text>
              <Text style={{ fontSize: 13.5, color: "#6E1E19", lineHeight: 20 }}>
                {getStr(lang, "helpEmergencyDisclaimer")}
              </Text>
            </View>
          </View>

          {/* Need help with the app? */}
          <View
            style={{
              backgroundColor: COLORS.cardBg,
              borderRadius: 24,
              padding: 18,
              gap: 12,
              ...CARD_SHADOW,
            }}
          >
            <Text style={{ fontSize: 17.5, fontWeight: "800", color: COLORS.text }}>
              Need help with the app?
            </Text>
            <Text style={{ fontSize: 13.5, color: COLORS.textSecondary, lineHeight: 19 }}>
              Our team can help with visits, reports and your account.
            </Text>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 2 }}>
              <TouchableOpacity
                onPress={() => Linking.openURL(`tel:${ADMIN_SUPPORT_PHONE}`).catch(() => {})}
                accessibilityRole="button"
                accessibilityLabel="Call support"
                activeOpacity={0.75}
                style={{
                  flex: 1,
                  minHeight: 48,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: "#DDD6F3",
                  backgroundColor: "#FFFFFF",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                <Phone size={17} color={COLORS.btnEnd} strokeWidth={2.2} />
                <Text style={{ fontSize: 15, fontWeight: "700", color: COLORS.btnEnd }}>
                  Call
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => onNavigate("support")}
                accessibilityRole="button"
                accessibilityLabel="Message support"
                activeOpacity={0.8}
                style={{
                  flex: 1,
                  minHeight: 48,
                  borderRadius: 16,
                  backgroundColor: COLORS.btnEnd,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                <MessageCircle size={17} color="#FFFFFF" strokeWidth={2.2} />
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                  Message
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* App version card */}
          <View
            style={{
              backgroundColor: COLORS.cardBg,
              borderRadius: 24,
              padding: 16,
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              ...CARD_SHADOW,
            }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                backgroundColor: COLORS.lightPurple,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <FileText size={20} color={COLORS.btnEnd} strokeWidth={2} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: COLORS.textSecondary }}>
                {getStr(lang, "appVersionLabel")}
              </Text>
              <Text style={{ fontSize: 17, fontWeight: "800", color: COLORS.text, marginTop: 1 }}>
                VivoQuest v{APP_VERSION}
              </Text>
            </View>
          </View>

          <Text
            style={{
              fontFamily: FONT_FAMILY,
              fontSize: 12,
              color: "#8B85A3",
              textAlign: "center",
              marginTop: 4,
            }}
          >
            {BUILD_LABEL}
          </Text>
        </ScrollView>
      </View>
    );
  }

  const rows: { key: MoreRowKey; title: string; subtitle: string; onPress: () => void }[] = [
    {
      key: "family",
      title: getStr(lang, "familyManagementTitle"),
      subtitle: getStr(lang, "familyManagementSub"),
      onPress: () => onNavigate("family"),
    },
    {
      key: "charges",
      title: getStr(lang, "chargesAndPaymentsTitle"),
      subtitle: getStr(lang, "chargesAndPaymentsSub"),
      onPress: () => onNavigate("charges"),
    },
    {
      key: "insurance",
      title: getStr(lang, "moreInsuranceTitle"),
      subtitle: getStr(lang, "moreInsuranceSub"),
      onPress: () => onNavigate("insurance"),
    },
    {
      key: "settings",
      title: getStr(lang, "settingsTitle"),
      subtitle: getStr(lang, "settingsSub"),
      onPress: () => onNavigate("settings"),
    },
    {
      key: "privacy",
      title: getStr(lang, "privacyAndMyDataTitle"),
      subtitle: getStr(lang, "privacyAndMyDataSub"),
      onPress: openPrivacyView,
    },
    {
      key: "about",
      title: getStr(lang, "helpAndAboutTitle"),
      subtitle: getStr(lang, "helpAndAboutSub"),
      onPress: () => setSubView("about"),
    },
  ];

  const group1Rows = rows.slice(0, 3);
  const group2Rows = rows.slice(3);
  const hasUnreadMenu = unreadMessagesCount > 0 || unreadAlertsCount > 0 || unreadSupportCount > 0;

  function renderIcon(key: MoreRowKey) {
    const color = COLORS.btnEnd;
    switch (key) {
      case "family":
        return <Users size={20} color={color} strokeWidth={2} />;
      case "charges":
        return <Receipt size={20} color={color} strokeWidth={2} />;
      case "insurance":
        return <ShieldCheck size={20} color={color} strokeWidth={2} />;
      case "settings":
        return <Settings size={20} color={color} strokeWidth={2} />;
      case "privacy":
        return <Shield size={20} color={color} strokeWidth={2} />;
      case "about":
        return <HelpCircle size={20} color={color} strokeWidth={2} />;
    }
  }

  function renderMenuCard(items: typeof rows) {
    return (
      <View
        style={{
          backgroundColor: COLORS.cardBg,
          borderRadius: 26,
          overflow: "hidden",
          ...CARD_SHADOW,
        }}
      >
        {items.map((item, idx) => (
          <TouchableOpacity
            key={item.key}
            onPress={item.onPress}
            accessibilityRole="button"
            accessibilityLabel={item.title}
            activeOpacity={0.75}
            style={{
              flexDirection: "row",
              alignItems: "center",
              padding: 16,
              minHeight: 68,
              gap: 14,
              borderBottomWidth: idx < items.length - 1 ? 1 : 0,
              borderBottomColor: COLORS.divider,
            }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                backgroundColor: COLORS.lightPurple,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {renderIcon(item.key)}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15.5, fontWeight: "700", color: COLORS.text }}>
                {item.title}
              </Text>
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2, lineHeight: 17 }}>
                {item.subtitle}
              </Text>
            </View>
            <ChevronRight size={18} color={COLORS.btnEnd} strokeWidth={2.2} />
          </TouchableOpacity>
        ))}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.pageBg }}>
      <PatientAppHeader
        title="More"
        subtitle="VivoQuest"
        patientName={patientName}
        lang={lang}
        topInset={topInset}
        unreadCount={unreadCount}
        unreadMessagesCount={unreadMessagesCount}
        unreadAlertsCount={unreadAlertsCount}
        unreadSupportCount={unreadSupportCount}
        onOpenStore={onOpenStore}
        onOpenNotifications={onOpenNotifications}
        onOpenPastReports={() => onNavigate("reports")}
        onOpenMessages={() => onNavigate("messages")}
        onOpenAlerts={() => onNavigate("alerts")}
        onOpenSupport={() => onNavigate("support")}
      />
      <ScrollView contentContainerStyle={{ paddingBottom: 28 }}>
        {/* Purple Gradient Hero + Profile Card */}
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
            paddingTop: 6,
            paddingBottom: 22,
            paddingHorizontal: 16,
            backgroundColor: COLORS.heroStart,
          }}
        >
          {heroSize.width > 0 && heroSize.height > 0 ? (
            <Svg width={heroSize.width} height={heroSize.height} style={{ position: "absolute", top: 0, left: 0 }}>
              <Defs>
                <LinearGradient id="moreHeroGrad" x1="0.15" y1="0" x2="0.85" y2="1">
                  <Stop offset="0" stopColor={COLORS.heroStart} />
                  <Stop offset="1" stopColor={COLORS.heroEnd} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={heroSize.width} height={heroSize.height} fill="url(#moreHeroGrad)" />
            </Svg>
          ) : null}

          {/* White Profile Card inside Hero -> opens Profile */}
          <TouchableOpacity
            onPress={() => onNavigate("profile")}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel={`${patientName} ${getStr(lang, "profileSection")}`}
            style={{
              marginTop: 14,
              backgroundColor: COLORS.cardBg,
              borderRadius: 26,
              padding: 16,
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              minHeight: 82,
              ...CARD_SHADOW,
            }}
          >
            <View
              style={{
                width: 54,
                height: 54,
                borderRadius: 27,
                backgroundColor: COLORS.heroEnd,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 18, fontWeight: "800", color: "#FFFFFF" }}>
                {getInitials(patientName)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 17, fontWeight: "800", color: COLORS.text }}>
                {patientName}
              </Text>
              {phone ? (
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2 }}>
                  {phone}
                </Text>
              ) : null}
              {treatingDoctor ? (
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, fontWeight: "600", color: COLORS.btnEnd, marginTop: 2 }}>
                  {getStr(lang, "treatingDoctorLabel")}: {treatingDoctor}
                </Text>
              ) : null}
            </View>
            <ChevronRight size={18} color={COLORS.btnEnd} strokeWidth={2.2} />
          </TouchableOpacity>
        </View>

        {/* Body */}
        <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 14 }}>
          {renderMenuCard(group1Rows)}
          {renderMenuCard(group2Rows)}

          {onLogout ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "logoutTitle")}
              disabled={loggingOut}
              onPress={handleLogoutPress}
              style={{
                minHeight: 54,
                borderRadius: 24,
                borderWidth: 1.5,
                borderColor: COLORS.dangerBorder,
                backgroundColor: COLORS.cardBg,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                opacity: loggingOut ? 0.65 : 1,
                ...CARD_SHADOW,
              }}
            >
              {loggingOut ? (
                <ActivityIndicator size="small" color={COLORS.urgent} />
              ) : (
                <LogOut size={18} color={COLORS.urgent} strokeWidth={2.2} />
              )}
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15.5, fontWeight: "700", color: COLORS.urgent }}>
                {getStr(lang, "logoutTitle")}
              </Text>
            </TouchableOpacity>
          ) : null}

          <Text
            style={{
              fontFamily: FONT_FAMILY,
              fontSize: 11.5,
              color: "#8B85A3",
              textAlign: "center",
              marginTop: 4,
              marginBottom: 8,
            }}
          >
            {BUILD_LABEL}
          </Text>
        </View>
      </ScrollView>

      {/* Three-dot Dropdown Menu Modal */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          style={{ flex: 1, backgroundColor: "rgba(15, 23, 42, 0.16)" }}
          onPress={() => setMenuOpen(false)}
          accessibilityLabel="Close menu"
        >
          <View
            style={{
              position: "absolute",
              top: 64,
              right: 16,
              minWidth: 235,
              backgroundColor: COLORS.cardBg,
              borderRadius: 20,
              borderWidth: 1,
              borderColor: COLORS.divider,
              paddingVertical: 6,
              ...CARD_SHADOW,
            }}
          >
            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
                onNavigate("reports");
              }}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "pastReports")}
              style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <ClipboardList size={19} color={COLORS.btnEnd} />
              <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 15, fontWeight: "600", color: COLORS.text }}>
                {getStr(lang, "pastReports")}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
                onNavigate("messages");
              }}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "careTeamMessages")}
              style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <MessageCircle size={19} color={COLORS.btnEnd} />
              <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 15, fontWeight: "600", color: COLORS.text }}>
                {getStr(lang, "careTeamMessages")}
              </Text>
              {unreadMessagesCount > 0 ? (
                <View
                  style={{
                    minWidth: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: COLORS.urgent,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 6,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
                    {unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
                onNavigate("alerts");
              }}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "healthAlerts")}
              style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <AlertTriangle size={19} color={COLORS.urgent} />
              <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 15, fontWeight: "600", color: COLORS.text }}>
                {getStr(lang, "healthAlerts")}
              </Text>
              {unreadAlertsCount > 0 ? (
                <View
                  style={{
                    minWidth: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: COLORS.urgent,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 6,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
                    {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
                onNavigate("support");
              }}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "contactSupport")}
              style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <Headphones size={19} color={COLORS.btnEnd} />
              <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 15, fontWeight: "600", color: COLORS.text }}>
                {getStr(lang, "contactSupport")}
              </Text>
              {unreadSupportCount > 0 ? (
                <View
                  style={{
                    minWidth: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: COLORS.urgent,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 6,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
                    {unreadSupportCount > 9 ? "9+" : unreadSupportCount}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}
