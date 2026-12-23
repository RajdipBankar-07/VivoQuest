import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AppState,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  MessageCircle,
  PhoneCall,
  Pill,
  Users,
} from "lucide-react-native";
import { FamilyHomeResponse, fetchFamilyHome } from "../../api";
import { FamilyHeader } from "../../components/FamilyHeader";
import { DischargeScanCard } from "../../components/patient/DischargeScanCard";
import { ErrorState, LoadingState } from "../../components/States";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

function getInitials(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PT";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getVisitProgress(v: NonNullable<FamilyHomeResponse["next_visit"]>) {
  const st = (v.status || "").toUpperCase();
  const reportDone = st === "COMPLETED";
  const visitDone = reportDone || Boolean(v.finished_at);
  const arrived = visitDone || Boolean(v.arrived_at) || Boolean((v as { in_progress?: boolean }).in_progress);
  const confirmed =
    arrived ||
    st === "CONFIRMED" ||
    (Boolean(v.nurse_accepted) && Boolean(v.patient_accepted));

  return [
    { key: "confirmed", label: "Confirmed", active: confirmed },
    { key: "arrived", label: "Arrived", active: arrived },
    { key: "done", label: "Done", active: visitDone },
    { key: "report", label: "Report", active: reportDone },
  ];
}

