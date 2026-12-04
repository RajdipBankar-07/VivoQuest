import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Bell, Calendar, ChevronDown, ChevronUp, Pill, Utensils } from "lucide-react-native";
import { CircularProgressRing } from "../../components/CircularProgressRing";
import {
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchReminders,
  markReminderDone,
  ReminderItem,
} from "../../api";
import { MedicineCard } from "../../components/Cards";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { getSlotScheduleInfo, syncMedicineNotifications } from "../../notifications";
import { theme } from "../../theme";

const TIME_SLOTS = ["morning", "afternoon", "evening", "night", "when needed", "daily"];

export default function PatientPlanScreen({
  token,
  patientId,
  patientName = "Patient",
  readOnlyChecklist = false,
  onBack,
  onOpenNotifications,
  onOpenSettings,
}: {
  token: string;
  patientId: number;
  patientName?: string;
  readOnlyChecklist?: boolean;
  onBack?: () => void;
  onOpenNotifications?: () => void;
  onOpenSettings?: () => void;
}) {
  const [planItem, setPlanItem] = useState<ApprovedPlanItem | null>(null);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [notifScheduled, setNotifScheduled] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showPrescribedList, setShowPrescribedList] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [plans, rems] = await Promise.all([
        fetchApprovedPlans(token, patientId),
        fetchReminders(token).catch(() => []),
      ]);
      setPlanItem(plans[0] || null);
      setReminders(rems);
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
      setError(e instanceof Error ? e.message : "Could not mark dose done");
    } finally {
      setBusyId(null);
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

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title="My Treatment Plan"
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
            title="No approved care plan yet"
            description="Once your doctor reviews and approves your discharge plan, your medicines and advice will appear here."
          />
        ) : (
          <>
            {/* Plan Approval Header */}
            <View
              style={{
                backgroundColor: theme.colors.successBg,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.successBorder,
                padding: 16,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.successText, flex: 1 }}>
                  Approved by {planItem.approved_by_name || "Doctor"}
                </Text>
                <StatusBadge status="APPROVED" />
              </View>
              <Text style={{ fontSize: 13, color: theme.colors.successText, marginTop: 4 }}>
                Approval Date: {planItem.reviewed_at ? new Date(planItem.reviewed_at).toLocaleDateString() : "—"}
              </Text>
              <Text style={{ fontSize: 14, color: theme.colors.textPrimary, marginTop: 8, lineHeight: 20 }}>
                Follow your doctor&apos;s instructions. Contact the hospital if you feel worse.
              </Text>
            </View>

            {/* Daily Medication Tracking */}
            <SectionHeader title={`Today's Medication Tracking (${doneCount}/${reminders.length})`} />
            {notifScheduled ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: theme.colors.infoBg,
                  borderRadius: theme.radii.md,
                  padding: 10,
                  marginBottom: 10,
                }}
              >
                <Bell size={15} color={theme.colors.infoText} />
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.infoText, flex: 1 }}>
                  Daily reminders scheduled at 8:00 AM, 1:00 PM, 6:00 PM &amp; 9:00 PM for your active doses.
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
                  <Text style={{ fontSize: 15, fontWeight: "800", color: theme.colors.textPrimary }}>
                    Today&apos;s Medication Progress
                  </Text>
                  <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 3 }}>
                    {doneCount} of {reminders.length} dose{reminders.length === 1 ? "" : "s"} marked as taken today
                  </Text>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.neutralBg, overflow: "hidden", marginTop: 8 }}>
                    <View style={{ height: 6, width: `${pct}%`, backgroundColor: theme.colors.primary }} />
                  </View>
                </View>
              </View>
            ) : null}

            {orderedSlots.length === 0 ? (
              <EmptyState
                icon={<Pill size={24} color={theme.colors.primary} />}
                title="No daily doses scheduled"
                description="No active medicine reminders for today."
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

            {/* Compact Expandable Prescribed Medicines Reference */}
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
                marginTop: 12,
                ...theme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                Full Prescribed Medicine List ({(planItem.plan?.medicines || []).length})
              </Text>
              {showPrescribedList ? (
                <ChevronUp size={18} color={theme.colors.textSecondary} />
              ) : (
                <ChevronDown size={18} color={theme.colors.textSecondary} />
              )}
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
                  ...theme.shadow.card,
                }}
              >
                {(planItem.plan?.medicines || []).length === 0 ? (
                  <Text style={{ fontSize: 14, color: theme.colors.textSecondary }}>No medicines listed.</Text>
                ) : (
                  (planItem.plan?.medicines || []).map((m, i) => (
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
                  ))
                )}
              </View>
            ) : null}

            {/* Nutrition Advice */}
            <SectionHeader title="Nutrition & Care Advice" />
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
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <Utensils size={16} color={theme.colors.primary} />
                <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.textPrimary }}>Dietary Guidance</Text>
              </View>
              {(planItem.plan?.nutrition_advice || []).length === 0 ? (
                <Text style={{ fontSize: 14, color: theme.colors.textSecondary }}>No nutrition advice listed.</Text>
              ) : (
                (planItem.plan?.nutrition_advice || []).map((n, i) => (
                  <Text key={i} style={{ fontSize: 15, color: theme.colors.textPrimary, marginBottom: 6, lineHeight: 22 }}>
                    • {n}
                  </Text>
                ))
              )}
            </View>

            {/* Follow-up */}
            <SectionHeader title="Doctor Follow-Up" />
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                ...theme.shadow.card,
              }}
            >
              <Calendar size={22} color={theme.colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                  Date: {planItem.plan?.follow_up?.date || "Not specified"}
                </Text>
                <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 2 }}>
                  Doctor: {planItem.plan?.follow_up?.doctor || "—"}
                </Text>
              </View>
            </View>

            <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 14, textAlign: "center" }}>
              Daily medicine tracking reflects today&apos;s completion status. Historical day-by-day adherence logs are not stored in the current backend.
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}
