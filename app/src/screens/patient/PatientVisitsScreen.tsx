import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  AlertTriangle,
  Bell,
  Calendar,
  ClipboardList,
  Headphones,
  MessageCircle,
  MoreVertical,
  ShoppingBag,
} from "lucide-react-native";
import { acceptVisit, ApiError, cancelPatientCareRequest, fetchPatientCurrentVisits, getLocalIsoDate, proposeVisitTime, Visit } from "../../api";
import { AppLang, formatStr, getStr, STRINGS } from "../../i18n";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { getFriendlyStatusLabel } from "../../components/StatusBadge";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { getCanonicalVisitStatus, getPatientStatusLabel, getRescheduleStatusText, isVisitNeedingNurseArrangement } from "../../utils/visitStatus";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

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
  confirmedText: "#14693A",
  confirmedBg: "#E6F6EC",
  pendingText: "#7A5200",
  pendingBg: "#FFF1C9",
  missedText: "#A31F18",
  missedBg: "#FDE8E6",
  cardBg: "#FFFFFF",
  divider: "#EFEAF8",
  border: "#D8D2EC",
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

function markerColorForStatus(status: string, isPast = false): string {
  const st = (status || "").toUpperCase().trim();
  if (st === "COMPLETED") return COLORS.confirmedText;
  if (st === "CANCELLED") return COLORS.urgent;
  if (isPast) return "#B45309";
  if (st === "CONFIRMED" || st === "PATIENT_ACCEPTED") return COLORS.confirmedText;
  return "#B45309";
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

function getDateBadgeParts(isoDate: string): { weekday: string; day: string } {
  const parts = (isoDate || "").split("-").map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    return {
      weekday: WEEKDAYS[dt.getDay()].toUpperCase(),
      day: String(parts[2]),
    };
  }
  return { weekday: "", day: "" };
}

