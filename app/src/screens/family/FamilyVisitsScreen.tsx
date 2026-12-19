import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  PhoneCall,
  Shield,
  Stethoscope,
} from "lucide-react-native";
import {
  acceptVisit,
  fetchFamilyMe,
  fetchVisits,
  proposeVisitTime,
  Visit,
} from "../../api";
import { FamilyHeader } from "../../components/FamilyHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { styles as sharedStyles } from "../../styles";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

function parseVisitDateTime(visitDate: string, visitTime: string): Date | null {
  const datePart = (visitDate || "").slice(0, 10);
  const mDate = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!mDate) return null;
  const year = Number(mDate[1]);
  const month = Number(mDate[2]) - 1;
  const day = Number(mDate[3]);

  let hour = 23;
  let minute = 59;
  const t = (visitTime || "").trim();
  const m12 = t.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  const m24 = t.match(/^(\d{1,2}):(\d{2})$/);
  if (m12) {
    hour = Number(m12[1]);
    minute = Number(m12[2]);
    const ap = m12[3].toUpperCase();
    if (ap === "PM" && hour < 12) hour += 12;
    if (ap === "AM" && hour === 12) hour = 0;
  } else if (m24) {
    hour = Number(m24[1]);
    minute = Number(m24[2]);
  }
  return new Date(year, month, day, hour, minute, 0, 0);
}

function isVisitPastDue(v: Visit, now: Date): boolean {
  const dt = parseVisitDateTime(v.visit_date, v.visit_time);
  if (!dt) return false;
  // Consider past due once scheduled start + 60 min has elapsed
  return now.getTime() > dt.getTime() + 60 * 60 * 1000;
}

function getDateBlockParts(visitDate: string): { weekday: string; day: string; month: string; fullWeekday: string; dayMonth: string } {
  const datePart = (visitDate || "").slice(0, 10);
  const m = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    return { weekday: "", day: datePart, month: "", fullWeekday: "", dayMonth: datePart };
  }
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return {
    weekday: d.toLocaleDateString("en-GB", { weekday: "short" }),
    day: String(d.getDate()),
    month: d.toLocaleDateString("en-GB", { month: "short" }),
    fullWeekday: d.toLocaleDateString("en-GB", { weekday: "long" }),
    dayMonth: `${d.getDate()} ${d.toLocaleDateString("en-GB", { month: "short" })}`,
  };
}

function formatNurseLabel(name?: string | null): string {
  const clean = (name || "").trim();
  if (!clean) return "Nurse being assigned";
  return clean.toLowerCase().startsWith("nurse ") ? clean : `Nurse ${clean}`;
}

