"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, CheckCircle2, ShieldAlert, UserPlus } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  PageHeader,
  Skeleton,
  StatusChip,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { isWithinThreeHours } from "@/lib/timeUtils";

interface SupportRequestRow {
  id: number;
  nurse_id: number;
  visit_ids: number[];
  reason: string;
  note: string;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | string;
  resolved_by: number | null;
  resolution: string;
  created_at: string;
}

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
}

interface NurseAvailRow {
  nurse_id: number;
  full_name: string;
  city: string;
  service_zones: string[];
  skills: string[];
  max_visits_per_day: number;
  busy_windows: { start: string; end: string; kind: string }[];
  visits_count: number;
}

interface ReplacementsData {
  covered?: { id: number; visit_id: number; from_nurse: number | null; to_nurse: number | null; reason: string; at: string }[];
  manually_reassigned?: { id: number; visit_id: number; from_nurse: number | null; to_nurse: number | null; reason: string; at: string }[];
}

export default function AdminSupportRequestsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [rows, setRows] = useState<SupportRequestRow[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [nurses, setNurses] = useState<{ id: number; full_name: string }[]>([]);
  const [patients, setPatients] = useState<{ id: number; service_zone?: string; city?: string }[]>([]);
  const [replacements, setReplacements] = useState<ReplacementsData>({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  // Assign modal
  const [assignTarget, setAssignTarget] = useState<{ srId: number; visit: VisitRow } | null>(null);
  const [availList, setAvailList] = useState<NurseAvailRow[]>([]);
  const [availLoading, setAvailLoading] = useState(false);

  // Reschedule modal
  const [reschedVisit, setReschedVisit] = useState<VisitRow | null>(null);
  const [reschedDate, setReschedDate] = useState("");
  const [pendingAction, setPendingAction] = useState<
    | { kind: "assign"; nurseId: number; nurseName: string }
    | { kind: "reschedule" }
    | { kind: "resolve" }
    | null
  >(null);
  const [reschedTime, setReschedTime] = useState("");

  // Resolve modal
  const [resolveTarget, setResolveTarget] = useState<SupportRequestRow | null>(null);
  const [resolveNote, setResolveNote] = useState("");

  const loadAll = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [srRes, vRes, nRes, pRes, rRes] = await Promise.all([
        fetch(`${API_URL}/admin/support-requests`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/visits`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/patients`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/replacements`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (srRes.status === 401 || srRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (srRes.ok) setRows(await srRes.json());
      if (vRes.ok) setVisits(await vRes.json());
      if (nRes.ok) setNurses(await nRes.json());
      if (pRes.ok) setPatients(await pRes.json());
      if (rRes.ok) setReplacements(await rRes.json());
    } catch {
      setToast({ open: true, msg: "Could not load support requests.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const session = getAdminSession();
    if (!session) {
      router.replace("/login");
      return;
    }
    setUserName(session.name);
    loadAll(session.token);
  }, [loadAll, router]);

  const visitById = useMemo(() => {
    const m: Record<number, VisitRow> = {};
    for (const v of visits) m[v.id] = v;
    return m;
  }, [visits]);

  const nurseNameById = useMemo(() => {
    const m: Record<number, string> = {};
    for (const n of nurses) m[n.id] = n.full_name;
    return m;
  }, [nurses]);

  const patientById = useMemo(() => {
    const m: Record<number, { id: number; service_zone?: string; city?: string }> = {};
    for (const p of patients) m[p.id] = p;
    return m;
  }, [patients]);

  const sortedRows = useMemo(() => {
    return [...rows].sort((a, b) => {
      const va = visitById[a.visit_ids?.[0] ?? -1];
      const vb = visitById[b.visit_ids?.[0] ?? -1];
      const ka = va ? `${va.visit_date} ${va.visit_time}` : "9999";
      const kb = vb ? `${vb.visit_date} ${vb.visit_time}` : "9999";
      return ka.localeCompare(kb);
    });
  }, [rows, visitById]);

  async function openAssignModal(srId: number, visit: VisitRow) {
    const session = getAdminSession();
    if (!session) return;
    setAssignTarget({ srId, visit });
    setAvailLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/nurses/availability?date=${encodeURIComponent(visit.visit_date)}`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.ok) setAvailList(await res.json());
    } finally {
      setAvailLoading(false);
    }
  }

  async function handleAssignSingleVisit(nurseId: number) {
    if (!assignTarget || busyKey) return;
    const session = getAdminSession();
    if (!session) return;
    setBusyKey(`assign-${nurseId}`);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${assignTarget.visit.id}/assign-nurse`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ nurse_id: nurseId, reason: `Support request #${assignTarget.srId}` }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = typeof data?.detail === "object" ? data.detail.message : data?.detail;
        setToast({ open: true, msg: msg || "Could not assign nurse.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: "Assigned nurse for this visit only.", tone: "success" });
      setAssignTarget(null);
      await loadAll(session.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleMarkCritical(visit: VisitRow) {
    if (busyKey) return;
    const session = getAdminSession();
    if (!session) return;
    setBusyKey(`crit-${visit.id}`);
    try {
      const res = await fetch(`${API_URL}/visits/${visit.id}/priority`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ priority: "CRITICAL" }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not mark visit critical.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Visit #${visit.id} marked CRITICAL.`, tone: "success" });
      await loadAll(session.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRescheduleSubmit() {
    if (!reschedVisit || busyKey) return;
    const session = getAdminSession();
    if (!session) return;
    setBusyKey(`resched-${reschedVisit.id}`);
    try {
      const res = await fetch(`${API_URL}/admin/visits/bulk-assign`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          assignments: [
            {
              visit_id: reschedVisit.id,
              visit_date: reschedDate.trim(),
              visit_time: reschedTime.trim(),
              nurse_id: reschedVisit.nurse_id,
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: data?.detail?.message || data?.detail || "Could not reschedule visit.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Visit #${reschedVisit.id} rescheduled.`, tone: "success" });
      setReschedVisit(null);
      await loadAll(session.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleResolveSubmit() {
    if (!resolveTarget || busyKey) return;
    const session = getAdminSession();
    if (!session) return;
    setBusyKey(`resolve-${resolveTarget.id}`);
    try {
      const res = await fetch(`${API_URL}/admin/support-requests/${resolveTarget.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "RESOLVED", resolution: resolveNote.trim() || "Resolved by admin" }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not resolve support request.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: "Support request resolved.", tone: "success" });
      setResolveTarget(null);
      setResolveNote("");
      await loadAll(session.token);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <AppShell role="admin" userName={userName} title="Support Queue — No Nurse Available" onLogout={() => clearSessionAndRedirect(router)}>
      <div className="space-y-4">
        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : sortedRows.length === 0 ? (
          <Card>
            <EmptyState
              icon={<CheckCircle2 className="h-7 w-7 text-emerald-600" />}
              title="No open support requests"
              description="All visits currently have a nurse or have been resolved."
            />
          </Card>
        ) : (
          sortedRows.map((sr) => {
            const primaryVisit = visitById[sr.visit_ids?.[0] ?? -1];
            const urgent3h =
              sr.status !== "RESOLVED" &&
              primaryVisit &&
              isWithinThreeHours(primaryVisit.visit_date, primaryVisit.visit_time);
            const pat = primaryVisit ? patientById[primaryVisit.patient_id] : undefined;
            const zone = pat?.service_zone || pat?.city || "Mumbai";
            const histItems = [
              ...(replacements.covered || []),
              ...(replacements.manually_reassigned || []),
            ].filter((h) => sr.visit_ids?.includes(h.visit_id));

            return (
              <Card
                key={sr.id}
                className={urgent3h ? "border-red-400 bg-red-50/40" : ""}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip status={sr.status} />
                      {urgent3h ? (
                        <Badge tone="danger">Within 3 hours — Urgent</Badge>
                      ) : null}
                      {primaryVisit?.priority === "CRITICAL" ? (
                        <Badge tone="danger">CRITICAL</Badge>
                      ) : null}
                      <span className="text-xs font-semibold text-[#667085]">
                        Support #{sr.id}
                      </span>
                    </div>

                    <div className="text-base font-bold text-[#17143A]">
                      {primaryVisit
                        ? `${primaryVisit.patient_name} · ${primaryVisit.visit_date} at ${primaryVisit.visit_time}`
                        : `Visit(s): ${sr.visit_ids.join(", ")}`}
                    </div>

                    <div className="space-y-0.5 text-sm text-[#4A4766]">
                      <div>Zone: <span className="font-semibold">{zone}</span></div>
                      <div>Original nurse: <span className="font-semibold">{nurseNameById[sr.nurse_id] || `Nurse #${sr.nurse_id}`}</span></div>
                      <div>Reason: <span className="font-semibold">{sr.reason}</span>{sr.note ? ` — ${sr.note}` : ""}</div>
                      {sr.resolution ? (
                        <div className="text-emerald-700 font-semibold">Resolution: {sr.resolution}</div>
                      ) : null}
                    </div>

                    {histItems.length > 0 ? (
                      <div className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
                        <div className="font-semibold text-slate-700 mb-1">Assignment history</div>
                        {histItems.map((h) => (
                          <div key={h.id}>
                            Visit #{h.visit_id}: {h.from_nurse ? nurseNameById[h.from_nurse] || `#${h.from_nurse}` : "—"} → {h.to_nurse ? nurseNameById[h.to_nurse] || `#${h.to_nurse}` : "—"} ({h.reason})
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {primaryVisit && sr.status !== "RESOLVED" ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={busyKey !== null}
                        onClick={() => openAssignModal(sr.id, primaryVisit)}
                      >
                        <UserPlus className="h-4 w-4 mr-1" />
                        Assign nurse for this visit
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyKey !== null}
                        onClick={() => {
                          setReschedVisit(primaryVisit);
                          setReschedDate(primaryVisit.visit_date);
                          setReschedTime(primaryVisit.visit_time);
                        }}
                      >
                        <CalendarClock className="h-4 w-4 mr-1" />
                        Reschedule visit
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyKey !== null || primaryVisit.priority === "CRITICAL"}
                        onClick={() => handleMarkCritical(primaryVisit)}
                      >
                        <ShieldAlert className="h-4 w-4 mr-1" />
                        Mark visit critical
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyKey !== null}
                        onClick={() => {
                          setResolveTarget(sr);
                          setResolveNote("");
                        }}
                      >
                        Resolve with a note
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Assign single visit modal */}
      <Modal
        open={assignTarget !== null}
        onClose={() => !busyKey && setAssignTarget(null)}
        title={assignTarget ? `Assign nurse for Visit #${assignTarget.visit.id} (this visit only)` : "Assign nurse"}
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            The patient&apos;s default nurse and all other visits stay unchanged.
          </p>
          {availLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : availList.length === 0 ? (
            <p className="text-sm text-slate-600">No active nurses found.</p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {availList.map((n) => {
                const atCap = n.visits_count >= n.max_visits_per_day;
                const busyWindows = n.busy_windows || [];
                return (
                  <div
                    key={n.nurse_id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">{n.full_name}</div>
                      <div className="text-xs text-slate-600">
                        {n.service_zones?.join(", ") || n.city} · Load {n.visits_count}/{n.max_visits_per_day}
                      </div>
                      {busyWindows.length > 0 ? (
                        <div className="text-xs text-amber-700 mt-0.5">
                          Busy: {busyWindows.map((w) => `${w.kind} (${w.start.slice(11, 16)}-${w.end.slice(11, 16)})`).join(", ")}
                        </div>
                      ) : (
                        <div className="text-xs text-emerald-700 mt-0.5">Free all day</div>
                      )}
                      {atCap ? (
                        <div className="text-xs text-red-600 font-semibold">Max daily visits reached</div>
                      ) : null}
                    </div>
                    <Button
                      size="sm"
                      disabled={busyKey !== null}
                      onClick={() => setPendingAction({ kind: "assign", nurseId: n.nurse_id, nurseName: n.full_name })}
                    >
                      {busyKey === `assign-${n.nurse_id}` ? "Assigning..." : "Assign"}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Reschedule modal */}
      <Modal
        open={reschedVisit !== null}
        onClose={() => !busyKey && setReschedVisit(null)}
        title={reschedVisit ? `Reschedule Visit #${reschedVisit.id}` : "Reschedule"}
      >
        <div className="space-y-3">
          <Input
            label="Visit Date (YYYY-MM-DD)"
            value={reschedDate}
            onChange={(e) => setReschedDate(e.target.value)}
          />
          <Input
            label="Visit Time (e.g. 10:00 AM)"
            value={reschedTime}
            onChange={(e) => setReschedTime(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busyKey !== null} onClick={() => setReschedVisit(null)}>
              Cancel
            </Button>
            <Button disabled={busyKey !== null} onClick={() => setPendingAction({ kind: "reschedule" })}>
              {busyKey?.startsWith("resched-") ? "Saving..." : "Save Time"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Resolve modal */}
      <Modal
        open={resolveTarget !== null}
        onClose={() => !busyKey && setResolveTarget(null)}
        title={resolveTarget ? `Resolve Support #${resolveTarget.id}` : "Resolve"}
      >
        <div className="space-y-3">
          <Input
            label="Resolution note"
            value={resolveNote}
            onChange={(e) => setResolveNote(e.target.value)}
            placeholder="Describe how this was resolved"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busyKey !== null} onClick={() => setResolveTarget(null)}>
              Cancel
            </Button>
            <Button disabled={busyKey !== null} onClick={() => setPendingAction({ kind: "resolve" })}>
              {busyKey?.startsWith("resolve-") ? "Resolving..." : "Mark Resolved"}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={pendingAction !== null}
        title={
          pendingAction?.kind === "assign"
            ? `Assign ${pendingAction.nurseName} to this visit?`
            : pendingAction?.kind === "reschedule"
            ? "Confirm visit reschedule?"
            : "Mark support request as resolved?"
        }
        message={
          pendingAction?.kind === "assign"
            ? "Only this single visit will be assigned to the selected nurse."
            : pendingAction?.kind === "reschedule"
            ? `Update visit timing to ${reschedDate} at ${reschedTime}?`
            : "This will mark the support escalation as resolved."
        }
        confirmLabel="Confirm"
        loading={busyKey !== null}
        onCancel={() => setPendingAction(null)}
        onConfirm={async () => {
          const act = pendingAction;
          setPendingAction(null);
          if (!act) return;
          if (act.kind === "assign") await handleAssignSingleVisit(act.nurseId);
          else if (act.kind === "reschedule") await handleRescheduleSubmit();
          else if (act.kind === "resolve") await handleResolveSubmit();
        }}
      />

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
