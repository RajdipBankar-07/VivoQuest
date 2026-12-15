import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  MapPin,
  Navigation,
  Plus,
  WifiOff,
} from "lucide-react-native";
import {
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchNursePatientCheckins,
  fetchNursePatientOverview,
  fetchVisitPatientLocation,
  NurseOverviewCareTest,
  NurseOverviewReport,
  NursePatient,
  NursePatientOverviewResponse,
  NurseVisit,
  PatientCheckinItem,
  VisitPatientLocation,
} from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ErrorState, LoadingState } from "../../components/States";
import { AddExtraTestModal } from "../../components/nurse/AddExtraTestModal";
import { NurseSubScreenHeader } from "../../components/nurse/NurseSubScreenHeader";
import { getInitials } from "../../components/nurse/NurseSyncPill";
import { AppLang } from "../../i18n";
import { useNurseConnectivity } from "../../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate, formatFriendlyDateTime } from "../../utils/dateFormat";
import { getRescheduleStatusText } from "../../utils/visitStatus";

const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function getLocalIsoDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getShortDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return "";
  return DAYS_SHORT[new Date(y, m - 1, d).getDay()] || "";
}

function getMoodWord(mood: string): string {
  if (mood === "GOOD") return "Good";
  if (mood === "OKAY") return "Okay";
  return "Not well";
}

