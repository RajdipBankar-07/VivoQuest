"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, CheckCircle2, Table as TableIcon, UserCheck } from "lucide-react";
import AppShell from "@/components/AppShell";
import VisitReportCard from "@/components/VisitReportCard";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatusChip,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface VisitRow {
  id: number;
  patient_id: number;
  patient_name: string;
  nurse_id: number | null;
  nurse_name: string;
  visit_date: string;
  visit_time: string;
  status: string;
  priority?: string;
  arrived_at?: string | null;
  finished_at?: string | null;
  actual_duration_minutes?: number | null;
  visit_total?: number;
  completed_at?: string | null;
  arrive_lat?: number | null;
  arrive_lng?: number | null;
  arrive_accuracy_m?: number | null;
  arrive_distance_m?: number | null;
  arrive_location_status?: string | null;
  arrive_distance_flagged?: boolean;
  finish_lat?: number | null;
  finish_lng?: number | null;
  finish_accuracy_m?: number | null;
  finish_location_status?: string | null;
}

interface AssignmentHistItem {
  id: number;
  visit_id: number;
  from_nurse: number | null;
  to_nurse: number | null;
  reason: string;
  at: string;
  kind: string;
}

interface NurseOption {
  id: number;
  full_name: string;
  email: string;
}

export default function AdminVisitsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [nurses, setNurses] = useState<NurseOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"table" | "calendar" | "overdue">("table");

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [nurseFilter, setNurseFilter] = useState("ALL");
  const [patientFilter, setPatientFilter] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [assignNurseId, setAssignNurseId] = useState("");
  const [assignBusy, setAssignBusy] = useState(false);
  const [confirmBulkAssignOpen, setConfirmBulkAssignOpen] = useState(false);
  const [historyByVisit, setHistoryByVisit] = useState<Record<number, AssignmentHistItem[]>>({});
  const [historyVisit, setHistoryVisit] = useState<VisitRow | null>(null);
  const [timelineVisit, setTimelineVisit] = useState<VisitRow | null>(null);
  const [overdueBusy, setOverdueBusy] = useState(false);
  const [prioBusyId, setPrioBusyId] = useState<number | null>(null);
  const [conflictInfo, setConflictInfo] = useState<{
    message: string;
    patientName?: string;
    conflictingDate?: string;
    conflictingTime?: string;
    suggestedSlots: string[];
  } | null>(null);
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" | "info" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadData = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [vRes, nRes] = await Promise.all([
        fetch(`${API_URL}/visits`, { headers }),
        fetch(`${API_URL}/admin/nurses`, { headers }),
      ]);
      if (vRes.status === 401 || vRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (vRes.ok) setVisits(await vRes.json());
      if (nRes.ok) setNurses(await nRes.json());
    } catch {
      setToast({ open: true, msg: "Could not load visits.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadData(sess.token);
  }, [loadData, router]);

  const uniquePatients = Array.from(
    new Map(visits.map((v) => [v.patient_id, v.patient_name || `Patient #${v.patient_id}`])).entries()
  );

  const filtered = visits.filter((v) => {
    if (statusFilter !== "ALL" && v.status !== statusFilter) return false;
    if (nurseFilter === "UNASSIGNED" && v.nurse_id !== null) return false;
    if (nurseFilter !== "ALL" && nurseFilter !== "UNASSIGNED" && String(v.nurse_id) !== nurseFilter) return false;
    if (patientFilter !== "ALL" && String(v.patient_id) !== patientFilter) return false;
    if (fromDate && v.visit_date < fromDate) return false;
    if (toDate && v.visit_date > toDate) return false;
    return true;
  });

  const unassignedVisits = visits.filter((v) => v.status === "UNASSIGNED");
  const selectedVisits = visits.filter((v) => selectedIds.includes(v.id));
  const selectedPatientIds = Array.from(new Set(selectedVisits.map((v) => v.patient_id)));

  function toggleSelect(v: VisitRow) {
    if (v.status !== "UNASSIGNED") return;
    setSelectedIds((prev) =>
      prev.includes(v.id) ? prev.filter((id) => id !== v.id) : [...prev, v.id]
    );
  }

  async function handleBulkAssign() {
    if (assignBusy || selectedIds.length === 0 || !assignNurseId) return;
    const sess = getAdminSession();
    if (!sess) return;
    setAssignBusy(true);
    setConflictInfo(null);
    try {
      const res = await fetch(`${API_URL}/admin/visits/bulk-assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ nurse_id: Number(assignNurseId), visit_ids: selectedIds }),
      });
      const data = await res.json();
      if (!res.ok) {
        const det = data?.detail;
        if (det && typeof det === "object") {
          setConflictInfo({
            message: det.message || "Schedule conflict detected.",
            patientName: det.patient_name,
            conflictingDate: det.conflicting_date,
            conflictingTime: det.conflicting_time,
            suggestedSlots: Array.isArray(det.suggested_slots) ? det.suggested_slots : [],
          });
          throw new Error(det.message || "Schedule conflict detected.");
        }
        throw new Error(typeof det === "string" ? det : "Assignment failed");
      }
      setSelectedIds([]);
      setToast({ open: true, msg: `Assigned nurse to ${data.assigned_count ?? selectedIds.length} visit(s).`, tone: "success" });
      await loadData(sess.token);
    } catch (e: unknown) {
      setToast({ open: true, msg: e instanceof Error ? e.message : "Assignment failed", tone: "error" });
    } finally {
      setAssignBusy(false);
    }
  }

  // Simple 7-day calendar starting from today
  const weekDays = Array.from({ length: 7 }).map((_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() + idx);
    return d.toISOString().slice(0, 10);
  });

  return (
    <AppShell
      title="Visits & Nurse Assignment"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="MANAGE"
        title="Visits & assignment"
        subtitle="Schedule, bulk nurse assignment, and visit reports"
      />
      <div className="space-y-6">
        {/* Bulk Assignment Bar */}
        <Card title="Nurse Assignment" subtitle="Select unassigned visits of a patient below and assign a nurse">
          {unassignedVisits.length === 0 ? (
            <div className="flex items-center gap-2.5 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-700" />
              All scheduled visits already have a nurse assigned. Nothing needs assigning right now.
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <div className="rounded-lg bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-800">
                {unassignedVisits.length} unassigned • {selectedIds.length} selected
              </div>
              <div className="w-60">
                <Select
                  label="Select Nurse"
                  value={assignNurseId}
                  onChange={(e) => setAssignNurseId(e.target.value)}
                  options={[
                    { value: "", label: "Choose a nurse..." },
                    ...nurses.map((n) => ({ value: String(n.id), label: n.full_name })),
                  ]}
                />
              </div>
              <Button
                variant="primary"
                disabled={selectedIds.length === 0 || !assignNurseId || assignBusy}
                loading={assignBusy}
                loadingText="Please wait..."
                onClick={() => setConfirmBulkAssignOpen(true)}
              >
                <UserCheck className="h-4 w-4" />
                Assign Nurse ({selectedIds.length})
              </Button>
            </div>
          )}
          {conflictInfo ? (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
              <p className="font-semibold">{conflictInfo.message}</p>
              {conflictInfo.patientName || conflictInfo.conflictingTime ? (
                <p className="mt-1 text-rose-800">
                  Conflict: {conflictInfo.patientName || "Existing patient"}
                  {conflictInfo.conflictingDate ? ` · ${conflictInfo.conflictingDate}` : ""}
                  {conflictInfo.conflictingTime ? ` at ${conflictInfo.conflictingTime}` : ""}
                </p>
              ) : null}
              {conflictInfo.suggestedSlots.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-rose-700">
                    Suggested free slots:
                  </span>
                  {conflictInfo.suggestedSlots.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() =>
                        setToast({
                          open: true,
                          msg: `Free slot ${slot} selected — reschedule the visit to ${slot} before assigning.`,
                          tone: "info",
                        })
                      }
                      className="rounded-full border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>

        {/* Filters & View Switch */}
        <Card
          title={`All Visits (${filtered.length})`}
          action={
            <div className="flex items-center gap-2">
              <Button
                variant={viewMode === "table" ? "primary" : "secondary"}
                size="sm"
                onClick={() => setViewMode("table")}
              >
                <TableIcon className="h-4 w-4" />
                Table
              </Button>
              <Button
                variant={viewMode === "calendar" ? "primary" : "secondary"}
                size="sm"
                onClick={() => setViewMode("calendar")}
              >
                <Calendar className="h-4 w-4" />
                Week Calendar
              </Button>
              <Button
                variant={viewMode === "overdue" ? "primary" : "secondary"}
                size="sm"
                onClick={() => setViewMode("overdue")}
              >
                Overdue Reports
              </Button>
            </div>
          }
        >
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              label="Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: "ALL", label: "All Statuses" },
                { value: "UNASSIGNED", label: "Unassigned" },
                { value: "PROPOSED", label: "Proposed" },
                { value: "NURSE_ACCEPTED", label: "Nurse Accepted" },
                { value: "PATIENT_ACCEPTED", label: "Patient Accepted" },
                { value: "CONFIRMED", label: "Confirmed" },
                { value: "COMPLETED", label: "Completed" },
                { value: "CANCELLED", label: "Cancelled" },
              ]}
            />
            <Select
              label="Nurse"
              value={nurseFilter}
              onChange={(e) => setNurseFilter(e.target.value)}
              options={[
                { value: "ALL", label: "All Nurses" },
                { value: "UNASSIGNED", label: "Unassigned Only" },
                ...nurses.map((n) => ({ value: String(n.id), label: n.full_name })),
              ]}
            />
            <Select
              label="Patient"
              value={patientFilter}
              onChange={(e) => setPatientFilter(e.target.value)}
              options={[
                { value: "ALL", label: "All Patients" },
                ...uniquePatients.map(([id, name]) => ({ value: String(id), label: name })),
              ]}
            />
            <Input label="From Date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            <Input label="To Date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>

          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              title="No visits match your filters"
              description="Try clearing the date range or status filter to see more visits."
            />
          ) : viewMode === "table" ? (
            <div className="overflow-auto rounded-lg border border-slate-200 max-h-[500px]">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="sticky top-0 z-10 bg-slate-50 shadow-[inset_0_-1px_0_#E2E8F0]">
                  <tr>
                    <th className="px-3 py-3">Select</th>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Date &amp; Time</th>
                    <th className="px-4 py-3">Nurse</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Priority &amp; History</th>
                    <th className="px-4 py-3">Report</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {filtered.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/80">
                      <td className="px-3 py-3">
                        {v.status === "UNASSIGNED" ? (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(v.id)}
                            onChange={() => toggleSelect(v)}
                            className="h-4 w-4 accent-[#4520B8]"
                          />
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {v.patient_name || `Patient #${v.patient_id}`}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {v.visit_date} • {v.visit_time}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{v.nurse_name || "Unassigned"}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant={v.priority === "CRITICAL" ? "primary" : "secondary"}
                            disabled={prioBusyId !== null}
                            onClick={async () => {
                              const sess = getAdminSession();
                              if (!sess || prioBusyId !== null) return;
                              const nextPrio = v.priority === "CRITICAL" ? "NORMAL" : "CRITICAL";
                              setPrioBusyId(v.id);
                              try {
                                const res = await fetch(`${API_URL}/visits/${v.id}/priority`, {
                                  method: "PATCH",
                                  headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
                                  body: JSON.stringify({ priority: nextPrio }),
                                });
                                if (res.ok) {
                                  const updated = await res.json();
                                  setVisits((prev) => prev.map((x) => (x.id === v.id ? { ...x, priority: updated.priority } : x)));
                                  setToast({ open: true, msg: `Visit #${v.id} set to ${updated.priority}`, tone: "success" });
                                }
                              } finally {
                                setPrioBusyId(null);
                              }
                            }}
                          >
                            {v.priority === "CRITICAL" ? "CRITICAL" : "Normal"}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setTimelineVisit(v)}
                          >
                            Timeline
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              const sess = getAdminSession();
                              if (!sess) return;
                              setHistoryVisit(v);
                              const res = await fetch(`${API_URL}/admin/replacements`, {
                                headers: { Authorization: `Bearer ${sess.token}` },
                              });
                              if (res.ok) {
                                const d = await res.json();
                                const items: AssignmentHistItem[] = [
                                  ...(d.covered || []).map((x: Omit<AssignmentHistItem, "kind">) => ({ ...x, kind: "Covered" })),
                                  ...(d.manually_reassigned || []).map((x: Omit<AssignmentHistItem, "kind">) => ({ ...x, kind: "Admin" })),
                                ].filter((x) => x.visit_id === v.id);
                                setHistoryByVisit((prev) => ({ ...prev, [v.id]: items }));
                              }
                            }}
                          >
                            History
                          </Button>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusChip status={v.status} />
                        {v.status === "COMPLETED" && v.completed_at && (
                          <span className="ml-2 text-xs text-slate-500">
                            {new Date(v.completed_at).toLocaleDateString()}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant={v.priority === "CRITICAL" ? "primary" : "secondary"}
                            disabled={prioBusyId !== null}
                            onClick={async () => {
                              const sess = getAdminSession();
                              if (!sess || prioBusyId !== null) return;
                              const nextPrio = v.priority === "CRITICAL" ? "NORMAL" : "CRITICAL";
                              setPrioBusyId(v.id);
                              try {
                                const res = await fetch(`${API_URL}/visits/${v.id}/priority`, {
                                  method: "PATCH",
                                  headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
                                  body: JSON.stringify({ priority: nextPrio }),
                                });
                                if (res.ok) {
                                  const updated = await res.json();
                                  setVisits((prev) => prev.map((x) => (x.id === v.id ? { ...x, priority: updated.priority } : x)));
                                  setToast({ open: true, msg: `Visit #${v.id} set to ${updated.priority}`, tone: "success" });
                                }
                              } finally {
                                setPrioBusyId(null);
                              }
                            }}
                          >
                            {v.priority === "CRITICAL" ? "CRITICAL" : "Normal"}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setTimelineVisit(v)}
                          >
                            Timeline
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              const sess = getAdminSession();
                              if (!sess) return;
                              setHistoryVisit(v);
                              const res = await fetch(`${API_URL}/admin/replacements`, {
                                headers: { Authorization: `Bearer ${sess.token}` },
                              });
                              if (res.ok) {
                                const d = await res.json();
                                const items: AssignmentHistItem[] = [
                                  ...(d.covered || []).map((x: Omit<AssignmentHistItem, "kind">) => ({ ...x, kind: "Covered" })),
                                  ...(d.manually_reassigned || []).map((x: Omit<AssignmentHistItem, "kind">) => ({ ...x, kind: "Admin" })),
                                ].filter((x) => x.visit_id === v.id);
                                setHistoryByVisit((prev) => ({ ...prev, [v.id]: items }));
                              }
                            }}
                          >
                            History
                          </Button>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {v.status === "COMPLETED" ? (
                          <Button variant="secondary" size="sm" onClick={() => setReportVisitId(v.id)}>
                            View Report
                          </Button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : viewMode === "calendar" ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
              {weekDays.map((day) => {
                const dayVisits = filtered.filter((v) => v.visit_date === day);
                return (
                  <div key={day} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-2 text-xs font-bold text-slate-600">{day}</div>
                    {dayVisits.length === 0 ? (
                      <div className="text-xs text-slate-400">No visits</div>
                    ) : (
                      <div className="space-y-2">
                        {dayVisits.map((dv) => (
                          <div key={dv.id} className="rounded-lg border border-slate-200 bg-white p-2 text-xs">
                            <div className="font-semibold text-slate-900">{dv.patient_name}</div>
                            <div className="text-slate-500">{dv.visit_time}</div>
                            <div className="mt-1">
                              <StatusChip status={dv.status} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm text-slate-600">
                  Visits past scheduled end or finish without a submitted report.
                </p>
                <Button
                  size="sm"
                  disabled={overdueBusy}
                  onClick={async () => {
                    const sess = getAdminSession();
                    if (!sess || overdueBusy) return;
                    setOverdueBusy(true);
                    try {
                      const r = await fetch(`${API_URL}/admin/jobs/check-overdue-reports`, {
                        method: "POST",
                        headers: { Authorization: `Bearer ${sess.token}` },
                      });
                      if (r.ok) {
                        const d = await r.json();
                        setToast({
                          open: true,
                          msg: `Checked overdue reports: ${d.nurse_reminders} nurse reminder(s), ${d.admin_alerts} admin alert(s).`,
                          tone: "success",
                        });
                      }
                    } finally {
                      setOverdueBusy(false);
                    }
                  }}
                >
                  {overdueBusy ? "Checking..." : "Send Overdue Reminders"}
                </Button>
              </div>
              {visits
                .filter((v) => v.status !== "COMPLETED" && v.status !== "CANCELLED" && v.visit_date <= new Date().toISOString().slice(0, 10))
                .map((ov) => (
                  <div key={ov.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-sm">
                    <div>
                      <div className="font-bold text-slate-900">
                        Visit #{ov.id} · {ov.patient_name} ({ov.visit_date} {ov.visit_time})
                      </div>
                      <div className="text-xs text-slate-600">
                        Nurse: {ov.nurse_name || "Unassigned"} · Status: {ov.status}
                        {ov.finished_at ? ` · Finished ${new Date(ov.finished_at).toLocaleTimeString()}` : ""}
                      </div>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => setTimelineVisit(ov)}>
                      Timeline
                    </Button>
                  </div>
                ))}
            </div>
          )}
        </Card>
      </div>

      <Modal open={reportVisitId !== null} title={`Visit #${reportVisitId} Report`} onClose={() => setReportVisitId(null)}>
        {reportVisitId !== null && (
          <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />
        )}
      </Modal>

      <Modal
        open={timelineVisit !== null}
        onClose={() => setTimelineVisit(null)}
        title={timelineVisit ? `Visit #${timelineVisit.id} Timeline` : "Timeline"}
      >
        {timelineVisit ? (
          <div className="space-y-2 text-sm text-slate-700">
            <div><span className="font-semibold">Scheduled:</span> {timelineVisit.visit_date} at {timelineVisit.visit_time}</div>
            <div><span className="font-semibold">Arrived:</span> {timelineVisit.arrived_at ? new Date(timelineVisit.arrived_at).toLocaleString() : "Not recorded"}</div>
            <div><span className="font-semibold">Finished:</span> {timelineVisit.finished_at ? new Date(timelineVisit.finished_at).toLocaleString() : "Not recorded"}</div>
            <div><span className="font-semibold">Actual Duration:</span> {timelineVisit.actual_duration_minutes !== null && timelineVisit.actual_duration_minutes !== undefined ? `${timelineVisit.actual_duration_minutes} min` : "—"}</div>
            <div>
              <span className="font-semibold">Arrive GPS:</span>{" "}
              {timelineVisit.arrive_lat != null && timelineVisit.arrive_lng != null
                ? `${timelineVisit.arrive_lat.toFixed(5)}, ${timelineVisit.arrive_lng.toFixed(5)}${timelineVisit.arrive_accuracy_m != null ? ` (±${Math.round(timelineVisit.arrive_accuracy_m)}m)` : ""}`
                : timelineVisit.arrive_location_status === "unavailable"
                ? "Unavailable (permission denied / GPS off)"
                : "Not recorded"}
            </div>
            <div>
              <span className="font-semibold">Distance from patient:</span>{" "}
              {timelineVisit.arrive_distance_m != null ? `${Math.round(timelineVisit.arrive_distance_m)} m` : "—"}
              {timelineVisit.arrive_distance_flagged ? (
                <span className="ml-2 inline-block rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
                  Flagged
                </span>
              ) : null}
            </div>
            <div>
              <span className="font-semibold">Finish GPS:</span>{" "}
              {timelineVisit.finish_lat != null && timelineVisit.finish_lng != null
                ? `${timelineVisit.finish_lat.toFixed(5)}, ${timelineVisit.finish_lng.toFixed(5)}${timelineVisit.finish_accuracy_m != null ? ` (±${Math.round(timelineVisit.finish_accuracy_m)}m)` : ""}`
                : timelineVisit.finish_location_status === "unavailable"
                ? "Unavailable (permission denied / GPS off)"
                : "Not recorded"}
            </div>
            <div><span className="font-semibold">Report / Completed:</span> {timelineVisit.completed_at ? new Date(timelineVisit.completed_at).toLocaleString() : "Pending"}</div>
            <div><span className="font-semibold">Visit Total (fixed + approved extras):</span> ₹{timelineVisit.visit_total ?? 0}</div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={historyVisit !== null}
        onClose={() => setHistoryVisit(null)}
        title={historyVisit ? `Assignment History · Visit #${historyVisit.id}` : "Assignment History"}
      >
        <div className="space-y-2 text-sm">
          {historyVisit && (historyByVisit[historyVisit.id] || []).length === 0 ? (
            <p className="text-slate-500">No cover or reassignment history recorded for this visit.</p>
          ) : historyVisit ? (
            (historyByVisit[historyVisit.id] || []).map((h) => (
              <div key={h.id} className="rounded-lg border border-slate-200 p-3">
                <div className="font-semibold text-slate-900">
                  {h.kind}: {h.from_nurse ? nurses.find((n) => n.id === h.from_nurse)?.full_name || `Nurse #${h.from_nurse}` : "—"} → {h.to_nurse ? nurses.find((n) => n.id === h.to_nurse)?.full_name || `Nurse #${h.to_nurse}` : "—"}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">{h.reason} · {new Date(h.at).toLocaleString()}</div>
              </div>
            ))
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmBulkAssignOpen}
        title={`Assign ${selectedIds.length} visit(s) to selected nurse?`}
        message="This bulk action will assign the selected nurse to all checked unassigned visits."
        confirmLabel="Confirm Assignment"
        loading={assignBusy}
        onCancel={() => setConfirmBulkAssignOpen(false)}
        onConfirm={async () => {
          setConfirmBulkAssignOpen(false);
          await handleBulkAssign();
        }}
      />

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
