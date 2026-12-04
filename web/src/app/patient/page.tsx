"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  CalendarCheck,
  Check,
  CheckCircle2,
  ClipboardList,
  Pill,
  ShieldAlert,
  Users,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import SectionErrorBoundary from "@/components/SectionErrorBoundary";
import VisitReportCard from "@/components/VisitReportCard";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Drawer,
  EmptyState,
  Input,
  Modal,
  Skeleton,
  StatusChip,
  Tabs,
  Textarea,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface VisitRow {
  id: number;
  visit_date: string;
  visit_time: string;
  nurse_name?: string;
  status: string;
  patient_accepted: boolean;
  completed_at?: string | null;
}

interface ReminderItem {
  id: number;
  medicine_name: string;
  dose: string;
  timing: string;
  time_of_day?: string;
  duration: string;
  advice_text?: string;
  done_today: boolean;
}

interface PlanRow {
  id: number;
  status: string;
  approved_by_name?: string;
  reviewed_at?: string | null;
  plan?: {
    medicines?: { name?: string; dose?: string; timing?: string; duration?: string }[];
    nutrition_advice?: string[];
    follow_up?: { date?: string; doctor?: string; notes?: string };
  };
}

interface FamilyMember {
  consent_id: number;
  family_user_id: number;
  full_name: string;
  email: string;
  can_view_plan: boolean;
  can_tick_reminders: boolean;
}

interface NotifItem {
  id: number;
  text: string;
  is_read: boolean;
  created_at: string;
}

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 17) return "Good afternoon";
  return "Good evening";
}