function parseNumeric(val: string | undefined): number | null {
  if (!val) return null;
  const cleaned = String(val).trim();
  if (cleaned.includes("/")) {
    const first = parseFloat(cleaned.split("/")[0]);
    return Number.isFinite(first) ? first : null;
  }
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

function findVitalInReport(
  report: NurseOverviewReport | undefined,
  testLabel: string,
  testKey: string
): { name: string; value: string; unit: string; highlight?: boolean } | undefined {
  if (!report?.vitals) return undefined;
  const lowLabel = testLabel.toLowerCase();
  const lowKey = testKey.toLowerCase();
  return report.vitals.find((v) => {
    const vn = v.name.toLowerCase();
    if (vn === lowLabel || vn === lowKey) return true;
    if (lowKey.includes("bp") && vn.includes("blood pressure")) return true;
    if (lowKey.includes("spo2") && vn.includes("spo2")) return true;
    if (lowKey.includes("temp") && vn.includes("temp")) return true;
    if (lowKey.includes("sugar") && vn.includes("sugar")) return true;
    return vn.includes(lowLabel) || lowLabel.includes(vn);
  });
}

function buildComparisonRows(
  carePlanTests: NurseOverviewCareTest[],
  beforeReport: NurseOverviewReport | undefined,
  latestReport: NurseOverviewReport | undefined
) {
  const rows: {
    key: string;
    label: string;
    unit: string;
    beforeVal: string;
    latestVal: string;
    latestHighlight: boolean;
    changeText: string;
    changeTone: "bad" | "neutral" | "ok" | "muted";
  }[] = [];

  const seen = new Set<string>();
  const allTests: NurseOverviewCareTest[] = [...carePlanTests];

  // Also include any vitals recorded in reports that aren't already in carePlanTests
  for (const rep of [latestReport, beforeReport]) {
    for (const v of rep?.vitals || []) {
      const k = v.name.toLowerCase();
      if (!allTests.some((t) => t.label.toLowerCase() === k || t.key.toLowerCase() === k)) {
        allTests.push({
          key: k,
          label: v.name,
          unit: v.unit || "",
          type: "number",
          normal_min: null,
          normal_max: null,
        });
      }
    }
  }

  for (const t of allTests) {
    const dedup = t.label.toLowerCase();
    if (seen.has(dedup)) continue;
    seen.add(dedup);

    const bVital = findVitalInReport(beforeReport, t.label, t.key);
    const lVital = findVitalInReport(latestReport, t.label, t.key);

    const kLower = (t.key || "").toLowerCase();
    const lLower = (t.label || "").toLowerCase();
    const isSystolic = kLower.includes("systolic") || lLower.includes("systolic");
    const isDiastolic = kLower.includes("diastolic") || lLower.includes("diastolic");

    const splitBpValue = (raw: unknown): string | null => {
      if (raw == null || raw === "") return null;
      const str = String(raw).trim();
      if ((isSystolic || isDiastolic) && str.includes("/")) {
        const parts = str.split("/");
        if (parts.length >= 2) {
          return (isSystolic ? parts[0] : parts[1]).trim();
        }
      }
      return str;
    };

    const beforeRawVal = splitBpValue(bVital?.value);
    const latestRawVal = splitBpValue(lVital?.value);

    const beforeVal = beforeRawVal ?? "—";
    const latestVal = latestRawVal ?? "Not done";

    const effMin =
      t.normal_min != null ? t.normal_min : isSystolic ? 90 : isDiastolic ? 60 : null;
    const effMax =
      t.normal_max != null ? t.normal_max : isSystolic ? 139 : isDiastolic ? 89 : null;

    const lNum = parseNumeric(latestRawVal ?? undefined);
    const bNum = parseNumeric(beforeRawVal ?? undefined);

    let latestHighlight = Boolean(lVital?.highlight);
    if ((isSystolic || isDiastolic) && lNum != null && (effMin != null || effMax != null)) {
      latestHighlight =
        (effMin != null && lNum < effMin) || (effMax != null && lNum > effMax);
    }

    let changeText = "—";
    let changeTone: "bad" | "neutral" | "ok" | "muted" = "muted";

    if (!latestRawVal) {
      changeText = "—";
      changeTone = "muted";
    } else if (latestHighlight) {
      let isLower = false;
      if (effMin != null && lNum != null && lNum < effMin) {
        isLower = true;
      } else if (effMax != null && lNum != null && lNum > effMax) {
        isLower = false;
      } else if (lNum != null && bNum != null) {
        isLower = lNum < bNum;
      }
      changeText = isLower ? "▼ Lower" : "▲ Higher";
      changeTone = "bad";
    } else {
      const hasRange =
        effMin != null || effMax != null || lLower.includes("blood pressure");
      if (!hasRange && lNum != null && bNum != null) {
        const diff = Number((lNum - bNum).toFixed(1));
        if (diff > 0) {
          changeText = `▲ +${diff}`;
          changeTone = "neutral";
        } else if (diff < 0) {
          changeText = `▼ ${diff}`;
          changeTone = "neutral";
        } else {
          changeText = "0";
          changeTone = "muted";
        }
      } else if (beforeRawVal) {
        changeText = "Normal";
        changeTone = "ok";
      }
    }

    rows.push({
      key: t.key || dedup,
      label: t.label,
      unit: t.unit || lVital?.unit || bVital?.unit || "",
      beforeVal,
      latestVal,
      latestHighlight,
      changeText,
      changeTone,
    });
  }

  return rows;
}

export default function NursePatientOverviewScreen({
  token,
  patientId,
  initialPatient,
  lang = "en",
  onBack,
  onSelectVisit,
  onStartVisit,
  onViewReport,
}: {
  token: string;
  patientId: number;
  initialPatient?: NursePatient | null;
  lang?: AppLang;
  onBack: () => void;
  onSelectVisit?: (visit: NurseVisit) => void;
  onStartVisit?: (visit: NurseVisit) => void;
  onViewReport?: (visit: NurseVisit) => void;
}) {
  const { isOnline } = useNurseConnectivity();
  const [overview, setOverview] = useState<NursePatientOverviewResponse | null>(null);
  const [checkins, setCheckins] = useState<PatientCheckinItem[]>([]);
  const [plans, setPlans] = useState<ApprovedPlanItem[]>([]);
  const [patientLocation, setPatientLocation] = useState<VisitPatientLocation | null>(null);
  const [showExtraTestModal, setShowExtraTestModal] = useState(false);
  const [confirmUnconfirmedStart, setConfirmUnconfirmedStart] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [ov, checkinsRes, plansRes] = await Promise.all([
          fetchNursePatientOverview(token, patientId, lang),
          fetchNursePatientCheckins(token, patientId, 14, lang).catch(() => [] as PatientCheckinItem[]),
          fetchApprovedPlans(token, patientId).catch(() => [] as ApprovedPlanItem[]),
        ]);
        setOverview(ov);
        setCheckins(checkinsRes);
        setPlans(plansRes);

        const targetVisitId = ov.is_cover_nurse
          ? ov.covered_visit?.id
          : ov.upcoming_visits[0]?.id;
        if (targetVisitId) {
          fetchVisitPatientLocation(token, targetVisitId)
            .then((loc) => setPatientLocation(loc))
            .catch(() => setPatientLocation(null));
        } else {
          setPatientLocation(null);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load patient overview");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, patientId, lang]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const patient = overview?.patient || (initialPatient
    ? {
        id: initialPatient.id,
        name: initialPatient.name,
        age: initialPatient.age,
        sex: initialPatient.sex,
        phone: initialPatient.phone,
        address: initialPatient.address,
        templates: initialPatient.templates || [],
      }
    : null);

  const isCover = Boolean(overview?.is_cover_nurse);
  const reports = overview?.completed_reports || [];
  const latestReport = reports.length > 0 ? reports[reports.length - 1] : undefined;
  const beforeReport = reports.length > 1 ? reports[reports.length - 2] : undefined;
  const hasComparison = Boolean(beforeReport && latestReport);

  const comparisonRows = useMemo(
    () =>
      buildComparisonRows(
        overview?.care_plan_tests || [],
        beforeReport,
        latestReport
      ),
    [overview?.care_plan_tests, beforeReport, latestReport]
  );

  const last7Days = useMemo(() => {
    const byDate = new Map<string, PatientCheckinItem>();
    for (const c of checkins) {
      if (!byDate.has(c.checkin_date)) byDate.set(c.checkin_date, c);
    }
    const arr: { iso: string; dayShort: string; item: PatientCheckinItem | null }[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      const iso = getLocalIsoDaysAgo(i);
      arr.push({ iso, dayShort: getShortDayLabel(iso), item: byDate.get(iso) || null });
    }
    return arr;
  }, [checkins]);

  const latestCheckin = checkins[0] || null;
  const approvedPlanItem = plans[0] || null;
  const latestPlan = approvedPlanItem?.plan;
  const planLines: { title: string; sub: string }[] = [];
  if (latestPlan) {
    for (const m of latestPlan.medicines || []) {
      planLines.push({
        title: `${m.name}${m.dose ? ` (${m.dose})` : ""}`,
        sub: m.timing || "",
      });
    }
    for (const n of latestPlan.nutrition_advice || []) {
      planLines.push({ title: n, sub: "" });
    }
  }

  const metaParts = patient
    ? [
        patient.age !== null && patient.age !== undefined ? String(patient.age) : "",
        patient.sex || "",
        patient.address || "",
      ].filter(Boolean)
    : [];

  function openAddressInMaps() {
    if (patientLocation?.lat != null && patientLocation?.lng != null) {
      Linking.openURL(
        `https://www.google.com/maps/search/?api=1&query=${patientLocation.lat},${patientLocation.lng}`
      ).catch(() => {});
      return;
    }
    const q = encodeURIComponent(patient?.address || patient?.name || "");
    if (!q) return;
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`).catch(() => {});
  }

  function makeVisitStub(visitId: number, dateStr: string, timeStr: string, status = "COMPLETED"): NurseVisit {
    return {
      id: visitId,
      patient_id: patientId,
      patient_name: patient?.name || `Patient #${patientId}`,
      patient_address: patient?.address || "",
      nurse_name: overview?.assigned_nurse_name || "",
      visit_date: dateStr,
      visit_time: timeStr,
      status,
      nurse_accepted: true,
      patient_accepted: true,
      change_reason: "",
    };
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#F5F3FF" }}>
      {/* Fixed Header */}
      <NurseSubScreenHeader title="Patient overview" onBack={onBack} />

      <ScrollView
        style={{ flex: 1, backgroundColor: "#F5F3FF" }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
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
            }}
          >
            <WifiOff size={15} color="#92400E" />
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#92400E" }}>
              Offline · showing saved patient data
            </Text>
          </View>
        ) : null}

        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading && !overview ? (
          <LoadingState count={4} />
        ) : patient ? (
          <>
            {/* Cover Nurse Yellow Banner */}
            {isCover && overview?.covered_visit ? (
              <View
                style={{
                  backgroundColor: "#FEF3C7",
                  borderRadius: 18,
                  borderWidth: 1,
                  borderColor: "#F5D076",
                  padding: 14,
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 10,
                }}
              >
                <AlertTriangle size={18} color="#92400E" style={{ marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: "800", color: "#78350F" }}>
                    You are covering this visit for {overview.assigned_nurse_name}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: "#78350F", marginTop: 4, lineHeight: 18 }}>
                    You can see this patient for the visit on{" "}
                    {formatFriendlyDateTime(
                      overview.covered_visit.visit_date,
                      overview.covered_visit.visit_time,
                      lang
                    )}{" "}
                    and the reports before it. Your access ends {overview.edit_window_hours} hours after the
                    visit. Your report goes to {overview.assigned_nurse_name}.
                  </Text>
                </View>
              </View>
            ) : null}

            {/* 1. Patient Card */}
            <View
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: 22,
                padding: 16,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                ...nurseTheme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                <View
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 26,
                    backgroundColor: "#5B33D6",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 18, fontWeight: "800", color: "#FFFFFF" }}>
                    {getInitials(patient.name)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 19, fontWeight: "800", color: nurseTheme.colors.ink }}>
                    {patient.name}
                  </Text>
                  {metaParts.length > 0 ? (
                    <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 2 }}>
                      {metaParts.join(" · ")}
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                    {(patient.templates || []).map((t) => (
                      <View
                        key={t.id}
                        style={{
                          backgroundColor: "#EDE7FF",
                          borderRadius: 999,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: "700", color: "#5B33D6" }}>
                          {t.name}
                        </Text>
                      </View>
                    ))}
                    {!isCover && (overview?.upcoming_visits?.length || 0) > 0 ? (
                      <View
                        style={{
                          backgroundColor: "#E6F6EC",
                          borderRadius: 999,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: "700", color: "#14693A" }}>
                          Next
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>
            </View>

            {/* Cover Nurse: YOUR VISIT Card */}
            {isCover && overview?.covered_visit ? (
              <View
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 22,
                  padding: 16,
                  borderWidth: 1,
                  borderColor: "#D8D2EC",
                  ...nurseTheme.shadow.card,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "800", color: "#5B33D6", letterSpacing: 0.8 }}>
                  YOUR VISIT
                </Text>
                <Text style={{ fontSize: 19, fontWeight: "800", color: nurseTheme.colors.ink, marginTop: 4 }}>
                  {formatFriendlyDateTime(
                    overview.covered_visit.visit_date,
                    overview.covered_visit.visit_time,
                    lang
                  )}
                </Text>
                {patient.address ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 }}>
                    <MapPin size={14} color="#5B33D6" />
                    <Text style={{ fontSize: 13, color: nurseTheme.colors.muted }}>{patient.address}</Text>
                  </View>
                ) : null}
                {!overview.covered_visit.patient_accepted ? (
                  <View
                    style={{
                      backgroundColor: "#FEF3C7",
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      marginTop: 10,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#92400E" }}>
                      Patient has not confirmed yet
                    </Text>
                  </View>
                ) : null}
                <TouchableOpacity
                  onPress={() => {
                    const v = overview.covered_visit!;
                    if (!v.patient_accepted) {
                      setConfirmUnconfirmedStart(true);
                      return;
                    }
                    if (onStartVisit) onStartVisit(v);
                    else if (onSelectVisit) onSelectVisit(v);
                  }}
                  style={{
                    marginTop: 12,
                    minHeight: 46,
                    borderRadius: 23,
                    backgroundColor: "#5B33D6",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>Start visit</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* 2. Visits Progress Bar (Assigned Nurse Only) */}
            {!isCover && overview && overview.total_planned_visits > 0 ? (
              <View
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 22,
                  padding: 16,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  ...nurseTheme.shadow.card,
                }}
              >
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                    Visits
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: nurseTheme.colors.muted }}>
                    {overview.completed_visits_count} done ·{" "}
                    {Math.max(0, overview.total_planned_visits - overview.completed_visits_count)} left
                  </Text>
                </View>

                <View style={{ flexDirection: "row", gap: 6, marginTop: 12 }}>
                  {Array.from({ length: overview.total_planned_visits }).map((_, idx) => {
                    const filled = idx < overview.completed_visits_count;
                    return (
                      <View
                        key={idx}
                        style={{
                          flex: 1,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: filled ? "#5B33D6" : "#EDE7FF",
                        }}
                      />
                    );
                  })}
                </View>

                <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 6 }}>
                  <Text style={{ fontSize: 11.5, color: nurseTheme.colors.muted }}>Visit 1</Text>
                  <Text style={{ fontSize: 11.5, color: nurseTheme.colors.muted }}>
                    Visit {overview.total_planned_visits}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* 3. How the patient is now (Comparison Table) */}
            {latestReport && comparisonRows.length > 0 ? (
              <View
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 22,
                  padding: 16,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  ...nurseTheme.shadow.card,
                }}
              >
                <Text style={{ fontSize: 16.5, fontWeight: "800", color: nurseTheme.colors.ink }}>
                  How the patient is now
                </Text>
                <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, marginTop: 3, lineHeight: 17 }}>
                  {hasComparison
                    ? `Before · ${formatFriendlyDate(beforeReport!.visit_date, lang)} · Latest · ${formatFriendlyDate(
                        latestReport.visit_date,
                        lang
                      )}. Compared with the normal range.`
                    : `Latest · ${formatFriendlyDate(latestReport.visit_date, lang)}. Compared with the normal range.`}
                </Text>

                {/* Table Header */}
                <View
                  style={{
                    flexDirection: "row",
                    marginTop: 12,
                    paddingBottom: 8,
                    borderBottomWidth: 1.5,
                    borderBottomColor: "#5B33D6",
                  }}
                >
                  <Text style={{ flex: 2, fontSize: 11, fontWeight: "800", color: "#5B33D6" }}>TEST</Text>
                  {hasComparison ? (
                    <Text style={{ flex: 1.1, fontSize: 11, fontWeight: "800", color: "#5B33D6", textAlign: "right" }}>
                      BEFORE
                    </Text>
                  ) : null}
                  <Text style={{ flex: 1.2, fontSize: 11, fontWeight: "800", color: "#5B33D6", textAlign: "right" }}>
                    LATEST
                  </Text>
                  {hasComparison ? (
                    <Text style={{ flex: 1.3, fontSize: 11, fontWeight: "800", color: "#5B33D6", textAlign: "right" }}>
                      CHANGE
                    </Text>
                  ) : null}
                </View>

                {/* Table Rows */}
                {comparisonRows.map((row, idx) => (
                  <View
                    key={row.key}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      paddingVertical: 10,
                      borderTopWidth: idx === 0 ? 0 : 1,
                      borderTopColor: "#EFEAF8",
                    }}
                  >
                    <View style={{ flex: 2, paddingRight: 6 }}>
                      <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.ink }}>
                        {row.label}
                      </Text>
                      {row.unit ? (
                        <Text style={{ fontSize: 11, color: nurseTheme.colors.muted }}>{row.unit}</Text>
                      ) : null}
                    </View>
                    {hasComparison ? (
                      <Text
                        style={{
                          flex: 1.1,
                          fontSize: 13,
                          color: nurseTheme.colors.muted,
                          textAlign: "right",
                        }}
                      >
                        {row.beforeVal}
                      </Text>
                    ) : null}
                    <Text
                      style={{
                        flex: 1.2,
                        fontSize: 13.5,
                        fontWeight: "700",
                        color: row.latestHighlight ? "#B3261E" : nurseTheme.colors.ink,
                        textAlign: "right",
                      }}
                    >
                      {row.latestVal}
                    </Text>
                    {hasComparison ? (
                      <Text
                        style={{
                          flex: 1.3,
                          fontSize: 12.5,
                          fontWeight: "700",
                          textAlign: "right",
                          color:
                            row.changeTone === "bad"
                              ? "#B3261E"
                              : row.changeTone === "neutral"
                              ? "#5B33D6"
                              : row.changeTone === "ok"
                              ? "#14693A"
                              : nurseTheme.colors.muted,
                        }}
                      >
                        {row.changeText}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}

            {/* 4. Visit Reports (newest last) */}
            {reports.length > 0 ? (
              <View style={{ gap: 10 }}>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "800",
                    color: nurseTheme.colors.muted,
                    letterSpacing: 0.8,
                  }}
                >
                  {isCover ? "EARLIER REPORTS" : "VISIT REPORTS"}
                </Text>
                {reports.map((r) => (
                  <View
                    key={r.visit_id}
                    style={{
                      backgroundColor: "#FFFFFF",
                      borderRadius: 20,
                      padding: 16,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      ...nurseTheme.shadow.card,
                    }}
                  >
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                          Visit {r.visit_number} · {formatFriendlyDate(r.visit_date, lang)}
                        </Text>
                        <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 2 }}>
                          Visited by {r.visited_by_name}
                        </Text>
                      </View>
                      <View
                        style={{
                          backgroundColor: r.covered_by_another_nurse ? "#FEF3C7" : "#E6F6EC",
                          borderRadius: 999,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: "700",
                            color: r.covered_by_another_nurse ? "#92400E" : "#14693A",
                          }}
                        >
                          {r.covered_by_another_nurse ? "Covered by another nurse" : "Done"}
                        </Text>
                      </View>
                    </View>

                    <TouchableOpacity
                      onPress={() => {
                        if (onViewReport) {
                          onViewReport(makeVisitStub(r.visit_id, r.visit_date, r.visit_time));
                        }
                      }}
                      style={{
                        marginTop: 12,
                        minHeight: 42,
                        borderRadius: 14,
                        backgroundColor: "#EDE7FF",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: "700", color: "#5B33D6" }}>
                        View visit report
                      </Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : null}

            {/* 5. Patient Check-In (7-day strip with word) */}
            <View
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: 22,
                padding: 16,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                ...nurseTheme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                  Patient check-in
                </Text>
                {latestCheckin ? (
                  <View
                    style={{
                      backgroundColor:
                        latestCheckin.mood === "NOT_WELL"
                          ? "#FDE8E6"
                          : latestCheckin.mood === "OKAY"
                          ? "#FEF3C7"
                          : "#E6F6EC",
                      borderRadius: 999,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: "700",
                        color:
                          latestCheckin.mood === "NOT_WELL"
                            ? "#A31F18"
                            : latestCheckin.mood === "OKAY"
                            ? "#92400E"
                            : "#14693A",
                      }}
                    >
                      {getMoodWord(latestCheckin.mood)} · {formatFriendlyDate(latestCheckin.checkin_date, lang)}
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text style={{ fontSize: 11, fontWeight: "700", color: nurseTheme.colors.muted, marginTop: 10 }}>
                LAST 7 DAYS
              </Text>

              <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 10 }}>
                {last7Days.map((d) => {
                  const mood = d.item?.mood;
                  const circleBg = !mood
                    ? "#EDE7FF"
                    : mood === "NOT_WELL"
                    ? "#B3261E"
                    : mood === "OKAY"
                    ? "#D97706"
                    : "#14693A";
                  return (
                    <View key={d.iso} style={{ alignItems: "center", flex: 1 }}>
                      <Text style={{ fontSize: 11, color: nurseTheme.colors.muted, marginBottom: 6 }}>
                        {d.dayShort}
                      </Text>
                      <View
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 14,
                          backgroundColor: circleBg,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {mood ? <Check size={14} color="#FFFFFF" strokeWidth={3} /> : null}
                      </View>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 11,
                          fontWeight: mood ? "700" : "500",
                          color: mood ? nurseTheme.colors.ink : nurseTheme.colors.muted,
                          marginTop: 5,
                        }}
                      >
                        {mood ? getMoodWord(mood) : "—"}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* 6. Approved Care Plan */}
            {planLines.length > 0 ? (
              <View
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 22,
                  padding: 16,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  ...nurseTheme.shadow.card,
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                  Approved care plan
                </Text>
                {approvedPlanItem?.approved_by_name ? (
                  <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, marginTop: 2 }}>
                    Approved by {approvedPlanItem.approved_by_name}
                  </Text>
                ) : null}
                <View style={{ marginTop: 10 }}>
                  {planLines.map((line, idx) => (
                    <View
                      key={idx}
                      style={{
                        flexDirection: "row",
                        alignItems: "flex-start",
                        gap: 10,
                        paddingVertical: 8,
                        borderTopWidth: idx === 0 ? 0 : 1,
                        borderTopColor: "#EFEAF8",
                      }}
                    >
                      <View
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          backgroundColor: "#EDE7FF",
                          alignItems: "center",
                          justifyContent: "center",
                          marginTop: 1,
                        }}
                      >
                        <Check size={13} color="#5B33D6" strokeWidth={2.5} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.ink }}>
                          {line.title}
                        </Text>
                        {line.sub ? (
                          <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, marginTop: 1 }}>
                            {line.sub}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* 7. Upcoming Visits (Assigned Nurse ONLY) */}
            {!isCover && overview ? (
              <View
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 22,
                  padding: 16,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  ...nurseTheme.shadow.card,
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink, marginBottom: 6 }}>
                  Upcoming visits ({overview.upcoming_visits.length})
                </Text>

                {overview.upcoming_visits.length === 0 ? (
                  <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                    No upcoming visits scheduled.
                  </Text>
                ) : (
                  overview.upcoming_visits.map((uv, idx) => {
                    const isCovered = uv.covered_by_another_nurse;
                    const isWaiting = uv.nurse_accepted && !uv.patient_accepted;
                    const isNext = idx === 0 && !isCovered;
                    const pillBg = isCovered || isWaiting ? "#FEF3C7" : isNext ? "#EDE7FF" : "#E6F6EC";
                    const pillTxt = isCovered || isWaiting ? "#92400E" : isNext ? "#5B33D6" : "#14693A";
                    const pillLabel = isCovered
                      ? `Covered by ${uv.covered_by_nurse_name || "another nurse"}`
                      : isNext
                      ? "Next"
                      : getRescheduleStatusText(uv, "nurse");

                    return (
                      <TouchableOpacity
                        key={uv.id}
                        onPress={() => {
                          if (onSelectVisit) {
                            onSelectVisit(makeVisitStub(uv.id, uv.visit_date, uv.visit_time, uv.status));
                          }
                        }}
                        style={{
                          paddingVertical: 10,
                          borderTopWidth: idx === 0 ? 0 : 1,
                          borderTopColor: "#EFEAF8",
                        }}
                      >
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.ink }}>
                            {formatFriendlyDateTime(uv.visit_date, uv.visit_time, lang)}
                          </Text>
                          <View
                            style={{
                              backgroundColor: pillBg,
                              borderRadius: 999,
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                            }}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: "700", color: pillTxt }}>
                              {pillLabel}
                            </Text>
                          </View>
                        </View>
                        {isCovered ? (
                          <Text style={{ fontSize: 12, color: nurseTheme.colors.muted, marginTop: 4 }}>
                            Another nurse will make this visit. She sees this patient only for that day.
                          </Text>
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                )}

                {overview.upcoming_visits.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => {
                      const first = overview.upcoming_visits[0];
                      if (onSelectVisit && first) {
                        onSelectVisit(makeVisitStub(first.id, first.visit_date, first.visit_time, first.status));
                      }
                    }}
                    style={{ marginTop: 8 }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: "700", color: "#5B33D6" }}>
                      Can't attend a visit? Open it and ask for a cover nurse.
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {/* 8. Bottom Buttons (NO Prepare visit button) */}
            <TouchableOpacity
              onPress={openAddressInMaps}
              style={{
                minHeight: 48,
                borderRadius: 16,
                backgroundColor: "#EDE7FF",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              <Navigation size={17} color="#5B33D6" strokeWidth={2.2} />
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#5B33D6" }}>
                Open address in Maps
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setShowExtraTestModal(true)}
              style={{
                minHeight: 48,
                borderRadius: 16,
                backgroundColor: "#FFFFFF",
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              <Plus size={17} color={nurseTheme.colors.ink} strokeWidth={2.2} />
              <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                Add extra test
              </Text>
            </TouchableOpacity>

            {isCover && overview ? (
              <View
                style={{
                  backgroundColor: "#EDE7FF",
                  borderRadius: 14,
                  padding: 12,
                }}
              >
                <Text style={{ fontSize: 12.5, color: "#4520B8", textAlign: "center", lineHeight: 18 }}>
                  Other visits, charges and messages of this patient are managed by{" "}
                  {overview.assigned_nurse_name} and are not shown to you.
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <AddExtraTestModal
        visible={showExtraTestModal}
        token={token}
        visitId={overview?.covered_visit?.id ?? null}
        patientId={patientId}
        lang={lang}
        onClose={() => setShowExtraTestModal(false)}
        onSaved={() => {
          setShowExtraTestModal(false);
          load(true);
        }}
      />
      <ConfirmDialog
        visible={confirmUnconfirmedStart}
        title="Patient has not confirmed yet"
        message="The patient has not confirmed this visit time yet. Are you sure you want to start?"
        confirmLabel="Start anyway"
        onCancel={() => setConfirmUnconfirmedStart(false)}
        onConfirm={() => {
          setConfirmUnconfirmedStart(false);
          const v = overview?.covered_visit;
          if (!v) return;
          if (onStartVisit) onStartVisit(v);
          else if (onSelectVisit) onSelectVisit(v);
        }}
      />
    </View>
  );
}
