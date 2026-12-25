"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BellRing,
  CheckCircle2,
  Clock,
  Download,
  MessageCircle,
  Phone,
  Send,
  Settings,
  Smartphone,
  Trash2,
  UserCheck,
  Video,
  X,
  XCircle,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { ACTIVE_HOMECARE_SERVICES } from "@/lib/servicesCatalog";
import { SITE_CONFIG } from "@/lib/siteConfig";

interface ServiceLeadItem {
  id: number;
  request_number: string;
  service_slug: string;
  service_name: string;
  sub_option: string;
  name: string;
  phone: string;
  city: string;
  preferred_date: string;
  time_window: string;
  contact_mode: string;
  status: string;
  assigned_admin_id: number | null;
  assigned_admin_name: string | null;
  notes: string;
  due_at: string;
  countdown_state: "normal" | "due_soon" | "overdue" | "done";
  minutes_remaining: number;
  first_called_at: string | null;
  provider_team: string;
  provider_slot: string;
  connected_at: string | null;
  callback_reminder_at: string | null;
  call_logs_count: number;
  created_at: string;
}

interface CallLogEntry {
  id: number;
  called_by_name: string;
  outcome: string;
  note: string;
  callback_at: string | null;
  created_at: string;
}

interface AssigneeOption {
  id: number;
  full_name: string;
  role: string;
}

interface LeadSettings {
  callback_hours: number;
  work_start_hour: number;
  work_end_hour: number;
  retention_days: number;
}

interface StaffMember {
  id: number;
  full_name: string;
  email: string;
  visits_today?: number;
  profile?: {
    staff_type?: "nursing" | "non_nursing";
    city?: string;
    gender?: string;
    skills?: string[];
    languages?: string[];
    work_phone?: string | null;
    is_active?: boolean;
  };
}

const STATUS_OPTIONS = [
  { value: "new", label: "New" },
  { value: "called", label: "Called" },
  { value: "interested", label: "Interested" },
  { value: "connected_to_provider", label: "Connected to provider" },
  { value: "app_invited", label: "App invited" },
  { value: "converted", label: "Visit Completed" },
  { value: "not_interested", label: "Cancelled / Not interested" },
] as const;

const OUTCOME_OPTIONS = [
  { value: "spoke", label: "Spoke with them" },
  { value: "no_answer", label: "No answer" },
  { value: "call_back_later", label: "Call back later" },
  { value: "not_interested", label: "Not interested" },
  { value: "wrong_number", label: "Wrong number" },
] as const;

function parseLeadMeta(notes: string | null | undefined): {
  cleanNotes: string;
  address: string;
  paymentConfirmed: boolean;
  meetLink: string;
  meetTime: string;
} {
  const raw = notes || "";
  const lines = raw.split("\n");
  let address = "";
  let paymentConfirmed = false;
  let meetLink = "";
  let meetTime = "";
  const kept: string[] = [];
  for (const line of lines) {
    if (line.startsWith("[Address]:")) address = line.replace("[Address]:", "").trim();
    else if (line.startsWith("[Payment]:")) paymentConfirmed = line.includes("Confirmed");
    else if (line.startsWith("[Meet]:")) meetLink = line.replace("[Meet]:", "").trim();
    else if (line.startsWith("[MeetTime]:")) meetTime = line.replace("[MeetTime]:", "").trim();
    else kept.push(line);
  }
  return {
    cleanNotes: kept.join("\n").trim(),
    address,
    paymentConfirmed,
    meetLink,
    meetTime,
  };
}

function buildLeadNotes(
  cleanNotes: string,
  meta: { address?: string; paymentConfirmed?: boolean; meetLink?: string; meetTime?: string }
): string {
  const parts: string[] = [];
  if (cleanNotes.trim()) parts.push(cleanNotes.trim());
  if (meta.address?.trim()) parts.push(`[Address]: ${meta.address.trim()}`);
  if (meta.paymentConfirmed) parts.push("[Payment]: Confirmed");
  if (meta.meetLink?.trim()) parts.push(`[Meet]: ${meta.meetLink.trim()}`);
  if (meta.meetTime?.trim()) parts.push(`[MeetTime]: ${meta.meetTime.trim()}`);
  return parts.join("\n");
}

