import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  PixelRatio,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Download,
  Frown,
  Headphones,
  Meh,
  MessageCircle,
  MoreVertical,
  Pill,
  ShieldCheck,
  ShoppingBag,
  Smile,
  Stethoscope,
} from "lucide-react-native";
import {
  acceptAllPlanVisits,
  acceptVisit,
  ApiError,
  ApprovedPlanItem,
  CareRequestItem,
  CheckinMood,
  fetchApprovedPlans,
  fetchHealthAlerts,
  fetchLatestVisitSummary,
  fetchNotifications,
  fetchPatientCareRequests,
  fetchPatientCheckins,
  fetchPatientMe,
  fetchPatientMedicineHistory,
  fetchPatientTrends,
  fetchReminders,
  fetchVisits,
  getLocalIsoDate,
  PatientCareCaseState,
  HealthAlertItem,
  LatestVisitSummaryResponse,
  markReminderDone,
  NotificationItem,
  PatientCheckinItem,
  PatientMeInfo,
  PatientTrendsResponse,
  ReminderItem,
  upsertPatientCheckin,
  Visit,
} from "../../api";
import { downloadAndShareVisitReportPdf } from "../../pdfReport";
import { CircularProgressRing } from "../../components/CircularProgressRing";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { ProposeTimeSheet } from "../../components/nurse/ProposeTimeSheet";
import { ErrorState, LoadingState } from "../../components/States";
import { getFriendlyStatusLabel } from "../../components/StatusBadge";
import { CareChecklistItem, useTodaysCare } from "../../hooks/useTodaysCare";
import { AppLang, formatStr, getStr, STRINGS } from "../../i18n";
import { getSlotScheduleInfo, syncMedicineNotifications } from "../../notifications";
import { getAcknowledgedAlertIds, getLocalTicksForDate, saveLocalTicksForDate } from "../../storage/localState";
import { theme, useTextScale } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { getCanonicalVisitStatus, getRescheduleStatusText, isVisitNeedingNurseArrangement } from "../../utils/visitStatus";

const MENU_TIP_STORAGE_KEY = "vq_patient_menu_tip_seen_v1";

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
  urgentBg: "#FDE8E6",
  urgentText: "#8C1A14",
  confirmedText: "#14693A",
  confirmedBg: "#E6F6EC",
  pendingText: "#7A5200",
  pendingBg: "#FFF1C9",
  missedText: "#A31F18",
  missedBg: "#FDE8E6",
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

const PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  review: 3,
  attention: 2,
  info: 1,
};

function isUrgentVitalAlert(a: HealthAlertItem): boolean {
  const alertType = (a.alert_type || "").toLowerCase().trim();
  const priority = (a.priority || "").toLowerCase().trim();
  const severity = String((a as { severity?: unknown }).severity || "").toLowerCase().trim();
  const detailStatus = String(a.details?.status || "").toLowerCase().trim();
  const title = (a.title || "").toLowerCase();
  return (
    alertType === "vital_threshold" ||
    a.is_critical === true ||
    priority === "urgent" ||
    severity === "urgent" ||
    detailStatus === "urgent" ||
    title.startsWith("urgent")
  );
}

function hasNewerInRangeReading(a: HealthAlertItem, trendsData: PatientTrendsResponse | null): boolean {
  if (!trendsData || !trendsData.points || trendsData.points.length === 0) return false;
  const alertDate = a.created_at ? getLocalIsoDate(new Date(a.created_at)) : "";
  const sortedPoints = [...trendsData.points].sort((p1, p2) => (p2.visit_date || "").localeCompare(p1.visit_date || ""));
  const latestPoint = sortedPoints[0];
  if (!latestPoint || !latestPoint.visit_date) return false;
  if (trendsData.metrics && trendsData.metrics.length > 0 && latestPoint.visit_date > alertDate) {
    return trendsData.metrics.every((m) => !m.needsReview);
  }
  return Boolean(alertDate && latestPoint.visit_date > alertDate && (!latestPoint.alerts || latestPoint.alerts.length === 0));
}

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

function getStatusTagColors(status: string): { bg: string; text: string } {
  const key = (status || "").toUpperCase().trim();
  if (key === "CONFIRMED" || key === "PATIENT_ACCEPTED" || key === "COMPLETED" || key === "APPROVED" || key === "DONE") {
    return { bg: COLORS.confirmedBg, text: COLORS.confirmedText };
  }
  if (key === "MISSED" || key === "CANCELLED" || key === "REJECTED") {
    return { bg: COLORS.missedBg, text: COLORS.missedText };
  }
  return { bg: COLORS.pendingBg, text: COLORS.pendingText };
}

function getAlertReadingValue(alert: HealthAlertItem): string {
  const val = alert.details?.current_value;
  const unit = alert.details?.unit;
  if (val !== undefined && val !== null && String(val).trim() !== "") {
    return [String(val), unit ? String(unit) : ""].filter(Boolean).join(" ");
  }
  return alert.message || "";
}

function buildRestCareSummary(restItems: CareChecklistItem[]): string {
  const parts: string[] = [];
  const timedSlots = new Set<string>();
  const prnLabels: string[] = [];
  let hasNutrition = false;

  for (const item of restItems) {
    const rtype = (item.reminder_type || "medicine").toLowerCase().trim();
    const slot = (item.time_of_day || "").toLowerCase().trim();
    if (rtype === "nutrition" || rtype === "diet" || rtype === "advice" || item.title.toLowerCase().includes("nutrition")) {
      hasNutrition = true;
    } else if (slot === "when needed" || slot === "as needed" || slot === "prn" || slot === "sos") {
      const shortName = (item.title || "").trim().split(/\s+/)[0] || item.title;
      prnLabels.push(`${shortName} (as needed)`);
    } else {
      const sched = getSlotScheduleInfo(item.time_of_day, item.timing, item.done_today);
      timedSlots.add(sched.timeText ? `${sched.timeText} doses` : `${sched.slotLabel} doses`);
    }
  }

  for (const slotLabel of timedSlots) parts.push(slotLabel);
  for (const prn of prnLabels) parts.push(prn);
  if (hasNutrition) parts.push("Nutrition Advice");

  return parts.join(" · ");
}

