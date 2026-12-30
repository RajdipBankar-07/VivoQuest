"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, HelpCircle, MessageCircle, Search, Settings, ShieldAlert, Trash2, UserCheck, Users, X } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  Skeleton,
  StatusChip,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell, formatInr } from "@/lib/formatters";

interface ExtraCareItem {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_short_name: string;
  patient_phone?: string;
  patient_email?: string;
  patient_address?: string;
  staff_type: string;
  care_type: string;
  gender_preference: string;
  service_area: string;
  start_date: string;
  start_time: string;
  duration_text: string;
  duration_value: number;
  duration_unit: string;
  note: string;
  status: string;
  stage: string;
  payment_status: string;
  patient_price_paise: number;
  platform_fee_percent: number | null;
  staff_amount_paise: number;
  matched_staff_name: string | null;
  assigned_nurse_id: number | null;
  assignment_expires_at: string | null;
  accepted_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  staff_care_notes?: string;
  admin_message?: string | null;
  start_photo_data_url?: string | null;
  completion_photo_data_url?: string | null;
  visit_summary?: {
    patient_age?: string;
    patient_gender?: string;
    health_overview?: string;
    disease_details?: string;
    needs_extra_care?: string;
    start_notes?: string;
    start_photo_taken_at?: string;
    start_photo_2_data_url?: string | null;
    start_photo_2_taken_at?: string;
    stay_duration_text?: string;
    final_health_status?: string;
    visit_feedback?: string;
    completion_photo_taken_at?: string;
    completion_photo_2_data_url?: string | null;
    completion_photo_2_taken_at?: string;
  };
  starts_in_hours: number | null;
  is_urgent: boolean;
  notified_count: number;
}

interface MatchingStaffRow {
  id: number;
  display_name: string;
  full_name?: string;
  staff_type: string;
  gender: string;
  city?: string;
  service_zones?: string[];
  distance_km: number | null;
  free_window: string;
  is_free_now: boolean;
  is_free_for_request?: boolean;
  busy_reason?: string;
  date_visit_count?: number;
  current_visit_status?: string | null;
  id_verification_status?: string;
}

interface StaffScheduleProfile {
  nurse_id: number;
  full_name: string;
  staff_type: string;
  gender: string;
  city: string;
  service_zones: string[];
  phone: string;
  email: string;
  bio: string;
  experience_years: number | null;
  id_verification_status: string;
  education: Array<{ id?: string; title?: string; institution?: string; year?: string; status?: string }>;
  certificates: Array<{ id?: string; title?: string; issuer?: string; year?: string; status?: string }>;
  target_date: string;
  current_visit: {
    id: number;
    scheduled_date: string;
    scheduled_time: string;
    status: string;
    patient_name: string;
    area: string;
  } | null;
  schedule: Array<{
    kind: string;
    id: number;
    date: string;
    time: string;
    status: string;
    patient_name: string;
    area: string;
    is_target_date: boolean;
  }>;
  unavailability: Array<{
    id: number;
    start_at: string | null;
    end_at: string | null;
    reason: string;
  }>;
  completed_stats?: {
    home_nursing_count: number;
    extra_care_count: number;
    total_count: number;
  };
}

interface TabCounts {
  requested: number;
  quote_sent: number;
  awaiting_payment: number;
  paid: number;
  assigned: number;
  in_progress: number;
  completed: number;
  cancelled_refunded: number;
}

const TABS: Array<{ key: keyof TabCounts; label: string }> = [
  { key: "awaiting_payment", label: "Awaiting payment" },
  { key: "paid", label: "Paid, assign" },
  { key: "assigned", label: "Assigned" },
  { key: "in_progress", label: "In progress" },
  { key: "completed", label: "Completed" },
  { key: "cancelled_refunded", label: "Cancelled and refunded" },
];

const PROGRESS_STEPS = ["Requested", "Quote sent", "Paid", "Assigned", "Started", "Done"];

function stepIndexForStage(stage: string): number {
  if (stage === "requested") return 0;
  if (stage === "quote_sent" || stage === "awaiting_payment") return 1;
  if (stage === "paid" || stage === "unmatched") return 2;
  if (stage === "assigned" || stage === "accepted") return 3;
  if (stage === "in_progress") return 4;
  if (stage === "completed") return 5;
  return 0;
}

function careLabel(careType: string): string {
  const k = (careType || "").toUpperCase();
  if (k === "FEW_HOURS") return "Stay a few hours";
  if (k === "FULL_DAY") return "Full day care";
  if (k === "BED_CARE") return "Bed care";
  if (k === "CHECKUP_VISIT") return "Checkup visit";
  return careType || "Extra care";
}

function genderLabel(g: string): string {
  const low = (g || "").toLowerCase();
  if (low === "male") return "Male preferred";
  if (low === "female") return "Female preferred";
  return "Any";
}

function stageTone(stage: string): "success" | "warning" | "danger" | "purple" | "neutral" {
  if (stage === "completed" || stage === "accepted" || stage === "paid") return "success";
  if (stage === "awaiting_payment" || stage === "assigned" || stage === "in_progress") return "warning";
  if (stage === "cancelled" || stage === "refunded" || stage === "unmatched") return "danger";
  return "purple";
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || "")
      .join("") || "ST"
  );
}

