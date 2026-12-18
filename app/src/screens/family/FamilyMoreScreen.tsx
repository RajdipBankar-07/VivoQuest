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
import { ChevronRight, PhoneCall, X } from "lucide-react-native";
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

export default function FamilyMoreScreen({
  token,
  myName: initialMyName = "",
  patientId,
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
  const relationLine =
    relation && relation.toLowerCase() !== "other"
      ? `${relation} of ${linkedPatientName}`
      : `Linked to ${linkedPatientName}`;

  const shareRows = [
    { key: "visits", title: "Visits and nurse", sub: "Dates, times, nurse", on: shares.visits },
    { key: "medicines", title: "Medicines", sub: "Today's care and doses", on: shares.medicines },
    { key: "readings", title: "Health readings", sub: "BP, sugar, SpO2, pulse", on: shares.readings },
    { key: "reports", title: "Visit reports", sub: "Reports and PDFs", on: shares.reports },
    { key: "carePlan", title: "Care plan", sub: "Nutrition and daily tasks", on: shares.carePlan },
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
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {toast ? (
          <View style={styles.toastBox}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}

        {/* 1. PROFILE CARD */}
        <View style={styles.profileCard}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>{getInitials(displayMyName)}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.profileName} numberOfLines={1}>
              {displayMyName}
            </Text>
            <Text style={styles.profileSub} numberOfLines={2}>
              {relationLine}
            </Text>
            <Text style={styles.profileRole}>Family member</Text>
          </View>
        </View>

        {/* 2. WHAT PATIENT SHARES WITH YOU */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>What {firstName} shares with you</Text>
          <View style={{ gap: 0 }}>
            {shareRows.map((row, idx) => (
              <View
                key={row.key}
                style={[styles.rowItem, idx > 0 ? styles.rowDivider : null]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowTitle}>{row.title}</Text>
                  <Text style={styles.rowSub}>{row.sub}</Text>
                </View>
                <View
                  style={[
                    styles.pill,
                    row.on ? { backgroundColor: "#E6F4EC" } : { backgroundColor: "#F3F0FF" },
                  ]}
                >
                  <Text
                    style={[
                      styles.pillText,
                      row.on ? { color: "#1B6E3C" } : { color: "#4B5565" },
                    ]}
                  >
                    {row.on ? "Shared" : "Not shared"}
                  </Text>
                </View>
              </View>
            ))}
          </View>
          <Text style={styles.footnote}>
            You can only view this. Only {firstName} can change it.
          </Text>
        </View>

        {/* 3. NOTIFICATIONS */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Notifications</Text>
          <View style={styles.rowItem}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle}>Chat messages</Text>
              <Text style={styles.rowSub}>You can mute these</Text>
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
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle}>Medicines, urgent alerts, visits</Text>
              <Text style={styles.rowSub}>Always on for safety</Text>
            </View>
            <View style={[styles.pill, { backgroundColor: "#EAE4FF" }]}>
              <Text style={[styles.pillText, { color: "#4520B8" }]}>Always on</Text>
            </View>
          </View>
        </View>

        {/* 4 & 5 & 6. HELP, PRIVACY, EMERGENCY, REPORTS & STORE */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Help and privacy</Text>

          <TouchableOpacity onPress={() => setPrivacyOpen(true)} style={styles.linkRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Privacy</Text>
              <Text style={styles.rowSub}>What you can see and how data is used</Text>
            </View>
            <ChevronRight size={18} color={theme.colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setEmergencyOpen(true)} style={[styles.linkRow, styles.rowDivider]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Emergency contact</Text>
              <Text style={styles.rowSub}>Who is told in a serious event</Text>
            </View>
            <ChevronRight size={18} color={theme.colors.textSecondary} />
          </TouchableOpacity>

          {onOpenAdminChat ? (
            <TouchableOpacity onPress={onOpenAdminChat} style={[styles.linkRow, styles.rowDivider]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Contact admin</Text>
                <Text style={styles.rowSub}>Ask for help or access</Text>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          ) : null}

          {shares.reports ? (
            <TouchableOpacity onPress={onOpenReports} style={[styles.linkRow, styles.rowDivider]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Visit reports</Text>
                <Text style={styles.rowSub}>View completed reports and PDFs</Text>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          ) : null}

          {onOpenStore ? (
            <TouchableOpacity onPress={onOpenStore} style={[styles.linkRow, styles.rowDivider]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Store</Text>
                <Text style={styles.rowSub}>Shop home care items and view orders</Text>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* 7. ACCOUNT */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Account</Text>

          <TouchableOpacity onPress={() => setPwOpen(true)} style={styles.linkRow}>
            <Text style={[styles.rowTitle, { flex: 1 }]}>Change password</Text>
            <ChevronRight size={18} color={theme.colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setConfirmLeave(true)} style={[styles.linkRow, styles.rowDivider]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: "#B42332" }]}>Leave this care circle</Text>
              <Text style={styles.rowSub}>{firstName} will be told</Text>
            </View>
            <ChevronRight size={18} color="#B42332" />
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setConfirmLogout(true)} style={[styles.linkRow, styles.rowDivider]}>
            <Text style={[styles.rowTitle, { color: "#B42332", flex: 1 }]}>Log out</Text>
            <ChevronRight size={18} color="#B42332" />
          </TouchableOpacity>
        </View>

        {/* 8. APP VERSION */}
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
              • <Text style={{ fontWeight: "700" }}>What you can see:</Text> Only the categories {firstName} has enabled above, plus urgent alerts and your shared Care Circle Chat.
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
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  avatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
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
    fontSize: 19,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  profileSub: {
    fontSize: 14.5,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  profileRole: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginTop: 1,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 8,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: theme.colors.textPrimary,
    marginBottom: 4,
  },
  rowItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 10,
  },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 12,
    minHeight: 48,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: "#EFEBF8",
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  rowSub: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillText: {
    fontSize: 14,
    fontWeight: "700",
  },
  footnote: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginTop: 4,
  },
  versionText: {
    textAlign: "center",
    fontSize: 14,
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
