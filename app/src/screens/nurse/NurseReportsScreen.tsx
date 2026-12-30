import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ClipboardList, Search, WifiOff } from "lucide-react-native";
import {
  editStaffCareReport,
  ExtraTestItem,
  fetchNurseExtraTests,
  fetchNursePatients,
  fetchNurseReports,
  fetchNurseVisits,
  fetchStaffCareJobs,
  NurseReportItem,
  NurseVisit,
  sendNurseDraftWarning,
  StaffCareJob,
} from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { getInitials } from "../../components/nurse/NurseSyncPill";
import { NurseTopBar } from "../../components/nurse/NurseTopBar";
import { AppLang } from "../../i18n";
import {
  listAllVisitDrafts,
  useNurseConnectivity,
  VisitDraftData,
} from "../../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate, formatFriendlyDateTime } from "../../utils/dateFormat";
import {
  getActiveNursePatientIds,
  wipeInactivePatientCaches,
} from "../../utils/nurseAccess";
import {
  buildUnifiedNurseReports,
  ReportLifecycleStatus,
  UnifiedNurseReportEntry,
} from "../../utils/nurseReportsHelper";

function getLocalTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function NurseReportsScreen({
  token,
  lang = "en",
  unreadNotifs = 0,
  onOpenForm,
  onViewReport,
  onOpenNotifications,
}: {
  token: string;
  lang?: AppLang;
  unreadNotifs?: number;
  onOpenForm: (visit: NurseVisit) => void;
  onViewReport: (visit: NurseVisit) => void;
  onEditReport?: (visit: NurseVisit) => void;
  onOpenNotifications?: () => void;
}) {
  const { isOnline } = useNurseConnectivity();
  const [segment, setSegment] = useState<ReportLifecycleStatus>("not_started");
  const [searchQuery, setSearchQuery] = useState("");
  const [toFill, setToFill] = useState<NurseReportItem[]>([]);
  const [submitted, setSubmitted] = useState<NurseReportItem[]>([]);
  const [drafts, setDrafts] = useState<VisitDraftData[]>([]);
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [doneCareJobs, setDoneCareJobs] = useState<StaffCareJob[]>([]);
  const [editCareJob, setEditCareJob] = useState<StaffCareJob | null>(null);
  const [editStay, setEditStay] = useState("");
  const [editHealth, setEditHealth] = useState("");
  const [editFeedback, setEditFeedback] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [awaitingVisitIds, setAwaitingVisitIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [tf, sub, allVisits, localDrafts, awaitList, nursePatients, doneJobs] =
          await Promise.all([
            fetchNurseReports(token, "to_fill"),
            fetchNurseReports(token, "submitted"),
            fetchNurseVisits(token),
            listAllVisitDrafts(),
            fetchNurseExtraTests(token, "awaiting").catch(() => [] as ExtraTestItem[]),
            fetchNursePatients(token).catch(() => []),
            fetchStaffCareJobs(token, "done").catch(() => [] as StaffCareJob[]),
          ]);

        // 3-hour pre-removal warning for unsubmitted drafts when a patient's 24h window is closing
        const nowMs = Date.now();
        for (const p of nursePatients) {
          if (!p.access_ends_at) continue;
          const endMs = new Date(p.access_ends_at).getTime();
          const threeHoursMs = 3 * 60 * 60 * 1000;
          if (endMs > nowMs && endMs - nowMs <= threeHoursMs) {
            const pDrafts = localDrafts.filter((d) => d.patientId === p.id);
            for (const d of pDrafts) {
              const warnedKey = `vq_draft_warned_${d.patientId}_${d.visitId}`;
              const already = await AsyncStorage.getItem(warnedKey);
              if (!already) {
                const deadlineLabel = new Date(endMs).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                });
                await sendNurseDraftWarning(token, d.patientId, d.visitId, deadlineLabel).catch(() => {});
                await AsyncStorage.setItem(warnedKey, "1");
              }
            }
          }
        }

        await wipeInactivePatientCaches(getActiveNursePatientIds(allVisits));
        const refreshedDrafts = await listAllVisitDrafts();

        const awaitingSet = new Set<number>();
        for (const et of awaitList) {
          if (et.visit_id) awaitingSet.add(et.visit_id);
        }

        setToFill(tf);
        setSubmitted(sub);
        setVisits(allVisits);
        setDoneCareJobs(doneJobs.filter((j) => j.stage === "completed"));
        setDrafts(refreshedDrafts);
        setAwaitingVisitIds(awaitingSet);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load reports");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const unifiedAll = useMemo(
    () =>
      buildUnifiedNurseReports({
        toFill,
        submitted,
        drafts,
        visits,
        awaitingVisitIds,
      }),
    [toFill, submitted, drafts, visits, awaitingVisitIds]
  );

  const counts = useMemo(() => {
    let not_started = 0;
    let draft = 0;
    let submittedCnt = 0;
    for (const item of unifiedAll) {
      if (item.status === "not_started") not_started += 1;
      else if (item.status === "draft") draft += 1;
      else if (item.status === "submitted") submittedCnt += 1;
    }
    return { not_started, draft, submitted: submittedCnt };
  }, [unifiedAll]);

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedAll.filter((item) => {
      if (item.status !== segment) return false;
      if (!q) return true;
      return item.patientName.toLowerCase().includes(q);
    });
  }, [unifiedAll, segment, searchQuery]);

  const todayIso = getLocalTodayIso();

  function makeVisitObj(entry: UnifiedNurseReportEntry): NurseVisit {
    return (
      entry.visit || {
        id: entry.visitId,
        patient_id: entry.patientId,
        patient_name: entry.patientName,
        nurse_name: "",
        visit_date: entry.visitDate,
        visit_time: entry.visitTime,
        status: entry.visitStatus || "CONFIRMED",
        nurse_accepted: true,
        patient_accepted: true,
        change_reason: "",
        template_names: entry.templateNames,
      }
    );
  }

  const hintText =
    segment === "not_started"
      ? "Only visits with no report started are here. When you save a draft, the visit moves to Drafts."
      : segment === "draft"
      ? "Saved but not sent. When you submit a draft, it leaves this list and appears under Submitted."
      : "If an extra test is still waiting for its result, the card shows a yellow “Result awaited” tag.";

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseTopBar
        lang={lang}
        unreadNotifs={unreadNotifs}
        onOpenNotifications={onOpenNotifications}
      />

      <ScrollView
        style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {!isOnline ? (
          <View
            style={{
              backgroundColor: "#FEF3C7",
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 8,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginBottom: 12,
            }}
          >
            <WifiOff size={15} color="#92400E" />
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#92400E" }}>
              Offline · drafts saved on this phone
            </Text>
          </View>
        ) : null}

        <Text
          style={{
            fontSize: 25,
            fontFamily: getNurseFont(lang, "extrabold"),
            fontWeight: "800",
            color: nurseTheme.colors.ink,
            marginBottom: 12,
          }}
        >
          Reports
        </Text>

        {/* Search patient name */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            paddingHorizontal: 14,
            minHeight: 48,
            marginBottom: 12,
            gap: 10,
          }}
        >
          <Search size={18} color={nurseTheme.colors.muted} strokeWidth={2.2} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search patient name"
            placeholderTextColor={nurseTheme.colors.muted}
            style={{
              flex: 1,
              fontSize: 15.5,
              fontFamily: getNurseFont(lang, "regular"),
              color: nurseTheme.colors.ink,
              paddingVertical: 10,
            }}
          />
        </View>

        {/* 3-Tab Segmented Control */}
        <View
          style={{
            flexDirection: "row",
            backgroundColor: "#EDE7FF",
            borderRadius: 16,
            padding: 4,
            marginBottom: 10,
            gap: 4,
          }}
        >
          {(
            [
              { key: "not_started", label: `To fill ${counts.not_started}` },
              { key: "draft", label: `Drafts ${counts.draft}` },
              { key: "submitted", label: `Submitted ${counts.submitted}` },
            ] as { key: ReportLifecycleStatus; label: string }[]
          ).map((tab) => {
            const active = segment === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setSegment(tab.key)}
                style={{
                  flex: 1,
                  minHeight: 40,
                  borderRadius: 12,
                  backgroundColor: active ? "#FFFFFF" : "transparent",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingHorizontal: 6,
                  ...(active ? nurseTheme.shadow.card : {}),
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: 13.5,
                    fontFamily: getNurseFont(lang, active ? "bold" : "semibold"),
                    fontWeight: active ? "700" : "600",
                    color: active ? "#5B33D6" : nurseTheme.colors.ink,
                  }}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text
          style={{
            fontSize: 12.5,
            color: nurseTheme.colors.muted,
            lineHeight: 18,
            marginBottom: 14,
          }}
        >
          {hintText}
        </Text>

        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : visibleEntries.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={26} color={nurseTheme.colors.primary} />}
            title={
              segment === "not_started"
                ? "No reports to fill"
                : segment === "draft"
                ? "No saved drafts"
                : "No submitted reports"
            }
            description={
              segment === "not_started"
                ? "Visits needing a report will appear here."
                : segment === "draft"
                ? "Started reports saved on this phone appear here."
                : "Submitted reports appear here for 24 hours after all visits complete."
            }
          />
        ) : (
          <View style={{ gap: 12 }}>
            {visibleEntries.map((entry) => {
              const isToday = entry.visitDate === todayIso;
              const avatarBg =
                entry.status === "submitted"
                  ? "#E6F6EC"
                  : entry.status === "draft"
                  ? "#FEF3C7"
                  : "#EDE7FF";
              const avatarText =
                entry.status === "submitted"
                  ? "#14693A"
                  : entry.status === "draft"
                  ? "#92400E"
                  : "#5B33D6";

              const statusTagBg =
                entry.status === "submitted"
                  ? "#E6F6EC"
                  : entry.status === "draft"
                  ? "#EDE7FF"
                  : "#E6F6EC";
              const statusTagText =
                entry.status === "submitted"
                  ? "#14693A"
                  : entry.status === "draft"
                  ? "#5B33D6"
                  : "#14693A";
              const statusTagLabel =
                entry.status === "submitted"
                  ? "Done"
                  : entry.status === "draft"
                  ? "Draft"
                  : isToday
                  ? "Today"
                  : "Confirmed";

              const stepNum = entry.draftStep ?? 2;

              return (
                <View
                  key={entry.visitId}
                  style={{
                    backgroundColor: "#FFFFFF",
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    padding: 16,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  {/* Top Row: Avatar, Name & Subtitle, Status Tag */}
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <View
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: 23,
                        backgroundColor: avatarBg,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 15, fontWeight: "800", color: avatarText }}>
                        {getInitials(entry.patientName)}
                      </Text>
                    </View>

                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 16.5,
                          fontWeight: "800",
                          color: nurseTheme.colors.ink,
                        }}
                      >
                        {entry.patientName}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 13,
                          color: nurseTheme.colors.muted,
                          marginTop: 2,
                        }}
                      >
                        {entry.status === "submitted"
                          ? `Visit ${entry.visitNumber} of ${entry.totalVisits} · ${formatFriendlyDate(
                              entry.visitDate,
                              lang
                            )} · ${entry.visitTime}`
                          : `${formatFriendlyDateTime(entry.visitDate, entry.visitTime, lang)}${
                              entry.status === "not_started" && isToday ? " · Today" : ""
                            }`}
                      </Text>
                    </View>

                    <View
                      style={{
                        backgroundColor: statusTagBg,
                        borderRadius: 999,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "700", color: statusTagText }}>
                        {statusTagLabel}
                      </Text>
                    </View>
                  </View>

                  {/* Condition tags + Result awaited tag */}
                  {entry.templateNames.length > 0 || entry.extraTestsAwaiting > 0 ? (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                      {entry.status !== "submitted" &&
                        entry.templateNames.map((t) => (
                          <View
                            key={t}
                            style={{
                              backgroundColor: "#EDE7FF",
                              borderRadius: 999,
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                            }}
                          >
                            <Text style={{ fontSize: 12, fontWeight: "700", color: "#5B33D6" }}>
                              {t}
                            </Text>
                          </View>
                        ))}
                      {entry.extraTestsAwaiting > 0 ? (
                        <View
                          style={{
                            backgroundColor: "#FEF3C7",
                            borderRadius: 999,
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: "700", color: "#92400E" }}>
                            Result awaited
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {/* Drafts: Step progress bar */}
                  {entry.status === "draft" ? (
                    <View style={{ marginTop: 12 }}>
                      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: nurseTheme.colors.ink }}>
                          Step {stepNum} of 5
                        </Text>
                        <Text style={{ fontSize: 12, color: nurseTheme.colors.muted }}>
                          Saved on this phone
                        </Text>
                      </View>
                      <View style={{ flexDirection: "row", gap: 5, marginTop: 6 }}>
                        {[1, 2, 3, 4, 5].map((s) => (
                          <View
                            key={s}
                            style={{
                              flex: 1,
                              height: 6,
                              borderRadius: 3,
                              backgroundColor: s <= stepNum ? "#5B33D6" : "#EDE7FF",
                            }}
                          />
                        ))}
                      </View>
                    </View>
                  ) : null}

                  {/* Submitted: Ask admin note */}
                  {entry.status === "submitted" ? (
                    <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 10 }}>
                      Ask admin to edit this report.
                    </Text>
                  ) : null}

                  {/* Action Button */}
                  {entry.status === "submitted" ? (
                    <TouchableOpacity
                      onPress={() => onViewReport(makeVisitObj(entry))}
                      style={{
                        marginTop: 12,
                        minHeight: 46,
                        borderRadius: 23,
                        backgroundColor: "#FFFFFF",
                        borderWidth: 1.5,
                        borderColor: "#D8D2EC",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#5B33D6" }}>
                        View report
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      onPress={() => onOpenForm(makeVisitObj(entry))}
                      style={{
                        marginTop: 12,
                        minHeight: 46,
                        borderRadius: 23,
                        backgroundColor: "#5B33D6",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#FFFFFF" }}>
                        {entry.status === "draft" ? "Continue report" : "Start report"}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {/* Extra Care Reports Editable within 24 hours */}
        {doneCareJobs.length > 0 && (
          <View style={{ marginTop: 18, gap: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: "800", color: "#3F1FA8", textTransform: "uppercase" }}>
              Extra Care Reports (Editable 24h)
            </Text>
            {doneCareJobs.map((job) => (
              <View
                key={`ec-rep-${job.care_request_id}`}
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 18,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: "#DDD6FE",
                }}
              >
                <Text style={{ fontSize: 14.5, fontWeight: "800", color: "#17143A" }}>
                  {job.patient_name || "Patient"} · {(job.care_type || "Extra Care").replace(/_/g, " ")}
                </Text>
                <Text style={{ fontSize: 12.5, color: "#667085", marginTop: 2 }}>
                  {job.start_date} · {job.visit_summary?.stay_duration_text || job.duration_text}
                </Text>
                {job.visit_summary?.visit_feedback ? (
                  <Text style={{ fontSize: 12.5, color: "#344054", marginTop: 6 }}>
                    Feedback: {job.visit_summary.visit_feedback}
                  </Text>
                ) : null}
                <TouchableOpacity
                  onPress={() => {
                    setEditCareJob(job);
                    setEditStay(job.visit_summary?.stay_duration_text || job.duration_text || "");
                    setEditHealth(job.visit_summary?.final_health_status || "Stable & comfortable");
                    setEditFeedback(job.visit_summary?.visit_feedback || "");
                  }}
                  style={{
                    marginTop: 10,
                    borderRadius: 12,
                    paddingVertical: 10,
                    backgroundColor: "#F3EFFE",
                    alignItems: "center",
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: "800", color: "#3F1FA8" }}>
                    Edit Report (Within 24h)
                  </Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {/* Bottom 24-hour clean-up info note */}
        <View
          style={{
            marginTop: 16,
            backgroundColor: "#EDE7FF",
            borderRadius: 16,
            padding: 14,
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#4520B8", lineHeight: 18 }}>
            A patient's reports leave this list 24 hours after all of that patient's visits are
            complete. The patient, family, doctor and admin still keep them.
          </Text>
        </View>
      </ScrollView>

      <Modal visible={editCareJob !== null} transparent animationType="slide" onRequestClose={() => setEditCareJob(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(15,10,36,0.45)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#17143A" }}>
              Edit Extra Care Report (24h Window)
            </Text>
            <Text style={{ fontSize: 12, color: "#667085", marginTop: 2 }}>
              {editCareJob?.patient_name || "Patient"} · {editCareJob?.start_date}
            </Text>

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Time Stayed</Text>
            <TextInput
              value={editStay}
              onChangeText={setEditStay}
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Final Patient Health</Text>
            <TextInput
              value={editHealth}
              onChangeText={setEditHealth}
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Feedback</Text>
            <TextInput
              value={editFeedback}
              onChangeText={setEditFeedback}
              multiline
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13, minHeight: 70 }}
            />

            <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                onPress={() => setEditCareJob(null)}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: "#F3EFFE", alignItems: "center" }}
              >
                <Text style={{ fontWeight: "700", color: "#3F1FA8" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={editBusy}
                onPress={async () => {
                  if (!editCareJob) return;
                  setEditBusy(true);
                  try {
                    await editStaffCareReport(token, editCareJob.care_request_id, {
                      stay_duration_text: editStay,
                      final_health_status: editHealth,
                      visit_feedback: editFeedback,
                      care_notes: editFeedback,
                    });
                    setEditCareJob(null);
                    await load(true);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Could not update report");
                  } finally {
                    setEditBusy(false);
                  }
                }}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: "#3F1FA8", alignItems: "center" }}
              >
                <Text style={{ fontWeight: "800", color: "#FFFFFF" }}>Save Changes</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