export default function PatientVisitsScreen({
  token,
  patientName: _patientName,
  lang = "en",
  topInset = 0,
  refreshTrigger = 0,
  unreadCount = 0,
  unreadMessagesCount = 0,
  unreadAlertsCount = 0,
  unreadSupportCount = 0,
  onSelectVisit,
  onSelectReport,
  onOpenVisitCharges: _onOpenVisitCharges,
  onOpenReports,
  onOpenStore,
  onOpenMessages,
  onOpenAlerts,
  onOpenSupport,
  onOpenNotifications,
  onOpenSettings: _onOpenSettings,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  topInset?: number;
  refreshTrigger?: number;
  unreadCount?: number;
  unreadMessagesCount?: number;
  unreadAlertsCount?: number;
  unreadSupportCount?: number;
  onSelectVisit?: (v: Visit) => void;
  onSelectReport: (v: Visit) => void;
  onOpenVisitCharges?: (visitId: number) => void;
  onOpenReports?: () => void;
  onOpenStore?: () => void;
  onOpenMessages?: () => void;
  onOpenAlerts?: () => void;
  onOpenSupport?: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
}) {
  const t = STRINGS[lang];
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });

  const now = new Date();
  const todayIso = getLocalIsoDate(now);
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [showAllUpcoming, setShowAllUpcoming] = useState(true);

  const [reschedVisit, setReschedVisit] = useState<Visit | null>(null);
  const [cancelExtraCareVisit, setCancelExtraCareVisit] = useState<(Visit & { care_request_id?: number | null }) | null>(null);
  const [cancelNotice, setCancelNotice] = useState("");
  const [rescheduledOldDates, setRescheduledOldDates] = useState<Record<string, boolean>>({});
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");
  const [modalError, setModalError] = useState("");
  const [modalSuggestedSlots, setModalSuggestedSlots] = useState<string[]>([]);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      setVisits(await fetchPatientCurrentVisits(token));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load visits");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      load(true);
    }
  }, [refreshTrigger, load]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") load(true);
    });
    const timer = setInterval(() => {
      load(true);
    }, 15000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [load]);

  async function handleAccept(visitId: number) {
    if (busyKey) return;
    setBusyKey(`acc-${visitId}`);
    setError("");
    setSuccess("");
    try {
      const updated = await acceptVisit(token, visitId);
      setSuccess(`Visit #${visitId} is now ${getFriendlyStatusLabel(updated.status, lang)}.`);
      await load(true);
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 409 && (e.code === "NURSE_TIME_CONFLICT" || e.code === "PATIENT_TIME_CONFLICT")) {
        const msg = e.code === "NURSE_TIME_CONFLICT" ? getStr(lang, "nurseUnavailableSlot") : e.message;
        const target = visits.find((v) => v.id === visitId);
        if (target) {
          setReschedVisit(target);
          setNewDate(target.visit_date);
          setNewTime(target.visit_time);
          setModalError(msg);
          setModalSuggestedSlots(
            Array.isArray(e.detailObj?.suggested_slots)
              ? e.detailObj.suggested_slots.map(String)
              : []
          );
        } else {
          setError(msg);
        }
      } else {
        setError(e instanceof Error ? e.message : "Could not accept visit");
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAcceptAll(pendingIds: number[]) {
    if (busyKey || pendingIds.length === 0) return;
    setBusyKey("acc-all");
    setError("");
    setSuccess("");
    try {
      for (const vid of pendingIds) {
        await acceptVisit(token, vid);
      }
      setSuccess(`Confirmed ${pendingIds.length} visits.`);
      await load(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not accept all visits");
      await load(true);
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePropose() {
    if (!reschedVisit || busyKey) return;
    if (!newDate.trim() || !newTime.trim() || !reason.trim()) {
      setModalError("Please enter date, time, and reason.");
      return;
    }
    setBusyKey(`prop-${reschedVisit.id}`);
    setModalError("");
    setError("");
    setSuccess("");
    try {
      const oldDate = reschedVisit.visit_date;
      const targetDate = newDate.trim();
      await proposeVisitTime(token, reschedVisit.id, targetDate, newTime.trim(), reason.trim());
      if (oldDate && targetDate && oldDate !== targetDate) {
        setRescheduledOldDates((prev) => ({ ...prev, [oldDate]: true }));
      }
      setSuccess(`Proposed new time for Visit #${reschedVisit.id}.`);
      setReschedVisit(null);
      setReason("");
      setModalError("");
      setModalSuggestedSlots([]);
      await load(true);
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 409 && (e.code === "NURSE_TIME_CONFLICT" || e.code === "PATIENT_TIME_CONFLICT")) {
        const msg = e.code === "NURSE_TIME_CONFLICT" ? getStr(lang, "nurseUnavailableSlot") : e.message;
        setModalError(msg);
        setModalSuggestedSlots(
          Array.isArray(e.detailObj?.suggested_slots)
            ? e.detailObj.suggested_slots.map(String)
            : []
        );
      } else {
        setModalError(e instanceof Error ? e.message : "Could not propose new time");
      }
    } finally {
      setBusyKey(null);
    }
  }

  function prevMonth() {
    if (calMonth === 0) {
      setCalYear((y) => y - 1);
      setCalMonth(11);
    } else {
      setCalMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (calMonth === 11) {
      setCalYear((y) => y + 1);
      setCalMonth(0);
    } else {
      setCalMonth((m) => m + 1);
    }
  }

  const firstDay = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const visitsByDate: Record<string, Visit[]> = {};
  const rescheduledFromBackend: Record<string, boolean> = { ...rescheduledOldDates };
  for (const v of visits) {
    if (!visitsByDate[v.visit_date]) visitsByDate[v.visit_date] = [];
    visitsByDate[v.visit_date].push(v);
    if (v.original_visit_date && v.original_visit_date !== v.visit_date) {
      rescheduledFromBackend[v.original_visit_date] = true;
    }
  }

  const dayVisits = visitsByDate[selectedDate] || [];
  const displayedVisits = showAllUpcoming ? visits : dayVisits;
  const upcomingList = displayedVisits.filter(
    (v) => v.visit_date >= todayIso && v.status !== "COMPLETED" && v.status !== "CANCELLED"
  );
  const pastList = displayedVisits.filter(
    (v) => v.visit_date < todayIso || v.status === "COMPLETED" || v.status === "CANCELLED"
  );
  const patientPendingUpcoming = upcomingList.filter((v) => getCanonicalVisitStatus(v) === "patient_pending");
  const hasUnreadMenu = unreadMessagesCount > 0 || unreadAlertsCount > 0 || unreadSupportCount > 0;
  const highlightedVisitId = upcomingList[0]?.id ?? null;

  function renderVisitItem(v: Visit) {
    const cs = getCanonicalVisitStatus(v);
    const isCompleted = cs === "completed";
    const isCancelled = cs === "cancelled";
    const isPastIncomplete = v.visit_date < todayIso && !isCompleted && !isCancelled;
    const isHighlighted = v.id === highlightedVisitId;
    const badge = getDateBadgeParts(v.visit_date);
    const statusLabel = isPastIncomplete ? "Overdue" : getRescheduleStatusText(v, "patient");
    const statusColors = isPastIncomplete
      ? { bg: COLORS.pendingBg, text: COLORS.pendingText }
      : getStatusTagColors(statusLabel);
    const waitingPatientConfirm = cs === "patient_pending";
    const needsNurse = isVisitNeedingNurseArrangement(cs);
    const canAccept = cs === "patient_pending";

    return (
      <TouchableOpacity
        key={v.id}
        activeOpacity={onSelectVisit ? 0.9 : 1}
        onPress={() => onSelectVisit?.(v)}
        style={{
          backgroundColor: COLORS.cardBg,
          borderRadius: 24,
          padding: 16,
          borderWidth: isHighlighted ? 1.5 : 0,
          borderColor: isHighlighted ? COLORS.heroEnd : "transparent",
          ...CARD_SHADOW,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {/* Left Date Tile */}
          <View
            style={{
              width: 52,
              height: 56,
              borderRadius: 16,
              backgroundColor: isHighlighted ? COLORS.heroEnd : isCompleted || isCancelled ? "#F3F0FA" : COLORS.lightPurple,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              style={{
                fontFamily: FONT_FAMILY,
                fontSize: 10.5,
                fontWeight: "700",
                color: isHighlighted ? "rgba(255,255,255,0.9)" : isCompleted || isCancelled ? COLORS.textSecondary : COLORS.btnEnd,
              }}
            >
              {badge.weekday}
            </Text>
            <Text
              style={{
                fontFamily: FONT_FAMILY,
                fontSize: 20,
                fontWeight: "800",
                color: isHighlighted ? "#FFFFFF" : isCompleted || isCancelled ? COLORS.text : COLORS.btnEnd,
                lineHeight: 23,
              }}
            >
              {badge.day}
            </Text>
          </View>

          {/* Middle Info */}
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontFamily: FONT_FAMILY,
                fontSize: 15.5,
                fontWeight: "800",
                color: COLORS.text,
              }}
            >
              {formatFriendlyDate(v.visit_date, lang)} · {v.visit_time}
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
              {v.nurse_name
                ? getStr(lang, "yourNurseForVisit").replace("{name}", v.nurse_name)
                : "Nurse assigned soon"}
            </Text>
            <View style={{ flexDirection: "row", marginTop: 5 }}>
              <View
                style={{
                  backgroundColor: (v as Visit & { care_request_id?: number | null }).care_request_id ? "#F3EFFE" : "#F3F4F6",
                  paddingHorizontal: 8,
                  paddingVertical: 2.5,
                  borderRadius: 999,
                }}
              >
                <Text
                  style={{
                    fontFamily: FONT_FAMILY,
                    fontSize: 10.5,
                    fontWeight: "700",
                    color: (v as Visit & { care_request_id?: number | null }).care_request_id ? "#4520B8" : "#4B5565",
                  }}
                >
                  {(v as Visit & { care_request_id?: number | null }).care_request_id ? "Need Extra Care" : "Regular Home Care"}
                </Text>
              </View>
            </View>
          </View>

          {/* Right Status Pill */}
          <View
            style={{
              backgroundColor: statusColors.bg,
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
                color: statusColors.text,
              }}
            >
              {statusLabel}
            </Text>
          </View>
        </View>

        {/* Nurse Acceptance / Arrangement Banner */}
        {waitingPatientConfirm ? (
          <View
            style={{
              marginTop: 12,
              backgroundColor: COLORS.pendingBg,
              borderRadius: 14,
              paddingHorizontal: 12,
              paddingVertical: 10,
            }}
          >
            <Text
              style={{
                fontFamily: FONT_FAMILY,
                fontSize: 12.5,
                fontWeight: "700",
                color: COLORS.pendingText,
                lineHeight: 18,
              }}
            >
              {v.nurse_name ? `${v.nurse_name} accepted` : "Nurse accepted"} · Waiting for your confirmation
            </Text>
          </View>
        ) : needsNurse ? (
          <View
            style={{
              marginTop: 12,
              backgroundColor: COLORS.lightPurple,
              borderRadius: 14,
              paddingHorizontal: 12,
              paddingVertical: 10,
            }}
          >
            <Text
              style={{
                fontFamily: FONT_FAMILY,
                fontSize: 12.5,
                fontWeight: "600",
                color: COLORS.btnEnd,
                lineHeight: 18,
              }}
            >
              {formatStr(lang, "arrangingNurseBanner", { date: formatFriendlyDate(v.visit_date, lang) })}
            </Text>
          </View>
        ) : null}

        {/* Action Buttons */}
        {isCompleted ? (
          <TouchableOpacity
            onPress={() => onSelectReport(v)}
            accessibilityRole="button"
            accessibilityLabel={getStr(lang, "viewVisitReport")}
            style={{
              marginTop: 14,
              minHeight: 44,
              borderRadius: 22,
              backgroundColor: COLORS.lightPurple,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 16,
            }}
          >
            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: COLORS.btnEnd }}>
              {getStr(lang, "viewVisitReport")}
            </Text>
          </TouchableOpacity>
        ) : !isCancelled ? (
          <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
            {canAccept ? (
              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={() => handleAccept(v.id)}
                accessibilityRole="button"
                accessibilityLabel="Accept"
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 22,
                  backgroundColor: COLORS.heroEnd,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: busyKey !== null ? 0.6 : 1,
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                  Accept
                </Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              disabled={busyKey !== null}
              onPress={() => {
                setReschedVisit(v);
                setNewDate(v.visit_date);
                setNewTime(v.visit_time);
                setReason("");
              }}
              accessibilityRole="button"
              accessibilityLabel="Propose New Time"
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 22,
                backgroundColor: COLORS.cardBg,
                borderWidth: 1.5,
                borderColor: COLORS.border,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 14,
              }}
            >
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: COLORS.btnEnd }}>
                Propose New Time
              </Text>
            </TouchableOpacity>
            {(v as Visit & { care_request_id?: number | null }).care_request_id ? (
              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={() => {
                  setCancelNotice("");
                  setCancelExtraCareVisit(v as Visit & { care_request_id?: number | null });
                }}
                accessibilityRole="button"
                accessibilityLabel="Cancel and Refund"
                style={{
                  minHeight: 44,
                  borderRadius: 22,
                  backgroundColor: "#FEF2F2",
                  borderWidth: 1.5,
                  borderColor: "#FCA5A5",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingHorizontal: 14,
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13.5, fontWeight: "700", color: "#B91C1C" }}>
                  Cancel &amp; Refund
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </TouchableOpacity>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.pageBg }}>
      <PatientAppHeader
        title="Visits"
        subtitle="VivoQuest"
        patientName={_patientName}
        lang={lang}
        topInset={topInset}
        unreadCount={unreadCount}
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
        {/* Purple Gradient Hero + Calendar Card */}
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
                <LinearGradient id="visitsHeroGrad" x1="0.15" y1="0" x2="0.85" y2="1">
                  <Stop offset="0" stopColor={COLORS.heroStart} />
                  <Stop offset="1" stopColor={COLORS.heroEnd} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={heroSize.width} height={heroSize.height} fill="url(#visitsHeroGrad)" />
            </Svg>
          ) : null}

          {/* White Monthly Calendar Card */}
          <View
            style={{
              marginTop: 14,
              backgroundColor: COLORS.cardBg,
              borderRadius: 26,
              padding: 16,
              ...CARD_SHADOW,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <TouchableOpacity
                onPress={prevMonth}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                style={{
                  backgroundColor: COLORS.lightPurple,
                  borderRadius: 16,
                  paddingHorizontal: 14,
                  minHeight: 38,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13.5, fontWeight: "700", color: COLORS.btnEnd }}>
                  ‹ Prev
                </Text>
              </TouchableOpacity>

              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 16, fontWeight: "800", color: COLORS.text }}>
                {MONTHS[calMonth]} {calYear}
              </Text>

              <TouchableOpacity
                onPress={nextMonth}
                accessibilityRole="button"
                accessibilityLabel="Next month"
                style={{
                  backgroundColor: COLORS.lightPurple,
                  borderRadius: 16,
                  paddingHorizontal: 14,
                  minHeight: 38,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13.5, fontWeight: "700", color: COLORS.btnEnd }}>
                  Next ›
                </Text>
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: "row", marginBottom: 6 }}>
              {WEEKDAYS.map((wd) => (
                <Text
                  key={wd}
                  style={{
                    fontFamily: FONT_FAMILY,
                    flex: 1,
                    textAlign: "center",
                    fontSize: 12,
                    fontWeight: "600",
                    color: COLORS.textSecondary,
                  }}
                >
                  {wd}
                </Text>
              ))}
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {cells.map((dayNum, idx) => {
                if (!dayNum) {
                  return <View key={`empty-${idx}`} style={{ width: "14.28%", height: 44 }} />;
                }
                const iso = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
                const dayList = visitsByDate[iso] || [];
                const wasRescheduledFrom = !!rescheduledFromBackend[iso];
                const isSelected = iso === selectedDate;
                const isToday = iso === todayIso;
                const primaryColor =
                  dayList.length > 0
                    ? markerColorForStatus(dayList[0].status, iso < todayIso)
                    : wasRescheduledFrom
                      ? COLORS.urgent
                      : "transparent";

                return (
                  <TouchableOpacity
                    key={iso}
                    onPress={() => {
                      setSelectedDate(iso);
                      setShowAllUpcoming(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${iso}`}
                    style={{
                      width: "14.28%",
                      height: 46,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: isSelected
                          ? COLORS.heroEnd
                          : dayList.length > 0
                            ? `${primaryColor}18`
                            : "transparent",
                        borderWidth: isSelected ? 0 : isToday ? 1.5 : dayList.length > 0 ? 1.5 : 0,
                        borderColor: isToday && dayList.length === 0 ? COLORS.heroEnd : primaryColor,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: FONT_FAMILY,
                          fontSize: 13,
                          fontWeight: isSelected || isToday || dayList.length > 0 ? "800" : "500",
                          color: isSelected ? "#FFFFFF" : COLORS.text,
                        }}
                      >
                        {dayNum}
                      </Text>
                    </View>
                    {dayList.length > 0 || wasRescheduledFrom ? (
                      <View style={{ flexDirection: "row", gap: 2, marginTop: 2 }}>
                        {dayList.slice(0, 3).map((dv) => (
                          <View
                            key={dv.id}
                            style={{
                              width: 5,
                              height: 5,
                              borderRadius: 2.5,
                              backgroundColor: markerColorForStatus(dv.status, iso < todayIso),
                            }}
                          />
                        ))}
                        {wasRescheduledFrom ? (
                          <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: COLORS.urgent }} />
                        ) : null}
                      </View>
                    ) : (
                      <View style={{ height: 7 }} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Legend */}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "center",
                gap: 14,
                marginTop: 10,
                paddingTop: 10,
                borderTopWidth: 1,
                borderTopColor: COLORS.divider,
              }}
            >
              {[
                { label: "Confirmed / Done", color: COLORS.confirmedText },
                { label: "Pending", color: "#B45309" },
                { label: "Cancelled / Old Date", color: COLORS.urgent },
              ].map((leg) => (
                <View key={leg.label} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: leg.color }} />
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, fontWeight: "600", color: COLORS.textSecondary }}>
                    {leg.label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* Body */}
        <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 14 }}>
          {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
          {success ? (
            <View
              style={{
                backgroundColor: COLORS.confirmedBg,
                borderRadius: 16,
                padding: 12,
              }}
            >
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: COLORS.confirmedText }}>
                {success}
              </Text>
            </View>
          ) : null}

          {/* Segmented Pill Toggle */}
          <View
            style={{
              backgroundColor: COLORS.lightPurple,
              borderRadius: 24,
              padding: 4,
              flexDirection: "row",
            }}
          >
            <TouchableOpacity
              onPress={() => setShowAllUpcoming(true)}
              accessibilityRole="button"
              accessibilityLabel={`All Visits (${visits.length})`}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 20,
                backgroundColor: showAllUpcoming ? COLORS.cardBg : "transparent",
                alignItems: "center",
                justifyContent: "center",
                ...(showAllUpcoming ? CARD_SHADOW : {}),
              }}
            >
              <Text
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 14,
                  fontWeight: "700",
                  color: showAllUpcoming ? COLORS.btnEnd : COLORS.textSecondary,
                }}
              >
                All Visits ({visits.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setShowAllUpcoming(false)}
              accessibilityRole="button"
              accessibilityLabel={`Selected Day (${dayVisits.length})`}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 20,
                backgroundColor: !showAllUpcoming ? COLORS.cardBg : "transparent",
                alignItems: "center",
                justifyContent: "center",
                ...(!showAllUpcoming ? CARD_SHADOW : {}),
              }}
            >
              <Text
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 14,
                  fontWeight: "700",
                  color: !showAllUpcoming ? COLORS.btnEnd : COLORS.textSecondary,
                }}
              >
                Selected Day ({dayVisits.length})
              </Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <LoadingState count={3} />
          ) : displayedVisits.length === 0 ? (
            visits.length === 0 ? (
              <EmptyState
                icon={<Calendar size={26} color={COLORS.btnEnd} strokeWidth={2} />}
                title={t.noActiveCare}
                description="Completed care periods and past reports are stored in Reports."
                actionLabel={onOpenReports ? t.openReports : undefined}
                onAction={onOpenReports}
              />
            ) : (
              <EmptyState
                icon={<Calendar size={26} color={COLORS.btnEnd} strokeWidth={2} />}
                title={`No visits on ${formatFriendlyDate(selectedDate, lang)}`}
                description="Select another date on the calendar or tap All Visits."
              />
            )
          ) : (
            <>
              {upcomingList.length > 0 ? (
                <View style={{ gap: 12 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 }}>
                    <Text
                      style={{
                        fontFamily: FONT_FAMILY,
                        fontSize: 12,
                        fontWeight: "700",
                        letterSpacing: 1,
                        color: COLORS.textSecondary,
                        textTransform: "uppercase",
                      }}
                    >
                      UPCOMING
                    </Text>
                    {patientPendingUpcoming.length >= 2 ? (
                      <TouchableOpacity
                        disabled={busyKey !== null}
                        onPress={() => handleAcceptAll(patientPendingUpcoming.map((x) => x.id))}
                        accessibilityRole="button"
                        accessibilityLabel={`Accept all ${patientPendingUpcoming.length} visits`}
                        style={{
                          backgroundColor: COLORS.heroEnd,
                          borderRadius: 16,
                          paddingHorizontal: 14,
                          minHeight: 36,
                          alignItems: "center",
                          justifyContent: "center",
                          opacity: busyKey !== null ? 0.6 : 1,
                        }}
                      >
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" }}>
                          {busyKey === "acc-all" ? "Confirming..." : `Accept all (${patientPendingUpcoming.length})`}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  {upcomingList.map(renderVisitItem)}
                </View>
              ) : null}

              {pastList.length > 0 ? (
                <View style={{ gap: 12, marginTop: upcomingList.length > 0 ? 6 : 0 }}>
                  <Text
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 12,
                      fontWeight: "700",
                      letterSpacing: 1,
                      color: COLORS.textSecondary,
                      textTransform: "uppercase",
                      marginTop: 2,
                    }}
                  >
                    PAST
                  </Text>
                  {pastList.map(renderVisitItem)}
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
            {onOpenReports ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenReports();
                }}
                accessibilityRole="button"
                accessibilityLabel={getStr(lang, "pastReports")}
                style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <ClipboardList size={19} color={COLORS.btnEnd} />
                <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 15, fontWeight: "600", color: COLORS.text }}>
                  {getStr(lang, "pastReports")}
                </Text>
              </TouchableOpacity>
            ) : null}

            {onOpenMessages ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenMessages();
                }}
                accessibilityRole="button"
                accessibilityLabel={getStr(lang, "careTeamMessages")}
                style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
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
            ) : null}

            {onOpenAlerts ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenAlerts();
                }}
                accessibilityRole="button"
                accessibilityLabel={getStr(lang, "healthAlerts")}
                style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <AlertTriangle size={19} color={COLORS.urgent} />
                <Text style={{ fontFamily: FONT_FAMILY, flex: 1, fontSize: 15, fontWeight: "600", color: COLORS.text }}>
                  {getStr(lang, "healthAlerts")}
                </Text>
                {unreadAlertsCount > 0 ? (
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
                      {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ) : null}

            {onOpenSupport ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenSupport();
                }}
                accessibilityRole="button"
                accessibilityLabel={getStr(lang, "contactSupport")}
                style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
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

      {/* Propose New Time Modal */}
      <Modal visible={reschedVisit !== null} transparent animationType="slide" onRequestClose={() => setReschedVisit(null)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1, backgroundColor: "rgba(15, 23, 42, 0.55)", justifyContent: "flex-end" }}
        >
          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end" }}
          >
            <View
              style={{
                backgroundColor: COLORS.cardBg,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                padding: 20,
              }}
            >
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 18, fontWeight: "700", color: COLORS.text, marginBottom: 14 }}>
                Propose New Visit Time
              </Text>
              {modalError ? (
                <View
                  style={{
                    backgroundColor: COLORS.urgentBg,
                    borderRadius: 14,
                    padding: 12,
                    marginBottom: 12,
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14.5, fontWeight: "700", color: COLORS.urgent }}>
                    {modalError}
                  </Text>
                  {modalSuggestedSlots.length > 0 ? (
                    <View style={{ marginTop: 8 }}>
                      <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13.5, fontWeight: "600", color: COLORS.text, marginBottom: 6 }}>
                        {getStr(lang, "suggestedFreeTimes")}
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        {modalSuggestedSlots.map((slot) => (
                          <TouchableOpacity
                            key={slot}
                            onPress={() => {
                              setNewTime(slot);
                              setModalError("");
                            }}
                            style={{
                              minHeight: 44,
                              paddingHorizontal: 12,
                              borderRadius: 999,
                              backgroundColor: "#FFFFFF",
                              borderWidth: 1,
                              borderColor: COLORS.btnEnd,
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: COLORS.btnEnd }}>
                              {slot}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "600", color: COLORS.text, marginBottom: 4 }}>
                Date (YYYY-MM-DD)
              </Text>
              <TextInput
                value={newDate}
                onChangeText={setNewDate}
                style={{
                  borderWidth: 1,
                  borderColor: COLORS.border,
                  borderRadius: 14,
                  padding: 12,
                  fontSize: 15,
                  marginBottom: 12,
                }}
              />
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "600", color: COLORS.text, marginBottom: 4 }}>
                Time (e.g. 04:00 PM)
              </Text>
              <TextInput
                value={newTime}
                onChangeText={setNewTime}
                style={{
                  borderWidth: 1,
                  borderColor: COLORS.border,
                  borderRadius: 14,
                  padding: 12,
                  fontSize: 15,
                  marginBottom: 12,
                }}
              />
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "600", color: COLORS.text, marginBottom: 4 }}>
                Reason
              </Text>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="Why would you like to change?"
                style={{
                  borderWidth: 1,
                  borderColor: COLORS.border,
                  borderRadius: 14,
                  padding: 12,
                  fontSize: 15,
                  marginBottom: 16,
                }}
              />
              <View style={{ flexDirection: "row", gap: 10 }}>
                <TouchableOpacity
                  disabled={busyKey !== null}
                  onPress={() => {
                    setReschedVisit(null);
                    setModalError("");
                    setModalSuggestedSlots([]);
                  }}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderRadius: 24,
                    borderWidth: 1,
                    borderColor: COLORS.border,
                    paddingVertical: 12,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "600", color: COLORS.text }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={busyKey !== null}
                  onPress={handlePropose}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderRadius: 24,
                    backgroundColor: COLORS.heroEnd,
                    paddingVertical: 12,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    opacity: busyKey !== null ? 0.6 : 1,
                  }}
                >
                  {busyKey?.startsWith("prop-") ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                    {busyKey ? "Please wait..." : "Send Request"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Cancel & Apply Refund Modal for Extra Care Visit */}
      <Modal
        visible={cancelExtraCareVisit !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelExtraCareVisit(null)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(15, 23, 42, 0.55)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 24, padding: 20 }}>
            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 18, fontWeight: "800", color: "#17143A" }}>
              Cancel Extra Care &amp; Apply Refund
            </Text>
            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13.5, color: "#4B5565", marginTop: 8, lineHeight: 20 }}>
              • Cancel 24+ hours before start: 100% refund{"\n"}
              • Cancel within 24 hours of start: 80% refund (20% cancellation fee)
            </Text>
            {cancelNotice ? (
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, fontWeight: "700", color: "#18845B", marginTop: 8 }}>
                {cancelNotice}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                onPress={() => setCancelExtraCareVisit(null)}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 22,
                  backgroundColor: "#F3EFFE",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontWeight: "700", color: "#3F1FA8" }}>Keep Visit</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={async () => {
                  const crId = cancelExtraCareVisit?.care_request_id;
                  if (!crId) return;
                  setBusyKey(`cancel-${crId}`);
                  try {
                    const res = await cancelPatientCareRequest(token, crId);
                    setCancelNotice(
                      res.admin_message || "Cancelled & refund applied."
                    );
                    await load(false);
                    setTimeout(() => setCancelExtraCareVisit(null), 900);
                  } catch (e) {
                    setCancelNotice(e instanceof Error ? e.message : "Could not cancel visit");
                  } finally {
                    setBusyKey(null);
                  }
                }}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 22,
                  backgroundColor: "#DC2626",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontWeight: "800", color: "#FFFFFF" }}>
                  {busyKey?.startsWith("cancel-") ? "Cancelling..." : "Confirm Cancel"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
