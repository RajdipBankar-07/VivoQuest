import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Calendar, Check, Clock, Shield } from "lucide-react-native";
import {
  acceptVisit,
  fetchFamilyMe,
  fetchVisits,
  proposeVisitTime,
  Visit,
} from "../../api";
import { FamilyHeader } from "../../components/FamilyHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { styles } from "../../styles";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

function getDisplayStatus(v: Visit): { label: string; bg: string; color: string } {
  const st = (v.status || "").toUpperCase();
  if (st === "COMPLETED") return { label: "Completed", bg: "#E8F5E9", color: "#1B6E2D" };
  if (st === "CANCELLED") return { label: "Cancelled", bg: "#FDECEC", color: "#B3261E" };
  if (v.finished_at) return { label: "Visit done, report pending", bg: "#FFF4E5", color: "#9A5B00" };
  if (st === "CONFIRMED" || (v.nurse_accepted && v.patient_accepted)) {
    return { label: "Confirmed", bg: "#E8F5E9", color: "#1B6E2D" };
  }
  if (st === "PROPOSED") return { label: "New time proposed", bg: "#FFF4E5", color: "#9A5B00" };
  return { label: "Pending", bg: "#EDE7FF", color: "#3F1FA8" };
}

export default function FamilyVisitsScreen({
  token,
  topInset,
  unreadCount = 0,
  onOpenNotifications,
  onOpenAdminChat,
  onLogout,
  onSelectReport,
}: {
  token: string;
  topInset?: number;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  onOpenAdminChat?: () => void;
  onLogout?: () => void;
  onSelectReport?: (v: Visit) => void;
}) {
  const [patientName, setPatientName] = useState("");
  const [canViewVisits, setCanViewVisits] = useState(true);
  const [canViewReports, setCanViewReports] = useState(false);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [proposeTarget, setProposeTarget] = useState<Visit | null>(null);
  const [propDate, setPropDate] = useState("");
  const [propTime, setPropTime] = useState("");
  const [propReason, setPropReason] = useState("");
  const [propBusy, setPropBusy] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const me = await fetchFamilyMe(token);
        setPatientName(me.patient_name);
        const allowVisits = Boolean(me.can_view_visits);
        setCanViewVisits(allowVisits);
        setCanViewReports(Boolean(me.can_view_reports));
        if (allowVisits) {
          setVisits(await fetchVisits(token));
        } else {
          setVisits([]);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load visits");
      } finally {
        setLoading(false);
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
    setTimeout(() => setToast(""), 2500);
  }

  async function handleAccept(v: Visit) {
    if (busyId !== null) return;
    setBusyId(v.id);
    setError("");
    try {
      const updated = await acceptVisit(token, v.id, v.proposal_version ?? 0);
      setVisits((prev) => prev.map((item) => (item.id === v.id ? updated : item)));
      showToast(updated.accepted_by_name ? `Accepted by ${updated.accepted_by_name}` : "Visit accepted");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not accept visit");
      await load(true);
    } finally {
      setBusyId(null);
    }
  }

  function openProposeModal(v: Visit) {
    setProposeTarget(v);
    setPropDate(v.visit_date.slice(0, 10));
    setPropTime(v.visit_time);
    setPropReason("");
  }

  async function submitProposal() {
    if (!proposeTarget || propBusy) return;
    if (!propDate.trim() || !propTime.trim() || !propReason.trim()) {
      setError("Please enter date, time, and reason.");
      return;
    }
    setPropBusy(true);
    setError("");
    try {
      const updated = await proposeVisitTime(
        token,
        proposeTarget.id,
        propDate.trim(),
        propTime.trim(),
        propReason.trim()
      );
      setVisits((prev) => prev.map((item) => (item.id === proposeTarget.id ? updated : item)));
      setProposeTarget(null);
      showToast("New time proposed");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not propose new time");
    } finally {
      setPropBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FamilyHeader
        topInset={topInset}
        unreadCount={unreadCount}
        patientFirstName={(patientName || "Patient").split(" ")[0]}
        onOpenNotifications={onOpenNotifications}
        onOpenAdminChat={onOpenAdminChat}
        onLogout={onLogout}
      />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
        {toast ? (
          <View
            style={{
              backgroundColor: theme.colors.successBg,
              borderColor: theme.colors.successBorder,
              borderWidth: 1,
              borderRadius: theme.radii.md,
              padding: 12,
            }}
          >
            <Text style={{ color: theme.colors.successText, fontWeight: "700" }}>{toast}</Text>
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={3} />
        ) : !canViewVisits ? (
          <EmptyState
            icon={<Shield size={24} color={theme.colors.primary} />}
            title="Visits are hidden"
            description={`${patientName || "The patient"} has turned off "Visits and nurse" access.`}
          />
        ) : visits.length === 0 ? (
          <EmptyState
            icon={<Calendar size={24} color={theme.colors.primary} />}
            title="No visits yet"
            description="Scheduled visits will appear here."
          />
        ) : (
          visits.map((v) => {
            const stInfo = getDisplayStatus(v);
            const isLocked = v.status === "COMPLETED" || v.status === "CANCELLED" || v.status === "UNASSIGNED";
            const canActOnVisit = !isLocked && !v.finished_at && !v.patient_accepted;
            const isProposal = v.status === "PROPOSED";

            return (
              <View
                key={v.id}
                style={{
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 16,
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, fontWeight: "800", color: theme.colors.textPrimary }}>
                      {formatFriendlyDate(v.visit_date, "en")} • {v.visit_time}
                    </Text>
                    {v.nurse_name ? (
                      <Text style={{ fontSize: 13.5, color: theme.colors.textSecondary, marginTop: 2 }}>
                        Nurse: {v.nurse_name}
                      </Text>
                    ) : null}
                    {v.arrived_at ? (
                      <Text style={{ fontSize: 12.5, color: theme.colors.primaryDark, marginTop: 2, fontWeight: "600" }}>
                        Nurse arrived: {new Date(v.arrived_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </Text>
                    ) : null}
                    {v.finished_at ? (
                      <Text style={{ fontSize: 12.5, color: theme.colors.successText, marginTop: 2, fontWeight: "600" }}>
                        Visit finished: {new Date(v.finished_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </Text>
                    ) : null}
                  </View>
                  <View
                    style={{
                      backgroundColor: stInfo.bg,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 999,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: "700", color: stInfo.color }}>
                      {stInfo.label}
                    </Text>
                  </View>
                </View>

                {/* New time proposed banner */}
                {isProposal && !v.patient_accepted ? (
                  <View
                    style={{
                      backgroundColor: "#FFF8EB",
                      borderColor: "#F6D58E",
                      borderWidth: 1,
                      borderRadius: 12,
                      padding: 12,
                      gap: 4,
                    }}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#9A5B00" }}>
                      New time, please confirm
                    </Text>
                    {v.previous_visit_date || v.previous_visit_time ? (
                      <Text style={{ fontSize: 12.5, color: "#7C4A00" }}>
                        Old: {formatFriendlyDate(v.previous_visit_date || v.visit_date, "en")} • {v.previous_visit_time || v.visit_time}
                      </Text>
                    ) : null}
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#7C4A00" }}>
                      New: {formatFriendlyDate(v.visit_date, "en")} • {v.visit_time}
                    </Text>
                    {v.change_reason ? (
                      <Text style={{ fontSize: 12, color: "#7C4A00" }}>Reason: {v.change_reason}</Text>
                    ) : null}
                  </View>
                ) : null}

                {/* Accepted by <name> */}
                {v.accepted_by_name ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Check size={14} color={theme.colors.successText} />
                    <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.successText }}>
                      Accepted by {v.accepted_by_name}
                    </Text>
                  </View>
                ) : null}

                {/* Accept / Choose another time buttons on card */}
                {canActOnVisit ? (
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => handleAccept(v)}
                      disabled={busyId === v.id}
                      style={{
                        flex: 1,
                        minHeight: 44,
                        borderRadius: 12,
                        backgroundColor: theme.colors.primary,
                        alignItems: "center",
                        justifyContent: "center",
                        paddingHorizontal: 12,
                      }}
                    >
                      {busyId === v.id ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={{ fontSize: 14, fontWeight: "800", color: "#FFFFFF" }}>
                          Accept
                        </Text>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => openProposeModal(v)}
                      style={{
                        flex: 1,
                        minHeight: 44,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: theme.colors.border,
                        backgroundColor: "#FAF9FE",
                        alignItems: "center",
                        justifyContent: "center",
                        paddingHorizontal: 12,
                        flexDirection: "row",
                        gap: 6,
                      }}
                    >
                      <Clock size={15} color={theme.colors.primaryDark} />
                      <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.colors.primaryDark }}>
                        Choose another time
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {v.status === "COMPLETED" && canViewReports && onSelectReport ? (
                  <TouchableOpacity
                    onPress={() => onSelectReport(v)}
                    style={{
                      minHeight: 42,
                      borderRadius: 12,
                      backgroundColor: theme.colors.primarySoft,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.colors.primaryDark }}>
                      View Report
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={Boolean(proposeTarget)} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }}>
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              padding: 20,
              gap: 12,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: theme.colors.textPrimary }}>
              Choose another time
            </Text>
            <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.input}
              value={propDate}
              onChangeText={setPropDate}
              placeholder="2026-12-20"
            />
            <Text style={styles.label}>Time (e.g. 11:00 AM)</Text>
            <TextInput
              style={styles.input}
              value={propTime}
              onChangeText={setPropTime}
              placeholder="11:00 AM"
            />
            <Text style={styles.label}>Reason</Text>
            <TextInput
              style={styles.input}
              value={propReason}
              onChangeText={setPropReason}
              placeholder="Why do you need another time?"
            />
            <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
              <TouchableOpacity
                onPress={() => setProposeTarget(null)}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: theme.colors.textSecondary }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitProposal}
                disabled={propBusy}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 12,
                  backgroundColor: theme.colors.primary,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontWeight: "800", color: "#FFFFFF" }}>
                  {propBusy ? "Sending..." : "Propose Time"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
