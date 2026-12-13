import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Calendar, ChevronLeft, ChevronRight, Info } from "lucide-react-native";
import {
  CheckinInputMethod,
  createNurseUnavailability,
  fetchNurseProfile,
  fetchNurseUnavailability,
  fetchNurseVisits,
  NurseUnavailabilityType,
  NurseVisit,
  patchNurseProfile,
  VisitCoverOptions,
  WeeklyAvailabilityMap,
} from "../../api";
import { CannotAttendSheet } from "../../components/nurse/CannotAttendSheet";
import { NurseSubScreenHeader } from "../../components/nurse/NurseSubScreenHeader";
import { VoiceLangChoice, VoiceNoteInput } from "../../components/VoiceNoteInput";
import { AppLang, getNurseStr } from "../../i18n";
import { nurseTheme } from "../../theme";

interface LeaveRequestItem {
  id: number;
  startDate: string;
  endDate: string;
  type: NurseUnavailabilityType | string;
  reason: string;
  status: string;
  createdAt: string;
}

const LEAVE_TYPES: Array<{ key: NurseUnavailabilityType; label: string }> = [
  { key: "LEAVE", label: "Leave" },
  { key: "SICK", label: "Sick" },
  { key: "EMERGENCY", label: "Emergency" },
  { key: "OTHER", label: "Other" },
];

const WEEKDAYS: Array<{ key: keyof WeeklyAvailabilityMap; label: string }> = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
  { key: "sun", label: "Sun" },
];

const DEFAULT_WEEKLY: WeeklyAvailabilityMap = {
  mon: { enabled: true, start: "8:00 AM", end: "5:00 PM" },
  tue: { enabled: true, start: "8:00 AM", end: "5:00 PM" },
  wed: { enabled: true, start: "8:00 AM", end: "5:00 PM" },
  thu: { enabled: true, start: "8:00 AM", end: "5:00 PM" },
  fri: { enabled: true, start: "8:00 AM", end: "5:00 PM" },
  sat: { enabled: false, start: "8:00 AM", end: "5:00 PM" },
  sun: { enabled: false, start: "8:00 AM", end: "5:00 PM" },
};

const TIME_SLOTS = [
  "6:00 AM",
  "7:00 AM",
  "8:00 AM",
  "9:00 AM",
  "10:00 AM",
  "11:00 AM",
  "12:00 PM",
  "1:00 PM",
  "2:00 PM",
  "3:00 PM",
  "4:00 PM",
  "5:00 PM",
  "6:00 PM",
  "7:00 PM",
  "8:00 PM",
  "9:00 PM",
  "10:00 PM",
];

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatFriendlyYmd(ymd: string): string {
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return ymd;
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()];
  const mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
  return `${wd} ${d.getDate()} ${mo}`;
}

function buildCalendarDays(year: number, month: number): Array<string | null> {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return cells;
}

