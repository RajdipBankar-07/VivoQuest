import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  WifiOff,
} from "lucide-react-native";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import {
  acceptStaffCareJob,
  acceptVisit,
  completeStaffCareJob,
  contactAdminForCareJob,
  declineStaffCareJob,
  editStaffCareReport,
  fetchColleaguesForTransfer,
  fetchNurseCompletedSummary,
  fetchNurseReports,
  fetchNurseVisits,
  fetchStaffCareJobs,
  NurseCompletedSummary,
  NurseVisit,
  StaffCareJob,
  startStaffCareJob,
  transferStaffCareJob,
} from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { formatShortTime } from "../components/nurse/NurseSyncPill";
import { IncomingCoverRequestsCard } from "../components/nurse/IncomingCoverRequestsCard";
import { NurseTopBar } from "../components/nurse/NurseTopBar";
import { ProposeTimeSheet } from "../components/nurse/ProposeTimeSheet";
import { AppLang, getNurseStr } from "../i18n";
import { useNurseConnectivity } from "../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../theme";
import { formatFriendlyDate } from "../utils/dateFormat";
import { getRescheduleStatusText, isVisitConfirmedForNurse } from "../utils/visitStatus";
import {
  getActiveNursePatientIds,
  getNurseDisplayFirstName,
  isVisitActiveForNurse,
  wipeInactivePatientCaches,
} from "../utils/nurseAccess";

function getJobFormTiming(job: StaffCareJob): {
  canStart: boolean;
  startOpensLabel: string;
  canComplete: boolean;
  endOpensLabel: string;
} {
  const dateStr = (job.start_date || "").trim();
  const mins = parseTimeToMinutes(job.start_time);
  if (!dateStr || mins >= 9999) {
    return { canStart: true, startOpensLabel: "", canComplete: true, endOpensLabel: "" };
  }
  const [y, m, d] = dateStr.split("-").map((n) => parseInt(n, 10));
  if (!y || !m || !d) {
    return { canStart: true, startOpensLabel: "", canComplete: true, endOpensLabel: "" };
  }
  const startDt = new Date(y, m - 1, d, Math.floor(mins / 60), mins % 60, 0, 0);
  const startOpenDt = new Date(startDt.getTime() - 15 * 60 * 1000);
  const durHours = job.duration_unit === "24h" ? 24 : job.duration_unit === "hours" ? Math.max(1, job.duration_value || 2) : Math.max(1, job.hours_per_day || 8);
  const endDt = new Date(startDt.getTime() + durHours * 60 * 60 * 1000);
  const endOpenDt = new Date(endDt.getTime() - 30 * 60 * 1000);
  const nowMs = Date.now();
  const fmtTime = (dt: Date) =>
    dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
  return {
    canStart: nowMs >= startOpenDt.getTime(),
    startOpensLabel: fmtTime(startDt),
    canComplete: nowMs >= endOpenDt.getTime(),
    endOpensLabel: fmtTime(endOpenDt),
  };
}

function getTimeGreeting(lang: AppLang): string {
  const hour = new Date().getHours();
  if (hour < 12) return lang === "mr" ? "शुभ प्रभात" : lang === "hi" ? "सुप्रभात" : "Good morning";
  if (hour < 17) return lang === "mr" ? "शुभ दुपार" : lang === "hi" ? "नमस्ते" : "Good afternoon";
  return lang === "mr" ? "शुभ संध्या" : lang === "hi" ? "शुभ संध्या" : "Good evening";
}

function getLocalIsoOffset(daysOffset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseTimeToMinutes(timeStr: string | null | undefined): number {
  const s = String(timeStr || "").trim().toUpperCase();
  const m = s.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/);
  if (!m) return 9999;
  let hr = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ap = m[3];
  if (ap === "PM" && hr < 12) hr += 12;
  if (ap === "AM" && hr === 12) hr = 0;
  return hr * 60 + min;
}

function formatClockParts(timeStr: string | null | undefined): {
  main: string;
  ampm: string;
  endRange: string;
} {
  const mins = parseTimeToMinutes(timeStr);
  if (mins >= 9999) {
    const raw = formatShortTime(timeStr);
    return { main: raw || "TBD", ampm: "", endRange: "" };
  }
  const fmt = (totalM: number) => {
    const h24 = Math.floor((totalM % 1440) / 60);
    const mn = totalM % 60;
    const ap = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 || 12;
    return { hm: `${h12}:${String(mn).padStart(2, "0")}`, ap };
  };
  const start = fmt(mins);
  const end = fmt(mins + 60);
  return {
    main: start.hm,
    ampm: start.ap,
    endRange: `to ${end.hm} ${end.ap}`,
  };
}

function NoVisitsCalendarIllustration({ size }: { size: number }) {
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, {
      toValue: 1,
      duration: 240,
      useNativeDriver: true,
    }).start();
  }, [fade]);

  return (
    <Animated.View style={{ opacity: fade, alignItems: "center", marginBottom: 10 }}>
      <Svg width={size} height={size} viewBox="0 0 120 112" fill="none">
        <Defs>
          <LinearGradient id="calHeaderGrad" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#5B33D6" />
            <Stop offset="1" stopColor="#7C56F5" />
          </LinearGradient>
          <LinearGradient id="calBodyGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" />
            <Stop offset="1" stopColor="#F5F2FF" />
          </LinearGradient>
        </Defs>
        <Ellipse cx="60" cy="102" rx="34" ry="6" fill="#3F1FA8" fillOpacity="0.14" />
        <G transform="rotate(-7 60 56)">
          <Rect x="22" y="22" width="74" height="68" rx="16" fill="#E3DBFB" />
        </G>
        <Rect
          x="24"
          y="18"
          width="72"
          height="72"
          rx="16"
          fill="url(#calBodyGrad)"
          stroke="#E7E1FA"
          strokeWidth="1.5"
        />
        <Path
          d="M24 34C24 25.1634 31.1634 18 40 18H80C88.8366 18 96 25.1634 96 34V40H24V34Z"
          fill="url(#calHeaderGrad)"
        />
        <Rect x="40" y="10" width="7" height="16" rx="3.5" fill="#3F1FA8" />
        <Rect x="73" y="10" width="7" height="16" rx="3.5" fill="#3F1FA8" />
        <Circle cx="60" cy="65" r="16" fill="#E6F6EC" stroke="#15803D" strokeWidth="2.5" />
        <Path
          d="M52.5 65.5L57.5 70.5L68 59.5"
          stroke="#15803D"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx="104" cy="84" r="4" fill="#CFC4FA" />
      </Svg>
    </Animated.View>
  );
}

function getVisitTypeSubtitle(v: NurseVisit): string {
  if (v.template_names && v.template_names.length > 0) {
    return v.template_names.join(" · ");
  }
  return "General · Care visit";
}

