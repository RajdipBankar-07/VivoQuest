"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, ChevronDown, ChevronUp, Download, FileText, Search, UserCheck } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Button,
  Card,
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
  care_case_id?: number | null;
  care_case_number?: string | null;
  visit_number: number | null;
  visits_in_plan: number | null;
  nurse_id: number | null;
  nurse_short_name: string | null;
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
    today: number;
    tomorrow: number;
    day_after: number;
    this_week: number;
    later: number;
    completed: number;
    needs_attention: number;
    to_schedule: number;
  };
  day_summary: {
    total: number;
    completed: number;
    ongoing: number;
    remaining: number;
    needs_nurse: number;
  };
  city_counts: Record<string, number>;
  coming_days: Array<{ date: string; label: string; count: number }>;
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
  | "today"
  | "tomorrow"
  | "day_after"
  | "this_week"
  | "later"
  | "completed"
  | "needs_attention"
  | "to_schedule";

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
  const [cityFilter, setCityFilter] = useState("all");
  const [areaFilter, setAreaFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [nurseFilter, setNurseFilter] = useState("all");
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

  const loadAll = useCallback(
    async (token: string, silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const p = new URLSearchParams();
        p.set("day_tab", dayTab === "to_schedule" ? "today" : dayTab);
        p.set("city", cityFilter);
        p.set("area", areaFilter);
        p.set("status_filter", statusFilter);
        if (nurseFilter !== "all") p.set("nurse_id", nurseFilter);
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
    [areaFilter, cityFilter, dayTab, nurseFilter, page, planFilter, router, searchText, statusFilter],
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

  function handleExportCsv() {
    const rows = summary?.items || [];
    const header = ["Visit ID", "Time", "Date", "Patient", "City", "Area", "Nurse", "Status", "Plan"];
    const lines = [header.map(csvSafeCell).join(",")];
    for (const r of rows) {
      lines.push(
        [
          `#${r.id}`,
          r.visit_time,
          r.visit_date,
          r.patient_short_name,
          r.service_city,
          r.service_area,
          r.nurse_short_name || "Not assigned",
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
    a.download = `visits-${dayTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const tc = summary?.tab_counts;
  const ds = summary?.day_summary;
  const totalDay = ds?.total || 0;
  const pctCompleted = totalDay ? Math.round(((ds?.completed || 0) / totalDay) * 100) : 0;
  const pctOngoing = totalDay ? Math.round(((ds?.ongoing || 0) / totalDay) * 100) : 0;
  const pctRemaining = totalDay ? Math.round(((ds?.remaining || 0) / totalDay) * 100) : 0;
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
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={handleExportCsv}
              disabled={!summary || summary.items.length === 0}
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button variant="primary" onClick={() => setDayTab("needs_attention")}>
              Assign visits
            </Button>
          </div>
        }
      />

      {notice && (
        <div className="mb-4 rounded-2xl border border-[#ABEFC6] bg-[#ECFDF3] px-4 py-2.5 text-sm font-semibold text-[#18845B]">
          {notice}
        </div>
      )}

      {/* Date & Queue Tabs */}
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Visits schedule tabs">
        {(
          [
            { key: "today", label: "Today", count: tc?.today ?? 0 },
            { key: "tomorrow", label: "Tomorrow", count: tc?.tomorrow ?? 0 },
            { key: "day_after", label: "Day after", count: tc?.day_after ?? 0 },
            { key: "this_week", label: "This week", count: tc?.this_week ?? 0 },
            { key: "later", label: "Later", count: tc?.later ?? 0 },
            { key: "completed", label: "Completed", count: tc?.completed ?? 0 },
            { key: "needs_attention", label: "Needs attention", count: tc?.needs_attention ?? 0 },
            { key: "to_schedule", label: "To schedule", count: tc?.to_schedule ?? plans.length },
          ] as Array<{ key: DayTabKey; label: string; count: number }>
        ).map((t) => {
          const active = dayTab === t.key;
          const isSched = t.key === "to_schedule";
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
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
      </div>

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
      {dayTab !== "to_schedule" && summary && (
        <Card className="mb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#17143A]">
              {dayTab === "today" ? `Today, ${fmtChipDate(summary.today_ist)}` : "Selected view summary"}
            </h2>
            <span className="text-xs font-semibold text-[#667085]">
              {ds?.completed ?? 0} of {totalDay} visits completed
            </span>
          </div>

          <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-[#EFEAFF]">
            <div style={{ width: `${pctCompleted}%` }} className="bg-[#18845B]" />
            <div style={{ width: `${pctOngoing}%` }} className="bg-[#6D42E8]" />
            <div style={{ width: `${pctRemaining}%` }} className="bg-[#F59E0B]" />
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-2xl bg-[#FAF8FF] p-3.5">
              <div className="text-xs font-semibold text-[#667085]">Total</div>
              <div className="mt-1 text-2xl font-extrabold text-[#17143A]">{ds?.total ?? 0}</div>
            </div>
            <div className="rounded-2xl bg-[#ECFDF5] p-3.5">
              <div className="text-xs font-semibold text-[#18845B]">Completed</div>
              <div className="mt-1 text-2xl font-extrabold text-[#18845B]">{ds?.completed ?? 0}</div>
            </div>
            <div className="rounded-2xl bg-[#F3EFFE] p-3.5">
              <div className="text-xs font-semibold text-[#4520B8]">Ongoing now</div>
              <div className="mt-1 text-2xl font-extrabold text-[#4520B8]">{ds?.ongoing ?? 0}</div>
            </div>
            <div className="rounded-2xl bg-[#FFFBEB] p-3.5">
              <div className="text-xs font-semibold text-[#8A4B00]">Remaining</div>
              <div className="mt-1 text-2xl font-extrabold text-[#8A4B00]">{ds?.remaining ?? 0}</div>
            </div>
            <div className="rounded-2xl bg-[#FEF2F2] p-3.5">
              <div className="text-xs font-semibold text-[#B42318]">Needs nurse</div>
              <div className="mt-1 text-2xl font-extrabold text-[#B42318]">{ds?.needs_nurse ?? 0}</div>
            </div>
          </div>
        </Card>
      )}

      {/* City Tabs + Filters */}
      {dayTab !== "to_schedule" && summary && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#667085]">Maharashtra · cities with visits</span>
            <button
              type="button"
              onClick={() => setCityFilter("all")}
              className={`rounded-full px-3 py-1 text-xs font-bold cursor-pointer ${
                cityFilter === "all"
                  ? "bg-[#4520B8] text-white"
                  : "border border-[#E4DFF5] bg-white text-[#17143A]"
              }`}
            >
              All {ds?.total ?? 0}
            </button>
            {Object.entries(summary.city_counts).map(([cName, cCount]) => (
              <button
                key={cName}
                type="button"
                onClick={() => setCityFilter(cName)}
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

          <div className="mb-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
            <select
              aria-label="Filter by area"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold lg:col-span-2"
            >
              <option value="all">Area: All</option>
              {allAreas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold lg:col-span-2"
            >
              <option value="all">Status: All</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Pending patient acceptance">Pending patient acceptance</option>
              <option value="Ongoing">Ongoing</option>
              <option value="Visit done / report pending">Visit done / report pending</option>
              <option value="Completed">Completed</option>
              <option value="Needs nurse">Needs nurse</option>
              <option value="Cancelled">Cancelled</option>
            </select>

            <select
              aria-label="Filter by nurse"
              value={nurseFilter}
              onChange={(e) => setNurseFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold lg:col-span-2"
            >
              <option value="all">Nurse: All</option>
              {nurses.map((n) => (
                <option key={n.id} value={String(n.id)}>
                  {n.full_name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by plan"
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold lg:col-span-2"
            >
              <option value="all">Plan: All</option>
              {Array.from(
                new Set((summary.items || []).map((v) => v.plan_id).filter(Boolean)),
              ).map((pid) => (
                <option key={pid} value={String(pid)}>
                  Plan #{pid}
                </option>
              ))}
            </select>

            <div className="relative sm:col-span-2 lg:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search by patient or visit number"
                aria-label="Search by patient or visit number"
                className="w-full rounded-xl border border-[#E4DFF5] bg-white py-2 pl-9 pr-3 text-xs focus:border-[#4520B8] focus:outline-none"
              />
            </div>
          </div>
        </>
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
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left Collapsible City Groups */}
            <div className="space-y-4 lg:col-span-8">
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
                        <div className="mt-3 divide-y divide-[#EFEAFF]">
                          {cVisits.map((v) => (
                            <div
                              key={v.id}
                              className="flex flex-wrap items-center justify-between gap-3 py-3"
                            >
                              <div className="flex min-w-0 items-center gap-4">
                                <span className="w-16 shrink-0 text-xs font-bold text-[#17143A]">
                                  {v.visit_time}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-sm font-bold text-[#17143A]">
                                    {v.patient_short_name}
                                  </div>
                                  <div className="text-xs text-[#667085]">
                                    {v.service_area || v.service_city}
                                    {v.visit_number && v.visits_in_plan
                                      ? ` · Visit ${v.visit_number} of ${v.visits_in_plan}`
                                      : ""}
                                    {v.care_case_id && v.care_case_number ? (
                                      <>
                                        {" · "}
                                        <Link
                                          href={`/admin/care-cases?case=${v.care_case_id}`}
                                          className="font-semibold text-[#4520B8] hover:underline"
                                        >
                                          {v.care_case_number}
                                        </Link>
                                      </>
                                    ) : null}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-3">
                                <span
                                  className={`text-xs font-semibold ${
                                    v.nurse_short_name ? "text-[#17143A]" : "text-[#B42318]"
                                  }`}
                                >
                                  {v.nurse_short_name || "Not assigned"}
                                </span>
                                <StatusChip status={v.display_status} />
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

            {/* Right Column: Coming days + Totals + Info box */}
            <div className="space-y-4 lg:col-span-4">
              <Card title="Coming days" subtitle="Visits planned in the next 7 days">
                <div className="mt-2 flex h-36 items-end justify-between gap-2">
                  {(summary?.coming_days || []).map((d, idx) => {
                    const hPct = Math.max(8, Math.round((d.count / maxComing) * 100));
                    return (
                      <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                        <span className="text-[11px] font-bold text-[#17143A]">{d.count}</span>
                        <div className="flex h-24 w-full items-end justify-center">
                          <div
                            style={{ height: `${hPct}%` }}
                            className={`w-6 rounded-t-lg transition-all ${
                              idx === 0 ? "bg-[#4520B8]" : "bg-[#B7A1F7]"
                            }`}
                          />
                        </div>
                        <span className="text-[10px] font-medium text-[#667085]">{d.label}</span>
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card title="Totals">
                <dl className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Today</dt>
                    <dd className="font-extrabold text-[#17143A]">{summary?.totals.today ?? 0}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Tomorrow</dt>
                    <dd className="font-extrabold text-[#17143A]">{summary?.totals.tomorrow ?? 0}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Later</dt>
                    <dd className="font-extrabold text-[#17143A]">{summary?.totals.later ?? 0}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Completed this month</dt>
                    <dd className="font-extrabold text-[#18845B]">
                      {summary?.totals.completed_month ?? 0}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#667085]">Not assigned (all days)</dt>
                    <dd className="font-extrabold text-[#B42318]">
                      {summary?.totals.not_assigned_all ?? 0}
                    </dd>
                  </div>
                </dl>
              </Card>

              <div className="rounded-[20px] bg-[#F3EFFE] p-4 text-xs leading-relaxed text-[#3A1A9C]">
                <div className="font-extrabold text-[#17143A]">Where visits come from</div>
                <p className="mt-1">
                  When a patient scans a discharge summary, it waits under <strong>To schedule</strong>.
                  Pick a nurse and the visits from the doctor&apos;s plan are created here.
                </p>
              </div>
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
    </AppShell>
  );
}
