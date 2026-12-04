import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { AlertTriangle, Calendar, CheckCircle2, ClipboardList, Pill, ShieldCheck } from "lucide-react-native";
import { CircularProgressRing } from "../../components/CircularProgressRing";
import { syncMedicineNotifications } from "../../notifications";
import { downloadAndShareVisitReportPdf } from "../../pdfReport";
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
  const [healthAlerts, setHealthAlerts] = useState<HealthAlertItem[]>([]);
  const [latestPlan, setLatestPlan] = useState<ApprovedPlanItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [busyVisitId, setBusyVisitId] = useState<number | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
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
  const medProgress = reminders.length > 0 ? doneMeds.length / reminders.length : 1;
  const medPct = reminders.length > 0 ? Math.round(medProgress * 100) : 100;

  const TIME_SLOTS = ["morning", "afternoon", "evening", "night", "when needed", "daily"];
  const groupedMeds: Record<string, ReminderItem[]> = {};
  for (const r of reminders) {
    const slot = (r.time_of_day || "daily").toLowerCase().trim();
    if (!groupedMeds[slot]) groupedMeds[slot] = [];
    groupedMeds[slot].push(r);
  }
  const orderedSlots = [
    ...TIME_SLOTS.filter((s) => groupedMeds[s]?.length),
    ...Object.keys(groupedMeds).filter((s) => !TIME_SLOTS.includes(s)),
  ];

  async function handleLatestPdf(mode: "download" | "share") {
    if (!latestCompleted || pdfBusy) return;
    setPdfBusy(true);
    setError("");
    try {
      await downloadAndShareVisitReportPdf(token, latestCompleted.id, mode);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not download report PDF");
    } finally {
      setPdfBusy(false);
    }
  }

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
            {/* Hero Daily Care Summary */}
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.xl,
                borderWidth: 1,
                borderColor: theme.colors.primarySoft,
                padding: 18,
                marginBottom: 12,
                flexDirection: "row",
                alignItems: "center",
                gap: 16,
                ...theme.shadow.elevated,
              }}
            >
              <CircularProgressRing
                progress={reminders.length > 0 ? medProgress : 0}
                size={80}
                strokeWidth={8}
                label={reminders.length > 0 ? `${medPct}%` : "0%"}
                sublabel="Doses"
                color={pendingMeds.length === 0 && reminders.length > 0 ? theme.colors.successText : theme.colors.primary}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: "800", color: theme.colors.textPrimary }}>
                  {reminders.length === 0
                    ? "Daily Care Summary"
                    : pendingMeds.length === 0
                      ? "All doses taken today!"
                      : `${pendingMeds.length} medicine dose${pendingMeds.length === 1 ? "" : "s"} due today`}
                </Text>
                <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 4, lineHeight: 19 }}>
                  {upcomingVisit
                    ? `Next visit: ${upcomingVisit.visit_date} at ${upcomingVisit.visit_time}`
                    : "No upcoming nurse visit scheduled."}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 }}>
                  <CheckCircle2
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
                    {latestPlan ? "Care Plan Approved" : "Care Plan Pending Review"}
                  </Text>
                </View>
              </View>
            </View>

            {/* Health Overview */}
            <SectionHeader title="Health Overview" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <HealthSummaryCard
                label="Today's Medicines"
                value={`${doneMeds.length}/${reminders.length}`}
                subtext={reminders.length === 0 ? "No doses today" : `${pendingMeds.length} remaining`}
                tone={pendingMeds.length === 0 && reminders.length > 0 ? "green" : "teal"}
                icon={<Pill size={15} color={theme.colors.primary} strokeWidth={2.2} />}
              />
              <HealthSummaryCard
                label="Next Visit"
                value={upcomingVisit ? upcomingVisit.visit_date.slice(5) : "None"}
                subtext={upcomingVisit ? upcomingVisit.visit_time : "No upcoming visit"}
                tone="blue"
                icon={<Calendar size={15} color={theme.colors.infoText} strokeWidth={2.2} />}
              />
              <HealthSummaryCard
                label="Latest Report"
                value={latestCompleted ? latestCompleted.visit_date.slice(5) : "—"}
                subtext={latestCompleted ? "Completed • PDF Ready" : "No reports yet"}
                tone="green"
                icon={<ClipboardList size={15} color={theme.colors.successText} strokeWidth={2.2} />}
              />
              <HealthSummaryCard
                label="Care Plan"
                value={latestPlan ? "Approved" : "Pending"}
                subtext={latestPlan?.approved_by_name || "Awaiting doctor"}
                tone={latestPlan ? "green" : "amber"}
                icon={
                  <ShieldCheck
                    size={15}
                    color={latestPlan ? theme.colors.successText : theme.colors.warningText}
                    strokeWidth={2.2}
                  />
                }
              />
            </View>

            {/* Today's / Next Visit */}
            <SectionHeader
              title={todaysVisits.length > 0 ? "Today's Visit" : "Next Upcoming Visit"}
              actionLabel="All Visits →"
              onAction={onOpenVisits}
            />
            {todaysVisits.length > 0 ? (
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
            ) : upcomingVisit ? (
              <VisitCard
                visit={upcomingVisit}
                busy={busyVisitId === upcomingVisit.id}
                onAccept={() => handleAcceptVisit(upcomingVisit.id)}
                onPropose={onOpenVisits}
                onViewReport={() => onSelectReport(upcomingVisit)}
              />
            ) : (
              <EmptyState
                icon={<Calendar size={26} color={theme.colors.primary} strokeWidth={2} />}
                title="No upcoming visits"
                description="View your Visits calendar to check past or scheduled appointments."
                actionLabel="Open Visits"
                onAction={onOpenVisits}
              />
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
              orderedSlots.map((slot) => (
                <View key={slot} style={{ marginBottom: 6 }}>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "700",
                      color: theme.colors.textSecondary,
                      textTransform: "uppercase",
                      marginBottom: 6,
                    }}
                  >
                    {slot}
                  </Text>
                  {groupedMeds[slot].map((r) => (
                    <MedicineCard
                      key={r.id}
                      reminder={r}
                      busy={busyId === r.id}
                      onMarkDone={r.done_today ? undefined : () => handleDone(r.id)}
                    />
                  ))}
                </View>
              ))
            )}

            {/* Health Alert Preview (genuine clinical & missed-dose alerts only) */}
            <SectionHeader title="Health Alerts" actionLabel="View All →" onAction={onOpenAlerts} />
            <TouchableOpacity
              onPress={onOpenAlerts}
              activeOpacity={0.85}
              style={{
                backgroundColor: healthAlerts.length > 0 ? theme.colors.warningBg : theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: healthAlerts.length > 0 ? theme.colors.warningBorder : theme.colors.border,
                padding: 16,
                marginBottom: 4,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  {healthAlerts.length > 0 ? (
                    <AlertTriangle size={18} color={theme.colors.warningText} strokeWidth={2.2} />
                  ) : null}
                  <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                    {healthAlerts.length > 0
                      ? `${healthAlerts.length} health alert${healthAlerts.length === 1 ? "" : "s"} need attention`
                      : "No active health alerts"}
                  </Text>
                </View>
                <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primary }}>Open →</Text>
              </View>
              <Text numberOfLines={2} style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 4 }}>
                {healthAlerts[0]?.title
                  ? `${healthAlerts[0].title}: ${healthAlerts[0].message}`
                  : "Your vitals and medication schedule are up to date."}
              </Text>
            </TouchableOpacity>

            {/* Recent Report */}
            <SectionHeader title="Recent Medical Report" actionLabel="All Reports →" onAction={onOpenReports} />
            {!latestCompleted ? (
              <EmptyState
                icon={<ClipboardList size={26} color={theme.colors.primary} strokeWidth={2} />}
                title="No completed reports yet"
                description="After your nurse completes a visit, your report will appear here."
              />
            ) : (
              <ReportCard
                visit={latestCompleted}
                pdfBusy={pdfBusy}
                onPress={() => onSelectReport(latestCompleted)}
                onDownloadPdf={() => handleLatestPdf("download")}
                onSharePdf={() => handleLatestPdf("share")}
              />
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