export default function FamilyHomeScreen({
  token,
  topInset,
  unreadCount = 0,
  refreshTick = 0,
  onUnreadCountChange,
  onOpenVisits,
  onOpenChat,
  onOpenNotifications,
  onOpenStore,
  onOpenAdminChat,
  onSelectReport,
  onLogout,
}: {
  token: string;
  topInset?: number;
  unreadCount?: number;
  refreshTick?: number;
  onUnreadCountChange?: (count: number) => void;
  onOpenVisits: () => void;
  onOpenChat: () => void;
  onOpenNotifications: () => void;
  onOpenStore?: () => void;
  onOpenAdminChat: () => void;
  onSelectReport: (visitId: number) => void;
  onLogout: () => void;
}) {
  const [data, setData] = useState<FamilyHomeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [alertsExpanded, setAlertsExpanded] = useState(false);

  const load = useCallback(
    async (mode: "initial" | "refresh" | "silent" = "initial") => {
      if (mode === "refresh") setRefreshing(true);
      else if (mode === "initial") setLoading(true);
      if (mode !== "silent") setError("");
      try {
        const res = await fetchFamilyHome(token);
        setData(res);
        if (typeof res.unread_notifications_count === "number") {
          onUnreadCountChange?.(res.unread_notifications_count);
        }
      } catch (e: unknown) {
        if (mode !== "silent") {
          setError(e instanceof Error ? e.message : "Could not load family home");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, onUnreadCountChange]
  );

  // Initial load + refresh when push/in-app notification or tab focus triggers refreshTick
  useEffect(() => {
    load(data ? "silent" : "initial");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, refreshTick]);

  // Auto-refresh on app foreground and every 25s while screen is active
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        load("silent");
      }
    });
    const timer = setInterval(() => {
      load("silent");
    }, 25_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [load]);

  const firstName = useMemo(() => {
    if (data?.patient_first_name) return data.patient_first_name;
    const parts = (data?.patient_name || "").trim().split(/\s+/).filter(Boolean);
    return parts[0] || "Patient";
  }, [data?.patient_first_name, data?.patient_name]);

  const patientMetaLine = useMemo(() => {
    if (!data) return "";
    const parts: string[] = [];
    if (data.patient_age != null) parts.push(String(data.patient_age));
    if (data.patient_gender) parts.push(data.patient_gender);
    if (data.patient_condition) parts.push(data.patient_condition);
    return parts.join(" · ");
  }, [data]);

  function handleCallPatient() {
    const phone = (data?.patient_phone || "").trim();
    if (!phone) return;
    Linking.openURL(`tel:${phone}`).catch(() => {});
  }

  // Compute Today at a glance metrics
  const scheduledMeds = useMemo(
    () => (data?.medicines_today || []).filter((m) => !m.is_when_needed && m.status !== "AS_NEEDED"),
    [data?.medicines_today]
  );
  const takenMedsCount = useMemo(
    () => (data?.medicines_today || []).filter((m) => m.status === "TAKEN").length,
    [data?.medicines_today]
  );
  const totalScheduledMedsCount = useMemo(
    () => Math.max(scheduledMeds.length, takenMedsCount),
    [scheduledMeds.length, takenMedsCount]
  );
  const missedMeds = useMemo(
    () => scheduledMeds.filter((m) => m.status === "MISSED"),
    [scheduledMeds]
  );

  const showGlance = Boolean(
    data && (data.permissions.can_view_medication_records || data.permissions.can_view_care_plan)
  );
  const showReadings = Boolean(
    data && (data.permissions.can_view_checkins || data.permissions.can_view_reports)
  );

  const topAlert = data?.urgent_alerts?.[0] || null;
  const extraAlertsCount = Math.max(0, (data?.urgent_alerts?.length || 0) - 1);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FamilyHeader
        topInset={topInset}
        unreadCount={data?.unread_notifications_count ?? unreadCount}
        patientFirstName={firstName}
        patientPhone={data?.patient_phone || ""}
        onOpenNotifications={onOpenNotifications}
        onOpenStore={onOpenStore}
        onOpenAdminChat={onOpenAdminChat}
        onLogout={onLogout}
      />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load("refresh")} />}
      >
        <View style={styles.body}>
          {error ? <ErrorState message={error} onRetry={() => load("initial")} /> : null}

          {loading && !data ? (
            <LoadingState count={4} />
          ) : data ? (
            <>
              <DischargeScanCard token={token} patientId={data.patient_id} onUpdated={() => load("refresh")} />
              {/* PATIENT CARD */}
              <View style={styles.patientCard}>
                <View style={styles.patientTopRow}>
                  <View style={styles.avatarCircle}>
                    <Text style={styles.avatarText}>{getInitials(data.patient_name)}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.eyebrowPurple}>YOU ARE VIEWING</Text>
                    <Text style={styles.patientName} numberOfLines={2}>
                      {data.patient_name}
                    </Text>
                    {patientMetaLine ? (
                      <Text style={styles.patientMeta} numberOfLines={2}>
                        {patientMetaLine}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={styles.careCircleBar}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Users size={15} color="#4520B8" strokeWidth={2.4} />
                    <Text style={styles.careCircleLabel}>Care Circle</Text>
                  </View>
                  <Text style={styles.careCircleMembers} numberOfLines={1}>
                    {(data.care_circle && data.care_circle.length > 0
                      ? data.care_circle
                      : [firstName, "You"]
                    ).join(" · ")}
                  </Text>
                </View>
              </View>

              {/* NEEDS ATTENTION */}
              {topAlert ? (
                <View style={styles.alertCard}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <AlertTriangle size={16} color="#B42332" strokeWidth={2.4} />
                    <Text style={styles.alertEyebrow}>NEEDS ATTENTION</Text>
                  </View>
                  <Text style={styles.alertTitle}>{topAlert.title}</Text>
                  <Text style={styles.alertSubtitle}>
                    {topAlert.source_type === "checkin"
                      ? `From ${formatFriendlyDate(topAlert.report_date || "", "en")} check-in`
                      : `From the ${formatFriendlyDate(topAlert.report_date || "", "en")} report`}
                    {extraAlertsCount > 0
                      ? ` · ${extraAlertsCount} more alert${extraAlertsCount === 1 ? "" : "s"}`
                      : ""}
                  </Text>

                  <View style={styles.alertActionsRow}>
                    {data.patient_phone ? (
                      <TouchableOpacity
                        onPress={handleCallPatient}
                        accessibilityRole="button"
                        accessibilityLabel={`Call ${firstName}`}
                        style={styles.callBtn}
                      >
                        <PhoneCall size={16} color="#FFFFFF" strokeWidth={2.4} />
                        <Text style={styles.callBtnText}>Call {firstName}</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      onPress={onOpenChat}
                      accessibilityRole="button"
                      accessibilityLabel="Message Care Circle"
                      style={styles.msgBtn}
                    >
                      <MessageCircle size={16} color="#A6261E" strokeWidth={2.4} />
                      <Text style={styles.msgBtnText}>Message</Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    onPress={() => setAlertsExpanded((v) => !v)}
                    accessibilityRole="button"
                    accessibilityLabel={`Show all ${data.urgent_alerts.length} alerts`}
                    style={styles.showAllAlertsBtn}
                  >
                    <Text style={styles.showAllAlertsText}>
                      {alertsExpanded
                        ? "Hide alerts"
                        : `Show all ${data.urgent_alerts.length} alert${data.urgent_alerts.length === 1 ? "" : "s"}`}
                    </Text>
                    {alertsExpanded ? (
                      <ChevronUp size={18} color="#A6261E" />
                    ) : (
                      <ChevronDown size={18} color="#A6261E" />
                    )}
                  </TouchableOpacity>

                  {alertsExpanded ? (
                    <View style={styles.expandedAlertsList}>
                      {data.urgent_alerts.map((al) => (
                        <View key={String(al.id)} style={styles.expandedAlertRow}>
                          <Text style={styles.expandedAlertTitle} numberOfLines={2}>
                            • {al.title}
                          </Text>
                          <Text style={styles.expandedAlertDate}>
                            {formatFriendlyDate(al.report_date || al.created_at, "en")}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.goodCard}>
                  <CheckCircle2 size={22} color="#1B6E3C" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.goodTitle}>Everything looks good</Text>
                    <Text style={styles.goodSub}>
                      All latest readings and check-ins are within normal range.
                    </Text>
                  </View>
                </View>
              )}

              {/* TODAY AT A GLANCE */}
              {showGlance ? (
                <View style={styles.card}>
                  <View style={styles.sectionTitleRow}>
                    <Pill size={18} color="#4520B8" strokeWidth={2.3} />
                    <Text style={styles.cardTitle}>Today at a glance</Text>
                  </View>

                  <View style={styles.glanceRow}>
                    {data.permissions.can_view_medication_records ? (
                      <>
                        <View style={[styles.glanceTile, { backgroundColor: "#E6F4EC" }]}>
                          <Text style={[styles.glanceNumber, { color: "#1B6E3C" }]}>
                            {takenMedsCount}/{totalScheduledMedsCount}
                          </Text>
                          <Text style={[styles.glanceLabel, { color: "#1B6E3C" }]}>
                            Medicines taken
                          </Text>
                        </View>

                        <View style={[styles.glanceTile, { backgroundColor: "#FCEAEA" }]}>
                          <Text style={[styles.glanceNumber, { color: "#B42332" }]}>
                            {missedMeds.length}
                          </Text>
                          <Text style={[styles.glanceLabel, { color: "#B42332" }]}>
                            Missed
                          </Text>
                        </View>
                      </>
                    ) : null}

                    {data.permissions.can_view_care_plan && data.care_plan_today ? (
                      <View style={[styles.glanceTile, { backgroundColor: "#F0ECFF" }]}>
                        <Text style={[styles.glanceNumber, { color: "#4520B8" }]}>
                          {data.care_plan_today.done}/{data.care_plan_today.total}
                        </Text>
                        <Text style={[styles.glanceLabel, { color: "#4520B8" }]}>
                          Care tasks
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {data.permissions.can_view_medication_records && missedMeds.length > 0 ? (
                    <View style={styles.missedListWrap}>
                      {missedMeds.map((m) => (
                        <View key={m.id} style={styles.missedRow}>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.missedMedTitle}>
                              {[m.title, m.dose, m.time_of_day?.toLowerCase()]
                                .filter(Boolean)
                                .join(", ")}
                            </Text>
                            <Text style={styles.missedMedSub}>Not taken</Text>
                          </View>
                          <View style={styles.missedPill}>
                            <Text style={styles.missedPillText}>Missed</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* NEXT VISIT */}
              {data.permissions.can_view_visits ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={onOpenVisits}
                  style={styles.card}
                >
                  <Text style={styles.cardTitle}>Next visit</Text>

                  {!data.next_visit ? (
                    <Text style={styles.mutedBody}>No upcoming visits scheduled.</Text>
                  ) : (
                    <>
                      <Text style={styles.visitDateText}>
                        {formatFriendlyDate(data.next_visit.visit_date, "en")} ·{" "}
                        {data.next_visit.visit_time}
                      </Text>
                      <Text style={styles.visitSubText}>
                        {data.next_visit.nurse_name
                          ? data.next_visit.nurse_name.toLowerCase().startsWith("nurse ")
                            ? data.next_visit.nurse_name
                            : `Nurse ${data.next_visit.nurse_name}`
                          : "Nurse being assigned"}
                        {data.next_visit.accepted_by_name
                          ? ` · Accepted by ${data.next_visit.accepted_by_name}`
                          : ""}
                      </Text>

                      {/* 4-step progress bar (omitting "On the way" as nurse app has no such status) */}
                      <View style={styles.progressRow}>
                        {getVisitProgress(data.next_visit).map((step) => (
                          <View key={step.key} style={styles.progressStep}>
                            <View
                              style={[
                                styles.progressBar,
                                {
                                  backgroundColor: step.active ? "#1B6E3C" : "#E4DFF3",
                                },
                              ]}
                            />
                            <Text
                              style={[
                                styles.progressLabel,
                                step.active ? { color: "#1B6E3C", fontWeight: "700" } : null,
                              ]}
                              numberOfLines={1}
                            >
                              {step.label}
                            </Text>
                          </View>
                        ))}
                      </View>

                      {data.next_visit.finished_at &&
                      (data.next_visit.status || "").toUpperCase() !== "COMPLETED" ? (
                        <Text style={styles.reportPendingNote}>
                          Visit done — report pending
                        </Text>
                      ) : null}
                    </>
                  )}
                </TouchableOpacity>
              ) : null}

              {/* WHAT HAPPENED TODAY */}
              <View style={styles.card}>
                <View style={styles.sectionTitleRow}>
                  <Clock size={18} color="#4520B8" strokeWidth={2.3} />
                  <Text style={styles.cardTitle}>What happened today</Text>
                </View>
                {!data.today_timeline || data.today_timeline.length === 0 ? (
                  <Text style={styles.mutedBody}>No events recorded yet today.</Text>
                ) : (
                  <View style={styles.timelineList}>
                    {data.today_timeline.map((ev, idx) => {
                      const dotColor =
                        ev.kind === "medicine_missed"
                          ? "#B42332"
                          : ev.kind === "medicine_taken"
                            ? "#1B6E3C"
                            : "#5B33D6";
                      return (
                        <View
                          key={ev.id}
                          style={[
                            styles.timelineRow,
                            idx > 0 ? styles.rowDivider : null,
                          ]}
                        >
                          <View style={[styles.timelineDot, { backgroundColor: dotColor }]} />
                          <Text style={styles.timelineLabel}>{ev.label}</Text>
                          <Text style={styles.timelineTime}>{ev.time}</Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* LATEST READINGS */}
              {showReadings ? (
                <View style={styles.card}>
                  <View style={styles.cardHeaderRow}>
                    <View style={[styles.sectionTitleRow, { flex: 1 }]}>
                      <Activity size={18} color="#4520B8" strokeWidth={2.3} />
                      <Text style={styles.cardTitle}>
                        Latest readings
                        {data.latest_readings?.recorded_at ? (
                          <Text style={styles.cardTitleMeta}>
                            {" "}
                            · {formatFriendlyDate(data.latest_readings.recorded_at, "en")}
                          </Text>
                        ) : null}
                      </Text>
                    </View>
                    {data.permissions.can_view_reports && data.latest_readings?.visit_id ? (
                      <TouchableOpacity
                        onPress={() => onSelectReport(data.latest_readings!.visit_id!)}
                        accessibilityRole="button"
                        style={styles.viewMoreBtn}
                      >
                        <Text style={styles.viewMoreText}>View more</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {!data.latest_readings ? (
                    <Text style={styles.mutedBody}>No recorded vitals yet.</Text>
                  ) : (
                    <View style={styles.readingsGrid}>
                      {[
                        {
                          label: "BP",
                          val: data.latest_readings.bp,
                          unit: "",
                          abn: Boolean(data.latest_readings.is_abnormal?.bp),
                        },
                        {
                          label: "Pulse",
                          val: data.latest_readings.pulse,
                          unit: " bpm",
                          abn: Boolean(data.latest_readings.is_abnormal?.pulse),
                        },
                        {
                          label: "Sugar",
                          val: data.latest_readings.blood_sugar,
                          unit: " mg/dL",
                          abn: Boolean(data.latest_readings.is_abnormal?.blood_sugar),
                        },
                        {
                          label: "SpO2",
                          val: data.latest_readings.spo2,
                          unit: "%",
                          abn: Boolean(data.latest_readings.is_abnormal?.spo2),
                        },
                        {
                          label: "Temp",
                          val: data.latest_readings.temperature,
                          unit: ` °${data.latest_readings.temperature_unit || "F"}`,
                          abn: Boolean(data.latest_readings.is_abnormal?.temperature),
                        },
                      ].map((item, idx, arr) => {
                        const hasVal = item.val !== null && item.val !== undefined && String(item.val).trim() !== "";
                        const displayVal = hasVal ? `${item.val}${item.unit}` : "Not recorded";
                        const isLastOdd = arr.length % 2 === 1 && idx === arr.length - 1;
                        return (
                          <View
                            key={item.label}
                            style={[
                              styles.readingTile,
                              isLastOdd ? { width: "100%" } : null,
                              item.abn && hasVal
                                ? { backgroundColor: "#FCEAEA", borderColor: "#F5C2C7" }
                                : { backgroundColor: "#F3F0FF", borderColor: "#E4DDF8" },
                            ]}
                          >
                            <Text style={styles.readingLabel}>{item.label}</Text>
                            <Text
                              style={[
                                styles.readingValue,
                                item.abn && hasVal ? { color: "#B42332" } : null,
                              ]}
                            >
                              {displayVal}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              ) : null}

              {/* CARE PLAN TODAY */}
              {data.permissions.can_view_care_plan && data.care_plan_today ? (
                <View style={styles.card}>
                  <View style={styles.sectionTitleRow}>
                    <ClipboardList size={18} color="#4520B8" strokeWidth={2.3} />
                    <Text style={styles.cardTitle}>
                      Care plan today
                      <Text style={styles.cardTitleMeta}>
                        {" "}
                        · {data.care_plan_today.done} of {data.care_plan_today.total} done
                      </Text>
                    </Text>
                  </View>

                  {data.care_plan_today.items.length === 0 ? (
                    <Text style={styles.mutedBody}>No care plan items for today.</Text>
                  ) : (
                    <View style={styles.carePlanList}>
                      {data.care_plan_today.items.map((item, idx) => (
                        <View
                          key={item.id}
                          style={[
                            styles.carePlanRow,
                            idx > 0 ? styles.rowDivider : null,
                          ]}
                        >
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.carePlanTitle}>{item.title}</Text>
                            {item.done_today && item.completed_by ? (
                              <Text style={styles.completedByText}>
                                Completed by {item.completed_by}
                              </Text>
                            ) : null}
                          </View>
                          <View
                            style={[
                              styles.statusPill,
                              item.done_today
                                ? { backgroundColor: "#E6F4EC" }
                                : { backgroundColor: "#F0ECFF" },
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusPillText,
                                item.done_today
                                  ? { color: "#1B6E3C" }
                                  : { color: "#4520B8" },
                              ]}
                            >
                              {item.done_today ? "Done" : "Pending"}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: 16,
    gap: 14,
  },
  patientCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 12,
    shadowColor: "#1E1636",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  patientTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  avatarCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "#4520B8",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  eyebrowPurple: {
    fontSize: 14,
    fontWeight: "800",
    color: "#6D42E8",
    letterSpacing: 0.5,
  },
  patientName: {
    fontSize: 20,
    fontWeight: "800",
    color: theme.colors.textPrimary,
    marginTop: 2,
  },
  patientMeta: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  careCircleBar: {
    backgroundColor: "#F3F0FF",
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  careCircleLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: "#4520B8",
  },
  careCircleMembers: {
    fontSize: 14,
    fontWeight: "600",
    color: "#4520B8",
    flexShrink: 1,
    textAlign: "right",
  },
  alertCard: {
    backgroundColor: "#FCEAEA",
    borderColor: "#F5C2C7",
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 8,
  },
  alertEyebrow: {
    fontSize: 14,
    fontWeight: "800",
    color: "#B42332",
    letterSpacing: 0.4,
  },
  alertTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
    lineHeight: 24,
  },
  alertSubtitle: {
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  alertActionsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  callBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: "#A6261E",
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  callBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  msgBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#F5C2C7",
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  msgBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#A6261E",
  },
  showAllAlertsBtn: {
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#F5C2C7",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    marginTop: 2,
  },
  showAllAlertsText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#A6261E",
  },
  expandedAlertsList: {
    marginTop: 4,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#F5C2C7",
    padding: 12,
    gap: 8,
  },
  expandedAlertRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  expandedAlertTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.textPrimary,
    flex: 1,
  },
  expandedAlertDate: {
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  goodCard: {
    backgroundColor: "#E6F4EC",
    borderColor: "#B7E1C7",
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  goodTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#1B6E3C",
  },
  goodSub: {
    fontSize: 14,
    color: "#1B6E3C",
    marginTop: 2,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 12,
    shadowColor: "#1E1636",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 2,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  cardTitleMeta: {
    fontSize: 14,
    fontWeight: "500",
    color: theme.colors.textSecondary,
  },
  mutedBody: {
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  glanceRow: {
    flexDirection: "row",
    gap: 10,
  },
  glanceTile: {
    flex: 1,
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  glanceNumber: {
    fontSize: 22,
    fontWeight: "800",
  },
  glanceLabel: {
    fontSize: 14,
    fontWeight: "600",
  },
  missedListWrap: {
    borderTopWidth: 1,
    borderTopColor: "#EFEBF8",
    paddingTop: 10,
    gap: 10,
  },
  missedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  missedMedTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  missedMedSub: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  missedPill: {
    backgroundColor: "#FCEAEA",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  missedPillText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#B42332",
  },
  visitDateText: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  visitSubText: {
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  progressRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 4,
  },
  progressStep: {
    flex: 1,
    alignItems: "center",
    gap: 6,
  },
  progressBar: {
    width: "100%",
    height: 7,
    borderRadius: 999,
  },
  progressLabel: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    textAlign: "center",
  },
  reportPendingNote: {
    fontSize: 14,
    fontWeight: "700",
    color: "#8A5A00",
  },
  timelineList: {
    gap: 0,
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 10,
  },
  timelineLabel: {
    fontSize: 15,
    fontWeight: "500",
    color: theme.colors.textPrimary,
    flex: 1,
  },
  timelineTime: {
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: "#EFEBF8",
  },
  viewMoreBtn: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  viewMoreText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#6D42E8",
  },
  readingsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  readingTile: {
    width: "48%",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E4DDF8",
    padding: 12,
    gap: 4,
  },
  readingLabel: {
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  readingValue: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  carePlanList: {
    gap: 0,
  },
  carePlanRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 10,
  },
  carePlanTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: theme.colors.textPrimary,
  },
  completedByText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#1B6E3C",
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 14,
    fontWeight: "700",
  },
});
