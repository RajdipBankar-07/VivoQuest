"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  Download,
  MessageSquare,
  Search,
  Send,
  UserPlus,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import {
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
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell } from "@/lib/formatters";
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

interface SupportThreadRow {
  id: number;
  patient_id: number;
  topic: string;
  visit_id: number | null;
  status: "OPEN" | "CLOSED";
  created_at: string;
  closed_at: string | null;
  last_message: {
    id: number;
    sender: "PATIENT" | "ADMIN";
    text: string;
    created_at: string;
  } | null;
}

interface SupportMessageRow {
  id: number;
  sender: "PATIENT" | "ADMIN";
  text: string;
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
}

interface NurseRow {
  id: number;
  full_name: string;
  staff_type?: string;
}

interface NurseAvailRow {
  nurse_id: number;
  full_name: string;
  city: string;
  service_zones: string[];
  visits_count: number;
}

type RoleTabKey = "all" | "nursing" | "non_nursing" | "patient" | "family";
type StatusTabKey = "open" | "in_progress" | "resolved";

interface UnifiedTicket {
  uid: string;
  kind: "escalation" | "patient_thread";
  rawId: number;
  subject: string;
  senderName: string;
  senderRole: "nursing" | "non_nursing" | "patient" | "family";
  status: StatusTabKey;
  priority: "urgent" | "high" | "normal";
  assignedTo: string | null;
  visitId: number | null;
  visitLabel: string;
  createdAt: string;
  initialText: string;
  resolutionText: string;
  rawEscalation?: SupportRequestRow;
  rawThread?: SupportThreadRow;
}

const QUICK_REPLIES = [
  "We are looking into it",
  "Please send a photo",
  "Call the support number",
];

