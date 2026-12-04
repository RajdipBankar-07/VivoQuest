"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, ClipboardCheck, Table as TableIcon } from "lucide-react";
import AppShell from "@/components/AppShell";
import VisitReportCard from "@/components/VisitReportCard";
import {
  Button,
  Card,
  Drawer,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  StatusChip,
  Textarea,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface NurseVisit {
  id: number;
  patient_id: number;
  patient_name: string;
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_accepted: boolean;
  completed_at?: string | null;
}

export default function NurseVisitsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Nurse");
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [reschedVisit, setReschedVisit] = useState<NurseVisit | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadVisits = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/nurse/visits`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) setVisits(await res.json());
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
    loadVisits(sess.token);
  }, [loadVisits, router]);

  async function handleAccept(visitId: number) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`acc-${visitId}`);
    try {
      const res = await fetch(`${API_URL}/visits/${visitId}/accept`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not accept");
      setToast({ open: true, msg: `Visit #${visitId} accepted.`, tone: "success" });
      await loadVisits(sess.token);
    } catch (e: unknown) {
      setToast({ open: true, msg: e instanceof Error ? e.message : "Failed", tone: "error" });
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePropose(e: FormEvent) {
    e.preventDefault();
    if (!reschedVisit || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`prop-${reschedVisit.id}`);
    try {
      const res = await fetch(`${API_URL}/visits/${reschedVisit.id}/propose-time`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ visit_date: newDate, visit_time: newTime, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not propose time");
      setReschedVisit(null);
      setReason("");
      setToast({ open: true, msg: "New time proposed.", tone: "success" });
      await loadVisits(sess.token);
    } catch (e: unknown) {
      setToast({ open: true, msg: e instanceof Error ? e.message : "Failed", tone: "error" });
    } finally {
      setBusyKey(null);
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const filtered = visits.filter((v) => statusFilter === "ALL" || v.status === statusFilter);
  const weekDays = Array.from({ length: 7 }).map((_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() + idx);
    return d.toISOString().slice(0, 10);
  });

  return (
    <AppShell
      title="My Visits"
      userName={userName}
      role="nurse"
      onNotificationsClick={() => router.push("/nurse/alerts")}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <Card
        title={`Scheduled Visits (${filtered.length})`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: "ALL", label: "All Statuses" },
                  { value: "PROPOSED", label: "Proposed" },
                  { value: "CONFIRMED", label: "Confirmed" },
                  { value: "COMPLETED", label: "Completed" },
                  { value: "CANCELLED", label: "Cancelled" },
                ]}
              />
            </div>
            <Button variant={viewMode === "list" ? "primary" : "secondary"} size="sm" onClick={() => setViewMode("list")}>
              <TableIcon className="h-4 w-4" />
              List
            </Button>
            <Button variant={viewMode === "calendar" ? "primary" : "secondary"} size="sm" onClick={() => setViewMode("calendar")}>
              <Calendar className="h-4 w-4" />
              Week Calendar
            </Button>
          </div>
        }
      >
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState title="No visits found" description="Try changing the status filter to see other visits." />
        ) : viewMode === "list" ? (
          <div className="divide-y divide-slate-200">
            {filtered.map((v) => {
              const isDone = v.status === "COMPLETED";
              const isLocked = isDone || v.status === "CANCELLED" || v.status === "UNASSIGNED";
              const canStart = v.status === "CONFIRMED" && v.visit_date === todayIso;
              return (
                <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-slate-900">{v.patient_name}</span>
                      <StatusChip status={v.status} />
                    </div>
                    <div className="text-sm text-slate-500">
                      {v.visit_date} at {v.visit_time}
                      {isDone && v.completed_at ? ` • Completed ${new Date(v.completed_at).toLocaleDateString()}` : ""}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!isLocked && !v.nurse_accepted && (
                      <Button variant="primary" size="sm" loading={busyKey === `acc-${v.id}`} loadingText="Please wait..." onClick={() => handleAccept(v.id)}>
                        Accept
                      </Button>
                    )}
                    {canStart && (
                      <Link href={`/nurse/visits/${v.id}/report`}>
                        <Button variant="primary" size="sm">
                          <ClipboardCheck className="h-4 w-4" />
                          Start Report
                        </Button>
                      </Link>
                    )}
                    {!isLocked && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setReschedVisit(v);
                          setNewDate(v.visit_date);
                          setNewTime(v.visit_time);
                          setReason("");
                        }}
                      >
                        Propose New Time
                      </Button>
                    )}
                    {isDone && (
                      <Button variant="secondary" size="sm" onClick={() => setReportVisitId(v.id)}>
                        View Report
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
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
                          <div className="mt-1"><StatusChip status={dv.status} /></div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Drawer open={reschedVisit !== null} title={`Propose New Time — ${reschedVisit?.patient_name || ""}`} onClose={() => setReschedVisit(null)}>
        <form onSubmit={handlePropose} className="space-y-4">
          <Input label="Date" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
          <Input label="Time" value={newTime} onChange={(e) => setNewTime(e.target.value)} required />
          <Textarea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} required />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setReschedVisit(null)} disabled={busyKey !== null}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busyKey === `prop-${reschedVisit?.id}`} loadingText="Please wait...">Send New Time</Button>
          </div>
        </form>
      </Drawer>

      <Modal open={reportVisitId !== null} title={`Visit #${reportVisitId} Report`} onClose={() => setReportVisitId(null)}>
        {reportVisitId !== null && <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />}
      </Modal>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
