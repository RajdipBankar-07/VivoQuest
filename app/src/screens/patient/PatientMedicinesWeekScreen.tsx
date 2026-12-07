import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, MinusCircle, XCircle } from "lucide-react-native";
import {
  fetchPatientMedicineHistory,
  fetchReminders,
  getLocalIsoDate,
  MedicineHistoryDay,
  MedicineHistoryDose,
  MedicineHistoryResponse,
  ReminderItem,
} from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { useTodaysCare } from "../../hooks/useTodaysCare";
import { AppLang, STRINGS } from "../../i18n";
import { getSlotScheduleInfo } from "../../notifications";
import { getLocalTicksForDate } from "../../storage/localState";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function getMondayOfWeek(baseDate: Date, weekOffset: number): Date {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  const jsDay = d.getDay(); // 0=Sun..6=Sat
  const diffToMon = jsDay === 0 ? -6 : 1 - jsDay;
  d.setDate(d.getDate() + diffToMon + weekOffset * 7);
  return d;
}

function formatTakenTime(iso: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function PatientMedicinesWeekScreen({
  token,
  patientName,
  lang = "en",
  onBack,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  onBack: () => void;
}) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [history, setHistory] = useState<MedicineHistoryResponse | null>(null);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [localTickIds, setLocalTickIds] = useState<Set<number>>(new Set());
  const [selectedDate, setSelectedDate] = useState<string>(getLocalIsoDate());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const t = STRINGS[lang];
  const todayIso = getLocalIsoDate();

  const monDate = getMondayOfWeek(new Date(), weekOffset);
  const sunDate = new Date(monDate.getFullYear(), monDate.getMonth(), monDate.getDate() + 6);
  const fromIso = getLocalIsoDate(monDate);
  const toIso = getLocalIsoDate(sunDate);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [histRes, rems, ticks] = await Promise.all([
          fetchPatientMedicineHistory(token, fromIso, toIso)
            .then((data) => ({ data, err: "" }))
            .catch(() => ({ data: null as MedicineHistoryResponse | null, err: "Couldn't load your medicine history. Try again." })),
          fetchReminders(token).catch(() => []),
          getLocalTicksForDate(getLocalIsoDate()).catch(() => new Set<number>()),
        ]);
        setHistory(histRes.data);
        setError(histRes.err);
        setReminders(rems);
        setLocalTickIds(ticks);
        setSelectedDate((prev) => (prev >= fromIso && prev <= toIso ? prev : weekOffset === 0 ? todayIso : fromIso));
      } catch {
        setError("Couldn't load your medicine history. Try again.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fromIso, toIso, token, todayIso, weekOffset]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const care = useTodaysCare(reminders, localTickIds);
  const days = history?.days || [];
  const selectedDay: MedicineHistoryDay | null = days.find((d) => d.date === selectedDate) || days[0] || null;

  const weekTaken = days.reduce((acc, d) => acc + d.taken, 0);
  const weekExpected = days.reduce((acc, d) => acc + d.expected, 0);

  // For today, also include any live "When needed" medicine as "As needed" if not yet ticked
  const todayPrnLive: MedicineHistoryDose[] =
    selectedDay?.date === todayIso
      ? care.items
          .filter((i) => {
            const sl = (i.time_of_day || "").trim().toLowerCase();
            return (
              (i.reminder_type || "medicine").toLowerCase() === "medicine" &&
              (sl === "when needed" || sl === "as needed" || sl === "prn" || sl === "sos")
            );
          })
          .filter(
            (i) =>
              !(selectedDay?.doses || []).some(
                (d) => d.status === "AS_NEEDED_TAKEN" && d.medicine.toLowerCase() === i.title.trim().toLowerCase()
              )
          )
          .map((i) => ({
            medicine: i.title,
            slot: i.time_of_day || "When needed",
            scheduled_time: null,
            taken_at: null,
            status: "AS_NEEDED_TAKEN",
          }))
      : [];

  const displayDoses = [...(selectedDay?.doses || []), ...todayPrnLive];

  // Fallback doses for today when history endpoint fails
  const fallbackTodayDoses: MedicineHistoryDose[] = care.items
    .filter((i) => (i.reminder_type || "medicine").toLowerCase() === "medicine")
    .map((i) => {
      const sl = (i.time_of_day || "").trim().toLowerCase();
      const isPrn = sl === "when needed" || sl === "as needed" || sl === "prn" || sl === "sos";
      const sched = getSlotScheduleInfo(i.time_of_day, i.timing, i.done_today);
      return {
        medicine: i.title,
        slot: i.time_of_day || "Daily",
        scheduled_time: isPrn ? null : sched.timeText || null,
        taken_at: null,
        status: isPrn
          ? "AS_NEEDED_TAKEN"
          : i.done_today
            ? "TAKEN"
            : sched.doseState === "MISSED"
              ? "MISSED"
              : "UPCOMING",
      };
    });

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title={t.tileWeekMeds} patientName={patientName} onBack={onBack} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={4} />
        ) : !history ? (
          fallbackTodayDoses.length === 0 ? (
            <EmptyState
              title="No active medicines today"
              description="Active medicines from your approved care plan will appear here."
            />
          ) : (
            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary }}>
                Today's Medicines ({care.scheduledMedsDoneCount} of {care.scheduledMedsTotalCount})
              </Text>
              {fallbackTodayDoses.map((dose, idx) => {
                const isTaken = dose.status === "TAKEN";
                const isAsNeeded = dose.status === "AS_NEEDED_TAKEN";
                const isMissed = dose.status === "MISSED";
                const StatusIcon = isTaken || isAsNeeded ? CheckCircle2 : isMissed ? XCircle : Clock;
                const statusColor =
                  isTaken || isAsNeeded
                    ? theme.colors.successText
                    : isMissed
                      ? theme.colors.dangerText
                      : theme.colors.primary;
                const statusText = isAsNeeded ? t.asNeeded : isTaken ? "Taken" : isMissed ? "Missed" : "Upcoming";
                return (
                  <View
                    key={`fallback-${dose.medicine}-${dose.slot}-${idx}`}
                    style={{
                      minHeight: 68,
                      backgroundColor: isMissed ? theme.colors.dangerBg : theme.colors.card,
                      borderRadius: theme.radii.lg,
                      borderWidth: 1,
                      borderColor: isMissed ? theme.colors.dangerBorder : theme.colors.border,
                      padding: 14,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                        {dose.medicine}
                      </Text>
                      <Text style={{ fontSize: 15, color: theme.colors.textSecondary, marginTop: 2 }}>
                        {[dose.slot, dose.scheduled_time].filter(Boolean).join(" • ")}
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <StatusIcon size={18} color={statusColor} />
                      <Text style={{ fontSize: 16, fontWeight: "700", color: statusColor }}>{statusText}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )
        ) : (
          <>
            {/* Summary + Streak Card */}
            <View
              style={{
                backgroundColor: theme.colors.primary,
                borderRadius: theme.radii.xl,
                padding: 18,
                ...theme.shadow.elevated,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.primarySoft }}>
                {formatFriendlyDate(fromIso, lang)} – {formatFriendlyDate(toIso, lang)}
              </Text>
              <Text style={{ fontSize: 22, fontWeight: "700", color: "#FFFFFF", marginTop: 4 }}>
                {weekTaken} of {weekExpected} doses taken
              </Text>
              <Text style={{ fontSize: 16, fontWeight: "600", color: "#FFFFFF", marginTop: 4 }}>
                Current streak: {history.streak} {history.streak === 1 ? "day" : "days"}
              </Text>
            </View>

            {/* Week Strip (Mon-Sun) with ◀ ▶ */}
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 12,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <TouchableOpacity
                  accessibilityLabel="Previous week"
                  onPress={() => setWeekOffset((w) => w - 1)}
                  style={{
                    minWidth: 48,
                    minHeight: 48,
                    borderRadius: theme.radii.md,
                    backgroundColor: theme.colors.primaryTint,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ChevronLeft size={22} color={theme.colors.primary} />
                </TouchableOpacity>
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {weekOffset === 0 ? "This Week" : `${formatFriendlyDate(fromIso, lang)}`}
                </Text>
                <TouchableOpacity
                  accessibilityLabel="Next week"
                  disabled={weekOffset >= 0}
                  onPress={() => setWeekOffset((w) => Math.min(0, w + 1))}
                  style={{
                    minWidth: 48,
                    minHeight: 48,
                    borderRadius: theme.radii.md,
                    backgroundColor: weekOffset >= 0 ? theme.colors.neutralBg : theme.colors.primaryTint,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: weekOffset >= 0 ? 0.4 : 1,
                  }}
                >
                  <ChevronRight size={22} color={theme.colors.primary} />
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 4 }}>
                {days.map((d, idx) => {
                  const isSelected = d.date === selectedDate;
                  const hasMissed = d.doses.some((dose) => dose.status === "MISSED");
                  const isNoDataOrFuture = d.expected === 0 || d.date > todayIso;
                  const isAllTaken = d.expected > 0 && d.taken === d.expected && !hasMissed;
                  const isTodayPartial = d.date === todayIso && d.expected > 0 && d.taken < d.expected && !hasMissed;

                  return (
                    <TouchableOpacity
                      key={d.date}
                      accessibilityLabel={`${DAY_LABELS[idx] || ""} ${d.date}`}
                      onPress={() => setSelectedDate(d.date)}
                      style={{
                        flex: 1,
                        minHeight: 64,
                        borderRadius: theme.radii.md,
                        borderWidth: isSelected ? 2 : 1,
                        borderColor: isSelected ? theme.colors.primary : theme.colors.border,
                        backgroundColor: isSelected ? theme.colors.primaryTint : "#FFFFFF",
                        alignItems: "center",
                        justifyContent: "center",
                        paddingVertical: 6,
                        gap: 4,
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.textSecondary }}>
                        {DAY_LABELS[idx] || ""}
                      </Text>
                      {hasMissed ? (
                        <XCircle size={18} color={theme.colors.dangerText} />
                      ) : isAllTaken ? (
                        <CheckCircle2 size={18} color={theme.colors.successText} />
                      ) : isTodayPartial ? (
                        <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primary }}>
                          {d.taken}/{d.expected}
                        </Text>
                      ) : isNoDataOrFuture ? (
                        <View
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: 5,
                            backgroundColor: theme.colors.border,
                          }}
                        />
                      ) : (
                        <Clock size={16} color={theme.colors.primary} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Schedule warnings (missing start date or duration) */}
            {history.schedule_warnings.length > 0 ? (
              <View
                style={{
                  backgroundColor: theme.colors.warningBg,
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.warningBorder,
                  padding: 12,
                }}
              >
                {history.schedule_warnings.map((w, i) => (
                  <Text key={i} style={{ fontSize: 15, color: theme.colors.warningText, fontWeight: "600" }}>
                    {w}
                  </Text>
                ))}
              </View>
            ) : null}

            {/* Selected Day Doses */}
            <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary }}>
              {selectedDay ? formatFriendlyDate(selectedDay.date, lang) : ""}
            </Text>

            {displayDoses.length === 0 ? (
              <EmptyState
                title="No doses for this day"
                description="Scheduled doses from your approved care plan appear here."
              />
            ) : (
              <View style={{ gap: 10 }}>
                {displayDoses.map((dose, idx) => {
                  const isTaken = dose.status === "TAKEN";
                  const isAsNeeded = dose.status === "AS_NEEDED_TAKEN";
                  const isMissed = dose.status === "MISSED";
                  const isNoData = dose.status === "NO_DATA";

                  const StatusIcon =
                    isTaken || isAsNeeded
                      ? CheckCircle2
                      : isMissed
                        ? XCircle
                        : isNoData
                          ? MinusCircle
                          : Clock;

                  const statusColor =
                    isTaken || isAsNeeded
                      ? theme.colors.successText
                      : isMissed
                        ? theme.colors.dangerText
                        : isNoData
                          ? theme.colors.textMuted
                          : theme.colors.primary;

                  const statusText = isAsNeeded
                    ? t.asNeeded
                    : isTaken
                      ? "Taken"
                      : isMissed
                        ? "Missed"
                        : isNoData
                          ? t.noData
                          : "Upcoming";

                  const liveMatch =
                    selectedDay?.date === todayIso
                      ? care.items.find(
                          (ci) =>
                            ci.title.trim().toLowerCase() === dose.medicine.trim().toLowerCase() &&
                            (ci.time_of_day || "daily").trim().toLowerCase() === dose.slot.trim().toLowerCase()
                        )
                      : undefined;
                  const lockedEarly = Boolean(liveMatch && !liveMatch.done_today && !liveMatch.canTick);
                  const takenTime = formatTakenTime(dose.taken_at);

                  return (
                    <View
                      key={`${dose.medicine}-${dose.slot}-${idx}`}
                      style={{
                        minHeight: 68,
                        backgroundColor: isMissed ? theme.colors.dangerBg : theme.colors.card,
                        borderRadius: theme.radii.lg,
                        borderWidth: 1,
                        borderColor: isMissed ? theme.colors.dangerBorder : theme.colors.border,
                        padding: 14,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        opacity: lockedEarly ? 0.72 : 1,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                          {dose.medicine}
                        </Text>
                        <Text style={{ fontSize: 15, color: theme.colors.textSecondary, marginTop: 2 }}>
                          {[
                            dose.slot,
                            dose.scheduled_time,
                            takenTime ? `Taken ${takenTime}` : null,
                          ]
                            .filter(Boolean)
                            .join(" • ")}
                        </Text>
                        {lockedEarly && liveMatch?.availableFrom ? (
                          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.textMuted, marginTop: 2 }}>
                            {t.availableFrom} {liveMatch.availableFrom}
                          </Text>
                        ) : null}
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <StatusIcon size={18} color={statusColor} />
                        <Text style={{ fontSize: 16, fontWeight: "700", color: statusColor }}>
                          {statusText}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