export default function PatientPortalPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Patient");
  const [activeTab, setActiveTab] = useState("home");
  const [patientId, setPatientId] = useState<number | null>(null);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [notifs, setNotifs] = useState<NotifItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  const [reschedVisit, setReschedVisit] = useState<VisitRow | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);

  const [famName, setFamName] = useState("");
  const [famEmail, setFamEmail] = useState("");
  const [canViewPlan, setCanViewPlan] = useState(false);
  const [canTickReminders, setCanTickReminders] = useState(false);
  const [tempPwBanner, setTempPwBanner] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<FamilyMember | null>(null);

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
      const meRes = await fetch(`${API_URL}/patient/me`, { headers });
      if (meRes.status === 401 || meRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!meRes.ok) {
        setError("Your patient profile is not linked yet. Please contact VivoQuest support.");
        setLoading(false);
        return;
      }
      const me = await meRes.json();
      setPatientId(me.id);

      const [vRes, rRes, pRes, fRes, nRes] = await Promise.all([
        fetch(`${API_URL}/visits`, { headers }),
        fetch(`${API_URL}/reminders`, { headers }),
        fetch(`${API_URL}/patients/${me.id}/plans`, { headers }),
        fetch(`${API_URL}/patients/${me.id}/family`, { headers }),
        fetch(`${API_URL}/notifications`, { headers }),
      ]);
      if (vRes.ok) setVisits(await vRes.json());
      if (rRes.ok) setReminders(await rRes.json());
      if (pRes.ok) setPlans(await pRes.json());
      if (fRes.ok) setFamily(await fRes.json());
      if (nRes.ok) setNotifs(await nRes.json());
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
      setToast({ open: true, msg: "Visit accepted!", tone: "success" });
      await loadAll(sess.token);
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
      setToast({ open: true, msg: "New visit time proposed.", tone: "success" });
      await loadAll(sess.token);
    } catch (e: unknown) {
      setToast({ open: true, msg: e instanceof Error ? e.message : "Failed", tone: "error" });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTickReminder(remId: number) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`rem-${remId}`);
    try {
      const res = await fetch(`${API_URL}/reminders/${remId}/done`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) throw new Error("Failed");
      setReminders((prev) => prev.map((r) => (r.id === remId ? { ...r, done_today: true } : r)));
      setToast({ open: true, msg: "Dose marked done for today!", tone: "success" });
    } catch {
      setToast({ open: true, msg: "Could not mark reminder done.", tone: "error" });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleInviteFamily(e: FormEvent) {
    e.preventDefault();
    if (!patientId || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("fam-add");
    setTempPwBanner("");
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/family`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({
          full_name: famName.trim(),
          email: famEmail.trim(),
          can_view_plan: canViewPlan,
          can_tick_reminders: canTickReminders,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not add family member");
      setTempPwBanner(`Temporary password for ${data.email} (shown once): ${data.temporary_password}`);
      setFamName("");
      setFamEmail("");
      setCanViewPlan(false);
      setCanTickReminders(false);
      setToast({ open: true, msg: "Family member added.", tone: "success" });
      await loadAll(sess.token);
    } catch (e: unknown) {
      setToast({ open: true, msg: e instanceof Error ? e.message : "Failed", tone: "error" });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleFamPerm(f: FamilyMember, field: "can_view_plan" | "can_tick_reminders", nextVal: boolean) {
    if (!patientId || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`perm-${f.consent_id}`);
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/family/${f.consent_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ [field]: nextVal }),
      });
      if (!res.ok) throw new Error("Failed");
      setFamily((prev) => prev.map((m) => (m.consent_id === f.consent_id ? { ...m, [field]: nextVal } : m)));
      setToast({ open: true, msg: "Permissions updated.", tone: "success" });
    } catch {
      setToast({ open: true, msg: "Could not update permissions.", tone: "error" });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRevokeFamily() {
    if (!patientId || !revokeTarget || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("fam-revoke");
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/family/${revokeTarget.consent_id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) throw new Error("Failed");
      setRevokeTarget(null);
      setToast({ open: true, msg: "Family access removed.", tone: "success" });
      await loadAll(sess.token);
    } catch {
      setToast({ open: true, msg: "Could not remove access.", tone: "error" });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleMarkNotifRead(id: number) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`notif-${id}`);
    try {
      const res = await fetch(`${API_URL}/notifications/${id}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (res.ok) {
        setNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      }
    } finally {
      setBusyKey(null);
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const todayVisit = visits.find((v) => v.visit_date === todayIso && v.status !== "CANCELLED");
  const completedVisits = visits.filter((v) => v.status === "COMPLETED");
  const latestCompleted = completedVisits[0];
  const approvedPlan = plans[0];
  const meds = Array.isArray(approvedPlan?.plan?.medicines) ? approvedPlan.plan!.medicines! : [];
  const nutrition = Array.isArray(approvedPlan?.plan?.nutrition_advice) ? approvedPlan.plan!.nutrition_advice! : [];
  const followUp = approvedPlan?.plan?.follow_up;

  const doneCount = reminders.filter((r) => r.done_today).length;
  const pct = reminders.length > 0 ? Math.round((doneCount / reminders.length) * 100) : 0;
  const unreadNotifs = notifs.filter((n) => !n.is_read).length;

  return (
    <AppShell
      title="Patient Portal"
      userName={userName}
      role="patient"
      unreadCount={unreadNotifs}
      onNotificationsClick={() => setActiveTab("alerts")}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-base font-medium text-red-800">
            {error}
          </div>
        )}

        <Tabs
          tabs={[
            { key: "home", label: "Home" },
            { key: "plan", label: "My Plan" },
            { key: "visits", label: `Visits (${visits.length})` },
            { key: "reports", label: `Reports (${completedVisits.length})` },
            { key: "family", label: `Family (${family.length}/6)` },
            { key: "alerts", label: `Alerts${unreadNotifs > 0 ? ` (${unreadNotifs})` : ""}` },
          ]}
          activeKey={activeTab}
          onChange={setActiveTab}
        />

        {loading ? (
          <div className="space-y-4">
            <Card title="Loading"><Skeleton className="h-32 w-full" /></Card>
            <Card title="Loading"><Skeleton className="h-32 w-full" /></Card>
          </div>
        ) : (
          <>
            {activeTab === "home" && (
              <SectionErrorBoundary title="Patient Home">
                <div className="space-y-6">
                  <div className="rounded-xl border border-teal-200 bg-gradient-to-r from-teal-700 to-teal-600 p-6 text-white shadow-xs">
                    <h2 className="text-2xl font-bold">{getGreeting()}, {userName}</h2>
                    <p className="mt-1 text-base text-teal-100">
                      Here is your care summary for today. Take your medicines on time and rest well.
                    </p>
                  </div>

                  {/* Highlighted Important Box */}
                  <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-5 text-amber-950">
                    <div className="flex items-center gap-2 text-base font-bold">
                      <AlertCircle className="h-5 w-5 text-amber-700" />
                      Important Care Guidance
                    </div>
                    <p className="mt-1.5 text-[15px]">
                      Follow your doctor&apos;s instructions. Contact the hospital immediately if you feel worse.
                    </p>
                    {followUp?.date && (
                      <p className="mt-2 text-[15px] font-semibold">
                        Next Hospital Follow-up: {followUp.date} {followUp.doctor ? `with ${followUp.doctor}` : ""}
                      </p>
                    )}
                  </div>

                  <div className="grid gap-6 lg:grid-cols-2">
                    {/* Today's Visit */}
                    <Card title="Today's Visit" action={<CalendarCheck className="h-5 w-5 text-teal-700" />}>
                      {!todayVisit ? (
                        <EmptyState
                          title="No visit scheduled for today"
                          description="Check the Visits tab to see your upcoming nurse visits."
                        />
                      ) : (
                        <div className="space-y-4 text-base">
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="text-lg font-bold text-slate-900">
                                {todayVisit.visit_date} at {todayVisit.visit_time}
                              </div>
                              <div className="text-slate-600">
                                Nurse: {todayVisit.nurse_name || "Assigned soon"}
                              </div>
                            </div>
                            <StatusChip status={todayVisit.status} />
                          </div>
                          {todayVisit.status !== "COMPLETED" && todayVisit.status !== "CANCELLED" && todayVisit.status !== "UNASSIGNED" && (
                            <div className="flex flex-wrap gap-2">
                              {!todayVisit.patient_accepted && (
                                <Button
                                  variant="primary"
                                  loading={busyKey === `acc-${todayVisit.id}`}
                                  loadingText="Please wait..."
                                  onClick={() => handleAccept(todayVisit.id)}
                                >
                                  Accept Visit
                                </Button>
                              )}
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  setReschedVisit(todayVisit);
                                  setNewDate(todayVisit.visit_date);
                                  setNewTime(todayVisit.visit_time);
                                  setReason("");
                                }}
                              >
                                Propose New Time
                              </Button>
                            </div>
                          )}
                          {todayVisit.status === "COMPLETED" && (
                            <Button variant="secondary" onClick={() => setReportVisitId(todayVisit.id)}>
                              View Today&apos;s Report
                            </Button>
                          )}
                        </div>
                      )}
                    </Card>

                    {/* Latest Report Summary */}
                    <Card title="Latest Visit Report" action={<ClipboardList className="h-5 w-5 text-teal-700" />}>
                      {!latestCompleted ? (
                        <EmptyState
                          title="No completed visit reports yet"
                          description="After your nurse completes a visit, your report will appear here."
                        />
                      ) : (
                        <div className="space-y-3 text-base">
                          <p className="text-slate-700">
                            Completed on <strong>{latestCompleted.visit_date}</strong> by{" "}
                            <strong>{latestCompleted.nurse_name || "Nurse"}</strong>
                          </p>
                          <Button variant="primary" onClick={() => setReportVisitId(latestCompleted.id)}>
                            Open Full Report
                          </Button>
                        </div>
                      )}
                    </Card>
                  </div>

                  {/* Today's Medicines Checklist + Progress Bar */}
                  <Card
                    title="Today's Medicines Checklist"
                    subtitle={`${doneCount} of ${reminders.length} doses completed (${pct}%)`}
                    action={<Pill className="h-5 w-5 text-teal-700" />}
                  >
                    {reminders.length > 0 && (
                      <div className="mb-5 h-3 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-teal-700 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                    {reminders.length === 0 ? (
                      <EmptyState
                        title="No medicine reminders for today"
                        description="Reminders are created automatically once your doctor approves your care plan."
                      />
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
                              <div className="text-lg font-bold text-slate-900">
                                {r.medicine_name} {r.dose ? `— ${r.dose}` : ""}
                              </div>
                              <div className="text-sm text-slate-600">
                                {r.time_of_day ? `${r.time_of_day} • ` : ""}{r.timing} {r.duration ? `(${r.duration})` : ""}
                              </div>
                            </div>
                            {r.done_today ? (
                              <Badge tone="success" className="px-3 py-1.5 text-base">
                                <Check className="mr-1 h-4 w-4" />
                                Done Today
                              </Badge>
                            ) : (
                              <Button
                                variant="primary"
                                size="lg"
                                loading={busyKey === `rem-${r.id}`}
                                loadingText="Please wait..."
                                onClick={() => handleTickReminder(r.id)}
                              >
                                Tick Done
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </SectionErrorBoundary>
            )}

            {activeTab === "plan" && (
              <SectionErrorBoundary title="My Plan">
                <Card title="My Approved Care Plan">
                  {!approvedPlan || !approvedPlan.plan ? (
                    <EmptyState title="No approved plan yet" description="Your doctor will review and approve your care plan shortly." />
                  ) : (
                    <div className="space-y-5 text-base">
                      <p className="text-sm text-slate-600">
                        Approved by <strong>{approvedPlan.approved_by_name || "Doctor"}</strong>
                        {approvedPlan.reviewed_at ? ` on ${new Date(approvedPlan.reviewed_at).toLocaleDateString()}` : ""}
                      </p>
                      <div>
                        <h3 className="text-base font-bold text-slate-900">Medicines</h3>
                        {meds.length === 0 ? (
                          <p className="text-slate-500">No medicines listed.</p>
                        ) : (
                          <ul className="mt-2 space-y-2">
                            {meds.map((m, i) => (
                              <li key={i} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                                <strong>{m.name || "Medicine"}</strong> {m.dose ? `— ${m.dose}` : ""}{" "}
                                {m.timing ? `(${m.timing})` : ""} {m.duration ? `[${m.duration}]` : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {nutrition.length > 0 && (
                        <div>
                          <h3 className="text-base font-bold text-slate-900">Nutrition Advice</h3>
                          <ul className="mt-2 list-disc pl-5 space-y-1 text-slate-800">
                            {nutrition.map((n, i) => <li key={i}>{n}</li>)}
                          </ul>
                        </div>
                      )}
                      {followUp?.date && (
                        <p>
                          <strong>Follow-up:</strong> {followUp.date} {followUp.doctor ? `with ${followUp.doctor}` : ""}
                        </p>
                      )}
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900">
                        Follow your doctor&apos;s instructions. Contact the hospital if you feel worse.
                      </div>
                    </div>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {activeTab === "visits" && (
              <SectionErrorBoundary title="Visits">
                <Card title="My Visits">
                  {visits.length === 0 ? (
                    <EmptyState title="No visits scheduled" description="Visits will appear here once scheduled." />
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {visits.map((v) => {
                        const isDone = v.status === "COMPLETED";
                        const isLocked = isDone || v.status === "CANCELLED" || v.status === "UNASSIGNED";
                        return (
                          <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                            <div>
                              <div className="flex items-center gap-2.5">
                                <span className="text-lg font-bold text-slate-900">
                                  {v.visit_date} at {v.visit_time}
                                </span>
                                <StatusChip status={v.status} />
                              </div>
                              <div className="text-sm text-slate-600">
                                Nurse: {v.nurse_name || "Unassigned"}
                                {isDone && v.completed_at ? ` • Completed ${new Date(v.completed_at).toLocaleDateString()}` : ""}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {!isLocked && !v.patient_accepted && (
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
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {activeTab === "reports" && (
              <SectionErrorBoundary title="Reports">
                <Card title="Completed Visit Reports">
                  {completedVisits.length === 0 ? (
                    <EmptyState title="No completed visit reports" description="Completed visit reports with vitals and photos will appear here." />
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {completedVisits.map((v) => (
                        <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                          <div>
                            <div className="text-base font-bold text-slate-900">
                              Visit #{v.id} — {v.visit_date} ({v.visit_time})
                            </div>
                            <div className="text-sm text-slate-600">Nurse: {v.nurse_name || "—"}</div>
                          </div>
                          <Button variant="primary" size="sm" onClick={() => setReportVisitId(v.id)}>
                            Open Report
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {activeTab === "family" && (
              <SectionErrorBoundary title="Family Access">
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card title="Invite Family Member" subtitle="Share read-only visit schedule and reports with up to 6 family members">
                    {tempPwBanner && (
                      <div className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3.5 text-sm font-semibold text-emerald-900">
                        {tempPwBanner}
                      </div>
                    )}
                    <form onSubmit={handleInviteFamily} className="space-y-4">
                      <Input label="Full Name" value={famName} onChange={(e) => setFamName(e.target.value)} required />
                      <Input label="Email" type="email" value={famEmail} onChange={(e) => setFamEmail(e.target.value)} required />
                      <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={canViewPlan}
                          onChange={(e) => setCanViewPlan(e.target.checked)}
                          className="h-4 w-4 accent-teal-700"
                        />
                        Can see medicines and plan
                      </label>
                      <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={canTickReminders}
                          onChange={(e) => setCanTickReminders(e.target.checked)}
                          className="h-4 w-4 accent-teal-700"
                        />
                        Can tick reminders
                      </label>
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={family.length >= 6}
                        loading={busyKey === "fam-add"}
                        loadingText="Please wait..."
                      >
                        Add Family Member
                      </Button>
                    </form>
                  </Card>

                  <Card title={`Family Members (${family.length}/6)`}>
                    {family.length === 0 ? (
                      <EmptyState icon={<Users className="h-6 w-6" />} title="No family members added" description="Invite a family member using the form." />
                    ) : (
                      <div className="divide-y divide-slate-200">
                        {family.map((f) => (
                          <div key={f.consent_id} className="space-y-2 py-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="font-bold text-slate-900">{f.full_name}</div>
                                <div className="text-xs text-slate-500">{f.email}</div>
                              </div>
                              <Button variant="danger" size="sm" onClick={() => setRevokeTarget(f)}>
                                <ShieldAlert className="h-4 w-4" />
                                Remove
                              </Button>
                            </div>
                            <div className="flex flex-wrap gap-4 text-sm">
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={f.can_view_plan}
                                  disabled={busyKey === `perm-${f.consent_id}`}
                                  onChange={(e) => handleToggleFamPerm(f, "can_view_plan", e.target.checked)}
                                  className="h-4 w-4 accent-teal-700"
                                />
                                Can see medicines &amp; plan
                              </label>
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={f.can_tick_reminders}
                                  disabled={busyKey === `perm-${f.consent_id}`}
                                  onChange={(e) => handleToggleFamPerm(f, "can_tick_reminders", e.target.checked)}
                                  className="h-4 w-4 accent-teal-700"
                                />
                                Can tick reminders
                              </label>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </SectionErrorBoundary>
            )}

            {activeTab === "alerts" && (
              <SectionErrorBoundary title="Alerts">
                <Card title="My Alerts">
                  {notifs.length === 0 ? (
                    <EmptyState icon={<Bell className="h-6 w-6" />} title="No alerts yet" description="Updates about your nurse visits will appear here." />
                  ) : (
                    <ul className="divide-y divide-slate-200">
                      {notifs.map((n) => (
                        <li key={n.id} className="flex items-center justify-between gap-3 py-3">
                          <div>
                            <div className="flex items-center gap-2">
                              {!n.is_read && <Badge tone="info">New</Badge>}
                              <span className="text-base text-slate-900">{n.text}</span>
                            </div>
                            <div className="text-xs text-slate-500">{new Date(n.created_at).toLocaleString()}</div>
                          </div>
                          {!n.is_read && (
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={busyKey === `notif-${n.id}`}
                              loadingText="Please wait..."
                              onClick={() => handleMarkNotifRead(n.id)}
                            >
                              Mark Read
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}
          </>
        )}
      </div>

      <Drawer open={reschedVisit !== null} title="Propose New Visit Time" onClose={() => setReschedVisit(null)}>
        <form onSubmit={handlePropose} className="space-y-4">
          <Input label="Date" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
          <Input label="Time" value={newTime} onChange={(e) => setNewTime(e.target.value)} required />
          <Textarea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} required />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setReschedVisit(null)} disabled={busyKey !== null}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busyKey === `prop-${reschedVisit?.id}`} loadingText="Please wait...">
              Send Request
            </Button>
          </div>
        </form>
      </Drawer>

      <Modal open={reportVisitId !== null} title={`Visit #${reportVisitId} Report`} onClose={() => setReportVisitId(null)}>
        {reportVisitId !== null && <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />}
      </Modal>

      <ConfirmDialog
        open={!!revokeTarget}
        title="Remove Family Access?"
        message={`${revokeTarget?.full_name || "This family member"} will immediately lose access to your visits and reports.`}
        confirmLabel="Remove Access"
        danger
        loading={busyKey === "fam-revoke"}
        onConfirm={handleRevokeFamily}
        onCancel={() => setRevokeTarget(null)}
      />

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