function shortName(full: string | undefined): string {
  const parts = (full || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "User";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
}

function relativeTimeLabel(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const mins = Math.max(1, Math.floor((Date.now() - t) / 60000));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs > 1 ? "s" : ""}`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function roleLabel(role: UnifiedTicket["senderRole"]): string {
  if (role === "nursing") return "Nursing staff";
  if (role === "non_nursing") return "Non-nursing staff";
  if (role === "family") return "Family";
  return "Patient";
}

function mapEscalationStatus(st: string): StatusTabKey {
  const up = (st || "").toUpperCase();
  if (up === "RESOLVED") return "resolved";
  if (up === "IN_PROGRESS") return "in_progress";
  return "open";
}

function mapThreadStatus(st: string): StatusTabKey {
  return (st || "").toUpperCase() === "CLOSED" ? "resolved" : "open";
}

export default function AdminSupportRequestsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [escalations, setEscalations] = useState<SupportRequestRow[]>([]);
  const [threads, setThreads] = useState<SupportThreadRow[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [nurses, setNurses] = useState<NurseRow[]>([]);
  const [patients, setPatients] = useState<{ id: number; full_name?: string; patient_name?: string }[]>([]);

  const [roleTab, setRoleTab] = useState<RoleTabKey>("all");
  const [statusTab, setStatusTab] = useState<StatusTabKey>("open");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [assignedFilter, setAssignedFilter] = useState("all");
  const [searchText, setSearchText] = useState("");

  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<SupportMessageRow[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [replyText, setReplyText] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // Confirm resolve
  const [confirmResolveOpen, setConfirmResolveOpen] = useState(false);

  // Escalation nurse assign / reschedule modals
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [availList, setAvailList] = useState<NurseAvailRow[]>([]);
  const [availLoading, setAvailLoading] = useState(false);
  const [reschedModalOpen, setReschedModalOpen] = useState(false);
  const [reschedDate, setReschedDate] = useState("");
  const [reschedTime, setReschedTime] = useState("");

  const loadAll = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const [srRes, thRes, vRes, nRes, pRes] = await Promise.all([
          fetch(`${API_URL}/admin/support-requests`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/admin/support/threads`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/admin/visits`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/admin/patients`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        if (srRes.status === 401 || srRes.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!srRes.ok && !thRes.ok) throw new Error("Failed to load support queue.");
        if (srRes.ok) setEscalations(await srRes.json());
        if (thRes.ok) setThreads(await thRes.json());
        if (vRes.ok) setVisits(await vRes.json());
        if (nRes.ok) setNurses(await nRes.json());
        if (pRes.ok) setPatients(await pRes.json());
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load support queue.");
      } finally {
        setLoading(false);
      }
    },
    [router],
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      clearSessionAndRedirect(router);
      return;
    }
    setUserName(sess.name || "VivoQuest Admin");
    loadAll(sess.token);
  }, [loadAll, router]);

  const tickets = useMemo<UnifiedTicket[]>(() => {
    const nurseMap = new Map(nurses.map((n) => [n.id, n]));
    const visitMap = new Map(visits.map((v) => [v.id, v]));
    const patMap = new Map(patients.map((p) => [p.id, p]));

    const list: UnifiedTicket[] = [];
    for (const sr of escalations) {
      const n = nurseMap.get(sr.nurse_id);
      const staffType = n?.staff_type === "non_nursing" ? "non_nursing" : "nursing";
      const firstVid = sr.visit_ids?.[0] ?? null;
      const v = firstVid ? visitMap.get(firstVid) : undefined;
      const urgent = v ? isWithinThreeHours(v.visit_date, v.visit_time) : false;
      list.push({
        uid: `esc-${sr.id}`,
        kind: "escalation",
        rawId: sr.id,
        subject: sr.reason || "Nurse support request",
        senderName: shortName(n?.full_name || `Staff #${sr.nurse_id}`),
        senderRole: staffType,
        status: mapEscalationStatus(sr.status),
        priority: urgent ? "urgent" : "normal",
        assignedTo: sr.resolved_by ? "You" : null,
        visitId: firstVid,
        visitLabel: v ? `Visit ${v.visit_date} ${v.visit_time}` : "",
        createdAt: sr.created_at,
        initialText: sr.note || sr.reason || "Support escalation submitted.",
        resolutionText: sr.resolution || "",
        rawEscalation: sr,
      });
    }

    for (const th of threads) {
      const pat = patMap.get(th.patient_id);
      const v = th.visit_id ? visitMap.get(th.visit_id) : undefined;
      list.push({
        uid: `thr-${th.id}`,
        kind: "patient_thread",
        rawId: th.id,
        subject: th.last_message?.text.slice(0, 64) || th.topic || `Support thread #${th.id}`,
        senderName: shortName(pat?.full_name || pat?.patient_name || `Patient #${th.patient_id}`),
        senderRole: "patient",
        status: mapThreadStatus(th.status),
        priority: th.topic === "CHARGE_DISPUTE" ? "high" : "normal",
        assignedTo: th.last_message?.sender === "ADMIN" ? "You" : null,
        visitId: th.visit_id,
        visitLabel: v ? `Visit ${v.visit_date} ${v.visit_time}` : "",
        createdAt: th.last_message?.created_at || th.created_at,
        initialText: th.last_message?.text || "",
        resolutionText: "",
        rawThread: th,
      });
    }

    list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list;
  }, [escalations, nurses, patients, threads, visits]);

  const roleCounts = useMemo(() => {
    const c = { all: tickets.length, nursing: 0, non_nursing: 0, patient: 0, family: 0 };
    for (const t of tickets) c[t.senderRole] += 1;
    return c;
  }, [tickets]);

  const statusCounts = useMemo(() => {
    const scoped = roleTab === "all" ? tickets : tickets.filter((t) => t.senderRole === roleTab);
    return {
      open: scoped.filter((t) => t.status === "open").length,
      in_progress: scoped.filter((t) => t.status === "in_progress").length,
      resolved: scoped.filter((t) => t.status === "resolved").length,
    };
  }, [roleTab, tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return tickets.filter((t) => {
      if (roleTab !== "all" && t.senderRole !== roleTab) return false;
      if (t.status !== statusTab) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (assignedFilter === "you" && t.assignedTo !== "You") return false;
      if (assignedFilter === "unassigned" && t.assignedTo !== null) return false;
      if (
        q &&
        !t.senderName.toLowerCase().includes(q) &&
        !t.subject.toLowerCase().includes(q) &&
        !t.visitLabel.toLowerCase().includes(q) &&
        !String(t.rawId).includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [assignedFilter, priorityFilter, roleTab, searchText, statusTab, tickets]);

  const selected = useMemo(
    () => filteredTickets.find((t) => t.uid === selectedUid) ?? filteredTickets[0] ?? null,
    [filteredTickets, selectedUid],
  );

  useEffect(() => {
    if (!selected || selected.kind !== "patient_thread") {
      setThreadMessages([]);
      return;
    }
    const sess = getAdminSession();
    if (!sess) return;
    setMsgLoading(true);
    fetch(`${API_URL}/admin/support/threads/${selected.rawId}`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.messages) setThreadMessages(d.messages);
      })
      .catch(() => {})
      .finally(() => setMsgLoading(false));
  }, [selected]);

  async function handleSendReply() {
    if (!selected || !replyText.trim()) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    setError("");
    try {
      if (selected.kind === "patient_thread") {
        const res = await fetch(`${API_URL}/admin/support/threads/${selected.rawId}/reply`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
          body: JSON.stringify({ text: replyText.trim() }),
        });
        if (!res.ok) throw new Error("Failed to send reply.");
        const msg = await res.json();
        setThreadMessages((prev) => [...prev, msg]);
      } else {
        const res = await fetch(`${API_URL}/admin/support-requests/${selected.rawId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
          body: JSON.stringify({ status: "IN_PROGRESS", resolution: replyText.trim() }),
        });
        if (!res.ok) throw new Error("Failed to update escalation.");
      }
      setReplyText("");
      setNotice("Reply sent.");
      await loadAll(sess.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send reply.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmResolve() {
    if (!selected) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    setError("");
    try {
      if (selected.kind === "patient_thread") {
        const res = await fetch(`${API_URL}/admin/support/threads/${selected.rawId}/close`, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${sess.token}` },
        });
        if (!res.ok) throw new Error("Failed to close thread.");
      } else {
        const res = await fetch(`${API_URL}/admin/support-requests/${selected.rawId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
          body: JSON.stringify({
            status: "RESOLVED",
            resolution: replyText.trim() || selected.resolutionText || "Resolved by admin",
          }),
        });
        if (!res.ok) throw new Error("Failed to resolve request.");
      }
      setConfirmResolveOpen(false);
      setNotice(`Ticket #${selected.rawId} marked resolved.`);
      await loadAll(sess.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to resolve ticket.");
    } finally {
      setBusy(false);
    }
  }

  async function openAssignNurseModal() {
    if (!selected?.visitId) return;
    const v = visits.find((x) => x.id === selected.visitId);
    if (!v) return;
    const sess = getAdminSession();
    if (!sess) return;
    setAssignModalOpen(true);
    setAvailLoading(true);
    try {
      const res = await fetch(
        `${API_URL}/admin/nurses/availability?date=${encodeURIComponent(v.visit_date)}&time=${encodeURIComponent(v.visit_time)}`,
        { headers: { Authorization: `Bearer ${sess.token}` } },
      );
      if (res.ok) setAvailList(await res.json());
    } finally {
      setAvailLoading(false);
    }
  }

  async function handleAssignNurse(nurseId: number) {
    if (!selected?.visitId) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${selected.visitId}/assign-nurse`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ nurse_id: nurseId }),
      });
      if (!res.ok) throw new Error("Could not assign nurse.");
      setAssignModalOpen(false);
      setNotice(`Assigned nurse to Visit #${selected.visitId}.`);
      await loadAll(sess.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Assign failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRescheduleVisit() {
    if (!selected?.visitId || !reschedDate) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${selected.visitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ visit_date: reschedDate, visit_time: reschedTime || "10:00 AM" }),
      });
      if (!res.ok) throw new Error("Could not reschedule visit.");
      setReschedModalOpen(false);
      setNotice(`Rescheduled Visit #${selected.visitId}.`);
      await loadAll(sess.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reschedule failed.");
    } finally {
      setBusy(false);
    }
  }

  function handleExportCsv() {
    const header = ["Ticket", "Sender", "Role", "Priority", "Status", "Subject", "Visit"];
    const lines = [header.map(csvSafeCell).join(",")];
    for (const t of filteredTickets) {
      lines.push(
        [
          `#${t.rawId}`,
          t.senderName,
          roleLabel(t.senderRole),
          t.priority,
          t.status,
          t.subject,
          t.visitLabel || "—",
        ]
          .map(csvSafeCell)
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `support-queue-${statusTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell
      title="Support queue"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="SUPPORT"
        title="Support queue"
        subtitle="Problems sent from the mobile app by nursing staff, non-nursing staff, patients and families."
        action={
          <Button variant="secondary" onClick={handleExportCsv} disabled={filteredTickets.length === 0}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />

      {notice && (
        <div className="mb-4 rounded-2xl border border-[#ABEFC6] bg-[#ECFDF3] px-4 py-2.5 text-sm font-semibold text-[#18845B]">
          {notice}
        </div>
      )}

      {/* Role Tabs */}
      <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Filter by sender role">
        {(
          [
            { key: "all", label: "All", count: roleCounts.all },
            { key: "nursing", label: "Nursing staff", count: roleCounts.nursing },
            { key: "non_nursing", label: "Non-nursing staff", count: roleCounts.non_nursing },
            { key: "patient", label: "Patients", count: roleCounts.patient },
            { key: "family", label: "Family", count: roleCounts.family },
          ] as Array<{ key: RoleTabKey; label: string; count: number }>
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={roleTab === t.key}
            onClick={() => setRoleTab(t.key)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              roleTab === t.key
                ? "bg-[#4520B8] text-white shadow-xs"
                : "border border-[#E4DFF5] bg-white text-[#17143A] hover:bg-[#F3EFFE]"
            }`}
          >
            {t.label} <span className={roleTab === t.key ? "text-white/90" : "text-[#667085]"}>{t.count}</span>
          </button>
        ))}
      </div>

      {/* Status + Secondary Filters */}
      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        {(
          [
            { key: "open", label: "Open", count: statusCounts.open },
            { key: "in_progress", label: "In progress", count: statusCounts.in_progress },
            { key: "resolved", label: "Resolved", count: statusCounts.resolved },
          ] as Array<{ key: StatusTabKey; label: string; count: number }>
        ).map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setStatusTab(s.key)}
            className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              statusTab === s.key
                ? "bg-[#4520B8] text-white"
                : "border border-[#E4DFF5] bg-white text-[#17143A]"
            }`}
          >
            {s.label} {s.count}
          </button>
        ))}

        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold"
        >
          <option value="all">Priority: All</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="normal">Normal</option>
        </select>

        <select
          aria-label="Filter by assignee"
          value={assignedFilter}
          onChange={(e) => setAssignedFilter(e.target.value)}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold"
        >
          <option value="all">Assigned to: Anyone</option>
          <option value="you">You</option>
          <option value="unassigned">Unassigned</option>
        </select>

        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search by name, subject or visit"
            aria-label="Search by name, subject or visit"
            className="w-full rounded-xl border border-[#E4DFF5] bg-white py-1.5 pl-9 pr-3 text-xs focus:border-[#4520B8] focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="mb-5">
          <ErrorState
            message={error}
            onRetry={() => {
              const s = getAdminSession();
              if (s) loadAll(s.token);
            }}
          />
        </div>
      )}

      {loading ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <Skeleton className="h-24 rounded-[20px]" />
            <Skeleton className="h-24 rounded-[20px]" />
            <Skeleton className="h-24 rounded-[20px]" />
          </div>
          <div className="lg:col-span-7">
            <Skeleton className="h-96 rounded-[20px]" />
          </div>
        </div>
      ) : filteredTickets.length === 0 ? (
        <Card>
          <EmptyState
            icon={<MessageSquare className="h-7 w-7 text-[#4520B8]" />}
            title="No support tickets in this view"
            description="Try switching role or status tabs, or clearing your search."
          />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Ticket List */}
          <div className="space-y-3 lg:col-span-5">
            {filteredTickets.map((t) => {
              const isSelected = selected?.uid === t.uid;
              return (
                <button
                  key={t.uid}
                  type="button"
                  onClick={() => setSelectedUid(t.uid)}
                  className={`w-full rounded-[20px] border bg-white p-4 text-left transition-all cursor-pointer ${
                    isSelected
                      ? "border-[#4520B8] ring-2 ring-[#4520B8]/15 shadow-md shadow-[#4520B8]/10"
                      : "border-[#E8E3F7] hover:border-[#CBB8FF]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-extrabold text-[#17143A]">{t.subject}</div>
                    <span className="shrink-0 text-[11px] font-medium text-[#667085]">
                      {relativeTimeLabel(t.createdAt)}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-[#667085]">{t.senderName}</div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-[#F3EFFE] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8]">
                      {roleLabel(t.senderRole)}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        t.priority === "urgent"
                          ? "bg-[#FEF2F2] text-[#B42318]"
                          : t.priority === "high"
                            ? "bg-[#FFF4E5] text-[#8A4B00]"
                            : "bg-[#F4F3FA] text-[#4B5565]"
                      }`}
                    >
                      {t.priority === "urgent" ? "Urgent" : t.priority === "high" ? "High" : "Normal"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Conversation Panel */}
          {selected && (
            <div className="lg:col-span-7">
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFEAFF] pb-4">
                  <div>
                    <h2 className="text-lg font-extrabold text-[#17143A]">{selected.subject}</h2>
                    <p className="mt-0.5 text-xs text-[#667085]">
                      Ticket #{selected.rawId} · {selected.senderName} · {roleLabel(selected.senderRole)}
                      {selected.visitLabel ? ` · ${selected.visitLabel}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip status={selected.priority === "urgent" ? "Urgent" : selected.priority} />
                    <StatusChip status={selected.status === "open" ? "Open" : selected.status === "in_progress" ? "In progress" : "Resolved"} />
                  </div>
                </div>

                {/* Escalation Nurse Actions */}
                {selected.kind === "escalation" && selected.visitId && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={openAssignNurseModal}>
                      <UserPlus className="h-3.5 w-3.5" />
                      Assign nurse
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        const v = visits.find((x) => x.id === selected.visitId);
                        setReschedDate(v?.visit_date || "");
                        setReschedTime(v?.visit_time || "10:00 AM");
                        setReschedModalOpen(true);
                      }}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      Reschedule
                    </Button>
                  </div>
                )}

                {/* Chat History */}
                <div className="mt-4 space-y-3">
                  {msgLoading ? (
                    <Skeleton className="h-28 rounded-2xl" />
                  ) : selected.kind === "patient_thread" && threadMessages.length > 0 ? (
                    threadMessages.map((m) => {
                      const isAdmin = m.sender === "ADMIN";
                      return (
                        <div key={m.id} className={`flex flex-col ${isAdmin ? "items-end" : "items-start"}`}>
                          <span className="mb-1 text-[11px] font-bold text-[#667085]">
                            {isAdmin ? "You · Admin" : `${selected.senderName} · ${roleLabel(selected.senderRole)}`}
                          </span>
                          <div
                            className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
                              isAdmin
                                ? "bg-[#4520B8] text-white"
                                : "bg-[#F3EFFE] text-[#17143A]"
                            }`}
                          >
                            {m.text}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <>
                      <div className="flex flex-col items-start">
                        <span className="mb-1 text-[11px] font-bold text-[#667085]">
                          {selected.senderName} · {roleLabel(selected.senderRole)}
                        </span>
                        <div className="max-w-[85%] rounded-2xl bg-[#F3EFFE] px-4 py-2.5 text-sm text-[#17143A]">
                          {selected.initialText}
                        </div>
                      </div>
                      {selected.resolutionText && (
                        <div className="flex flex-col items-end">
                          <span className="mb-1 text-[11px] font-bold text-[#4520B8]">You · Admin</span>
                          <div className="max-w-[85%] rounded-2xl bg-[#4520B8] px-4 py-2.5 text-sm text-white">
                            {selected.resolutionText}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Quick Replies */}
                <div className="mt-5 flex flex-wrap gap-2">
                  {QUICK_REPLIES.map((qr) => (
                    <button
                      key={qr}
                      type="button"
                      onClick={() => setReplyText(qr)}
                      className="rounded-full bg-[#F3EFFE] px-3 py-1 text-xs font-bold text-[#4520B8] hover:bg-[#EAE4FF] cursor-pointer"
                    >
                      {qr}
                    </button>
                  ))}
                </div>

                {/* Reply Composer */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a reply"
                    aria-label="Write a reply"
                    className="min-w-[200px] flex-1 rounded-xl border border-[#D9D2EE] px-3.5 py-2 text-sm text-[#17143A] focus:border-[#4520B8] focus:outline-none"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled
                    title="Available soon (Stage B)"
                  >
                    Internal note · Available soon
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleSendReply}
                    disabled={busy || !replyText.trim()}
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send reply
                  </Button>
                  {selected.status !== "resolved" && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setConfirmResolveOpen(true)}
                      disabled={busy}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#18845B]" />
                      Resolve
                    </Button>
                  )}
                </div>
              </Card>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmResolveOpen}
        title={`Resolve Ticket #${selected?.rawId ?? ""}?`}
        message="This will mark the support ticket as resolved."
        confirmLabel={busy ? "Resolving..." : "Confirm Resolve"}
        onCancel={() => setConfirmResolveOpen(false)}
        onConfirm={handleConfirmResolve}
      />

      <Modal
        open={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title={`Assign nurse to Visit #${selected?.visitId ?? ""}`}
      >
        {availLoading ? (
          <Skeleton className="h-32 rounded-xl" />
        ) : availList.length === 0 ? (
          <p className="text-sm text-[#667085]">No nurses available for this slot.</p>
        ) : (
          <div className="divide-y divide-[#EFEAFF]">
            {availList.map((n) => (
              <div key={n.nurse_id} className="flex items-center justify-between py-2.5">
                <div>
                  <div className="text-sm font-bold text-[#17143A]">{n.full_name}</div>
                  <div className="text-xs text-[#667085]">{n.city} · {n.visits_count} visits</div>
                </div>
                <Button size="sm" onClick={() => handleAssignNurse(n.nurse_id)} disabled={busy}>
                  Assign
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={reschedModalOpen}
        onClose={() => setReschedModalOpen(false)}
        title={`Reschedule Visit #${selected?.visitId ?? ""}`}
      >
        <div className="space-y-3">
          <Input label="Date (YYYY-MM-DD)" value={reschedDate} onChange={(e) => setReschedDate(e.target.value)} />
          <Input label="Time" value={reschedTime} onChange={(e) => setReschedTime(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReschedModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleRescheduleVisit} disabled={busy}>Save</Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
