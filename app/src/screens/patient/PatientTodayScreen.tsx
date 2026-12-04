import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  MessageCircle,
  Pill,
  Stethoscope,
  UserCheck,
  Users,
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
  PatientMeInfo,
  ReminderItem,
  Visit,
} from "../../api";
import { CircularProgressRing } from "../../components/CircularProgressRing";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { AppLang, STRINGS } from "../../i18n";
import { getSlotScheduleInfo, syncMedicineNotifications } from "../../notifications";
import { theme } from "../../theme";

const PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  review: 3,
  attention: 2,
  info: 1,
};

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

export default function PatientTodayScreen({
  token,
  patientName,
  lang = "en",
  onToggleLang,
  onOpenVisits,
  onSelectVisit,
  onOpenReports,
  onSelectReport,
  onOpenPlan,
  onOpenAlerts,
  onOpenMessages,
  onOpenFamily,
  onOpenNotifications,
  onOpenSettings,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  onToggleLang?: () => void;
  onOpenVisits: () => void;
  onSelectVisit?: (v: Visit) => void;
  onOpenReports: () => void;
  onSelectReport: (v: Visit) => void;
  onOpenPlan: () => void;
  onOpenAlerts: () => void;
  onOpenMessages: () => void;
  onOpenFamily: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
}) {
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [healthAlerts, setHealthAlerts] = useState<HealthAlertItem[]>([]);
  const [patientMe, setPatientMe] = useState<PatientMeInfo | null>(null);
  const [latestPlan, setLatestPlan] = useState<ApprovedPlanItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyDoseId, setBusyDoseId] = useState<number | null>(null);
  const [busyVisitId, setBusyVisitId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const t = STRINGS[lang];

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
      setPatientMe(me);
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

  async function handleMarkDone(id: number) {
    if (busyDoseId !== null) return;
    setBusyDoseId(id);
    setError("");
    try {
      await markReminderDone(token, id);
      setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, done_today: true } : r)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark item done");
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

  const hr = new Date().getHours();
  const greetingText = hr < 12 ? t.goodMorning : hr < 17 ? t.goodAfternoon : t.goodEvening;
  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

  const doneAll = reminders.filter((r) => r.done_today);
  const pendingAll = reminders.filter((r) => !r.done_today);
  const totalPct = reminders.length > 0 ? Math.round((doneAll.length / reminders.length) * 100) : 0;
  const allCompleted = reminders.length > 0 && pendingAll.length === 0;

  const sortedChecklist = [...reminders]
    .sort((a, b) => {
      if (a.done_today !== b.done_today) return a.done_today ? 1 : -1;
      return (
        getSlotScheduleInfo(a.time_of_day, a.timing, a.done_today).sortHour -
        getSlotScheduleInfo(b.time_of_day, b.timing, b.done_today).sortHour
      );
    })
    .slice(0, 5);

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

  const assignedNurseName = patientMe?.assigned_nurse_name || nextVisit?.nurse_name || "";
  const doctorName = patientMe?.treating_doctor_name || latestPlan?.approved_by_name || "";

  const quickActions = [
    { key: "plan", label: t.myPlan, icon: Pill, onPress: onOpenPlan },
    { key: "msgs", label: t.message, icon: MessageCircle, onPress: onOpenMessages },
    { key: "reports", label: t.reports, icon: ClipboardList, onPress: onOpenReports },
    { key: "visits", label: t.visits, icon: Calendar, onPress: onOpenVisits },
    { key: "family", label: t.family, icon: Users, onPress: onOpenFamily },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        patientName={patientName}
        showGreeting
        greetingText={greetingText}
        dateLabel={dateLabel}
        langChip={t.chip}
        onToggleLang={onToggleLang}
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
            {/* 1. Health Alert Banner (tappable -> Health Alerts) */}
            {topAlert ? (
              <TouchableOpacity
                onPress={onOpenAlerts}
                activeOpacity={0.85}
                style={{
                  backgroundColor: alertTone.bg,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: alertTone.border,
                  padding: 14,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    backgroundColor: "#FFFFFF",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <AlertTriangle size={19} color={alertTone.text} strokeWidth={2.3} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: alertTone.text }}>
                    {healthAlerts.length} {t.healthAlerts}
                  </Text>
                  <Text numberOfLines={2} style={{ fontSize: 13, color: theme.colors.textPrimary, marginTop: 2 }}>
                    {topAlert.title} — {topAlert.message}
                  </Text>
                </View>
                <ChevronRight size={17} color={alertTone.text} />
              </TouchableOpacity>
            ) : null}

            {/* 2. Hero Next Visit Card (Prototype-inspired Deep Teal focal card) */}
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => {
                if (nextVisit && onSelectVisit) onSelectVisit(nextVisit);
                else onOpenVisits();
              }}
              style={{
                backgroundColor: theme.colors.primary,
                borderRadius: theme.radii.xl,
                padding: 18,
                ...theme.shadow.elevated,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.primarySoft, letterSpacing: 1.4, textTransform: "uppercase" }}>
                  {t.nextVisit}
                </Text>
                {nextVisit ? (
                  <View style={{ backgroundColor: "rgba(255,255,255,0.2)", borderRadius: theme.radii.full, paddingHorizontal: 10, paddingVertical: 4 }}>
                    <Text style={{ fontSize: 12, fontWeight: "600", color: "#FFFFFF" }}>{nextVisit.status}</Text>
                  </View>
                ) : null}
              </View>

              <Text style={{ fontSize: 24, fontWeight: "700", color: "#FFFFFF", marginTop: 8 }}>
                {nextVisit ? `${nextVisit.visit_date} • ${nextVisit.visit_time}` : "No upcoming visit"}
              </Text>

              {nextVisit ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 }}>
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: "#FFFFFF",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primary }}>
                      {getInitials(nextVisit.nurse_name || "RN")}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                      {nextVisit.nurse_name || "Assigned soon"}
                    </Text>
                    <Text style={{ fontSize: 12, color: theme.colors.primarySoft }}>Home Care Visit</Text>
                  </View>
                </View>
              ) : null}

              <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                <TouchableOpacity
                  onPress={() => {
                    if (nextVisit && onSelectVisit) onSelectVisit(nextVisit);
                    else onOpenVisits();
                  }}
                  style={{
                    flex: 1,
                    backgroundColor: "#FFFFFF",
                    borderRadius: theme.radii.md,
                    paddingVertical: 10,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: theme.colors.primary, fontSize: 13, fontWeight: "700" }}>
                    {nextVisit ? "View Details" : "Open Calendar"}
                  </Text>
                </TouchableOpacity>
                {nextVisit && nextVisit.status !== "COMPLETED" && nextVisit.status !== "CANCELLED" && nextVisit.status !== "UNASSIGNED" && !nextVisit.patient_accepted ? (
                  <TouchableOpacity
                    disabled={busyVisitId === nextVisit.id}
                    onPress={() => handleAcceptVisit(nextVisit.id)}
                    style={{
                      flex: 1,
                      backgroundColor: "rgba(255,255,255,0.2)",
                      borderRadius: theme.radii.md,
                      borderWidth: 1,
                      borderColor: "rgba(255,255,255,0.45)",
                      paddingVertical: 10,
                      alignItems: "center",
                      opacity: busyVisitId === nextVisit.id ? 0.6 : 1,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>
                      {busyVisitId === nextVisit.id ? "Please wait..." : "Accept Visit"}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </TouchableOpacity>

            {/* 3. Today's Care & Interactive Routine Checklist */}
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.xl,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                ...theme.shadow.card,
              }}
            >
              <TouchableOpacity
                onPress={onOpenPlan}
                style={{ flexDirection: "row", alignItems: "center", gap: 14 }}
              >
                <CircularProgressRing
                  progress={reminders.length > 0 ? doneAll.length / reminders.length : 0}
                  size={68}
                  strokeWidth={7}
                  label={reminders.length > 0 ? `${totalPct}%` : "0%"}
                  color={allCompleted ? theme.colors.successText : theme.colors.primary}
                />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                      {t.todaysCare}
                    </Text>
                    <ChevronRight size={17} color={theme.colors.primary} />
                  </View>
                  <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 2 }}>
                    {reminders.length === 0
                      ? "Daily activities appear once your plan is approved."
                      : allCompleted
                        ? t.allDoneToday
                        : `${doneAll.length} of ${reminders.length} completed today`}
                  </Text>
                </View>
              </TouchableOpacity>

              {allCompleted ? (
                <View
                  style={{
                    marginTop: 12,
                    backgroundColor: theme.colors.successBg,
                    borderRadius: theme.radii.md,
                    padding: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <CheckCircle2 size={17} color={theme.colors.successText} strokeWidth={2.3} />
                  <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.successText }}>
                    100% Completed — Great job today!
                  </Text>
                </View>
              ) : null}

              {sortedChecklist.length > 0 ? (
                <View style={{ marginTop: 10, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
                  {sortedChecklist.map((r) => {
                    const info = getSlotScheduleInfo(r.time_of_day, r.timing, r.done_today);
                    return (
                      <TouchableOpacity
                        key={r.id}
                        disabled={r.done_today || busyDoseId === r.id}
                        onPress={() => handleMarkDone(r.id)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          paddingVertical: 10,
                          borderBottomWidth: 1,
                          borderBottomColor: theme.colors.border,
                        }}
                      >
                        <View
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 7,
                            borderWidth: 2,
                            borderColor: r.done_today ? theme.colors.successText : theme.colors.primary,
                            backgroundColor: r.done_today ? theme.colors.successText : "#FFFFFF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {r.done_today ? <Check size={14} color="#FFFFFF" strokeWidth={3} /> : null}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: "700",
                              color: r.done_today ? theme.colors.textSecondary : theme.colors.textPrimary,
                              textDecorationLine: r.done_today ? "line-through" : "none",
                            }}
                          >
                            {r.title}
                          </Text>
                          <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                            {[info.slotLabel, info.timeText, r.dose, r.timing].filter(Boolean).join(" • ")}
                          </Text>
                        </View>
                        {!r.done_today ? (
                          <StatusBadge status={info.doseState} />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {/* 4. Quick Actions Strip */}
            <View>
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginBottom: 10 }}>
                {t.quickActions}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {quickActions.map(({ key, label, icon: IconComp, onPress }) => (
                  <TouchableOpacity
                    key={key}
                    onPress={onPress}
                    style={{
                      width: 96,
                      backgroundColor: theme.colors.card,
                      borderRadius: theme.radii.lg,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      padding: 12,
                      alignItems: "center",
                      gap: 8,
                      ...theme.shadow.card,
                    }}
                  >
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 12,
                        backgroundColor: theme.colors.primaryTint,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <IconComp size={19} color={theme.colors.primary} strokeWidth={2.2} />
                    </View>
                    <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.textPrimary, textAlign: "center" }}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            {/* 5. Care Team Card (actual assigned Nurse & Treating Doctor) */}
            {(assignedNurseName || doctorName) ? (
              <View
                style={{
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 16,
                  ...theme.shadow.card,
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginBottom: 10 }}>
                  {t.careTeam}
                </Text>
                {assignedNurseName ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 }}>
                    <View
                      style={{
                        width: 42,
                        height: 42,
                        borderRadius: 12,
                        backgroundColor: theme.colors.primaryTint,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <UserCheck size={19} color={theme.colors.primary} strokeWidth={2.2} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                        {assignedNurseName}
                      </Text>
                      <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>Assigned Home Nurse</Text>
                    </View>
                    <TouchableOpacity
                      onPress={onOpenMessages}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 5,
                        backgroundColor: theme.colors.primaryTint,
                        borderRadius: theme.radii.md,
                        borderWidth: 1,
                        borderColor: theme.colors.primarySoft,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                      }}
                    >
                      <MessageCircle size={15} color={theme.colors.primaryDark} strokeWidth={2.2} />
                      <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.primaryDark }}>
                        {t.message}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                {doctorName ? (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 12,
                      paddingTop: 10,
                      marginTop: assignedNurseName ? 8 : 0,
                      borderTopWidth: assignedNurseName ? 1 : 0,
                      borderTopColor: theme.colors.border,
                    }}
                  >
                    <View
                      style={{
                        width: 42,
                        height: 42,
                        borderRadius: 12,
                        backgroundColor: theme.colors.infoBg,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Stethoscope size={19} color={theme.colors.infoText} strokeWidth={2.2} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                        {doctorName}
                      </Text>
                      <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                        Treating Doctor • Contact directly for appointments
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* 6. Latest Medical Report Compact Strip */}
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
                  <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.textSecondary, textTransform: "uppercase" }}>
                    {t.latestReport}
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
