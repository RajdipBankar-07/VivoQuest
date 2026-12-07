import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { AlertTriangle, Calendar, Check, CheckCircle2, ChevronRight, Pill, X } from "lucide-react-native";
import {
  dismissHealthAlert,
  fetchHealthAlerts,
  HealthAlertItem,
  markHealthAlertRead,
} from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { SwipeableRow } from "../../components/SwipeableRow";
import { acknowledgeAlertId, getAcknowledgedAlertIds } from "../../storage/localState";
import { theme } from "../../theme";

type AlertFilter = "all" | "unread" | "health" | "medication";

const FILTERS: { key: AlertFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "health", label: "Health Alerts" },
  { key: "medication", label: "Medication Alerts" },
];

function priorityStyle(priority: string, isCritical: boolean) {
  if (isCritical || priority === "urgent") {
    return {
      bg: theme.colors.dangerBg,
      border: theme.colors.dangerBorder,
      text: theme.colors.dangerText,
      label: "Urgent Review",
      badgeStatus: "CANCELLED",
    };
  }
  if (priority === "review") {
    return {
      bg: theme.colors.warningBg,
      border: theme.colors.warningBorder,
      text: theme.colors.warningText,
      label: "Doctor Review",
      badgeStatus: "PENDING",
    };
  }
  if (priority === "attention") {
    return {
      bg: theme.colors.warningBg,
      border: theme.colors.warningBorder,
      text: theme.colors.warningText,
      label: "Needs Attention",
      badgeStatus: "PENDING",
    };
  }
  return {
    bg: theme.colors.infoBg,
    border: theme.colors.infoBorder,
    text: theme.colors.infoText,
    label: "Care Update",
    badgeStatus: "CONFIRMED",
  };
}

