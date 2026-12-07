import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Pill,
  Utensils,
} from "lucide-react-native";
import {
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchHealthAlerts,
  fetchPatientTrends,
  fetchReminders,
  getLocalIsoDate,
  HealthAlertItem,
  HealthMetricItem,
  markReminderDone,
  PatientTrendsResponse,
  ReminderItem,
  Visit,
} from "../../api";
import { CircularProgressRing } from "../../components/CircularProgressRing";
import { buildMetricsFromTrends, isMetricOutOfRange, MetricCard } from "../../components/patient/MetricCard";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { getFriendlyStatusLabel } from "../../components/StatusBadge";
import { CareChecklistItem, useTodaysCare } from "../../hooks/useTodaysCare";
import { AppLang, formatStr, getStr } from "../../i18n";
import { getSlotScheduleInfo, syncMedicineNotifications } from "../../notifications";
import { getLocalTicksForDate, saveLocalTicksForDate } from "../../storage/localState";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

type PlanSegment = "medicines" | "health" | "plan";
type HealthRangeKey = "7d" | "30d" | "all";

let lastOpenedPlanSegment: PlanSegment = "medicines";

const COLORS = {
  heroStart: "#3F1FA8",
  heroEnd: "#6D42E8",
  btnStart: "#7A4FF0",
  btnEnd: "#5B33D6",
  pageBg: "#F4F1FF",
  lightPurple: "#EDE7FF",
  text: "#1E1540",
  textSecondary: "#5B5478",
  urgent: "#B3261E",
  missedBg: "#FFF4F3",
  missedPillBg: "#FDE8E6",
  missedText: "#A31F18",
  confirmedBg: "#E6F6EC",
  confirmedText: "#14693A",
  pendingBg: "#FFF1C9",
  pendingText: "#7A5200",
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

function formatDoctorDisplayName(rawName: string | undefined): string {
  const name = (rawName || "").trim();
  if (!name) return "Dr.";
  if (/^dr\.?\s/i.test(name)) return name;
  return `Dr. ${name}`;
}

function getSlotHeading(slot: string, lang: AppLang): string {
  const norm = slot.trim().toLowerCase();
  if (norm === "daily") return getStr(lang, "slotDaily");
  if (norm === "when needed" || norm === "as needed" || norm === "prn" || norm === "sos") {
    return getStr(lang, "slotWhenNeeded");
  }
  const info = getSlotScheduleInfo(slot, "", false);
  if (info.timeText.toLowerCase() === info.slotLabel.toLowerCase()) {
    return info.slotLabel;
  }
  return `${info.slotLabel} · ${info.timeText}`;
}

function getFollowUpCountdown(dateStr: string, lang: AppLang): string {
  const clean = (dateStr || "").trim().slice(0, 10);
  const parts = clean.split("-");
  if (parts.length !== 3) return "";
  const target = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(target.getTime())) return "";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return getStr(lang, "todayLabel");
  if (diffDays === 1) return getStr(lang, "inOneDay");
  if (diffDays > 1) return formatStr(lang, "inDays", { count: diffDays });
  return formatStr(lang, "daysAgo", { count: Math.abs(diffDays) });
}

function filterReadingsByRange(metric: HealthMetricItem, range: HealthRangeKey): HealthMetricItem {
  if (range === "all") return metric;
  const days = range === "7d" ? 7 : 30;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffIso = getLocalIsoDate(cutoff);
  const filtered = (metric.readings || []).filter((r) => (r.date || "").slice(0, 10) >= cutoffIso);
  return { ...metric, readings: filtered };
}

function buildGridRows(metrics: HealthMetricItem[]): (HealthMetricItem | [HealthMetricItem, HealthMetricItem | null])[] {
  const rows: (HealthMetricItem | [HealthMetricItem, HealthMetricItem | null])[] = [];
  let pendingLeft: HealthMetricItem | null = null;

  for (const m of metrics) {
    if (m.type === "pair") {
      if (pendingLeft) {
        rows.push([pendingLeft, null]);
        pendingLeft = null;
      }
      rows.push(m);
    } else if (!pendingLeft) {
      pendingLeft = m;
    } else {
      rows.push([pendingLeft, m]);
      pendingLeft = null;
    }
  }
  if (pendingLeft) {
    rows.push([pendingLeft, null]);
  }
  return rows;
}

