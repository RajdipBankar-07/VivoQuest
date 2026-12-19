import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  Activity,
  Calendar,
  Check,
  ChevronRight,
  ClipboardList,
  FileText,
  Headphones,
  Heart,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  PhoneCall,
  Pill,
  Shield,
  ShieldAlert,
  ShoppingBag,
  UserMinus,
  X,
} from "lucide-react-native";
import {
  changePassword,
  fetchFamilyHome,
  fetchFamilyMe,
  fetchFamilyNotificationPrefs,
  leaveCareCircle,
  updateFamilyNotificationPrefs,
} from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { FamilyHeader } from "../../components/FamilyHeader";
import { theme } from "../../theme";

function getInitials(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "FM";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function IconBadge({
  bg,
  children,
}: {
  bg: string;
  children: React.ReactNode;
}) {
  return <View style={[styles.iconBadge, { backgroundColor: bg }]}>{children}</View>;
}

export default function FamilyMoreScreen({
  token,
  myName: initialMyName = "",
  patientName,
  canViewReports,
  topInset,
  unreadCount = 0,
  onOpenNotifications,
  onOpenStore,
  onOpenAdminChat,
  onOpenReports,
  onLogout,
}: {
  token: string;
  myName?: string;
  patientId: number | null;
  patientName: string;
  canViewReports: boolean;
  canViewCarePlan?: boolean;
  topInset?: number;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  onOpenStore?: () => void;
  onOpenAdminChat?: () => void;
  onOpenReports: () => void;
  onOpenPlan?: (patientId: number) => void;
  onLogout: () => void;
}) {
  const [myName, setMyName] = useState(initialMyName);
  const [relation, setRelation] = useState("Family");
  const [linkedPatientName, setLinkedPatientName] = useState(patientName);
  const [patientPhone, setPatientPhone] = useState("");
  const [shares, setShares] = useState({
    visits: false,
    medicines: false,
    readings: false,
    reports: canViewReports,
    carePlan: false,
  });
  const [chatMuted, setChatMuted] = useState(false);
  const [prefBusy, setPrefBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Modals
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [currPw, setCurrPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const [me, prefs, home] = await Promise.all([
          fetchFamilyMe(token),
          fetchFamilyNotificationPrefs(token).catch(() => ({ chat_muted: false })),
          fetchFamilyHome(token).catch(() => null),
        ]);
        if (me.my_name) setMyName(me.my_name);
        if (me.relation) setRelation(me.relation);
        if (me.patient_name) setLinkedPatientName(me.patient_name);
        if (home?.patient_phone) setPatientPhone(home.patient_phone);
        setShares({
          visits: Boolean(me.can_view_visits),
          medicines: Boolean(me.can_view_medication_records || me.can_tick_reminders),
          readings: Boolean(me.can_view_checkins),
          reports: Boolean(me.can_view_reports),
          carePlan: Boolean(me.can_view_care_plan || me.can_view_plan),
        });
        setChatMuted(Boolean(prefs.chat_muted));
      } catch {
        // Keep cached state if offline
      } finally {
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2800);
  }

  async function toggleChatNotifications(enabled: boolean) {
    if (prefBusy) return;
    const nextMuted = !enabled;
    setChatMuted(nextMuted);
    setPrefBusy(true);
    try {
      const res = await updateFamilyNotificationPrefs(token, nextMuted);
      setChatMuted(Boolean(res.chat_muted));
    } catch {
      setChatMuted(!nextMuted);
    } finally {
      setPrefBusy(false);
    }
  }

  async function handleChangePassword() {
    setPwError("");
    if (!currPw || newPw.length < 8) {
      setPwError("Enter current password and a new password (at least 8 characters).");
      return;
    }
    setPwBusy(true);
    try {
      await changePassword(token, currPw, newPw);
      setPwOpen(false);
      setCurrPw("");
      setNewPw("");
      showToast("Password updated.");
    } catch (e: unknown) {
      setPwError(e instanceof Error ? e.message : "Could not change password");
    } finally {
      setPwBusy(false);
    }
  }

  async function handleLeaveCareCircle() {
    if (leaveBusy) return;
    setLeaveBusy(true);
    try {
      await leaveCareCircle(token);
      setConfirmLeave(false);
      onLogout();
    } catch {
      setLeaveBusy(false);
      setConfirmLeave(false);
    }
  }

  const firstName = (linkedPatientName || "Patient").trim().split(/\s+/)[0] || "Patient";
  const displayMyName = myName || "Family Member";
  const relationLabel =
    relation && relation.toLowerCase() !== "other" ? relation : "Family member";
  const sharedCount = Object.values(shares).filter(Boolean).length;

  const shareRows = [
    {
      key: "visits",
      title: "Visits and nurse",
      sub: "Dates, times, nurse updates",
      on: shares.visits,
      iconBg: shares.visits ? "#E6F4EC" : "#F3F1F8",
      icon: <Calendar size={18} color={shares.visits ? "#1B6E3C" : "#6B7280"} />,
    },
    {
      key: "medicines",
      title: "Medicines",
      sub: "Today's doses and reminders",
      on: shares.medicines,
      iconBg: shares.medicines ? "#E6F4EC" : "#F3F1F8",
      icon: <Pill size={18} color={shares.medicines ? "#1B6E3C" : "#6B7280"} />,
    },
    {
      key: "readings",
      title: "Health readings",
      sub: "BP, sugar, SpO2, pulse",
      on: shares.readings,
      iconBg: shares.readings ? "#E6F4EC" : "#F3F1F8",
      icon: <Activity size={18} color={shares.readings ? "#1B6E3C" : "#6B7280"} />,
    },
    {
      key: "reports",
      title: "Visit reports",
      sub: "Nurse reports and PDFs",
      on: shares.reports,
      iconBg: shares.reports ? "#E6F4EC" : "#F3F1F8",
      icon: <FileText size={18} color={shares.reports ? "#1B6E3C" : "#6B7280"} />,
    },
    {
      key: "carePlan",
      title: "Care plan",
      sub: "Nutrition and daily tasks",
      on: shares.carePlan,
      iconBg: shares.carePlan ? "#E6F4EC" : "#F3F1F8",
      icon: <ClipboardList size={18} color={shares.carePlan ? "#1B6E3C" : "#6B7280"} />,
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FamilyHeader
        topInset={topInset}
        unreadCount={unreadCount}
        patientFirstName={firstName}
        patientPhone={patientPhone}
        onOpenNotifications={onOpenNotifications}
        onOpenStore={onOpenStore}
        onOpenAdminChat={onOpenAdminChat}
        onLogout={onLogout}
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {toast ? (
          <View style={styles.toastBox}>
            <Check size={16} color="#1B6E3C" strokeWidth={2.6} />
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}

        {/* 1. PROFILE HERO CARD */}
        <View style={styles.profileCard}>
          <View style={styles.profileTopRow}>
            <View style={styles.avatarRing}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{getInitials(displayMyName)}</Text>
              </View>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.profileName} numberOfLines={1}>
                {displayMyName}
              </Text>
              <View style={styles.profileRolePill}>
                <Text style={styles.profileRolePillText}>{relationLabel}</Text>
              </View>
            </View>
          </View>

          <View style={styles.linkedBanner}>
            <View style={styles.linkedIconWrap}>
              <Heart size={15} color="#4520B8" fill="#4520B8" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.linkedLabel}>Caring for</Text>
              <Text style={styles.linkedName} numberOfLines={1}>
                {linkedPatientName}
              </Text>
            </View>
            <View style={styles.shareCountPill}>
              <Text style={styles.shareCountText}>{sharedCount}/5 shared</Text>
            </View>
          </View>
        </View>

        {/* 2. WHAT PATIENT SHARES WITH YOU */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeader}>WHAT {firstName.toUpperCase()} SHARES WITH YOU</Text>
          <View style={styles.card}>
            {shareRows.map((row, idx) => (
              <View
                key={row.key}
                style={[styles.rowItem, idx > 0 ? styles.rowDivider : null]}
              >
                <IconBadge bg={row.iconBg}>{row.icon}</IconBadge>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowTitle}>{row.title}</Text>
                  <Text style={styles.rowSub}>{row.sub}</Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    row.on
                      ? { backgroundColor: "#E6F4EC", borderColor: "#B7E1C7" }
                      : { backgroundColor: "#F3F1F8", borderColor: "#E2DFEE" },
                  ]}
                >
                  {row.on ? (
                    <Check size={13} color="#1B6E3C" strokeWidth={2.8} />
                  ) : (
                    <Lock size={12} color="#6B7280" strokeWidth={2.4} />
                  )}
                  <Text
                    style={[
                      styles.statusPillText,
                      { color: row.on ? "#1B6E3C" : "#6B7280" },
                    ]}
                  >
                    {row.on ? "Shared" : "Off"}
                  </Text>
                </View>
              </View>
            ))}
            <View style={styles.cardFooterNote}>
              <Lock size={13} color={theme.colors.textSecondary} />
              <Text style={styles.footnote}>
                View only. Only {firstName} can change these permissions.
              </Text>
            </View>
          </View>
        </View>

        {/* 3. NOTIFICATIONS */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeader}>NOTIFICATIONS</Text>
          <View style={styles.card}>
            <View style={styles.rowItem}>
              <IconBadge bg="#F0ECFF">
                <MessageCircle size={18} color="#4520B8" />
              </IconBadge>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.rowTitle}>Chat messages</Text>
                <Text style={styles.rowSub}>
                  {chatMuted ? "Muted — tap to turn on" : "Alerts for new group messages"}
                </Text>
              </View>
              <Switch
                value={!chatMuted}
                onValueChange={toggleChatNotifications}
                disabled={prefBusy}
                trackColor={{ false: "#D8D2EC", true: "#5B33D6" }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={[styles.rowItem, styles.rowDivider]}>
              <IconBadge bg="#FEF3C7">
                <ShieldAlert size={18} color="#B45309" />
              </IconBadge>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.rowTitle}>Safety & visit alerts</Text>
                <Text style={styles.rowSub}>Medicines, urgent alerts, visits</Text>
              </View>
              <View style={[styles.statusPill, { backgroundColor: "#EAE4FF", borderColor: "#D5C8FF" }]}>
                <Lock size={12} color="#4520B8" strokeWidth={2.4} />
                <Text style={[styles.statusPillText, { color: "#4520B8" }]}>Always on</Text>
              </View>
            </View>
          </View>
        </View>

        {/* 4. QUICK ACCESS: REPORTS & STORE */}
        {(shares.reports || onOpenStore) ? (
          <View style={styles.sectionWrap}>
            <Text style={styles.sectionHeader}>HEALTH & STORE</Text>
            <View style={styles.card}>
              {shares.reports ? (
                <TouchableOpacity onPress={onOpenReports} activeOpacity={0.75} style={styles.linkRow}>
                  <IconBadge bg="#E8F1FF">
                    <FileText size={18} color="#1D4ED8" />
                  </IconBadge>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>Visit reports</Text>
                    <Text style={styles.rowSub}>View completed reports and PDFs</Text>
                  </View>
                  <ChevronRight size={18} color={theme.colors.textSecondary} />
                </TouchableOpacity>
              ) : null}

              {onOpenStore ? (
                <TouchableOpacity
                  onPress={onOpenStore}
                  activeOpacity={0.75}
                  style={[styles.linkRow, shares.reports ? styles.rowDivider : null]}
                >
                  <IconBadge bg="#F0ECFF">
                    <ShoppingBag size={18} color="#4520B8" />
                  </IconBadge>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>Store</Text>
                    <Text style={styles.rowSub}>Shop home care items & view orders</Text>
                  </View>
                  <ChevronRight size={18} color={theme.colors.textSecondary} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* 5. HELP & PRIVACY */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeader}>HELP & PRIVACY</Text>
          <View style={styles.card}>
            <TouchableOpacity onPress={() => setPrivacyOpen(true)} activeOpacity={0.75} style={styles.linkRow}>
              <IconBadge bg="#E6F4EC">
                <Shield size={18} color="#1B6E3C" />
              </IconBadge>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Privacy & data use</Text>
                <Text style={styles.rowSub}>What you can see, policy & terms</Text>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setEmergencyOpen(true)}
              activeOpacity={0.75}
              style={[styles.linkRow, styles.rowDivider]}
            >
              <IconBadge bg="#FCEAEA">
                <PhoneCall size={18} color="#B42332" />
              </IconBadge>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Emergency contact</Text>
                <Text style={styles.rowSub}>Call 112 or {firstName} quickly</Text>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>

            {onOpenAdminChat ? (
              <TouchableOpacity
                onPress={onOpenAdminChat}
                activeOpacity={0.75}
                style={[styles.linkRow, styles.rowDivider]}
              >
                <IconBadge bg="#E8F1FF">
                  <Headphones size={18} color="#1D4ED8" />
                </IconBadge>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Contact admin & help</Text>
                  <Text style={styles.rowSub}>Ask for support or access help</Text>
                </View>
                <ChevronRight size={18} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* 6. ACCOUNT */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeader}>ACCOUNT</Text>
          <View style={styles.card}>
            <TouchableOpacity onPress={() => setPwOpen(true)} activeOpacity={0.75} style={styles.linkRow}>
              <IconBadge bg="#F3F0FF">
                <KeyRound size={18} color="#4520B8" />
              </IconBadge>
              <Text style={[styles.rowTitle, { flex: 1 }]}>Change password</Text>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setConfirmLeave(true)}
              activeOpacity={0.75}
              style={[styles.linkRow, styles.rowDivider]}
            >
              <IconBadge bg="#FCEAEA">
                <UserMinus size={18} color="#B42332" />
              </IconBadge>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: "#B42332" }]}>Leave this care circle</Text>
                <Text style={styles.rowSub}>{firstName} will be notified</Text>
              </View>
              <ChevronRight size={18} color="#B42332" />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setConfirmLogout(true)}
              activeOpacity={0.75}
              style={[styles.linkRow, styles.rowDivider]}
            >
              <IconBadge bg="#FCEAEA">
                <LogOut size={18} color="#B42332" />
              </IconBadge>
              <Text style={[styles.rowTitle, { color: "#B42332", flex: 1 }]}>Log out</Text>
              <ChevronRight size={18} color="#B42332" />
            </TouchableOpacity>
          </View>
        </View>

        {/* 7. APP VERSION */}
        <Text style={styles.versionText}>VivoQuest · Version 1.0</Text>
      </ScrollView>

      {/* Privacy Modal */}
      <Modal visible={privacyOpen} transparent animationType="fade" onRequestClose={() => setPrivacyOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle}>Privacy & Data Use</Text>
              <TouchableOpacity onPress={() => setPrivacyOpen(false)} style={styles.closeBtn}>
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.dialogBody}>
              • <Text style={{ fontWeight: "700" }}>What you can see:</Text> Only the categories {firstName} has enabled, plus urgent alerts and your shared Care Circle Chat.
            </Text>
            <Text style={styles.dialogBody}>
              • <Text style={{ fontWeight: "700" }}>How your data is used:</Text> Your name and relation are shown to the Care Circle. Your email, phone, and payment details are never shared with other members.
            </Text>
            <Text style={styles.dialogBody}>
              • <Text style={{ fontWeight: "700" }}>Privacy policy & Terms:</Text> All health records are encrypted in transit and controlled by {firstName}&apos;s consent. You may leave the Care Circle at any time.
            </Text>
            <TouchableOpacity onPress={() => setPrivacyOpen(false)} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Emergency Contact Modal */}
      <Modal visible={emergencyOpen} transparent animationType="fade" onRequestClose={() => setEmergencyOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle}>Emergency contact</Text>
              <TouchableOpacity onPress={() => setEmergencyOpen(false)} style={styles.closeBtn}>
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.dialogBody}>
              In a serious health event, emergency contacts and {firstName}&apos;s Care Circle are notified immediately.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setEmergencyOpen(false);
                Linking.openURL("tel:112").catch(() => {});
              }}
              style={[styles.primaryBtn, { backgroundColor: "#B42332" }]}
            >
              <PhoneCall size={18} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Call Emergency Services (112)</Text>
            </TouchableOpacity>
            {patientPhone ? (
              <TouchableOpacity
                onPress={() => {
                  setEmergencyOpen(false);
                  Linking.openURL(`tel:${patientPhone}`).catch(() => {});
                }}
                style={styles.primaryBtn}
              >
                <PhoneCall size={18} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Call {firstName}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Change Password Modal */}
      <Modal visible={pwOpen} transparent animationType="fade" onRequestClose={() => setPwOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle}>Change password</Text>
              <TouchableOpacity onPress={() => setPwOpen(false)} style={styles.closeBtn}>
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {pwError ? <Text style={{ fontSize: 14, color: "#B42332", fontWeight: "600" }}>{pwError}</Text> : null}
            <TextInput
              value={currPw}
              onChangeText={setCurrPw}
              placeholder="Current password"
              secureTextEntry
              style={styles.input}
            />
            <TextInput
              value={newPw}
              onChangeText={setNewPw}
              placeholder="New password (min 8 chars)"
              secureTextEntry
              style={styles.input}
            />
            <TouchableOpacity onPress={handleChangePassword} disabled={pwBusy} style={styles.primaryBtn}>
              {pwBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Update password</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={confirmLeave}
        title="Leave this care circle?"
        message={`${firstName} will be notified that you left, and you will lose access to ${firstName}'s updates and shared orders.`}
        confirmLabel={leaveBusy ? "Leaving..." : "Leave"}
        danger
        busy={leaveBusy}
        onConfirm={handleLeaveCareCircle}
        onCancel={() => setConfirmLeave(false)}
      />

      <ConfirmDialog
        visible={confirmLogout}
        title="Log out"
        message="Are you sure you want to log out of VivoQuest?"
        confirmLabel="Log out"
        danger
        onConfirm={() => {
          setConfirmLogout(false);
          onLogout();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  toastBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.successBorder,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  toastText: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.successText,
  },
  profileCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 14,
    shadowColor: "#1E1636",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  profileTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  avatarRing: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 2,
    borderColor: "#D5C8FF",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#4520B8",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  profileName: {
    fontSize: 20,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  profileRolePill: {
    alignSelf: "flex-start",
    backgroundColor: "#F0ECFF",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    marginTop: 5,
  },
  profileRolePillText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#4520B8",
  },
  linkedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F6F3FF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5DDFF",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  linkedIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#E9E2FF",
    alignItems: "center",
    justifyContent: "center",
  },
  linkedLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#6D42E8",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  linkedName: {
    fontSize: 15,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  shareCountPill: {
    backgroundColor: "#FFFFFF",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#DDD3FF",
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  shareCountText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#4520B8",
  },
  sectionWrap: {
    gap: 8,
  },
  sectionHeader: {
    fontSize: 12.5,
    fontWeight: "800",
    color: "#6D42E8",
    letterSpacing: 0.7,
    paddingHorizontal: 4,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 14,
    paddingVertical: 4,
    shadowColor: "#1E1636",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rowItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
  },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    minHeight: 54,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: "#F0ECF8",
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  rowSub: {
    fontSize: 13.5,
    color: theme.colors.textSecondary,
    marginTop: 1,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  cardFooterNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: "#F0ECF8",
    paddingVertical: 10,
    paddingHorizontal: 2,
  },
  footnote: {
    fontSize: 13,
    color: theme.colors.textSecondary,
    flex: 1,
  },
  versionText: {
    textAlign: "center",
    fontSize: 13.5,
    fontWeight: "600",
    color: theme.colors.textSecondary,
    marginTop: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,10,35,0.45)",
    justifyContent: "center",
    padding: 20,
  },
  dialogCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 20,
    gap: 12,
  },
  dialogHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dialogTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogBody: {
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.textSecondary,
  },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    color: theme.colors.textPrimary,
  },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: theme.colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