export default function PatientAlertsScreen({
  token,
  patientName,
  onBack,
  onOpenPlan,
  onOpenReport,
}: {
  token: string;
  patientName: string;
  onBack: () => void;
  onOpenPlan?: () => void;
  onOpenReport?: (visitId: number) => void;
}) {
  const [alerts, setAlerts] = useState<HealthAlertItem[]>([]);
  const [ackIds, setAckIds] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<AlertFilter>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  const load = useCallback(async (f: AlertFilter, isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [list, ack] = await Promise.all([
        fetchHealthAlerts(token, f),
        getAcknowledgedAlertIds(),
      ]);
      setAlerts(list);
      setAckIds(ack);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load health alerts");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(filter, false);
  }, [filter, load]);

  async function handleRead(id: number) {
    if (busyId !== null) return;
    setBusyId(id);
    setError("");
    setInfoMsg("");
    try {
      const updatedAck = await acknowledgeAlertId(id);
      setAckIds(updatedAck);
      await markHealthAlertRead(token, id);
      setAlerts((prev) =>
        filter === "unread"
          ? prev.filter((a) => a.id !== id)
          : prev.map((a) => (a.id === id ? { ...a, is_read: true } : a))
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark alert as read");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDismiss(item: HealthAlertItem) {
    if (busyId !== null) return;
    setBusyId(item.id);
    setError("");
    setInfoMsg("");
    try {
      await dismissHealthAlert(token, item.id);
      setAlerts((prev) => prev.filter((a) => a.id !== item.id));
      setInfoMsg("Alert dismissed. Your underlying clinical records remain saved.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not dismiss alert");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title="Health Alerts" patientName={patientName} onBack={onBack} />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(filter, true)} />}
      >
        {/* Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {FILTERS.map((f) => {
              const active = filter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  onPress={() => setFilter(f.key)}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: theme.radii.full,
                    backgroundColor: active ? theme.colors.primary : theme.colors.card,
                    borderWidth: 1,
                    borderColor: active ? theme.colors.primary : theme.colors.border,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: "700",
                      color: active ? "#FFFFFF" : theme.colors.textPrimary,
                    }}
                  >
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>

        {error ? <ErrorState message={error} onRetry={() => load(filter, false)} /> : null}
        {infoMsg ? (
          <View
            style={{
              backgroundColor: theme.colors.infoBg,
              borderColor: theme.colors.infoBorder,
              borderWidth: 1,
              borderRadius: theme.radii.md,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.infoText }}>{infoMsg}</Text>
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={3} />
        ) : alerts.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 size={26} color={theme.colors.successText} strokeWidth={2} />}
            title="No active health alerts"
            description="Vital threshold alerts, visit comparisons, and missed-dose alerts appear here."
          />
        ) : (
          alerts.map((a) => {
            const pStyle = priorityStyle(a.priority, a.is_critical);
            const isMed = a.category === "medication";
            const isFollowUp = a.alert_type === "follow_up";
            const d = a.details || {};
            const visitIdNum = typeof d.visit_id === "number" ? d.visit_id : null;
            const hasDestination = (isMed && !!onOpenPlan) || (!isMed && !!visitIdNum && !!onOpenReport);
            return (
              <SwipeableRow
                key={a.id}
                enabled={!a.is_critical && busyId === null}
                onSwipeDismiss={() => handleDismiss(a)}
              >
                <TouchableOpacity
                  activeOpacity={hasDestination ? 0.82 : 1}
                  onPress={() => {
                    acknowledgeAlertId(a.id).then(setAckIds).catch(() => {});
                    if (!a.is_read) {
                      markHealthAlertRead(token, a.id).catch(() => {});
                      setAlerts((prev) =>
                        filter === "unread"
                          ? prev.filter((x) => x.id !== a.id)
                          : prev.map((x) => (x.id === a.id ? { ...x, is_read: true } : x))
                      );
                    }
                    if (isMed && onOpenPlan) onOpenPlan();
                    else if (!isMed && visitIdNum && onOpenReport) onOpenReport(visitIdNum);
                  }}
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.lg,
                    borderWidth: 1,
                    borderColor: a.is_read ? theme.colors.border : pStyle.border,
                    padding: 16,
                    opacity: a.is_read ? 0.9 : 1,
                    ...theme.shadow.card,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 9,
                          backgroundColor: pStyle.bg,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {isMed ? (
                          <Pill size={17} color={pStyle.text} strokeWidth={2.2} />
                        ) : isFollowUp ? (
                          <Calendar size={17} color={pStyle.text} strokeWidth={2.2} />
                        ) : (
                          <AlertTriangle size={17} color={pStyle.text} strokeWidth={2.2} />
                        )}
                      </View>
                      <StatusBadge status={pStyle.badgeStatus} labelOverride={pStyle.label} />
                      {!a.is_read && !ackIds.has(a.id) ? <StatusBadge status="CONFIRMED" labelOverride="New" /> : null}
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                        {new Date(a.created_at).toLocaleDateString()}
                      </Text>
                      {hasDestination ? <ChevronRight size={15} color={theme.colors.textSecondary} /> : null}
                    </View>
                  </View>

                  <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 10 }}>
                    {a.title}
                  </Text>
                  <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 4, lineHeight: 20 }}>
                    {a.message}
                  </Text>

                  {/* Clinical / Medication Measurements Box */}
                  {d.current_value || d.scheduled_time || d.follow_up_date ? (
                    <View
                      style={{
                        backgroundColor: theme.colors.neutralBg,
                        borderRadius: theme.radii.md,
                        padding: 10,
                        marginTop: 10,
                        gap: 3,
                      }}
                    >
                      {d.current_value ? (
                        <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.textPrimary }}>
                          Recorded: {d.current_value} {d.unit || ""} ({d.visit_date || "Latest visit"})
                        </Text>
                      ) : null}
                      {d.previous_value ? (
                        <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                          Previous ({d.previous_date}): {d.previous_value} {d.unit || ""} • {d.change_text || ""}
                        </Text>
                      ) : null}
                      {d.scheduled_time ? (
                        <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.textPrimary }}>
                          Scheduled: {d.scheduled_time} {d.dose ? `• ${d.dose}` : ""}
                        </Text>
                      ) : null}
                      {d.follow_up_date ? (
                        <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.textPrimary }}>
                          Follow-up Date: {d.follow_up_date} {d.doctor ? `with ${d.doctor}` : ""}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  {d.recommendation ? (
                    <Text style={{ fontSize: 13, fontWeight: "600", color: pStyle.text, marginTop: 8 }}>
                      Next Step: {d.recommendation}
                    </Text>
                  ) : null}

                  {/* Action Buttons */}
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                    {!a.is_read ? (
                      <TouchableOpacity
                        disabled={busyId === a.id}
                        onPress={() => handleRead(a.id)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 5,
                          backgroundColor: theme.colors.primaryTint,
                          borderRadius: theme.radii.md,
                          borderWidth: 1,
                          borderColor: theme.colors.primarySoft,
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          opacity: busyId === a.id ? 0.6 : 1,
                        }}
                      >
                        <Check size={14} color={theme.colors.primaryDark} strokeWidth={2.4} />
                        <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primaryDark }}>
                          Mark Read
                        </Text>
                      </TouchableOpacity>
                    ) : null}

                    {!a.is_critical ? (
                      <TouchableOpacity
                        disabled={busyId === a.id}
                        onPress={() => handleDismiss(a)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 4,
                          backgroundColor: "#FFFFFF",
                          borderRadius: theme.radii.md,
                          borderWidth: 1,
                          borderColor: theme.colors.borderStrong,
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          opacity: busyId === a.id ? 0.6 : 1,
                        }}
                      >
                        <X size={14} color={theme.colors.textSecondary} strokeWidth={2.2} />
                        <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.textSecondary }}>
                          Dismiss
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <Text style={{ fontSize: 12, color: theme.colors.dangerText, fontWeight: "600", alignSelf: "center" }}>
                        Requires doctor review
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              </SwipeableRow>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