export default function PatientPlanScreen({
  token,
  patientId,
  patientName: _patientName = "Patient",
  lang = "en",
  topInset = 0,
  readOnlyChecklist = false,
  onBack,
  onOpenNotifications,
  onOpenSettings: _onOpenSettings,
  onSelectReport: _onSelectReport,
  onOpenAlerts,
}: {
  token: string;
  patientId: number;
  patientName?: string;
  lang?: AppLang;
  topInset?: number;
  readOnlyChecklist?: boolean;
  onBack?: () => void;
  onOpenNotifications?: () => void;
  onOpenSettings?: () => void;
  onSelectReport?: (v: Visit) => void;
  onOpenAlerts?: () => void;
}) {
  const [segment, setSegment] = useState<PlanSegment>(lastOpenedPlanSegment);
  const [healthRange, setHealthRange] = useState<HealthRangeKey>("30d");
  const [showAllMetrics, setShowAllMetrics] = useState(false);
  const [planItem, setPlanItem] = useState<ApprovedPlanItem | null>(null);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [trends, setTrends] = useState<PatientTrendsResponse | null>(null);
  const [alerts, setAlerts] = useState<HealthAlertItem[]>([]);
  const [localTickIds, setLocalTickIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showPrescribedList, setShowPrescribedList] = useState(false);
  const [error, setError] = useState("");
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });
  const [followUpSize, setFollowUpSize] = useState({ width: 0, height: 0 });

  function selectSegment(next: PlanSegment) {
    lastOpenedPlanSegment = next;
    setSegment(next);
  }

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [plans, rems, trendRes, alertRes, ticks] = await Promise.all([
          fetchApprovedPlans(token, patientId),
          fetchReminders(token).catch(() => []),
          fetchPatientTrends(token, patientId).catch(() => null),
          fetchHealthAlerts(token, "all").catch(() => []),
          getLocalTicksForDate(getLocalIsoDate()),
        ]);
        setPlanItem(plans[0] || null);
        setReminders(rems);
        setTrends(trendRes);
        setAlerts(alertRes);
        setLocalTickIds(ticks);
        if (!readOnlyChecklist && rems.length > 0) {
          syncMedicineNotifications(rems).catch(() => {});
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load treatment plan");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, patientId, readOnlyChecklist]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleDone(item: CareChecklistItem) {
    if (busyId !== null || readOnlyChecklist || !item.canTick) return;
    setBusyId(item.id);
    setError("");
    try {
      await Promise.all(item.duplicateIds.map((rid) => markReminderDone(token, rid)));
      const updatedTicks = await saveLocalTicksForDate(getLocalIsoDate(), item.duplicateIds);
      setLocalTickIds(updatedTicks);
      const idSet = new Set(item.duplicateIds);
      setReminders((prev) => prev.map((r) => (idSet.has(r.id) ? { ...r, done_today: true } : r)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark item done");
    } finally {
      setBusyId(null);
    }
  }

  const care = useTodaysCare(reminders, localTickIds);
  const doneCount = care.doneCount;
  const pct = care.pct;
  const groupedReminders = care.grouped;
  const orderedSlots = care.orderedSlots;

  const flaggedReadingsCount = (trends?.points || []).filter(
    (p) => Array.isArray(p.alerts) && p.alerts.length > 0
  ).length;
  const unreadAlertsCount = alerts.filter((a) => !a.is_read).length;
  const attentionCount = flaggedReadingsCount > 0 ? flaggedReadingsCount : unreadAlertsCount;

  const extraPlanFields = (planItem?.plan || {}) as ApprovedPlanItem["plan"] & {
    exercise?: string[];
    exercises?: string[];
    instructions?: string[];
  };
  const nutritionList = extraPlanFields.nutrition_advice || [];
  const exerciseList = extraPlanFields.exercise || extraPlanFields.exercises || [];
  const instructionsList = extraPlanFields.instructions || [];
  const followUp = planItem?.plan?.follow_up;
  const followUpCountdown = followUp?.date ? getFollowUpCountdown(followUp.date, lang) : "";

  const segments: { key: PlanSegment; label: string }[] = [
    { key: "medicines", label: getStr(lang, "planSegMedicines") },
    { key: "health", label: getStr(lang, "planSegHealth") },
    { key: "plan", label: getStr(lang, "planSegPlan") },
  ];

  // Data-driven Health metrics: filter by range, sort review-needed first, limit to 6 unless View all
  const allMetrics = useMemo(() => buildMetricsFromTrends(trends), [trends]);
  const sortedMetrics = useMemo(() => {
    const ranged = allMetrics
      .map((m) => filterReadingsByRange(m, healthRange))
      .filter((m) => m.readings.length > 0);
    return [...ranged].sort((a, b) => {
      const ra = isMetricOutOfRange(a) ? 0 : 1;
      const rb = isMetricOutOfRange(b) ? 0 : 1;
      return ra - rb;
    });
  }, [allMetrics, healthRange]);

  const displayedMetrics = showAllMetrics ? sortedMetrics : sortedMetrics.slice(0, 6);
  const metricRows = useMemo(() => buildGridRows(displayedMetrics), [displayedMetrics]);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.pageBg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {/* Purple Gradient Hero + 3-Segment Pill Switcher */}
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
            paddingBottom: 20,
            paddingHorizontal: 16,
            backgroundColor: COLORS.heroStart,
          }}
        >
          {heroSize.width > 0 && heroSize.height > 0 ? (
            <Svg width={heroSize.width} height={heroSize.height} style={{ position: "absolute", top: 0, left: 0 }}>
              <Defs>
                <LinearGradient id="planHeroGrad" x1="0.15" y1="0" x2="0.85" y2="1">
                  <Stop offset="0" stopColor={COLORS.heroStart} />
                  <Stop offset="1" stopColor={COLORS.heroEnd} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={heroSize.width} height={heroSize.height} fill="url(#planHeroGrad)" />
            </Svg>
          ) : null}

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
              {onBack ? (
                <TouchableOpacity
                  onPress={onBack}
                  accessibilityRole="button"
                  accessibilityLabel="Back"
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
                  <ArrowLeft size={20} color="#FFFFFF" strokeWidth={2.2} />
                </TouchableOpacity>
              ) : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: FONT_FAMILY,
                    fontSize: 24,
                    fontWeight: "800",
                    color: "#FFFFFF",
                    letterSpacing: -0.3,
                  }}
                >
                  My Plan
                </Text>
                {planItem ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 }}>
                    <CheckCircle2 size={13} color="rgba(255,255,255,0.9)" strokeWidth={2.2} />
                    <Text
                      numberOfLines={1}
                      style={{
                        fontFamily: FONT_FAMILY,
                        fontSize: 12.5,
                        fontWeight: "500",
                        color: "rgba(255,255,255,0.9)",
                        flex: 1,
                      }}
                    >
                      {formatStr(lang, "approvedByDr", {
                        name: formatDoctorDisplayName(planItem.approved_by_name),
                      })}
                      {planItem.reviewed_at ? ` · ${formatFriendlyDate(planItem.reviewed_at, lang)}` : ""}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {onOpenNotifications ? (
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
              </TouchableOpacity>
            ) : null}
          </View>

          {/* 3-Segment Control inside Hero */}
          <View
            accessibilityRole="tablist"
            style={{
              marginTop: 16,
              flexDirection: "row",
              backgroundColor: "rgba(255,255,255,0.18)",
              borderRadius: 24,
              padding: 4,
              gap: 4,
            }}
          >
            {segments.map((seg) => {
              const selected = segment === seg.key;
              return (
                <TouchableOpacity
                  key={seg.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={seg.label}
                  onPress={() => selectSegment(seg.key)}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: 20,
                    backgroundColor: selected ? "#FFFFFF" : "transparent",
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 8,
                    ...(selected ? CARD_SHADOW : {}),
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 14,
                      fontWeight: "700",
                      color: selected ? COLORS.text : "#FFFFFF",
                    }}
                  >
                    {seg.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Body */}
        <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 14 }}>
          {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

          {loading ? (
            <LoadingState count={3} />
          ) : !planItem ? (
            <EmptyState
              icon={<Pill size={24} color={COLORS.btnEnd} />}
              title="Care plan pending approval"
              description="Your doctor-approved medicines, nutrition advice, and daily activities will appear here."
            />
          ) : (
            <>
              {/* SEGMENT 1: MEDICINES */}
              {segment === "medicines" ? (
                <View style={{ gap: 14 }}>
                  {care.totalCount > 0 ? (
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
                      <CircularProgressRing
                        progress={care.totalCount > 0 ? doneCount / care.totalCount : 0}
                        size={62}
                        strokeWidth={6}
                        label={`${pct}%`}
                        color={care.allCompleted ? COLORS.confirmedText : COLORS.btnEnd}
                        trackColor={COLORS.lightPurple}
                        textColor={COLORS.text}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 16, fontWeight: "700", color: COLORS.text }}>
                          {formatStr(lang, "doneTodayProgress", { done: doneCount, total: care.totalCount })}
                        </Text>
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2 }}>
                          Tap Mark Done once you have taken a medicine.
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {orderedSlots.length === 0 ? (
                    <EmptyState
                      icon={<Pill size={24} color={COLORS.btnEnd} />}
                      title="No daily items scheduled"
                      description="No active medicine or routine reminders for today."
                    />
                  ) : (
                    orderedSlots.map((slot) => {
                      const slotItems = groupedReminders[slot];
                      const normSlot = slot.trim().toLowerCase();
                      const isWhenNeededOrDaily =
                        normSlot === "daily" ||
                        normSlot === "when needed" ||
                        normSlot === "as needed" ||
                        normSlot === "prn" ||
                        normSlot === "sos";

                      return (
                        <View
                          key={slot}
                          style={{
                            backgroundColor: COLORS.cardBg,
                            borderRadius: 24,
                            padding: 16,
                            gap: 12,
                            ...CARD_SHADOW,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: FONT_FAMILY,
                              fontSize: 12,
                              fontWeight: "700",
                              color: COLORS.textSecondary,
                              textTransform: "uppercase",
                              letterSpacing: 0.8,
                            }}
                          >
                            {getSlotHeading(slot, lang)}
                          </Text>

                          {slotItems.map((r, idx) => {
                            const info = getSlotScheduleInfo(r.time_of_day, r.timing, r.done_today);
                            const lockedEarly = !r.done_today && !r.canTick;
                            const isMissed = !r.done_today && !lockedEarly && info.doseState === "MISSED";
                            const subline = [r.dose, r.timing, r.duration].filter(Boolean).join(" · ");

                            return (
                              <View
                                key={r.id}
                                style={{
                                  backgroundColor: isMissed ? COLORS.missedBg : "transparent",
                                  borderRadius: isMissed ? 16 : 0,
                                  padding: isMissed ? 12 : 0,
                                  paddingTop: !isMissed && idx > 0 ? 12 : isMissed ? 12 : 0,
                                  borderTopWidth: !isMissed && idx > 0 ? 1 : 0,
                                  borderTopColor: COLORS.divider,
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 12,
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text
                                    style={{
                                      fontFamily: FONT_FAMILY,
                                      fontSize: 15,
                                      fontWeight: "700",
                                      color: r.done_today ? COLORS.textSecondary : COLORS.text,
                                      textDecorationLine: r.done_today ? "line-through" : "none",
                                    }}
                                  >
                                    {r.title}
                                  </Text>
                                  {subline ? (
                                    <Text
                                      style={{
                                        fontFamily: FONT_FAMILY,
                                        fontSize: 12.5,
                                        color: COLORS.textSecondary,
                                        marginTop: 2,
                                        lineHeight: 17,
                                      }}
                                    >
                                      {subline}
                                    </Text>
                                  ) : null}
                                  {lockedEarly && r.availableFrom ? (
                                    <Text
                                      style={{
                                        fontFamily: FONT_FAMILY,
                                        fontSize: 12,
                                        fontWeight: "600",
                                        color: COLORS.btnEnd,
                                        marginTop: 3,
                                      }}
                                    >
                                      {getStr(lang, "availableFrom")} {r.availableFrom}
                                    </Text>
                                  ) : null}

                                  <View style={{ flexDirection: "row", marginTop: 6 }}>
                                    {r.done_today ? (
                                      <View
                                        style={{
                                          backgroundColor: COLORS.confirmedBg,
                                          borderRadius: 999,
                                          paddingHorizontal: 10,
                                          paddingVertical: 3,
                                        }}
                                      >
                                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, fontWeight: "700", color: COLORS.confirmedText }}>
                                          {getFriendlyStatusLabel("DONE", lang)}
                                        </Text>
                                      </View>
                                    ) : lockedEarly ? (
                                      <View
                                        style={{
                                          backgroundColor: COLORS.pendingBg,
                                          borderRadius: 999,
                                          paddingHorizontal: 10,
                                          paddingVertical: 3,
                                        }}
                                      >
                                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, fontWeight: "700", color: COLORS.pendingText }}>
                                          {getStr(lang, "upcoming")}
                                        </Text>
                                      </View>
                                    ) : isMissed ? (
                                      <View
                                        style={{
                                          backgroundColor: COLORS.missedPillBg,
                                          borderRadius: 999,
                                          paddingHorizontal: 10,
                                          paddingVertical: 3,
                                        }}
                                      >
                                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, fontWeight: "700", color: COLORS.missedText }}>
                                          {getFriendlyStatusLabel("MISSED", lang)}
                                        </Text>
                                      </View>
                                    ) : isWhenNeededOrDaily ? (
                                      <View
                                        style={{
                                          backgroundColor: COLORS.lightPurple,
                                          borderRadius: 999,
                                          paddingHorizontal: 10,
                                          paddingVertical: 3,
                                        }}
                                      >
                                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, fontWeight: "700", color: COLORS.btnEnd }}>
                                          {normSlot === "daily" ? "Daily" : "As needed"}
                                        </Text>
                                      </View>
                                    ) : null}
                                  </View>
                                </View>

                                {!readOnlyChecklist && !r.done_today && !lockedEarly ? (
                                  <TouchableOpacity
                                    disabled={busyId === r.id}
                                    onPress={() => handleDone(r)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Mark Done ${r.title}`}
                                    style={{
                                      minWidth: 94,
                                      minHeight: 44,
                                      borderRadius: 20,
                                      backgroundColor: COLORS.heroEnd,
                                      paddingHorizontal: 14,
                                      paddingVertical: 8,
                                      alignItems: "center",
                                      justifyContent: "center",
                                      opacity: busyId === r.id ? 0.6 : 1,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontFamily: FONT_FAMILY,
                                        fontSize: 13,
                                        fontWeight: "700",
                                        color: "#FFFFFF",
                                        textAlign: "center",
                                      }}
                                    >
                                      {busyId === r.id ? "..." : "Mark\nDone"}
                                    </Text>
                                  </TouchableOpacity>
                                ) : r.done_today ? (
                                  <View
                                    style={{
                                      width: 34,
                                      height: 34,
                                      borderRadius: 17,
                                      backgroundColor: COLORS.confirmedBg,
                                      alignItems: "center",
                                      justifyContent: "center",
                                    }}
                                  >
                                    <Check size={18} color={COLORS.confirmedText} strokeWidth={2.8} />
                                  </View>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      );
                    })
                  )}

                  {/* Full prescribed medicine list accordion */}
                  <TouchableOpacity
                    onPress={() => setShowPrescribedList((s) => !s)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showPrescribedList }}
                    style={{
                      minHeight: 52,
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      backgroundColor: COLORS.cardBg,
                      borderRadius: 22,
                      paddingHorizontal: 18,
                      paddingVertical: 14,
                      ...CARD_SHADOW,
                    }}
                  >
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15.5, fontWeight: "700", color: COLORS.text, flex: 1 }}>
                      {formatStr(lang, "fullPrescribedList", {
                        count: (planItem.plan?.medicines || []).length,
                      })}
                    </Text>
                    {showPrescribedList ? (
                      <ChevronUp size={20} color={COLORS.textSecondary} />
                    ) : (
                      <ChevronDown size={20} color={COLORS.textSecondary} />
                    )}
                  </TouchableOpacity>

                  {showPrescribedList ? (
                    <View
                      style={{
                        backgroundColor: COLORS.cardBg,
                        borderRadius: 22,
                        padding: 16,
                        ...CARD_SHADOW,
                      }}
                    >
                      {(planItem.plan?.medicines || []).map((m, i) => (
                        <View
                          key={i}
                          style={{
                            paddingVertical: 10,
                            borderBottomWidth: i < (planItem.plan?.medicines || []).length - 1 ? 1 : 0,
                            borderBottomColor: COLORS.divider,
                          }}
                        >
                          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "700", color: COLORS.text }}>
                            {m.name}
                          </Text>
                          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, color: COLORS.textSecondary, marginTop: 2 }}>
                            {[m.dose, m.timing, m.duration].filter(Boolean).join(" · ")}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* SEGMENT 2: HEALTH (100% Data-driven MetricCard grid) */}
              {segment === "health" ? (
                <View style={{ gap: 14 }}>
                  {attentionCount > 0 ? (
                    <TouchableOpacity
                      onPress={() => onOpenAlerts?.()}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={
                        attentionCount === 1
                          ? getStr(lang, "oneReadingNeedsAttention")
                          : formatStr(lang, "readingsNeedAttention", { count: attentionCount })
                      }
                      style={{
                        minHeight: 50,
                        backgroundColor: COLORS.pendingBg,
                        borderRadius: 20,
                        paddingHorizontal: 14,
                        paddingVertical: 12,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                      }}
                    >
                      <AlertTriangle size={18} color={COLORS.pendingText} strokeWidth={2.2} />
                      <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 14.5, fontWeight: "700", color: COLORS.pendingText }}>
                        {attentionCount === 1
                          ? getStr(lang, "oneReadingNeedsAttention")
                          : formatStr(lang, "readingsNeedAttention", { count: attentionCount })}
                      </Text>
                      <ChevronRight size={18} color={COLORS.pendingText} />
                    </TouchableOpacity>
                  ) : null}

                  {/* Time-range Filter Pills */}
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(
                      [
                        { key: "7d", label: "7 days" },
                        { key: "30d", label: "30 days" },
                        { key: "all", label: "All" },
                      ] as { key: HealthRangeKey; label: string }[]
                    ).map((opt) => {
                      const active = healthRange === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          onPress={() => setHealthRange(opt.key)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={{
                            minHeight: 36,
                            borderRadius: 18,
                            paddingHorizontal: 14,
                            backgroundColor: active ? COLORS.heroEnd : COLORS.cardBg,
                            alignItems: "center",
                            justifyContent: "center",
                            ...(active ? {} : CARD_SHADOW),
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: FONT_FAMILY,
                              fontSize: 12.5,
                              fontWeight: "700",
                              color: active ? "#FFFFFF" : COLORS.textSecondary,
                            }}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {metricRows.length === 0 ? (
                    <EmptyState
                      icon={<Activity size={24} color={COLORS.btnEnd} />}
                      title="No health readings yet"
                      description="Assigned health metrics will appear here as readings are recorded."
                    />
                  ) : (
                    <View style={{ gap: 12 }}>
                      {metricRows.map((row, idx) => {
                        if (!Array.isArray(row)) {
                          return <MetricCard key={row.key} metric={row} lang={lang} />;
                        }
                        const [left, right] = row;
                        return (
                          <View key={`row-${idx}-${left.key}`} style={{ flexDirection: "row", gap: 12 }}>
                            <MetricCard metric={left} lang={lang} />
                            {right ? <MetricCard metric={right} lang={lang} /> : <View style={{ flex: 1 }} />}
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {sortedMetrics.length > 6 ? (
                    <TouchableOpacity
                      onPress={() => setShowAllMetrics((v) => !v)}
                      accessibilityRole="button"
                      style={{
                        minHeight: 46,
                        borderRadius: 22,
                        backgroundColor: COLORS.lightPurple,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: COLORS.btnEnd }}>
                        {showAllMetrics ? "Show less" : `View all (${sortedMetrics.length})`}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  <Text
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 12.5,
                      color: COLORS.textSecondary,
                      textAlign: "center",
                      marginTop: 4,
                    }}
                  >
                    {getStr(lang, "disclaimerNoDiagnose")}
                  </Text>
                </View>
              ) : null}

              {/* SEGMENT 3: PLAN */}
              {segment === "plan" ? (
                <View style={{ gap: 14 }}>
                  {followUp?.date ? (
                    <View
                      onLayout={(e) => {
                        const { width, height } = e.nativeEvent.layout;
                        if (width !== followUpSize.width || height !== followUpSize.height) {
                          setFollowUpSize({ width, height });
                        }
                      }}
                      accessibilityRole="text"
                      style={{
                        borderRadius: 24,
                        overflow: "hidden",
                        padding: 16,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        backgroundColor: COLORS.heroEnd,
                        ...CARD_SHADOW,
                      }}
                    >
                      {followUpSize.width > 0 && followUpSize.height > 0 ? (
                        <Svg width={followUpSize.width} height={followUpSize.height} style={{ position: "absolute", top: 0, left: 0 }}>
                          <Defs>
                            <LinearGradient id="followUpGrad" x1="0" y1="0" x2="1" y2="1">
                              <Stop offset="0" stopColor={COLORS.btnStart} />
                              <Stop offset="1" stopColor={COLORS.btnEnd} />
                            </LinearGradient>
                          </Defs>
                          <Rect x={0} y={0} width={followUpSize.width} height={followUpSize.height} fill="url(#followUpGrad)" />
                        </Svg>
                      ) : null}

                      <View
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 14,
                          backgroundColor: "rgba(255,255,255,0.18)",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Calendar size={20} color="#FFFFFF" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 16, fontWeight: "800", color: "#FFFFFF" }}>
                          {getStr(lang, "followUpTitle")} · {formatFriendlyDate(followUp.date, lang)}
                        </Text>
                        {followUp.doctor ? (
                          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, color: "rgba(255,255,255,0.9)", marginTop: 2 }}>
                            {formatDoctorDisplayName(followUp.doctor)}
                          </Text>
                        ) : null}
                      </View>
                      {followUpCountdown ? (
                        <View
                          style={{
                            backgroundColor: "#FFFFFF",
                            borderRadius: 999,
                            paddingHorizontal: 12,
                            paddingVertical: 5,
                          }}
                        >
                          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, fontWeight: "700", color: COLORS.btnEnd }}>
                            {followUpCountdown}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  <View
                    style={{
                      backgroundColor: COLORS.cardBg,
                      borderRadius: 24,
                      padding: 18,
                      ...CARD_SHADOW,
                    }}
                  >
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: 17, fontWeight: "800", color: COLORS.text, marginBottom: 12 }}>
                      {getStr(lang, "nutritionExerciseTitle")}
                    </Text>

                    {nutritionList.length === 0 && exerciseList.length === 0 && instructionsList.length === 0 ? (
                      <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14.5, color: COLORS.textSecondary }}>
                        No special nutrition, exercise, or care instructions listed.
                      </Text>
                    ) : (
                      <View>
                        {[
                          ...nutritionList.map((text, idx) => ({ key: `nut-${idx}`, text, kind: "nut" as const })),
                          ...exerciseList.map((text, idx) => ({ key: `ex-${idx}`, text, kind: "ex" as const })),
                          ...instructionsList.map((text, idx) => ({ key: `ins-${idx}`, text, kind: "ins" as const })),
                        ].map((item, idx, arr) => (
                          <View
                            key={item.key}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 12,
                              paddingVertical: 12,
                              borderBottomWidth: idx < arr.length - 1 ? 1 : 0,
                              borderBottomColor: COLORS.divider,
                            }}
                          >
                            <View
                              style={{
                                width: 38,
                                height: 38,
                                borderRadius: 12,
                                backgroundColor: COLORS.lightPurple,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              {item.kind === "nut" ? (
                                <Utensils size={18} color={COLORS.btnEnd} />
                              ) : item.kind === "ex" ? (
                                <Activity size={18} color={COLORS.btnEnd} />
                              ) : (
                                <ClipboardList size={18} color={COLORS.btnEnd} />
                              )}
                            </View>
                            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14.5, fontWeight: "600", color: COLORS.text, flex: 1, lineHeight: 20 }}>
                              {item.text}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                </View>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