export default function TodayScreen({
  token,
  nurseName = "Nurse",
  lang = "en",
  unreadNotifs = 0,
  onSelectVisit,
  onStartReport,
  onOpenPatientOverview,
  onSeeAllVisits,
  onOpenReports,
  onOpenRequests,
  onOpenNotifications,
  onOpenNurseChat,
  onOpenPatientChat,
}: {
  token: string;
  nurseName?: string;
  lang?: AppLang;
  unreadNotifs?: number;
  onSelectVisit: (v: NurseVisit) => void;
  onStartReport?: (v: NurseVisit) => void;
  onOpenPatientOverview: (patientId: number) => void;
  onSeeAllVisits: () => void;
  onOpenReports?: () => void;
  onOpenRequests?: () => void;
  onOpenNotifications: () => void;
  onOpenNurseChat?: (
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) => Promise<void> | void;
  onOpenPatientChat?: (job: StaffCareJob) => void;
}) {
  const { width: screenWidth } = useWindowDimensions();
  const isSmallPhone = screenWidth < 360;
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [pendingCareJobs, setPendingCareJobs] = useState<StaffCareJob[]>([]);
  const [acceptedCareJobs, setAcceptedCareJobs] = useState<StaffCareJob[]>([]);
  const [completedSummary, setCompletedSummary] = useState<NurseCompletedSummary | null>(null);
  const [completedModalOpen, setCompletedModalOpen] = useState(false);
  const [completedFilter, setCompletedFilter] = useState<"all" | "home_nursing" | "extra_care">("all");
  const [careJobBusyId, setCareJobBusyId] = useState<number | null>(null);
  const [transferJob, setTransferJob] = useState<StaffCareJob | null>(null);
  const [colleagues, setColleagues] = useState<Array<{ id: number; display_name: string; staff_type: string; city?: string; free_window: string }>>([]);
  const [transferReason, setTransferReason] = useState("");
  const [adminCoverSentMsg, setAdminCoverSentMsg] = useState("");
  const [startFormJob, setStartFormJob] = useState<StaffCareJob | null>(null);
  const [startAge, setStartAge] = useState("");
  const [startGender, setStartGender] = useState<"Female" | "Male" | "Other">("Female");
  const [startHealth, setStartHealth] = useState("Stable");
  const [startDisease, setStartDisease] = useState("");
  const [startNeedsCare, setStartNeedsCare] = useState("No extra care needed");
  const [startNotes, setStartNotes] = useState("");
  const [startPhotoUrl, setStartPhotoUrl] = useState<string | null>(null);
  const [startPhotoTakenAt, setStartPhotoTakenAt] = useState("");
  const [startPhoto2Url, setStartPhoto2Url] = useState<string | null>(null);
  const [startPhoto2TakenAt, setStartPhoto2TakenAt] = useState("");
  const [endFormJob, setEndFormJob] = useState<StaffCareJob | null>(null);
  const [endIsEdit, setEndIsEdit] = useState(false);
  const [endStayDuration, setEndStayDuration] = useState("");
  const [endHealth, setEndHealth] = useState("Stable & comfortable");
  const [endFeedback, setEndFeedback] = useState("");
  const [endPhotoUrl, setEndPhotoUrl] = useState<string | null>(null);
  const [endPhotoTakenAt, setEndPhotoTakenAt] = useState("");
  const [endPhoto2Url, setEndPhoto2Url] = useState<string | null>(null);
  const [endPhoto2TakenAt, setEndPhoto2TakenAt] = useState("");

  async function takeLivePhotoDataUrl(): Promise<{ dataUrl: string; takenAt: string } | null> {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return null;
      const res = await ImagePicker.launchCameraAsync({ quality: 0.45, base64: true });
      if (res.canceled || !res.assets?.[0]?.base64) return null;
      const now = new Date();
      const takenAt = now.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
      return { dataUrl: `data:image/jpeg;base64,${res.assets[0].base64}`, takenAt };
    } catch {
      return null;
    }
  }
  const [pendingReportVisitIds, setPendingReportVisitIds] = useState<Set<number>>(new Set());
  const [reportsToFillCount, setReportsToFillCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });
  const [visitsSectionY, setVisitsSectionY] = useState(0);
  const [proposeVisit, setProposeVisit] = useState<NurseVisit | null>(null);
  const [confirmUnconfirmedVisit, setConfirmUnconfirmedVisit] = useState<NurseVisit | null>(null);
  const [acceptBusyId, setAcceptBusyId] = useState<number | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const { isOnline, pendingCount, refreshPending } = useNurseConnectivity(token);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [data, toFill, pendingJobs, acceptedJobs, compSummary] = await Promise.all([
          fetchNurseVisits(token),
          fetchNurseReports(token, "to_fill").catch(() => []),
          fetchStaffCareJobs(token, "pending").catch(() => [] as StaffCareJob[]),
          fetchStaffCareJobs(token, "accepted").catch(() => [] as StaffCareJob[]),
          fetchNurseCompletedSummary(token).catch(() => null),
          refreshPending(),
        ]);
        setVisits(data);
        setPendingCareJobs(pendingJobs);
        setAcceptedCareJobs(acceptedJobs);
        setCompletedSummary(compSummary);
        setReportsToFillCount(toFill.length);
        setPendingReportVisitIds(new Set(toFill.map((x) => x.visit_id)));
        await wipeInactivePatientCaches(getActiveNursePatientIds(data));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load visits");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, refreshPending]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const todayIso = getLocalIsoOffset(0);
  const plus7Iso = getLocalIsoOffset(7);

  const todaysVisits = useMemo(
    () =>
      visits
        .filter((v) => v.visit_date === todayIso && (v.status || "").toUpperCase() !== "CANCELLED")
        .sort((a, b) => parseTimeToMinutes(a.visit_time) - parseTimeToMinutes(b.visit_time)),
    [visits, todayIso]
  );

  const activeTodays = useMemo(
    () => todaysVisits.filter(isVisitActiveForNurse),
    [todaysVisits]
  );

  const doneToday = useMemo(
    () => todaysVisits.filter((v) => (v.status || "").toUpperCase() === "COMPLETED").length,
    [todaysVisits]
  );

  const nextTodayVisit = activeTodays[0] || null;
  const activeAll = useMemo(
    () =>
      visits
        .filter(isVisitActiveForNurse)
        .sort((a, b) =>
          a.visit_date !== b.visit_date
            ? a.visit_date < b.visit_date
              ? -1
              : 1
            : parseTimeToMinutes(a.visit_time) - parseTimeToMinutes(b.visit_time)
        ),
    [visits]
  );

  const comingUpByDay = useMemo(() => {
    const upcoming7 = activeAll.filter(
      (v) => v.visit_date > todayIso && v.visit_date <= plus7Iso
    );
    const map = new Map<string, NurseVisit[]>();
    for (const v of upcoming7) {
      const list = map.get(v.visit_date) || [];
      list.push(v);
      map.set(v.visit_date, list);
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [activeAll, todayIso, plus7Iso]);

  const leftCount = activeTodays.length;
  const visitsLeftText =
    leftCount === 1 ? "1 visit left today" : `${leftCount} visits left today`;

  const visibleTodays = todaysVisits.slice(0, 5);
  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();

  return (
    <View style={{ flex: 1, backgroundColor: "#F5F3FF" }}>
      <NurseTopBar
        lang={lang}
        unreadNotifs={unreadNotifs}
        onOpenNotifications={onOpenNotifications}
      />
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: "#F5F3FF" }}
        contentContainerStyle={{ paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Sync / Offline banner ONLY when offline or changes waiting */}
        {!isOnline ? (
          <View style={styles.offlineBanner}>
            <WifiOff size={14} color="#92400E" />
            <Text style={styles.offlineBannerText}>Offline · changes will sync later</Text>
          </View>
        ) : pendingCount > 0 ? (
          <View style={styles.syncingBanner}>
            <Text style={styles.syncingBannerText}>Syncing...</Text>
          </View>
        ) : null}

        {/* Purple Gradient Hero */}
        <View
          style={[styles.hero, { paddingTop: 10 }]}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width !== heroSize.width || height !== heroSize.height) {
              setHeroSize({ width, height });
            }
          }}
        >
          {heroSize.width > 0 && heroSize.height > 0 && (
            <Svg
              width={heroSize.width}
              height={heroSize.height}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            >
              <Defs>
                <LinearGradient id="nurseTodayHeroGrad" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#3F1FA8" />
                  <Stop offset="1" stopColor="#6D42E8" />
                </LinearGradient>
              </Defs>
              <Rect
                x="0"
                y="0"
                width={heroSize.width}
                height={heroSize.height}
                fill="url(#nurseTodayHeroGrad)"
              />
            </Svg>
          )}

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <Text style={styles.visitsLeftText}>{visitsLeftText}</Text>
            {onOpenRequests ? (
              <TouchableOpacity
                onPress={onOpenRequests}
                style={{
                  backgroundColor: "rgba(255,255,255,0.2)",
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 999,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" }}>
                  {getNurseStr(lang, "requestsTitle")}
                  {pendingCareJobs.length > 0 ? ` (${pendingCareJobs.length})` : ""}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

        {/* White NEXT VISIT · TODAY card inside header */}
        <View style={styles.nextCard}>
          {nextTodayVisit ? (
            <>
              <View style={styles.nextCardTopRow}>
                <Text style={styles.nextCardEyebrow}>NEXT VISIT · TODAY</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View
                    style={{
                      backgroundColor: isVisitConfirmedForNurse(nextTodayVisit) ? "#E6F6EC" : "#FEF3C7",
                      borderRadius: 999,
                      paddingHorizontal: 9,
                      paddingVertical: 3,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: "700",
                        color: isVisitConfirmedForNurse(nextTodayVisit) ? "#14693A" : "#92400E",
                      }}
                    >
                      {isVisitConfirmedForNurse(nextTodayVisit)
                        ? "Patient confirmed"
                        : getRescheduleStatusText(nextTodayVisit, "nurse")}
                    </Text>
                  </View>
                  <View style={styles.nextTimeChip}>
                    <Text style={styles.nextTimeChipText}>
                      {formatShortTime(nextTodayVisit.visit_time)}
                    </Text>
                  </View>
                </View>
              </View>

              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.nextPatientName}>
                {nextTodayVisit.patient_name}
              </Text>
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.nextVisitType}>
                {getVisitTypeSubtitle(nextTodayVisit)}
              </Text>
              <View style={styles.locationRow}>
                <MapPin size={14} color="#6D42E8" />
                <Text numberOfLines={1} ellipsizeMode="tail" style={styles.locationText}>
                  {nextTodayVisit.patient_address || "Home visit"}
                </Text>
              </View>

              {!nextTodayVisit.patient_accepted ? (
                <View style={{ backgroundColor: "#FEF3C7", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, marginTop: 10 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#92400E" }}>
                    Patient has not confirmed yet
                  </Text>
                </View>
              ) : null}

              <TouchableOpacity
                onPress={() => {
                  if (!nextTodayVisit.patient_accepted) {
                    setConfirmUnconfirmedVisit(nextTodayVisit);
                    return;
                  }
                  if (onStartReport) onStartReport(nextTodayVisit);
                  else onSelectVisit(nextTodayVisit);
                }}
                style={styles.primaryActionBtn}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryActionText}>Start report</Text>
              </TouchableOpacity>

              <View style={styles.secondaryActionsRow}>
                <TouchableOpacity
                  onPress={() => onSelectVisit(nextTodayVisit)}
                  style={styles.secondaryActionBtn}
                  activeOpacity={0.8}
                >
                  <Text style={styles.secondaryActionText}>Prepare visit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onOpenPatientOverview(nextTodayVisit.patient_id)}
                  style={styles.secondaryActionBtn}
                  activeOpacity={0.8}
                >
                  <Text style={styles.secondaryActionText}>Patient overview</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <View style={{ paddingVertical: 8, alignItems: "center" }}>
              <NoVisitsCalendarIllustration size={isSmallPhone ? 84 : 104} />
              <Text style={styles.noVisitsTitle}>No visits today</Text>
              {reportsToFillCount > 0 ? (
                <Text style={styles.noVisitsBody}>
                  Enjoy your day. You have{" "}
                  <Text style={styles.noVisitsCountHighlight}>
                    {reportsToFillCount} {reportsToFillCount === 1 ? "report" : "reports"}
                  </Text>{" "}
                  waiting to be filled.
                </Text>
              ) : (
                <Text style={styles.noVisitsBody}>
                  Enjoy your day. All your reports are done.
                </Text>
              )}
              {reportsToFillCount > 0 ? (
                <View style={styles.fillPendingBtnOuter}>
                  <Pressable
                    onPress={() => (onOpenReports ? onOpenReports() : onSeeAllVisits())}
                    accessibilityRole="button"
                    accessibilityLabel="Fill pending reports"
                    style={({ pressed }) => [
                      styles.fillPendingBtn,
                      { backgroundColor: pressed ? "#4B27B8" : "#5B33D6" },
                    ]}
                  >
                    <Text numberOfLines={2} style={styles.fillPendingBtnText}>
                      Fill pending reports
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          )}
        </View>
      </View>

      {/* Body Content */}
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : (
          <>
            <IncomingCoverRequestsCard
              token={token}
              lang={lang}
              onAccepted={() => load(true)}
              onOpenNurseChat={onOpenNurseChat}
            />

            {(pendingCareJobs.length > 0 || acceptedCareJobs.length > 0) && (
              <View style={{ marginBottom: 14, gap: 10 }}>
                <Text
                  style={{
                    fontSize: 12,
                    fontFamily: getNurseFont(lang, "extrabold"),
                    fontWeight: "800",
                    color: "#3F1FA8",
                    letterSpacing: 0.5,
                    textTransform: "uppercase",
                  }}
                >
                  Extra Care Assignments ({pendingCareJobs.length + acceptedCareJobs.length})
                </Text>
                {[...pendingCareJobs, ...acceptedCareJobs].map((job) => {
                  const isPending = job.stage === "assigned" || job.stage === "paid";
                  const timing = getJobFormTiming(job);
                  return (
                    <View
                      key={`ec-job-${job.care_request_id}`}
                      style={{
                        backgroundColor: "#FFFFFF",
                        borderRadius: 20,
                        padding: 16,
                        borderWidth: 1.5,
                        borderColor: isPending ? "#6D42E8" : "#10B981",
                        shadowColor: "#1D1346",
                        shadowOpacity: 0.08,
                        shadowRadius: 8,
                        elevation: 2,
                      }}
                    >
                      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                        <Text style={{ fontSize: 15, fontWeight: "800", color: "#17143A" }}>
                          {(job.care_type || "Extra Care").replace(/_/g, " ")}
                        </Text>
                        <View
                          style={{
                            backgroundColor: isPending ? "#FEF3C7" : "#ECFDF5",
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 999,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: "800", color: isPending ? "#B45309" : "#18845B" }}>
                            {isPending ? "NEW ASSIGNMENT" : "ACCEPTED"}
                          </Text>
                        </View>
                      </View>

                      <Text style={{ fontSize: 13, fontWeight: "700", color: "#3F1FA8", marginBottom: 4 }}>
                        {formatFriendlyDate(job.start_date, lang)} · {job.start_time || "TBD"} · {job.duration_text || `${job.hours_per_day || 8} hrs`}
                      </Text>

                      {!isPending ? (
                        <View
                          style={{
                            backgroundColor: "#F0FDF4",
                            borderRadius: 14,
                            padding: 12,
                            borderWidth: 1,
                            borderColor: "#BBF7D0",
                            marginBottom: 8,
                            gap: 4,
                          }}
                        >
                          <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#14532D" }}>
                            Patient: {job.patient_name || "Patient"}
                          </Text>
                          <Text style={{ fontSize: 12.5, color: "#166534" }}>
                            Location: {job.patient_address || job.area}
                          </Text>
                          {job.patient_phone ? (
                            <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#166534" }}>
                              Phone: {job.patient_phone}
                            </Text>
                          ) : null}
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                            {job.patient_phone ? (
                              <TouchableOpacity
                                onPress={() => Linking.openURL(`tel:${job.patient_phone}`)}
                                style={{
                                  backgroundColor: "#18845B",
                                  paddingHorizontal: 12,
                                  paddingVertical: 7,
                                  borderRadius: 10,
                                }}
                              >
                                <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 12 }}>
                                  Call Patient
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                            {(job.patient_lat != null && job.patient_lng != null) || job.patient_address ? (
                              <TouchableOpacity
                                onPress={() => {
                                  const q =
                                    job.patient_lat != null && job.patient_lng != null
                                      ? `${job.patient_lat},${job.patient_lng}`
                                      : encodeURIComponent(job.patient_address || job.area);
                                  Linking.openURL(`https://maps.google.com/?q=${q}`);
                                }}
                                style={{
                                  backgroundColor: "#FFFFFF",
                                  borderWidth: 1,
                                  borderColor: "#86EFAC",
                                  paddingHorizontal: 12,
                                  paddingVertical: 7,
                                  borderRadius: 10,
                                }}
                              >
                                <Text style={{ color: "#166534", fontWeight: "700", fontSize: 12 }}>
                                  Open Map
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                            {onOpenPatientChat ? (
                              <TouchableOpacity
                                onPress={() => onOpenPatientChat(job)}
                                style={{
                                  backgroundColor: "#3F1FA8",
                                  paddingHorizontal: 12,
                                  paddingVertical: 7,
                                  borderRadius: 10,
                                }}
                              >
                                <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 12 }}>
                                  Chat with Patient
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>
                      ) : (
                        <Text style={{ fontSize: 12.5, color: "#4B5565", marginBottom: 4 }}>
                          Area: {job.area}
                        </Text>
                      )}
                      {job.note ? (
                        <Text style={{ fontSize: 12.5, color: "#17143A", backgroundColor: "#F8F6FF", padding: 10, borderRadius: 12, marginTop: 4 }}>
                          Request: {job.note}
                        </Text>
                      ) : null}
                      {job.admin_message ? (
                        <Text style={{ fontSize: 12, color: "#3F1FA8", marginTop: 4, fontWeight: "600" }}>
                          Admin note: {job.admin_message}
                        </Text>
                      ) : null}

                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                        {isPending ? (
                          <>
                            <TouchableOpacity
                              disabled={careJobBusyId === job.care_request_id}
                              onPress={async () => {
                                setCareJobBusyId(job.care_request_id);
                                try {
                                  await acceptStaffCareJob(token, job.care_request_id);
                                  await load(true);
                                } catch (e) {
                                  setError(e instanceof Error ? e.message : "Could not accept");
                                } finally {
                                  setCareJobBusyId(null);
                                }
                              }}
                              style={{
                                flex: 1,
                                minWidth: 110,
                                backgroundColor: "#3F1FA8",
                                borderRadius: 12,
                                paddingVertical: 11,
                                alignItems: "center",
                              }}
                            >
                              <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13 }}>
                                {careJobBusyId === job.care_request_id ? "Accepting..." : "Accept Visit"}
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              disabled={careJobBusyId === job.care_request_id}
                              onPress={async () => {
                                setTransferJob(job);
                                setTransferReason("");
                                try {
                                  const list = await fetchColleaguesForTransfer(token, job.care_request_id);
                                  setColleagues(list);
                                } catch {
                                  setColleagues([]);
                                }
                              }}
                              style={{
                                borderWidth: 1,
                                borderColor: "#C4B5FD",
                                backgroundColor: "#F5F3FF",
                                borderRadius: 12,
                                paddingHorizontal: 12,
                                paddingVertical: 11,
                                alignItems: "center",
                              }}
                            >
                              <Text style={{ color: "#4520B8", fontWeight: "700", fontSize: 12.5 }}>
                                Transfer
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              disabled={careJobBusyId === job.care_request_id}
                              onPress={async () => {
                                setCareJobBusyId(job.care_request_id);
                                try {
                                  await declineStaffCareJob(token, job.care_request_id, "Not available");
                                  await load(true);
                                } catch (e) {
                                  setError(e instanceof Error ? e.message : "Could not decline");
                                } finally {
                                  setCareJobBusyId(null);
                                }
                              }}
                              style={{
                                borderWidth: 1,
                                borderColor: "#D9D2EE",
                                borderRadius: 12,
                                paddingHorizontal: 12,
                                paddingVertical: 11,
                                alignItems: "center",
                              }}
                            >
                              <Text style={{ color: "#4B5565", fontWeight: "700", fontSize: 12.5 }}>Decline</Text>
                            </TouchableOpacity>
                          </>
                        ) : job.stage === "accepted" ? (
                          <>
                            {timing.canStart ? (
                              <TouchableOpacity
                                onPress={() => {
                                  setStartFormJob(job);
                                  setStartAge("");
                                  setStartGender("Female");
                                  setStartHealth("Stable");
                                  setStartDisease("");
                                  setStartNeedsCare("No extra care needed");
                                  setStartNotes("");
                                  setStartPhotoUrl(null);
                                  setStartPhotoTakenAt("");
                                  setStartPhoto2Url(null);
                                  setStartPhoto2TakenAt("");
                                }}
                                style={{
                                  flex: 1,
                                  minWidth: 140,
                                  backgroundColor: "#3F1FA8",
                                  borderRadius: 12,
                                  paddingVertical: 11,
                                  alignItems: "center",
                                }}
                              >
                                <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13 }}>
                                  Start Visit &amp; Health Form
                                </Text>
                              </TouchableOpacity>
                            ) : (
                              <View
                                style={{
                                  flex: 1,
                                  minWidth: 150,
                                  backgroundColor: "#F3EFFE",
                                  borderRadius: 12,
                                  paddingVertical: 10,
                                  paddingHorizontal: 10,
                                  alignItems: "center",
                                }}
                              >
                                <Text style={{ color: "#3F1FA8", fontWeight: "700", fontSize: 12, textAlign: "center" }}>
                                  Start form opens {formatFriendlyDate(job.start_date, lang)} at {timing.startOpensLabel}
                                </Text>
                              </View>
                            )}
                            <TouchableOpacity
                              onPress={async () => {
                                setTransferJob(job);
                                setTransferReason("");
                                setAdminCoverSentMsg("");
                                try {
                                  const list = await fetchColleaguesForTransfer(token, job.care_request_id);
                                  setColleagues(list);
                                } catch {
                                  setColleagues([]);
                                }
                              }}
                              style={{
                                borderWidth: 1,
                                borderColor: "#C4B5FD",
                                backgroundColor: "#F5F3FF",
                                borderRadius: 12,
                                paddingHorizontal: 12,
                                paddingVertical: 11,
                                alignItems: "center",
                              }}
                            >
                              <Text style={{ color: "#4520B8", fontWeight: "700", fontSize: 12.5 }}>
                                Can&apos;t Attend?
                              </Text>
                            </TouchableOpacity>
                          </>
                        ) : timing.canComplete ? (
                          <TouchableOpacity
                            onPress={() => {
                              setEndIsEdit(false);
                              setEndFormJob(job);
                              setEndStayDuration(job.duration_text || `${job.hours_per_day || 8} hours`);
                              setEndHealth("Stable & comfortable");
                              setEndFeedback("");
                              setEndPhotoUrl(null);
                              setEndPhotoTakenAt("");
                              setEndPhoto2Url(null);
                              setEndPhoto2TakenAt("");
                            }}
                            style={{
                              flex: 1,
                              backgroundColor: "#18845B",
                              borderRadius: 12,
                              paddingVertical: 11,
                              alignItems: "center",
                            }}
                          >
                            <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13 }}>
                              Complete Visit &amp; Evening Form
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <View
                            style={{
                              flex: 1,
                              backgroundColor: "#ECFDF5",
                              borderRadius: 12,
                              paddingVertical: 10,
                              paddingHorizontal: 12,
                              alignItems: "center",
                            }}
                          >
                            <Text style={{ color: "#18845B", fontWeight: "700", fontSize: 12, textAlign: "center" }}>
                              Completion form opens at {timing.endOpensLabel} (30m before shift end)
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

        {visits
          .filter(
            (v) =>
              ((v.status || "").toUpperCase() === "PROPOSED" ||
                (v.status || "").toUpperCase() === "PATIENT_ACCEPTED") &&
              (v.proposed_by_role === "patient" || (v.patient_accepted && !v.nurse_accepted))
          )
              .map((pv) => (
                <View
                  key={`prop-${pv.id}`}
                  style={{
                    backgroundColor: "#FFFFFF",
                    borderRadius: 20,
                    padding: 16,
                    borderWidth: 1.5,
                    borderColor: "#F59E0B",
                    marginBottom: 12,
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={{ fontSize: 13, fontWeight: "800", color: "#92400E" }}>
                      Patient proposed a new time
                    </Text>
                    <View style={{ backgroundColor: "#FEF3C7", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#92400E" }}>
                        {getRescheduleStatusText(pv, "nurse")}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 15.5, fontWeight: "800", color: "#1E1540" }}>
                    {pv.patient_name}
                  </Text>
                  {pv.previous_visit_date || pv.previous_visit_time ? (
                    <Text style={{ fontSize: 12.5, color: "#5B5478" }}>
                      Old time: {formatFriendlyDate(pv.previous_visit_date || pv.visit_date, lang)} · {pv.previous_visit_time || ""}
                    </Text>
                  ) : null}
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#3F1FA8" }}>
                    New time: {formatFriendlyDate(pv.visit_date, lang)} · {pv.visit_time}
                  </Text>
                  {pv.change_reason ? (
                    <Text style={{ fontSize: 12.5, color: "#5B5478" }}>Reason: {pv.change_reason}</Text>
                  ) : null}
                  <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
                    <TouchableOpacity
                      disabled={acceptBusyId === pv.id}
                      onPress={async () => {
                        setAcceptBusyId(pv.id);
                        try {
                          await acceptVisit(token, pv.id, pv.proposal_version);
                          load(true);
                        } catch (e: unknown) {
                          setError(e instanceof Error ? e.message : "Could not accept proposal");
                        } finally {
                          setAcceptBusyId(null);
                        }
                      }}
                      style={{
                        flex: 1,
                        minHeight: 44,
                        borderRadius: 14,
                        backgroundColor: "#5B33D6",
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: acceptBusyId === pv.id ? 0.6 : 1,
                      }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                        {acceptBusyId === pv.id ? "Accepting..." : "Accept"}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setProposeVisit(pv)}
                      style={{
                        flex: 1.2,
                        minHeight: 44,
                        borderRadius: 14,
                        backgroundColor: "#EDE7FF",
                        alignItems: "center",
                        justifyContent: "center",
                        paddingHorizontal: 8,
                      }}
                    >
                      <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#5B33D6" }}>
                        Propose another time
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}

            {/* ONE Row of THREE Equal Summary Tiles */}
            <View style={styles.summaryRow}>
              <TouchableOpacity
                onPress={() => scrollRef.current?.scrollTo({ y: visitsSectionY, animated: true })}
                activeOpacity={0.85}
                style={[styles.summaryTile, { backgroundColor: "#EDE7FF" }]}
              >
                <View style={styles.summaryIconCircle}>
                  <Calendar size={20} color="#3F1FA8" />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.summaryBigNum, { color: "#3F1FA8" }]}>
                  {todaysVisits.length}
                </Text>
                <Text numberOfLines={2} style={[styles.summaryLabel, { color: "#3F1FA8" }]}>
                  Today's visits
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => scrollRef.current?.scrollTo({ y: visitsSectionY, animated: true })}
                activeOpacity={0.85}
                style={[styles.summaryTile, { backgroundColor: "#E3F4EA" }]}
              >
                <View style={styles.summaryIconCircle}>
                  <CheckCircle2 size={20} color="#14693A" />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.summaryBigNum, { color: "#14693A" }]}>
                  {doneToday}
                  <Text style={styles.summaryDenom}> /{todaysVisits.length}</Text>
                </Text>
                <Text numberOfLines={2} style={[styles.summaryLabel, { color: "#14693A" }]}>
                  Visits
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => (onOpenReports ? onOpenReports() : onSeeAllVisits())}
                activeOpacity={0.85}
                style={[
                  styles.summaryTile,
                  { backgroundColor: reportsToFillCount > 0 ? "#FDE8E6" : "#EDE7FF" },
                ]}
              >
                <View style={styles.summaryIconCircle}>
                  <FileText
                    size={20}
                    color={reportsToFillCount > 0 ? "#B3261E" : "#3F1FA8"}
                  />
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.summaryBigNum,
                    { color: reportsToFillCount > 0 ? "#B3261E" : "#3F1FA8" },
                  ]}
                >
                  {reportsToFillCount}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[
                    styles.summaryLabel,
                    { color: reportsToFillCount > 0 ? "#B3261E" : "#3F1FA8" },
                  ]}
                >
                  Reports to fill
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setCompletedFilter("all");
                  setCompletedModalOpen(true);
                }}
                activeOpacity={0.85}
                style={[styles.summaryTile, { backgroundColor: "#F3EFFE", borderWidth: 1, borderColor: "#DDD6FE" }]}
              >
                <View style={[styles.summaryIconCircle, { backgroundColor: "#FFFFFF" }]}>
                  <CheckCircle2 size={16} color="#4520B8" strokeWidth={2.2} />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.summaryBigNum, { color: "#4520B8" }]}>
                  {completedSummary?.total_count ?? doneToday}
                </Text>
                <Text numberOfLines={2} style={[styles.summaryLabel, { color: "#4520B8" }]}>
                  Completed visits
                </Text>
              </TouchableOpacity>
            </View>

            {/* Today's visits */}
            <View
              onLayout={(e) => setVisitsSectionY(e.nativeEvent.layout.y)}
              style={styles.sectionHeaderRow}
            >
              <Text style={styles.sectionTitle}>Today's visits</Text>
              <TouchableOpacity
                onPress={onSeeAllVisits}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}
              >
                <Text style={styles.seeAllText}>
                  {todaysVisits.length > 5 ? `See all (${todaysVisits.length})` : "See all"}
                </Text>
              </TouchableOpacity>
            </View>

            {todaysVisits.length === 0 ? (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIconTile}>
                  <Calendar size={18} color="#5B33D6" />
                </View>
                <Text style={styles.emptyText}>No visits scheduled for today.</Text>
              </View>
            ) : (
              <View style={{ gap: 10, marginBottom: 20 }}>
                {visibleTodays.map((v) => {
                  const isCompleted = (v.status || "").toUpperCase() === "COMPLETED";
                  const isReportPending = isCompleted && pendingReportVisitIds.has(v.id);
                  const isNext = nextTodayVisit?.id === v.id;
                  const clock = formatClockParts(v.visit_time);
                  const visitMins = parseTimeToMinutes(v.visit_time);
                  const diffMins = visitMins - nowMinutes;
                  const showStartsIn = isNext && diffMins > 0 && diffMins <= 60;

                  let tagText = "Later";
                  let tagBg = "#F1EFF8";
                  let tagColor = "#5B5478";
                  if (isReportPending) {
                    tagText = "Report pending";
                    tagBg = "#FDE8E6";
                    tagColor = "#B3261E";
                  } else if (isCompleted) {
                    tagText = "Done";
                    tagBg = "#E6F6EC";
                    tagColor = "#14693A";
                  } else if (isNext) {
                    tagText = "Next";
                    tagBg = "#EDE7FF";
                    tagColor = "#4B27B8";
                  }

                  return (
                    <TouchableOpacity
                      key={v.id}
                      onPress={() => onSelectVisit(v)}
                      activeOpacity={0.8}
                      style={[
                        styles.visitCard,
                        isNext ? styles.visitCardNext : styles.visitCardNormal,
                      ]}
                    >
                      <View
                        style={[
                          styles.timeBlock,
                          isNext ? styles.timeBlockNext : styles.timeBlockNormal,
                        ]}
                      >
                        {showStartsIn ? (
                          <>
                            <Text style={[styles.timeBlockSub, { color: "#FFFFFF" }]}>
                              Starts in
                            </Text>
                            <Text style={[styles.timeBlockMain, { color: "#FFFFFF" }]}>
                              {diffMins} min
                            </Text>
                          </>
                        ) : (
                          <>
                            <Text
                              style={[
                                styles.timeBlockMain,
                                { color: isNext ? "#FFFFFF" : "#3F1FA8" },
                              ]}
                            >
                              {clock.main}
                            </Text>
                            {!!clock.endRange && (
                              <Text
                                style={[
                                  styles.timeBlockSub,
                                  { color: isNext ? "#EDE7FF" : "#5B5478" },
                                ]}
                              >
                                {clock.endRange}
                              </Text>
                            )}
                          </>
                        )}
                      </View>

                      <View style={{ flex: 1 }}>
                        <View style={styles.visitCardTopRow}>
                          <Text
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            style={styles.visitPatientName}
                          >
                            {v.patient_name}
                          </Text>
                          <View style={[styles.statusTag, { backgroundColor: tagBg }]}>
                            <Text style={[styles.statusTagText, { color: tagColor }]}>
                              {tagText}
                            </Text>
                          </View>
                        </View>
                        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.visitSub}>
                          {getVisitTypeSubtitle(v)}
                        </Text>
                        <View style={styles.locationRowCompact}>
                          <MapPin size={12.5} color="#6D42E8" />
                          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.visitLocText}>
                            {v.patient_address || "Home visit"}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Coming up */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Coming up</Text>
              <TouchableOpacity
                onPress={onSeeAllVisits}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}
              >
                <Text style={styles.seeAllText}>See all</Text>
              </TouchableOpacity>
            </View>

            {comingUpByDay.length === 0 ? (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIconTile}>
                  <Clock size={18} color="#5B33D6" />
                </View>
                <Text style={styles.emptyText}>No upcoming visits in the next 7 days.</Text>
              </View>
            ) : (
              comingUpByDay.map(([dayIso, dayVisits]) => (
                <View key={dayIso} style={{ marginBottom: 14 }}>
                  <Text style={styles.dayGroupLabel}>
                    {formatFriendlyDate(dayIso, lang).toUpperCase()}
                  </Text>
                  <View style={{ gap: 10 }}>
                    {dayVisits.map((v) => {
                      const clock = formatClockParts(v.visit_time);
                      const isConfirmed = isVisitConfirmedForNurse(v);
                      return (
                        <TouchableOpacity
                          key={v.id}
                          onPress={() => onSelectVisit(v)}
                          activeOpacity={0.8}
                          style={styles.comingCard}
                        >
                          <View style={styles.comingTimeBlock}>
                            <Text style={styles.comingTimeMain}>{clock.main}</Text>
                            {!!clock.ampm && (
                              <Text style={styles.comingTimeAp}>{clock.ampm}</Text>
                            )}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              ellipsizeMode="tail"
                              style={styles.visitPatientName}
                            >
                              {v.patient_name}
                            </Text>
                            <Text numberOfLines={1} ellipsizeMode="tail" style={styles.visitSub}>
                              {getVisitTypeSubtitle(v)}
                            </Text>
                            <View
                              style={[
                                styles.comingStatusPill,
                                {
                                  backgroundColor: isConfirmed ? "#E6F6EC" : "#FEF3C7",
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.comingStatusText,
                                  { color: isConfirmed ? "#14693A" : "#92400E" },
                                ]}
                              >
                                {isConfirmed ? "Confirmed" : "Waiting for patient"}
                              </Text>
                            </View>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))
            )}
          </>
        )}
      </View>
    </ScrollView>
    {proposeVisit ? (
      <ProposeTimeSheet
        visible
        token={token}
        visit={proposeVisit}
        lang={lang}
        onClose={() => setProposeVisit(null)}
        onProposed={() => {
          setProposeVisit(null);
          load(true);
        }}
      />
    ) : null}
    <ConfirmDialog
      visible={confirmUnconfirmedVisit !== null}
      title="Patient has not confirmed yet"
      message="The patient has not confirmed this visit time yet. Are you sure you want to start?"
      confirmLabel="Start anyway"
      onCancel={() => setConfirmUnconfirmedVisit(null)}
      onConfirm={() => {
        const target = confirmUnconfirmedVisit;
        setConfirmUnconfirmedVisit(null);
        if (!target) return;
        if (onStartReport) onStartReport(target);
        else onSelectVisit(target);
      }}
    />

    {/* All Time Completed Visits History Modal (No private medical reports) */}
    <Modal visible={completedModalOpen} transparent animationType="slide" onRequestClose={() => setCompletedModalOpen(false)}>
      <View style={{ flex: 1, backgroundColor: "rgba(15,10,36,0.45)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: "84%" }}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: "#17143A" }}>
            All Time Visits ({completedSummary?.total_count ?? 0})
          </Text>
          <Text style={{ fontSize: 12, color: "#667085", marginTop: 2 }}>
            Separated by Home Care Schedule and Need Extra Care. Patient reports are archived after 24 hours.
          </Text>

          <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
            <TouchableOpacity
              onPress={() => setCompletedFilter("all")}
              style={{
                flex: 1,
                backgroundColor: completedFilter === "all" ? "#17143A" : "#F3F4F6",
                borderRadius: 14,
                paddingVertical: 10,
                alignItems: "center",
              }}
            >
              <Text style={{ fontSize: 17, fontWeight: "800", color: completedFilter === "all" ? "#FFFFFF" : "#17143A" }}>
                {completedSummary?.total_count ?? 0}
              </Text>
              <Text style={{ fontSize: 11, fontWeight: "700", color: completedFilter === "all" ? "#E5E7EB" : "#4B5565" }}>
                All Total
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setCompletedFilter("home_nursing")}
              style={{
                flex: 1,
                backgroundColor: completedFilter === "home_nursing" ? "#4520B8" : "#F3EFFE",
                borderRadius: 14,
                paddingVertical: 10,
                alignItems: "center",
              }}
            >
              <Text style={{ fontSize: 17, fontWeight: "800", color: completedFilter === "home_nursing" ? "#FFFFFF" : "#4520B8" }}>
                {completedSummary?.home_nursing_count ?? 0}
              </Text>
              <Text style={{ fontSize: 11, fontWeight: "700", color: completedFilter === "home_nursing" ? "#EDE9FE" : "#3F1FA8" }}>
                Home Care
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setCompletedFilter("extra_care")}
              style={{
                flex: 1,
                backgroundColor: completedFilter === "extra_care" ? "#18845B" : "#ECFDF5",
                borderRadius: 14,
                paddingVertical: 10,
                alignItems: "center",
              }}
            >
              <Text style={{ fontSize: 17, fontWeight: "800", color: completedFilter === "extra_care" ? "#FFFFFF" : "#18845B" }}>
                {completedSummary?.extra_care_count ?? 0}
              </Text>
              <Text style={{ fontSize: 11, fontWeight: "700", color: completedFilter === "extra_care" ? "#D1FAE5" : "#14532D" }}>
                Extra Care
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={{ marginTop: 14, maxHeight: 300 }}>
            {(() => {
              const filteredItems = (completedSummary?.items || []).filter(
                (it) => completedFilter === "all" || it.kind === completedFilter
              );
              if (filteredItems.length === 0) {
                return <Text style={{ fontSize: 13, color: "#667085", paddingVertical: 14 }}>No completed visits in this category yet.</Text>;
              }
              return filteredItems.map((item) => (
                <View
                  key={`${item.kind}-${item.id}`}
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingVertical: 10,
                    borderBottomWidth: 1,
                    borderBottomColor: "#F3EFFE",
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#17143A" }}>
                      {item.patient_name}
                    </Text>
                    <Text style={{ fontSize: 12, color: "#667085" }}>
                      {item.date} · {item.area}
                    </Text>
                  </View>
                  <View
                    style={{
                      backgroundColor: item.kind === "extra_care" ? "#ECFDF5" : "#F3EFFE",
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 999,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: "700",
                        color: item.kind === "extra_care" ? "#18845B" : "#4520B8",
                      }}
                    >
                      {item.kind === "extra_care" ? "Need Extra Care" : "Home Care Schedule"}
                    </Text>
                  </View>
                </View>
              ));
            })()}
          </ScrollView>

          <TouchableOpacity
            onPress={() => setCompletedModalOpen(false)}
            style={{ marginTop: 14, backgroundColor: "#3F1FA8", borderRadius: 12, paddingVertical: 12, alignItems: "center" }}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13.5 }}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>

    {/* Transfer to Another Nurse Modal */}
    <Modal visible={transferJob !== null} transparent animationType="slide" onRequestClose={() => setTransferJob(null)}>
      <View style={{ flex: 1, backgroundColor: "rgba(15,10,36,0.45)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: "75%" }}>
          <Text style={{ fontSize: 17, fontWeight: "800", color: "#17143A" }}>Can&apos;t Attend? Cover or Contact Admin</Text>
          <Text style={{ fontSize: 12.5, color: "#667085", marginTop: 4 }}>
            Transfer Request #{transferJob?.care_request_id} to another area nurse, or alert Admin to adjust/cancel.
          </Text>
          <TextInput
            value={transferReason}
            onChangeText={setTransferReason}
            placeholder="Reason (e.g. urgent personal issue)"
            style={{ marginTop: 10, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
          />
          <TouchableOpacity
            disabled={careJobBusyId === transferJob?.care_request_id}
            onPress={async () => {
              if (!transferJob) return;
              setCareJobBusyId(transferJob.care_request_id);
              try {
                await contactAdminForCareJob(token, transferJob.care_request_id, transferReason);
                setAdminCoverSentMsg("Admin notified! They will adjust or reassign this visit.");
                await load(true);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not contact admin");
              } finally {
                setCareJobBusyId(null);
              }
            }}
            style={{
              marginTop: 10,
              backgroundColor: "#FEF2F2",
              borderWidth: 1,
              borderColor: "#FCA5A5",
              borderRadius: 12,
              paddingVertical: 11,
              alignItems: "center",
            }}
          >
            <Text style={{ fontWeight: "800", color: "#B91C1C", fontSize: 13 }}>
              Contact Admin (Cannot Attend)
            </Text>
          </TouchableOpacity>
          {adminCoverSentMsg ? (
            <Text style={{ marginTop: 6, fontSize: 12, fontWeight: "700", color: "#18845B" }}>
              {adminCoverSentMsg}
            </Text>
          ) : null}
          <ScrollView style={{ marginTop: 12, maxHeight: 260 }}>
            {colleagues.length === 0 ? (
              <Text style={{ fontSize: 13, color: "#667085", paddingVertical: 12 }}>No other area nurses found.</Text>
            ) : (
              colleagues.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  disabled={careJobBusyId === transferJob?.care_request_id}
                  onPress={async () => {
                    if (!transferJob) return;
                    setCareJobBusyId(transferJob.care_request_id);
                    try {
                      await transferStaffCareJob(token, transferJob.care_request_id, c.id, transferReason);
                      setTransferJob(null);
                      await load(true);
                    } catch (e) {
                      setError(e instanceof Error ? e.message : "Transfer failed");
                    } finally {
                      setCareJobBusyId(null);
                    }
                  }}
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: "#F3EFFE",
                  }}
                >
                  <View>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: "#17143A" }}>{c.display_name}</Text>
                    <Text style={{ fontSize: 12, color: "#667085" }}>{c.city || "Mumbai"} · {c.free_window}</Text>
                  </View>
                  <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#3F1FA8" }}>Assign →</Text>
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
          <TouchableOpacity
            onPress={() => setTransferJob(null)}
            style={{ marginTop: 12, paddingVertical: 12, alignItems: "center", borderRadius: 12, backgroundColor: "#F3EFFE" }}
          >
            <Text style={{ fontWeight: "700", color: "#3F1FA8" }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>

    {/* Scenario 1: Start Visit & Health Overview Form */}
    <Modal visible={startFormJob !== null} transparent animationType="slide" onRequestClose={() => setStartFormJob(null)}>
      <View style={{ flex: 1, backgroundColor: "rgba(15,10,36,0.45)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: "88%" }}>
          <ScrollView>
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#17143A" }}>Start Visit · Patient Health Check</Text>
            <Text style={{ fontSize: 12.5, color: "#667085", marginTop: 2 }}>
              Fill basic patient details, disease check, and 2 starting photos before starting care.
            </Text>

            {startFormJob ? (
              <View style={{ marginTop: 10, backgroundColor: "#F8F6FF", borderRadius: 12, padding: 10, borderWidth: 1, borderColor: "#E4DFF5" }}>
                <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#3F1FA8" }}>
                  Patient: {startFormJob.patient_name || "Patient"} · {startFormJob.area}
                </Text>
                <Text style={{ fontSize: 12, color: "#4B5565", marginTop: 2 }}>
                  {startFormJob.start_date} · {startFormJob.start_time} · {startFormJob.duration_text}
                </Text>
                {startFormJob.patient_address ? (
                  <Text style={{ fontSize: 12, color: "#667085", marginTop: 2 }}>
                    Address: {startFormJob.patient_address}
                  </Text>
                ) : null}
                {startFormJob.patient_phone ? (
                  <Text style={{ fontSize: 12, color: "#667085", marginTop: 2 }}>
                    Phone: {startFormJob.patient_phone}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Patient Age</Text>
            <TextInput
              value={startAge}
              onChangeText={setStartAge}
              keyboardType="number-pad"
              placeholder="e.g. 64"
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Patient Gender</Text>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
              {(["Female", "Male", "Other"] as const).map((g) => (
                <TouchableOpacity
                  key={g}
                  onPress={() => setStartGender(g)}
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 10,
                    alignItems: "center",
                    backgroundColor: startGender === g ? "#3F1FA8" : "#F3EFFE",
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: startGender === g ? "#FFFFFF" : "#3F1FA8" }}>{g}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Health Overview</Text>
            <TextInput
              value={startHealth}
              onChangeText={setStartHealth}
              placeholder="e.g. Stable, vitals normal, needs mobility help"
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Any Disease / Medical Condition?</Text>
            <TextInput
              value={startDisease}
              onChangeText={setStartDisease}
              placeholder="e.g. Diabetes, BP, Post-surgery recovery, None"
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Needs Any Extra Care?</Text>
            <TextInput
              value={startNeedsCare}
              onChangeText={setStartNeedsCare}
              placeholder="e.g. No extra care / Needs wound dressing"
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Nurse Notes (How Patient Feels)</Text>
            <TextInput
              value={startNotes}
              onChangeText={setStartNotes}
              multiline
              placeholder="Write patient details and observations..."
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13, minHeight: 56 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Live Starting Photo 1 (Camera Only)</Text>
            <TouchableOpacity
              onPress={async () => {
                const res = await takeLivePhotoDataUrl();
                if (res) {
                  setStartPhotoUrl(res.dataUrl);
                  setStartPhotoTakenAt(res.takenAt);
                }
              }}
              style={{ marginTop: 6, backgroundColor: "#3F1FA8", borderRadius: 10, paddingVertical: 11, alignItems: "center" }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" }}>Take Live Photo 1</Text>
            </TouchableOpacity>
            {startPhotoUrl ? (
              <View style={{ marginTop: 8 }}>
                <Image source={{ uri: startPhotoUrl }} style={{ width: "100%", height: 120, borderRadius: 12 }} />
                {startPhotoTakenAt ? (
                  <Text style={{ fontSize: 11, color: "#4520B8", fontWeight: "700", marginTop: 3 }}>
                    Captured: {startPhotoTakenAt}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Live Starting Photo 2 (Camera Only)</Text>
            <TouchableOpacity
              onPress={async () => {
                const res = await takeLivePhotoDataUrl();
                if (res) {
                  setStartPhoto2Url(res.dataUrl);
                  setStartPhoto2TakenAt(res.takenAt);
                }
              }}
              style={{ marginTop: 6, backgroundColor: "#3F1FA8", borderRadius: 10, paddingVertical: 11, alignItems: "center" }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" }}>Take Live Photo 2</Text>
            </TouchableOpacity>
            {startPhoto2Url ? (
              <View style={{ marginTop: 8 }}>
                <Image source={{ uri: startPhoto2Url }} style={{ width: "100%", height: 120, borderRadius: 12 }} />
                {startPhoto2TakenAt ? (
                  <Text style={{ fontSize: 11, color: "#4520B8", fontWeight: "700", marginTop: 3 }}>
                    Captured: {startPhoto2TakenAt}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                onPress={() => setStartFormJob(null)}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: "#F3EFFE", alignItems: "center" }}
              >
                <Text style={{ fontWeight: "700", color: "#3F1FA8" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={careJobBusyId === startFormJob?.care_request_id}
                onPress={async () => {
                  if (!startFormJob) return;
                  setCareJobBusyId(startFormJob.care_request_id);
                  try {
                    await startStaffCareJob(token, startFormJob.care_request_id, {
                      start_photo_data_url: startPhotoUrl,
                      start_photo_2_data_url: startPhoto2Url,
                      start_photo_taken_at: startPhotoTakenAt,
                      start_photo_2_taken_at: startPhoto2TakenAt,
                      patient_age: startAge,
                      patient_gender: startGender,
                      health_overview: startHealth,
                      disease_details: startDisease,
                      needs_extra_care: startNeedsCare,
                      start_notes: startNotes,
                    });
                    setStartFormJob(null);
                    await load(true);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Could not start visit");
                  } finally {
                    setCareJobBusyId(null);
                  }
                }}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: "#3F1FA8", alignItems: "center" }}
              >
                <Text style={{ fontWeight: "800", color: "#FFFFFF" }}>Submit &amp; Start</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>

    {/* Scenario 2: End / Evening Visit Completion Form */}
    <Modal visible={endFormJob !== null} transparent animationType="slide" onRequestClose={() => setEndFormJob(null)}>
      <View style={{ flex: 1, backgroundColor: "rgba(15,10,36,0.45)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: "88%" }}>
          <ScrollView>
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#17143A" }}>Complete Visit · Evening Summary</Text>
            <Text style={{ fontSize: 12.5, color: "#667085", marginTop: 2 }}>
              Record how long you stayed, patient&apos;s final health, feedback, and 2 completion photos.
            </Text>

            {endFormJob ? (
              <View style={{ marginTop: 10, backgroundColor: "#ECFDF5", borderRadius: 12, padding: 10, borderWidth: 1, borderColor: "#ABEFC6" }}>
                <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#065F46" }}>
                  Patient: {endFormJob.patient_name || "Patient"} · {endFormJob.area}
                </Text>
                {endFormJob.visit_summary?.health_overview ? (
                  <Text style={{ fontSize: 12, color: "#047857", marginTop: 2 }}>
                    Start check: {endFormJob.visit_summary.patient_gender || ""} · {endFormJob.visit_summary.health_overview}
                    {endFormJob.visit_summary.disease_details ? ` · ${endFormJob.visit_summary.disease_details}` : ""}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>How Long Did You Stay?</Text>
            <TextInput
              value={endStayDuration}
              onChangeText={setEndStayDuration}
              placeholder="e.g. 10 hours (08:00 PM - 06:00 AM)"
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Patient Health After Visit</Text>
            <TextInput
              value={endHealth}
              onChangeText={setEndHealth}
              placeholder="e.g. Vitals normal, rested comfortably"
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13 }}
            />

            <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Feedback About the Visit</Text>
            <TextInput
              value={endFeedback}
              onChangeText={setEndFeedback}
              multiline
              placeholder="Write care summary and visit feedback..."
              style={{ marginTop: 6, borderWidth: 1, borderColor: "#E4DFF5", borderRadius: 12, padding: 10, fontSize: 13, minHeight: 70 }}
            />

            {!endIsEdit ? (
              <>
                <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Live Completion Photo 1 (Camera Only)</Text>
                <TouchableOpacity
                  onPress={async () => {
                    const res = await takeLivePhotoDataUrl();
                    if (res) {
                      setEndPhotoUrl(res.dataUrl);
                      setEndPhotoTakenAt(res.takenAt);
                    }
                  }}
                  style={{ marginTop: 6, backgroundColor: "#18845B", borderRadius: 10, paddingVertical: 11, alignItems: "center" }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" }}>Take Live Photo 1</Text>
                </TouchableOpacity>
                {endPhotoUrl ? (
                  <View style={{ marginTop: 8 }}>
                    <Image source={{ uri: endPhotoUrl }} style={{ width: "100%", height: 120, borderRadius: 12 }} />
                    {endPhotoTakenAt ? (
                      <Text style={{ fontSize: 11, color: "#18845B", fontWeight: "700", marginTop: 3 }}>
                        Captured: {endPhotoTakenAt}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A", marginTop: 12 }}>Live Completion Photo 2 (Camera Only)</Text>
                <TouchableOpacity
                  onPress={async () => {
                    const res = await takeLivePhotoDataUrl();
                    if (res) {
                      setEndPhoto2Url(res.dataUrl);
                      setEndPhoto2TakenAt(res.takenAt);
                    }
                  }}
                  style={{ marginTop: 6, backgroundColor: "#18845B", borderRadius: 10, paddingVertical: 11, alignItems: "center" }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" }}>Take Live Photo 2</Text>
                </TouchableOpacity>
                {endPhoto2Url ? (
                  <View style={{ marginTop: 8 }}>
                    <Image source={{ uri: endPhoto2Url }} style={{ width: "100%", height: 120, borderRadius: 12 }} />
                    {endPhoto2TakenAt ? (
                      <Text style={{ fontSize: 11, color: "#18845B", fontWeight: "700", marginTop: 3 }}>
                        Captured: {endPhoto2TakenAt}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}

            <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                onPress={() => setEndFormJob(null)}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: "#F3EFFE", alignItems: "center" }}
              >
                <Text style={{ fontWeight: "700", color: "#3F1FA8" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={careJobBusyId === endFormJob?.care_request_id}
                onPress={async () => {
                  if (!endFormJob) return;
                  setCareJobBusyId(endFormJob.care_request_id);
                  try {
                    if (endIsEdit) {
                      await editStaffCareReport(token, endFormJob.care_request_id, {
                        care_notes: endFeedback,
                        stay_duration_text: endStayDuration,
                        final_health_status: endHealth,
                        visit_feedback: endFeedback,
                      });
                    } else {
                      await completeStaffCareJob(token, endFormJob.care_request_id, {
                        care_notes: endFeedback,
                        completion_photo_data_url: endPhotoUrl,
                        completion_photo_2_data_url: endPhoto2Url,
                        completion_photo_taken_at: endPhotoTakenAt,
                        completion_photo_2_taken_at: endPhoto2TakenAt,
                        stay_duration_text: endStayDuration,
                        final_health_status: endHealth,
                        visit_feedback: endFeedback,
                      });
                    }
                    setEndFormJob(null);
                    await load(true);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Could not save visit");
                  } finally {
                    setCareJobBusyId(null);
                  }
                }}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: "#18845B", alignItems: "center" }}
              >
                <Text style={{ fontWeight: "800", color: "#FFFFFF" }}>
                  {endIsEdit ? "Save Changes" : "Submit & Complete"}
                </Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  offlineBanner: {
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  offlineBannerText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#92400E",
  },
  syncingBanner: {
    backgroundColor: "#EDE7FF",
    paddingHorizontal: 14,
    paddingVertical: 7,
    alignItems: "center",
  },
  syncingBannerText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#4B27B8",
  },
  hero: {
    paddingHorizontal: 16,
    paddingBottom: 20,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: "hidden",
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  logoTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  bellBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  bellBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  bellBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
  },
  greetingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 8,
  },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 16,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  dateLabel: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "rgba(255,255,255,0.85)",
  },
  greetingTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  visitsLeftText: {
    fontSize: 14,
    fontWeight: "600",
    color: "rgba(255,255,255,0.92)",
    marginBottom: 14,
  },
  nextCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 28,
    paddingVertical: 20,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.92)",
    shadowColor: "#1E1147",
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 7,
  },
  noVisitsTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#1E1540",
    textAlign: "center",
    marginBottom: 6,
  },
  noVisitsBody: {
    fontSize: 14.5,
    color: "#5B5478",
    textAlign: "center",
    lineHeight: 21,
    paddingHorizontal: 8,
  },
  noVisitsCountHighlight: {
    color: "#B3261E",
    fontWeight: "800",
  },
  fillPendingBtnOuter: {
    marginTop: 18,
    width: "100%",
    borderRadius: 18,
    backgroundColor: "#5B33D6",
    shadowColor: "#3F1FA8",
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  fillPendingBtn: {
    width: "100%",
    minHeight: 54,
    borderRadius: 18,
    backgroundColor: "#5B33D6",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  fillPendingBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
    textAlign: "center",
    lineHeight: 20,
  },
  nextCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  nextCardEyebrow: {
    fontSize: 11.5,
    fontWeight: "800",
    color: "#6D42E8",
    letterSpacing: 0.6,
  },
  nextTimeChip: {
    backgroundColor: "#EDE7FF",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  nextTimeChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#4B27B8",
  },
  nextPatientName: {
    fontSize: 20,
    fontWeight: "800",
    color: "#1E1540",
    marginBottom: 2,
  },
  nextVisitType: {
    fontSize: 13.5,
    fontWeight: "500",
    color: "#5B5478",
    marginBottom: 4,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 14,
  },
  locationText: {
    flex: 1,
    fontSize: 13,
    color: "#5B5478",
  },
  primaryActionBtn: {
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: "#5B33D6",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  primaryActionText: {
    fontSize: 15.5,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  secondaryActionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  secondaryActionBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  secondaryActionText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#4B27B8",
  },
  summaryRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 16,
  },
  summaryTile: {
    flex: 1,
    borderRadius: 18,
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#3F1FA8",
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  summaryIconCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  summaryBigNum: {
    fontSize: 20,
    fontWeight: "800",
    marginBottom: 2,
  },
  summaryDenom: {
    fontSize: 13,
    fontWeight: "700",
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 13,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: "#1E1540",
  },
  seeAllText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#5B33D6",
  },
  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 16,
    marginBottom: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.9)",
    shadowColor: "#3F1FA8",
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  emptyIconTile: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: "#EFEBFD",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  emptyText: {
    flex: 1,
    fontSize: 14.5,
    color: "#5B5478",
  },
  visitCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    shadowColor: "#3F1FA8",
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  visitCardNext: {
    borderWidth: 1.5,
    borderColor: "#5B33D6",
  },
  visitCardNormal: {
    borderWidth: 1,
    borderColor: "#ECE8FA",
  },
  timeBlock: {
    width: 72,
    minHeight: 64,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  timeBlockNext: {
    backgroundColor: "#5B33D6",
  },
  timeBlockNormal: {
    backgroundColor: "#EFEBFD",
  },
  timeBlockMain: {
    fontSize: 15.5,
    fontWeight: "800",
  },
  timeBlockSub: {
    fontSize: 10.5,
    fontWeight: "600",
    marginTop: 2,
    textAlign: "center",
  },
  visitCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  visitPatientName: {
    flex: 1,
    fontSize: 16,
    fontWeight: "700",
    color: "#1E1540",
  },
  statusTag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  statusTagText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  visitSub: {
    fontSize: 13,
    color: "#5B5478",
    marginTop: 2,
  },
  locationRowCompact: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 3,
  },
  visitLocText: {
    flex: 1,
    fontSize: 12.5,
    color: "#5B5478",
  },
  dayGroupLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#5B5478",
    letterSpacing: 0.5,
    marginBottom: 6,
    paddingHorizontal: 2,
  },
  comingCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.9)",
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    shadowColor: "#3F1FA8",
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  comingTimeBlock: {
    width: 66,
    minHeight: 58,
    borderRadius: 16,
    backgroundColor: "#EFEBFD",
    alignItems: "center",
    justifyContent: "center",
  },
  comingTimeMain: {
    fontSize: 15,
    fontWeight: "800",
    color: "#3F1FA8",
  },
  comingTimeAp: {
    fontSize: 11,
    fontWeight: "700",
    color: "#5B5478",
    marginTop: 1,
  },
  comingStatusPill: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  comingStatusText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
});