export default function AdminExtraCareRequestsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [items, setItems] = useState<ExtraCareItem[]>([]);
  const [counts, setCounts] = useState<TabCounts>({
    requested: 0,
    quote_sent: 0,
    awaiting_payment: 0,
    paid: 0,
    assigned: 0,
    in_progress: 0,
    completed: 0,
    cancelled_refunded: 0,
  });
  const [activeTab, setActiveTab] = useState<keyof TabCounts>("paid");
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [careType, setCareType] = useState("all");
  const [gender, setGender] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [areaFilter, setAreaFilter] = useState("all");
  const [serviceAreas, setServiceAreas] = useState<string[]>(["Mumbai"]);
  const [searchText, setSearchText] = useState("");
  const [timeoutMins, setTimeoutMins] = useState(30);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [actionModalOpen, setActionModalOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 20 | 50>(10);
  const [matchingStaff, setMatchingStaff] = useState<MatchingStaffRow[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffSort, setStaffSort] = useState<"nearest" | "name">("nearest");
  const [staffTypeFilter, setStaffTypeFilter] = useState<"match" | "all" | "nursing" | "non_nursing">("match");
  const [staffAvailFilter, setStaffAvailFilter] = useState<"all" | "free_at_time" | "free_now" | "busy">("all");
  const [staffSearch, setStaffSearch] = useState("");
  const [staffProfileOpen, setStaffProfileOpen] = useState(false);
  const [staffProfileLoading, setStaffProfileLoading] = useState(false);
  const [staffProfileData, setStaffProfileData] = useState<StaffScheduleProfile | null>(null);
  const [showReassignPicker, setShowReassignPicker] = useState(false);

  useEffect(() => {
    setShowReassignPicker(false);
  }, [selectedId]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // Confirm dialogs
  const [confirmAssignStaff, setConfirmAssignStaff] = useState<MatchingStaffRow | null>(null);
  const [confirmBroadcast, setConfirmBroadcast] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [confirmPayOpen, setConfirmPayOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [quoteAmountInr, setQuoteAmountInr] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [busyAction, setBusyAction] = useState(false);

  // Matching settings modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cfgDeadline, setCfgDeadline] = useState("20");
  const [cfgReminder, setCfgReminder] = useState("120");
  const [cfgMaxRem, setCfgMaxRem] = useState("2");
  const [cfgTimeout, setCfgTimeout] = useState("30");
  const [cfgMaxHrs, setCfgMaxHrs] = useState("24");
  const [cfgMaxDays, setCfgMaxDays] = useState("30");
  const [cfgAreas, setCfgAreas] = useState("Mumbai");
  const [savingCfg, setSavingCfg] = useState(false);

  const loadList = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        params.set("stage", activeTab);
        if (careType !== "all") params.set("care_type", careType);
        if (gender !== "all") params.set("gender", gender);
        if (dateFilter !== "all") params.set("date_filter", dateFilter);
        if (areaFilter !== "all") params.set("area", areaFilter);
        if (searchText.trim()) params.set("q", searchText.trim());

        const res = await fetch(`${API_URL}/admin/extra-care-requests?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) throw new Error("Failed to load extra care requests.");
        const data = await res.json();
        const rows: ExtraCareItem[] = Array.isArray(data?.items) ? data.items : [];
        setItems(rows);
        if (data?.counts) setCounts(data.counts);
        if (data?.staff_response_timeout_minutes) setTimeoutMins(data.staff_response_timeout_minutes);
        if (Array.isArray(data?.service_areas) && data.service_areas.length > 0) {
          setServiceAreas(data.service_areas);
        }
        setSelectedId((prev) => (prev && rows.some((r) => r.id === prev) ? prev : rows[0]?.id ?? null));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load extra care requests.");
      } finally {
        setLoading(false);
      }
    },
    [activeTab, areaFilter, careType, dateFilter, gender, router, searchText],
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      clearSessionAndRedirect(router);
      return;
    }
    setUserName(sess.name || "VivoQuest Admin");
    loadList(sess.token);
  }, [loadList, router]);

  const selected = useMemo(
    () => items.find((it) => it.id === selectedId) ?? items[0] ?? null,
    [items, selectedId],
  );

  const loadMatchingStaff = useCallback(async () => {
    if (!selected) {
      setMatchingStaff([]);
      return;
    }
    const sess = getAdminSession();
    if (!sess) return;
    setStaffLoading(true);
    try {
      const p = new URLSearchParams();
      p.set("sort_by", staffSort);
      if (staffTypeFilter !== "match") p.set("staff_type", staffTypeFilter);
      p.set("availability", staffAvailFilter);
      if (staffSearch.trim()) p.set("q", staffSearch.trim());
      const res = await fetch(
        `${API_URL}/admin/extra-care-requests/${selected.id}/matching-staff?${p.toString()}`,
        { headers: { Authorization: `Bearer ${sess.token}` } },
      );
      if (res.ok) {
        setMatchingStaff(await res.json());
      } else {
        setMatchingStaff([]);
      }
    } catch {
      setMatchingStaff([]);
    } finally {
      setStaffLoading(false);
    }
  }, [selected, staffAvailFilter, staffSearch, staffSort, staffTypeFilter]);

  async function openStaffProfile(staffId: number) {
    const sess = getAdminSession();
    if (!sess) return;
    setStaffProfileOpen(true);
    setStaffProfileLoading(true);
    setStaffProfileData(null);
    try {
      const d = selected?.start_date ? `?date=${encodeURIComponent(selected.start_date)}` : "";
      const res = await fetch(`${API_URL}/admin/nurses/${staffId}/schedule-profile${d}`, {
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (res.ok) {
        setStaffProfileData(await res.json());
      }
    } catch {
      // ignore
    } finally {
      setStaffProfileLoading(false);
    }
  }

  useEffect(() => {
    loadMatchingStaff();
  }, [loadMatchingStaff]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, areaFilter, careType, dateFilter, gender, searchText]);

  async function openSettingsModal() {
    const sess = getAdminSession();
    if (!sess) return;
    setSettingsOpen(true);
    try {
      const res = await fetch(`${API_URL}/admin/extra-care-matching-config`, {
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (res.ok) {
        const cfg = await res.json();
        setCfgDeadline(String(cfg.matching_deadline_hours ?? 20));
        setCfgReminder(String(cfg.reminder_after_minutes ?? 120));
        setCfgMaxRem(String(cfg.max_reminders ?? 2));
        setCfgTimeout(String(cfg.staff_response_timeout_minutes ?? 30));
        setCfgMaxHrs(String(cfg.max_hours_per_request ?? 24));
        setCfgMaxDays(String(cfg.max_days_per_request ?? 30));
        setCfgAreas(Array.isArray(cfg.service_areas) ? cfg.service_areas.join(", ") : "Mumbai");
      }
    } catch {
      // ignore
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const sess = getAdminSession();
    if (!sess) return;
    setSavingCfg(true);
    try {
      const res = await fetch(`${API_URL}/admin/extra-care-matching-config`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({
          matching_deadline_hours: Number(cfgDeadline) || 20,
          reminder_after_minutes: Number(cfgReminder) || 120,
          max_reminders: Number(cfgMaxRem) || 2,
          staff_response_timeout_minutes: Number(cfgTimeout) || 30,
          max_hours_per_request: Number(cfgMaxHrs) || 24,
          max_days_per_request: Number(cfgMaxDays) || 30,
          service_areas: cfgAreas
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      if (!res.ok) throw new Error("Failed to save matching settings.");
      setSettingsOpen(false);
      setNotice("Matching settings saved.");
      loadList(sess.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleConfirmAssign() {
    if (!selected || !confirmAssignStaff) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyAction(true);
    setError("");
    try {
      const isReassign = selected.stage === "assigned" || selected.stage === "accepted";
      const ep = isReassign
        ? `${API_URL}/admin/extra-care-requests/${selected.id}/reassign`
        : `${API_URL}/admin/extra-care-requests/${selected.id}/assign`;
      const res = await fetch(ep, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ staff_id: confirmAssignStaff.id }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || "Assignment failed.");
      }
      setNotice(`Assigned ${confirmAssignStaff.full_name || confirmAssignStaff.display_name} to Request #${selected.id}.`);
      setConfirmAssignStaff(null);
      await loadList(sess.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Assignment failed.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleConfirmBroadcast() {
    if (!selected) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyAction(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/extra-care-requests/${selected.id}/retry-matching`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || "Broadcast failed.");
      }
      const d = await res.json();
      setNotice(`Sent to ${d.new_offers ?? 0} matching staff for Request #${selected.id}.`);
      setConfirmBroadcast(false);
      await loadList(sess.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Broadcast failed.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleConfirmCancel() {
    if (!selected) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyAction(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/extra-care-requests/${selected.id}/cancel`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ reason: cancelReason.trim() || "Cancelled by admin" }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || "Cancel failed.");
      }
      setNotice(`Request #${selected.id} cancelled.`);
      setConfirmCancelOpen(false);
      setCancelReason("");
      await loadList(sess.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cancel failed.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleConfirmPayment() {
    if (!selected) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyAction(true);
    setError("");
    try {
      const amt = quoteAmountInr.trim() ? Number(quoteAmountInr.trim()) : undefined;
      if (amt !== undefined && (Number.isNaN(amt) || amt < 0)) {
        throw new Error("Please enter a valid rupee amount.");
      }
      const res = await fetch(`${API_URL}/admin/extra-care-requests/${selected.id}/confirm-payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify(amt !== undefined ? { amount_inr: amt } : {}),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || "Could not confirm payment.");
      }
      const confirmedId = selected.id;
      setNotice(`Payment confirmed for Request #${confirmedId}. Ready to assign a nurse.`);
      setConfirmPayOpen(false);
      setQuoteAmountInr("");
      setSelectedId(confirmedId);
      setActiveTab("paid");
      await loadList(sess.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm payment.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteRequest() {
    if (!selected) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyAction(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/extra-care-requests/${selected.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || "Could not delete request.");
      }
      setNotice(`Deleted Request #${selected.id}.`);
      setConfirmDeleteOpen(false);
      setActionModalOpen(false);
      await loadList(sess.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete request.");
    } finally {
      setBusyAction(false);
    }
  }

  function buildWhatsAppHref(item: ExtraCareItem): string | null {
    const digits = (item.patient_phone || "").replace(/\D/g, "");
    if (digits.length < 10) return null;
    const e164 = digits.length === 10 ? `91${digits}` : digits;
    const amtText = quoteAmountInr.trim()
      ? `Total charges: ₹${quoteAmountInr.trim()}. `
      : item.patient_price_paise > 0
        ? `Total charges: ₹${Math.round(item.patient_price_paise / 100)}. `
        : "";
    const msg = `Hello ${item.patient_name || item.patient_short_name}, this is VivoQuest Care Team regarding your Extra Care Request #${item.id} (${item.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"}, ${item.start_date} at ${item.start_time}, ${item.duration_text}). ${amtText}Please reply or complete payment using our scanner so we can assign your care provider.`;
    return `https://wa.me/${e164}?text=${encodeURIComponent(msg)}`;
  }

  function handleExportCsv() {
    const header = [
      "Request",
      "Patient",
      "Phone",
      "Staff Type",
      "Gender",
      "Start Date",
      "Start Time",
      "Duration",
      "Area",
      "Stage",
      "Payment",
      "Total (INR)",
    ];
    const lines = [header.map(csvSafeCell).join(",")];
    for (const r of items) {
      lines.push(
        [
          `#${r.id}`,
          r.patient_name || r.patient_short_name,
          r.patient_phone || "—",
          r.staff_type,
          genderLabel(r.gender_preference),
          r.start_date,
          r.start_time,
          r.duration_text,
          r.service_area,
          r.stage,
          r.payment_status || "none",
          (r.patient_price_paise / 100).toFixed(2),
        ]
          .map(csvSafeCell)
          .join(","),
      );
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `extra-care-${activeTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeStep = selected ? stepIndexForStage(selected.stage) : 0;

  return (
    <AppShell
      title="Extra care requests"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="MONITOR"
        title="Extra care requests"
        subtitle="Patient & family book with 4-tier Rate Cards, pay via Razorpay, trigger a Red Alert, and Admin assigns matching staff."
        action={
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="secondary" onClick={() => setHowItWorksOpen(true)} className="!flex-row whitespace-nowrap">
              <HelpCircle className="h-4 w-4 shrink-0" />
              <span>How it works</span>
            </Button>
            <Button variant="secondary" onClick={openSettingsModal} className="!flex-row whitespace-nowrap">
              <Settings className="h-4 w-4 shrink-0" />
              <span>Matching settings</span>
            </Button>
            <Button
              variant="primary"
              onClick={handleExportCsv}
              disabled={items.length === 0}
              className="!flex-row whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>Export Excel CSV</span>
            </Button>
          </div>
        }
      />

      {(counts.paid || 0) > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <div className="flex items-center gap-2 font-bold">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#DC2626]" />
            <span>RED ALERT: {counts.paid} paid extra care request{counts.paid === 1 ? "" : "s"} awaiting staff assignment.</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("paid")}
            className="rounded-xl bg-[#DC2626] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#B91C1C] cursor-pointer"
          >
            View Paid Requests
          </button>
        </div>
      )}

      {notice && (
        <div className="mb-4 rounded-2xl border border-[#ABEFC6] bg-[#ECFDF3] px-4 py-2.5 text-sm font-semibold text-[#18845B]">
          {notice}
        </div>
      )}

      {/* Status tabs with real counts */}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Request status tabs">
        {TABS.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.key)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                active
                  ? "bg-[#4520B8] text-white shadow-xs"
                  : "border border-[#E4DFF5] bg-white text-[#17143A] hover:bg-[#F3EFFE]"
              }`}
            >
              {t.label} <span className={active ? "text-white/90" : "text-[#667085]"}>{counts[t.key]}</span>
            </button>
          );
        })}
      </div>

      {/* Filters bar */}
      <div className="mb-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
        <select
          aria-label="Filter by care type"
          value={careType}
          onChange={(e) => setCareType(e.target.value)}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] lg:col-span-2"
        >
          <option value="all">Care type: All</option>
          <option value="nursing">Nursing</option>
          <option value="non_nursing">Non-nursing</option>
        </select>

        <select
          aria-label="Filter by gender"
          value={gender}
          onChange={(e) => setGender(e.target.value)}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] lg:col-span-2"
        >
          <option value="all">Gender: All</option>
          <option value="male">Male</option>
          <option value="female">Female</option>
          <option value="any">Any</option>
        </select>

        <select
          aria-label="Filter by date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] lg:col-span-2"
        >
          <option value="all">Date: All dates</option>
          <option value="today">Today (IST)</option>
          <option value="this_week">This week</option>
        </select>

        <select
          aria-label="Filter by area"
          value={areaFilter}
          onChange={(e) => setAreaFilter(e.target.value)}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] lg:col-span-2"
        >
          <option value="all">Area: All</option>
          {serviceAreas.map((a) => (
            <option key={a} value={a}>
              Area: {a}
            </option>
          ))}
        </select>

        <div className="relative sm:col-span-2 lg:col-span-4">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search by patient or request number"
            aria-label="Search by patient or request number"
            className="w-full rounded-xl border border-[#E4DFF5] bg-white py-2 pl-9 pr-3 text-xs font-medium text-[#17143A] placeholder:text-[#667085] focus:border-[#4520B8] focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="mb-5">
          <ErrorState
            message={error}
            onRetry={() => {
              const s = getAdminSession();
              if (s) loadList(s.token);
            }}
          />
        </div>
      )}

      {loading ? (
        <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users className="h-7 w-7 text-[#4520B8]" />}
            title="No extra care requests in this view"
            description="Try switching status tabs or clearing your filters."
          />
        </Card>
      ) : (
        (() => {
          const sortedItems = [...items].sort((a, b) => {
            const rank = (st: string) =>
              st === "requested" ? 0 : st === "paid" || st === "unmatched" ? 1 : st === "completed" || st === "cancelled" || st === "refunded" ? 3 : 2;
            const rDiff = rank(a.stage) - rank(b.stage);
            if (rDiff !== 0) return rDiff;
            return b.id - a.id;
          });
          const totalPages = Math.max(1, Math.ceil(sortedItems.length / pageSize));
          const safePage = Math.min(currentPage, totalPages);
          const pageItems = sortedItems.slice((safePage - 1) * pageSize, safePage * pageSize);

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
            <div>
              <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                {pageItems.map((r) => {
                  const isPaid = r.payment_status === "paid" || r.stage === "paid" || r.stage === "assigned" || r.stage === "accepted" || r.stage === "in_progress" || r.stage === "completed";
                  return (
                    <div
                      key={r.id}
                      onClick={() => {
                        setSelectedId(r.id);
                        setActionModalOpen(true);
                      }}
                      className={`group cursor-pointer rounded-2xl border bg-white p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#4520B8] hover:shadow-md hover:shadow-[#4520B8]/10 ${
                        r.stage === "requested"
                          ? "border-[#C9B8FF] ring-1 ring-[#4520B8]/10"
                          : r.stage === "completed"
                          ? "border-[#ABEFC6]"
                          : "border-[#E8E3F7]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-extrabold text-[#4520B8]">
                              Request #{r.id}
                            </span>
                            <StatusChip status={r.stage.replace("_", " ")} />
                          </div>
                          <div className="mt-1 truncate text-base font-extrabold text-[#17143A] group-hover:text-[#4520B8]">
                            {r.patient_name || r.patient_short_name}
                          </div>
                          <div className="truncate text-[11px] font-semibold text-[#4A4766]">
                            {r.service_area} zone · {r.start_date}, {r.start_time}
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          {r.patient_price_paise > 0 ? (
                            <div className="text-sm font-extrabold text-[#17143A]">
                              {formatInr(r.patient_price_paise / 100)}
                            </div>
                          ) : (
                            <span className="rounded-full bg-[#FFF4E5] px-2.5 py-0.5 text-[10px] font-bold text-[#8A4B00]">
                              Quote pending
                            </span>
                          )}
                          <div
                            className={`mt-1 text-[10px] font-bold ${
                              isPaid ? "text-[#18845B]" : "text-[#8A4B00]"
                            }`}
                          >
                            {isPaid ? "✓ Paid" : "Pay pending"}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-[#FAF9FE] px-2.5 py-2 text-[11px]">
                        <div>
                          <div className="text-[9px] font-bold uppercase text-[#667085]">Staff</div>
                          <div className="truncate font-bold text-[#4520B8]">
                            {r.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] font-bold uppercase text-[#667085]">Gender</div>
                          <div className="truncate font-bold text-[#17143A]">
                            {genderLabel(r.gender_preference)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] font-bold uppercase text-[#667085]">Duration</div>
                          <div className="truncate font-bold text-[#17143A]">{r.duration_text}</div>
                        </div>
                      </div>

                      {r.matched_staff_name && (
                        <div className="mt-2 truncate rounded-lg bg-[#ECFDF3] px-2.5 py-1 text-[11px] font-semibold text-[#18845B]">
                          Assigned: {r.matched_staff_name}
                        </div>
                      )}

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F2EFFB] pt-2.5">
                        {r.is_urgent ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[10px] font-bold text-[#8A4B00]">
                            <ShieldAlert className="h-3 w-3" />
                            In {Math.max(0, Math.round(r.starts_in_hours ?? 1))}h
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-[#667085]">
                            {careLabel(r.care_type)}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#4520B8] px-3 py-1 text-[11px] font-bold text-white shadow-2xs transition group-hover:bg-[#3A1A9C]">
                          Handle →
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination Bar (10 / 20 / 50 per page) */}
              {sortedItems.length > 0 && (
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
              )}
            </div>
          );
        })()
      )}

      {/* Action Modal for Extra Care Request */}
      {actionModalOpen && selected && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#17143A]/60 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActionModalOpen(false);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-3xl border border-[#ECE8F8] bg-[#FAF9FE] p-5 shadow-2xl sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#4520B8]">
                Manage Extra Care Request #{selected.id}
              </div>
              <button
                type="button"
                onClick={() => setActionModalOpen(false)}
                aria-label="Close request modal"
                className="rounded-xl border border-[#D9D2EE] bg-white p-2 text-[#4A4766] hover:bg-[#F3EFFE] hover:text-[#17143A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {/* Detail & Assign Body */}
            <div className="space-y-5">
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-[#17143A]">
                      Request #{selected.id} · {selected.patient_name || selected.patient_short_name}
                    </h2>
                    <p className="mt-0.5 text-xs font-medium text-[#667085]">
                      {careLabel(selected.care_type)} · {selected.service_area} zone
                      {selected.patient_phone ? ` · Phone: ${selected.patient_phone}` : ""}
                      {selected.patient_email ? ` · Email: ${selected.patient_email}` : ""}
                    </p>
                    {selected.patient_address ? (
                      <p className="mt-0.5 text-xs font-medium text-[#475467]">
                        Location: {selected.patient_address}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip status={`Pay: ${selected.payment_status || "none"}`} />
                    {(selected.stage === "paid" || selected.stage === "unmatched") && (
                      <StatusChip status="Assign provider" />
                    )}
                    {selected.stage !== "completed" &&
                      selected.stage !== "cancelled" &&
                      selected.stage !== "refunded" && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="whitespace-nowrap"
                          onClick={() => setConfirmCancelOpen(true)}
                        >
                          Cancel
                        </Button>
                      )}
                    {selected.stage !== "completed" && (
                      <Button
                        variant="danger"
                        size="sm"
                        className="!flex-row whitespace-nowrap"
                        onClick={() => setConfirmDeleteOpen(true)}
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Delete</span>
                      </Button>
                    )}
                  </div>
                </div>

                {/* Progress Line */}
                {/* Animated Stage Stepper */}
                <div className="mt-5 rounded-2xl border border-[#EAE5F8] bg-gradient-to-r from-[#FAF8FF] via-white to-[#F6FDF9] p-4">
                  <div className="relative flex items-center justify-between">
                    <div className="absolute left-4 right-4 top-3.5 h-1 rounded-full bg-[#E8E2F8]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#18845B] via-[#4520B8] to-[#6D42E8] transition-all duration-500 ease-out"
                        style={{ width: `${Math.min(100, (activeStep / (PROGRESS_STEPS.length - 1)) * 100)}%` }}
                      />
                    </div>
                    {PROGRESS_STEPS.map((label, idx) => {
                      const done = idx < activeStep;
                      const current = idx === activeStep;
                      return (
                        <div key={label} className="relative z-10 flex flex-col items-center text-center">
                          <div className="relative flex h-7 w-7 items-center justify-center">
                            {current && (
                              <span className="absolute inline-flex h-7 w-7 animate-ping rounded-full bg-[#4520B8]/30" />
                            )}
                            <span
                              className={`relative flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-extrabold shadow-xs transition-all duration-300 ${
                                done
                                  ? "bg-[#18845B] text-white"
                                  : current
                                    ? "bg-[#4520B8] text-white ring-4 ring-[#EDE9FE]"
                                    : "border border-[#D9D2EE] bg-white text-[#98A2B3]"
                              }`}
                            >
                              {done ? "✓" : idx + 1}
                            </span>
                          </div>
                          <div
                            className={`mt-1.5 text-[11px] font-bold ${
                              done
                                ? "text-[#18845B]"
                                : current
                                  ? "text-[#4520B8]"
                                  : "text-[#667085]"
                            }`}
                          >
                            {label}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Step 1: Needs & Patient Note */}
                <div className="mt-4 rounded-2xl border border-[#E7E0FA] bg-gradient-to-br from-[#FAF8FF] to-white p-4 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F3EFFE] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-[#4520B8]">
                      Step 1 · Care needs &amp; schedule
                    </span>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-extrabold text-[#17143A] shadow-2xs border border-[#EFEAFF]">
                      {selected.start_date} · {selected.start_time}
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2.5 text-xs sm:grid-cols-3">
                    <div className="rounded-xl border border-[#EFEAFF] bg-white px-3 py-2.5">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Staff</div>
                      <div className="mt-0.5 font-extrabold text-[#17143A]">
                        {selected.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"} ·{" "}
                        {genderLabel(selected.gender_preference).replace(" preferred", "")}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#EFEAFF] bg-white px-3 py-2.5">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Duration</div>
                      <div className="mt-0.5 font-extrabold text-[#17143A]">{selected.duration_text}</div>
                    </div>
                    <div className="rounded-xl border border-[#EFEAFF] bg-white px-3 py-2.5">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Area</div>
                      <div className="mt-0.5 font-extrabold text-[#17143A]">{selected.service_area}</div>
                    </div>
                  </div>
                  <div className="mt-2.5 rounded-xl border border-[#EFEAFF] bg-white px-3 py-2.5 text-xs text-[#17143A]">
                    <span className="font-bold text-[#4520B8]">Patient Request: </span>
                    {selected.note || "No note added."}
                  </div>
                </div>

                {/* Step 2: Quote on WhatsApp & Payment Status */}
                {(() => {
                  const waHref = buildWhatsAppHref(selected);
                  const isPaid = selected.payment_status === "paid";
                  const isRefundPending = selected.payment_status === "refund_pending";
                  const isRefunded = selected.payment_status === "refunded" || selected.stage === "refunded";
                  return (
                    <div
                      className={`mt-4 rounded-2xl border p-4 shadow-2xs ${
                        isRefunded
                          ? "border-[#FECDD3] bg-gradient-to-br from-[#FFF1F2] to-white"
                          : isPaid
                            ? "border-[#A7F3D0] bg-gradient-to-br from-[#ECFDF5] to-[#F6FEF9]"
                            : "border-[#FDE68A] bg-gradient-to-br from-[#FFFBEB] to-white"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider ${
                            isRefunded
                              ? "bg-[#FFE4E6] text-[#9F1239]"
                              : isPaid
                                ? "bg-[#D1FAE5] text-[#065F46]"
                                : "bg-[#FEF3C7] text-[#92400E]"
                          }`}
                        >
                          Step 2 · Payment &amp; verification
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-extrabold shadow-2xs ${
                            isRefunded
                              ? "bg-[#E11D48] text-white"
                              : isRefundPending
                                ? "bg-[#D97706] text-white"
                                : isPaid
                                  ? "bg-[#18845B] text-white"
                                  : "bg-[#F59E0B] text-white"
                          }`}
                        >
                          {isRefunded
                            ? `✓ Refunded · ${formatInr((selected.patient_price_paise || 0) / 100)}`
                            : isRefundPending
                              ? "⏳ Refund Pending Confirmation"
                              : isPaid
                                ? selected.patient_price_paise > 0
                                  ? `✓ Paid · ${formatInr(selected.patient_price_paise / 100)}`
                                  : "✓ Complimentary (Free)"
                                : "Payment pending"}
                        </span>
                      </div>

                      {(isRefundPending || isRefunded) && selected.admin_message && (
                        <div className="mt-2 rounded-xl bg-white/80 px-3 py-2 text-xs font-semibold text-[#475467]">
                          {selected.admin_message}
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-2.5">
                        {!isPaid && !isRefundPending && !isRefunded && (
                          <input
                            type="number"
                            min={0}
                            value={quoteAmountInr}
                            onChange={(e) => setQuoteAmountInr(e.target.value)}
                            placeholder={
                              selected.patient_price_paise > 0
                                ? `Amount ₹ (${Math.round(selected.patient_price_paise / 100)})`
                                : "Enter ₹ amount"
                            }
                            aria-label="Quote or payment amount in rupees"
                            className="w-40 rounded-xl border border-[#C6E8D1] bg-white px-3 py-2 text-xs font-extrabold text-[#17143A] shadow-2xs"
                          />
                        )}
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#18845B] px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-[#146948]"
                          >
                            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>Message on WhatsApp</span>
                          </a>
                        ) : (
                          <span className="rounded-xl border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-semibold text-[#667085]">
                            No phone on file
                          </span>
                        )}
                        {isRefundPending && (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyAction}
                            onClick={async () => {
                              const sess = getAdminSession();
                              if (!sess) return;
                              setBusyAction(true);
                              try {
                                const res = await fetch(
                                  `${API_URL}/admin/extra-care-requests/${selected.id}/confirm-refund`,
                                  { method: "POST", headers: { Authorization: `Bearer ${sess.token}` } },
                                );
                                if (res.ok) {
                                  setNotice(`Refund confirmed for Request #${selected.id}. Deducted from Payments.`);
                                  await loadList(sess.token);
                                }
                              } finally {
                                setBusyAction(false);
                              }
                            }}
                          >
                            Confirm Refund Paid
                          </Button>
                        )}
                        {!isPaid &&
                          !isRefundPending &&
                          !isRefunded &&
                          selected.stage !== "cancelled" &&
                          selected.stage !== "refunded" && (
                            <>
                              <Button
                                variant="primary"
                                size="sm"
                                className="whitespace-nowrap"
                                onClick={() => setConfirmPayOpen(true)}
                              >
                                Confirm payment received
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                className="whitespace-nowrap"
                                onClick={() => {
                                  setQuoteAmountInr("0");
                                  setConfirmPayOpen(true);
                                }}
                              >
                                Provide free (₹0)
                              </Button>
                            </>
                          )}
                      </div>
                    </div>
                  );
                })()}
              </Card>

              {/* Step 3: Assign Care Provider (unlocked after payment or free approval) */}
              {selected.payment_status !== "paid" &&
              selected.stage !== "paid" &&
              selected.stage !== "unmatched" &&
              selected.stage !== "assigned" &&
              selected.stage !== "accepted" &&
              selected.stage !== "in_progress" &&
              selected.stage !== "completed" ? (
                <Card
                  title="Step 3 · Assign care provider"
                  subtitle="Locked until payment is confirmed (or marked free) in Step 2"
                >
                  <div className="rounded-2xl border border-dashed border-[#D9D2EE] bg-[#FAF8FF] p-4 text-xs text-[#4B5565]">
                    Send the rate &amp; scanner on WhatsApp in Step 2. Once you click{" "}
                    <strong>Confirm payment received</strong> (or <strong>Provide free (₹0)</strong>), the
                    matching nurse/attendant list will unlock here automatically.
                  </div>
                </Card>
              ) : selected.assigned_nurse_id && !showReassignPicker ? (
                <Card
                  title="Step 3 · Assigned care provider"
                  subtitle="Only the assigned staff member is shown below"
                  action={
                    selected.stage !== "completed" && selected.stage !== "cancelled" ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowReassignPicker(true)}
                      >
                        Change nurse
                      </Button>
                    ) : null
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D8CEF8] bg-gradient-to-r from-[#F8F6FF] to-white p-4">
                    <button
                      type="button"
                      onClick={() => openStaffProfile(selected.assigned_nurse_id!)}
                      className="flex items-center gap-3 text-left cursor-pointer"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#4520B8] text-sm font-extrabold text-white">
                        {initials(selected.matched_staff_name || "Nurse")}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-[#17143A] underline decoration-[#D9D2EE] underline-offset-2">
                            {selected.matched_staff_name || `Staff #${selected.assigned_nurse_id}`}
                          </span>
                          <span className="rounded-md bg-[#F3EFFE] px-2 py-0.5 text-[10px] font-bold text-[#4520B8]">
                            Profile &amp; Schedule
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-[#667085]">
                          {selected.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"} ·{" "}
                          {selected.service_area} · {selected.start_date} {selected.start_time}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2">
                      <StatusChip status={selected.stage} />
                      {selected.stage !== "completed" && selected.stage !== "cancelled" && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setShowReassignPicker(true)}
                        >
                          Assign another nurse
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              ) : (
                <Card
                  title="Step 3 · Assign care provider"
                  subtitle={`${matchingStaff.length} available staff match: ${
                    selected.staff_type === "non_nursing" ? "non-nursing" : "nursing"
                  }, ${genderLabel(selected.gender_preference).toLowerCase()}`}
                  action={
                    <div className="flex items-center gap-2">
                      {selected.assigned_nurse_id && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setShowReassignPicker(false)}
                        >
                          Cancel change
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirmBroadcast(true)}
                        disabled={selected.stage !== "paid" && selected.stage !== "unmatched"}
                      >
                        Send to all matching
                      </Button>
                    </div>
                  }
                >
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter staff type"
                    value={staffTypeFilter}
                    onChange={(e) =>
                      setStaffTypeFilter(e.target.value as "match" | "all" | "nursing" | "non_nursing")
                    }
                    className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A]"
                  >
                    <option value="match">
                      {selected.staff_type === "non_nursing" ? "Non-nursing (request)" : "Nursing (request)"}
                    </option>
                    <option value="all">All staff (Nursing + Non-nursing)</option>
                    <option value="nursing">Nursing staff only</option>
                    <option value="non_nursing">Non-nursing staff only</option>
                  </select>

                  <select
                    aria-label="Filter staff availability"
                    value={staffAvailFilter}
                    onChange={(e) =>
                      setStaffAvailFilter(e.target.value as "all" | "free_at_time" | "free_now" | "busy")
                    }
                    className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A]"
                  >
                    <option value="all">All (Free &amp; Busy)</option>
                    <option value="free_at_time">Free on {selected.start_date}</option>
                    <option value="free_now">Free right now</option>
                    <option value="busy">Busy / Has visits</option>
                  </select>

                  <select
                    aria-label="Sort matching staff"
                    value={staffSort}
                    onChange={(e) => setStaffSort(e.target.value as "nearest" | "name")}
                    className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A]"
                  >
                    <option value="nearest">Nearest first</option>
                    <option value="name">Name A–Z</option>
                  </select>

                  <div className="relative min-w-[160px] flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]" />
                    <input
                      type="search"
                      value={staffSearch}
                      onChange={(e) => setStaffSearch(e.target.value)}
                      placeholder="Search staff by name"
                      aria-label="Search staff by name"
                      className="w-full rounded-xl border border-[#E4DFF5] bg-white py-1.5 pl-8 pr-3 text-xs text-[#17143A] placeholder:text-[#667085] focus:border-[#4520B8] focus:outline-none"
                    />
                  </div>
                </div>

                {staffLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-14 rounded-xl" />
                    <Skeleton className="h-14 rounded-xl" />
                  </div>
                ) : matchingStaff.length === 0 ? (
                  <EmptyState
                    icon={<UserCheck className="h-6 w-6 text-[#4520B8]" />}
                    title="No matching staff available"
                    description="No active staff match the selected filters."
                  />
                ) : (
                  <div className="divide-y divide-[#EFEAFF]">
                    {matchingStaff.map((st, idx) => {
                      const isFree = st.is_free_for_request !== false && st.is_free_now;
                      return (
                        <div key={st.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <button
                            type="button"
                            onClick={() => openStaffProfile(st.id)}
                            className="flex flex-1 items-center gap-3 text-left rounded-xl p-1 -m-1 hover:bg-[#F8F6FF] transition-colors cursor-pointer"
                          >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F3EFFE] text-xs font-extrabold text-[#4520B8]">
                              {initials(st.full_name || st.display_name)}
                            </span>
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-[#17143A]">
                                <span className="underline decoration-[#D9D2EE] underline-offset-2">
                                  {st.full_name || st.display_name}
                                </span>
                                <span className="rounded-md bg-[#F3EFFE] px-1.5 py-0.5 text-[10px] font-bold text-[#4520B8]">
                                  Profile &amp; Schedule
                                </span>
                              </div>
                              <div className="text-xs text-[#667085]">
                                {st.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"} ·{" "}
                                {st.gender}
                                {st.city ? ` · ${st.city}` : ""}
                                {st.distance_km != null ? ` · ${st.distance_km} km away` : ""}
                                {(st.date_visit_count ?? 0) > 0
                                  ? ` · ${st.date_visit_count} visit${st.date_visit_count === 1 ? "" : "s"} on ${selected.start_date}`
                                  : ""}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => openStaffProfile(st.id)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                                isFree
                                  ? "bg-[#ECFDF5] text-[#18845B]"
                                  : "bg-[#FEF3C7] text-[#B45309]"
                              }`}
                              title="Click to view full schedule"
                            >
                              {st.free_window}
                            </button>
                            <Button
                              variant={idx === 0 && isFree ? "primary" : "secondary"}
                              size="sm"
                              disabled={
                                selected.stage !== "paid" &&
                                selected.stage !== "unmatched" &&
                                selected.stage !== "assigned" &&
                                selected.stage !== "accepted"
                              }
                              onClick={() => setConfirmAssignStaff(st)}
                            >
                              {selected.stage === "assigned" || selected.stage === "accepted"
                                ? "Reassign"
                                : "Assign"}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-4 rounded-2xl bg-[#F3EFFE] p-3.5 text-xs leading-relaxed text-[#3A1A9C]">
                  <strong>What happens after Assign:</strong> the staff member gets a push notification on the
                  phone and can accept or decline in the app. The patient and family are told when the staff
                  accepts. If there is no answer in {timeoutMins} minutes, the request goes back to this list.
                </div>
              </Card>
              )}

              {/* Step 4: Live Visit Tracking & Start/End Proof */}
              {(selected.stage === "assigned" ||
                selected.stage === "accepted" ||
                selected.stage === "in_progress" ||
                selected.stage === "completed") && (
                <Card
                  title="Step 4 · Live visit tracking & proof"
                  subtitle="Track start form, arrival photo, stay duration, and evening completion proof"
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      className="!flex-row whitespace-nowrap"
                      onClick={async () => {
                        const sess = getAdminSession();
                        if (!sess) return;
                        try {
                          const res = await fetch(`${API_URL}/admin/extra-care-requests/${selected.id}/report.pdf`, {
                            headers: { Authorization: `Bearer ${sess.token}` },
                          });
                          if (!res.ok) return;
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `VivoQuest_ExtraCare_${selected.id}_Report.pdf`;
                          a.click();
                          URL.revokeObjectURL(url);
                        } catch {
                          // ignore
                        }
                      }}
                    >
                      <Download className="h-3.5 w-3.5 shrink-0" />
                      <span>Download Report PDF</span>
                    </Button>
                  }
                >
                  <div className="grid gap-2.5 text-xs sm:grid-cols-4">
                    <div className="rounded-xl border border-[#EFEAFF] bg-[#FAF8FF] p-3">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Staff</div>
                      <div className="mt-1 font-extrabold text-[#17143A]">
                        {selected.matched_staff_name || "Assigned (awaiting accept)"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#EFEAFF] bg-[#FAF8FF] p-3">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Accepted</div>
                      <div className="mt-1 font-bold text-[#17143A]">
                        {selected.accepted_at
                          ? new Date(selected.accepted_at).toLocaleTimeString("en-IN", {
                              timeZone: "Asia/Kolkata",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Waiting"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#EFEAFF] bg-[#FAF8FF] p-3">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Started Visit</div>
                      <div className="mt-1 font-bold text-[#17143A]">
                        {selected.started_at
                          ? new Date(selected.started_at).toLocaleTimeString("en-IN", {
                              timeZone: "Asia/Kolkata",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Not started yet"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#ABEFC6] bg-[#ECFDF5] p-3">
                      <div className="text-[10px] font-bold uppercase text-[#18845B]">Completed</div>
                      <div className="mt-1 font-extrabold text-[#18845B]">
                        {selected.completed_at
                          ? new Date(selected.completed_at).toLocaleTimeString("en-IN", {
                              timeZone: "Asia/Kolkata",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "In progress"}
                      </div>
                    </div>
                  </div>

                  {selected.visit_summary &&
                    (selected.visit_summary.patient_gender ||
                      selected.visit_summary.health_overview ||
                      selected.visit_summary.stay_duration_text ||
                      selected.visit_summary.final_health_status ||
                      selected.visit_summary.visit_feedback) && (
                      <div className="mt-3 grid gap-2.5 text-xs sm:grid-cols-2">
                        {selected.visit_summary.health_overview && (
                          <div className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3">
                            <div className="font-bold text-[#4520B8]">Start Visit Health Check</div>
                            <div className="mt-1 text-[#17143A]">
                              {selected.visit_summary.patient_age ? `Age ${selected.visit_summary.patient_age} · ` : ""}
                              {selected.visit_summary.patient_gender ? `${selected.visit_summary.patient_gender} · ` : ""}
                              {selected.visit_summary.health_overview}
                            </div>
                            {selected.visit_summary.disease_details && (
                              <div className="mt-1 text-[#4520B8]">
                                Condition / Disease: {selected.visit_summary.disease_details}
                              </div>
                            )}
                            {selected.visit_summary.needs_extra_care && (
                              <div className="mt-1 text-[#667085]">
                                Care needed: {selected.visit_summary.needs_extra_care}
                              </div>
                            )}
                          </div>
                        )}
                        {(selected.visit_summary.stay_duration_text || selected.visit_summary.final_health_status) && (
                          <div className="rounded-xl border border-[#ABEFC6] bg-[#ECFDF5] p-3">
                            <div className="font-bold text-[#18845B]">Completion Summary</div>
                            <div className="mt-1 text-[#17143A]">
                              {selected.visit_summary.stay_duration_text
                                ? `Stayed: ${selected.visit_summary.stay_duration_text}`
                                : ""}
                              {selected.visit_summary.final_health_status
                                ? ` · Health: ${selected.visit_summary.final_health_status}`
                                : ""}
                            </div>
                            {selected.visit_summary.visit_feedback && (
                              <div className="mt-1 text-[#065F46]">
                                Feedback: {selected.visit_summary.visit_feedback}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                  {selected.staff_care_notes && (
                    <div className="mt-3 rounded-xl bg-[#FAF8FF] p-3 text-xs text-[#17143A]">
                      <strong>Staff care notes:</strong> {selected.staff_care_notes}
                    </div>
                  )}

                  {(selected.start_photo_data_url ||
                    selected.visit_summary?.start_photo_2_data_url ||
                    selected.completion_photo_data_url ||
                    selected.visit_summary?.completion_photo_2_data_url) && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {selected.start_photo_data_url && (
                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs font-bold text-[#4520B8]">
                            <span>Starting Photo 1 (Live)</span>
                            {selected.visit_summary?.start_photo_taken_at && (
                              <span className="text-[10px] font-semibold text-[#667085]">
                                {selected.visit_summary.start_photo_taken_at}
                              </span>
                            )}
                          </div>
                          <img
                            src={selected.start_photo_data_url}
                            alt="Visit start proof 1"
                            className="max-h-48 w-full rounded-xl border border-[#E4DFF5] object-cover"
                          />
                        </div>
                      )}
                      {selected.visit_summary?.start_photo_2_data_url && (
                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs font-bold text-[#4520B8]">
                            <span>Starting Photo 2 (Live)</span>
                            {selected.visit_summary?.start_photo_2_taken_at && (
                              <span className="text-[10px] font-semibold text-[#667085]">
                                {selected.visit_summary.start_photo_2_taken_at}
                              </span>
                            )}
                          </div>
                          <img
                            src={selected.visit_summary.start_photo_2_data_url}
                            alt="Visit start proof 2"
                            className="max-h-48 w-full rounded-xl border border-[#E4DFF5] object-cover"
                          />
                        </div>
                      )}
                      {selected.completion_photo_data_url && (
                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs font-bold text-[#18845B]">
                            <span>Completion Photo 1 (Live)</span>
                            {selected.visit_summary?.completion_photo_taken_at && (
                              <span className="text-[10px] font-semibold text-[#667085]">
                                {selected.visit_summary.completion_photo_taken_at}
                              </span>
                            )}
                          </div>
                          <img
                            src={selected.completion_photo_data_url}
                            alt="Visit completion proof 1"
                            className="max-h-48 w-full rounded-xl border border-[#ABEFC6] object-cover"
                          />
                        </div>
                      )}
                      {selected.visit_summary?.completion_photo_2_data_url && (
                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs font-bold text-[#18845B]">
                            <span>Completion Photo 2 (Live)</span>
                            {selected.visit_summary?.completion_photo_2_taken_at && (
                              <span className="text-[10px] font-semibold text-[#667085]">
                                {selected.visit_summary.completion_photo_2_taken_at}
                              </span>
                            )}
                          </div>
                          <img
                            src={selected.visit_summary.completion_photo_2_data_url}
                            alt="Visit completion proof 2"
                            className="max-h-48 w-full rounded-xl border border-[#ABEFC6] object-cover"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Assign Modal */}
      <Modal
        open={!!confirmAssignStaff}
        onClose={() => setConfirmAssignStaff(null)}
        title={`Assign ${confirmAssignStaff?.display_name ?? "staff"}?`}
      >
        <p className="text-sm text-[#4B5565]">
          {confirmAssignStaff?.display_name} will receive a push notification and has {timeoutMins} minutes to
          accept Request #{selected?.id}.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmAssignStaff(null)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleConfirmAssign} disabled={busyAction}>
            {busyAction ? "Assigning..." : "Confirm Assign"}
          </Button>
        </div>
      </Modal>

      {/* Confirm Broadcast Modal */}
      <Modal
        open={confirmBroadcast}
        onClose={() => setConfirmBroadcast(false)}
        title="Send to all matching staff?"
      >
        <p className="text-sm text-[#4B5565]">
          All eligible staff matching Request #{selected?.id} will receive an open job offer. First to accept
          gets the job.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmBroadcast(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleConfirmBroadcast} disabled={busyAction}>
            {busyAction ? "Sending..." : "Send Offers"}
          </Button>
        </div>
      </Modal>

      {/* Confirm Cancel Modal */}
      <Modal
        open={confirmCancelOpen}
        onClose={() => setConfirmCancelOpen(false)}
        title={`Cancel Request #${selected?.id}?`}
      >
        <p className="text-sm text-[#4B5565]">
          If this request is already paid, the active refund policy will be applied automatically.
        </p>
        <label className="mt-3 block text-xs font-bold text-[#17143A]">
          Reason
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Reason for cancellation"
            className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
          />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmCancelOpen(false)}>
            Keep request
          </Button>
          <Button variant="danger" onClick={handleConfirmCancel} disabled={busyAction}>
            {busyAction ? "Cancelling..." : "Confirm Cancel"}
          </Button>
        </div>
      </Modal>

      {/* Confirm Payment Received Modal */}
      <Modal
        open={confirmPayOpen}
        onClose={() => setConfirmPayOpen(false)}
        title={`Confirm payment for Request #${selected?.id ?? ""}?`}
      >
        <p className="text-sm text-[#4B5565]">
          This marks Request #{selected?.id} as <strong>Paid</strong> and moves it to{" "}
          <strong>Paid, assign</strong> so you can assign a nurse.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmPayOpen(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleConfirmPayment} disabled={busyAction}>
            {busyAction ? "Confirming..." : "Confirm Payment"}
          </Button>
        </div>
      </Modal>

      {/* Confirm Delete Modal */}
      <Modal
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title={`Delete Request #${selected?.id ?? ""}?`}
      >
        <p className="text-sm text-[#4B5565]">
          This will permanently delete Request #{selected?.id} from the list. This action is logged.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmDeleteOpen(false)}>
            Keep request
          </Button>
          <Button variant="danger" onClick={handleDeleteRequest} disabled={busyAction}>
            {busyAction ? "Deleting..." : "Confirm Delete"}
          </Button>
        </div>
      </Modal>

      {/* Matching Settings Modal */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Extra care matching settings"
      >
        <form onSubmit={handleSaveSettings} className="space-y-3 text-xs">
          <div className="rounded-2xl bg-[#F3EFFE] p-3 text-[11.5px] leading-relaxed text-[#3A1A9C]">
            <strong>Example:</strong> With <strong>30 mins</strong> timeout, if you assign Priya S. at
            10:00 AM and she does not tap Accept by 10:30 AM, the request automatically returns to{" "}
            <strong>Paid, assign</strong> so you can pick someone else.
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="font-bold text-[#17143A]">
              Staff response timeout (mins)
              <span className="mt-0.5 block font-normal text-[11px] text-[#667085]">
                Time staff get to accept after you assign (5–240).
              </span>
              <input
                type="number"
                min={5}
                max={240}
                value={cfgTimeout}
                onChange={(e) => setCfgTimeout(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
              />
            </label>
            <label className="font-bold text-[#17143A]">
              Matching deadline (hours)
              <span className="mt-0.5 block font-normal text-[11px] text-[#667085]">
                Max broadcast window before auto-refund (1–23 hrs).
              </span>
              <input
                type="number"
                min={1}
                max={23}
                value={cfgDeadline}
                onChange={(e) => setCfgDeadline(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
              />
            </label>
            <label className="font-bold text-[#17143A]">
              Max hours per request
              <span className="mt-0.5 block font-normal text-[11px] text-[#667085]">
                Max hourly booking a patient can ask for (e.g. 24).
              </span>
              <input
                type="number"
                min={1}
                max={72}
                value={cfgMaxHrs}
                onChange={(e) => setCfgMaxHrs(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
              />
            </label>
            <label className="font-bold text-[#17143A]">
              Max days per request
              <span className="mt-0.5 block font-normal text-[11px] text-[#667085]">
                Max multi-day booking allowed (e.g. 30 days).
              </span>
              <input
                type="number"
                min={1}
                max={90}
                value={cfgMaxDays}
                onChange={(e) => setCfgMaxDays(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
              />
            </label>
            <label className="font-bold text-[#17143A]">
              Reminder after (mins)
              <span className="mt-0.5 block font-normal text-[11px] text-[#667085]">
                Wait time before reminding open staff (e.g. 120).
              </span>
              <input
                type="number"
                min={1}
                max={720}
                value={cfgReminder}
                onChange={(e) => setCfgReminder(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
              />
            </label>
            <label className="font-bold text-[#17143A]">
              Max reminders (0–2)
              <span className="mt-0.5 block font-normal text-[11px] text-[#667085]">
                How many reminder pushes to send (0 to 2).
              </span>
              <input
                type="number"
                min={0}
                max={2}
                value={cfgMaxRem}
                onChange={(e) => setCfgMaxRem(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="block font-bold text-[#17143A]">
            Service areas (comma-separated)
            <span className="mt-0.5 block font-normal text-[11px] text-[#667085]">
              Example: Mumbai, Thane, Navi Mumbai
            </span>
            <input
              type="text"
              value={cfgAreas}
              onChange={(e) => setCfgAreas(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#D9D2EE] px-3 py-2 text-sm"
            />
          </label>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setSettingsOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={savingCfg}>
              {savingCfg ? "Saving..." : "Save settings"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={howItWorksOpen} onClose={() => setHowItWorksOpen(false)} title="How Extra Care Requests Work">
        <div className="space-y-3 text-xs text-[#344054]">
          <div className="rounded-2xl border border-[#E4DFF5] bg-[#FBF9FF] p-3.5">
            <div className="text-sm font-extrabold text-[#4520B8]">1. Patient / Family Books &amp; Pays</div>
            <p className="mt-1 leading-relaxed text-[#475467]">
              In the Patient or Family mobile app, they choose Nursing or Non-nursing staff, pick a shift
              (<strong>Hours</strong>, <strong>Full Day</strong>, <strong>Night</strong>, or <strong>24-Hour</strong>),
              see the rate card &amp; 24h refund policy, and pay via <strong>Razorpay</strong> (UPI / QR / Card).
            </p>
          </div>
          <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] p-3.5">
            <div className="text-sm font-extrabold text-[#991B1B]">2. Admin Red Alert &amp; Regional Assignment</div>
            <p className="mt-1 leading-relaxed text-[#7F1D1D]">
              On payment success, Admin receives a Red Alert + Email/WhatsApp, opens <strong>Paid, assign</strong>,
              and assigns an eligible nurse or non-nursing staff member in the patient&apos;s area (or clicks{" "}
              <strong>Change nurse</strong> if a cover request arrives).
            </p>
          </div>
          <div className="rounded-2xl border border-[#DDD6FE] bg-[#F5F3FF] p-3.5">
            <div className="text-sm font-extrabold text-[#4520B8]">3. Both Sides See Details &amp; Live Chat</div>
            <p className="mt-1 leading-relaxed text-[#475467]">
              Once the nurse accepts (within 1 hour), she sees the patient&apos;s full name, address, GPS map, phone,
              Call &amp; 2-way Chat. The patient also sees the assigned nurse&apos;s details and schedule.
            </p>
          </div>
          <div className="rounded-2xl border border-[#ABEFC6] bg-[#ECFDF3] p-3.5">
            <div className="text-sm font-extrabold text-[#065F46]">4. Two-Step Forms &amp; 24h Archive</div>
            <p className="mt-1 leading-relaxed text-[#047857]">
              Nurse fills the <strong>Start Visit Form</strong> (opens 15 min before start, with 2 live photos) and{" "}
              <strong>Completion Form</strong> (opens 30 min before end, with 2 live photos &amp; feedback). Editable
              for 24h, then archived permanently in Admin &amp; EMR with PDF download.
            </p>
          </div>
          <div className="flex justify-end pt-1">
            <Button variant="primary" onClick={() => setHowItWorksOpen(false)}>
              Got it
            </Button>
          </div>
        </div>
      </Modal>

      {/* Staff Profile & Schedule Modal */}
      <Modal
        open={staffProfileOpen}
        onClose={() => setStaffProfileOpen(false)}
        title={staffProfileData ? `${staffProfileData.full_name} — Profile & Schedule` : "Staff Profile & Schedule"}
      >
        {staffProfileLoading ? (
          <div className="space-y-3 py-2">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
        ) : !staffProfileData ? (
          <p className="text-sm text-[#667085]">Could not load staff profile.</p>
        ) : (
          <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1 text-xs text-[#344054]">
            {/* Profile Summary */}
            <div className="rounded-2xl border border-[#E4DFF5] bg-[#FBF9FF] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-base font-extrabold text-[#17143A]">{staffProfileData.full_name}</div>
                  <div className="mt-0.5 text-xs text-[#667085]">
                    {staffProfileData.staff_type === "non_nursing" ? "Non-nursing Staff" : "Nursing Staff"} ·{" "}
                    {staffProfileData.gender || "Any"}
                    {staffProfileData.experience_years != null
                      ? ` · ${staffProfileData.experience_years} yrs exp`
                      : ""}
                  </div>
                </div>
                <StatusChip status={staffProfileData.id_verification_status || "UNVERIFIED"} />
              </div>
              <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2 text-xs">
                <div>
                  <span className="font-bold text-[#17143A]">Location:</span>{" "}
                  {staffProfileData.city || "—"}
                  {staffProfileData.service_zones?.length
                    ? ` (${staffProfileData.service_zones.join(", ")})`
                    : ""}
                </div>
                <div>
                  <span className="font-bold text-[#17143A]">Phone:</span>{" "}
                  {staffProfileData.phone || "—"}
                </div>
                <div className="sm:col-span-2">
                  <span className="font-bold text-[#17143A]">Email:</span>{" "}
                  {staffProfileData.email || "—"}
                </div>
              </div>
              {staffProfileData.bio && (
                <p className="mt-2 text-xs leading-relaxed text-[#475467]">{staffProfileData.bio}</p>
              )}
              {staffProfileData.completed_stats && (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-[#EFEAFF] bg-white px-2.5 py-2 text-center">
                    <div className="text-base font-extrabold text-[#4520B8]">
                      {staffProfileData.completed_stats.home_nursing_count}
                    </div>
                    <div className="text-[10px] font-bold text-[#667085]">Home Nursing</div>
                  </div>
                  <div className="rounded-xl border border-[#EFEAFF] bg-white px-2.5 py-2 text-center">
                    <div className="text-base font-extrabold text-[#18845B]">
                      {staffProfileData.completed_stats.extra_care_count}
                    </div>
                    <div className="text-[10px] font-bold text-[#667085]">Extra Care</div>
                  </div>
                  <div className="rounded-xl border border-[#EFEAFF] bg-white px-2.5 py-2 text-center">
                    <div className="text-base font-extrabold text-[#17143A]">
                      {staffProfileData.completed_stats.total_count}
                    </div>
                    <div className="text-[10px] font-bold text-[#667085]">Total Completed</div>
                  </div>
                </div>
              )}
            </div>

            {/* Current Active Visit */}
            <div className="rounded-2xl border border-[#E4DFF5] bg-white p-3.5">
              <div className="text-xs font-extrabold uppercase tracking-wide text-[#4520B8]">
                Current Visit Right Now
              </div>
              {staffProfileData.current_visit ? (
                <div className="mt-1.5 rounded-xl bg-[#FEF3C7] px-3 py-2 text-xs text-[#92400E]">
                  <span className="font-bold">{staffProfileData.current_visit.status.replace("_", " ")}</span> ·{" "}
                  {staffProfileData.current_visit.patient_name} ({staffProfileData.current_visit.area}) ·{" "}
                  {staffProfileData.current_visit.scheduled_date} {staffProfileData.current_visit.scheduled_time}
                </div>
              ) : (
                <div className="mt-1.5 rounded-xl bg-[#ECFDF3] px-3 py-2 text-xs font-semibold text-[#18845B]">
                  Free right now — no active in-progress visit.
                </div>
              )}
            </div>

            {/* Degrees & Certifications */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#E4DFF5] bg-white p-3.5">
                <div className="text-xs font-extrabold uppercase tracking-wide text-[#4520B8]">
                  Degrees &amp; Education ({staffProfileData.education?.length || 0})
                </div>
                {staffProfileData.education?.length ? (
                  <ul className="mt-2 space-y-1.5">
                    {staffProfileData.education.map((ed, i) => (
                      <li key={ed.id || i} className="rounded-lg bg-[#F8F6FF] px-2.5 py-1.5">
                        <div className="font-bold text-[#17143A]">{ed.title || "Degree"}</div>
                        <div className="text-[11px] text-[#667085]">
                          {ed.institution || "—"} {ed.year ? `(${ed.year})` : ""} · {ed.status || "Added"}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11px] text-[#667085]">No degrees uploaded yet.</p>
                )}
              </div>

              <div className="rounded-2xl border border-[#E4DFF5] bg-white p-3.5">
                <div className="text-xs font-extrabold uppercase tracking-wide text-[#4520B8]">
                  Certifications ({staffProfileData.certificates?.length || 0})
                </div>
                {staffProfileData.certificates?.length ? (
                  <ul className="mt-2 space-y-1.5">
                    {staffProfileData.certificates.map((cert, i) => (
                      <li key={cert.id || i} className="rounded-lg bg-[#F8F6FF] px-2.5 py-1.5">
                        <div className="font-bold text-[#17143A]">{cert.title || "Certificate"}</div>
                        <div className="text-[11px] text-[#667085]">
                          {cert.issuer || "—"} {cert.year ? `(${cert.year})` : ""} · {cert.status || "Added"}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11px] text-[#667085]">No certifications uploaded yet.</p>
                )}
              </div>
            </div>

            {/* Full Schedule (Target Date + Upcoming) */}
            <div className="rounded-2xl border border-[#E4DFF5] bg-white p-3.5">
              <div className="text-xs font-extrabold uppercase tracking-wide text-[#4520B8]">
                Schedule ({staffProfileData.target_date} &amp; Upcoming)
              </div>
              {staffProfileData.schedule?.length ? (
                <div className="mt-2 divide-y divide-[#EFEAFF]">
                  {staffProfileData.schedule.map((sc) => (
                    <div
                      key={`${sc.kind}-${sc.id}`}
                      className={`flex items-center justify-between gap-2 py-2 ${
                        sc.is_target_date ? "bg-[#FFFBEB] px-2 rounded-lg" : ""
                      }`}
                    >
                      <div>
                        <div className="font-bold text-[#17143A]">
                          {sc.date} · {sc.time || "TBD"}{" "}
                          <span className="text-[10px] font-semibold text-[#4520B8]">
                            ({sc.kind === "care_request" ? "Extra Care" : "Patient Visit"})
                          </span>
                        </div>
                        <div className="text-[11px] text-[#667085]">
                          {sc.patient_name} · {sc.area || "—"}
                        </div>
                      </div>
                      <StatusChip status={sc.status} />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-1.5 text-[11px] text-[#667085]">
                  No visits or extra care jobs scheduled on {staffProfileData.target_date} or the next 14 days.
                </p>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <Button variant="primary" onClick={() => setStaffProfileOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
