import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Calendar, ClipboardList, Pill } from "lucide-react-native";
import { syncMedicineNotifications } from "../../notifications";
import {
  acceptVisit,
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchNotifications,
  fetchPatientMe,
  fetchReminders,
  fetchVisits,
  getLocalIsoDate,
  markReminderDone,
  NotificationItem,
  ReminderItem,
  Visit,
} from "../../api";
import { HealthSummaryCard, MedicineCard, ReportCard, VisitCard } from "../../components/Cards";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { theme } from "../../theme";

export default function PatientTodayScreen({
  token,
  patientName,
  onOpenVisits,
  onOpenReports,
  onSelectReport,
  onOpenPlan,
  onOpenAlerts,
  onOpenNotifications,
  onOpenSettings,
}: {
  token: string;
  patientName: string;
  onOpenVisits: () => void;
  onOpenReports: () => void;
  onSelectReport: (v: Visit) => void;
  onOpenPlan: () => void;
  onOpenAlerts: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
}) {
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [latestPlan, setLatestPlan] = useState<ApprovedPlanItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [busyVisitId, setBusyVisitId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [r, v, n, me] = await Promise.all([
        fetchReminders(token),
        fetchVisits(token),
        fetchNotifications(token),
        fetchPatientMe(token).catch(() => null),
      ]);
      setReminders(r);
      setVisits(v);
      setNotifs(n);
      syncMedicineNotifications(r).catch(() => {});
      if (me?.id) {
        const plans = await fetchApprovedPlans(token, me.id).catch(() => []);
        setLatestPlan(plans[0] || null);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load today's care summary");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleDone(id: number) {
    if (busyId !== null) return;
    setBusyId(id);
    setError("");
    try {
      await markReminderDone(token, id);
      setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, done_today: true } : r)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark dose done");
    } finally {
      setBusyId(null);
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

  const todayStr = getLocalIsoDate();
  const todaysVisits = visits.filter((v) => v.visit_date === todayStr);
  const upcomingVisit = visits.find(
    (v) => v.visit_date >= todayStr && v.status !== "COMPLETED" && v.status !== "CANCELLED"
  );
  const completedVisits = visits.filter((v) => v.status === "COMPLETED");
  const latestCompleted = completedVisits[0] || null;
  const unreadNotifs = notifs.filter((n) => !n.is_read);
  const pendingMeds = reminders.filter((r) => !r.done_today);
  const doneMeds = reminders.filter((r) => r.done_today);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        patientName={patientName}
        showGreeting
        unreadCount={unreadNotifs.length}
        onOpenNotifications={onOpenNotifications}
        onOpenSettings={onOpenSettings}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={4} />
        ) : (
          <>
            {/* Health Overview */}
            <SectionHeader title="Health Overview" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <HealthSummaryCard
                label="Today's Medicines"
                value={`${doneMeds.length}/${reminders.length}`}
                subtext={reminders.length === 0 ? "No doses today" : `${pendingMeds.length} remaining`}
                tone={pendingMeds.length === 0 && reminders.length > 0 ? "green" : "teal"}
              />
              <HealthSummaryCard
                label="Next Visit"
                value={upcomingVisit ? upcomingVisit.visit_date.slice(5) : "None"}
                subtext={upcomingVisit ? upcomingVisit.visit_time : "No upcoming visit"}
                tone="blue"
              />
              <HealthSummaryCard
                label="Last Completed"
                value={latestCompleted ? latestCompleted.visit_date.slice(5) : "—"}
                subtext={latestCompleted ? latestCompleted.nurse_name || "Visit done" : "No reports yet"}
                tone="green"
              />
              <HealthSummaryCard
                label="Care Plan"
                value={latestPlan ? "Approved" : "Pending"}
                subtext={latestPlan?.approved_by_name || "Awaiting doctor"}
                tone={latestPlan ? "green" : "amber"}
              />
            </View>

            {/* Today's Visit */}
            <SectionHeader title="Today's Visit" actionLabel="All Visits →" onAction={onOpenVisits} />
            {todaysVisits.length === 0 ? (
              <EmptyState
                icon={<Calendar size={26} color={theme.colors.primary} strokeWidth={2} />}
                title="No visit scheduled today"
                description="View your Visits calendar to check upcoming appointments."
                actionLabel="Open Visits"
                onAction={onOpenVisits}
              />
            ) : (
              todaysVisits.map((v) => (
                <VisitCard
                  key={v.id}
                  visit={v}
                  busy={busyVisitId === v.id}
                  onAccept={() => handleAcceptVisit(v.id)}
                  onPropose={onOpenVisits}
                  onViewReport={() => onSelectReport(v)}
                />
              ))
            )}

            {/* Today's Medicines */}
            <SectionHeader title="Today's Medicines" actionLabel="My Plan →" onAction={onOpenPlan} />
            {reminders.length === 0 ? (
              <EmptyState
                icon={<Pill size={26} color={theme.colors.primary} strokeWidth={2} />}
                title="No medicine reminders today"
                description="Daily medicine checklists appear once your care plan is approved."
              />
            ) : (
              <>
                {pendingMeds.map((r) => (
                  <MedicineCard
                    key={r.id}
                    reminder={r}
                    busy={busyId === r.id}
                    onMarkDone={() => handleDone(r.id)}
                  />
                ))}
                {doneMeds.map((r) => (
                  <MedicineCard key={r.id} reminder={r} />
                ))}
              </>
            )}

            {/* Health Alert Preview */}
            <SectionHeader title="Alerts & Updates" actionLabel="View All →" onAction={onOpenAlerts} />
            <TouchableOpacity
              onPress={onOpenAlerts}
              activeOpacity={0.85}
              style={{
                backgroundColor: unreadNotifs.length > 0 ? theme.colors.warningBg : theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: unreadNotifs.length > 0 ? theme.colors.warningBorder : theme.colors.border,
                padding: 16,
                marginBottom: 4,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {unreadNotifs.length > 0
                    ? `${unreadNotifs.length} unread update${unreadNotifs.length === 1 ? "" : "s"}`
                    : "All caught up"}
                </Text>
                <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primary }}>Open →</Text>
              </View>
              <Text numberOfLines={2} style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 4 }}>
                {unreadNotifs[0]?.text || notifs[0]?.text || "No alerts or notifications yet."}
              </Text>
            </TouchableOpacity>

            {/* Recent Report */}
            <SectionHeader title="Recent Report" actionLabel="All Reports →" onAction={onOpenReports} />
            {!latestCompleted ? (
              <EmptyState
                icon={<ClipboardList size={26} color={theme.colors.primary} strokeWidth={2} />}
                title="No completed reports yet"
                description="After your nurse completes a visit, your report will appear here."
              />
            ) : (
              <ReportCard visit={latestCompleted} onPress={() => onSelectReport(latestCompleted)} />
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
