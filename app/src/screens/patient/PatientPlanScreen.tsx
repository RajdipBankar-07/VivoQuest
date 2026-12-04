import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import Svg, { Circle as SvgCircle, Polyline } from "react-native-svg";
import {
  Activity,
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  FileText,
  Pill,
  TrendingUp,
  Utensils,
} from "lucide-react-native";
import {
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchHealthAlerts,
  fetchPatientTrends,
  fetchReminders,
  fetchVisits,
  HealthAlertItem,
  markReminderDone,
  PatientTrendsResponse,
  ReminderItem,
  TrendPoint,
  Visit,
} from "../../api";
import { MedicineCard } from "../../components/Cards";
import { CircularProgressRing } from "../../components/CircularProgressRing";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { getSlotScheduleInfo, syncMedicineNotifications } from "../../notifications";
import { downloadAndShareVisitReportPdf } from "../../pdfReport";
import { theme } from "../../theme";

const TIME_SLOTS = ["morning", "afternoon", "evening", "night", "when needed", "daily"];

function MiniTrendChart({
  title,
  unit,
  values,
}: {
  title: string;
  unit: string;
  values: { date: string; val: number }[];
}) {
  if (values.length === 0) return null;
  const latest = values[values.length - 1];
  const prev = values.length >= 2 ? values[values.length - 2] : null;
  const delta = prev ? Number((latest.val - prev.val).toFixed(1)) : null;

  const w = 130;
  const h = 38;
  const nums = values.map((v) => v.val);
  const minV = Math.min(...nums);
  const maxV = Math.max(...nums);
  const span = maxV - minV || 1;
  const pts = values.map((v, idx) => {
    const x = values.length === 1 ? w / 2 : 8 + (idx / (values.length - 1)) * (w - 16);
    const y = h - 6 - ((v.val - minV) / span) * (h - 12);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <View
      style={{
        width: "48%",
        backgroundColor: theme.colors.card,
        borderRadius: theme.radii.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: 12,
        ...theme.shadow.card,
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.textSecondary }}>{title}</Text>
      <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 2 }}>
        {latest.val} <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.textSecondary }}>{unit}</Text>
      </Text>
      {values.length >= 2 ? (
        <Svg width={w} height={h} style={{ marginTop: 4 }}>
          <Polyline fill="none" stroke={theme.colors.primary} strokeWidth={2.2} points={pts.join(" ")} />
          {pts.map((pt, i) => {
            const [cx, cy] = pt.split(",");
            return <SvgCircle key={i} cx={cx} cy={cy} r={3} fill={theme.colors.primary} />;
          })}
        </Svg>
      ) : null}
      <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 2 }}>
        {delta === null
          ? `Recorded ${latest.date.slice(5)}`
          : delta === 0
            ? "Unchanged vs last visit"
            : `${delta > 0 ? "+" : ""}${delta} ${unit} vs last`}
      </Text>
    </View>
  );
}

