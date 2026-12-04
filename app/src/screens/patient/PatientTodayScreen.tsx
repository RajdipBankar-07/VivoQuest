import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Pill,
  ShieldCheck,
} from "lucide-react-native";
import {
  acceptVisit,
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchHealthAlerts,
  fetchNotifications,
  fetchPatientMe,
  fetchReminders,
  fetchVisits,
  getLocalIsoDate,
  HealthAlertItem,
  markReminderDone,
  NotificationItem,
  ReminderItem,
  Visit,
} from "../../api";
import { CircularProgressRing } from "../../components/CircularProgressRing";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { getSlotScheduleInfo, syncMedicineNotifications } from "../../notifications";
import { theme } from "../../theme";

const PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  review: 3,
  attention: 2,
  info: 1,
};

export default function PatientTodayScreen({
  token,
  patientName,
  onOpenVisits,
  onSelectReport,
  onOpenPlan,
  onOpenAlerts,
  onOpenNotifications,
  onOpenSettings,
}: {
  token: string;
  patientName: string;
  onOpenVisits: () => void;
  onOpenReports?: () => void;
  onSelectReport: (v: Visit) => void;
  onOpenPlan: () => void;
  onOpenAlerts: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
}) {
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [healthAlerts, setHealthAlerts] = useState<HealthAlertItem[]>([]);
  const [latestPlan, setLatestPlan] = useState<ApprovedPlanItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyDoseId, setBusyDoseId] = useState<number | null>(null);
  const [busyVisitId, setBusyVisitId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [r, v, n, a, me] = await Promise.all([
        fetchReminders(token),
        fetchVisits(token),
        fetchNotifications(token),
        fetchHealthAlerts(token, "unread").catch(() => []),
        fetchPatientMe(token).catch(() => null),
      ]);
      setReminders(r);
      setVisits(v);
      setNotifs(n);
      setHealthAlerts(a);
      syncMedicineNotifications(r).catch(() => {});
      if (me?.id) {
        const plans = await fetchApprovedPlans(token, me.id).catch(() => []);
        setLatestPlan(plans[0] || null);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load today's summary");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleMarkDoseDone(id: number) {
    if (busyDoseId !== null) return;
    setBusyDoseId(id);
    setError("");
    try {
      await markReminderDone(token, id);
      setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, done_today: true } : r)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark dose taken");
    } finally {
      setBusyDoseId(null);
    }
  }

  async function handleAcceptVisit(visitId: number) {
    if (busyVisitId !== null) return;
    setBusyVisitId(visitId);
    setError("");
    try {
      const updated = await acceptVisit(token, visitId);
      setVisits((prev) => prev.map((v) => (v.id === visitId ? updated : v)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not accept visit");
    } finally {
      setBusyVisitId(null);
    }
  }

  // Separate medication doses from daily care tasks (never combine unrelated totals)
  const medReminders = reminders.filter((r) => (r.reminder_type || "medicine") === "medicine");
  const careReminders = reminders.filter((r) => (r.reminder_type || "medicine") !== "medicine");
  const doneMeds = medReminders.filter((r) => r.done_today);
  const pendingMeds = medReminders.filter((r) => !r.done_today);
  const doneCare = careReminders.filter((r) => r.done_today);

  const medProgress = medReminders.length > 0 ? doneMeds.length / medReminders.length : 0;
  const medPct = medReminders.length > 0 ? Math.round(medProgress * 100) : 0;

  // Next due medicine ordered by slot time
  const nextDueMed = [...pendingMeds].sort(
    (a, b) =>
      getSlotScheduleInfo(a.time_of_day, a.timing, false).sortHour -
      getSlotScheduleInfo(b.time_of_day, b.timing, false).sortHour
  )[0] || null;
  const nextDueInfo = nextDueMed
    ? getSlotScheduleInfo(nextDueMed.time_of_day, nextDueMed.timing, false)
    : null;

  // Prioritized unread health alert
  const topAlert = [...healthAlerts].sort((a, b) => {
    const rA = (a.is_critical ? 10 : 0) + (PRIORITY_RANK[a.priority] || 0);
    const rB = (b.is_critical ? 10 : 0) + (PRIORITY_RANK[b.priority] || 0);
    return rB - rA;
  })[0] || null;

  const todayStr = getLocalIsoDate();
  const nextVisit =
    visits.find((v) => v.visit_date === todayStr && v.status !== "CANCELLED") ||
    visits.find((v) => v.visit_date > todayStr && v.status !== "COMPLETED" && v.status !== "CANCELLED") ||
    null;
  const latestCompleted = visits.find((v) => v.status === "COMPLETED") || null;
  const unreadNotifCount = notifs.filter((n) => !n.is_read).length;

  const alertTone = topAlert?.is_critical || topAlert?.priority === "urgent"
    ? { bg: theme.colors.dangerBg, border: theme.colors.dangerBorder, text: theme.colors.dangerText }
    : topAlert
      ? { bg: theme.colors.warningBg, border: theme.colors.warningBorder, text: theme.colors.warningText }
      : { bg: theme.colors.successBg, border: theme.colors.successBorder, text: theme.colors.successText };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        patientName={patientName}
        showGreeting
        unreadCount={unreadNotifCount}
        onOpenNotifications={onOpenNotifications}
        onOpenSettings={onOpenSettings}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={4} />
        ) : (
          <>
            {/* 1. Health Alert Summary (full-card tap -> Health Alerts) */}
            <TouchableOpacity
              onPress={onOpenAlerts}
              activeOpacity={0.82}
              style={{
                backgroundColor: alertTone.bg,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: alertTone.border,
                padding: 15,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                ...theme.shadow.card,
              }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 11,
                  backgroundColor: "#FFFFFF",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {topAlert ? (
                  <AlertTriangle size={20} color={alertTone.text} strokeWidth={2.3} />
                ) : (
                  <CheckCircle2 size={20} color={alertTone.text} strokeWidth={2.3} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: "800", color: alertTone.text }}>
                  {topAlert
                    ? `${healthAlerts.length} Unread Health Alert${healthAlerts.length === 1 ? "" : "s"}`
                    : "No Active Health Alerts"}
                </Text>
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 13, color: theme.colors.textPrimary, marginTop: 2, lineHeight: 18 }}
                >
                  {topAlert
                    ? `${topAlert.title} — ${topAlert.message}`
                    : "Your vitals and medication schedule have no unread alerts."}
                </Text>
              </View>
              <ChevronRight size={18} color={alertTone.text} strokeWidth={2.2} />
            </TouchableOpacity>

            {/* 2. Daily Care & Medication Progress (full-card tap -> My Plan) */}
            <TouchableOpacity
              onPress={onOpenPlan}
              activeOpacity={0.85}
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.xl,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 18,
                ...theme.shadow.elevated,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
                <CircularProgressRing
                  progress={medProgress}
                  size={78}
                  strokeWidth={8}
                  label={medReminders.length > 0 ? `${doneMeds.length}/${medReminders.length}` : "—"}
                  sublabel={medReminders.length > 0 ? `${medPct}%` : "Meds"}
                  color={
                    medReminders.length > 0 && pendingMeds.length === 0
                      ? theme.colors.successText
                      : theme.colors.primary
                  }
                />
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: 16, fontWeight: "800", color: theme.colors.textPrimary }}>
                      Today&apos;s Care
                    </Text>
                    <ChevronRight size={18} color={theme.colors.textSecondary} strokeWidth={2} />
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Pill size={14} color={theme.colors.primary} strokeWidth={2.2} />
                    <Text style={{ fontSize: 13, color: theme.colors.textPrimary, fontWeight: "600", flex: 1 }}>
                      {medReminders.length === 0
                        ? "No medicines scheduled today"
                        : pendingMeds.length === 0
                          ? `All ${medReminders.length} doses taken today`
                          : `${doneMeds.length} of ${medReminders.length} doses taken`}
                    </Text>
                  </View>

                  {careReminders.length > 0 ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <CheckCircle2 size={14} color={theme.colors.infoText} strokeWidth={2.2} />
                      <Text style={{ fontSize: 13, color: theme.colors.textSecondary, flex: 1 }}>
                        Daily care tasks: {doneCare.length} of {careReminders.length} done
                      </Text>
                    </View>
                  ) : null}

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <ShieldCheck
                      size={14}
                      color={latestPlan ? theme.colors.successText : theme.colors.warningText}
                      strokeWidth={2.2}
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "700",
                        color: latestPlan ? theme.colors.successText : theme.colors.warningText,
                      }}
                    >
                      {latestPlan
                        ? `Plan Approved${latestPlan.approved_by_name ? ` • ${latestPlan.approved_by_name}` : ""}`
                        : "Care Plan Pending Approval"}
                    </Text>
                  </View>
                </View>
              </View>

              {nextDueMed && nextDueInfo ? (
                <View
                  style={{
                    marginTop: 14,
                    paddingTop: 12,
                    borderTopWidth: 1,
                    borderTopColor: theme.colors.border,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, fontWeight: "700", color: theme.colors.textSecondary, textTransform: "uppercase" }}>
                      {nextDueInfo.doseState === "MISSED" ? "Overdue Dose" : "Next Dose Due"} • {nextDueInfo.timeText}
                    </Text>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 2 }}>
                      {nextDueMed.title}
                      {nextDueMed.dose ? ` (${nextDueMed.dose})` : ""}
                    </Text>
                  </View>
                  <TouchableOpacity
                    disabled={busyDoseId === nextDueMed.id}
                    onPress={() => handleMarkDoseDone(nextDueMed.id)}
                    style={{
                      backgroundColor: theme.colors.primary,
                      borderRadius: theme.radii.md,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      opacity: busyDoseId === nextDueMed.id ? 0.6 : 1,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>
                      {busyDoseId === nextDueMed.id ? "Saving..." : "Mark Taken"}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </TouchableOpacity>

            {/* 3. Next Important Visit (full-card tap -> Visits or Report) */}
            <TouchableOpacity
              onPress={() => {
                if (nextVisit?.status === "COMPLETED") onSelectReport(nextVisit);
                else onOpenVisits();
              }}
              activeOpacity={0.85}
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                ...theme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      backgroundColor: theme.colors.infoBg,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Calendar size={19} color={theme.colors.infoText} strokeWidth={2.2} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.textSecondary, textTransform: "uppercase" }}>
                      {nextVisit?.visit_date === todayStr ? "Today's Nurse Visit" : "Next Nurse Visit"}
                    </Text>
                    <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 2 }}>
                      {nextVisit ? `${nextVisit.visit_date} • ${nextVisit.visit_time}` : "No upcoming visit"}
                    </Text>
                  </View>
                </View>
                {nextVisit ? <StatusBadge status={nextVisit.status} /> : <ChevronRight size={18} color={theme.colors.textSecondary} />}
              </View>

              {nextVisit ? (
                <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 8 }}>
                  Nurse: {nextVisit.nurse_name || "Assigned soon"}
                </Text>
              ) : null}

              {nextVisit && nextVisit.status !== "COMPLETED" && nextVisit.status !== "CANCELLED" && nextVisit.status !== "UNASSIGNED" && !nextVisit.patient_accepted ? (
                <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                  <TouchableOpacity
                    disabled={busyVisitId === nextVisit.id}
                    onPress={() => handleAcceptVisit(nextVisit.id)}
                    style={{
                      flex: 1,
                      backgroundColor: theme.colors.primary,
                      borderRadius: theme.radii.md,
                      paddingVertical: 10,
                      alignItems: "center",
                      opacity: busyVisitId === nextVisit.id ? 0.6 : 1,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
                      {busyVisitId === nextVisit.id ? "Please wait..." : "Accept Visit"}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </TouchableOpacity>

            {/* 4. Latest Medical Report Compact Row (full-card tap -> Report Detail) */}
            {latestCompleted ? (
              <TouchableOpacity
                onPress={() => onSelectReport(latestCompleted)}
                activeOpacity={0.85}
                style={{
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 15,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  ...theme.shadow.card,
                }}
              >
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    backgroundColor: theme.colors.primaryTint,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ClipboardList size={19} color={theme.colors.primary} strokeWidth={2.2} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.textSecondary, textTransform: "uppercase" }}>
                    Latest Medical Report
                  </Text>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 2 }}>
                    Visit #{latestCompleted.id} • {latestCompleted.visit_date}
                  </Text>
                </View>
                <ChevronRight size={18} color={theme.colors.primary} strokeWidth={2.3} />
              </TouchableOpacity>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
