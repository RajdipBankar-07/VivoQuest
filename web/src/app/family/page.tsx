"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, Check, ClipboardList, Pill } from "lucide-react";
import AppShell from "@/components/AppShell";
import SectionErrorBoundary from "@/components/SectionErrorBoundary";
import VisitReportCard from "@/components/VisitReportCard";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  Skeleton,
  StatusChip,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface VisitRow {
  id: number;
  visit_date: string;
  visit_time: string;
  nurse_name?: string;
  status: string;
  completed_at?: string | null;
}

interface ReminderItem {
  id: number;
  medicine_name: string;
  dose: string;
  timing: string;
  time_of_day?: string;
  duration: string;
  done_today: boolean;
}

interface PlanRow {
  id: number;
  approved_by_name?: string;
  reviewed_at?: string | null;
  plan?: {
    medicines?: { name?: string; dose?: string; timing?: string; duration?: string }[];
    nutrition_advice?: string[];
    follow_up?: { date?: string; doctor?: string };
  };
}

export default function FamilyViewPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Family Member");
  const [patientName, setPatientName] = useState("");
  const [canViewPlan, setCanViewPlan] = useState(false);
  const [canTickReminders, setCanTickReminders] = useState(false);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadAll = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const meRes = await fetch(`${API_URL}/family/me`, { headers });
      if (meRes.status === 401) {
        clearSessionAndRedirect(router);
        return;
      }
      if (meRes.status === 403) {
        setError("Your family access has been removed by the patient.");
        setLoading(false);
        return;
      }
      if (!meRes.ok) {
        setError("Could not load family access.");
        setLoading(false);
        return;
      }
      const me = await meRes.json();
      setPatientName(me.patient_name || "");
      setCanViewPlan(!!me.can_view_plan);
      setCanTickReminders(!!me.can_tick_reminders);

      const vRes = await fetch(`${API_URL}/visits`, { headers });
      if (vRes.ok) setVisits(await vRes.json());

      if (me.can_view_plan && me.patient_id) {
        const pRes = await fetch(`${API_URL}/patients/${me.patient_id}/plans`, { headers });
        if (pRes.ok) setPlans(await pRes.json());
      }
      if (me.can_tick_reminders) {
        const rRes = await fetch(`${API_URL}/reminders`, { headers });
        if (rRes.ok) setReminders(await rRes.json());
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
    loadAll(sess.token);
  }, [loadAll, router]);

  async function handleTick(id: number) {
    if (busyId !== null) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyId(id);
    try {
      const res = await fetch(`${API_URL}/reminders/${id}/done`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) throw new Error("Failed");
      setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, done_today: true } : r)));
      setToast({ open: true, msg: "Dose marked done for today.", tone: "success" });
    } catch {
      setToast({ open: true, msg: "Could not mark reminder done.", tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  const completedVisits = visits.filter((v) => v.status === "COMPLETED");
  const approvedPlan = plans[0];
  const meds = Array.isArray(approvedPlan?.plan?.medicines) ? approvedPlan.plan!.medicines! : [];

  return (
    <AppShell
      title={patientName ? `Family View — ${patientName}` : "Family View"}
      userName={userName}
      role="family"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-base font-medium text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-4">
            <Card title="Loading"><Skeleton className="h-32 w-full" /></Card>
            <Card title="Loading"><Skeleton className="h-32 w-full" /></Card>
          </div>
        ) : !error ? (
          <>
            {canTickReminders && (
              <SectionErrorBoundary title="Today's Medicines Checklist">
                <Card title="Today's Medicines Checklist" action={<Pill className="h-5 w-5 text-teal-700" />}>
                  {reminders.length === 0 ? (
                    <EmptyState title="No reminders for today" description="Today's medicine checklist is empty." />
                  ) : (
                    <div className="space-y-3">
                      {reminders.map((r) => (
                        <div
                          key={r.id}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                            r.done_today ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200 bg-white"
                          }`}
                        >
                          <div>
                            <div className="text-base font-bold text-slate-900">
                              {r.medicine_name} {r.dose ? `— ${r.dose}` : ""}
                            </div>
                            <div className="text-sm text-slate-600">
                              {r.time_of_day ? `${r.time_of_day} • ` : ""}{r.timing}
                            </div>
                          </div>
                          {r.done_today ? (
                            <Badge tone="success">
                              <Check className="mr-1 h-4 w-4" />
                              Done Today
                            </Badge>
                          ) : (
                            <Button
                              variant="primary"
                              loading={busyId === r.id}
                              loadingText="Please wait..."
                              onClick={() => handleTick(r.id)}
                            >
                              Tick Done
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {canViewPlan && (
              <SectionErrorBoundary title="Approved Care Plan">
                <Card title="Approved Care Plan (Read-Only)">
                  {!approvedPlan || !approvedPlan.plan ? (
                    <EmptyState title="No approved plan yet" description="The patient's care plan has not been approved yet." />
                  ) : (
                    <div className="space-y-3 text-base">
                      <p className="text-sm text-slate-600">
                        Approved by <strong>{approvedPlan.approved_by_name || "Doctor"}</strong>
                        {approvedPlan.reviewed_at ? ` on ${new Date(approvedPlan.reviewed_at).toLocaleDateString()}` : ""}
                      </p>
                      {meds.length === 0 ? (
                        <p className="text-slate-500">No medicines listed.</p>
                      ) : (
                        <ul className="space-y-2">
                          {meds.map((m, i) => (
                            <li key={i} className="rounded-lg bg-slate-50 p-3">
                              <strong>{m.name || "Medicine"}</strong> {m.dose ? `— ${m.dose}` : ""}{" "}
                              {m.timing ? `(${m.timing})` : ""} {m.duration ? `[${m.duration}]` : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            <div className="grid gap-6 lg:grid-cols-2">
              <SectionErrorBoundary title="Visit Schedule">
                <Card title={`Visit Schedule (${visits.length})`} subtitle="Read-only schedule" action={<CalendarCheck className="h-5 w-5 text-teal-700" />}>
                  {visits.length === 0 ? (
                    <EmptyState title="No visits scheduled" description="Scheduled visits will appear here." />
                  ) : (
                    <ul className="divide-y divide-slate-200">
                      {visits.map((v) => (
                        <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-base">
                          <div>
                            <div className="font-semibold text-slate-900">
                              {v.visit_date} at {v.visit_time}
                            </div>
                            <div className="text-sm text-slate-600">
                              Nurse: {v.nurse_name || "Unassigned"}
                              {v.status === "COMPLETED" && v.completed_at
                                ? ` • Completed ${new Date(v.completed_at).toLocaleDateString()}`
                                : ""}
                            </div>
                          </div>
                          <StatusChip status={v.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </SectionErrorBoundary>

              <SectionErrorBoundary title="Completed Visit Reports">
                <Card title={`Completed Visit Reports (${completedVisits.length})`} action={<ClipboardList className="h-5 w-5 text-teal-700" />}>
                  {completedVisits.length === 0 ? (
                    <EmptyState title="No completed reports yet" description="Completed visit reports will appear here." />
                  ) : (
                    <ul className="divide-y divide-slate-200">
                      {completedVisits.map((v) => (
                        <li key={v.id} className="flex items-center justify-between gap-3 py-3">
                          <div>
                            <div className="font-semibold text-slate-900">
                              Visit #{v.id} — {v.visit_date}
                            </div>
                            <div className="text-sm text-slate-600">Nurse: {v.nurse_name || "—"}</div>
                          </div>
                          <Button variant="secondary" size="sm" onClick={() => setReportVisitId(v.id)}>
                            View Report
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </SectionErrorBoundary>
            </div>
          </>
        ) : null}
      </div>

      <Modal open={reportVisitId !== null} title={`Visit #${reportVisitId} Report`} onClose={() => setReportVisitId(null)}>
        {reportVisitId !== null && <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />}
      </Modal>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