export default function NurseLeaveScreen({
  token,
  lang,
  onBack,
}: {
  token: string;
  userId: number;
  lang: AppLang;
  onBack: () => void;
}) {
  const [startDate, setStartDate] = useState(todayYmd());
  const [endDate, setEndDate] = useState(todayYmd());
  const [leaveType, setLeaveType] = useState<NurseUnavailabilityType>("LEAVE");
  const [reason, setReason] = useState("");
  const [reasonInputMethod, setReasonInputMethod] = useState<CheckinInputMethod>("TYPED");
  const [reasonOrigLang, setReasonOrigLang] = useState<VoiceLangChoice>(
    lang === "mr" || lang === "hi" ? lang : "en"
  );

  const [weeklyAvail, setWeeklyAvail] = useState<WeeklyAvailabilityMap>(DEFAULT_WEEKLY);
  const [savingAvail, setSavingAvail] = useState(false);

  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [requests, setRequests] = useState<LeaveRequestItem[]>([]);
  const [affectedOptions, setAffectedOptions] = useState<VisitCoverOptions[]>([]);
  const [activeSheetOpts, setActiveSheetOpts] = useState<VisitCoverOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Calendar picker modal
  const [calendarTarget, setCalendarTarget] = useState<"start" | "end" | null>(null);
  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());

  // Time range modal
  const [editingDay, setEditingDay] = useState<keyof WeeklyAvailabilityMap | null>(null);
  const [tempStart, setTempStart] = useState("8:00 AM");
  const [tempEnd, setTempEnd] = useState("5:00 PM");

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const [vList, unavailRes, prof] = await Promise.all([
          fetchNurseVisits(token).catch(() => []),
          fetchNurseUnavailability(token).catch(() => ({ items: [] })),
          fetchNurseProfile(token).catch(() => null),
        ]);
        setVisits(vList);
        setRequests(
          (unavailRes.items || []).map((r) => ({
            id: r.id,
            startDate: (r.start_at || "").slice(0, 10),
            endDate: (r.end_at || "").slice(0, 10),
            type: r.type,
            reason: r.reason,
            status: r.status,
            createdAt: r.created_at || "",
          }))
        );
        if (prof?.weekly_availability) {
          setWeeklyAvail(prof.weekly_availability);
        }
      } finally {
        if (isRefresh) setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const overlappingVisits = useMemo(() => {
    const s = startDate.trim();
    const e = endDate.trim() || s;
    if (!s) return [];
    return visits.filter((v) => {
      if (v.status === "COMPLETED" || v.status === "CANCELLED") return false;
      const d = (v.visit_date || "").slice(0, 10);
      return d >= s && d <= e;
    });
  }, [visits, startDate, endDate]);

  async function saveWeeklyAvailability(next: WeeklyAvailabilityMap) {
    setWeeklyAvail(next);
    setSavingAvail(true);
    try {
      await patchNurseProfile(token, { weekly_availability: next });
    } catch {
      // keep optimistic UI; user can retry
    } finally {
      setSavingAvail(false);
    }
  }

  async function handleSubmit() {
    if (busy) return;
    const s = startDate.trim();
    const e = (endDate || startDate).trim();
    if (e < s) {
      setError("End date must be on or after start date.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccessMsg("");
    try {
      const res = await createNurseUnavailability(token, {
        start_at: `${s}T00:00:00Z`,
        end_at: `${e}T23:59:59Z`,
        type: leaveType,
        reason: reason.trim(),
      });
      setAffectedOptions(res.affected_visits || []);
      setReason("");
      setSuccessMsg("Leave request submitted.");
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not submit leave request.");
    } finally {
      setBusy(false);
    }
  }

  function statusBadgeStyle(status: string): { label: string; bg: string; fg: string } {
    const u = (status || "").toUpperCase();
    if (u.includes("APPROVED") || u.includes("AUTO")) {
      return { label: "Approved", bg: "#DCFCE7", fg: "#166534" };
    }
    if (u.includes("REJECT")) {
      return { label: "Rejected", bg: "#FEE2E2", fg: "#991B1B" };
    }
    return { label: "Pending", bg: "#FEF3C7", fg: "#92400E" };
  }

  const monthLabel = new Date(calYear, calMonth, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const calDays = buildCalendarDays(calYear, calMonth);

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseSubScreenHeader title="Leave and availability" onBack={onBack} />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />}
      >
        {/* 48h rule banner */}
        <View
          style={{
            backgroundColor: nurseTheme.colors.lavender,
            borderRadius: nurseTheme.radii.card,
            padding: 14,
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 10,
          }}
        >
          <Info size={18} color={nurseTheme.colors.primary} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontSize: 13.5, color: nurseTheme.colors.primary, lineHeight: 19 }}>
            Visits within 48 hours are reassigned immediately; later ones after admin approval.
          </Text>
        </View>

        {error ? (
          <View style={{ backgroundColor: nurseTheme.colors.badBg, borderRadius: 12, padding: 12 }}>
            <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.badText }}>
              {error}
            </Text>
          </View>
        ) : null}
        {successMsg ? (
          <View style={{ backgroundColor: nurseTheme.colors.okBg, borderRadius: 12, padding: 12 }}>
            <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.okText }}>
              {successMsg}
            </Text>
          </View>
        ) : null}

        {/* Plan leave card */}
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 16,
            gap: 12,
            ...nurseTheme.shadow.card,
          }}
        >
          <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
            Plan leave
          </Text>

          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
                Start date
              </Text>
              <TouchableOpacity
                onPress={() => setCalendarTarget("start")}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ fontSize: 14.5, fontWeight: "600", color: nurseTheme.colors.ink }}>
                  {formatFriendlyYmd(startDate)}
                </Text>
                <Calendar size={16} color={nurseTheme.colors.primary} />
              </TouchableOpacity>
            </View>

            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
                End date
              </Text>
              <TouchableOpacity
                onPress={() => setCalendarTarget("end")}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ fontSize: 14.5, fontWeight: "600", color: nurseTheme.colors.ink }}>
                  {formatFriendlyYmd(endDate)}
                </Text>
                <Calendar size={16} color={nurseTheme.colors.primary} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
              Type
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {LEAVE_TYPES.map((t) => {
                const active = leaveType === t.key;
                return (
                  <TouchableOpacity
                    key={t.key}
                    disabled={busy}
                    onPress={() => setLeaveType(t.key)}
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: 999,
                      borderWidth: 1.5,
                      borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                      backgroundColor: active ? nurseTheme.colors.lavender : nurseTheme.colors.surface,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: active ? "700" : "600",
                        color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                      }}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
              Reason
            </Text>
            <VoiceNoteInput
              value={reason}
              onChangeText={setReason}
              inputMethod={reasonInputMethod}
              onChangeInputMethod={setReasonInputMethod}
              originalLang={reasonOrigLang}
              onChangeOriginalLang={setReasonOrigLang}
              appLang={lang}
              placeholder="Add a note (optional)"
              accessibilityLabel="Leave reason"
              minHeight={76}
            />
          </View>

          <View
            style={{
              backgroundColor: overlappingVisits.length > 0 ? nurseTheme.colors.warnBg : nurseTheme.colors.background,
              borderRadius: 12,
              padding: 12,
              gap: 4,
            }}
          >
            <Text
              style={{
                fontSize: 13.5,
                fontWeight: "600",
                color: overlappingVisits.length > 0 ? nurseTheme.colors.warnText : nurseTheme.colors.muted,
              }}
            >
              {overlappingVisits.length === 0
                ? "No scheduled visits overlap these dates."
                : `${overlappingVisits.length} scheduled visit(s) overlap these dates:`}
            </Text>
            {overlappingVisits.slice(0, 3).map((v) => (
              <Text key={v.id} style={{ fontSize: 12.5, color: nurseTheme.colors.warnText }}>
                • {formatFriendlyYmd((v.visit_date || "").slice(0, 10))} · {v.visit_time} ({v.patient_name})
              </Text>
            ))}
          </View>

          <TouchableOpacity
            disabled={busy}
            onPress={handleSubmit}
            style={{
              backgroundColor: nurseTheme.colors.primary,
              borderRadius: nurseTheme.radii.control,
              minHeight: 48,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              opacity: busy ? 0.65 : 1,
            }}
          >
            {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
            <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
              Submit request
            </Text>
          </TouchableOpacity>
        </View>

        {/* Affected visits returned by server after submit */}
        {affectedOptions.length > 0 ? (
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Affected visits ({affectedOptions.length})
            </Text>
            {affectedOptions.map((opt) => (
              <View
                key={opt.visit_id}
                style={{
                  backgroundColor: nurseTheme.colors.surface,
                  borderRadius: nurseTheme.radii.card,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  padding: 14,
                  gap: 8,
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  {opt.visit_date} · {opt.visit_time}
                </Text>
                <TouchableOpacity
                  onPress={() => setActiveSheetOpts(opt)}
                  style={{
                    minHeight: 44,
                    borderRadius: 12,
                    backgroundColor: nurseTheme.colors.primary,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                    {getNurseStr(lang, "findCoverNurse")} / {getNurseStr(lang, "moveToAnotherDay")}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}

        {/* My free times each week */}
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 16,
            gap: 10,
            ...nurseTheme.shadow.card,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              My free times each week
            </Text>
            {savingAvail ? <ActivityIndicator size="small" color={nurseTheme.colors.primary} /> : null}
          </View>
          <Text style={{ fontSize: 13, color: nurseTheme.colors.muted }}>
            Other nurses see these times when they look for a cover nurse.
          </Text>

          {WEEKDAYS.map((day, idx) => {
            const slot = weeklyAvail[day.key] || { enabled: false, start: "8:00 AM", end: "5:00 PM" };
            return (
              <View
                key={day.key}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 10,
                  borderTopWidth: idx === 0 ? 0 : 1,
                  borderTopColor: nurseTheme.colors.line,
                  gap: 10,
                }}
              >
                <Text style={{ width: 42, fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  {day.label}
                </Text>
                <Switch
                  value={slot.enabled}
                  onValueChange={(enabled) => {
                    const next = {
                      ...weeklyAvail,
                      [day.key]: { ...slot, enabled },
                    };
                    saveWeeklyAvailability(next);
                  }}
                  trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
                  thumbColor="#FFFFFF"
                />
                <TouchableOpacity
                  disabled={!slot.enabled}
                  onPress={() => {
                    setEditingDay(day.key);
                    setTempStart(slot.start || "8:00 AM");
                    setTempEnd(slot.end || "5:00 PM");
                  }}
                  style={{ flex: 1, alignItems: "flex-end" }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: "600",
                      color: slot.enabled ? nurseTheme.colors.primary : nurseTheme.colors.muted,
                    }}
                  >
                    {slot.enabled ? `${slot.start} – ${slot.end}` : "Not available"}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </View>

        {/* My requests */}
        <Text style={{ fontSize: 12.5, fontWeight: "800", color: nurseTheme.colors.muted, letterSpacing: 0.8 }}>
          MY REQUESTS
        </Text>
        {requests.length === 0 ? (
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 24,
              alignItems: "center",
              gap: 10,
            }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                backgroundColor: nurseTheme.colors.lavender,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Calendar size={20} color={nurseTheme.colors.primary} />
            </View>
            <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
              No leave requests submitted yet.
            </Text>
          </View>
        ) : (
          requests.map((req) => {
            const b = statusBadgeStyle(req.status);
            return (
              <View
                key={req.id}
                style={{
                  backgroundColor: nurseTheme.colors.surface,
                  borderRadius: nurseTheme.radii.card,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  padding: 14,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                    {formatFriendlyYmd(req.startDate)}
                    {req.endDate && req.endDate !== req.startDate ? ` – ${formatFriendlyYmd(req.endDate)}` : ""}
                  </Text>
                  <View style={{ backgroundColor: b.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                    <Text style={{ fontSize: 12, fontWeight: "700", color: b.fg }}>{b.label}</Text>
                  </View>
                </View>
                <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                  {req.type}{req.reason ? ` · ${req.reason}` : ""}
                </Text>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Calendar Picker Modal */}
      <Modal
        visible={calendarTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setCalendarTarget(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: 20,
              padding: 16,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <TouchableOpacity
                onPress={() => {
                  if (calMonth === 0) {
                    setCalMonth(11);
                    setCalYear((y) => y - 1);
                  } else {
                    setCalMonth((m) => m - 1);
                  }
                }}
                style={{ padding: 6 }}
              >
                <ChevronLeft size={20} color={nurseTheme.colors.ink} />
              </TouchableOpacity>
              <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                {monthLabel}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  if (calMonth === 11) {
                    setCalMonth(0);
                    setCalYear((y) => y + 1);
                  } else {
                    setCalMonth((m) => m + 1);
                  }
                }}
                style={{ padding: 6 }}
              >
                <ChevronRight size={20} color={nurseTheme.colors.ink} />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: "row" }}>
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                <Text
                  key={d}
                  style={{
                    flex: 1,
                    textAlign: "center",
                    fontSize: 12,
                    fontWeight: "700",
                    color: nurseTheme.colors.muted,
                  }}
                >
                  {d}
                </Text>
              ))}
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {calDays.map((ymd, idx) => {
                if (!ymd) {
                  return <View key={`empty-${idx}`} style={{ width: "14.28%", height: 40 }} />;
                }
                const selected = ymd === (calendarTarget === "start" ? startDate : endDate);
                return (
                  <TouchableOpacity
                    key={ymd}
                    onPress={() => {
                      if (calendarTarget === "start") {
                        setStartDate(ymd);
                        if (endDate < ymd) setEndDate(ymd);
                      } else {
                        setEndDate(ymd);
                      }
                      setCalendarTarget(null);
                    }}
                    style={{
                      width: "14.28%",
                      height: 40,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: 20,
                      backgroundColor: selected ? nurseTheme.colors.primary : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: selected ? "800" : "500",
                        color: selected ? "#FFFFFF" : nurseTheme.colors.ink,
                      }}
                    >
                      {Number(ymd.slice(8, 10))}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              onPress={() => setCalendarTarget(null)}
              style={{
                minHeight: 42,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontWeight: "700", color: nurseTheme.colors.ink }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Time Range Picker Modal */}
      <Modal
        visible={editingDay !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setEditingDay(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              padding: 20,
              gap: 12,
              maxHeight: "75%",
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Edit free time ({editingDay?.toUpperCase()})
            </Text>
            <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.muted }}>
              Start time
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {TIME_SLOTS.map((t) => (
                <TouchableOpacity
                  key={`s-${t}`}
                  onPress={() => setTempStart(t)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: tempStart === t ? nurseTheme.colors.primary : nurseTheme.colors.line,
                    backgroundColor: tempStart === t ? nurseTheme.colors.lavender : nurseTheme.colors.surface,
                  }}
                >
                  <Text style={{ fontWeight: "700", color: tempStart === t ? nurseTheme.colors.primary : nurseTheme.colors.ink }}>
                    {t}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.muted }}>
              End time
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {TIME_SLOTS.map((t) => (
                <TouchableOpacity
                  key={`e-${t}`}
                  onPress={() => setTempEnd(t)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: tempEnd === t ? nurseTheme.colors.primary : nurseTheme.colors.line,
                    backgroundColor: tempEnd === t ? nurseTheme.colors.lavender : nurseTheme.colors.surface,
                  }}
                >
                  <Text style={{ fontWeight: "700", color: tempEnd === t ? nurseTheme.colors.primary : nurseTheme.colors.ink }}>
                    {t}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <TouchableOpacity
                onPress={() => setEditingDay(null)}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: nurseTheme.colors.ink }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  if (editingDay) {
                    const next = {
                      ...weeklyAvail,
                      [editingDay]: { enabled: true, start: tempStart, end: tempEnd },
                    };
                    saveWeeklyAvailability(next);
                  }
                  setEditingDay(null);
                }}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 12,
                  backgroundColor: nurseTheme.colors.primary,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#FFFFFF" }}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {(() => {
        const matchedVisit = activeSheetOpts
          ? visits.find((v) => v.id === activeSheetOpts.visit_id)
          : undefined;
        if (!activeSheetOpts || !matchedVisit) return null;
        return (
          <CannotAttendSheet
            visible={true}
            token={token}
            lang={lang}
            visit={matchedVisit}
            initialOptions={activeSheetOpts}
            onClose={() => setActiveSheetOpts(null)}
            onCoverSent={() => {
              setActiveSheetOpts(null);
              loadData();
            }}
            onRescheduled={() => {
              setActiveSheetOpts(null);
              loadData();
            }}
            onSupportSent={() => {
              setActiveSheetOpts(null);
              loadData();
            }}
          />
        );
      })()}
    </View>
  );
}
