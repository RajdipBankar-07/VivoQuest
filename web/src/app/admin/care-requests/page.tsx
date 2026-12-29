"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, MessageCircle, Search, Settings, ShieldAlert, Trash2, UserCheck, Users, X } from "lucide-react";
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
  completion_photo_data_url?: string | null;
  starts_in_hours: number | null;
  is_urgent: boolean;
  notified_count: number;
}

interface MatchingStaffRow {
  id: number;
  display_name: string;
  staff_type: string;
  gender: string;
  distance_km: number | null;
  free_window: string;
  is_free_now: boolean;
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
  { key: "requested", label: "New" },
  { key: "quote_sent", label: "Quote sent" },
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
  const [activeTab, setActiveTab] = useState<keyof TabCounts>("requested");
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
  const [staffFreeOnly, setStaffFreeOnly] = useState(false);
  const [staffSearch, setStaffSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
      if (staffFreeOnly) p.set("free_only", "true");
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
  }, [selected, staffFreeOnly, staffSearch, staffSort]);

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
      setNotice(`Assigned ${confirmAssignStaff.display_name} to Request #${selected.id}.`);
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
        subtitle="Patient & family see 4-tier Rate Cards, pay via Razorpay, trigger a Red Alert, and matching staff confirm in their app."
        action={
          <div className="flex flex-wrap items-center gap-2.5">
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
            <span>RED ALERT: {counts.paid} paid extra care request{counts.paid === 1 ? "" : "s"} awaiting staff confirmation / assignment.</span>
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

      {/* Simple 4-step Admin Guide */}
      <div className="mb-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            step: "1. Rate Card & Razorpay",
            desc: "Patient/family picks Hourly, Full Day, 24h, or Night Shift, sees total fee, and pays via Razorpay (UPI / QR / Card).",
          },
          {
            step: "2. Red Alert & Email/WhatsApp",
            desc: "On payment success, Admin gets a Red Alert + Email & WhatsApp confirmation automatically.",
          },
          {
            step: "3. Location Match & Broadcast",
            desc: `Eligible nursing or non-nursing staff in the patient's area receive the offer (${timeoutMins}m window) or Admin assigns.`,
          },
          {
            step: "4. Staff Confirms & Details",
            desc: "Staff confirms directly in their app and sees full patient address, phone, date, and care tasks.",
          },
        ].map((g) => (
          <div
            key={g.step}
            className="rounded-2xl border border-[#E4DFF5] bg-white/90 px-3.5 py-2.5 shadow-2xs"
          >
            <div className="text-xs font-extrabold text-[#4520B8]">{g.step}</div>
            <div className="mt-0.5 text-[11px] leading-snug text-[#667085]">{g.desc}</div>
          </div>
        ))}
      </div>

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
                    </p>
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
                <div className="mt-5 grid grid-cols-6 gap-2">
                  {PROGRESS_STEPS.map((label, idx) => {
                    const done = idx < activeStep;
                    const current = idx === activeStep;
                    return (
                      <div key={label} className="text-center">
                        <div
                          className={`h-1.5 rounded-full ${
                            done
                              ? "bg-[#18845B]"
                              : current
                                ? "bg-[#4520B8]"
                                : "bg-[#E4DFF5]"
                          }`}
                        />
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

                {/* Step 1: Needs & Patient Note */}
                <div className="mt-5 rounded-2xl border border-[#EFEAFF] bg-[#FAF8FF] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4520B8]">
                      Step 1 · Care needs &amp; schedule
                    </span>
                    <span className="text-xs font-bold text-[#17143A]">
                      {selected.start_date} · {selected.start_time}
                    </span>
                  </div>
                  <div className="mt-2 grid gap-2 text-xs sm:grid-cols-3">
                    <div className="rounded-xl bg-white px-3 py-2">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Staff</div>
                      <div className="mt-0.5 font-extrabold text-[#17143A]">
                        {selected.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"} ·{" "}
                        {genderLabel(selected.gender_preference).replace(" preferred", "")}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white px-3 py-2">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Duration</div>
                      <div className="mt-0.5 font-extrabold text-[#17143A]">{selected.duration_text}</div>
                    </div>
                    <div className="rounded-xl bg-white px-3 py-2">
                      <div className="text-[10px] font-bold uppercase text-[#667085]">Area</div>
                      <div className="mt-0.5 font-extrabold text-[#17143A]">{selected.service_area}</div>
                    </div>
                  </div>
                  <div className="mt-2.5 rounded-xl bg-white px-3 py-2 text-xs text-[#17143A]">
                    <span className="font-bold text-[#667085]">Note: </span>
                    {selected.note || "No note added."}
                  </div>
                </div>

                {/* Step 2: Quote on WhatsApp & Payment Status */}
                {(() => {
                  const waHref = buildWhatsAppHref(selected);
                  const isPaid = selected.payment_status === "paid";
                  return (
                    <div
                      className={`mt-4 rounded-2xl border p-4 ${
                        isPaid
                          ? "border-[#ABEFC6] bg-[#ECFDF5]"
                          : "border-[#D8F3DC] bg-[#F3FCF6]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#18845B]">
                          Step 2 · WhatsApp quote &amp; payment
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isPaid ? "bg-[#18845B] text-white" : "bg-[#FFF4E5] text-[#8A4B00]"
                          }`}
                        >
                          {isPaid
                            ? selected.patient_price_paise > 0
                              ? `Paid · ${formatInr(selected.patient_price_paise / 100)}`
                              : "Complimentary (Free)"
                            : "Payment pending"}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2.5">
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
                          className="w-36 rounded-xl border border-[#C6E8D1] bg-white px-3 py-1.5 text-xs font-bold text-[#17143A]"
                        />
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#18845B] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#146948]"
                          >
                            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>Message on WhatsApp</span>
                          </a>
                        ) : (
                          <span className="rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-[#667085]">
                            No phone on file
                          </span>
                        )}
                        {!isPaid &&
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

              {/* Step 4: Live Visit Tracking & Completion Proof */}
              {(selected.stage === "assigned" ||
                selected.stage === "accepted" ||
                selected.stage === "in_progress" ||
                selected.stage === "completed") && (
                <Card
                  title="Step 4 · Live visit tracking & proof"
                  subtitle="Track arrival, care notes, and completion photo"
                >
                  <div className="grid gap-2 text-xs sm:grid-cols-4">
                    <div className="rounded-xl bg-[#FAF8FF] p-2.5">
                      <div className="font-bold text-[#667085]">Staff</div>
                      <div className="mt-0.5 font-extrabold text-[#17143A]">
                        {selected.matched_staff_name || "Assigned (awaiting accept)"}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#FAF8FF] p-2.5">
                      <div className="font-bold text-[#667085]">Accepted</div>
                      <div className="mt-0.5 font-bold text-[#17143A]">
                        {selected.accepted_at
                          ? new Date(selected.accepted_at).toLocaleTimeString("en-IN", {
                              timeZone: "Asia/Kolkata",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Waiting"}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#FAF8FF] p-2.5">
                      <div className="font-bold text-[#667085]">Arrived at home</div>
                      <div className="mt-0.5 font-bold text-[#17143A]">
                        {selected.started_at
                          ? new Date(selected.started_at).toLocaleTimeString("en-IN", {
                              timeZone: "Asia/Kolkata",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Not arrived yet"}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#FAF8FF] p-2.5">
                      <div className="font-bold text-[#667085]">Completed</div>
                      <div className="mt-0.5 font-bold text-[#18845B]">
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
                  {selected.staff_care_notes && (
                    <div className="mt-3 rounded-xl bg-[#FAF8FF] p-3 text-xs text-[#17143A]">
                      <strong>Staff care notes:</strong> {selected.staff_care_notes}
                    </div>
                  )}
                  {selected.completion_photo_data_url && (
                    <div className="mt-3">
                      <div className="mb-1 text-xs font-bold text-[#667085]">Completion photo</div>
                      <img
                        src={selected.completion_photo_data_url}
                        alt="Visit completion proof"
                        className="max-h-48 rounded-xl border border-[#E4DFF5] object-cover"
                      />
                    </div>
                  )}
                </Card>
              )}

              {/* Step 3: Assign Care Provider (unlocked after payment or free approval) */}
              {selected.payment_status !== "paid" &&
              selected.stage !== "paid" &&
              selected.stage !== "unmatched" &&
              selected.stage !== "assigned" &&
              selected.stage !== "accepted" ? (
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
              ) : (
                <Card
                  title="Step 3 · Assign care provider"
                subtitle={`${matchingStaff.length} available staff match: ${
                  selected.staff_type === "non_nursing" ? "non-nursing" : "nursing"
                }, ${genderLabel(selected.gender_preference).toLowerCase()}`}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmBroadcast(true)}
                    disabled={selected.stage !== "paid" && selected.stage !== "unmatched"}
                  >
                    Send to all matching
                  </Button>
                }
              >
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Sort matching staff"
                    value={staffSort}
                    onChange={(e) => setStaffSort(e.target.value as "nearest" | "name")}
                    className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A]"
                  >
                    <option value="nearest">Nearest first</option>
                    <option value="name">Name A–Z</option>
                  </select>

                  <select
                    aria-label="Filter staff availability"
                    value={staffFreeOnly ? "free_now" : "at_time"}
                    onChange={(e) => setStaffFreeOnly(e.target.value === "free_now")}
                    className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A]"
                  >
                    <option value="at_time">Free at this time</option>
                    <option value="free_now">Free now</option>
                  </select>

                  <div className="relative min-w-[180px] flex-1">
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
                    description="No active verified staff match this window and preference."
                  />
                ) : (
                  <div className="divide-y divide-[#EFEAFF]">
                    {matchingStaff.map((st, idx) => (
                      <div key={st.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F3EFFE] text-xs font-extrabold text-[#4520B8]">
                            {initials(st.display_name)}
                          </span>
                          <div>
                            <div className="text-sm font-bold text-[#17143A]">{st.display_name}</div>
                            <div className="text-xs text-[#667085]">
                              {st.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"} ·{" "}
                              {st.gender}
                              {st.distance_km != null ? ` · ${st.distance_km} km away` : ""}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-bold text-[#18845B]">
                            {st.free_window}
                          </span>
                          <Button
                            variant={idx === 0 ? "primary" : "secondary"}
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
                    ))}
                  </div>
                )}

                <div className="mt-4 rounded-2xl bg-[#F3EFFE] p-3.5 text-xs leading-relaxed text-[#3A1A9C]">
                  <strong>What happens after Assign:</strong> the staff member gets a push notification on the
                  phone and can accept or decline in the app. The patient and family are told when the staff
                  accepts. If there is no answer in {timeoutMins} minutes, the request goes back to this list.
                </div>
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
    </AppShell>
  );
}
