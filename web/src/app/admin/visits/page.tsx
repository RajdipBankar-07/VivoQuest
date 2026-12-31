"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, ChevronDown, ChevronUp, Clock, Download, FileText, MapPin, Search, Stethoscope, User, UserCheck } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AppShell from "@/components/AppShell";
import {
  Button,
  Card,
  ChartCard,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  Skeleton,
  StatusChip,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell } from "@/lib/formatters";

interface DischargeVisitRow {
  id: number;
  patient_id: number;
  patient_short_name: string;
  plan_id: number | null;
  care_request_id?: number | null;
  care_case_id?: number | null;
  care_case_number?: string | null;
  visit_number: number | null;
  visits_in_plan: number | null;
  nurse_id: number | null;
  nurse_short_name: string | null;
  staff_type?: string;
  doctor_id?: number | null;
  doctor_name?: string | null;
  visit_date: string;
  visit_time: string;
  service_state: string;
  service_city: string;
  service_area: string;
  display_status: string;
  raw_status: string;
  patient_accepted: boolean;
}

interface DischargePlanItem {
  id: number;
  patient_id: number;
  patient_short_name: string;
  status: string;
  visit_count: number;
  visit_pattern: string;
  service_state: string;
  service_city: string;
  service_area: string;
  proposed_schedule: Array<{ visit_number: number; visit_date: string; visit_time: string }>;
  matching_nurses: Array<{ id: number; display_name: string; distance_km: number; free_for_all: boolean }>;
  document_url: string;
  created_at: string | null;
}

interface VisitsSummaryPayload {
  today_ist: string;
  tab_counts: {
    yesterday?: number;
    today: number;
    tomorrow: number;
    day_after: number;
    this_week: number;
    this_month?: number;
    later: number;
    past?: number;
    completed: number;
    needs_attention: number;
    to_schedule: number;
    all?: number;
  };
  day_summary: {
    total: number;
    completed: number;
    ongoing: number;
    remaining: number;
    needs_nurse: number;
  };
  yesterday_summary?: {
    total: number;
    completed: number;
    ongoing: number;
    remaining: number;
    needs_nurse: number;
    problems: number;
  };
  state_counts?: Record<string, number>;
  city_counts: Record<string, number>;
  coming_days: Array<{ date: string; label: string; count: number }>;
  chart_days?: Array<{
    date: string;
    label: string;
    completed: number;
    ongoing: number;
    remaining: number;
    needs_nurse: number;
    problems: number;
    total: number;
  }>;
  doctors?: Array<{ id: number; full_name: string }>;
  patients?: Array<{ id: number; name: string }>;
  upcoming_dates?: Array<{ date: string; count: number }>;
  totals: {
    today: number;
    tomorrow: number;
    later: number;
    completed_month: number;
    not_assigned_all: number;
  };
  total: number;
  page: number;
  limit: number;
  items: DischargeVisitRow[];
}

interface NurseOption {
  id: number;
  full_name: string;
}

type DayTabKey =
  | "yesterday"
  | "today"
  | "tomorrow"
  | "day_after"
  | "this_week"
  | "this_month"
  | "later"
  | "past"
  | "completed"
  | "needs_attention"
  | "to_schedule"
  | "all";