function formatClock(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function getVisitProgress(v: Visit) {
  const st = (v.status || "").toUpperCase();
  const reportDone = st === "COMPLETED";
  const visitDone = reportDone || Boolean(v.finished_at);
  const arrived = visitDone || Boolean(v.arrived_at) || Boolean(v.in_progress);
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

export default function FamilyVisitsScreen({
  token,
  topInset,
  unreadCount = 0,
  onOpenNotifications,
  onOpenStore,
  onOpenAdminChat,
  onLogout,
  onSelectReport,
}: {
  token: string;
  topInset?: number;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  onOpenStore?: () => void;
  onOpenAdminChat?: () => void;
  onLogout?: () => void;
  onSelectReport?: (v: Visit) => void;
}) {
  const [patientName, setPatientName] = useState("");
  const [canViewVisits, setCanViewVisits] = useState(true);
  const [canViewReports, setCanViewReports] = useState(false);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [proposeTarget, setProposeTarget] = useState<Visit | null>(null);
  const [propDate, setPropDate] = useState("");
  const [propTime, setPropTime] = useState("");
  const [propReason, setPropReason] = useState("");
  const [propBusy, setPropBusy] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const me = await fetchFamilyMe(token);
        setPatientName(me.patient_name);
        const allowVisits = Boolean(me.can_view_visits);
        setCanViewVisits(allowVisits);
        setCanViewReports(Boolean(me.can_view_reports));
        if (allowVisits) {
          setVisits(await fetchVisits(token));
        } else {
          setVisits([]);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load visits");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") load(true);
    });
    return () => sub.remove();
  }, [load]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2500);
  }

  async function handleAccept(v: Visit) {
    if (busyId !== null) return;
    setBusyId(v.id);
    setError("");
    try {
      const updated = await acceptVisit(token, v.id, v.proposal_version ?? 0);
      setVisits((prev) => prev.map((item) => (item.id === v.id ? updated : item)));
      showToast(updated.accepted_by_name ? `Accepted by ${updated.accepted_by_name}` : "Visit accepted");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not accept visit");
      await load(true);
    } finally {
      setBusyId(null);
    }
  }

  function openProposeModal(v: Visit) {
    setProposeTarget(v);
    setPropDate(v.visit_date.slice(0, 10));
    setPropTime(v.visit_time);
    setPropReason("");
  }

  async function submitProposal() {
    if (!proposeTarget || propBusy) return;
    if (!propDate.trim() || !propTime.trim() || !propReason.trim()) {
      setError("Please enter date, time, and reason.");
      return;
    }
    setPropBusy(true);
    setError("");
    try {
      const updated = await proposeVisitTime(
        token,
        proposeTarget.id,
        propDate.trim(),
        propTime.trim(),
        propReason.trim()
      );
      setVisits((prev) => prev.map((item) => (item.id === proposeTarget.id ? updated : item)));
      setProposeTarget(null);
      showToast("New time proposed");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not propose new time");
    } finally {
      setPropBusy(false);
    }
  }

  function handleCallNurse(v: Visit) {
    const phone = (v.nurse_phone || "").trim();
    if (!phone) return;
    Linking.openURL(`tel:${phone}`).catch(() => {});
  }

  const { nextVisit, needsAction, pastVisits } = useMemo(() => {
    const now = new Date();
    const upcoming: Visit[] = [];
    const actionList: { visit: Visit; kind: "report_pending" | "not_completed" }[] = [];
    const completed: Visit[] = [];

    for (const v of visits) {
      const st = (v.status || "").toUpperCase();
      if (st === "CANCELLED") continue;
      if (st === "COMPLETED") {
        completed.push(v);
        continue;
      }
      if (v.finished_at) {
        actionList.push({ visit: v, kind: "report_pending" });
        continue;
      }
      if (isVisitPastDue(v, now)) {
        actionList.push({ visit: v, kind: "not_completed" });
        continue;
      }
      upcoming.push(v);
    }

    // Next visit: earliest upcoming
    upcoming.sort((a, b) => a.visit_date.localeCompare(b.visit_date) || a.id - b.id);
    // Needs action & Past visits: newest first
    actionList.sort((a, b) => b.visit.visit_date.localeCompare(a.visit.visit_date) || b.visit.id - a.visit.id);
    completed.sort((a, b) => b.visit_date.localeCompare(a.visit_date) || b.id - a.id);

    return {
      nextVisit: upcoming[0] || null,
      needsAction: actionList,
      pastVisits: completed,
    };
  }, [visits]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FamilyHeader
        topInset={topInset}
        unreadCount={unreadCount}
        patientFirstName={(patientName || "Patient").split(" ")[0]}
        onOpenNotifications={onOpenNotifications}
        onOpenStore={onOpenStore}
        onOpenAdminChat={onOpenAdminChat}
        onLogout={onLogout}
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
        {toast ? (
          <View style={styles.toastBox}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={3} />
        ) : !canViewVisits ? (
          <EmptyState
            icon={<Shield size={24} color={theme.colors.primary} />}
            title="Visits are hidden"
            description={`${patientName || "The patient"} has turned off "Visits and nurse" access.`}
          />
        ) : visits.length === 0 ? (
          <EmptyState
            icon={<Calendar size={24} color={theme.colors.primary} />}
            title="No visits yet"
            description="Scheduled visits will appear here."
          />
        ) : (
          <>
            {/* QUICK SUMMARY CHIPS */}
            <View style={styles.summaryRow}>
              <View style={[styles.summaryChip, { backgroundColor: "#F0ECFF", borderColor: "#DDD3FF" }]}>
                <Text style={[styles.summaryCount, { color: "#4520B8" }]}>
                  {nextVisit ? 1 : 0}
                </Text>
                <Text style={[styles.summaryLabel, { color: "#4520B8" }]}>Upcoming</Text>
              </View>
              <View style={[styles.summaryChip, { backgroundColor: "#FEF3C7", borderColor: "#FDE68A" }]}>
                <Text style={[styles.summaryCount, { color: "#9A5B00" }]}>
                  {needsAction.length}
                </Text>
                <Text style={[styles.summaryLabel, { color: "#9A5B00" }]}>Needs action</Text>
              </View>
              <View style={[styles.summaryChip, { backgroundColor: "#E6F4EC", borderColor: "#B7E1C7" }]}>
                <Text style={[styles.summaryCount, { color: "#1B6E3C" }]}>
                  {pastVisits.length}
                </Text>
                <Text style={[styles.summaryLabel, { color: "#1B6E3C" }]}>Completed</Text>
              </View>
            </View>

            {/* 1. NEXT VISIT */}
            {nextVisit ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <CalendarClock size={15} color="#4520B8" strokeWidth={2.4} />
                  <Text style={[styles.sectionEyebrow, { color: "#4520B8" }]}>NEXT VISIT</Text>
                </View>
                <View style={styles.nextCard}>
                  {(() => {
                    const dp = getDateBlockParts(nextVisit.visit_date);
                    const st = (nextVisit.status || "").toUpperCase();
                    const isProposal = st === "PROPOSED" && !nextVisit.patient_accepted;
                    const isLocked = st === "UNASSIGNED";
                    const canAcceptOrPropose = !isLocked && !nextVisit.patient_accepted;
                    const steps = getVisitProgress(nextVisit);

                    return (
                      <>
                        <Text style={styles.nextWeekday}>{dp.fullWeekday}</Text>
                        <Text style={styles.nextDateTitle}>
                          {dp.dayMonth} · {nextVisit.visit_time}
                        </Text>
                        <Text style={styles.nextSub}>
                          {formatNurseLabel(nextVisit.nurse_name)}
                          {nextVisit.accepted_by_name
                            ? ` · Accepted by ${nextVisit.accepted_by_name}`
                            : ""}
                        </Text>

                        {/* 4-step progress line (omitting "On the way" as nurse app has no such status) */}
                        <View style={styles.progressRow}>
                          {steps.map((step) => (
                            <View key={step.key} style={styles.progressStep}>
                              <View
                                style={[
                                  styles.progressBar,
                                  {
                                    backgroundColor: step.active
                                      ? "#22C55E"
                                      : "rgba(255,255,255,0.28)",
                                  },
                                ]}
                              />
                              <Text style={styles.progressLabel} numberOfLines={1}>
                                {step.label}
                              </Text>
                            </View>
                          ))}
                        </View>

                        {/* Proposed new time banner */}
                        {isProposal ? (
                          <View style={styles.proposalBanner}>
                            <Text style={styles.proposalTitle}>New time proposed</Text>
                            {nextVisit.previous_visit_date || nextVisit.previous_visit_time ? (
                              <Text style={styles.proposalMeta}>
                                Previous:{" "}
                                {formatFriendlyDate(
                                  nextVisit.previous_visit_date || nextVisit.visit_date,
                                  "en"
                                )}{" "}
                                · {nextVisit.previous_visit_time || nextVisit.visit_time}
                              </Text>
                            ) : null}
                            <Text style={styles.proposalMetaStrong}>
                              Proposed: {formatFriendlyDate(nextVisit.visit_date, "en")} ·{" "}
                              {nextVisit.visit_time}
                            </Text>
                            {nextVisit.change_reason ? (
                              <Text style={styles.proposalMeta}>
                                Reason: {nextVisit.change_reason}
                              </Text>
                            ) : null}
                          </View>
                        ) : null}

                        {/* Action buttons */}
                        {canAcceptOrPropose ? (
                          <View style={styles.nextActionsRow}>
                            <TouchableOpacity
                              onPress={() => handleAccept(nextVisit)}
                              disabled={busyId === nextVisit.id}
                              style={styles.nextPrimaryBtn}
                            >
                              {busyId === nextVisit.id ? (
                                <ActivityIndicator size="small" color="#4520B8" />
                              ) : (
                                <>
                                  <Check size={17} color="#4520B8" strokeWidth={2.6} />
                                  <Text style={styles.nextPrimaryBtnText}>Accept</Text>
                                </>
                              )}
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => openProposeModal(nextVisit)}
                              style={styles.nextSecondaryBtn}
                            >
                              <Clock size={16} color="#FFFFFF" strokeWidth={2.3} />
                              <Text style={styles.nextSecondaryBtnText}>New time</Text>
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <View style={styles.nextActionsRow}>
                            {nextVisit.nurse_phone ? (
                              <TouchableOpacity
                                onPress={() => handleCallNurse(nextVisit)}
                                style={styles.nextPrimaryBtn}
                              >
                                <PhoneCall size={16} color="#4520B8" strokeWidth={2.4} />
                                <Text style={styles.nextPrimaryBtnText}>Call nurse</Text>
                              </TouchableOpacity>
                            ) : null}
                            {!isLocked ? (
                              <TouchableOpacity
                                onPress={() => openProposeModal(nextVisit)}
                                style={styles.nextSecondaryBtn}
                              >
                                <Clock size={16} color="#FFFFFF" strokeWidth={2.3} />
                                <Text style={styles.nextSecondaryBtnText}>New time</Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        )}
                      </>
                    );
                  })()}
                </View>
              </View>
            ) : null}

            {/* 2. NEEDS ACTION */}
            {needsAction.length > 0 ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <AlertCircle size={15} color="#B45309" strokeWidth={2.4} />
                  <Text style={[styles.sectionEyebrow, { color: "#B45309" }]}>
                    NEEDS ACTION · {needsAction.length}
                  </Text>
                </View>
                {needsAction.map(({ visit: v, kind }) => {
                  const dp = getDateBlockParts(v.visit_date);
                  const isReportPending = kind === "report_pending";
                  const stripeColor = isReportPending ? "#D97706" : "#B42332";
                  const dateBg = isReportPending ? "#FEF3C7" : "#FCEAEA";
                  const dateMain = isReportPending ? "#9A5B00" : "#B42332";
                  const dateSub = isReportPending ? "#B45309" : "#C53030";
                  const pillBg = isReportPending ? "#FEF3C7" : "#FCEAEA";
                  const pillBorder = isReportPending ? "#FCD34D" : "#F5C2C7";
                  const pillColor = isReportPending ? "#9A5B00" : "#B42332";
                  const pillLabel = isReportPending ? "Report pending" : "Not completed";
                  const finishedClock = formatClock(v.finished_at);
                  const detailText = isReportPending
                    ? finishedClock
                      ? `Visit done ${finishedClock}. Report pending — waiting for the nurse.`
                      : "Report pending — waiting for the nurse."
                    : "This visit time has passed. Contact the nurse.";

                  return (
                    <View key={v.id} style={styles.visitCard}>
                      <View style={[styles.leftStripe, { backgroundColor: stripeColor }]} />
                      <View style={styles.visitCardInner}>
                        <View style={styles.visitTopRow}>
                          <View style={[styles.dateBlock, { backgroundColor: dateBg }]}>
                            <Text style={[styles.dateWeekday, { color: dateSub }]}>{dp.weekday}</Text>
                            <Text style={[styles.dateDay, { color: dateMain }]}>{dp.day}</Text>
                            <Text style={[styles.dateMonth, { color: dateSub }]}>{dp.month}</Text>
                          </View>

                          <View style={styles.visitInfoCol}>
                            <View style={styles.visitHeaderLine}>
                              <Text style={styles.visitTimeText}>{v.visit_time}</Text>
                              <View
                                style={[
                                  styles.statusPill,
                                  { backgroundColor: pillBg, borderColor: pillBorder },
                                ]}
                              >
                                {isReportPending ? (
                                  <Clock size={12} color={pillColor} strokeWidth={2.4} />
                                ) : (
                                  <AlertCircle size={12} color={pillColor} strokeWidth={2.4} />
                                )}
                                <Text style={[styles.statusPillText, { color: pillColor }]}>
                                  {pillLabel}
                                </Text>
                              </View>
                            </View>
                            <View style={styles.nurseLine}>
                              <Stethoscope size={14} color={theme.colors.textSecondary} />
                              <Text style={styles.visitNurseText}>
                                {formatNurseLabel(v.nurse_name)}
                              </Text>
                            </View>
                            <Text style={styles.visitNoteText}>{detailText}</Text>

                            {v.nurse_phone ? (
                              <TouchableOpacity
                                onPress={() => handleCallNurse(v)}
                                accessibilityRole="button"
                                style={[
                                  styles.inlineCallBtn,
                                  {
                                    backgroundColor: isReportPending ? "#FFF8E1" : "#FCEAEA",
                                    borderColor: isReportPending ? "#FCD34D" : "#F5C2C7",
                                  },
                                ]}
                              >
                                <PhoneCall size={14} color={pillColor} strokeWidth={2.4} />
                                <Text style={[styles.inlineCallBtnText, { color: pillColor }]}>
                                  Call nurse
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* 3. PAST VISITS */}
            {pastVisits.length > 0 ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <CheckCircle2 size={15} color="#1B6E3C" strokeWidth={2.4} />
                  <Text style={[styles.sectionEyebrow, { color: "#1B6E3C" }]}>
                    PAST VISITS · {pastVisits.length}
                  </Text>
                </View>
                {pastVisits.map((v) => {
                  const dp = getDateBlockParts(v.visit_date);
                  return (
                    <View key={v.id} style={styles.visitCard}>
                      <View style={[styles.leftStripe, { backgroundColor: "#1B6E3C" }]} />
                      <View style={styles.visitCardInner}>
                        <View style={styles.visitTopRow}>
                          <View style={[styles.dateBlock, { backgroundColor: "#E6F4EC" }]}>
                            <Text style={[styles.dateWeekday, { color: "#1B6E3C" }]}>{dp.weekday}</Text>
                            <Text style={[styles.dateDay, { color: "#14532D" }]}>{dp.day}</Text>
                            <Text style={[styles.dateMonth, { color: "#1B6E3C" }]}>{dp.month}</Text>
                          </View>

                          <View style={styles.visitInfoCol}>
                            <View style={styles.visitHeaderLine}>
                              <Text style={styles.visitTimeText}>{v.visit_time}</Text>
                              <View
                                style={[
                                  styles.statusPill,
                                  { backgroundColor: "#E6F4EC", borderColor: "#B7E1C7" },
                                ]}
                              >
                                <CheckCircle2 size={12} color="#1B6E3C" strokeWidth={2.4} />
                                <Text style={[styles.statusPillText, { color: "#1B6E3C" }]}>
                                  Completed
                                </Text>
                              </View>
                            </View>
                            <View style={styles.nurseLine}>
                              <Stethoscope size={14} color={theme.colors.textSecondary} />
                              <Text style={styles.visitNurseText}>
                                {formatNurseLabel(v.nurse_name)}
                              </Text>
                            </View>

                            {canViewReports && onSelectReport ? (
                              <TouchableOpacity
                                onPress={() => onSelectReport(v)}
                                accessibilityRole="button"
                                style={styles.viewReportBtn}
                              >
                                <FileText size={16} color="#4520B8" strokeWidth={2.3} />
                                <Text style={styles.viewReportBtnText}>View report</Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Propose New Time Modal */}
      <Modal visible={Boolean(proposeTarget)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Choose another time</Text>
            <Text style={sharedStyles.label}>Date (YYYY-MM-DD)</Text>
            <TextInput
              style={sharedStyles.input}
              value={propDate}
              onChangeText={setPropDate}
              placeholder="2026-12-20"
            />
            <Text style={sharedStyles.label}>Time (e.g. 11:00 AM)</Text>
            <TextInput
              style={sharedStyles.input}
              value={propTime}
              onChangeText={setPropTime}
              placeholder="11:00 AM"
            />
            <Text style={sharedStyles.label}>Reason</Text>
            <TextInput
              style={sharedStyles.input}
              value={propReason}
              onChangeText={setPropReason}
              placeholder="Why do you need another time?"
            />
            <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
              <TouchableOpacity
                onPress={() => setProposeTarget(null)}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitProposal}
                disabled={propBusy}
                style={styles.modalSubmitBtn}
              >
                {propBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>Send</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  toastBox: {
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.successBorder,
    borderWidth: 1,
    borderRadius: theme.radii.md,
    padding: 12,
  },
  toastText: {
    fontSize: 14,
    color: theme.colors.successText,
    fontWeight: "700",
  },
  sectionBlock: {
    gap: 10,
  },
  sectionEyebrow: {
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  nextCard: {
    backgroundColor: "#4520B8",
    borderRadius: 22,
    padding: 18,
    gap: 8,
  },
  nextWeekday: {
    fontSize: 15,
    fontWeight: "600",
    color: "rgba(255,255,255,0.88)",
  },
  nextDateTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  nextSub: {
    fontSize: 14.5,
    color: "rgba(255,255,255,0.92)",
  },
  progressRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
    marginBottom: 4,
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
    fontWeight: "600",
    color: "#FFFFFF",
    textAlign: "center",
  },
  proposalBanner: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 14,
    padding: 12,
    gap: 4,
    marginTop: 4,
  },
  proposalTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#FFE7A8",
  },
  proposalMeta: {
    fontSize: 14,
    color: "rgba(255,255,255,0.9)",
  },
  proposalMetaStrong: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  nextActionsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 6,
  },
  summaryRow: {
    flexDirection: "row",
    gap: 10,
  },
  summaryChip: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  summaryCount: {
    fontSize: 20,
    fontWeight: "800",
    lineHeight: 24,
  },
  summaryLabel: {
    fontSize: 12.5,
    fontWeight: "700",
    marginTop: 1,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 2,
  },
  nextPrimaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  nextPrimaryBtnText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#4520B8",
  },
  nextSecondaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.45)",
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  nextSecondaryBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  visitCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: "hidden",
    flexDirection: "row",
    shadowColor: "#1E1636",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  leftStripe: {
    width: 6,
  },
  visitCardInner: {
    flex: 1,
    padding: 14,
  },
  visitTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  dateBlock: {
    width: 58,
    backgroundColor: "#F3F0FF",
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  dateWeekday: {
    fontSize: 13,
    fontWeight: "700",
    color: "#6D42E8",
  },
  dateDay: {
    fontSize: 22,
    fontWeight: "800",
    color: "#4520B8",
    lineHeight: 26,
  },
  dateMonth: {
    fontSize: 13,
    fontWeight: "700",
    color: "#6D42E8",
  },
  visitInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  visitHeaderLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  visitTimeText: {
    fontSize: 17,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  nurseLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  visitNurseText: {
    fontSize: 14.5,
    fontWeight: "600",
    color: theme.colors.textSecondary,
  },
  visitNoteText: {
    fontSize: 13.5,
    color: theme.colors.textSecondary,
    lineHeight: 19,
    marginTop: 2,
  },
  inlineCallBtn: {
    marginTop: 8,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  inlineCallBtnText: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  viewReportBtn: {
    marginTop: 8,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: "#EAE4FF",
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  viewReportBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#4520B8",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  modalCancelBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  modalCancelText: {
    fontSize: 15,
    fontWeight: "700",
    color: theme.colors.textSecondary,
  },
  modalSubmitBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: theme.colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  modalSubmitText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