export default function PatientTodayScreen({
  token,
  patientName,
  lang = "en",
  topInset = 0,
  onOpenVisits,
  onSelectVisit,
  onOpenReports,
  onSelectReport,
  onOpenPlan,
  onOpenAlerts,
  onOpenMessages,
  onOpenFamily: _onOpenFamily,
  onOpenNotifications,
  onOpenSettings: _onOpenSettings,
  onOpenStore,
  onOpenSupport,
  onOpenLastVisit,
  onOpenFeeling,
  onOpenWeekMeds,
  onOpenExtraCare,
  onOpenInsuranceAssist,
  unreadMessagesCount = 0,
  unreadAlertsCount = 0,
  unreadSupportCount = 0,
  careCase = null,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  topInset?: number;
  careCase?: PatientCareCaseState | null;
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
  onOpenStore?: () => void;
  onOpenSupport?: () => void;
  onOpenLastVisit: () => void;
  onOpenFeeling: () => void;
  onOpenWeekMeds: () => void;
  onOpenExtraCare: () => void;
  onOpenInsuranceAssist?: () => void;
  unreadMessagesCount?: number;
  unreadAlertsCount?: number;
  unreadSupportCount?: number;
}) {
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [healthAlerts, setHealthAlerts] = useState<HealthAlertItem[]>([]);
  const [acknowledgedIds, setAcknowledgedIds] = useState<Set<number>>(new Set());
  const [localTickIds, setLocalTickIds] = useState<Set<number>>(new Set());
  const [trends, setTrends] = useState<PatientTrendsResponse | null>(null);
  const [latestSummary, setLatestSummary] = useState<LatestVisitSummaryResponse | null>(null);
  const [recentCheckins, setRecentCheckins] = useState<PatientCheckinItem[]>([]);
  const [careRequests, setCareRequests] = useState<CareRequestItem[]>([]);
  const [weekMedStats, setWeekMedStats] = useState<{ taken: number; expected: number } | null>(null);
  const [patientMe, setPatientMe] = useState<PatientMeInfo | null>(null);
  const [latestPlan, setLatestPlan] = useState<ApprovedPlanItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyDoseId, setBusyDoseId] = useState<number | null>(null);
  const [busyVisitId, setBusyVisitId] = useState<number | null>(null);
  const [proposeHeroVisit, setProposeHeroVisit] = useState<Visit | null>(null);
  const [savingMood, setSavingMood] = useState<CheckinMood | null>(null);
  const [error, setError] = useState("");
  const [careCaseAcceptedMsg, setCareCaseAcceptedMsg] = useState("");
  const [acceptingAllCareCase, setAcceptingAllCareCase] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showTip, setShowTip] = useState(false);
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });
  const [btnSize, setBtnSize] = useState({ width: 0, height: 0 });

  const t = STRINGS[lang];
  const { s, factor: textScaleFactor } = useTextScale();
  const { width: winWidth } = useWindowDimensions();

  useEffect(() => {
    AsyncStorage.getItem(MENU_TIP_STORAGE_KEY)
      .then((seen) => {
        if (!seen) setShowTip(true);
      })
      .catch(() => {});
  }, []);

  function dismissTip() {
    setShowTip(false);
    AsyncStorage.setItem(MENU_TIP_STORAGE_KEY, "1").catch(() => {});
  }

  const getWeekMonSun = useCallback((iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const dow = dt.getDay();
    const diffMon = dow === 0 ? -6 : 1 - dow;
    const mon = new Date(y, m - 1, d + diffMon);
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    const fmt = (x: Date) =>
      `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    return { monIso: fmt(mon), sunIso: fmt(sun) };
  }, []);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const todayIso = getLocalIsoDate();
      const { monIso, sunIso } = getWeekMonSun(todayIso);
      const [r, v, n, a, me, ackIds, tickIds, sumData, chkList, reqList, medHist] = await Promise.all([
        fetchReminders(token),
        fetchVisits(token),
        fetchNotifications(token),
        fetchHealthAlerts(token, "all").catch(() => []),
        fetchPatientMe(token).catch(() => null),
        getAcknowledgedAlertIds().catch(() => new Set<number>()),
        getLocalTicksForDate(todayIso).catch(() => new Set<number>()),
        fetchLatestVisitSummary(token).catch(() => null),
        fetchPatientCheckins(token, 1).catch(() => []),
        fetchPatientCareRequests(token).catch(() => []),
        fetchPatientMedicineHistory(token, monIso, sunIso).catch(() => null),
      ]);
      setReminders(r);
      setVisits(v);
      setNotifs(n);
      setHealthAlerts(a);
      setPatientMe(me);
      setAcknowledgedIds(ackIds);
      setLocalTickIds(tickIds);
      setLatestSummary(sumData);
      setRecentCheckins(chkList);
      setCareRequests(reqList);
      if (medHist?.days) {
        const totals = medHist.days.reduce(
          (acc, d) => ({ taken: acc.taken + d.taken, expected: acc.expected + d.expected }),
          { taken: 0, expected: 0 }
        );
        setWeekMedStats(totals);
      }
      syncMedicineNotifications(r).catch(() => {});
      if (me?.id) {
        const [plans, trendsData] = await Promise.all([
          fetchApprovedPlans(token, me.id).catch(() => []),
          fetchPatientTrends(token, me.id).catch(() => null),
        ]);
        setLatestPlan(plans[0] || null);
        setTrends(trendsData);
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

  async function handleMarkDone(item: CareChecklistItem) {
    if (busyDoseId !== null) return;
    setBusyDoseId(item.id);
    setError("");
    try {
      await Promise.all(item.duplicateIds.map((rid) => markReminderDone(token, rid)));
      const updatedTicks = await saveLocalTicksForDate(getLocalIsoDate(), item.duplicateIds);
      setLocalTickIds(updatedTicks);
      const idSet = new Set(item.duplicateIds);
      setReminders((prev) => prev.map((r) => (idSet.has(r.id) ? { ...r, done_today: true } : r)));
      const { monIso, sunIso } = getWeekMonSun(getLocalIsoDate());
      fetchPatientMedicineHistory(token, monIso, sunIso)
        .then((medHist) => {
          if (medHist?.days) {
            setWeekMedStats(
              medHist.days.reduce(
                (acc, d) => ({ taken: acc.taken + d.taken, expected: acc.expected + d.expected }),
                { taken: 0, expected: 0 }
              )
            );
          }
        })
        .catch(() => {});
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
      const updated = await acceptVisit(token, visitId, heroVisit?.id === visitId ? heroVisit.proposal_version : undefined);
      setVisits((prev) => prev.map((v) => (v.id === visitId ? updated : v)));
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 409 && e.code === "NURSE_TIME_CONFLICT") {
        setError(getStr(lang, "nurseUnavailableSlot"));
      } else {
        setError(e instanceof Error ? e.message : "Could not accept visit");
      }
    } finally {
      setBusyVisitId(null);
    }
  }

  const dateLabel = formatFriendlyDate(new Date(), lang);
  const care = useTodaysCare(reminders, localTickIds);

  const todayStr = getLocalIsoDate();
  const homeAlerts = healthAlerts.filter((a) => {
    if (isUrgentVitalAlert(a)) {
      return !hasNewerInRangeReading(a, trends);
    }
    const createdToday = Boolean(a.created_at) && getLocalIsoDate(new Date(a.created_at)) === todayStr;
    if (!createdToday) return false;
    if (a.alert_type === "missed_medication" && (acknowledgedIds.has(a.id) || a.is_read)) return false;
    return true;
  });

  const sortedAlerts = [...homeAlerts].sort((a, b) => {
    const rA = (isUrgentVitalAlert(a) ? 10 : 0) + (PRIORITY_RANK[a.priority] || 0);
    const rB = (isUrgentVitalAlert(b) ? 10 : 0) + (PRIORITY_RANK[b.priority] || 0);
    return rB - rA;
  });

  const urgentHomeAlerts = sortedAlerts.filter(isUrgentVitalAlert);
  const topUrgentAlert = urgentHomeAlerts[0] || null;
  const extraAlertsCount = Math.max(0, homeAlerts.length - 1);

  const upcomingVisit =
    visits.find((v) => v.visit_date >= todayStr && v.status !== "COMPLETED" && v.status !== "CANCELLED") ||
    null;
  const latestCompleted = visits.find((v) => v.status === "COMPLETED") || null;
  const heroVisit = upcomingVisit || latestCompleted;
  const heroLabel = upcomingVisit ? t.nextVisit : t.lastVisit;
  const unreadNotifCount = notifs.filter((n) => !n.is_read).length;
  const totalAlertBadgeCount = unreadAlertsCount || homeAlerts.length;
  const hasUnreadMenu = unreadMessagesCount > 0 || totalAlertBadgeCount > 0 || unreadSupportCount > 0;

  const assignedNurseName = upcomingVisit?.nurse_name || patientMe?.assigned_nurse_name || heroVisit?.nurse_name || "";
  const doctorName = patientMe?.treating_doctor_name || latestPlan?.approved_by_name || "";

  const lastVisitHasReview = Boolean(
    latestSummary?.metrics?.some((m) => m.out_of_range) ??
      latestSummary?.vitals?.some((vt) => vt.out_of_range)
  );
  const lastVisitHighlight = latestSummary?.visit?.visit_date
    ? formatFriendlyDate(latestSummary.visit.visit_date, lang)
    : latestCompleted
      ? formatFriendlyDate(latestCompleted.visit_date, lang)
      : "No visits";

  async function handleQuickCheckin(selectedMood: CheckinMood) {
    if (savingMood) return;
    setSavingMood(selectedMood);
    setError("");
    try {
      const saved = await upsertPatientCheckin(token, {
        mood: selectedMood,
        symptoms: [],
        note: "",
        original_text: "",
        original_lang: lang,
        input_method: "TYPED",
        checkin_date: todayStr,
      });
      setRecentCheckins((prev) => [saved, ...prev.filter((c) => c.checkin_date !== todayStr)]);
      if (selectedMood === "NOT_WELL") {
        onOpenFeeling();
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not save check-in");
    } finally {
      setSavingMood(null);
    }
  }

  const todayCheckin = recentCheckins.find((c) => c.checkin_date === todayStr) || null;
  const feelingDoneToday = Boolean(todayCheckin);
  const openCareReq = careRequests.find((cr) => cr.status === "REQUESTED" || cr.status === "ASSIGNED") || null;

  const visitsNeedingNurse = visits.filter(
    (v) =>
      isVisitNeedingNurseArrangement(getCanonicalVisitStatus(v)) &&
      (v.status || "").toUpperCase() !== "PROPOSED" &&
      !v.nurse_name
  );
  const arrangingNurseDates = Array.from(
    new Set(visitsNeedingNurse.map((v) => formatFriendlyDate(v.visit_date, lang)).filter(Boolean))
  ).join(", ");
  const heroCanonicalStatus = heroVisit ? getCanonicalVisitStatus(heroVisit) : null;
  const heroIsNurseProposal = Boolean(
    heroVisit &&
      (heroVisit.status || "").toUpperCase() === "PROPOSED" &&
      (heroVisit.proposed_by_role === "nurse" || (heroVisit.nurse_accepted && !heroVisit.patient_accepted))
  );
  const heroWaitingPatientConfirm = heroCanonicalStatus === "patient_pending" || heroIsNurseProposal;
  const heroStatusLabel = heroVisit ? getRescheduleStatusText(heroVisit, "patient") : "";
  const heroStatusColors = heroCanonicalStatus
    ? getStatusTagColors(heroCanonicalStatus === "confirmed" ? "Confirmed" : heroStatusLabel)
    : { bg: COLORS.pendingBg, text: COLORS.pendingText };

  // Today's Care: first 2 items that are due or missed (fall back to first 2 items if none due/missed)
  const dueOrMissedItems = care.items.filter((r) => {
    if (r.done_today) return false;
    const doseState = getSlotScheduleInfo(r.time_of_day, r.timing, r.done_today).doseState;
    return r.canTick || doseState === "MISSED";
  });
  const visibleCareItems = (dueOrMissedItems.length > 0 ? dueOrMissedItems : care.items).slice(0, 2);
  const visibleCareIds = new Set(visibleCareItems.map((i) => i.id));
  const restCareItems = care.items.filter((i) => !visibleCareIds.has(i.id));
  const restCareSummary = buildRestCareSummary(restCareItems);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.pageBg }}>
      <PatientAppHeader
        patientName={patientName}
        lang={lang}
        dateLabel={dateLabel}
        topInset={topInset}
        unreadCount={unreadNotifCount}
        unreadMessagesCount={unreadMessagesCount}
        unreadAlertsCount={unreadAlertsCount}
        unreadSupportCount={unreadSupportCount}
        onOpenStore={onOpenStore}
        onOpenNotifications={onOpenNotifications}
        onOpenPastReports={onOpenReports}
        onOpenMessages={onOpenMessages}
        onOpenAlerts={onOpenAlerts}
        onOpenSupport={onOpenSupport}
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {careCase && !careCase.locked && careCase.has_care_case ? (
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 18,
              borderWidth: 1,
              borderColor: theme.colors.border,
              padding: 16,
              marginBottom: 14,
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "800", color: theme.colors.textPrimary }}>
              Your care plan
            </Text>
            {careCase.doctor_hospital ? (
              <View style={{ backgroundColor: "#F7F5FF", borderRadius: 12, padding: 12 }}>
                <Text style={{ fontSize: 11, fontWeight: "700", color: theme.colors.textSecondary }}>
                  Doctor and hospital
                </Text>
                <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 2 }}>
                  {careCase.doctor_hospital}
                </Text>
              </View>
            ) : null}
            {careCase.first_36_hours ? (
              <View style={{ backgroundColor: "#EAE4FF", borderRadius: 12, padding: 12 }}>
                <Text style={{ fontSize: 12, fontWeight: "800", color: theme.colors.primaryDark }}>
                  First 36 hours
                </Text>
                <Text style={{ fontSize: 13, color: theme.colors.textPrimary, marginTop: 3 }}>
                  {careCase.first_36_hours}
                </Text>
              </View>
            ) : null}
            {(careCase.daily_routine || careCase.nutrition) ? (
              <View style={{ backgroundColor: "#FAF9FF", borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, padding: 12, gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: "800", color: theme.colors.textPrimary }}>Today</Text>
                {careCase.daily_routine ? (
                  <Text style={{ fontSize: 12, color: theme.colors.textPrimary }}>
                    <Text style={{ fontWeight: "700" }}>Daily routine: </Text>
                    {careCase.daily_routine}
                  </Text>
                ) : null}
                {careCase.nutrition ? (
                  <Text style={{ fontSize: 12, color: theme.colors.textPrimary }}>
                    <Text style={{ fontWeight: "700" }}>Nutrition: </Text>
                    {careCase.nutrition}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {careCase.visits && careCase.visits.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: "800", color: theme.colors.textPrimary }}>
                  Visits ({careCase.visits.length} scheduled)
                </Text>
                {careCase.visits.slice(0, 3).map((cv) => (
                  <View
                    key={cv.id}
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      backgroundColor: "#FAF9FF",
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.textPrimary }}>
                      {cv.visit_date}, {cv.visit_time}
                    </Text>
                    <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>{cv.nurse_name}</Text>
                  </View>
                ))}
                {careCase.care_plan_id && careCase.visits.some((cv) => !cv.patient_accepted) ? (
                  <TouchableOpacity
                    disabled={acceptingAllCareCase}
                    onPress={async () => {
                      if (!careCase.care_plan_id) return;
                      setAcceptingAllCareCase(true);
                      try {
                        const res = await acceptAllPlanVisits(token, careCase.care_plan_id);
                        setCareCaseAcceptedMsg(`Accepted ${res.accepted_count} visit(s)`);
                        load(true);
                      } catch {
                        // ignore
                      } finally {
                        setAcceptingAllCareCase(false);
                      }
                    }}
                    style={{
                      backgroundColor: theme.colors.primary,
                      borderRadius: 12,
                      paddingVertical: 10,
                      alignItems: "center",
                      marginTop: 4,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13 }}>
                      {acceptingAllCareCase
                        ? "Accepting..."
                        : `Accept all ${careCase.visits.length} visits`}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                {careCaseAcceptedMsg ? (
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.successText, textAlign: "center" }}>
                    {careCaseAcceptedMsg}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}
        {/* 1. Purple Gradient Hero (bottom corners radius 36) */}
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
            paddingTop: 6,
            paddingBottom: 22,
            paddingHorizontal: 16,
            backgroundColor: COLORS.heroStart,
          }}
        >
          {heroSize.width > 0 && heroSize.height > 0 ? (
            <Svg
              width={heroSize.width}
              height={heroSize.height}
              style={{ position: "absolute", top: 0, left: 0 }}
            >
              <Defs>
                <LinearGradient id="heroGrad" x1="0.15" y1="0" x2="0.85" y2="1">
                  <Stop offset="0" stopColor={COLORS.heroStart} />
                  <Stop offset="1" stopColor={COLORS.heroEnd} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={heroSize.width} height={heroSize.height} fill="url(#heroGrad)" />
            </Svg>
          ) : null}

          {/* White "Next Nurse Visit" Card */}
          <View
            style={{
              marginTop: 14,
              backgroundColor: COLORS.cardBg,
              borderRadius: 26,
              padding: 18,
              ...CARD_SHADOW,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <Text
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 12,
                  fontWeight: "700",
                  color: COLORS.btnEnd,
                  letterSpacing: 0.9,
                  textTransform: "uppercase",
                }}
              >
                {heroLabel}
              </Text>
              {heroVisit ? (
                <View
                  style={{
                    backgroundColor: heroStatusColors.bg,
                    borderRadius: 999,
                    paddingHorizontal: 11,
                    paddingVertical: 4,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 12,
                      fontWeight: "700",
                      color: heroStatusColors.text,
                    }}
                  >
                    {heroStatusLabel}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text
              style={{
                fontFamily: FONT_FAMILY,
                fontSize: 22,
                fontWeight: "800",
                color: COLORS.text,
                marginTop: 8,
                letterSpacing: -0.3,
              }}
            >
              {heroVisit ? `${formatFriendlyDate(heroVisit.visit_date, lang)} · ${heroVisit.visit_time}` : "No upcoming visit"}
            </Text>

            {heroVisit ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 }}>
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: COLORS.btnEnd,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                    {getInitials(heroVisit.nurse_name || "RN")}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14.5, fontWeight: "700", color: COLORS.text }}>
                    {heroVisit.nurse_name
                      ? getStr(lang, "yourNurseForVisit").replace("{name}", heroVisit.nurse_name)
                      : "Assigned soon"}
                  </Text>
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2 }}>
                    {heroIsNurseProposal
                      ? "New time, please confirm"
                      : heroVisit.status === "PROPOSED" && heroVisit.proposed_by_role === "patient"
                      ? "Waiting for nurse"
                      : "Home Care Visit"}
                  </Text>
                </View>
              </View>
            ) : null}

            {heroIsNurseProposal && heroVisit ? (
              <View
                style={{
                  marginTop: 12,
                  backgroundColor: COLORS.pendingBg,
                  borderRadius: 14,
                  padding: 12,
                  gap: 4,
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, fontWeight: "800", color: COLORS.pendingText }}>
                  New time, please confirm
                </Text>
                {heroVisit.previous_visit_date || heroVisit.previous_visit_time ? (
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, color: COLORS.textSecondary }}>
                    Old time: {formatFriendlyDate(heroVisit.previous_visit_date || heroVisit.visit_date, lang)} · {heroVisit.previous_visit_time || ""}
                  </Text>
                ) : null}
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, fontWeight: "700", color: COLORS.text }}>
                  New time: {formatFriendlyDate(heroVisit.visit_date, lang)} · {heroVisit.visit_time}
                </Text>
                {heroVisit.change_reason ? (
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, color: COLORS.textSecondary }}>
                    Reason: {heroVisit.change_reason}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* Primary Gradient Button(s) */}
            {heroIsNurseProposal && heroVisit ? (
              <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                <TouchableOpacity
                  disabled={busyVisitId === heroVisit.id}
                  onPress={() => handleAcceptVisit(heroVisit.id)}
                  accessibilityRole="button"
                  accessibilityLabel="Accept"
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderRadius: 24,
                    backgroundColor: COLORS.btnEnd,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: busyVisitId === heroVisit.id ? 0.6 : 1,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, color: "#FFFFFF", fontSize: 14.5, fontWeight: "700" }}>
                    {busyVisitId === heroVisit.id ? "Please wait..." : "Accept"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setProposeHeroVisit(heroVisit)}
                  accessibilityRole="button"
                  accessibilityLabel="Choose another time"
                  style={{
                    flex: 1.2,
                    minHeight: 48,
                    borderRadius: 24,
                    backgroundColor: COLORS.lightPurple,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 10,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, color: COLORS.btnEnd, fontSize: 13.5, fontWeight: "700" }}>
                    Choose another time
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
            <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                onLayout={(e) => {
                  const { width, height } = e.nativeEvent.layout;
                  if (width !== btnSize.width || height !== btnSize.height) {
                    setBtnSize({ width, height });
                  }
                }}
                onPress={() => {
                  if (heroVisit?.status === "COMPLETED") onSelectReport(heroVisit);
                  else if (heroVisit && onSelectVisit) onSelectVisit(heroVisit);
                  else onOpenVisits();
                }}
                activeOpacity={0.9}
                accessibilityRole="button"
                accessibilityLabel={
                  heroVisit?.status === "COMPLETED" ? "View Report" : heroVisit ? "View Details" : "Open Calendar"
                }
                style={{
                  flex: 1,
                  minHeight: 48,
                  borderRadius: 24,
                  overflow: "hidden",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: COLORS.btnEnd,
                }}
              >
                {btnSize.width > 0 && btnSize.height > 0 ? (
                  <Svg
                    width={btnSize.width}
                    height={btnSize.height}
                    style={{ position: "absolute", top: 0, left: 0 }}
                  >
                    <Defs>
                      <LinearGradient id="btnGrad" x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={COLORS.btnStart} />
                        <Stop offset="1" stopColor={COLORS.btnEnd} />
                      </LinearGradient>
                    </Defs>
                    <Rect x={0} y={0} width={btnSize.width} height={btnSize.height} fill="url(#btnGrad)" />
                  </Svg>
                ) : null}
                <Text style={{ fontFamily: FONT_FAMILY, color: "#FFFFFF", fontSize: 15, fontWeight: "700" }}>
                  {heroVisit?.status === "COMPLETED" ? "View Report" : heroVisit ? "View Details" : "Open Calendar"}
                </Text>
              </TouchableOpacity>

              {upcomingVisit && heroCanonicalStatus === "patient_pending" ? (
                <TouchableOpacity
                  disabled={busyVisitId === upcomingVisit.id}
                  onPress={() => handleAcceptVisit(upcomingVisit.id)}
                  accessibilityRole="button"
                  accessibilityLabel="Accept Visit"
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderRadius: 24,
                    backgroundColor: COLORS.lightPurple,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: busyVisitId === upcomingVisit.id ? 0.6 : 1,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, color: COLORS.btnEnd, fontSize: 14, fontWeight: "700" }}>
                    {busyVisitId === upcomingVisit.id ? "Please wait..." : "Accept Visit"}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
            )}

            {heroWaitingPatientConfirm && !heroIsNurseProposal ? (
              <View
                style={{
                  marginTop: 12,
                  backgroundColor: COLORS.pendingBg,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontFamily: FONT_FAMILY,
                    fontSize: 12.5,
                    fontWeight: "700",
                    color: COLORS.pendingText,
                    textAlign: "center",
                  }}
                >
                  {heroVisit?.nurse_name ? `${heroVisit.nurse_name} accepted` : "Nurse accepted"} · Waiting for your confirmation
                </Text>
              </View>
            ) : arrangingNurseDates ? (
              <Text
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 12.5,
                  fontWeight: "600",
                  color: COLORS.btnEnd,
                  textAlign: "center",
                  marginTop: 12,
                  lineHeight: 18,
                }}
              >
                {formatStr(lang, "arrangingNurseBanner", { date: arrangingNurseDates })}
              </Text>
            ) : null}
          </View>
        </View>

        {/* Body Sections */}
        <View style={{ paddingHorizontal: 16, paddingTop: 14, gap: 14 }}>
          {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

          {loading ? (
            <LoadingState count={4} />
          ) : (
            <>
              {/* Quick Check-In Card or Compact Today Status */}
              {!todayCheckin ? (
                <View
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
                      fontSize: 16,
                      fontWeight: "700",
                      color: COLORS.text,
                    }}
                  >
                    How are you feeling today?
                  </Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(
                      [
                        { key: "GOOD", label: t.moodGood, Icon: Smile },
                        { key: "OKAY", label: t.moodOkay, Icon: Meh },
                        { key: "NOT_WELL", label: t.moodNotWell, Icon: Frown },
                      ] as const
                    ).map(({ key, label, Icon: IconComp }) => {
                      const isBusy = savingMood === key;
                      return (
                        <TouchableOpacity
                          key={key}
                          accessibilityRole="button"
                          accessibilityLabel={label}
                          disabled={savingMood !== null}
                          onPress={() => handleQuickCheckin(key)}
                          style={{
                            flex: 1,
                            minHeight: 48,
                            borderRadius: 14,
                            borderWidth: 1,
                            borderColor: key === "NOT_WELL" ? "#F5C2C7" : "#E5E7EB",
                            backgroundColor: key === "NOT_WELL" ? "#FFF4F3" : "#F8F6FF",
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 6,
                            paddingHorizontal: 8,
                            opacity: savingMood !== null && !isBusy ? 0.6 : 1,
                          }}
                        >
                          <IconComp size={18} color={key === "NOT_WELL" ? COLORS.urgent : COLORS.btnEnd} />
                          <Text
                            style={{
                              fontFamily: FONT_FAMILY,
                              fontSize: 13.5,
                              fontWeight: "700",
                              color: key === "NOT_WELL" ? COLORS.urgent : COLORS.text,
                            }}
                          >
                            {isBusy ? "..." : label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ) : (
                <View
                  style={{
                    backgroundColor: COLORS.cardBg,
                    borderRadius: 18,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    ...CARD_SHADOW,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: COLORS.confirmedText }}>
                    Today: {todayCheckin.mood === "GOOD" ? t.moodGood : todayCheckin.mood === "OKAY" ? t.moodOkay : t.moodNotWell} ✓
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Add details"
                    onPress={onOpenFeeling}
                    style={{ paddingVertical: 4, paddingHorizontal: 8 }}
                  >
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13.5, fontWeight: "700", color: COLORS.btnEnd }}>
                      Add details
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* 2. Urgent Review Card (red) - show only if there are urgent alerts */}
              {topUrgentAlert ? (
                <TouchableOpacity
                  onPress={onOpenAlerts}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={topUrgentAlert.title}
                  style={{
                    backgroundColor: COLORS.urgentBg,
                    borderRadius: 22,
                    padding: 14,
                    minHeight: 68,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    ...CARD_SHADOW,
                  }}
                >
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 14,
                      backgroundColor: COLORS.urgent,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <AlertTriangle size={21} color="#FFFFFF" strokeWidth={2.2} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: FONT_FAMILY,
                        fontSize: 14.5,
                        fontWeight: "700",
                        color: COLORS.urgentText,
                        lineHeight: 19,
                      }}
                    >
                      {topUrgentAlert.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontFamily: FONT_FAMILY,
                        fontSize: 13,
                        fontWeight: "600",
                        color: COLORS.text,
                        marginTop: 3,
                      }}
                    >
                      {getAlertReadingValue(topUrgentAlert)}
                      {extraAlertsCount > 0
                        ? ` · ${getStr(lang, "plusMoreAlerts").replace("{count}", String(extraAlertsCount))}`
                        : ""}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={COLORS.urgent} strokeWidth={2.3} />
                </TouchableOpacity>
              ) : null}

              {/* 3. Today's Care Card */}
              <View
                style={{
                  backgroundColor: COLORS.cardBg,
                  borderRadius: 26,
                  padding: 18,
                  ...CARD_SHADOW,
                }}
              >
                <TouchableOpacity
                  onPress={onOpenPlan}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={t.todaysCare}
                  style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56 }}
                >
                  <CircularProgressRing
                    progress={care.totalCount > 0 ? care.doneCount / care.totalCount : 0}
                    size={62}
                    strokeWidth={6}
                    label={care.totalCount > 0 ? `${care.pct}%` : "0%"}
                    color={care.allCompleted ? COLORS.confirmedText : COLORS.btnEnd}
                    trackColor={COLORS.lightPurple}
                    textColor={COLORS.text}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: FONT_FAMILY,
                        fontSize: s(17),
                        fontWeight: "700",
                        color: COLORS.text,
                      }}
                    >
                      {t.todaysCare}
                    </Text>
                    <Text
                      style={{
                        fontFamily: FONT_FAMILY,
                        fontSize: 13,
                        color: COLORS.textSecondary,
                        marginTop: 2,
                      }}
                    >
                      {care.totalCount === 0
                        ? "Daily activities appear once your plan is approved."
                        : care.allCompleted
                          ? t.allDoneToday
                          : `${care.doneCount} of ${care.totalCount} completed today`}
                    </Text>
                  </View>
                </TouchableOpacity>

                {care.allMedicinesDoneToday ? (
                  <View
                    style={{
                      marginTop: 12,
                      backgroundColor: COLORS.confirmedBg,
                      borderRadius: 14,
                      padding: 10,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <CheckCircle2 size={17} color={COLORS.confirmedText} strokeWidth={2.3} />
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, fontWeight: "700", color: COLORS.confirmedText }}>
                      All medicines done for today
                    </Text>
                  </View>
                ) : null}

                {visibleCareItems.length > 0 ? (
                  <View style={{ marginTop: 12 }}>
                    {visibleCareItems.map((r, idx) => {
                      const info = getSlotScheduleInfo(r.time_of_day, r.timing, r.done_today);
                      const lockedEarly = !r.done_today && !r.canTick;
                      const badgeStatus = r.done_today ? "DONE" : lockedEarly ? "PENDING" : info.doseState;
                      const badgeColors = getStatusTagColors(badgeStatus);
                      const badgeLabel = lockedEarly ? t.upcoming : getFriendlyStatusLabel(badgeStatus, lang);
                      const subline = [info.timeText, r.dose, r.timing].filter(Boolean).join(" · ");

                      return (
                        <TouchableOpacity
                          key={r.id}
                          accessibilityRole="button"
                          accessibilityLabel={`${r.title}${lockedEarly && r.availableFrom ? ` Available from ${r.availableFrom}` : ""}`}
                          disabled={r.done_today || lockedEarly || busyDoseId === r.id}
                          onPress={() => handleMarkDone(r)}
                          style={{
                            minHeight: 54,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 12,
                            paddingVertical: 12,
                            borderTopWidth: idx === 0 ? 1 : 0,
                            borderTopColor: COLORS.divider,
                            borderBottomWidth: idx < visibleCareItems.length - 1 ? 1 : 0,
                            borderBottomColor: COLORS.divider,
                            opacity: lockedEarly ? 0.65 : 1,
                          }}
                        >
                          <View
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 13,
                              borderWidth: 2,
                              borderColor: r.done_today
                                ? COLORS.confirmedText
                                : lockedEarly
                                  ? COLORS.textSecondary
                                  : COLORS.heroEnd,
                              backgroundColor: r.done_today ? COLORS.confirmedText : "#FFFFFF",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            {r.done_today ? <Check size={14} color="#FFFFFF" strokeWidth={3} /> : null}
                          </View>

                          <View style={{ flex: 1 }}>
                            <Text
                              style={{
                                fontFamily: FONT_FAMILY,
                                fontSize: s(15),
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
                                  fontSize: 11.5,
                                  fontWeight: "600",
                                  color: COLORS.textSecondary,
                                  marginTop: 2,
                                }}
                              >
                                {t.availableFrom} {r.availableFrom}
                              </Text>
                            ) : null}
                          </View>

                          <View
                            style={{
                              backgroundColor: badgeColors.bg,
                              borderRadius: 999,
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                            }}
                          >
                            <Text
                              style={{
                                fontFamily: FONT_FAMILY,
                                fontSize: 11.5,
                                fontWeight: "700",
                                color: badgeColors.text,
                              }}
                            >
                              {badgeLabel}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}

                {restCareItems.length > 0 ? (
                  <TouchableOpacity
                    onPress={onOpenPlan}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`${restCareItems.length} more today`}
                    style={{
                      marginTop: 10,
                      backgroundColor: COLORS.pageBg,
                      borderRadius: 18,
                      paddingHorizontal: 14,
                      paddingVertical: 12,
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontFamily: FONT_FAMILY,
                          fontSize: 14,
                          fontWeight: "700",
                          color: COLORS.btnEnd,
                        }}
                      >
                        {restCareItems.length} more today
                      </Text>
                      {restCareSummary ? (
                        <Text
                          numberOfLines={2}
                          style={{
                            fontFamily: FONT_FAMILY,
                            fontSize: 12.5,
                            color: COLORS.textSecondary,
                            marginTop: 2,
                            lineHeight: 17,
                          }}
                        >
                          {restCareSummary}
                        </Text>
                      ) : null}
                    </View>
                    <ChevronRight size={18} color={COLORS.btnEnd} strokeWidth={2.3} />
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* 4. Quick Actions Card (4 equal columns or 2x2 grid on narrow/scaled screens) */}
              {(() => {
                const scaleFactor = Math.max(PixelRatio.getFontScale(), textScaleFactor);
                const useTwoByTwo = winWidth < 360 || scaleFactor > 1.25;
                const tileStyle = useTwoByTwo
                  ? { width: "50%" as const, alignItems: "center" as const, paddingHorizontal: 4, paddingVertical: 6, minHeight: 44 }
                  : { flex: 1, alignItems: "center" as const, paddingHorizontal: 3, minHeight: 44 };
                return (
              <View
                style={{
                  backgroundColor: COLORS.cardBg,
                  borderRadius: 26,
                  paddingVertical: 14,
                  paddingHorizontal: 8,
                  flexDirection: "row",
                  flexWrap: useTwoByTwo ? "wrap" : "nowrap",
                  alignItems: "flex-start",
                  ...CARD_SHADOW,
                }}
              >
                {/* Action 1: Last Visit */}
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`${t.tileLastVisit} ${lastVisitHighlight}`}
                  onPress={onOpenLastVisit}
                  style={tileStyle}
                >
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 23,
                      backgroundColor: COLORS.lightPurple,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <ClipboardList size={20} color={COLORS.btnEnd} strokeWidth={2.1} />
                    {lastVisitHasReview ? (
                      <View
                        style={{
                          position: "absolute",
                          top: 1,
                          right: 1,
                          width: 11,
                          height: 11,
                          borderRadius: 6,
                          backgroundColor: COLORS.urgent,
                          borderWidth: 1.5,
                          borderColor: "#FFFFFF",
                        }}
                      />
                    ) : null}
                  </View>
                  <Text
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11.5,
                      fontWeight: "700",
                      color: COLORS.text,
                      textAlign: "center",
                      marginTop: 8,
                      lineHeight: 15,
                    }}
                  >
                    {t.tileLastVisit}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11,
                      fontWeight: "600",
                      color: COLORS.btnEnd,
                      textAlign: "center",
                      marginTop: 2,
                    }}
                  >
                    {lastVisitHighlight}
                  </Text>
                </TouchableOpacity>

                {/* Action 2: This Week's Medicines */}
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`${t.tileWeekMeds} ${care.scheduledMedsDoneCount} of ${care.scheduledMedsTotalCount}`}
                  onPress={onOpenWeekMeds}
                  style={tileStyle}
                >
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 23,
                      backgroundColor: COLORS.lightPurple,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Pill size={20} color={COLORS.btnEnd} strokeWidth={2.1} />
                  </View>
                  <Text
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11.5,
                      fontWeight: "700",
                      color: COLORS.text,
                      textAlign: "center",
                      marginTop: 8,
                      lineHeight: 15,
                    }}
                  >
                    {t.tileWeekMeds}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11,
                      fontWeight: "600",
                      color: COLORS.text,
                      textAlign: "center",
                      marginTop: 2,
                    }}
                  >
                    {weekMedStats && weekMedStats.expected > 0
                      ? `${weekMedStats.taken} of ${weekMedStats.expected}`
                      : care.scheduledMedsTotalCount > 0
                        ? `${care.scheduledMedsDoneCount} of ${care.scheduledMedsTotalCount}`
                        : "View week"}
                  </Text>
                </TouchableOpacity>

                {/* Action 3: Need Extra Care */}
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`${t.tileExtraCare} ${openCareReq ? openCareReq.status : ""}`}
                  onPress={onOpenExtraCare}
                  style={tileStyle}
                >
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 23,
                      backgroundColor: COLORS.lightPurple,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Stethoscope size={20} color={COLORS.btnEnd} strokeWidth={2.1} />
                  </View>
                  <Text
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11.5,
                      fontWeight: "700",
                      color: COLORS.text,
                      textAlign: "center",
                      marginTop: 8,
                      lineHeight: 15,
                    }}
                  >
                    {t.tileExtraCare}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11,
                      fontWeight: "600",
                      color: openCareReq
                        ? openCareReq.status === "ASSIGNED"
                          ? COLORS.confirmedText
                          : COLORS.pendingText
                        : COLORS.btnEnd,
                      textAlign: "center",
                      marginTop: 2,
                    }}
                  >
                    {openCareReq ? (openCareReq.status === "ASSIGNED" ? "Assigned" : "Requested") : "Request"}
                  </Text>
                </TouchableOpacity>

                {/* Action 4: Insurance Assist */}
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`${t.tileInsurance} ${t.tileInsuranceSub}`}
                  onPress={onOpenInsuranceAssist}
                  style={tileStyle}
                >
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 23,
                      backgroundColor: COLORS.lightPurple,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <ShieldCheck size={20} color={COLORS.btnEnd} strokeWidth={2.1} />
                  </View>
                  <Text
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11.5,
                      fontWeight: "700",
                      color: COLORS.text,
                      textAlign: "center",
                      marginTop: 8,
                      lineHeight: 15,
                    }}
                  >
                    {t.tileInsurance}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11,
                      fontWeight: "600",
                      color: COLORS.btnEnd,
                      textAlign: "center",
                      marginTop: 2,
                    }}
                  >
                    {t.tileInsuranceSub}
                  </Text>
                </TouchableOpacity>
              </View>
                );
              })()}

              {/* 5. Care Team Card */}
              {assignedNurseName || doctorName ? (
                <View
                  style={{
                    backgroundColor: COLORS.cardBg,
                    borderRadius: 26,
                    padding: 18,
                    ...CARD_SHADOW,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 17,
                      fontWeight: "700",
                      color: COLORS.text,
                      marginBottom: 14,
                    }}
                  >
                    {t.careTeam}
                  </Text>

                  {assignedNurseName ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                      <View
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 22,
                          backgroundColor: COLORS.btnEnd,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                          {getInitials(assignedNurseName)}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "700", color: COLORS.text }}>
                          {assignedNurseName}
                        </Text>
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2 }}>
                          Assigned Home Nurse
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={onOpenMessages}
                        accessibilityRole="button"
                        accessibilityLabel={t.message}
                        style={{
                          backgroundColor: COLORS.btnEnd,
                          borderRadius: 22,
                          paddingHorizontal: 16,
                          minHeight: 44,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>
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
                        paddingTop: assignedNurseName ? 12 : 0,
                        marginTop: assignedNurseName ? 12 : 0,
                        borderTopWidth: assignedNurseName ? 1 : 0,
                        borderTopColor: COLORS.divider,
                      }}
                    >
                      <View
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 22,
                          backgroundColor: COLORS.lightPurple,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Stethoscope size={20} color={COLORS.btnEnd} strokeWidth={2.1} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "700", color: COLORS.text }}>
                          {doctorName}
                        </Text>
                        <Text
                          style={{
                            fontFamily: FONT_FAMILY,
                            fontSize: 12.5,
                            color: COLORS.textSecondary,
                            marginTop: 2,
                            lineHeight: 17,
                          }}
                        >
                          Treating Doctor · Contact directly for appointments
                        </Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* 6. Latest Visit Report Card */}
              {latestCompleted ? (
                <View
                  style={{
                    backgroundColor: COLORS.cardBg,
                    borderRadius: 26,
                    padding: 18,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    ...CARD_SHADOW,
                  }}
                >
                  <TouchableOpacity
                    onPress={() => onSelectReport(latestCompleted)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`${t.latestReport} Visit ${latestCompleted.visit_number ?? latestCompleted.id} ${formatFriendlyDate(latestCompleted.visit_date, lang)}`}
                    style={{ flex: 1, minHeight: 44, justifyContent: "center" }}
                  >
                    <Text
                      style={{
                        fontFamily: FONT_FAMILY,
                        fontSize: 11.5,
                        fontWeight: "700",
                        color: COLORS.textSecondary,
                        letterSpacing: 0.8,
                        textTransform: "uppercase",
                      }}
                    >
                      {t.latestReport}
                    </Text>
                    <Text
                      style={{
                        fontFamily: FONT_FAMILY,
                        fontSize: 15.5,
                        fontWeight: "700",
                        color: COLORS.text,
                        marginTop: 3,
                      }}
                    >
                      Visit {latestCompleted.visit_number ?? latestCompleted.id} · {formatFriendlyDate(latestCompleted.visit_date, lang)}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    disabled={downloadingPdf}
                    onPress={async () => {
                      if (downloadingPdf) return;
                      setDownloadingPdf(true);
                      try {
                        await downloadAndShareVisitReportPdf(token, latestCompleted.id, "download");
                      } catch {
                        onSelectReport(latestCompleted);
                      } finally {
                        setDownloadingPdf(false);
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t.downloadPdf}
                    style={{
                      minHeight: 44,
                      borderRadius: 22,
                      backgroundColor: COLORS.lightPurple,
                      paddingHorizontal: 14,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      opacity: downloadingPdf ? 0.65 : 1,
                    }}
                  >
                    {downloadingPdf ? (
                      <ActivityIndicator size="small" color={COLORS.btnEnd} />
                    ) : (
                      <Download size={16} color={COLORS.btnEnd} strokeWidth={2.2} />
                    )}
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13.5, fontWeight: "700", color: COLORS.btnEnd }}>
                      {t.downloadPdf}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          )}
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
                onOpenReports();
              }}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "pastReports")}
              style={{
                minHeight: 48,
                paddingHorizontal: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <ClipboardList size={19} color={COLORS.btnEnd} />
              <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 15, fontWeight: "600", color: COLORS.text }}>
                {getStr(lang, "pastReports")}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
                onOpenMessages();
              }}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "careTeamMessages")}
              style={{
                minHeight: 48,
                paddingHorizontal: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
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
                onOpenAlerts();
              }}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "healthAlerts")}
              style={{
                minHeight: 48,
                paddingHorizontal: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <AlertTriangle size={19} color={COLORS.urgent} />
              <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 15, fontWeight: "600", color: COLORS.text }}>
                {getStr(lang, "healthAlerts")}
              </Text>
              {totalAlertBadgeCount > 0 ? (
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
                    {totalAlertBadgeCount > 9 ? "9+" : totalAlertBadgeCount}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>

            {onOpenSupport ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenSupport();
                }}
                accessibilityRole="button"
                accessibilityLabel={getStr(lang, "contactSupport")}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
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
            ) : null}
          </View>
        </Pressable>
      </Modal>
      {proposeHeroVisit ? (
        <ProposeTimeSheet
          visible
          token={token}
          visit={proposeHeroVisit}
          lang={lang}
          onClose={() => setProposeHeroVisit(null)}
          onProposed={(updated) => {
            setProposeHeroVisit(null);
            setVisits((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
          }}
        />
      ) : null}
    </View>
  );
}