function fmtChipDate(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export default function AdminVisitsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [dayTab, setDayTab] = useState<DayTabKey>("today");
  const [dateStr, setDateStr] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [areaFilter, setAreaFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const visitsListRef = useRef<HTMLDivElement | null>(null);
  const [staffTypeFilter, setStaffTypeFilter] = useState("all");
  const [nurseFilter, setNurseFilter] = useState("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const [patientFilter, setPatientFilter] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [page, setPage] = useState(1);

  const [summary, setSummary] = useState<VisitsSummaryPayload | null>(null);
  const [plans, setPlans] = useState<DischargePlanItem[]>([]);
  const [nurses, setNurses] = useState<NurseOption[]>([]);
  const [selectedPlanNurse, setSelectedPlanNurse] = useState<Record<number, number | "">>({});
  const [collapsedCities, setCollapsedCities] = useState<Record<string, boolean>>({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Confirm schedule all N visits & per-visit edits
  const [confirmPlan, setConfirmPlan] = useState<DischargePlanItem | null>(null);
  const [busySchedule, setBusySchedule] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [planEdits, setPlanEdits] = useState<
    Record<number, Array<{ visit_number: number; visit_date: string; visit_time: string; nurse_id: number | "" }>>
  >({});
  const [cancelPlanTarget, setCancelPlanTarget] = useState<DischargePlanItem | null>(null);
  const [cancelPlanReason, setCancelPlanReason] = useState("");
  const [busyCancelPlan, setBusyCancelPlan] = useState(false);

  // Side detail modal
  const [detailVisit, setDetailVisit] = useState<DischargeVisitRow | null>(null);
  const [assignNurseId, setAssignNurseId] = useState("");
  const [cancelVisitReason, setCancelVisitReason] = useState("");
  const [busyVisitAction, setBusyVisitAction] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [repFormat, setRepFormat] = useState<"pdf" | "csv">("pdf");
  const [repPeriod, setRepPeriod] = useState("today");
  const [repDate, setRepDate] = useState("");
  const [repState, setRepState] = useState("all");
  const [repCity, setRepCity] = useState("all");
  const [repArea, setRepArea] = useState("all");
  const [repStaffType, setRepStaffType] = useState("all");
  const [repStatus, setRepStatus] = useState("all");
  const [repNurse, setRepNurse] = useState("all");
  const [repDoctor, setRepDoctor] = useState("all");
  const [repPatient, setRepPatient] = useState("all");
  const [repBusy, setRepBusy] = useState(false);

  const loadAll = useCallback(
    async (token: string, silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const p = new URLSearchParams();
        p.set("day_tab", dayTab === "to_schedule" ? "today" : dayTab);
        if (dateStr) p.set("date_str", dateStr);
        p.set("state", stateFilter);
        p.set("city", cityFilter);
        p.set("area", areaFilter);
        p.set("status_filter", statusFilter);
        p.set("staff_type", staffTypeFilter);
        if (nurseFilter !== "all") p.set("nurse_id", nurseFilter);
        if (doctorFilter !== "all") p.set("doctor_id", doctorFilter);
        if (patientFilter !== "all") p.set("patient_id", patientFilter);
        if (planFilter !== "all") p.set("plan_id", planFilter);
        if (searchText.trim()) p.set("q", searchText.trim());
        p.set("page", String(page));
        p.set("limit", "50");

        const [sumRes, planRes, nurseRes] = await Promise.all([
          fetch(`${API_URL}/admin/visits/summary?${p.toString()}`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch(`${API_URL}/admin/discharge-plans`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch(`${API_URL}/admin/nurses`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (sumRes.status === 401 || sumRes.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!sumRes.ok) throw new Error("Failed to load visits.");
        const sumData: VisitsSummaryPayload = await sumRes.json();
        setSummary(sumData);

        if (planRes.ok) {
          const allPlans: DischargePlanItem[] = await planRes.json();
          const pendingPlans = allPlans.filter((pl) =>
            ["submitted", "in_review", "DRAFT"].includes(pl.status),
          );
          setPlans(pendingPlans);
          setSelectedPlanNurse((prev) => {
            const next = { ...prev };
            for (const pl of pendingPlans) {
              if (next[pl.id] === undefined && pl.matching_nurses.length > 0) {
                next[pl.id] = pl.matching_nurses[0].id;
              }
            }
            return next;
          });
        }
        if (nurseRes.ok) {
          const nRows = await nurseRes.json();
          setNurses(Array.isArray(nRows) ? nRows : []);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load visits.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [
      areaFilter,
      cityFilter,
      dateStr,
      dayTab,
      doctorFilter,
      nurseFilter,
      page,
      patientFilter,
      planFilter,
      router,
      searchText,
      staffTypeFilter,
      stateFilter,
      statusFilter,
    ],
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      clearSessionAndRedirect(router);
      return;
    }
    setUserName(sess.name || "VivoQuest Admin");
    loadAll(sess.token, false);
    const timer = window.setInterval(() => loadAll(sess.token, true), 60_000);
    return () => window.clearInterval(timer);
  }, [loadAll, router]);

  const groupedByCity = useMemo(() => {
    const map: Record<string, DischargeVisitRow[]> = {};
    for (const v of summary?.items || []) {
      const c = v.service_city || "Mumbai";
      if (!map[c]) map[c] = [];
      map[c].push(v);
    }
    return Object.entries(map);
  }, [summary?.items]);

  const allAreas = useMemo(() => {
    const s = new Set<string>();
    for (const v of summary?.items || []) {
      if (v.service_area) s.add(v.service_area);
    }
    return Array.from(s).sort();
  }, [summary?.items]);

  async function handleScheduleAllVisits() {
    if (!confirmPlan) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusySchedule(true);
    setError("");
    try {
      const pickedNurse = selectedPlanNurse[confirmPlan.id];
      const customRows = planEdits[confirmPlan.id];
      const visitsPayload = (customRows || confirmPlan.proposed_schedule).map((item) => ({
        visit_date: item.visit_date,
        visit_time: item.visit_time || "10:00 AM",
        nurse_id:
          "nurse_id" in item && item.nurse_id !== ""
            ? Number(item.nurse_id)
            : pickedNurse
              ? Number(pickedNurse)
              : null,
      }));
      const res = await fetch(`${API_URL}/admin/discharge-plans/${confirmPlan.id}/schedule`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ visits: visitsPayload }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => null);
        throw new Error(b?.detail || "Could not schedule visits.");
      }
      setNotice(`Scheduled ${visitsPayload.length} visits for ${confirmPlan.patient_short_name}.`);
      setConfirmPlan(null);
      await loadAll(sess.token, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule visits.");
    } finally {
      setBusySchedule(false);
    }
  }

  async function handleAssignSingleVisit() {
    if (!detailVisit || !assignNurseId) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyVisitAction(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/visits/${detailVisit.id}/assign-nurse`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ nurse_id: Number(assignNurseId) }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => null);
        throw new Error(b?.detail || "Could not assign nurse.");
      }
      setNotice(`Updated nurse for Visit #${detailVisit.id}.`);
      setDetailVisit(null);
      await loadAll(sess.token, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign nurse.");
    } finally {
      setBusyVisitAction(false);
    }
  }

  async function handleCancelPlan() {
    if (!cancelPlanTarget) return;
    const reason = cancelPlanReason.trim();
    if (reason.length < 3) {
      setError("Please enter a cancellation reason (at least 3 characters).");
      return;
    }
    const sess = getAdminSession();
    if (!sess) return;
    setBusyCancelPlan(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/discharge-plans/${cancelPlanTarget.id}/cancel`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => null);
        throw new Error(b?.detail || "Could not cancel plan.");
      }
      setNotice(`Cancelled discharge plan #${cancelPlanTarget.id}.`);
      setCancelPlanTarget(null);
      setCancelPlanReason("");
      await loadAll(sess.token, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel plan.");
    } finally {
      setBusyCancelPlan(false);
    }
  }

  async function handleCancelSingleVisit() {
    if (!detailVisit) return;
    const reason = cancelVisitReason.trim();
    if (!reason) {
      setError("Please enter a reason to cancel this visit.");
      return;
    }
    const sess = getAdminSession();
    if (!sess) return;
    setBusyVisitAction(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/visits/${detailVisit.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ status: "CANCELLED", change_reason: reason }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => null);
        throw new Error(b?.detail || "Could not cancel visit.");
      }
      setNotice(`Visit #${detailVisit.id} cancelled.`);
      setDetailVisit(null);
      setCancelVisitReason("");
      await loadAll(sess.token, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel visit.");
    } finally {
      setBusyVisitAction(false);
    }
  }

  function openReportModal() {
    setRepFormat("pdf");
    setRepPeriod(dayTab === "to_schedule" ? "today" : dayTab);
    setRepDate(dateStr);
    setRepState(stateFilter);
    setRepCity(cityFilter);
    setRepArea(areaFilter);
    setRepStaffType(staffTypeFilter);
    setRepStatus(statusFilter);
    setRepNurse(nurseFilter);
    setRepDoctor(doctorFilter);
    setRepPatient(patientFilter);
    setReportOpen(true);
  }

  async function handleDownloadReport() {
    const sess = getAdminSession();
    if (!sess || repBusy) return;
    setRepBusy(true);
    try {
      const p = new URLSearchParams();
      p.set("day_tab", repPeriod);
      if (repDate) p.set("date_str", repDate);
      p.set("state", repState);
      p.set("city", repCity);
      p.set("area", repArea);
      p.set("status_filter", repStatus);
      p.set("staff_type", repStaffType);
      if (repNurse !== "all") p.set("nurse_id", repNurse);
      if (repDoctor !== "all") p.set("doctor_id", repDoctor);
      if (repPatient !== "all") p.set("patient_id", repPatient);

      const tagParts = [
        repDate || repPeriod,
        repCity !== "all" ? repCity : repState !== "all" ? repState : null,
        repStaffType !== "all" ? repStaffType : null,
      ].filter(Boolean);

      if (repFormat === "pdf") {
        const res = await fetch(`${API_URL}/admin/visits/export-pdf?${p.toString()}`, {
          headers: { Authorization: `Bearer ${sess.token}` },
        });
        if (!res.ok) {
          setError("Could not generate PDF report.");
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `vivoquest-visits-${tagParts.join("-")}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        p.set("page", "1");
        p.set("limit", "500");
        const res = await fetch(`${API_URL}/admin/visits/summary?${p.toString()}`, {
          headers: { Authorization: `Bearer ${sess.token}` },
        });
        if (!res.ok) {
          setError("Could not export CSV report.");
          return;
        }
        const d: VisitsSummaryPayload = await res.json();
        const rows = d.items || [];
        const header = ["Visit ID", "Time", "Date", "Patient", "State", "City", "Area", "Staff Type", "Nurse", "Doctor", "Status", "Plan"];
        const lines = [header.map(csvSafeCell).join(",")];
        for (const r of rows) {
          lines.push(
            [
              `#${r.id}`,
              r.visit_time,
              r.visit_date,
              r.patient_short_name,
              r.service_state,
              r.service_city,
              r.service_area,
              r.staff_type === "non_nursing" ? "Non-Nursing" : "Nursing",
              r.nurse_short_name || "Not assigned",
              r.doctor_name || "—",
              r.display_status,
              r.plan_id ? `Plan #${r.plan_id} (${r.visit_number ?? ""}/${r.visits_in_plan ?? ""})` : "—",
            ]
              .map(csvSafeCell)
              .join(","),
          );
        }
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `vivoquest-visits-${tagParts.join("-")}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }
      setReportOpen(false);
    } finally {
      setRepBusy(false);
    }
  }

  const tc = summary?.tab_counts;
  const ds = summary?.day_summary;
  const totalDay = ds?.total || 0;
  const pctCompleted = totalDay ? Math.round(((ds?.completed || 0) / totalDay) * 100) : 0;
  const pctOngoing = totalDay ? Math.round(((ds?.ongoing || 0) / totalDay) * 100) : 0;
  const pctRemaining = totalDay ? Math.round(((ds?.remaining || 0) / totalDay) * 100) : 0;
  const chartDays = summary?.chart_days || [];
  const maxChartTotal = Math.max(1, ...chartDays.map((c) => c.total));
  const maxComing = Math.max(1, ...(summary?.coming_days || []).map((c) => c.count));

  return (
    <AppShell
      title="Visits"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="MANAGE"
        title="Visits"
        subtitle="Visits from discharge summary plans, by day and by city."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openReportModal}
              disabled={!summary}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DDD6F3] bg-white px-4 py-2 text-xs font-bold text-[#4520B8] shadow-xs transition hover:bg-[#FAF8FF] disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>Download Report</span>
            </button>
            <button
              type="button"
              onClick={() => setDayTab("needs_attention")}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#4520B8] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-95 cursor-pointer"
            >
              <UserCheck className="h-4 w-4 shrink-0" />
              <span>Assign visits</span>
            </button>
          </div>
        }
      />

      {notice && (
        <div className="mb-4 rounded-2xl border border-[#ABEFC6] bg-[#ECFDF3] px-4 py-2.5 text-sm font-semibold text-[#18845B]">
          {notice}
        </div>
      )}

      {/* Clean Date & Queue Tabs */}
      <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist" aria-label="Visits schedule tabs">
        {(
          [
            { key: "today", label: "Today", count: tc?.today ?? 0 },
            { key: "tomorrow", label: "Tomorrow", count: tc?.tomorrow ?? 0 },
            { key: "this_week", label: "This week", count: tc?.this_week ?? 0 },
            { key: "this_month", label: "This month", count: tc?.this_month ?? 0 },
            { key: "past", label: "Past", count: tc?.past ?? 0 },
            { key: "needs_attention", label: "Needs attention", count: tc?.needs_attention ?? 0 },
            { key: "to_schedule", label: "To schedule", count: tc?.to_schedule ?? plans.length },
            { key: "all", label: "All", count: tc?.all ?? 0 },
          ] as Array<{ key: DayTabKey; label: string; count: number }>
        ).map((t) => {
          const active = !dateStr && dayTab === t.key;
          const isSched = t.key === "to_schedule";
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setDateStr("");
                setDayTab(t.key);
                setPage(1);
              }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                active
                  ? "bg-[#4520B8] text-white shadow-xs"
                  : isSched
                    ? "border border-[#FDE68A] bg-[#FFF4E5] text-[#8A4B00]"
                    : "border border-[#E4DFF5] bg-white text-[#17143A] hover:bg-[#F3EFFE]"
              }`}
            >
              {t.label} <span className={active ? "text-white/90" : "opacity-80"}>{t.count}</span>
            </button>
          );
        })}

        <div className="ml-auto flex items-center gap-2">
          <input
            type="date"
            aria-label="Pick exact date"
            value={dateStr}
            onChange={(e) => {
              setDateStr(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17143A]"
          />
          {dateStr ? (
            <button
              type="button"
              onClick={() => setDateStr("")}
              className="rounded-full bg-[#F4F0FF] px-2.5 py-1 text-[11px] font-bold text-[#4520B8] hover:bg-[#EAE4FF]"
            >
              Clear date
            </button>
          ) : null}
        </div>
      </div>

      {/* Upcoming Dates Quick-Jump Bar */}
      {(summary?.upcoming_dates || []).length > 0 && dayTab !== "to_schedule" && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-[#667085] mr-1">Upcoming dates with visits:</span>
          {(summary?.upcoming_dates || []).map((ud) => {
            const active = dateStr === ud.date;
            return (
              <button
                key={ud.date}
                type="button"
                onClick={() => {
                  setDateStr(active ? "" : ud.date);
                  setPage(1);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                  active
                    ? "bg-[#4520B8] text-white"
                    : "border border-[#E4DFF5] bg-white text-[#4520B8] hover:bg-[#F3EFFE]"
                }`}
              >
                {fmtChipDate(ud.date)} ({ud.count})
              </button>
            );
          })}
        </div>
      )}

      {/* Pending Plans to Schedule (shown at top on Today or To schedule tab) */}
      {(dayTab === "to_schedule" || dayTab === "today") && plans.length > 0 && (
        <div className="mb-5 space-y-3">
          {plans.map((pl) => (
            <div
              key={pl.id}
              className="rounded-[20px] border border-[#FDBA74] bg-gradient-to-r from-[#FFF8F1] to-[#FFFDFB] p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#C2410C]">
                    New plan to schedule
                  </div>
                  <h2 className="mt-0.5 text-lg font-extrabold text-[#17143A]">
                    {pl.patient_short_name} · {pl.service_city}, {pl.service_area}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#667085]">
                    Discharge summary #{pl.id} · Doctor&apos;s plan: {pl.visit_count} visits,{" "}
                    {pl.visit_pattern}
                  </p>
                </div>
                <StatusChip status="Waiting for admin" />
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {(planEdits[pl.id] || pl.proposed_schedule).slice(0, 14).map((s) => (
                  <span
                    key={s.visit_number}
                    className="rounded-full bg-[#EAE4FF] px-3 py-1 text-[11px] font-bold text-[#3A1A9C]"
                  >
                    {s.visit_number} · {fmtChipDate(s.visit_date)}, {s.visit_time}
                  </span>
                ))}
              </div>

              {editingPlanId === pl.id && (
                <div className="mt-3 space-y-2 rounded-2xl border border-[#E4DFF5] bg-white p-3">
                  {(planEdits[pl.id] || []).map((row, rIdx) => (
                    <div key={row.visit_number} className="grid gap-2 sm:grid-cols-12 items-center text-xs">
                      <span className="font-bold text-[#4520B8] sm:col-span-2">Visit {row.visit_number}</span>
                      <input
                        type="date"
                        value={row.visit_date}
                        onChange={(e) =>
                          setPlanEdits((prev) => ({
                            ...prev,
                            [pl.id]: (prev[pl.id] || []).map((x, i) =>
                              i === rIdx ? { ...x, visit_date: e.target.value } : x,
                            ),
                          }))
                        }
                        className="rounded-lg border border-[#D9D2EE] px-2 py-1 sm:col-span-3"
                      />
                      <input
                        type="text"
                        value={row.visit_time}
                        onChange={(e) =>
                          setPlanEdits((prev) => ({
                            ...prev,
                            [pl.id]: (prev[pl.id] || []).map((x, i) =>
                              i === rIdx ? { ...x, visit_time: e.target.value } : x,
                            ),
                          }))
                        }
                        className="rounded-lg border border-[#D9D2EE] px-2 py-1 sm:col-span-3"
                      />
                      <select
                        value={row.nurse_id}
                        onChange={(e) =>
                          setPlanEdits((prev) => ({
                            ...prev,
                            [pl.id]: (prev[pl.id] || []).map((x, i) =>
                              i === rIdx ? { ...x, nurse_id: e.target.value ? Number(e.target.value) : "" } : x,
                            ),
                          }))
                        }
                        className="rounded-lg border border-[#D9D2EE] px-2 py-1 sm:col-span-4"
                      >
                        <option value="">Default nurse</option>
                        {pl.matching_nurses.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.display_name} ({n.distance_km} km)
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <select
                  aria-label={`Select nurse for Plan #${pl.id}`}
                  value={selectedPlanNurse[pl.id] ?? ""}
                  onChange={(e) =>
                    setSelectedPlanNurse((prev) => ({
                      ...prev,
                      [pl.id]: e.target.value ? Number(e.target.value) : "",
                    }))
                  }
                  className="rounded-xl border border-[#D9D2EE] bg-white px-3 py-2 text-xs font-bold text-[#17143A]"
                >
                  <option value="">Leave unassigned (Needs nurse)</option>
                  {pl.matching_nurses.map((n) => (
                    <option key={n.id} value={n.id}>
                      Nurse for all {pl.visit_count} visits: {n.display_name} (free, {n.distance_km} km)
                    </option>
                  ))}
                </select>

                <a
                  href={`${API_URL}${pl.document_url}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#F3EFFE] px-3.5 py-2 text-xs font-bold text-[#4520B8] hover:bg-[#EAE4FF]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Review document
                </a>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (editingPlanId === pl.id) {
                      setEditingPlanId(null);
                    } else {
                      setPlanEdits((prev) => ({
                        ...prev,
                        [pl.id]:
                          prev[pl.id] ||
                          pl.proposed_schedule.map((s) => ({
                            visit_number: s.visit_number,
                            visit_date: s.visit_date,
                            visit_time: s.visit_time || "10:00 AM",
                            nurse_id: selectedPlanNurse[pl.id] ?? "",
                          })),
                      }));
                      setEditingPlanId(pl.id);
                    }
                  }}
                >
                  {editingPlanId === pl.id ? "Done editing" : "Edit dates / nurses"}
                </Button>

                <Button variant="primary" size="sm" onClick={() => setConfirmPlan(pl)}>
                  Schedule all {pl.visit_count} visits
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setCancelPlanTarget(pl);
                    setCancelPlanReason("");
                  }}
                >
                  Cancel plan
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Day Summary Card */}
      {dayTab !== "to_schedule" && summary && (() => {
        const isFutureDate = Boolean(dateStr && dateStr > summary.today_ist);
        const isPastDate = Boolean(dateStr && dateStr < summary.today_ist);
        const whereList = Object.entries(summary.city_counts || {})
          .map(([c, n]) => `${c} (${n})`)
          .join(" · ");
        return (
        <Card className="mb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#17143A]">
              {isFutureDate
                ? `Scheduled for ${fmtChipDate(dateStr)}`
                : isPastDate
                  ? `Past Date · ${fmtChipDate(dateStr)}`
                  : dateStr
                    ? `Today · ${fmtChipDate(dateStr)}`
                    : dayTab === "today"
                      ? `Today, ${fmtChipDate(summary.today_ist)}`
                      : "Selected view summary"}
            </h2>
            <span className="text-xs font-semibold text-[#667085]">
              {isFutureDate
                ? `${totalDay} scheduled${whereList ? ` · Where: ${whereList}` : ""}`
                : `${ds?.completed ?? 0} of ${totalDay} visits completed`}
            </span>
          </div>

          <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-[#EFEAFF]">
            <div style={{ width: `${pctCompleted}%` }} className="bg-[#18845B]" />
            <div style={{ width: `${pctOngoing}%` }} className="bg-[#6D42E8]" />
            <div style={{ width: `${pctRemaining}%` }} className="bg-[#F59E0B]" />
          </div>

          {isFutureDate ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl bg-[#FAF8FF] p-3.5">
                <div className="text-xs font-semibold text-[#667085]">Total Scheduled</div>
                <div className="mt-1 text-2xl font-extrabold text-[#17143A]">{ds?.total ?? 0}</div>
              </div>
              <div className="rounded-2xl bg-[#ECFDF5] p-3.5">
                <div className="text-xs font-semibold text-[#18845B]">Assigned / Planned</div>
                <div className="mt-1 text-2xl font-extrabold text-[#18845B]">{ds?.remaining ?? 0}</div>
              </div>
              <div className="rounded-2xl bg-[#FEF2F2] p-3.5">
                <div className="text-xs font-semibold text-[#B42318]">Needs Nurse</div>
                <div className="mt-1 text-2xl font-extrabold text-[#B42318]">{ds?.needs_nurse ?? 0}</div>
              </div>
              <div className="rounded-2xl bg-[#F3EFFE] p-3.5">
                <div className="text-xs font-semibold text-[#4520B8]">Where Visits Are</div>
                <div className="mt-1 text-sm font-extrabold text-[#4520B8]">{whereList || "No visits scheduled"}</div>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { key: "all", label: "Total", count: ds?.total ?? 0, bg: "bg-[#FAF8FF]", text: "text-[#667085]", num: "text-[#17143A]", ring: "ring-[#4520B8]" },
                { key: "Completed", label: "Completed", count: ds?.completed ?? 0, bg: "bg-[#ECFDF5]", text: "text-[#18845B]", num: "text-[#18845B]", ring: "ring-[#18845B]" },
                { key: "Ongoing", label: "Ongoing now", count: ds?.ongoing ?? 0, bg: "bg-[#F3EFFE]", text: "text-[#4520B8]", num: "text-[#4520B8]", ring: "ring-[#4520B8]" },
                { key: "Confirmed", label: "Remaining", count: ds?.remaining ?? 0, bg: "bg-[#FFFBEB]", text: "text-[#8A4B00]", num: "text-[#8A4B00]", ring: "ring-[#D97706]" },
                { key: "problems", label: "Needs nurse / Problems", count: Math.max(ds?.needs_nurse ?? 0, (ds?.total ?? 0) - (ds?.completed ?? 0) - (ds?.ongoing ?? 0) - (ds?.remaining ?? 0)), bg: "bg-[#FEF2F2]", text: "text-[#B42318]", num: "text-[#B42318]", ring: "ring-[#D92D20]" },
              ].map((card) => {
                const active = statusFilter === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(card.key);
                      setPage(1);
                      visitsListRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className={`rounded-2xl ${card.bg} p-3.5 text-left transition hover:shadow-sm cursor-pointer ${
                      active ? `ring-2 ${card.ring}` : ""
                    }`}
                  >
                    <div className={`text-xs font-semibold ${card.text}`}>{card.label}</div>
                    <div className={`mt-1 text-2xl font-extrabold ${card.num}`}>{card.count}</div>
                  </button>
                );
              })}
            </div>
          )}
          {/* Balanced 12-col Analytics Row: Recharts 14-Day Chart (8 cols) + Yesterday & Totals (4 cols) */}
          <div className="mt-5 grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <ChartCard
                title={dateStr ? `14-Day Visits Trend around ${fmtChipDate(dateStr)}` : "14-Day Visits Trend (Past 7 Days → Next 7 Days)"}
                subtitle={dateStr ? `Centered on ${dateStr} — click any bar or Clear date to reset` : "Click any day bar to view visits for that exact date"}
              >
                <div className="h-[230px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartDays}
                      onClick={(state: any) => {
                        const clickedDate =
                          state?.activePayload?.[0]?.payload?.date ||
                          chartDays.find((d) => d.label === state?.activeLabel)?.date;
                        if (clickedDate) {
                          setDateStr((prev) => (prev === clickedDate ? "" : clickedDate));
                          setStatusFilter("all");
                          setPage(1);
                          visitsListRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E4DFF5" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#667085" }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#667085" }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="completed" name="Completed" stackId="v" fill="#18845B" />
                      <Bar dataKey="ongoing" name="Ongoing" stackId="v" fill="#4520B8" />
                      <Bar dataKey="remaining" name="Remaining" stackId="v" fill="#F59E0B" />
                      <Bar dataKey="problems" name="Problems / Needs Nurse" stackId="v" fill="#EF4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                {chartDays.some((d) => d.total > 0) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#EFEAFF] pt-2.5">
                    <span className="text-[11px] font-bold text-[#667085] mr-1">Dates in chart:</span>
                    {chartDays
                      .filter((d) => d.total > 0)
                      .map((d) => {
                        const active = dateStr === d.date;
                        return (
                          <button
                            key={d.date}
                            type="button"
                            onClick={() => {
                              setDateStr(active ? "" : d.date);
                              setStatusFilter("all");
                              setPage(1);
                              visitsListRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition cursor-pointer ${
                              active
                                ? "bg-[#4520B8] text-white"
                                : "border border-[#E4DFF5] bg-[#FAF8FF] text-[#17143A] hover:border-[#4520B8]"
                            }`}
                          >
                            {d.label} ({d.total})
                          </button>
                        );
                      })}
                  </div>
                )}
              </ChartCard>
            </div>

            <div className="space-y-4 lg:col-span-4">
              {summary?.yesterday_summary && (
                <Card title="Yesterday's Snapshot" subtitle="Completed vs remaining & problems">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-[#ECFDF5] p-2.5">
                      <div className="text-lg font-extrabold text-[#18845B]">{summary.yesterday_summary.completed}</div>
                      <div className="text-[11px] font-semibold text-[#18845B]">Completed</div>
                    </div>
                    <div className="rounded-xl bg-[#FFFBEB] p-2.5">
                      <div className="text-lg font-extrabold text-[#8A4B00]">{summary.yesterday_summary.remaining}</div>
                      <div className="text-[11px] font-semibold text-[#8A4B00]">Remaining</div>
                    </div>
                    <div className="rounded-xl bg-[#FEF2F2] p-2.5">
                      <div className="text-lg font-extrabold text-[#B42318]">{summary.yesterday_summary.problems}</div>
                      <div className="text-[11px] font-semibold text-[#B42318]">Problems</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDateStr("");
                      setDayTab("yesterday");
                      setPage(1);
                    }}
                    className="mt-3 w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] py-1.5 text-xs font-bold text-[#4520B8] hover:bg-[#F0EBFF]"
                  >
                    View Yesterday&apos;s Visits ({summary.yesterday_summary.total})
                  </button>
                </Card>
              )}

              <Card title="Quick Totals">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Today</dt>
                    <dd className="font-extrabold text-[#17143A]">{summary?.totals.today ?? 0}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Tomorrow</dt>
                    <dd className="font-extrabold text-[#17143A]">{summary?.totals.tomorrow ?? 0}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Month Done</dt>
                    <dd className="font-extrabold text-[#18845B]">{summary?.totals.completed_month ?? 0}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Unassigned</dt>
                    <dd className="font-extrabold text-[#B42318]">{summary?.totals.not_assigned_all ?? 0}</dd>
                  </div>
                </dl>
              </Card>
            </div>
          </div>
        </Card>
        );
      })()}

      {/* Unified Filter Card */}
      {dayTab !== "to_schedule" && summary && (
        <Card className="mb-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAFF] pb-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#667085]">Showing visits for:</span>
              <span className="rounded-full bg-[#EAE4FF] px-3 py-1 text-xs font-bold text-[#4520B8]">
                {dateStr
                  ? `${fmtChipDate(dateStr)} (${dateStr})`
                  : dayTab === "today"
                    ? `Today (${fmtChipDate(summary.today_ist || "")})`
                    : dayTab.replace(/_/g, " ").toUpperCase()}
              </span>
              {statusFilter !== "all" && (
                <span className="rounded-full bg-[#FEF2F2] px-2.5 py-1 text-[11px] font-bold text-[#B42318]">
                  Status: {statusFilter === "problems" ? "Needs nurse / Problems" : statusFilter}
                </span>
              )}
            </div>
            {dateStr && (
              <button
                type="button"
                onClick={() => {
                  setDateStr("");
                  setPage(1);
                }}
                className="rounded-full border border-[#D7CCF7] bg-white px-3 py-1 text-[11px] font-bold text-[#4520B8] hover:bg-[#F4F0FF]"
              >
                Clear date (show {dayTab})
              </button>
            )}
          </div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#667085]">Region / City:</span>
              <button
                type="button"
                onClick={() => {
                  setStateFilter("all");
                  setCityFilter("all");
                }}
                className={`rounded-full px-3 py-1 text-xs font-bold cursor-pointer ${
                  stateFilter === "all" && cityFilter === "all"
                    ? "bg-[#4520B8] text-white"
                    : "border border-[#E4DFF5] bg-white text-[#17143A]"
                }`}
              >
                All {ds?.total ?? 0}
              </button>
              {Object.entries(summary.state_counts || {}).map(([sName, sCount]) => (
                <button
                  key={sName}
                  type="button"
                  onClick={() => setStateFilter(stateFilter === sName ? "all" : sName)}
                  className={`rounded-full px-3 py-1 text-xs font-bold cursor-pointer ${
                    stateFilter === sName
                      ? "bg-[#4520B8] text-white"
                      : "border border-[#E4DFF5] bg-white text-[#17143A]"
                  }`}
                >
                  {sName} {sCount}
                </button>
              ))}
              {Object.entries(summary.city_counts).map(([cName, cCount]) => (
                <button
                  key={cName}
                  type="button"
                  onClick={() => setCityFilter(cityFilter === cName ? "all" : cName)}
                  className={`rounded-full px-3 py-1 text-xs font-bold cursor-pointer ${
                    cityFilter === cName
                      ? "bg-[#4520B8] text-white"
                      : "border border-[#E4DFF5] bg-white text-[#17143A]"
                  }`}
                >
                  {cName} {cCount}
                </button>
              ))}
            </div>

            {(stateFilter !== "all" ||
              cityFilter !== "all" ||
              areaFilter !== "all" ||
              staffTypeFilter !== "all" ||
              statusFilter !== "all" ||
              nurseFilter !== "all" ||
              doctorFilter !== "all" ||
              patientFilter !== "all" ||
              planFilter !== "all" ||
              searchText.trim() !== "") && (
              <button
                type="button"
                onClick={() => {
                  setStateFilter("all");
                  setCityFilter("all");
                  setAreaFilter("all");
                  setStaffTypeFilter("all");
                  setStatusFilter("all");
                  setNurseFilter("all");
                  setDoctorFilter("all");
                  setPatientFilter("all");
                  setPlanFilter("all");
                  setSearchText("");
                  setPage(1);
                }}
                className="rounded-full bg-[#F4F0FF] px-3 py-1 text-[11px] font-bold text-[#4520B8] hover:bg-[#EAE4FF]"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search patient, nurse, visit #..."
                aria-label="Search by patient or visit number"
                className="w-full rounded-xl border border-[#E4DFF5] bg-white py-2 pl-9 pr-3 text-xs focus:border-[#4520B8] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by area"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="all">Area: All</option>
              {allAreas.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>

            <select
              aria-label="Filter by staff type"
              value={staffTypeFilter}
              onChange={(e) => setStaffTypeFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="all">Role: All Staff</option>
              <option value="nursing">Nursing</option>
              <option value="non_nursing">Non-Nursing</option>
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="all">Status: All</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Pending patient acceptance">Pending patient acceptance</option>
              <option value="Ongoing">Ongoing</option>
              <option value="Visit done / report pending">Visit done / report pending</option>
              <option value="Completed">Completed</option>
              <option value="Needs nurse">Needs nurse</option>
              <option value="problems">Needs nurse / Problems</option>
              <option value="Not completed">Not completed</option>
              <option value="Cancelled">Cancelled</option>
            </select>

            <select
              aria-label="Filter by nurse"
              value={nurseFilter}
              onChange={(e) => setNurseFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="all">Nurse: All</option>
              {nurses.map((n) => (
                <option key={n.id} value={String(n.id)}>{n.full_name}</option>
              ))}
            </select>

            <select
              aria-label="Filter by doctor"
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="all">Doctor: All</option>
              {(summary.doctors || []).map((d) => (
                <option key={d.id} value={String(d.id)}>{d.full_name}</option>
              ))}
            </select>

            <select
              aria-label="Filter by patient"
              value={patientFilter}
              onChange={(e) => setPatientFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="all">Patient: All</option>
              {(summary.patients || []).map((pt) => (
                <option key={pt.id} value={String(pt.id)}>{pt.name}</option>
              ))}
            </select>

            <select
              aria-label="Filter by plan"
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="all">Plan: All</option>
              {Array.from(
                new Set((summary.items || []).map((v) => v.plan_id).filter(Boolean)),
              ).map((pid) => (
                <option key={pid} value={String(pid)}>Plan #{pid}</option>
              ))}
            </select>
          </div>
        </Card>
      )}

      {error && (
        <div className="mb-5">
          <ErrorState
            message={error}
            onRetry={() => {
              const s = getAdminSession();
              if (s) loadAll(s.token, false);
            }}
          />
        </div>
      )}

      {loading ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <Skeleton className="h-56 rounded-[20px]" />
            <Skeleton className="h-40 rounded-[20px]" />
          </div>
          <div className="space-y-4 lg:col-span-4">
            <Skeleton className="h-48 rounded-[20px]" />
            <Skeleton className="h-40 rounded-[20px]" />
          </div>
        </div>
      ) : (
        dayTab !== "to_schedule" && (
          <div className="space-y-4">
            {/* Full-Width Collapsible City Groups */}
            <div ref={visitsListRef} className="space-y-4">
              {groupedByCity.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={<Calendar className="h-7 w-7 text-[#4520B8]" />}
                    title="No discharge visits in this view"
                    description="Try another day tab or clear your filters."
                  />
                </Card>
              ) : (
                groupedByCity.map(([cName, cVisits]) => {
                  const isCollapsed = !!collapsedCities[cName];
                  const needsNurseCount = cVisits.filter((v) => v.display_status === "Needs nurse").length;
                  return (
                    <Card key={cName}>
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedCities((prev) => ({ ...prev, [cName]: !prev[cName] }))
                        }
                        className="flex w-full items-center justify-between text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-[#4520B8]" />
                          <span className="text-base font-extrabold text-[#17143A]">{cName}</span>
                          <span className="text-xs font-medium text-[#667085]">
                            {cVisits.length} visits{needsNurseCount > 0 ? ` · ${needsNurseCount} needs a nurse` : ""}
                          </span>
                        </div>
                        {isCollapsed ? (
                          <ChevronDown className="h-4 w-4 text-[#667085]" />
                        ) : (
                          <ChevronUp className="h-4 w-4 text-[#667085]" />
                        )}
                      </button>

                      {!isCollapsed && (
                        <div className="mt-4 flex flex-col gap-3">
                          {cVisits.map((v) => (
                            <div
                              key={v.id}
                              className="rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF]/70 p-4 transition hover:border-[#4520B8]/40 hover:bg-white hover:shadow-sm"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAFF] pb-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EAE4FF] text-[#4520B8]">
                                    <User className="h-3.5 w-3.5" />
                                  </span>
                                  <Link
                                    href={`/admin/patients/${v.patient_id}`}
                                    className="text-sm font-extrabold text-[#17143A] hover:text-[#4520B8] hover:underline"
                                    title="Open patient profile & location"
                                  >
                                    {v.patient_short_name}
                                  </Link>
                                  <span className="rounded-full bg-[#EAE4FF] px-2 py-0.5 text-[11px] font-bold text-[#4520B8]">
                                    Visit #{v.id}
                                  </span>
                                  <StatusChip status={v.display_status} />
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded-full border border-[#E4DFF5] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#4B5565]">
                                    {v.care_request_id ? "Extra Care" : "Home Care"}
                                  </span>
                                  {v.staff_type && (
                                    <span className="rounded-full border border-[#E4DFF5] bg-white px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#4B5565]">
                                      {v.staff_type.replace("_", " ")}
                                    </span>
                                  )}
                                  {v.care_case_id && v.care_case_number && (
                                    <Link
                                      href={`/admin/care-cases?case=${v.care_case_id}`}
                                      className="rounded-full bg-[#F4F0FF] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8] hover:bg-[#EAE4FF]"
                                    >
                                      {v.care_case_number}
                                    </Link>
                                  )}
                                </div>
                              </div>

                              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[1.15fr_1.25fr_1.25fr_auto] lg:items-center">
                                <div className="flex items-center gap-2.5 rounded-xl border border-[#EFEAFF] bg-white px-3 py-2">
                                  <Clock className="h-4 w-4 shrink-0 text-[#4520B8]" />
                                  <div className="min-w-0">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">Date &amp; Time</div>
                                    <div className="text-xs font-bold text-[#17143A]">{v.visit_date} · {v.visit_time}</div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2.5 rounded-xl border border-[#EFEAFF] bg-white px-3 py-2">
                                  <MapPin className="h-4 w-4 shrink-0 text-[#4520B8]" />
                                  <div className="min-w-0">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">Location</div>
                                    <div className="truncate text-xs font-bold text-[#17143A]">
                                      {v.service_area && v.service_city && v.service_area !== v.service_city
                                        ? `${v.service_area}, ${v.service_city}`
                                        : v.service_area || v.service_city}
                                    </div>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailVisit(v);
                                    setAssignNurseId(v.nurse_id ? String(v.nurse_id) : "");
                                  }}
                                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                                    v.nurse_short_name
                                      ? "border-[#D1FADF] bg-[#ECFDF5]/70 hover:bg-[#ECFDF5]"
                                      : "border-[#FECDCA] bg-[#FEF2F2]/80 hover:bg-[#FEF2F2]"
                                  }`}
                                  title="View or reassign nurse"
                                >
                                  <Stethoscope className={`h-4 w-4 shrink-0 ${v.nurse_short_name ? "text-[#18845B]" : "text-[#B42318]"}`} />
                                  <div className="min-w-0">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">Assigned Nurse</div>
                                    <div className={`truncate text-xs font-bold ${v.nurse_short_name ? "text-[#18845B]" : "text-[#B42318]"}`}>
                                      {v.nurse_short_name || "Needs nurse"}
                                    </div>
                                  </div>
                                </button>

                                <div className="flex items-center justify-end gap-2">
                                  <Link href={`/admin/patients/${v.patient_id}`}>
                                    <Button variant="secondary" size="sm">
                                      Profile
                                    </Button>
                                  </Link>
                                  <Button
                                    variant={v.display_status === "Needs nurse" ? "primary" : "secondary"}
                                    size="sm"
                                    onClick={() => {
                                      setDetailVisit(v);
                                      setAssignNurseId(v.nurse_id ? String(v.nurse_id) : "");
                                    }}
                                  >
                                    {v.display_status === "Needs nurse" ? "Assign" : "View"}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>
                  );
                })
              )}

              {summary && summary.total > summary.limit && (
                <div className="flex items-center justify-between rounded-2xl border border-[#E4DFF5] bg-white px-4 py-3 text-xs">
                  <span className="font-semibold text-[#667085]">
                    Page {summary.page} of {Math.ceil(summary.total / summary.limit)} ({summary.total} visits)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page * summary.limit >= summary.total}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* Confirm Schedule All N Visits */}
      <ConfirmDialog
        open={!!confirmPlan}
        title={`Schedule all ${confirmPlan?.visit_count ?? 0} visits?`}
        message={`This will create ${confirmPlan?.visit_count ?? 0} home visits in ${confirmPlan?.service_city}, ${confirmPlan?.service_area} and notify the patient and assigned nurse.`}
        confirmLabel={busySchedule ? "Scheduling..." : "Schedule all visits"}
        onCancel={() => setConfirmPlan(null)}
        onConfirm={handleScheduleAllVisits}
      />

      {/* Visit Detail & Nurse Assign Modal */}
      <Modal
        open={!!detailVisit}
        onClose={() => setDetailVisit(null)}
        title={`Visit #${detailVisit?.id ?? ""} · ${detailVisit?.patient_short_name ?? ""}`}
      >
        {detailVisit && (
          <div className="space-y-4 text-sm">
            <div className="rounded-2xl bg-[#FAF8FF] p-3.5 text-xs space-y-1">
              <div>
                <strong>Schedule:</strong> {detailVisit.visit_date} · {detailVisit.visit_time}
              </div>
              <div>
                <strong>Location:</strong> {detailVisit.service_city}, {detailVisit.service_area}
              </div>
              {detailVisit.plan_id && (
                <div>
                  <strong>Discharge plan:</strong> Plan #{detailVisit.plan_id} (Visit{" "}
                  {detailVisit.visit_number ?? "—"} of {detailVisit.visits_in_plan ?? "—"})
                  {detailVisit.care_case_id && detailVisit.care_case_number && (
                    <>
                      {" · "}
                      <Link
                        href={`/admin/care-cases?case=${detailVisit.care_case_id}`}
                        className="font-semibold text-[#4520B8] hover:underline"
                      >
                        Care case {detailVisit.care_case_number}
                      </Link>
                    </>
                  )}
                </div>
              )}
              <div>
                <strong>Status:</strong> {detailVisit.display_status}
              </div>
              <div className="pt-1 text-[#667085]">
                <strong>Timeline:</strong> Scheduled →{" "}
                {detailVisit.patient_accepted ? "Patient accepted" : "Pending patient acceptance"} →{" "}
                {detailVisit.display_status}
              </div>
            </div>

            <label className="block text-xs font-bold text-[#17143A]">
              Assign / Reassign Nurse
              <select
                value={assignNurseId}
                onChange={(e) => setAssignNurseId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
              >
                <option value="">Select a nurse</option>
                {nurses.map((n) => (
                  <option key={n.id} value={String(n.id)}>
                    {n.full_name}
                  </option>
                ))}
              </select>
            </label>

            {detailVisit.display_status !== "Completed" && detailVisit.display_status !== "Cancelled" && (
              <label className="block text-xs font-bold text-[#17143A]">
                Cancel visit reason
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={cancelVisitReason}
                    onChange={(e) => setCancelVisitReason(e.target.value)}
                    placeholder="Reason for cancellation"
                    className="flex-1 rounded-xl border border-[#D9D2EE] px-3 py-1.5 text-sm"
                  />
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={handleCancelSingleVisit}
                    disabled={!cancelVisitReason.trim() || busyVisitAction}
                  >
                    Cancel visit
                  </Button>
                </div>
              </label>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDetailVisit(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                onClick={handleAssignSingleVisit}
                disabled={!assignNurseId || busyVisitAction}
              >
                <UserCheck className="h-4 w-4" />
                {busyVisitAction ? "Saving..." : "Save nurse"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
      {/* Cancel Discharge Plan Modal */}
      <Modal
        open={!!cancelPlanTarget}
        onClose={() => setCancelPlanTarget(null)}
        title={`Cancel Discharge Plan #${cancelPlanTarget?.id ?? ""}?`}
      >
        <p className="text-sm text-[#667085]">
          Please provide a reason for cancelling this discharge plan. This action is recorded in the audit log.
        </p>
        <label className="mt-3 block text-xs font-bold text-[#17143A]">
          Reason
          <input
            type="text"
            value={cancelPlanReason}
            onChange={(e) => setCancelPlanReason(e.target.value)}
            placeholder="Reason for cancelling plan"
            className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
          />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setCancelPlanTarget(null)}>
            Keep plan
          </Button>
          <Button
            variant="danger"
            onClick={handleCancelPlan}
            disabled={cancelPlanReason.trim().length < 3 || busyCancelPlan}
          >
            {busyCancelPlan ? "Cancelling..." : "Confirm Cancel Plan"}
          </Button>
        </div>
      </Modal>

      {/* Unified Download Report Modal (PDF / CSV + Full Filters) */}
      <Modal
        open={reportOpen}
        onClose={() => !repBusy && setReportOpen(false)}
        title="Download Visits Report"
      >
        <div className="space-y-4">
          {/* Step 1: Choose Format */}
          <div>
            <div className="mb-1.5 text-xs font-bold text-[#17143A]">1. Choose Format</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setRepFormat("pdf")}
                className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-bold transition cursor-pointer ${
                  repFormat === "pdf"
                    ? "border-[#4520B8] bg-[#F4F0FF] text-[#4520B8] ring-2 ring-[#4520B8]/20"
                    : "border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
                }`}
              >
                <FileText className="h-4 w-4" />
                Branded PDF Report
              </button>
              <button
                type="button"
                onClick={() => setRepFormat("csv")}
                className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-bold transition cursor-pointer ${
                  repFormat === "csv"
                    ? "border-[#4520B8] bg-[#F4F0FF] text-[#4520B8] ring-2 ring-[#4520B8]/20"
                    : "border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
                }`}
              >
                <Download className="h-4 w-4" />
                CSV (Excel)
              </button>
            </div>
          </div>

          {/* Step 2: Apply Filters */}
          <div>
            <div className="mb-1.5 text-xs font-bold text-[#17143A]">2. Filter Report Scope</div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">Period</label>
                <select
                  value={repPeriod}
                  onChange={(e) => {
                    setRepPeriod(e.target.value);
                    setRepDate("");
                  }}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="today">Today</option>
                  <option value="tomorrow">Tomorrow</option>
                  <option value="this_week">Weekly (This week)</option>
                  <option value="this_month">Monthly (This month)</option>
                  <option value="past">Past visits</option>
                  <option value="needs_attention">Needs attention</option>
                  <option value="all">All dates</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">Exact Date (optional)</label>
                <input
                  type="date"
                  value={repDate}
                  onChange={(e) => setRepDate(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">Staff Role</label>
                <select
                  value={repStaffType}
                  onChange={(e) => setRepStaffType(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Staff (Nursing + Non-Nursing)</option>
                  <option value="nursing">Nursing Only</option>
                  <option value="non_nursing">Non-Nursing Only</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">Status</label>
                <select
                  value={repStatus}
                  onChange={(e) => setRepStatus(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Statuses</option>
                  <option value="Completed">Completed</option>
                  <option value="Ongoing">Ongoing</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Needs nurse">Needs nurse</option>
                  <option value="Not completed">Not completed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">State / Region</label>
                <select
                  value={repState}
                  onChange={(e) => setRepState(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All States</option>
                  {Object.keys(summary?.state_counts || {}).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">City / Location</label>
                <select
                  value={repCity}
                  onChange={(e) => setRepCity(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Cities</option>
                  {Object.keys(summary?.city_counts || {}).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">Area</label>
                <select
                  value={repArea}
                  onChange={(e) => setRepArea(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Areas</option>
                  {allAreas.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">Nurse</label>
                <select
                  value={repNurse}
                  onChange={(e) => setRepNurse(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Nurses</option>
                  {nurses.map((n) => (
                    <option key={n.id} value={String(n.id)}>{n.full_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">Doctor</label>
                <select
                  value={repDoctor}
                  onChange={(e) => setRepDoctor(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Doctors</option>
                  {(summary?.doctors || []).map((d) => (
                    <option key={d.id} value={String(d.id)}>{d.full_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#667085]">Patient</label>
                <select
                  value={repPatient}
                  onChange={(e) => setRepPatient(e.target.value)}
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Patients</option>
                  {(summary?.patients || []).map((pt) => (
                    <option key={pt.id} value={String(pt.id)}>{pt.name}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={repBusy} onClick={() => setReportOpen(false)}>
              Cancel
            </Button>
            <Button disabled={repBusy} onClick={handleDownloadReport}>
              {repBusy ? "Preparing..." : repFormat === "pdf" ? "Download PDF Report" : "Download CSV Report"}
            </Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
