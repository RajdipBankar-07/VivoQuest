import React, { useCallback, useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react-native";
import { acceptVisit, fetchVisits, getLocalIsoDate, proposeVisitTime, Visit } from "../../api";
import { VisitCard } from "../../components/Cards";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { theme } from "../../theme";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function markerColorForStatus(status: string): string {
  if (status === "CONFIRMED" || status === "COMPLETED") return theme.colors.successText;
  if (status === "CANCELLED") return theme.colors.dangerText;
  return theme.colors.warningText;
}

export default function PatientVisitsScreen({
  token,
  patientName,
  onSelectVisit,
  onSelectReport,
  onOpenNotifications,
  onOpenSettings,
}: {
  token: string;
  patientName: string;
  onSelectVisit?: (v: Visit) => void;
  onSelectReport: (v: Visit) => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
}) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(getLocalIsoDate(now));
  const [showAllUpcoming, setShowAllUpcoming] = useState(true);

  const [reschedVisit, setReschedVisit] = useState<Visit | null>(null);
  const [rescheduledOldDates, setRescheduledOldDates] = useState<Record<string, boolean>>({});
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      setVisits(await fetchVisits(token));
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

  async function handleAccept(visitId: number) {
    if (busyKey) return;
    setBusyKey(`acc-${visitId}`);
    setError("");
    setSuccess("");
    try {
      const updated = await acceptVisit(token, visitId);
      setSuccess(`Visit #${visitId} is now ${updated.status}.`);
      await load(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not accept visit");
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePropose() {
    if (!reschedVisit || busyKey) return;
    if (!newDate.trim() || !newTime.trim() || !reason.trim()) {
      setError("Please enter date, time, and reason.");
      return;
    }
    setBusyKey(`prop-${reschedVisit.id}`);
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
      await load(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not propose new time");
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
  for (const v of visits) {
    if (!visitsByDate[v.visit_date]) visitsByDate[v.visit_date] = [];
    visitsByDate[v.visit_date].push(v);
  }

  const dayVisits = visitsByDate[selectedDate] || [];

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title="Visits & Calendar"
        patientName={patientName}
        onOpenNotifications={onOpenNotifications}
        onOpenSettings={onOpenSettings}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
        {success ? (
          <View
            style={{
              backgroundColor: theme.colors.successBg,
              borderColor: theme.colors.successBorder,
              borderWidth: 1,
              borderRadius: theme.radii.md,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.successText }}>{success}</Text>
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={3} />
        ) : (
          <>
            {/* Monthly Calendar */}
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 14,
                ...theme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <TouchableOpacity
                  onPress={prevMonth}
                  style={{ flexDirection: "row", alignItems: "center", gap: 4, padding: 8 }}
                >
                  <ChevronLeft size={18} color={theme.colors.primary} strokeWidth={2.2} />
                  <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.primary }}>Prev</Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {MONTHS[calMonth]} {calYear}
                </Text>
                <TouchableOpacity
                  onPress={nextMonth}
                  style={{ flexDirection: "row", alignItems: "center", gap: 4, padding: 8 }}
                >
                  <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.primary }}>Next</Text>
                  <ChevronRight size={18} color={theme.colors.primary} strokeWidth={2.2} />
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: "row", marginBottom: 6 }}>
                {WEEKDAYS.map((wd) => (
                  <Text key={wd} style={{ flex: 1, textAlign: "center", fontSize: 12, fontWeight: "700", color: theme.colors.textSecondary }}>
                    {wd}
                  </Text>
                ))}
              </View>

              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {cells.map((dayNum, idx) => {
                  if (!dayNum) {
                    return <View key={`empty-${idx}`} style={{ width: "14.28%", height: 42 }} />;
                  }
                  const iso = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
                  const dayList = visitsByDate[iso] || [];
                  const wasRescheduledFrom = !!rescheduledOldDates[iso];
                  const isSelected = iso === selectedDate;
                  const isToday = iso === getLocalIsoDate(now);
                  const primaryColor =
                    dayList.length > 0
                      ? markerColorForStatus(dayList[0].status)
                      : wasRescheduledFrom
                        ? theme.colors.dangerText
                        : "transparent";
                  return (
                    <TouchableOpacity
                      key={iso}
                      onPress={() => {
                        setSelectedDate(iso);
                        setShowAllUpcoming(false);
                      }}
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
                            ? theme.colors.primary
                            : dayList.length > 0
                              ? `${primaryColor}18`
                              : "transparent",
                          borderWidth: isSelected ? 0 : isToday ? 1.5 : dayList.length > 0 ? 1.5 : 0,
                          borderColor: isToday && dayList.length === 0 ? theme.colors.primary : primaryColor,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: isSelected || isToday || dayList.length > 0 ? "800" : "500",
                            color: isSelected ? "#FFFFFF" : theme.colors.textPrimary,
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
                                backgroundColor: markerColorForStatus(dv.status),
                              }}
                            />
                          ))}
                          {wasRescheduledFrom ? (
                            <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: theme.colors.dangerText }} />
                          ) : null}
                        </View>
                      ) : (
                        <View style={{ height: 7 }} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Compact Visit Status Legend */}
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 12,
                  marginTop: 10,
                  paddingTop: 10,
                  borderTopWidth: 1,
                  borderTopColor: theme.colors.border,
                }}
              >
                {[
                  { label: "Confirmed / Done", color: theme.colors.successText },
                  { label: "Pending", color: theme.colors.warningText },
                  { label: "Cancelled / Old Date", color: theme.colors.dangerText },
                ].map((leg) => (
                  <View key={leg.label} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: leg.color }} />
                    <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.textSecondary }}>
                      {leg.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            <SectionHeader
              title={showAllUpcoming ? `All Visits (${visits.length})` : `Visits on ${selectedDate}`}
              actionLabel={showAllUpcoming ? `Selected Day (${dayVisits.length})` : `Show All (${visits.length})`}
              onAction={() => setShowAllUpcoming((s) => !s)}
            />

            {(showAllUpcoming ? visits : dayVisits).length === 0 ? (
              <EmptyState
                icon={<Calendar size={26} color={theme.colors.primary} strokeWidth={2} />}
                title={showAllUpcoming ? "No visits scheduled" : `No visits on ${selectedDate}`}
                description="Select another date on the calendar or tap Show All."
              />
            ) : (
              (showAllUpcoming ? visits : dayVisits).map((v) => (
                <TouchableOpacity
                  key={v.id}
                  activeOpacity={onSelectVisit ? 0.85 : 1}
                  onPress={() => onSelectVisit?.(v)}
                >
                  <VisitCard
                    visit={v}
                    busy={busyKey !== null}
                    onAccept={() => handleAccept(v.id)}
                    onPropose={() => {
                      setReschedVisit(v);
                      setNewDate(v.visit_date);
                      setNewTime(v.visit_time);
                      setReason("");
                    }}
                    onViewReport={() => onSelectReport(v)}
                  />
                </TouchableOpacity>
              ))
            )}
          </>
        )}
      </ScrollView>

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
                backgroundColor: theme.colors.card,
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                padding: 20,
              }}
            >
            <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary, marginBottom: 14 }}>
              Propose New Visit Time
            </Text>
            <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textPrimary, marginBottom: 4 }}>
              Date (YYYY-MM-DD)
            </Text>
            <TextInput
              value={newDate}
              onChangeText={setNewDate}
              style={{
                borderWidth: 1,
                borderColor: theme.colors.borderStrong,
                borderRadius: theme.radii.md,
                padding: 12,
                fontSize: 15,
                marginBottom: 12,
              }}
            />
            <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textPrimary, marginBottom: 4 }}>
              Time (e.g. 04:00 PM)
            </Text>
            <TextInput
              value={newTime}
              onChangeText={setNewTime}
              style={{
                borderWidth: 1,
                borderColor: theme.colors.borderStrong,
                borderRadius: theme.radii.md,
                padding: 12,
                fontSize: 15,
                marginBottom: 12,
              }}
            />
            <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textPrimary, marginBottom: 4 }}>
              Reason
            </Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Why would you like to change?"
              style={{
                borderWidth: 1,
                borderColor: theme.colors.borderStrong,
                borderRadius: theme.radii.md,
                padding: 12,
                fontSize: 15,
                marginBottom: 16,
              }}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={() => setReschedVisit(null)}
                style={{
                  flex: 1,
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.borderStrong,
                  paddingVertical: 12,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "600", color: theme.colors.textPrimary }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={handlePropose}
                style={{
                  flex: 1,
                  borderRadius: theme.radii.md,
                  backgroundColor: theme.colors.primary,
                  paddingVertical: 12,
                  alignItems: "center",
                  opacity: busyKey !== null ? 0.6 : 1,
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                  {busyKey ? "Please wait..." : "Send Request"}
                </Text>
              </TouchableOpacity>
            </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
