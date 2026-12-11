import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, Text, TouchableOpacity, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  AlertTriangle,
  Bell,
  ChevronRight,
  ClipboardList,
  Headphones,
  HelpCircle,
  LogOut,
  MessageCircle,
  MoreVertical,
  Receipt,
  Settings,
  Shield,
  ShoppingBag,
  Trash2,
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
  | "notifications"
  | "schedule"
  | "family"
  | "store"
  | "profile"
  | "settings";

type MoreSubView = "menu" | "privacy" | "about";
type MoreRowKey = "family" | "charges" | "settings" | "privacy" | "about";

const APP_VERSION = "1.0.0";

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
    const latestDeleteReq = deleteReqs[0] || null;
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <PatientAppHeader
          title={getStr(lang, "privacyAndMyDataTitle")}
          patientName={patientName}
          lang={lang}
          onBack={() => setSubView("menu")}
          onOpenNotifications={onOpenNotifications}
        />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 14 }}>
          <View
            style={{
              backgroundColor: theme.colors.card,
              borderRadius: theme.radii.lg,
              borderWidth: 1,
              borderColor: theme.colors.border,
              padding: 16,
              gap: 8,
              ...theme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
              {getStr(lang, "privacyAndMyDataTitle")}
            </Text>
            <Text style={{ fontSize: 14.5, color: theme.colors.textSecondary, lineHeight: 21 }}>
              {getStr(lang, "privacyWhoCanSeeText")}
            </Text>
          </View>

          {privacyError ? <ErrorState message={privacyError} onRetry={openPrivacyView} /> : null}

          {privacyLoading ? (
            <LoadingState count={2} />
          ) : (
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                gap: 12,
                ...theme.shadow.card,
              }}
            >
              {latestDeleteReq ? (
                <View
                  style={{
                    backgroundColor: theme.colors.infoBg,
                    borderColor: theme.colors.infoBorder,
                    borderWidth: 1,
                    borderRadius: theme.radii.md,
                    padding: 12,
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.colors.infoText }}>
                    Deletion request #{latestDeleteReq.id}: {latestDeleteReq.status}
                  </Text>
                </View>
              ) : (
                <EmptyState
                  icon={<Shield size={22} color={theme.colors.primary} />}
                  title="No deletion requests"
                  description="You can request account and data deletion for administrator review."
                />
              )}

              <TouchableOpacity
                disabled={sendingDeleteReq}
                onPress={() => setConfirmDeleteReq(true)}
                accessibilityLabel="Request data deletion"
                style={{
                  minHeight: 48,
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.dangerBorder,
                  backgroundColor: theme.colors.dangerBg,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  opacity: sendingDeleteReq ? 0.65 : 1,
                }}
              >
                {sendingDeleteReq ? (
                  <ActivityIndicator size="small" color={theme.colors.dangerText} />
                ) : (
                  <Trash2 size={17} color={theme.colors.dangerText} />
                )}
                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.dangerText }}>
                  Request data deletion
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>

        <ConfirmDialog
          visible={confirmDeleteReq}
          title="Request account & data deletion?"
          message="An administrator will review your request before any data is removed. Nothing is deleted immediately."
          confirmLabel="Submit request"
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
      <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <PatientAppHeader
          title={getStr(lang, "helpAndAboutTitle")}
          patientName={patientName}
          lang={lang}
          onBack={() => setSubView("menu")}
          onOpenNotifications={onOpenNotifications}
        />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 14 }}>
          <View
            style={{
              backgroundColor: theme.colors.card,
              borderRadius: theme.radii.lg,
              borderWidth: 1,
              borderColor: theme.colors.border,
              padding: 16,
              gap: 10,
              ...theme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.textSecondary }}>
              {getStr(lang, "appVersionLabel")}
            </Text>
            <Text style={{ fontSize: 17, fontWeight: "700", color: theme.colors.textPrimary }}>
              VivoQuest v{APP_VERSION}
            </Text>
          </View>

          <View
            style={{
              backgroundColor: theme.colors.dangerBg,
              borderRadius: theme.radii.lg,
              borderWidth: 1,
              borderColor: theme.colors.dangerBorder,
              padding: 16,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.dangerText, lineHeight: 22 }}>
              {getStr(lang, "helpEmergencyDisclaimer")}
            </Text>
          </View>

          <Text
            style={{
              fontFamily: FONT_FAMILY,
              fontSize: 12,
              color: "#8B85A3",
              textAlign: "center",
              marginTop: 6,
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

  const group1Rows = rows.slice(0, 2);
  const group2Rows = rows.slice(2);
  const hasUnreadMenu = unreadMessagesCount > 0 || unreadAlertsCount > 0 || unreadSupportCount > 0;

  function renderIcon(key: MoreRowKey) {
    const color = COLORS.btnEnd;
    switch (key) {
      case "family":
        return <Users size={20} color={color} strokeWidth={2} />;
      case "charges":
        return <Receipt size={20} color={color} strokeWidth={2} />;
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
            paddingTop: topInset + 12,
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

          {/* Header Row */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 22,
                  fontWeight: "800",
                  color: "#FFFFFF",
                  letterSpacing: -0.3,
                }}
              >
                More
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 12.5,
                  fontWeight: "500",
                  color: "rgba(255,255,255,0.85)",
                  marginTop: 1,
                }}
              >
                VivoQuest
              </Text>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <TouchableOpacity
                onPress={onOpenStore}
                disabled={!onOpenStore}
                accessibilityRole="button"
                accessibilityLabel={getStr(lang, "storeLabel")}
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
                <ShoppingBag size={20} color="#FFFFFF" strokeWidth={2} />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={onOpenNotifications}
                accessibilityRole="button"
                accessibilityLabel="Notifications"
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
                <Bell size={20} color="#FFFFFF" strokeWidth={2} />
                {unreadCount > 0 ? (
                  <View
                    style={{
                      position: "absolute",
                      top: -4,
                      right: -4,
                      minWidth: 19,
                      height: 19,
                      borderRadius: 10,
                      backgroundColor: "#E53935",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 4,
                      borderWidth: 1.5,
                      borderColor: COLORS.heroEnd,
                    }}
                  >
                    <Text style={{ fontFamily: FONT_FAMILY, color: "#FFFFFF", fontSize: 10.5, fontWeight: "700" }}>
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setMenuOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={getStr(lang, "moreOptionsLabel")}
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
                <MoreVertical size={20} color="#FFFFFF" strokeWidth={2.2} />
                {hasUnreadMenu ? (
                  <View
                    style={{
                      position: "absolute",
                      top: -2,
                      right: -2,
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: "#E53935",
                      borderWidth: 1.5,
                      borderColor: COLORS.heroEnd,
                    }}
                  />
                ) : null}
              </TouchableOpacity>
            </View>
          </View>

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