function formatIst(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function countdownLabel(lead: ServiceLeadItem): { text: string; tone: "neutral" | "warning" | "danger" | "success" } {
  if (lead.countdown_state === "done") {
    return { text: lead.first_called_at ? `Called ${formatIst(lead.first_called_at)}` : "Handled", tone: "success" };
  }
  const mins = lead.minutes_remaining;
  if (lead.countdown_state === "overdue") {
    const abs = Math.abs(mins);
    const hrs = Math.floor(abs / 60);
    const rem = abs % 60;
    return {
      text: hrs > 0 ? `Overdue by ${hrs}h ${rem}m` : `Overdue by ${rem}m`,
      tone: "danger",
    };
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  const label = hrs > 0 ? `Due in ${hrs}h ${rem}m` : `Due in ${rem}m`;
  return {
    text: label,
    tone: lead.countdown_state === "due_soon" ? "warning" : "neutral",
  };
}

export default function ServiceLeadsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [sessionInfo, setSessionInfo] = useState<{ token: string; name: string; role: string } | null>(null);
  const [items, setItems] = useState<ServiceLeadItem[]>([]);
  const [assignees, setAssignees] = useState<AssigneeOption[]>([]);
  const [summary, setSummary] = useState({ overdue: 0, due_soon: 0, new: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Filters
  const [dueFilter, setDueFilter] = useState<"all" | "due_soon" | "overdue">(
    searchParams.get("due") === "overdue" ? "overdue" : searchParams.get("due") === "due_soon" ? "due_soon" : "all"
  );
  const [serviceFilter, setServiceFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [assignedFilter, setAssignedFilter] = useState("");
  const [searchQ, setSearchQ] = useState("");

  // Selected lead detail (opens clean Action Modal/Drawer on click)
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [actionModalOpen, setActionModalOpen] = useState(false);
  const [selectedLead, setSelectedLead] = useState<ServiceLeadItem | null>(null);
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Per-service live counts (for the 7 section tabs) & live new-booking notification
  const [sectionCounts, setSectionCounts] = useState<Record<string, { total: number; newCount: number }>>({});
  const [liveAlertLead, setLiveAlertLead] = useState<ServiceLeadItem | null>(null);
  const knownLeadIdsRef = useRef<Set<number> | null>(null);

  // WhatsApp & Video Call composer modal
  const [waTarget, setWaTarget] = useState<ServiceLeadItem | null>(null);
  const [waTemplate, setWaTemplate] = useState<"confirm" | "assigned" | "video" | "app" | "custom">("confirm");
  const [waVideoLink, setWaVideoLink] = useState("");
  const [waTime, setWaTime] = useState("10:30 AM");
  const [waMessage, setWaMessage] = useState("");

  // Visit Readiness (Address & Payment) inside Action Modal
  const [addressDraft, setAddressDraft] = useState("");
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [savedMeetLink, setSavedMeetLink] = useState("");
  const [savedMeetTime, setSavedMeetTime] = useState("");

  // Pagination (newest first, 10 / 20 / 50 per page)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 20 | 50>(10);

  // Staff picker (Nursing / Non-nursing, Female / Male, Search)
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [staffSearch, setStaffSearch] = useState("");
  const [staffTypeFilter, setStaffTypeFilter] = useState<"all" | "nursing" | "non_nursing">("all");
  const [staffGenderFilter, setStaffGenderFilter] = useState<"all" | "female" | "male">("all");
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);

  // Detail form states
  const [notesDraft, setNotesDraft] = useState("");
  const [callOutcome, setCallOutcome] = useState("spoke");
  const [callNote, setCallNote] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [providerTeam, setProviderTeam] = useState("");
  const [providerSlot, setProviderSlot] = useState("");
  const [savingAction, setSavingAction] = useState(false);
  const [appInviteMsg, setAppInviteMsg] = useState("");

  // Delete confirmation & Settings modal
  const [deleteTarget, setDeleteTarget] = useState<ServiceLeadItem | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leadSettings, setLeadSettings] = useState<LeadSettings>({
    callback_hours: 2,
    work_start_hour: 8,
    work_end_hour: 20,
    retention_days: 180,
  });

  useEffect(() => {
    const sess = getAdminSession();
    if (sess) {
      setSessionInfo(sess);
      fetch(`${API_URL}/admin/nurses`, {
        headers: { Authorization: `Bearer ${sess.token}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.items) setStaffList(data.items);
          else if (Array.isArray(data)) setStaffList(data);
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [dueFilter, serviceFilter, cityFilter, statusFilter, dateFilter, assignedFilter, searchQ]);

  const loadSectionCounts = useCallback(async (isPoll = false) => {
    const sess = getAdminSession();
    if (!sess) return;
    try {
      const res = await fetch(`${API_URL}/admin/service-leads?due_filter=all`, {
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      const allLeads: ServiceLeadItem[] = data.items || [];
      const counts: Record<string, { total: number; newCount: number }> = {};
      for (const s of ACTIVE_HOMECARE_SERVICES) {
        counts[s.slug] = { total: 0, newCount: 0 };
      }
      for (const l of allLeads) {
        if (!counts[l.service_slug]) {
          counts[l.service_slug] = { total: 0, newCount: 0 };
        }
        counts[l.service_slug].total += 1;
        if (l.status === "new") {
          counts[l.service_slug].newCount += 1;
        }
      }
      setSectionCounts(counts);

      const currentIds = new Set(allLeads.map((l) => l.id));
      if (isPoll && knownLeadIdsRef.current) {
        const newlyArrived = allLeads.find((l) => !knownLeadIdsRef.current!.has(l.id));
        if (newlyArrived) {
          setLiveAlertLead(newlyArrived);
        }
      }
      knownLeadIdsRef.current = currentIds;
    } catch {
      // ignore background poll errors
    }
  }, []);

  const loadList = useCallback(async (silent = false) => {
    const sess = getAdminSession();
    if (!sess) return;
    if (!silent) setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      qs.set("due_filter", dueFilter);
      if (serviceFilter !== "all") qs.set("service", serviceFilter);
      if (cityFilter !== "all") qs.set("city", cityFilter);
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (dateFilter) qs.set("date", dateFilter);
      if (assignedFilter) qs.set("assigned_to", assignedFilter);
      if (searchQ.trim()) qs.set("q", searchQ.trim());

      const res = await fetch(`${API_URL}/admin/service-leads?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) throw new Error("Could not load service leads");
      const data = await res.json();
      setItems(data.items || []);
      setAssignees(data.assignees || []);
      setSummary(data.summary || { overdue: 0, due_soon: 0, new: 0 });
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : "Failed to load leads");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dueFilter, serviceFilter, cityFilter, statusFilter, dateFilter, assignedFilter, searchQ, router, selectedId]);

  const loadDetail = useCallback(async (id: number) => {
    const sess = getAdminSession();
    if (!sess) return;
    setDetailLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/service-leads/${id}`, {
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      setSelectedLead(data.lead);
      setCallLogs(data.call_logs || []);
      const parsed = parseLeadMeta(data.lead?.notes);
      setNotesDraft(parsed.cleanNotes);
      setAddressDraft(parsed.address);
      setPaymentConfirmed(parsed.paymentConfirmed);
      setSavedMeetLink(parsed.meetLink);
      setSavedMeetTime(parsed.meetTime);
      setProviderTeam(data.lead?.provider_team || "");
      setProviderSlot(data.lead?.provider_slot || "");
      setAppInviteMsg("");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
    else {
      setSelectedLead(null);
      setCallLogs([]);
    }
  }, [selectedId, loadDetail]);

  useEffect(() => {
    loadList();
    loadSectionCounts(false);
  }, [loadList, loadSectionCounts]);

  // Auto-poll every 15 seconds so admin immediately sees new bookings
  useEffect(() => {
    const timer = setInterval(() => {
      loadSectionCounts(true);
      loadList(true);
    }, 15000);
    return () => clearInterval(timer);
  }, [loadList, loadSectionCounts]);

  const buildWaMessage = useCallback(
    (
      lead: ServiceLeadItem,
      tpl: "confirm" | "assigned" | "video" | "app" | "custom",
      videoUrl: string,
      timeStr: string
    ) => {
      const svcLabel = `${lead.service_name}${lead.sub_option ? ` (${lead.sub_option})` : ""}`;
      const slotStr = `${lead.preferred_date} · ${timeStr || lead.time_window} (${lead.time_window})`;
      if (tpl === "confirm") {
        return `Namaste ${lead.name},\n\nThank you for booking *${svcLabel}* with VivoQuest (${lead.request_number}).\n\nScheduled slot: ${slotStr}\nCity: ${lead.city}\n\nOur care coordinator is calling you shortly to confirm your care plan and address.`;
      }
      if (tpl === "assigned") {
        const team = lead.provider_team || "our verified care specialist";
        const slot = lead.provider_slot || slotStr;
        return `Namaste ${lead.name},\n\nYour *${svcLabel}* request (${lead.request_number}) is confirmed!\n\nAssigned Care Staff: ${team}\nScheduled Time: ${slot}\n\nOur staff will call you before arriving. Reply here if you need any changes.`;
      }
      if (tpl === "video") {
        const link = videoUrl.trim() || "[Paste Google Meet Link]";
        return `Namaste ${lead.name},\n\nAs requested for your *${svcLabel}* consultation (${lead.request_number}), please join our VivoQuest care team on Google Meet:\n${link}\n\nScheduled time: ${slotStr}`;
      }
      if (tpl === "app") {
        return `Namaste ${lead.name},\n\nTo track your daily visits, nurse vitals reports, prescriptions, and give family members access, please download the *VivoQuest App* and select *${lead.service_name}* as your care mode:\nhttps://vivoquest.in/get-app\n\nRequest ID: ${lead.request_number}`;
      }
      return `Namaste ${lead.name}, regarding your VivoQuest ${svcLabel} request (${lead.request_number}) at ${slotStr}: `;
    },
    []
  );

  const openWhatsAppHub = (
    lead: ServiceLeadItem,
    initialTpl: "confirm" | "assigned" | "video" | "app" | "custom" = "confirm"
  ) => {
    const meta = parseLeadMeta(lead.notes);
    const defaultTime =
      meta.meetTime ||
      (lead.time_window === "Morning"
        ? "10:30 AM"
        : lead.time_window === "Afternoon"
        ? "02:30 PM"
        : "06:30 PM");
    setWaTarget(lead);
    setWaTemplate(initialTpl);
    setWaVideoLink(meta.meetLink || "");
    setWaTime(defaultTime);
    setWaMessage(buildWaMessage(lead, initialTpl, meta.meetLink || "", defaultTime));
  };

  const tapPhone = async (lead: ServiceLeadItem, channel: "call" | "whatsapp") => {
    const sess = getAdminSession();
    if (!sess) return;
    fetch(`${API_URL}/admin/service-leads/${lead.id}/tap-phone?channel=${channel}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sess.token}` },
    }).catch(() => {});
  };

  const patchLead = async (leadId: number, payload: Record<string, unknown>, msg: string) => {
    const sess = getAdminSession();
    if (!sess) return;
    setSavingAction(true);
    setNotice("");
    try {
      const res = await fetch(`${API_URL}/admin/service-leads/${leadId}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${sess.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Update failed");
      setNotice(msg);
      await loadList();
      await loadDetail(leadId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update lead");
    } finally {
      setSavingAction(false);
    }
  };

  const submitCallLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead) return;
    const sess = getAdminSession();
    if (!sess) return;
    setSavingAction(true);
    setNotice("");
    try {
      const res = await fetch(`${API_URL}/admin/service-leads/${selectedLead.id}/call-log`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sess.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          outcome: callOutcome,
          note: callNote,
          callback_at: callOutcome === "call_back_later" && callbackAt ? new Date(callbackAt).toISOString() : null,
        }),
      });
      if (!res.ok) throw new Error("Could not save call log");
      setCallNote("");
      setCallbackAt("");
      setNotice("Call log saved.");
      await loadList();
      await loadDetail(selectedLead.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log call");
    } finally {
      setSavingAction(false);
    }
  };

  const handleAppInvite = async () => {
    if (!selectedLead) return;
    const sess = getAdminSession();
    if (!sess) return;
    setSavingAction(true);
    try {
      const res = await fetch(`${API_URL}/admin/service-leads/${selectedLead.id}/app-invite`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) throw new Error("Could not create app invite");
      const data = await res.json();
      setAppInviteMsg(data.invite_message || "App invite recorded.");
      setNotice("Lead marked as App invited.");
      await loadList();
      await loadDetail(selectedLead.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "App invite failed");
    } finally {
      setSavingAction(false);
    }
  };

  const handleExportCsv = async () => {
    const sess = getAdminSession();
    if (!sess) return;
    const res = await fetch(`${API_URL}/admin/service-leads/export-csv`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "service_leads.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const sess = getAdminSession();
    if (!sess) return;
    setSavingAction(true);
    try {
      const res = await fetch(`${API_URL}/admin/service-leads/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) throw new Error("Delete failed");
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
        setActionModalOpen(false);
      }
      setDeleteTarget(null);
      setNotice("Lead deleted on request and logged to audit.");
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete");
    } finally {
      setSavingAction(false);
    }
  };

  const openSettingsModal = async () => {
    const sess = getAdminSession();
    if (!sess) return;
    const res = await fetch(`${API_URL}/admin/service-leads/settings`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    });
    if (res.ok) {
      const data = await res.json();
      setLeadSettings({
        callback_hours: data.callback_hours,
        work_start_hour: data.work_start_hour,
        work_end_hour: data.work_end_hour,
        retention_days: data.retention_days,
      });
    }
    setSettingsOpen(true);
  };

  const saveLeadSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const sess = getAdminSession();
    if (!sess) return;
    const res = await fetch(`${API_URL}/admin/service-leads/settings`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${sess.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(leadSettings),
    });
    if (res.ok) {
      setSettingsOpen(false);
      setNotice("Service lead SLA & retention settings saved.");
    }
  };

  const isAdmin = (sessionInfo?.role || "").toLowerCase() === "admin";

  return (
    <AppShell
      title="Homecare Bookings & Leads"
      userName={sessionInfo?.name || "Coordinator"}
      role={sessionInfo?.role || "care_coordinator"}
      unreadCount={summary.new + summary.overdue}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="HOMECARE BOOKINGS & WHATSAPP HUB"
        title="Homecare Service Requests"
        subtitle="Manage incoming website bookings by service section. Call directly, message on WhatsApp, or share a Video Call link."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={openSettingsModal}>
              <Settings className="h-4 w-4" />
              SLA & Retention
            </Button>
            <Button variant="primary" onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </div>
        }
      />

      {/* Live incoming booking alert banner */}
      {liveAlertLead && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C9B8FF] bg-gradient-to-r from-[#4520B8] to-[#5B2FD8] px-4 py-3 text-white shadow-md">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20">
              <BellRing className="h-5 w-5 animate-pulse" />
            </span>
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#E7DFFF]">
                New Homecare Booking Received!
              </div>
              <div className="text-sm font-bold">
                {liveAlertLead.name} requested {liveAlertLead.service_name} ({liveAlertLead.preferred_date} · {liveAlertLead.time_window})
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setServiceFilter(liveAlertLead.service_slug);
                setSelectedId(liveAlertLead.id);
                setActionModalOpen(true);
                setLiveAlertLead(null);
              }}
              className="rounded-xl bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#3A1A9C] hover:bg-[#F3EFFE]"
            >
              View &amp; Respond
            </button>
            <button
              type="button"
              onClick={() => setLiveAlertLead(null)}
              aria-label="Dismiss notification"
              className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* 7 Section-Wise Service Tabs (Single-line compact strip) */}
      <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-1">
        {(() => {
          const totalAll = Object.values(sectionCounts).reduce((acc, c) => acc + c.total, 0);
          const newAll = Object.values(sectionCounts).reduce((acc, c) => acc + c.newCount, 0);
          return (
            <button
              type="button"
              onClick={() => {
                setServiceFilter("all");
                setSelectedId(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                serviceFilter === "all"
                  ? "bg-[#17143A] text-white shadow-sm"
                  : "border border-[#E4DFF5] bg-white text-[#17143A] hover:bg-[#F3EFFE]"
              }`}
            >
              <span>All Services</span>
              <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10px] font-extrabold">
                {totalAll}
              </span>
              {newAll > 0 && (
                <span className="rounded-full bg-[#18845B] px-2 py-0.5 text-[10px] font-extrabold text-white">
                  {newAll} new
                </span>
              )}
            </button>
          );
        })()}

        {ACTIVE_HOMECARE_SERVICES.map((svc) => {
          const counts = sectionCounts[svc.slug] || { total: 0, newCount: 0 };
          const active = serviceFilter === svc.slug;
          return (
            <button
              key={svc.slug}
              type="button"
              onClick={() => {
                setServiceFilter(svc.slug);
                setSelectedId(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                active
                  ? "bg-[#4520B8] text-white shadow-sm"
                  : "border border-[#E4DFF5] bg-white text-[#4A4766] hover:bg-[#F3EFFE] hover:text-[#17143A]"
              }`}
            >
              <span>{svc.title}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                  active ? "bg-white/20 text-white" : "bg-[#F3EFFE] text-[#4520B8]"
                }`}
              >
                {counts.total}
              </span>
              {counts.newCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EF4444] px-2 py-0.5 text-[10px] font-extrabold text-white animate-pulse">
                  {counts.newCount} new
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Due-time quick filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {[
          { key: "all" as const, label: `All leads`, count: null },
          { key: "due_soon" as const, label: "Due soon (<30m)", count: summary.due_soon },
          { key: "overdue" as const, label: "Overdue", count: summary.overdue },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setDueFilter(tab.key)}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
              dueFilter === tab.key
                ? "bg-[#4520B8] text-white"
                : "border border-[#E4DFF5] bg-white text-[#4A4766] hover:bg-[#F3EFFE]"
            }`}
          >
            {tab.label}
            {tab.count !== null && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                  tab.key === "overdue" && tab.count > 0
                    ? "bg-[#FEF3F2] text-[#B42318]"
                    : "bg-black/10 text-current"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Filters */}
      <Card className="mb-5 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            aria-label="Filter by city"
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="h-10 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs font-semibold text-[#17143A]"
          >
            <option value="all">All cities</option>
            {SITE_CONFIG.SERVICE_CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs font-semibold text-[#17143A]"
          >
            <option value="all">All statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Filter by preferred date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="h-10 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs font-semibold text-[#17143A]"
          />

          <select
            aria-label="Filter by assignee"
            value={assignedFilter}
            onChange={(e) => setAssignedFilter(e.target.value)}
            className="h-10 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs font-semibold text-[#17143A]"
          >
            <option value="">Any coordinator</option>
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>
                {a.full_name}
              </option>
            ))}
          </select>

          <input
            type="search"
            aria-label="Search leads"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Search name or VQ-SL..."
            className="h-10 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs text-[#17143A]"
          />
        </div>
      </Card>

      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-[#ABEFC6] bg-[#ECFDF3] px-4 py-2.5 text-xs font-bold text-[#18845B]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      {error && (
        <div className="mb-4">
          <ErrorState message={error} onRetry={loadList} />
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-44 rounded-[20px]" />
          <Skeleton className="h-44 rounded-[20px]" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No service leads match"
          description="Try clearing your filters or switching to All Services."
        />
      ) : (() => {
        // Sort: New requests first, then newest created_at first, older/completed last
        const sortedItems = [...items].sort((a, b) => {
          const aNew = a.status === "new" ? 0 : a.status === "converted" || a.status === "not_interested" ? 2 : 1;
          const bNew = b.status === "new" ? 0 : b.status === "converted" || b.status === "not_interested" ? 2 : 1;
          if (aNew !== bNew) return aNew - bNew;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
        const totalPages = Math.max(1, Math.ceil(sortedItems.length / pageSize));
        const safePage = Math.min(currentPage, totalPages);
        const pageItems = sortedItems.slice((safePage - 1) * pageSize, safePage * pageSize);

        return (
          <div>
            <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {pageItems.map((lead) => {
                const cd = countdownLabel(lead);
                const statusLabel =
                  STATUS_OPTIONS.find((st) => st.value === lead.status)?.label || lead.status;
                const isCompleted = lead.status === "converted";
                return (
                  <div
                    key={lead.id}
                    onClick={() => {
                      setSelectedId(lead.id);
                      setSelectedStaff(null);
                      setActionModalOpen(true);
                    }}
                    className={`group cursor-pointer rounded-2xl border bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:border-[#4520B8] hover:shadow-md hover:shadow-[#4520B8]/10 ${
                      lead.status === "new"
                        ? "border-[#C9B8FF] ring-1 ring-[#4520B8]/10"
                        : isCompleted
                        ? "border-[#ABEFC6]"
                        : "border-[#ECE8F8]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-extrabold text-[#4520B8]">
                            {lead.request_number}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isCompleted
                                ? "bg-[#ECFDF3] text-[#18845B]"
                                : lead.status === "new"
                                ? "bg-[#4520B8] text-white"
                                : "bg-[#F3EFFE] text-[#3A1A9C]"
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        <h3 className="mt-1 truncate text-base font-extrabold text-[#17143A] group-hover:text-[#4520B8]">
                          {lead.name}
                        </h3>
                        <p className="truncate text-[11px] font-semibold text-[#4A4766]">
                          {lead.service_name}
                          {lead.sub_option ? ` (${lead.sub_option})` : ""} · {lead.city} · +91 {lead.phone}
                        </p>
                      </div>

                      <span
                        className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          cd.tone === "danger"
                            ? "bg-[#FEF3F2] text-[#B42318]"
                            : cd.tone === "warning"
                            ? "bg-[#FEF0C7] text-[#8A4B00]"
                            : cd.tone === "success"
                            ? "bg-[#ECFDF3] text-[#18845B]"
                            : "bg-[#F3EFFE] text-[#4520B8]"
                        }`}
                      >
                        {cd.text}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-[#FAF9FE] px-2.5 py-2 text-[11px]">
                      <div>
                        <div className="text-[9px] font-bold uppercase text-[#667085]">Date</div>
                        <div className="truncate font-bold text-[#17143A]">{lead.preferred_date}</div>
                      </div>
                      <div>
                        <div className="text-[9px] font-bold uppercase text-[#667085]">Slot</div>
                        <div className="truncate font-bold text-[#17143A]">{lead.time_window}</div>
                      </div>
                      <div>
                        <div className="text-[9px] font-bold uppercase text-[#667085]">Via</div>
                        <div className="truncate font-bold text-[#4520B8]">{lead.contact_mode}</div>
                      </div>
                    </div>

                    {(() => {
                      const m = parseLeadMeta(lead.notes);
                      return (
                        <>
                          {lead.provider_team && (
                            <div className="mt-2 truncate rounded-lg bg-[#ECFDF3] px-2.5 py-1 text-[11px] font-semibold text-[#18845B]">
                              Staff: {lead.provider_team} {lead.provider_slot ? `· ${lead.provider_slot}` : ""}
                            </div>
                          )}
                          {m.meetLink && (
                            <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-[#EFF8FF] px-2.5 py-1 text-[10px] font-bold text-[#175CD3]">
                              <span className="truncate">Meet: {m.meetTime || lead.time_window}</span>
                              <a
                                href={m.meetLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="shrink-0 underline"
                              >
                                Join ↗
                              </a>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    <div
                      className="mt-3 flex items-center justify-between gap-1.5 border-t border-[#F2EFFB] pt-2.5 text-[11px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1">
                        <a
                          href={`tel:+91${lead.phone}`}
                          onClick={() => tapPhone(lead, "call")}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#F3EFFE] px-2 py-1 font-bold text-[#3A1A9C] hover:bg-[#EAE4FF]"
                        >
                          <Phone className="h-3 w-3" />
                          Call
                        </a>
                        <button
                          type="button"
                          onClick={() => openWhatsAppHub(lead, "confirm")}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#ECFDF3] px-2 py-1 font-bold text-[#18845B] hover:bg-[#D1FADF]"
                        >
                          <MessageCircle className="h-3 w-3" />
                          WA
                        </button>
                        <button
                          type="button"
                          onClick={() => openWhatsAppHub(lead, "video")}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#EFF8FF] px-2 py-1 font-bold text-[#175CD3] hover:bg-[#D1E9FF]"
                        >
                          <Video className="h-3 w-3" />
                          Video
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(lead.id);
                          setSelectedStaff(null);
                          setActionModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#4520B8] px-2.5 py-1 font-bold text-white shadow-2xs transition hover:bg-[#3A1A9C]"
                      >
                        Handle →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Smart Pagination Bar (10 / 20 / 50 per page, handles 100-200+ cards cleanly) */}
            {sortedItems.length > 0 && (() => {
              const pages: (number | "...")[] = [];
              if (totalPages <= 7) {
                for (let i = 1; i <= totalPages; i++) pages.push(i);
              } else {
                pages.push(1);
                if (safePage > 3) pages.push("...");
                for (let i = Math.max(2, safePage - 1); i <= Math.min(totalPages - 1, safePage + 1); i++) {
                  pages.push(i);
                }
                if (safePage < totalPages - 2) pages.push("...");
                pages.push(totalPages);
              }
              return (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ECE8F8] bg-white px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-semibold text-[#4A4766]">
                      Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, sortedItems.length)} of{" "}
                      <strong>{sortedItems.length}</strong> requests (New first)
                    </span>
                    <div className="flex items-center gap-1 rounded-xl bg-[#FAF9FE] p-1">
                      {([10, 20, 50] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => {
                            setPageSize(sz);
                            setCurrentPage(1);
                          }}
                          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                            pageSize === sz
                              ? "bg-[#4520B8] text-white"
                              : "text-[#4A4766] hover:bg-[#F3EFFE]"
                          }`}
                        >
                          {sz}/pg
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage(1)}
                      className="rounded-xl border border-[#D9D2EE] px-2.5 py-1.5 text-[11px] font-bold text-[#17143A] disabled:opacity-40 hover:bg-[#F3EFFE]"
                    >
                      First
                    </button>
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="rounded-xl border border-[#D9D2EE] px-2.5 py-1.5 text-[11px] font-bold text-[#17143A] disabled:opacity-40 hover:bg-[#F3EFFE]"
                    >
                      Prev
                    </button>
                    {pages.map((pg, idx) =>
                      pg === "..." ? (
                        <span key={`e-${idx}`} className="px-1.5 font-bold text-[#667085]">
                          …
                        </span>
                      ) : (
                        <button
                          key={pg}
                          type="button"
                          onClick={() => setCurrentPage(pg)}
                          className={`h-8 min-w-8 rounded-xl px-2 text-xs font-extrabold transition ${
                            pg === safePage
                              ? "bg-[#4520B8] text-white"
                              : "border border-[#E4DFF5] bg-white text-[#4A4766] hover:bg-[#F3EFFE]"
                          }`}
                        >
                          {pg}
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="rounded-xl border border-[#D9D2EE] px-2.5 py-1.5 text-[11px] font-bold text-[#17143A] disabled:opacity-40 hover:bg-[#F3EFFE]"
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage(totalPages)}
                      className="rounded-xl border border-[#D9D2EE] px-2.5 py-1.5 text-[11px] font-bold text-[#17143A] disabled:opacity-40 hover:bg-[#F3EFFE]"
                    >
                      Last
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        );
      })()}

      {/* Full Request Action Modal (opens when clicking any request card) */}
      {actionModalOpen && selectedId && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#17143A]/60 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActionModalOpen(false);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-3xl border border-[#ECE8F8] bg-white shadow-2xl">
            {detailLoading || !selectedLead ? (
              <div className="p-6">
                <Skeleton className="h-96 rounded-[20px]" />
              </div>
            ) : (
              <div>
                {/* Modal Header */}
                <div className="sticky top-0 z-10 flex flex-wrap items-start justify-between gap-3 border-b border-[#ECE8F8] bg-[#FAF9FE] px-6 py-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-[#4520B8]">
                        {selectedLead.request_number}
                      </span>
                      <span className="rounded-full bg-[#EAE4FF] px-2.5 py-0.5 text-[11px] font-bold text-[#3A1A9C]">
                        {selectedLead.service_name}
                        {selectedLead.sub_option ? ` · ${selectedLead.sub_option}` : ""}
                      </span>
                    </div>
                    <h2 className="mt-1 text-xl font-extrabold text-[#17143A]">
                      {selectedLead.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#4A4766]">
                      {selectedLead.city} · Mobile: <strong>+91 {selectedLead.phone}</strong> · Preferred:{" "}
                      <strong>
                        {selectedLead.preferred_date} ({selectedLead.time_window})
                      </strong>{" "}
                      via <strong>{selectedLead.contact_mode}</strong> · Due: {formatIst(selectedLead.due_at)} IST
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActionModalOpen(false)}
                    aria-label="Close request details"
                    className="rounded-xl border border-[#D9D2EE] bg-white p-2 text-[#4A4766] hover:bg-[#F3EFFE] hover:text-[#17143A]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-5 p-6">
                  {/* Clean Quick Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ECE8F8] bg-[#FAF9FE] p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`tel:+91${selectedLead.phone}`}
                        onClick={() => tapPhone(selectedLead, "call")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4520B8] px-3.5 text-xs font-bold text-white shadow-xs hover:bg-[#3A1A9C]"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        Call +91 {selectedLead.phone}
                      </a>
                      <button
                        type="button"
                        onClick={() => openWhatsAppHub(selectedLead, "confirm")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#18845B] px-3.5 text-xs font-bold text-white shadow-xs hover:bg-[#146C4A]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp Hub
                      </button>
                      <button
                        type="button"
                        onClick={() => openWhatsAppHub(selectedLead, "video")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#B2DDFF] bg-[#EFF8FF] px-3.5 text-xs font-bold text-[#175CD3] hover:bg-[#D1E9FF]"
                      >
                        <Video className="h-3.5 w-3.5" />
                        Send Video Link
                      </button>
                      <Button variant="secondary" onClick={handleAppInvite} disabled={savingAction}>
                        <Smartphone className="h-4 w-4" />
                        App invite
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {selectedLead.status !== "not_interested" && (
                        <Button
                          variant="secondary"
                          disabled={savingAction}
                          onClick={() =>
                            patchLead(selectedLead.id, { status: "not_interested" }, "Request marked as cancelled.")
                          }
                        >
                          <XCircle className="h-4 w-4 text-[#B42318]" />
                          Cancel Request
                        </Button>
                      )}
                      <Button
                        variant="danger"
                        onClick={() => setDeleteTarget(selectedLead)}
                        disabled={savingAction}
                      >
                        <Trash2 className="h-4 w-4" />
                        Delete
                      </Button>
                    </div>
                  </div>

                  {savedMeetLink && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B2DDFF] bg-[#EFF8FF] px-4 py-3 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Video className="h-4 w-4 shrink-0 text-[#175CD3]" />
                        <div className="min-w-0">
                          <div className="font-extrabold text-[#175CD3]">
                            Active Google Meet Link {savedMeetTime ? `(${savedMeetTime})` : ""}
                          </div>
                          <div className="truncate text-[11px] font-medium text-[#1849A9]">
                            {savedMeetLink}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(savedMeetLink);
                            setNotice("Google Meet link copied!");
                          }}
                          className="rounded-lg border border-[#B2DDFF] bg-white px-3 py-1.5 font-bold text-[#175CD3] hover:bg-[#F5FAFF]"
                        >
                          Copy Link
                        </button>
                        <a
                          href={savedMeetLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg bg-[#175CD3] px-3 py-1.5 font-bold text-white hover:bg-[#1849A9]"
                        >
                          Join Meet ↗
                        </a>
                      </div>
                    </div>
                  )}

                  {appInviteMsg && (
                    <div className="rounded-xl bg-[#F3EFFE] p-3 text-xs text-[#3A1A9C]">
                      <div className="font-bold">Share this invite with {selectedLead.name}:</div>
                      <div className="mt-1 select-all">{appInviteMsg}</div>
                    </div>
                  )}

                  {/* 2-Column Structured Form inside Modal */}
                  <div className="grid gap-5 lg:grid-cols-2">
                    <div className="space-y-4">
                      {/* Status & Assignee */}
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-bold text-[#17143A]">Lead status</label>
                          <select
                            value={selectedLead.status}
                            disabled={savingAction}
                            onChange={(e) => patchLead(selectedLead.id, { status: e.target.value }, "Status updated.")}
                            className="mt-1 h-10 w-full rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs font-semibold text-[#17143A]"
                          >
                            {STATUS_OPTIONS.map((st) => (
                              <option key={st.value} value={st.value}>
                                {st.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-[#17143A]">Assigned coordinator</label>
                          <select
                            value={selectedLead.assigned_admin_id || ""}
                            disabled={savingAction}
                            onChange={(e) =>
                              patchLead(
                                selectedLead.id,
                                { assigned_admin_id: e.target.value ? Number(e.target.value) : null },
                                "Coordinator assigned."
                              )
                            }
                            className="mt-1 h-10 w-full rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs font-semibold text-[#17143A]"
                          >
                            <option value="">Unassigned</option>
                            {assignees.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.full_name} ({a.role})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Notes */}
                      <div>
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-[#17143A]">Coordinator notes</label>
                          <span className="text-[11px] font-semibold text-[#8A4B00]">
                            No medical details in notes
                          </span>
                        </div>
                        <div className="mt-1 flex gap-2">
                          <input
                            type="text"
                            value={notesDraft}
                            onChange={(e) => setNotesDraft(e.target.value)}
                            placeholder="Availability, language preference, callback notes..."
                            className="h-10 flex-1 rounded-xl border border-[#D9D2EE] px-3 text-xs text-[#17143A]"
                          />
                          <Button
                            variant="secondary"
                            disabled={savingAction}
                            onClick={() =>
                              patchLead(
                                selectedLead.id,
                                {
                                  notes: buildLeadNotes(notesDraft, {
                                    address: addressDraft,
                                    paymentConfirmed,
                                    meetLink: savedMeetLink,
                                    meetTime: savedMeetTime,
                                  }),
                                },
                                "Notes saved."
                              )
                            }
                          >
                            Save
                          </Button>
                        </div>
                      </div>

                      {/* Searchable Nurse / Non-Nursing Staff Picker */}
                      <div className="rounded-2xl border border-[#ECE8F8] bg-[#FAF9FE] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#4520B8]">
                            <UserCheck className="h-4 w-4" />
                            Assign Nurse / Non-Nursing Staff
                          </div>
                          {selectedLead.status !== "converted" && (
                            <button
                              type="button"
                              disabled={savingAction}
                              onClick={() =>
                                patchLead(
                                  selectedLead.id,
                                  { status: "converted" },
                                  "Visit marked as Completed!"
                                )
                              }
                              className="rounded-lg bg-[#ECFDF3] px-2.5 py-1 text-[11px] font-bold text-[#18845B] hover:bg-[#D1FADF]"
                            >
                              ✓ Mark Visit Completed
                            </button>
                          )}
                        </div>

                        {/* Search + Nursing/Non-nursing + Gender filters */}
                        <div className="mt-2.5 space-y-2">
                          <input
                            type="search"
                            value={staffSearch}
                            onChange={(e) => setStaffSearch(e.target.value)}
                            placeholder="Search staff by name, city, or skill..."
                            className="h-9 w-full rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs text-[#17143A]"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex gap-1">
                              {(
                                [
                                  { k: "all", l: "All Staff" },
                                  { k: "nursing", l: "Nursing" },
                                  { k: "non_nursing", l: "Non-nursing" },
                                ] as const
                              ).map((t) => (
                                <button
                                  key={t.k}
                                  type="button"
                                  onClick={() => setStaffTypeFilter(t.k)}
                                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                                    staffTypeFilter === t.k
                                      ? "bg-[#4520B8] text-white"
                                      : "bg-white text-[#4A4766] border border-[#E4DFF5]"
                                  }`}
                                >
                                  {t.l}
                                </button>
                              ))}
                            </div>
                            <div className="flex gap-1">
                              {(
                                [
                                  { k: "all", l: "Any Gender" },
                                  { k: "female", l: "Female" },
                                  { k: "male", l: "Male" },
                                ] as const
                              ).map((g) => (
                                <button
                                  key={g.k}
                                  type="button"
                                  onClick={() => setStaffGenderFilter(g.k)}
                                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                                    staffGenderFilter === g.k
                                      ? "bg-[#17143A] text-white"
                                      : "bg-white text-[#4A4766] border border-[#E4DFF5]"
                                  }`}
                                >
                                  {g.l}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Staff Cards List */}
                          {staffList.length > 0 && (
                            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                              {staffList
                                .filter((st) => {
                                  const stType = (st.profile?.staff_type || "nursing").toLowerCase();
                                  const stGender = (st.profile?.gender || "").toLowerCase();
                                  if (staffTypeFilter !== "all" && stType !== staffTypeFilter) return false;
                                  if (staffGenderFilter !== "all" && stGender !== staffGenderFilter) return false;
                                  if (staffSearch.trim()) {
                                    const q = staffSearch.trim().toLowerCase();
                                    const hay = `${st.full_name} ${st.profile?.city || ""} ${(st.profile?.skills || []).join(" ")}`.toLowerCase();
                                    if (!hay.includes(q)) return false;
                                  }
                                  return true;
                                })
                                .slice(0, 8)
                                .map((st) => {
                                  const isSel = selectedStaff?.id === st.id;
                                  const isNursing = (st.profile?.staff_type || "nursing") === "nursing";
                                  return (
                                    <button
                                      key={st.id}
                                      type="button"
                                      onClick={() => {
                                        setSelectedStaff(st);
                                        setProviderTeam(
                                          `${st.full_name} (${isNursing ? "Nursing" : "Non-nursing"})`
                                        );
                                      }}
                                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                                        isSel
                                          ? "border-[#4520B8] bg-[#F3EFFE]"
                                          : "border-[#E4DFF5] bg-white hover:border-[#C9B8FF]"
                                      }`}
                                    >
                                      <div>
                                        <div className="font-bold text-[#17143A]">{st.full_name}</div>
                                        <div className="text-[10px] text-[#667085]">
                                          {isNursing ? "Nursing" : "Non-nursing"}
                                          {st.profile?.gender ? ` · ${st.profile.gender}` : ""}
                                          {st.profile?.city ? ` · ${st.profile.city}` : ""}
                                        </div>
                                      </div>
                                      <span className="rounded-full bg-[#F3EFFE] px-2 py-0.5 text-[10px] font-bold text-[#4520B8]">
                                        {isSel ? "Selected ✓" : "Select"}
                                      </span>
                                    </button>
                                  );
                                })}
                            </div>
                          )}

                          <input
                            type="text"
                            value={providerTeam}
                            onChange={(e) => setProviderTeam(e.target.value)}
                            placeholder="Selected staff or team name..."
                            className="h-9 w-full rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs text-[#17143A]"
                          />
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={providerSlot}
                              onChange={(e) => setProviderSlot(e.target.value)}
                              placeholder="Visit slot (e.g. Today 6 PM / Night)"
                              className="h-9 flex-1 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs text-[#17143A]"
                            />
                            <Button
                              variant="primary"
                              disabled={savingAction || !providerTeam.trim()}
                              onClick={() =>
                                patchLead(
                                  selectedLead.id,
                                  { provider_team: providerTeam.trim(), provider_slot: providerSlot.trim() },
                                  "Staff assigned & details updated!"
                                )
                              }
                            >
                              Assign Staff
                            </Button>
                          </div>

                          {/* Send full patient details to selected staff's WhatsApp / App */}
                          {selectedStaff?.profile?.work_phone && providerTeam && (
                            <a
                              href={`https://wa.me/91${selectedStaff.profile.work_phone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(
                                `New VivoQuest Homecare Assignment (${selectedLead.request_number}):\nPatient: ${selectedLead.name}\nPhone: +91 ${selectedLead.phone}\nService: ${selectedLead.service_name}${selectedLead.sub_option ? ` (${selectedLead.sub_option})` : ""}\nCity: ${selectedLead.city}${addressDraft ? `\nAddress: ${addressDraft}` : ""}\nPreferred Slot: ${selectedLead.preferred_date} (${selectedLead.time_window})\nAssigned Slot: ${providerSlot || "Confirm with patient"}\nPlease call the patient, confirm the visit, and mark Visit Completed after finishing.`
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#18845B] px-3 py-2 text-xs font-bold text-white hover:bg-[#146C4A]"
                            >
                              <Send className="h-3.5 w-3.5" />
                              Send Patient Details to {selectedStaff.full_name} (WhatsApp)
                            </a>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {/* Visit Readiness: Payment Confirmation & Patient Address */}
                      <div className="rounded-2xl border border-[#E4DFF5] bg-gradient-to-br from-[#FAF9FE] to-white p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-[#17143A]">
                            Visit Readiness (Location &amp; Payment)
                          </span>
                          <button
                            type="button"
                            disabled={savingAction}
                            onClick={() => {
                              const nextPay = !paymentConfirmed;
                              setPaymentConfirmed(nextPay);
                              patchLead(
                                selectedLead.id,
                                {
                                  notes: buildLeadNotes(notesDraft, {
                                    address: addressDraft,
                                    paymentConfirmed: nextPay,
                                    meetLink: savedMeetLink,
                                    meetTime: savedMeetTime,
                                  }),
                                },
                                nextPay ? "Payment marked as Confirmed!" : "Payment marked as Pending."
                              );
                            }}
                            className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                              paymentConfirmed
                                ? "bg-[#ECFDF3] text-[#18845B] border border-[#ABEFC6]"
                                : "bg-[#FEF0C7] text-[#8A4B00] border border-[#FEDF89]"
                            }`}
                          >
                            {paymentConfirmed ? "✓ Payment Confirmed" : "Payment Pending"}
                          </button>
                        </div>

                        <div className="mt-2.5 flex gap-2">
                          <input
                            type="text"
                            value={addressDraft}
                            onChange={(e) => setAddressDraft(e.target.value)}
                            placeholder="Full home address / landmark for visiting nurse..."
                            className="h-9 flex-1 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs text-[#17143A]"
                          />
                          <Button
                            variant="secondary"
                            disabled={savingAction}
                            onClick={() =>
                              patchLead(
                                selectedLead.id,
                                {
                                  notes: buildLeadNotes(notesDraft, {
                                    address: addressDraft,
                                    paymentConfirmed,
                                    meetLink: savedMeetLink,
                                    meetTime: savedMeetTime,
                                  }),
                                },
                                "Patient address saved."
                              )
                            }
                          >
                            Save
                          </Button>
                        </div>
                      </div>

                      {/* Log a call */}
                      <form onSubmit={submitCallLog} className="rounded-2xl border border-[#ECE8F8] p-4">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-xs font-extrabold text-[#17143A]">
                            <Clock className="h-4 w-4 text-[#4520B8]" />
                            Log call outcome
                          </span>
                          <span className="text-[11px] text-[#667085]">No health details</span>
                        </div>
                        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                          <select
                            value={callOutcome}
                            onChange={(e) => setCallOutcome(e.target.value)}
                            className="h-10 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs font-semibold text-[#17143A]"
                          >
                            {OUTCOME_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>

                          {callOutcome === "call_back_later" && (
                            <input
                              type="datetime-local"
                              value={callbackAt}
                              onChange={(e) => setCallbackAt(e.target.value)}
                              required
                              className="h-10 rounded-xl border border-[#D9D2EE] bg-white px-3 text-xs text-[#17143A]"
                            />
                          )}
                        </div>
                        <div className="mt-2.5 flex gap-2">
                          <input
                            type="text"
                            value={callNote}
                            onChange={(e) => setCallNote(e.target.value)}
                            placeholder="Short outcome note..."
                            className="h-10 flex-1 rounded-xl border border-[#D9D2EE] px-3 text-xs text-[#17143A]"
                          />
                          <Button type="submit" variant="primary" disabled={savingAction}>
                            <Send className="h-3.5 w-3.5" />
                            Log call
                          </Button>
                        </div>
                      </form>

                      {/* Call history */}
                      <div className="rounded-2xl border border-[#ECE8F8] bg-[#FAF9FE] p-4">
                        <div className="text-xs font-bold text-[#17143A]">Call history ({callLogs.length})</div>
                        {callLogs.length === 0 ? (
                          <p className="mt-1.5 text-xs text-[#667085]">No calls logged yet.</p>
                        ) : (
                          <ul className="mt-2.5 max-h-48 space-y-2 overflow-y-auto">
                            {callLogs.map((cl) => (
                              <li key={cl.id} className="rounded-xl bg-white px-3 py-2 text-xs shadow-2xs">
                                <div className="flex items-center justify-between font-bold text-[#17143A]">
                                  <span>
                                    {cl.called_by_name} · {cl.outcome.replace(/_/g, " ")}
                                  </span>
                                  <span className="text-[11px] font-medium text-[#667085]">
                                    {formatIst(cl.created_at)}
                                  </span>
                                </div>
                                {cl.note && <div className="mt-0.5 text-[#4A4766]">{cl.note}</div>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {waTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17143A]/60 p-4 backdrop-blur-xs">
          <Card className="w-full max-w-lg overflow-hidden p-0">
            <div className="flex items-center justify-between border-b border-[#ECE8F8] bg-[#ECFDF3] px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#18845B] text-white">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#17143A]">
                    WhatsApp &amp; Google Meet Hub
                  </h3>
                  <p className="text-xs font-semibold text-[#18845B]">
                    To: {waTarget.name} (+91 {waTarget.phone}) · {waTarget.service_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWaTarget(null)}
                aria-label="Close WhatsApp hub"
                className="rounded-lg p-1.5 text-[#4A4766] hover:bg-white/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div>
                <div className="text-xs font-bold text-[#17143A]">Choose message template</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    { key: "confirm" as const, label: "Booking Confirmation" },
                    { key: "assigned" as const, label: "Nurse / Staff Assigned" },
                    { key: "video" as const, label: "Google Meet Link" },
                    { key: "app" as const, label: "App Download (7 Modes)" },
                    { key: "custom" as const, label: "Custom" },
                  ].map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => {
                        setWaTemplate(t.key);
                        setWaMessage(buildWaMessage(waTarget, t.key, waVideoLink, waTime));
                      }}
                      className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                        waTemplate === t.key
                          ? "bg-[#4520B8] text-white"
                          : "bg-[#F3EFFE] text-[#3A1A9C] hover:bg-[#EAE4FF]"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scheduled Time Input (always available so timing is never missing) */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#17143A]">
                    Scheduled Time (IST)
                  </label>
                  <input
                    type="text"
                    value={waTime}
                    onChange={(e) => {
                      const val = e.target.value;
                      setWaTime(val);
                      setWaMessage(buildWaMessage(waTarget, waTemplate, waVideoLink, val));
                    }}
                    placeholder="e.g. 10:30 AM"
                    className="mt-1 h-10 w-full rounded-xl border border-[#D9D2EE] px-3 text-xs font-semibold text-[#17143A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#17143A]">
                    Preferred Date
                  </label>
                  <div className="mt-1 flex h-10 items-center rounded-xl border border-[#ECE8F8] bg-[#FAF9FE] px-3 text-xs font-bold text-[#4A4766]">
                    {waTarget.preferred_date} ({waTarget.time_window})
                  </div>
                </div>
              </div>

              {waTemplate === "video" && (
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-[#17143A]">
                      Paste Google Meet Link
                    </label>
                    <a
                      href="https://meet.google.com/new"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-bold text-[#175CD3] hover:underline"
                    >
                      + Create Google Meet ↗
                    </a>
                  </div>
                  <input
                    type="url"
                    value={waVideoLink}
                    onChange={(e) => {
                      const val = e.target.value;
                      setWaVideoLink(val);
                      setWaMessage(buildWaMessage(waTarget, "video", val, waTime));
                    }}
                    placeholder="https://meet.google.com/xxx-xxxx-xxx"
                    className="mt-1 h-10 w-full rounded-xl border border-[#D9D2EE] px-3 text-xs text-[#17143A]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#17143A]">
                  Message preview (editable)
                </label>
                <textarea
                  rows={5}
                  value={waMessage}
                  onChange={(e) => setWaMessage(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D9D2EE] p-3 text-xs leading-relaxed text-[#17143A]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <a
                  href={`tel:+91${waTarget.phone}`}
                  onClick={() => tapPhone(waTarget, "call")}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#D9D2EE] px-4 text-xs font-bold text-[#3A1A9C] hover:bg-[#F3EFFE]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  Call Instead
                </a>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => setWaTarget(null)}>
                    Close
                  </Button>
                  <a
                    href={`https://wa.me/91${waTarget.phone}?text=${encodeURIComponent(waMessage)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      tapPhone(waTarget, "whatsapp");
                      if (waTemplate === "video" && waVideoLink.trim()) {
                        const existing = parseLeadMeta(waTarget.notes);
                        const updatedNotes = buildLeadNotes(existing.cleanNotes, {
                          address: existing.address,
                          paymentConfirmed: existing.paymentConfirmed,
                          meetLink: waVideoLink.trim(),
                          meetTime: waTime.trim(),
                        });
                        setSavedMeetLink(waVideoLink.trim());
                        setSavedMeetTime(waTime.trim());
                        patchLead(
                          waTarget.id,
                          { notes: updatedNotes },
                          `Google Meet link saved & opened on WhatsApp for ${waTarget.name}.`
                        );
                      } else {
                        setNotice(`WhatsApp message opened for ${waTarget.name}.`);
                      }
                      setWaTarget(null);
                    }}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#18845B] px-5 text-xs font-bold text-white shadow-sm hover:bg-[#146C4A]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send on WhatsApp
                  </a>
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17143A]/50 p-4">
          <Card className="w-full max-w-md p-6">
            <h3 className="text-lg font-extrabold text-[#17143A]">Delete service lead?</h3>
            <p className="mt-1.5 text-sm text-[#4A4766]">
              This permanently removes {deleteTarget.request_number} ({deleteTarget.name}) and writes an audit entry.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={confirmDelete} disabled={savingAction}>
                Delete lead
              </Button>
            </div>
          </Card>
        </div>
      )}

      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17143A]/50 p-4">
          <Card className="w-full max-w-md p-6">
            <h3 className="text-lg font-extrabold text-[#17143A]">Callback SLA & Retention</h3>
            <p className="mt-1 text-xs text-[#667085]">
              One central setting for callback hours, working hours (IST), and lead retention days.
            </p>
            <form onSubmit={saveLeadSettings} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#17143A]">Callback promise (hours)</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  disabled={!isAdmin}
                  value={leadSettings.callback_hours}
                  onChange={(e) => setLeadSettings({ ...leadSettings, callback_hours: Number(e.target.value) })}
                  className="mt-1 h-10 w-full rounded-xl border border-[#D9D2EE] px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#17143A]">Work start (hour IST)</label>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    disabled={!isAdmin}
                    value={leadSettings.work_start_hour}
                    onChange={(e) => setLeadSettings({ ...leadSettings, work_start_hour: Number(e.target.value) })}
                    className="mt-1 h-10 w-full rounded-xl border border-[#D9D2EE] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#17143A]">Work end (hour IST)</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    disabled={!isAdmin}
                    value={leadSettings.work_end_hour}
                    onChange={(e) => setLeadSettings({ ...leadSettings, work_end_hour: Number(e.target.value) })}
                    className="mt-1 h-10 w-full rounded-xl border border-[#D9D2EE] px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#17143A]">Retention period (days)</label>
                <input
                  type="number"
                  min={7}
                  max={3650}
                  disabled={!isAdmin}
                  value={leadSettings.retention_days}
                  onChange={(e) => setLeadSettings({ ...leadSettings, retention_days: Number(e.target.value) })}
                  className="mt-1 h-10 w-full rounded-xl border border-[#D9D2EE] px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setSettingsOpen(false)}>
                  Close
                </Button>
                {isAdmin && (
                  <Button type="submit" variant="primary">
                    Save settings
                  </Button>
                )}
              </div>
            </form>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
