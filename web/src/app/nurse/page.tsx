"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, ClipboardCheck, Clock, MapPin, Stethoscope } from "lucide-react";
import AppShell from "@/components/AppShell";
import VisitReportCard from "@/components/VisitReportCard";
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  Input,
  Modal,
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
  patient_age?: number | null;
  patient_address?: string;
  template_names?: string[];
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_accepted: boolean;
  completed_at?: string | null;
}

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 17) return "Good afternoon";
  return "Good evening";
}

export default function NurseTodayPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Nurse");
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const [reschedVisit, setReschedVisit] = useState<NurseVisit | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);

  const loadData = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [vRes, nRes] = await Promise.all([
        fetch(`${API_URL}/nurse/visits`, { headers }),
        fetch(`${API_URL}/notifications`, { headers }),
      ]);
      if (vRes.status === 401 || vRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!vRes.ok) {
        setError("Could not load today's visits.");
        return;
      }
      setVisits(await vRes.json());
      if (nRes.ok) {
        const notifs: { is_read: boolean }[] = await nRes.json();
        setUnreadCount(notifs.filter((n) => !n.is_read).length);
      }
    } catch {
      setError("Could not connect to backend.");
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
      if (!res.ok) throw new Error(data.detail || "Could not accept visit");
      setToast({ open: true, msg: `Visit #${visitId} accepted.`, tone: "success" });
      await loadData(sess.token);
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
      if (!res.ok) throw new Error(data.detail || "Could not propose new time");
      setReschedVisit(null);
      setReason("");
      setToast({ open: true, msg: "New visit time proposed.", tone: "success" });
      await loadData(sess.token);
    } catch (e: unknown) {
      setToast({ open: true, msg: e instanceof Error ? e.message : "Failed", tone: "error" });
    } finally {
      setBusyKey(null);
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const todaysVisits = visits
    .filter((v) => v.visit_date === todayIso)
    .sort((a, b) => a.visit_time.localeCompare(b.visit_time));

  return (
    <AppShell
      title="Today's Schedule"
      userName={userName}
      role="nurse"
      unreadCount={unreadCount}
      onNotificationsClick={() => router.push("/nurse/alerts")}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        <div className="rounded-xl border border-teal-200 bg-gradient-to-r from-teal-700 to-teal-600 p-6 text-white shadow-xs">
          <h2 className="text-2xl font-bold">
            {getGreeting()}, {userName}
          </h2>
          <p className="mt-1 text-teal-100">
            Today is {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} •{" "}
            {todaysVisits.length} visit{todaysVisits.length === 1 ? "" : "s"} scheduled today
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Loading"><Skeleton className="h-32 w-full" /></Card>
            <Card title="Loading"><Skeleton className="h-32 w-full" /></Card>
          </div>
        ) : todaysVisits.length === 0 ? (
          <Card title="Today's Visits">
            <EmptyState
              icon={<CalendarCheck className="h-6 w-6" />}
              title="No visits scheduled for today"
              description="Check the Visits tab to see your upcoming schedule."
              action={
                <Link href="/nurse/visits">
                  <Button variant="primary">View All Visits</Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {todaysVisits.map((v) => {
              const isDone = v.status === "COMPLETED";
              const isLocked = isDone || v.status === "CANCELLED" || v.status === "UNASSIGNED";
              const canStartReport = v.status === "CONFIRMED" && v.visit_date === todayIso;

              return (
                <Card key={v.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">
                        {v.patient_name}
                        {v.patient_age ? <span className="ml-2 text-sm font-normal text-slate-500">({v.patient_age} yrs)</span> : null}
                      </h3>
                      <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-700">
                        <Clock className="h-4 w-4 text-teal-700" />
                        {v.visit_time}
                      </div>
                    </div>
                    <StatusChip status={v.status} />
                  </div>

                  {v.patient_address && (
                    <div className="mt-3 flex items-start gap-2 text-sm text-slate-600">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      <span>{v.patient_address}</span>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <Stethoscope className="h-4 w-4 text-teal-700" />
                    <span className="text-xs font-semibold text-slate-500">Check:</span>
                    {(v.template_names || ["General"]).map((tn) => (
                      <Badge key={tn} tone="info">{tn}</Badge>
                    ))}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                    {!isLocked && !v.nurse_accepted && (
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busyKey === `acc-${v.id}`}
                        loadingText="Please wait..."
                        onClick={() => handleAccept(v.id)}
                      >
                        Accept
                      </Button>
                    )}

                    {canStartReport && (
                      <Link href={`/nurse/visits/${v.id}/report`}>
                        <Button variant="primary" size="sm">
                          <ClipboardCheck className="h-4 w-4" />
                          Start Visit Report
                        </Button>
                      </Link>
                    )}

                    {!isLocked && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyKey !== null}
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
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-700">
                          Completed{v.completed_at ? ` on ${new Date(v.completed_at).toLocaleDateString()}` : ""}
                        </span>
                        <Button variant="secondary" size="sm" onClick={() => setReportVisitId(v.id)}>
                          View Report
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Drawer
        open={reschedVisit !== null}
        title={`Propose New Time — ${reschedVisit?.patient_name || ""}`}
        onClose={() => setReschedVisit(null)}
      >
        <form onSubmit={handlePropose} className="space-y-4">
          <Input label="Date" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
          <Input label="Time" value={newTime} onChange={(e) => setNewTime(e.target.value)} placeholder="e.g. 04:00 PM" required />
          <Textarea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for rescheduling..." required />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setReschedVisit(null)} disabled={busyKey !== null}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={busyKey === `prop-${reschedVisit?.id}`}
              loadingText="Please wait..."
            >
              Send New Time
            </Button>
          </div>
        </form>
      </Drawer>

      <Modal open={reportVisitId !== null} title={`Visit #${reportVisitId} Report`} onClose={() => setReportVisitId(null)}>
        {reportVisitId !== null && (
          <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />
        )}
      </Modal>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