export default function PatientPlanScreen({
  token,
  patientId,
  patientName = "Patient",
  readOnlyChecklist = false,
  onBack,
  onOpenNotifications,
  onOpenSettings,
  onSelectReport,
  onOpenAlerts,
}: {
  token: string;
  patientId: number;
  patientName?: string;
  readOnlyChecklist?: boolean;
  onBack?: () => void;
  onOpenNotifications?: () => void;
  onOpenSettings?: () => void;
  onSelectReport?: (v: Visit) => void;
  onOpenAlerts?: () => void;
}) {
  const [planItem, setPlanItem] = useState<ApprovedPlanItem | null>(null);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [completedVisits, setCompletedVisits] = useState<Visit[]>([]);
  const [trends, setTrends] = useState<PatientTrendsResponse | null>(null);
  const [alerts, setAlerts] = useState<HealthAlertItem[]>([]);
  const [notifScheduled, setNotifScheduled] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [pdfBusyId, setPdfBusyId] = useState<number | null>(null);
  const [showPrescribedList, setShowPrescribedList] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [plans, rems, allVisits, trendRes, alertRes] = await Promise.all([
        fetchApprovedPlans(token, patientId),
        fetchReminders(token).catch(() => []),
        fetchVisits(token).catch(() => []),
        fetchPatientTrends(token, patientId).catch(() => null),
        fetchHealthAlerts(token, "all").catch(() => []),
      ]);
      setPlanItem(plans[0] || null);
      setReminders(rems);
      setCompletedVisits(allVisits.filter((v) => v.status === "COMPLETED"));
      setTrends(trendRes);
      setAlerts(alertRes);
      if (!readOnlyChecklist && rems.length > 0) {
        syncMedicineNotifications(rems).then(setNotifScheduled);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load treatment plan");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, patientId, readOnlyChecklist]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleDone(id: number) {
    if (busyId !== null || readOnlyChecklist) return;
    setBusyId(id);
    setError("");
    try {
      await markReminderDone(token, id);
      setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, done_today: true } : r)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark item done");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownloadPdf(visitId: number) {
    if (pdfBusyId !== null) return;
    setPdfBusyId(visitId);
    setError("");
    try {
      await downloadAndShareVisitReportPdf(token, visitId, "download");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not download report PDF");
    } finally {
      setPdfBusyId(null);
    }
  }

  const doneCount = reminders.filter((r) => r.done_today).length;
  const pct = reminders.length > 0 ? Math.round((doneCount / reminders.length) * 100) : 0;

  const groupedReminders: Record<string, ReminderItem[]> = {};
  for (const r of reminders) {
    const slot = (r.time_of_day || "daily").toLowerCase().trim();
    if (!groupedReminders[slot]) groupedReminders[slot] = [];
    groupedReminders[slot].push(r);
  }
  const orderedSlots = [
    ...TIME_SLOTS.filter((s) => groupedReminders[s]?.length),
    ...Object.keys(groupedReminders).filter((s) => !TIME_SLOTS.includes(s)),
  ];

  const extractSeries = (getter: (p: TrendPoint) => number | null) =>
    (trends?.points || [])
      .map((p) => ({ date: p.visit_date, val: getter(p) }))
      .filter((x): x is { date: string; val: number } => x.val !== null);

  const summaryStyle =
    trends?.summary_status === "needs_attention"
      ? { bg: theme.colors.dangerBg, border: theme.colors.dangerBorder, text: theme.colors.dangerText }
      : trends?.summary_status === "attention"
        ? { bg: theme.colors.warningBg, border: theme.colors.warningBorder, text: theme.colors.warningText }
        : trends?.summary_status === "stable"
          ? { bg: theme.colors.successBg, border: theme.colors.successBorder, text: theme.colors.successText }
          : { bg: theme.colors.neutralBg, border: theme.colors.border, text: theme.colors.textSecondary };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title="Care Plan & Health"
        patientName={patientName}
        onBack={onBack}
        onOpenNotifications={onOpenNotifications}
        onOpenSettings={onOpenSettings}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : !planItem ? (
          <EmptyState
            icon={<Pill size={24} color={theme.colors.primary} />}
            title="Care plan pending approval"
            description="Your doctor-approved medicines, nutrition advice, and daily activities will appear here."
          />
        ) : (
          <>
            {/* A. Doctor-Approved Care Plan */}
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
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <StatusBadge status="APPROVED" labelOverride="Doctor Approved" />
                {planItem.reviewed_at ? (
                  <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                    {new Date(planItem.reviewed_at).toLocaleDateString()}
                  </Text>
                ) : null}
              </View>
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 10 }}>
                Approved by {planItem.approved_by_name || "Doctor"}
              </Text>
              <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 4 }}>
                Prescribed medicines and instructions are read-only and set by your doctor.
              </Text>
            </View>

            <SectionHeader title="Daily Medicines & Routine" />

            {notifScheduled && !readOnlyChecklist ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: theme.colors.infoBg,
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.infoBorder,
                  padding: 10,
                  marginBottom: 10,
                }}
              >
                <Bell size={15} color={theme.colors.infoText} strokeWidth={2.2} />
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.infoText, flex: 1 }}>
                  Daily reminders scheduled at 8:00 AM, 1:00 PM, 6:00 PM &amp; 9:00 PM for active items.
                </Text>
              </View>
            ) : null}

            {reminders.length > 0 ? (
              <View
                style={{
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: theme.colors.primarySoft,
                  padding: 16,
                  marginBottom: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 16,
                  ...theme.shadow.card,
                }}
              >
                <CircularProgressRing
                  progress={reminders.length > 0 ? doneCount / reminders.length : 0}
                  size={68}
                  strokeWidth={7}
                  label={`${pct}%`}
                  color={doneCount === reminders.length ? theme.colors.successText : theme.colors.primary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                    {doneCount === reminders.length ? "100% Completed Today" : "Today's Care Progress"}
                  </Text>
                  <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 3 }}>
                    {doneCount} of {reminders.length} daily item{reminders.length === 1 ? "" : "s"} completed
                  </Text>
                </View>
              </View>
            ) : null}

            {orderedSlots.length === 0 ? (
              <EmptyState
                icon={<Pill size={24} color={theme.colors.primary} />}
                title="No daily items scheduled"
                description="No active medicine or routine reminders for today."
              />
            ) : (
              orderedSlots.map((slot) => {
                const info = getSlotScheduleInfo(slot, "", false);
                return (
                  <View key={slot} style={{ marginBottom: 8 }}>
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: "700",
                        color: theme.colors.textSecondary,
                        textTransform: "uppercase",
                        marginBottom: 6,
                      }}
                    >
                      {info.slotLabel} ({info.timeText})
                    </Text>
                    {groupedReminders[slot].map((r) => (
                      <MedicineCard
                        key={r.id}
                        reminder={r}
                        busy={busyId === r.id}
                        onMarkDone={readOnlyChecklist ? undefined : () => handleDone(r.id)}
                      />
                    ))}
                  </View>
                );
              })
            )}

            {/* Compact Expandable Prescribed List */}
            <TouchableOpacity
              onPress={() => setShowPrescribedList((s) => !s)}
              activeOpacity={0.8}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 14,
                marginTop: 6,
                ...theme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                Full Prescribed Medicine List ({(planItem.plan?.medicines || []).length})
              </Text>
              {showPrescribedList ? <ChevronUp size={18} color={theme.colors.textSecondary} /> : <ChevronDown size={18} color={theme.colors.textSecondary} />}
            </TouchableOpacity>
            {showPrescribedList ? (
              <View
                style={{
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 16,
                  marginTop: 8,
                }}
              >
                {(planItem.plan?.medicines || []).map((m, i) => (
                  <View
                    key={i}
                    style={{
                      paddingVertical: 10,
                      borderBottomWidth: i < (planItem.plan?.medicines || []).length - 1 ? 1 : 0,
                      borderBottomColor: theme.colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>{m.name}</Text>
                    <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 2 }}>
                      {[m.dose, m.timing, m.duration].filter(Boolean).join(" • ")}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Nutrition & Follow-Up */}
            <SectionHeader title="Nutrition, Exercise & Follow-Up" />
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
              {(planItem.plan?.nutrition_advice || []).length === 0 ? (
                <Text style={{ fontSize: 14, color: theme.colors.textSecondary }}>No special nutrition advice listed.</Text>
              ) : (
                (planItem.plan?.nutrition_advice || []).map((n, i) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                    <Utensils size={16} color={theme.colors.primary} style={{ marginTop: 2 }} />
                    <Text style={{ fontSize: 14, color: theme.colors.textPrimary, flex: 1, lineHeight: 20 }}>{n}</Text>
                  </View>
                ))
              )}
              {planItem.plan?.follow_up?.date ? (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 6,
                    paddingTop: 10,
                    borderTopWidth: 1,
                    borderTopColor: theme.colors.border,
                  }}
                >
                  <Calendar size={16} color={theme.colors.primary} />
                  <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.textPrimary }}>
                    Follow-Up: {planItem.plan.follow_up.date}
                    {planItem.plan.follow_up.doctor ? ` (${planItem.plan.follow_up.doctor})` : ""}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* B. Medical Reports */}
            <SectionHeader title={`Medical Reports (${completedVisits.length})`} />
            {completedVisits.length === 0 ? (
              <EmptyState
                icon={<FileText size={24} color={theme.colors.primary} />}
                title="No completed visit reports yet"
                description="Reports appear here after a nurse completes a visit."
              />
            ) : (
              completedVisits.slice(0, 5).map((v) => (
                <TouchableOpacity
                  key={v.id}
                  onPress={() => onSelectReport?.(v)}
                  activeOpacity={0.85}
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.lg,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    padding: 14,
                    marginBottom: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    ...theme.shadow.card,
                  }}
                >
                  <FileText size={20} color={theme.colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                      Visit #{v.id} • {v.visit_date}
                    </Text>
                    <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                      {v.nurse_name || "Nurse"} • Completed
                    </Text>
                  </View>
                  <TouchableOpacity
                    disabled={pdfBusyId === v.id}
                    onPress={() => handleDownloadPdf(v.id)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                      backgroundColor: theme.colors.primaryTint,
                      borderRadius: theme.radii.md,
                      borderWidth: 1,
                      borderColor: theme.colors.primarySoft,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                    }}
                  >
                    <Download size={13} color={theme.colors.primaryDark} />
                    <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.primaryDark }}>
                      {pdfBusyId === v.id ? "..." : "PDF"}
                    </Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              ))
            )}

            {/* C. Health Trends & Previous Report Comparison */}
            <SectionHeader title="Health Trends & Comparison" />
            {!trends || trends.report_count === 0 ? (
              <EmptyState
                icon={<Activity size={24} color={theme.colors.primary} />}
                title="No clinical readings yet"
                description="Vital trends will appear once your first visit report is recorded."
              />
            ) : (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                  <MiniTrendChart title="BP Systolic" unit="mmHg" values={extractSeries((p) => p.bp_systolic)} />
                  <MiniTrendChart title="Blood Sugar" unit="mg/dL" values={extractSeries((p) => p.sugar_num)} />
                  <MiniTrendChart title="SpO2" unit="%" values={extractSeries((p) => p.spo2_num)} />
                  <MiniTrendChart title="Pulse" unit="bpm" values={extractSeries((p) => p.pulse_num)} />
                  <MiniTrendChart title="Temperature" unit="deg" values={extractSeries((p) => p.temp_num)} />
                  <MiniTrendChart title="Weight" unit="kg" values={extractSeries((p) => p.weight_num)} />
                </View>

                {trends.comparisons.length > 0 ? (
                  <View
                    style={{
                      backgroundColor: theme.colors.card,
                      borderRadius: theme.radii.lg,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      padding: 14,
                      marginTop: 10,
                      ...theme.shadow.card,
                    }}
                  >
                    {trends.comparisons.map((c, idx) => (
                      <View
                        key={c.vital_key}
                        style={{
                          paddingVertical: 8,
                          borderBottomWidth: idx < trends.comparisons.length - 1 ? 1 : 0,
                          borderBottomColor: theme.colors.border,
                        }}
                      >
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <TrendingUp size={14} color={theme.colors.primary} />
                            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.textPrimary }}>
                              {c.label}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.textPrimary }}>
                            {c.current_value} {c.unit}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 2 }}>
                          {c.previous_value
                            ? `Previous (${c.previous_date}): ${c.previous_value} ${c.unit} • ${c.change_text}`
                            : "No previous reading available"}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </>
            )}

            {/* D. Health Analysis Summary */}
            <SectionHeader title="Health Analysis Summary" />
            <View
              style={{
                backgroundColor: summaryStyle.bg,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: summaryStyle.border,
                padding: 14,
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 10,
              }}
            >
              {trends?.summary_status === "stable" ? (
                <CheckCircle2 size={18} color={summaryStyle.text} style={{ marginTop: 2 }} />
              ) : (
                <AlertTriangle size={18} color={summaryStyle.text} style={{ marginTop: 2 }} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: summaryStyle.text, lineHeight: 20 }}>
                  {trends?.summary_text || "Health summary will appear after your visit reports are recorded."}
                </Text>
                <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 4 }}>
                  Based on recorded visit measurements and doctor-configured thresholds. VivoQuest does not diagnose conditions.
                </Text>
              </View>
            </View>

            {/* E. Health Alerts */}
            <SectionHeader title={`Health Alerts (${alerts.length})`} />
            {alerts.length === 0 ? (
              <View
                style={{
                  backgroundColor: theme.colors.successBg,
                  borderColor: theme.colors.successBorder,
                  borderWidth: 1,
                  borderRadius: theme.radii.md,
                  padding: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <CheckCircle2 size={16} color={theme.colors.successText} />
                <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.successText }}>
                  All vitals and reminders are within normal status.
                </Text>
              </View>
            ) : (
              alerts.slice(0, 4).map((a) => {
                const isRed = a.is_critical || a.priority === "urgent";
                const tone = isRed
                  ? { bg: theme.colors.dangerBg, border: theme.colors.dangerBorder, text: theme.colors.dangerText }
                  : { bg: theme.colors.warningBg, border: theme.colors.warningBorder, text: theme.colors.warningText };
                return (
                  <TouchableOpacity
                    key={a.id}
                    onPress={() => onOpenAlerts?.()}
                    style={{
                      backgroundColor: tone.bg,
                      borderColor: tone.border,
                      borderWidth: 1,
                      borderRadius: theme.radii.md,
                      padding: 12,
                      marginBottom: 8,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <AlertTriangle size={17} color={tone.text} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: tone.text }}>{a.title}</Text>
                      <Text style={{ fontSize: 12, color: theme.colors.textPrimary, marginTop: 2 }}>{a.message}</Text>
                    </View>
                    <ChevronRight size={16} color={tone.text} />
                  </TouchableOpacity>
                );
              })
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
