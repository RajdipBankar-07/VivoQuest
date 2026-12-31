"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  HelpCircle,
  History,
  Lock,
  MessageCircle,
  Phone,
  Search,
  Sparkles,
  Trash2,
  X,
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

interface CareCaseSummary {
  id: number;
  case_number: string;
  full_name: string;
  phone: string;
  email: string;
  city: string;
  pincode: string;
  for_whom: string;
  status: string;
  document_count: number;
  visit_count: number;
  final_total_paise: number;
  created_at: string | null;
  updated_at: string | null;
}

interface CareCaseDoc {
  id: number;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  uploaded_at: string | null;
  open_url: string;
  download_url: string;
}

interface DraftVisitRow {
  id?: number;
  visit_number: number;
  visits_in_plan: number;
  visit_date: string;
  visit_time: string;
  nurse_id: number | null;
  nurse_name?: string;
  service_city?: string;
  service_area?: string;
  status?: string;
}

interface PlanVersionRow {
  id: number;
  version_number: number;
  doctor_hospital: string;
  first_36_hours: string;
  daily_routine: string;
  nutrition: string;
  created_at: string | null;
}

interface CareCasePaymentInfo {
  id: number;
  link_token: string;
  payment_url: string;
  amount_paise: number;
  status: string;
  expires_at: string | null;
  days_left: number;
  paid_at: string | null;
  receipt_number: string | null;
  failure_reason: string;
  refund_amount_paise: number | null;
  refund_reason: string;
  refunded_at: string | null;
  whatsapp_text: string;
  whatsapp_url: string;
  payment_confirmation_whatsapp_text?: string;
  payment_confirmation_whatsapp_url?: string;
  receipt_pdf_url?: string | null;
  is_local_public_url?: boolean;
  provider?: string;
  gateway_status?: string;
  gateway_order_id?: string;
  gateway_payment_id?: string;
  is_test_mode?: boolean;
  smtp_configured: boolean;
}

interface CareCaseDetail extends CareCaseSummary {
  address: string;
  service_area: string;
  service_type?: "nursing" | "non_nursing";
  patient_name?: string;
  patient_phone?: string;
  patient_email?: string;
  consent_agreed: boolean;
  consent_text_version: string;
  consent_at: string | null;
  source_page: string;
  notes: string;
  doctor_hospital: string;
  first_36_hours: string;
  daily_routine: string;
  nutrition: string;
  plan_version: number;
  plan_versions: PlanVersionRow[];
  draft_visits: DraftVisitRow[];
  rate_per_visit_paise: number;
  calculated_total_paise: number;
  final_total_paise: number;
  price_override_reason: string;
  rate_missing?: boolean;
  payment: CareCasePaymentInfo | null;
  checklist?: {
    paid: boolean;
    account_ready: boolean;
    app_link_sent: boolean;
    patient_signed_in: boolean;
    nurse_accepted: boolean;
  };
  app_download_url?: string;
  app_link_whatsapp_text?: string;
  app_link_whatsapp_url?: string;
  retention_days: number;
  documents: CareCaseDoc[];
}

interface NurseOption {
  id: number;
  full_name: string;
  city: string;
  service_zones: string[];
  staff_type: string;
  matches_location?: boolean;
  is_free?: boolean;
  availability_label?: string;
}

function unpackDailyRoutine(raw: string): { medicines: string; workout: string; tasks: string } {
  const txt = (raw || "").trim();
  if (!txt) return { medicines: "", workout: "", tasks: "" };
  const medMatch = txt.match(/\[Daily Medicines\]\s*([\s\S]*?)(?=\n\[Daily Workout\]|\n\[Extra Tasks\]|$)/i);
  const workMatch = txt.match(/\[Daily Workout\]\s*([\s\S]*?)(?=\n\[Extra Tasks\]|$)/i);
  const taskMatch = txt.match(/\[Extra Tasks\]\s*([\s\S]*?)$/i);
  if (medMatch || workMatch || taskMatch) {
    return {
      medicines: (medMatch?.[1] || "").trim(),
      workout: (workMatch?.[1] || "").trim(),
      tasks: (taskMatch?.[1] || "").trim(),
    };
  }
  return { medicines: "", workout: "", tasks: txt };
}

function packDailyRoutine(medicines: string, workout: string, tasks: string): string {
  const parts: string[] = [];
  if (medicines.trim()) parts.push(`[Daily Medicines]\n${medicines.trim()}`);
  if (workout.trim()) parts.push(`[Daily Workout]\n${workout.trim()}`);
  if (tasks.trim()) parts.push(`[Extra Tasks]\n${tasks.trim()}`);
  return parts.join("\n\n");
}

const TABS = [
  { key: "all", label: "All" },
  { key: "new", label: "New" },
  { key: "plan_ready", label: "Plan ready" },
  { key: "awaiting_payment", label: "Awaiting payment" },
  { key: "paid_confirm", label: "Paid, confirm" },
  { key: "active", label: "Active" },
  { key: "completed", label: "Completed" },
] as const;

const STEPPER_STEPS = [
  { key: "inquiry", label: "Inquiry" },
  { key: "plan_ready", label: "Plan" },
  { key: "link_sent", label: "Payment link" },
  { key: "paid", label: "Paid" },
  { key: "released", label: "Confirm and send" },
  { key: "active", label: "Active" },
];

const WEEKDAYS = [
  { idx: 0, label: "Mon" },
  { idx: 1, label: "Tue" },
  { idx: 2, label: "Wed" },
  { idx: 3, label: "Thu" },
  { idx: 4, label: "Fri" },
  { idx: 5, label: "Sat" },
  { idx: 6, label: "Sun" },
];

function statusBadge(st: string): { label: string; cls: string } {
  switch (st) {
    case "inquiry":
      return { label: "New", cls: "bg-[#FBE9EA] text-[#B42332]" };
    case "plan_ready":
      return { label: "Plan ready", cls: "bg-[#EAE4FF] text-[#4520B8]" };
    case "link_sent":
      return { label: "Awaiting payment", cls: "bg-[#FFE7A8] text-[#8A5A00]" };
    case "link_expired":
      return { label: "Expired link", cls: "bg-[#FBE9EA] text-[#B42332]" };
    case "paid":
      return { label: "Paid", cls: "bg-[#E6F4EC] text-[#1B6E3C]" };
    case "released":
    case "active":
      return { label: "Active", cls: "bg-[#E6F4EC] text-[#1B6E3C]" };
    case "completed":
      return { label: "Completed", cls: "bg-[#E6F4EC] text-[#1B6E3C]" };
    default:
      return { label: st, cls: "bg-slate-100 text-slate-700" };
  }
}

function stepperIndex(st: string): number {
  const idx = STEPPER_STEPS.findIndex((s) => s.key === st);
  if (idx >= 0) return idx;
  if (st === "link_expired") return 2;
  if (st === "completed") return 5;
  return 0;
}

function formatIst(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function todayIstIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export default function AdminCareCasesPage() {
  const router = useRouter();
  const [sessionInfo, setSessionInfo] = useState<{ name: string; role: string } | null>(null);
  const [tab, setTab] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [items, setItems] = useState<CareCaseSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<CareCaseDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [nurses, setNurses] = useState<NurseOption[]>([]);
  const [areasByCity, setAreasByCity] = useState<Record<string, string[]>>({});

  // Notes
  const [notesDraft, setNotesDraft] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesNotice, setNotesNotice] = useState<string | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  // Section 1: Care plan
  const [doctorHospital, setDoctorHospital] = useState("");
  const [first36Hours, setFirst36Hours] = useState("");
  const [dailyMedicines, setDailyMedicines] = useState("");
  const [dailyWorkout, setDailyWorkout] = useState("");
  const [dailyRoutine, setDailyRoutine] = useState("");
  const [nutrition, setNutrition] = useState("");
  const [extractingDoc, setExtractingDoc] = useState(false);
  const [serviceArea, setServiceArea] = useState("");
  const [serviceType, setServiceType] = useState<"nursing" | "non_nursing">("nursing");
  const [patientNameInput, setPatientNameInput] = useState("");
  const [patientPhoneInput, setPatientPhoneInput] = useState("");
  const [patientEmailInput, setPatientEmailInput] = useState("");
  const [showVersions, setShowVersions] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planMsg, setPlanMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Section 2: Visits pattern & editor
  const [patternMode, setPatternMode] = useState<"daily" | "weekdays">("daily");
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([0, 2, 4]);
  const [startDate, setStartDate] = useState<string>(todayIstIso());
  const [visitCount, setVisitCount] = useState<number>(7);
  const [visitTime, setVisitTime] = useState<string>("10:00 AM");
  const [patternNurseId, setPatternNurseId] = useState<string>("");
  const [draftVisits, setDraftVisits] = useState<DraftVisitRow[]>([]);
  const [savingVisits, setSavingVisits] = useState(false);
  const [visitsMsg, setVisitsMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Price override
  const [editingPrice, setEditingPrice] = useState(false);
  const [priceRupeesInput, setPriceRupeesInput] = useState("");
  const [priceReason, setPriceReason] = useState("");
  const [savingPrice, setSavingPrice] = useState(false);

  // Section 3: Payment link, mark paid, release, refund
  const [payActionLoading, setPayActionLoading] = useState(false);
  const [payMsg, setPayMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showMarkPaid, setShowMarkPaid] = useState(false);
  const [markPaidReason, setMarkPaidReason] = useState("");
  const [showRefund, setShowRefund] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [showReleaseConfirm, setShowReleaseConfirm] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [howItWorksTab, setHowItWorksTab] = useState<"current" | "future">("current");

  const isAdmin = sessionInfo?.role === "admin";
  const isStaffEditor = sessionInfo?.role === "admin" || sessionInfo?.role === "care_coordinator";
  const isLockedLinkSent = detail?.status === "link_sent";
  const isEditableStatus = detail?.status === "inquiry" || detail?.status === "plan_ready";
  const isLiveReleased = detail?.status === "released" || detail?.status === "active";
  const canEditPlan = (isStaffEditor && isEditableStatus) || (isAdmin && isLiveReleased);

  const syncDetailState = useCallback((data: CareCaseDetail) => {
    setDetail(data);
    setNotesDraft(data.notes || "");
    setDoctorHospital(data.doctor_hospital || "");
    setFirst36Hours(data.first_36_hours || "");
    const unpacked = unpackDailyRoutine(data.daily_routine || "");
    setDailyMedicines(unpacked.medicines);
    setDailyWorkout(unpacked.workout);
    setDailyRoutine(unpacked.tasks);
    setNutrition(data.nutrition || "");
    setServiceArea(data.service_area || "");
    setServiceType(data.service_type || "nursing");
    setPatientNameInput(data.patient_name || "");
    setPatientPhoneInput(data.patient_phone || "");
    setPatientEmailInput(data.patient_email || "");
    setDraftVisits(data.draft_visits || []);
    setPriceRupeesInput(String((data.final_total_paise || 0) / 100));
    setPriceReason(data.price_override_reason || "");
  }, []);

  const loadList = useCallback(async () => {
    const session = getAdminSession();
    if (!session) {
      clearSessionAndRedirect(router);
      return;
    }
    setSessionInfo({ name: session.name || "Admin", role: session.role || "admin" });
    setLoadingList(true);
    setListError(null);
    try {
      const p = new URLSearchParams();
      p.set("tab", tab);
      if (search.trim()) p.set("search", search.trim());
      const res = await fetch(`${API_URL}/admin/care-cases?${p.toString()}`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setCounts(data.counts || {});
      const list: CareCaseSummary[] = data.items || [];
      setItems(list);
      setSelectedId((prev) => {
        if (prev && list.some((x) => x.id === prev)) return prev;
        return list.length > 0 ? list[0].id : null;
      });
    } catch {
      setListError("Could not load care cases.");
    } finally {
      setLoadingList(false);
    }
  }, [tab, search, router]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    const session = getAdminSession();
    if (!session || (session.role !== "admin" && session.role !== "care_coordinator")) return;
    const params = new URLSearchParams();
    if (detail?.city) params.set("city", detail.city);
    if (serviceArea) params.set("area", serviceArea);
    if (startDate) params.set("visit_date", startDate);
    if (visitTime) params.set("visit_time", visitTime);
    fetch(`${API_URL}/admin/care-cases/nurses?${params.toString()}`, {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setNurses(d.items || []);
          setAreasByCity(d.areas_by_city || {});
        }
      })
      .catch(() => {});
  }, [detail?.city, serviceArea, startDate, visitTime]);

  const loadDetail = useCallback(
    async (id: number) => {
      const session = getAdminSession();
      if (!session) return;
      setLoadingDetail(true);
      setDetailError(null);
      setNotesNotice(null);
      setPlanMsg(null);
      setVisitsMsg(null);
      setEditingPrice(false);
      setPayMsg(null);
      setShowMarkPaid(false);
      setShowRefund(false);
      setShowReleaseConfirm(false);
      try {
        const res = await fetch(`${API_URL}/admin/care-cases/${id}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        syncDetailState(await res.json());
      } catch {
        setDetailError("Could not load case details.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [router, syncDetailState],
  );

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  const handleSaveNotes = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setSavingNotes(true);
    setNotesNotice(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/notes`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ notes: notesDraft }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      syncDetailState(await res.json());
      setNotesNotice("Notes saved.");
    } catch {
      setNotesNotice("Failed to save notes.");
    } finally {
      setSavingNotes(false);
    }
  };

  const handleExtractFromDoc = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setExtractingDoc(true);
    setPlanMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/extract`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setPlanMsg({ ok: false, text: data.detail || "Could not read document." });
        return;
      }
      if (data.doctor_hospital) setDoctorHospital(data.doctor_hospital);
      if (data.first_36_hours) setFirst36Hours(data.first_36_hours);
      if (data.daily_medicines) setDailyMedicines(data.daily_medicines);
      if (data.daily_workout) setDailyWorkout(data.daily_workout);
      if (data.nutrition) setNutrition(data.nutrition);
      if (data.suggested_visit_count) setVisitCount(Number(data.suggested_visit_count) || 5);
      setPlanMsg({
        ok: true,
        text:
          data.source === "pdf_text"
            ? "Auto-filled from discharge summary! Please review and click Save care plan."
            : "Filled starter template from document. Please verify details against the PDF and click Save care plan.",
      });
    } catch {
      setPlanMsg({ ok: false, text: "Network error while reading document." });
    } finally {
      setExtractingDoc(false);
    }
  };

  const handleSavePlan = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setSavingPlan(true);
    setPlanMsg(null);
    try {
      const packedRoutine = packDailyRoutine(dailyMedicines, dailyWorkout, dailyRoutine);
      const isLive = detail.status === "released" || detail.status === "active";
      const url = isLive
        ? `${API_URL}/admin/care-cases/${detail.id}/active-plan`
        : `${API_URL}/admin/care-cases/${detail.id}/plan`;
      const res = await fetch(url, {
        method: isLive ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
        body: JSON.stringify(
          isLive
            ? {
                doctor_hospital: doctorHospital,
                first_36_hours: first36Hours,
                daily_routine: packedRoutine,
                nutrition,
              }
            : {
                doctor_hospital: doctorHospital,
                first_36_hours: first36Hours,
                daily_routine: packedRoutine,
                nutrition,
                service_area: serviceArea,
                service_type: serviceType,
                patient_name: patientNameInput,
                patient_phone: patientPhoneInput,
                patient_email: patientEmailInput,
              },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setPlanMsg({ ok: false, text: data.detail || "Failed to save care plan." });
        return;
      }
      syncDetailState(data);
      setPlanMsg({
        ok: true,
        text: isLive
          ? `Live plan updated in Patient App (v${data.plan_version}).`
          : `Saved version v${data.plan_version}.`,
      });
    } catch {
      setPlanMsg({ ok: false, text: "Network error while saving plan." });
    } finally {
      setSavingPlan(false);
    }
  };

  const handleDeleteLivePlan = async () => {
    if (!detail) return;
    if (!window.confirm("Delete this active care plan from the Patient App and cancel upcoming visits?")) return;
    const session = getAdminSession();
    if (!session) return;
    setSavingPlan(true);
    setPlanMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/active-plan`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setPlanMsg({ ok: false, text: data.detail || "Failed to delete active plan." });
        return;
      }
      syncDetailState(data);
      await loadList();
      setPlanMsg({ ok: true, text: "Active care plan deleted from Patient App." });
    } catch {
      setPlanMsg({ ok: false, text: "Network error while deleting plan." });
    } finally {
      setSavingPlan(false);
    }
  };

  const handleCreatePattern = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setSavingVisits(true);
    setVisitsMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/visits/pattern`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({
          mode: patternMode,
          weekdays: selectedWeekdays,
          start_date: startDate,
          visit_count: Number(visitCount) || 1,
          visit_time: visitTime,
          nurse_id: patternNurseId ? Number(patternNurseId) : null,
          service_area: serviceArea,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVisitsMsg({ ok: false, text: data.detail || "Could not create visits." });
        return;
      }
      syncDetailState(data);
      setVisitsMsg({ ok: true, text: `Created ${data.draft_visits.length} draft visits.` });
      loadList();
    } catch {
      setVisitsMsg({ ok: false, text: "Network error creating visits." });
    } finally {
      setSavingVisits(false);
    }
  };

  const handleSaveEditedVisits = async () => {
    if (!detail || draftVisits.length === 0) return;
    const session = getAdminSession();
    if (!session) return;
    setSavingVisits(true);
    setVisitsMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/visits`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({
          visits: draftVisits.map((v) => ({
            visit_date: v.visit_date,
            visit_time: v.visit_time,
            nurse_id: v.nurse_id || null,
          })),
          service_area: serviceArea,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVisitsMsg({ ok: false, text: data.detail || "Could not save visit edits." });
        return;
      }
      syncDetailState(data);
      setVisitsMsg({ ok: true, text: "Draft visits updated." });
      loadList();
    } catch {
      setVisitsMsg({ ok: false, text: "Network error saving visits." });
    } finally {
      setSavingVisits(false);
    }
  };

  const handleSavePriceOverride = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    const paise = Math.round(Number(priceRupeesInput) * 100);
    if (!Number.isFinite(paise) || paise < 0) {
      setVisitsMsg({ ok: false, text: "Enter a valid rupee amount." });
      return;
    }
    if (priceReason.trim().length < 3) {
      setVisitsMsg({ ok: false, text: "Please enter a reason for the price change." });
      return;
    }
    setSavingPrice(true);
    setVisitsMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/price`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ final_total_paise: paise, reason: priceReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVisitsMsg({ ok: false, text: data.detail || "Failed to update price." });
        return;
      }
      syncDetailState(data);
      setEditingPrice(false);
      setVisitsMsg({ ok: true, text: "Price updated and recorded in audit log." });
      loadList();
    } catch {
      setVisitsMsg({ ok: false, text: "Network error updating price." });
    } finally {
      setSavingPrice(false);
    }
  };

  const handleMarkPlanReady = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setSavingVisits(true);
    setVisitsMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/save-plan-ready`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setVisitsMsg({ ok: false, text: data.detail || "Cannot mark plan ready." });
        return;
      }
      syncDetailState(data);
      setVisitsMsg({ ok: true, text: "Plan saved as Plan ready." });
      loadList();
    } catch {
      setVisitsMsg({ ok: false, text: "Network error." });
    } finally {
      setSavingVisits(false);
    }
  };

  const handleCancelLink = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setSavingVisits(true);
    setVisitsMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/cancel-link`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setVisitsMsg({ ok: false, text: data.detail || "Failed to cancel link." });
        return;
      }
      syncDetailState(data);
      setVisitsMsg({ ok: true, text: "Payment link cancelled. You can now edit the plan and visits." });
      loadList();
    } catch {
      setVisitsMsg({ ok: false, text: "Network error." });
    } finally {
      setSavingVisits(false);
    }
  };

  const handleSendPaymentLink = async (forceNew = false) => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setPayActionLoading(true);
    setPayMsg(null);
    try {
      const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/payment-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ base_url: baseUrl, force_new: forceNew }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPayMsg({ ok: false, text: data.detail || "Failed to create payment link." });
        return;
      }
      syncDetailState(data);
      setPayMsg({
        ok: true,
        text: data.email_sent
          ? "Payment link created (3-day validity) and emailed."
          : "Payment link created (3-day validity). Email not set up; share via WhatsApp.",
      });
      loadList();
    } catch {
      setPayMsg({ ok: false, text: "Network error." });
    } finally {
      setPayActionLoading(false);
    }
  };

  const handleMarkPaid = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    if (markPaidReason.trim().length < 5) {
      setPayMsg({ ok: false, text: "Enter a reason (at least 5 characters)." });
      return;
    }
    setPayActionLoading(true);
    setPayMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/mark-paid`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ reason: markPaidReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPayMsg({ ok: false, text: data.detail || "Failed to mark paid." });
        return;
      }
      syncDetailState(data);
      setShowMarkPaid(false);
      setMarkPaidReason("");
      setPayMsg({ ok: true, text: "Marked as paid and receipt emailed." });
      loadList();
    } catch {
      setPayMsg({ ok: false, text: "Network error." });
    } finally {
      setPayActionLoading(false);
    }
  };

  const handleRefund = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    if (refundReason.trim().length < 3) {
      setPayMsg({ ok: false, text: "Enter a refund reason." });
      return;
    }
    setPayActionLoading(true);
    setPayMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ reason: refundReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPayMsg({ ok: false, text: data.detail || "Refund failed." });
        return;
      }
      syncDetailState(data);
      setShowRefund(false);
      setRefundReason("");
      setPayMsg({ ok: true, text: "Refund processed to original payer." });
      loadList();
    } catch {
      setPayMsg({ ok: false, text: "Network error." });
    } finally {
      setPayActionLoading(false);
    }
  };

  const handleReleaseToApp = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setPayActionLoading(true);
    setPayMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/release`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setPayMsg({ ok: false, text: data.detail || "Release failed." });
        return;
      }
      syncDetailState(data);
      setShowReleaseConfirm(false);
      setPayMsg({
        ok: true,
        text: data.email_sent
          ? "Confirmed and released to patient app! Nurse notified and app link emailed."
          : "Confirmed and released to patient app! Nurse notified. Share app link via WhatsApp.",
      });
      loadList();
    } catch {
      setPayMsg({ ok: false, text: "Network error." });
    } finally {
      setPayActionLoading(false);
    }
  };

  const handleResendAppLink = async () => {
    if (!detail) return;
    const session = getAdminSession();
    if (!session) return;
    setPayActionLoading(true);
    setPayMsg(null);
    try {
      const res = await fetch(`${API_URL}/admin/care-cases/${detail.id}/resend-app-link`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setPayMsg({ ok: false, text: data.detail || "Failed to resend app link." });
        return;
      }
      syncDetailState(data);
      setPayMsg({ ok: true, text: "App link resent." });
    } catch {
      setPayMsg({ ok: false, text: "Network error." });
    } finally {
      setPayActionLoading(false);
    }
  };

  const whatsappUrl = detail
    ? `https://wa.me/91${detail.phone}?text=${encodeURIComponent(
        `Hello ${detail.full_name}, this is VivoQuest regarding your request (${detail.case_number}).`,
      )}`
    : "#";

  const activeStep = detail ? stepperIndex(detail.status) : 0;
  const cityAreas = detail ? areasByCity[detail.city] || [] : [];

  return (
    <AppShell
      title="Care cases"
      userName={sessionInfo?.name || "Admin"}
      role={sessionInfo?.role || "admin"}
      unreadCount={counts.new ?? 0}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-5">
        <PageHeader
          eyebrow="MANAGE"
          title="Care cases"
          subtitle="From the uploaded document to the first visit, in one place."
          action={
            <button
              type="button"
              onClick={() => setShowHowItWorks(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D2EC] bg-white px-3.5 py-2 text-xs font-semibold text-[#1E1636] shadow-xs hover:bg-[#FAF9FF]"
            >
              <HelpCircle className="h-4 w-4 text-[#4520B8]" />
              How it works
            </button>
          }
        />

        {/* Tabs & Search */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {TABS.map((t) => {
              const active = tab === t.key;
              const cnt = counts[t.key] ?? 0;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-[#4520B8] text-white shadow-xs"
                      : "border border-[#D8D2EC] bg-white text-[#1E1636] hover:bg-[#F3F0FF]"
                  }`}
                >
                  {t.label} {cnt}
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search case, name, city, phone..."
              className="w-full rounded-xl border border-[#D8D2EC] bg-white py-2 pl-9 pr-3 text-xs text-[#1E1636] placeholder:text-slate-400 focus:border-[#6D42E8] focus:outline-none"
            />
          </div>
        </div>

        {/* Split layout: List left, Detail right */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <div
            className={`lg:col-span-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto lg:pr-1 space-y-2.5 ${
              mobileShowDetail ? "hidden lg:block" : "block"
            }`}
          >
            {loadingList ? (
              <div className="space-y-2.5">
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            ) : listError ? (
              <ErrorState message={listError} onRetry={loadList} />
            ) : items.length === 0 ? (
              <EmptyState
                title="No care cases"
                description="Uploaded prescriptions and discharge summaries appear here."
              />
            ) : (
              items.map((c) => {
                const badge = statusBadge(c.status);
                const isSelected = c.id === selectedId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setMobileShowDetail(true);
                    }}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      isSelected
                        ? "border-[#4520B8] bg-[#F7F5FF] shadow-xs"
                        : "border-[#E6E0F5] bg-white hover:border-[#C9B8FF]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-bold text-[#1E1636] truncate">{c.full_name}</div>
                      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#4B5565]">
                      {c.case_number} · {c.city} ·{" "}
                      {c.visit_count > 0
                        ? `${c.visit_count} visit${c.visit_count !== 1 ? "s" : ""}`
                        : `${c.document_count} doc${c.document_count !== 1 ? "s" : ""}`}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className={`lg:col-span-8 space-y-4 ${!mobileShowDetail ? "hidden lg:block" : "block"}`}>
            {mobileShowDetail && (
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4520B8] lg:hidden"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to care cases
              </button>
            )}

            {loadingDetail ? (
              <Skeleton className="h-72 w-full rounded-2xl" />
            ) : detailError ? (
              <ErrorState message={detailError} onRetry={() => selectedId && loadDetail(selectedId)} />
            ) : !detail ? (
              <Card className="p-8 text-center text-sm text-[#4B5565]">
                Select a care case from the list to view contact details and documents.
              </Card>
            ) : (
              <>
                <Card className="p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="text-lg font-extrabold text-[#1E1636]">
                        {detail.case_number} · {detail.full_name}
                      </div>
                      <div className="mt-1 text-xs text-[#4B5565]">
                        {detail.city}
                        {detail.service_area ? `, ${detail.service_area}` : ""}
                        {detail.pincode ? ` (${detail.pincode})` : ""} · {detail.email} · {detail.phone}
                      </div>
                      <div className="mt-1 text-xs text-[#4B5565]">
                        Address: {detail.address} · For:{" "}
                        <span className="font-semibold text-[#1E1636]">
                          {detail.for_whom === "family" ? "A family member" : "Myself"}
                        </span>{" "}
                        · Submitted: {formatIst(detail.created_at)}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <a
                        href={`tel:+91${detail.phone}`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#EAE4FF] px-3.5 py-2 text-xs font-semibold text-[#4520B8] hover:bg-[#DCD2FF]"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        Call
                      </a>
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#E6F4EC] px-3.5 py-2 text-xs font-semibold text-[#1B6E3C] hover:bg-[#D2ECDD]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                      </a>
                    </div>
                  </div>

                  <div className="grid grid-cols-6 gap-1.5 pt-1">
                    {STEPPER_STEPS.map((st, idx) => {
                      const done = idx < activeStep;
                      const current = idx === activeStep;
                      return (
                        <div key={st.key} className="text-center">
                          <div
                            className={`h-1.5 rounded-full ${
                              done ? "bg-[#1B6E3C]" : current ? "bg-[#4520B8]" : "bg-[#E6E0F5]"
                            }`}
                          />
                          <div
                            className={`mt-1.5 text-[10px] font-semibold ${
                              current ? "text-[#4520B8]" : done ? "text-[#1B6E3C]" : "text-[#4B5565]"
                            }`}
                          >
                            {st.label}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="text-xs font-bold uppercase tracking-wide text-[#4B5565]">
                      Uploaded documents ({detail.documents.length})
                    </div>
                    {detail.documents.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-col gap-2 rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="inline-flex h-8 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EAE4FF] text-[10px] font-bold text-[#4520B8]">
                            {doc.mime_type === "application/pdf" ? "PDF" : "IMG"}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-[#1E1636]">{doc.original_filename}</div>
                            <div className="text-[11px] text-[#4B5565]">{formatBytes(doc.size_bytes)}</div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <a
                            href={`${API_URL}${doc.open_url}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E1636] hover:bg-[#F3F0FF]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            Open
                          </a>
                          <a
                            href={`${API_URL}${doc.download_url}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E1636] hover:bg-[#F3F0FF]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>

                {isLockedLinkSent && isAdmin && (
                  <Card className="border-[#FFE7A8] bg-[#FFFBEB] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5 text-xs text-[#8A5A00]">
                      <Lock className="h-4 w-4 shrink-0" />
                      <span>Payment link has been sent. Plan and visits are locked until you cancel the link.</span>
                    </div>
                    <Button variant="secondary" onClick={handleCancelLink} disabled={savingVisits}>
                      Cancel link and edit
                    </Button>
                  </Card>
                )}

                <Card className="p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-[#1E1636]">1. Care plan from the document</h3>
                      <p className="text-xs text-[#4B5565]">
                        Click Auto-Fill to read the uploaded document, or fill in medicines, nutrition &amp; workout below.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canEditPlan && detail.documents.length > 0 && (
                        <button
                          type="button"
                          onClick={handleExtractFromDoc}
                          disabled={extractingDoc}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#4520B8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#361797] disabled:opacity-60"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          {extractingDoc ? "Reading PDF..." : "Auto-Fill from Document"}
                        </button>
                      )}
                      {detail.plan_version > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowVersions((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#EAE4FF] px-3 py-1 text-[11px] font-semibold text-[#4520B8]"
                        >
                          <History className="h-3 w-3" />
                          v{detail.plan_version} ({detail.plan_versions.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {detail.for_whom === "family" && (
                    <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#D8D2EC] bg-[#F3F0FF] p-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4520B8] mb-1">
                          Patient&apos;s name *
                        </label>
                        <input
                          type="text"
                          disabled={!canEditPlan}
                          value={patientNameInput}
                          onChange={(e) => setPatientNameInput(e.target.value)}
                          placeholder="Patient's full name"
                          className="w-full rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs text-[#1E1636]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4520B8] mb-1">
                          Patient&apos;s mobile
                        </label>
                        <input
                          type="tel"
                          disabled={!canEditPlan}
                          value={patientPhoneInput}
                          onChange={(e) => setPatientPhoneInput(e.target.value)}
                          placeholder="10-digit mobile"
                          className="w-full rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs text-[#1E1636]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4520B8] mb-1">
                          Patient&apos;s email
                        </label>
                        <input
                          type="email"
                          disabled={!canEditPlan}
                          value={patientEmailInput}
                          onChange={(e) => setPatientEmailInput(e.target.value)}
                          placeholder="patient@example.com"
                          className="w-full rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs text-[#1E1636]"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5565] mb-1">
                        Doctor and hospital
                      </label>
                      <input
                        type="text"
                        disabled={!canEditPlan}
                        value={doctorHospital}
                        onChange={(e) => setDoctorHospital(e.target.value)}
                        placeholder="Dr. [name] · [hospital]"
                        className="w-full rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] px-3 py-2 text-xs text-[#1E1636] disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5565] mb-1">
                        Service area ({detail.city})
                      </label>
                      <select
                        disabled={!canEditPlan}
                        value={serviceArea}
                        onChange={(e) => setServiceArea(e.target.value)}
                        className="w-full rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] px-3 py-2 text-xs text-[#1E1636] disabled:opacity-60"
                      >
                        <option value="">Any area in {detail.city}</option>
                        {cityAreas.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5565] mb-1">
                        Service type
                      </label>
                      <select
                        disabled={!canEditPlan}
                        value={serviceType}
                        onChange={(e) => setServiceType(e.target.value as "nursing" | "non_nursing")}
                        className="w-full rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] px-3 py-2 text-xs text-[#1E1636] disabled:opacity-60"
                      >
                        <option value="nursing">Nursing</option>
                        <option value="non_nursing">Non-nursing</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5565] mb-1">
                      First 36 hours
                    </label>
                    <textarea
                      rows={2}
                      disabled={!canEditPlan}
                      value={first36Hours}
                      onChange={(e) => setFirst36Hours(e.target.value)}
                      placeholder="[Care instructions copied from the document]"
                      className="w-full rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] px-3 py-2 text-xs text-[#1E1636] disabled:opacity-60"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5565] mb-1">
                        Daily medicines
                      </label>
                      <textarea
                        rows={3}
                        disabled={!canEditPlan}
                        value={dailyMedicines}
                        onChange={(e) => setDailyMedicines(e.target.value)}
                        placeholder="- Paracetamol 500mg (1 tab after lunch & dinner)"
                        className="w-full rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] px-3 py-2 text-xs text-[#1E1636] disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5565] mb-1">
                        Daily nutrition
                      </label>
                      <textarea
                        rows={3}
                        disabled={!canEditPlan}
                        value={nutrition}
                        onChange={(e) => setNutrition(e.target.value)}
                        placeholder="- High-protein soft diet, 2L water daily"
                        className="w-full rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] px-3 py-2 text-xs text-[#1E1636] disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5565] mb-1">
                        Daily workout &amp; exercises
                      </label>
                      <textarea
                        rows={2}
                        disabled={!canEditPlan}
                        value={dailyWorkout}
                        onChange={(e) => setDailyWorkout(e.target.value)}
                        placeholder="- 10 min assisted walk, deep breathing exercises"
                        className="w-full rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] px-3 py-2 text-xs text-[#1E1636] disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-[#4B5565] mb-1">
                        Extra daily tasks / routine
                      </label>
                      <textarea
                        rows={2}
                        disabled={!canEditPlan}
                        value={dailyRoutine}
                        onChange={(e) => setDailyRoutine(e.target.value)}
                        placeholder="- Check BP & sugar morning/evening, wound dressing"
                        className="w-full rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] px-3 py-2 text-xs text-[#1E1636] disabled:opacity-60"
                      />
                    </div>
                  </div>

                  {planMsg && (
                    <div className={`text-xs font-semibold ${planMsg.ok ? "text-[#1B6E3C]" : "text-[#B42332]"}`}>
                      {planMsg.text}
                    </div>
                  )}

                  {canEditPlan && (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {isLiveReleased && isAdmin && (
                        <Button variant="secondary" onClick={handleDeleteLivePlan} disabled={savingPlan}>
                          Delete Plan from Patient App
                        </Button>
                      )}
                      <Button onClick={handleSavePlan} disabled={savingPlan}>
                        {savingPlan
                          ? "Saving..."
                          : isLiveReleased
                            ? "Update Live Plan in App"
                            : "Save care plan"}
                      </Button>
                    </div>
                  )}

                  {showVersions && detail.plan_versions.length > 0 && (
                    <div className="border-t border-[#E6E0F5] pt-3 space-y-2">
                      <div className="text-xs font-bold text-[#4B5565]">Version history</div>
                      {detail.plan_versions.map((pv) => (
                        <div key={pv.id} className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3 text-xs">
                          <div className="font-semibold text-[#4520B8]">
                            v{pv.version_number} · {formatIst(pv.created_at)}
                          </div>
                          <div className="mt-1 text-[#1E1636]">
                            <span className="font-semibold">Doctor:</span> {pv.doctor_hospital || "—"}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card className="p-5 sm:p-6 space-y-4">
                  <h3 className="text-sm font-bold text-[#1E1636]">2. Visits</h3>

                  {canEditPlan && (
                    <div className="space-y-3 rounded-2xl border border-[#E6E0F5] bg-[#FAF9FF] p-4">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
                        <select
                          value={patternMode}
                          onChange={(e) => setPatternMode(e.target.value as "daily" | "weekdays")}
                          className="rounded-xl border border-[#D8D2EC] bg-white px-3 py-2 text-xs text-[#1E1636]"
                        >
                          <option value="daily">Every day</option>
                          <option value="weekdays">Chosen weekdays</option>
                        </select>
                        <input
                          type="date"
                          min={todayIstIso()}
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="rounded-xl border border-[#D8D2EC] bg-white px-3 py-2 text-xs text-[#1E1636]"
                        />
                        <input
                          type="number"
                          min={1}
                          max={90}
                          value={visitCount}
                          onChange={(e) => setVisitCount(Math.max(1, Number(e.target.value) || 1))}
                          className="rounded-xl border border-[#D8D2EC] bg-white px-3 py-2 text-xs text-[#1E1636]"
                        />
                        <input
                          type="text"
                          value={visitTime}
                          onChange={(e) => setVisitTime(e.target.value)}
                          className="rounded-xl border border-[#D8D2EC] bg-white px-3 py-2 text-xs text-[#1E1636]"
                        />
                        <select
                          value={patternNurseId}
                          onChange={(e) => setPatternNurseId(e.target.value)}
                          className="rounded-xl border border-[#D8D2EC] bg-white px-3 py-2 text-xs text-[#1E1636]"
                        >
                          <option value="">Unassigned nurse</option>
                          {nurses.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.matches_location && n.is_free ? "✓ " : !n.is_free ? "⚠ " : ""}
                              {n.full_name} ({n.availability_label || n.city})
                            </option>
                          ))}
                        </select>
                      </div>

                      {patternMode === "weekdays" && (
                        <div className="flex flex-wrap gap-1.5">
                          {WEEKDAYS.map((wd) => {
                            const on = selectedWeekdays.includes(wd.idx);
                            return (
                              <button
                                key={wd.idx}
                                type="button"
                                onClick={() =>
                                  setSelectedWeekdays((prev) =>
                                    prev.includes(wd.idx)
                                      ? prev.filter((x) => x !== wd.idx)
                                      : [...prev, wd.idx],
                                  )
                                }
                                className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                                  on ? "bg-[#4520B8] text-white" : "bg-white border border-[#D8D2EC] text-[#4B5565]"
                                }`}
                              >
                                {wd.label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex justify-end">
                        <Button onClick={handleCreatePattern} disabled={savingVisits}>
                          Create {visitCount} visit{visitCount !== 1 ? "s" : ""}
                        </Button>
                      </div>
                    </div>
                  )}

                  {draftVisits.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D8D2EC] p-4 text-center text-xs text-[#4B5565]">
                      No draft visits yet. Use the pattern above to create visits.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {draftVisits.map((dv, idx) => (
                        <div
                          key={`${dv.visit_number}-${idx}`}
                          className="flex flex-col gap-2 rounded-xl border border-[#E6E0F5] bg-white px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="text-xs font-bold text-[#1E1636] min-w-[76px]">
                              Visit {idx + 1} of {draftVisits.length}
                            </span>
                            <input
                              type="date"
                              min={todayIstIso()}
                              disabled={!canEditPlan}
                              value={dv.visit_date}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftVisits((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, visit_date: val } : row)),
                                );
                              }}
                              className="rounded-lg border border-[#D8D2EC] px-2.5 py-1 text-xs text-[#1E1636] disabled:opacity-60"
                            />
                            <input
                              type="text"
                              disabled={!canEditPlan}
                              value={dv.visit_time}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftVisits((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, visit_time: val } : row)),
                                );
                              }}
                              className="w-24 rounded-lg border border-[#D8D2EC] px-2.5 py-1 text-xs text-[#1E1636] disabled:opacity-60"
                            />
                            <select
                              disabled={!canEditPlan}
                              value={dv.nurse_id ? String(dv.nurse_id) : ""}
                              onChange={(e) => {
                                const nid = e.target.value ? Number(e.target.value) : null;
                                setDraftVisits((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, nurse_id: nid } : row)),
                                );
                              }}
                              className="rounded-lg border border-[#D8D2EC] px-2.5 py-1 text-xs text-[#1E1636] disabled:opacity-60"
                            >
                              <option value="">Unassigned</option>
                              {nurses.map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.matches_location && n.is_free ? "✓ " : !n.is_free ? "⚠ " : ""}
                                  {n.full_name} ({n.availability_label || n.city})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-[#EAE4FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4520B8]">
                              Draft
                            </span>
                            {canEditPlan && draftVisits.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setDraftVisits((prev) => prev.filter((_, i) => i !== idx))}
                                className="text-slate-400 hover:text-[#B42332]"
                                title="Remove visit"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}

                      {canEditPlan && (
                        <div className="flex justify-end pt-1">
                          <Button variant="secondary" onClick={handleSaveEditedVisits} disabled={savingVisits}>
                            Save visit edits
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="border-t border-[#E6E0F5] pt-3 space-y-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-xs text-[#4B5565]">
                        {detail.draft_visits.length} visit{detail.draft_visits.length !== 1 ? "s" : ""} ×{" "}
                        {formatRupees(detail.rate_per_visit_paise)}
                        {detail.price_override_reason ? (
                          <span className="ml-2 text-[#8A5A00]">(Override: {detail.price_override_reason})</span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-extrabold text-[#1E1636]">
                          Total {formatRupees(detail.final_total_paise)}
                        </span>
                        {canEditPlan && detail.draft_visits.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setEditingPrice((v) => !v)}
                            className="text-xs font-semibold text-[#4520B8] underline"
                          >
                            Edit price
                          </button>
                        )}
                      </div>
                    </div>

                    {editingPrice && canEditPlan && (
                      <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] p-3 sm:grid-cols-3">
                        <input
                          type="number"
                          min={0}
                          value={priceRupeesInput}
                          onChange={(e) => setPriceRupeesInput(e.target.value)}
                          placeholder="Amount in ₹"
                          className="rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          value={priceReason}
                          onChange={(e) => setPriceReason(e.target.value)}
                          placeholder="Reason for price change (required)"
                          className="rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs"
                        />
                        <Button onClick={handleSavePriceOverride} disabled={savingPrice}>
                          {savingPrice ? "Saving..." : "Save price"}
                        </Button>
                      </div>
                    )}

                    {visitsMsg && (
                      <div className={`text-xs font-semibold ${visitsMsg.ok ? "text-[#1B6E3C]" : "text-[#B42332]"}`}>
                        {visitsMsg.text}
                      </div>
                    )}

                    {canEditPlan && detail.draft_visits.length > 0 && (
                      <div className="flex justify-end">
                        <Button onClick={handleMarkPlanReady} disabled={savingVisits}>
                          Save as plan ready
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>

                {isStaffEditor && (
                  <Card className="p-5 sm:p-6 space-y-4">
                    <h3 className="text-sm font-bold text-[#1E1636]">3. Payment and release</h3>

                    {detail.payment ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {detail.status === "paid" || detail.status === "released" || detail.status === "active" ? (
                            <span className="rounded-full bg-[#E6F4EC] px-2.5 py-0.5 font-semibold text-[#1B6E3C]">
                              Paid
                            </span>
                          ) : detail.status === "link_expired" || detail.payment.status === "expired" ? (
                            <span className="rounded-full bg-[#FBE9EA] px-2.5 py-0.5 font-semibold text-[#B42332]">
                              Expired
                            </span>
                          ) : detail.status === "refunded" ? (
                            <span className="rounded-full bg-[#FBE9EA] px-2.5 py-0.5 font-semibold text-[#B42332]">
                              Refunded
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#FFE7A8] px-2.5 py-0.5 font-semibold text-[#8A5A00]">
                              Awaiting payment, {detail.payment.days_left} day{detail.payment.days_left !== 1 ? "s" : ""} left
                            </span>
                          )}
                          <span className="text-[#4B5565]">
                            {detail.payment.receipt_number
                              ? `Receipt ${detail.payment.receipt_number} · Paid ${formatIst(detail.payment.paid_at)}`
                              : `Expires ${formatIst(detail.payment.expires_at)}`}
                          </span>
                          {detail.payment.gateway_status && (
                            <span className="rounded-full bg-[#F3F0FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4520B8]">
                              Razorpay: {detail.payment.gateway_status}
                            </span>
                          )}
                          {detail.payment.is_test_mode && (
                            <span className="rounded-full border border-[#F59E0B]/40 bg-[#FFF8EB] px-2.5 py-0.5 text-[11px] font-bold text-[#92400E]">
                              Test mode
                            </span>
                          )}
                        </div>

                        {detail.payment.status === "paid" && (
                          <div className="flex flex-wrap items-center gap-2">
                            {detail.payment.receipt_pdf_url && (
                              <a
                                href={`${API_URL}${detail.payment.receipt_pdf_url}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E1636] hover:bg-[#F3F0FF]"
                              >
                                <Download className="h-3.5 w-3.5" />
                                Download receipt PDF
                              </a>
                            )}
                            {detail.payment.payment_confirmation_whatsapp_url && (
                              <a
                                href={detail.payment.payment_confirmation_whatsapp_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E6F4EC] px-3 py-1.5 text-xs font-semibold text-[#1B6E3C] hover:bg-[#D2ECDD]"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                Send payment confirmation on WhatsApp
                              </a>
                            )}
                          </div>
                        )}
                        {detail.payment.status === "active" && (
                          <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3 space-y-2">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-[#4B5565]">
                              Ready WhatsApp message
                            </div>
                            <div className="text-xs text-[#1E1636] break-all">{detail.payment.whatsapp_text}</div>
                            {detail.payment.is_local_public_url && (
                              <div className="rounded-lg border border-[#F59E0B]/40 bg-[#FFF8EB] px-2.5 py-1.5 text-xs font-medium text-[#92400E]">
                                This link only works on this computer. Use a public tunnel address.
                              </div>
                            )}
                            <div className="flex flex-wrap gap-2 pt-1">
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  if (typeof navigator !== "undefined" && navigator.clipboard) {
                                    navigator.clipboard.writeText(detail.payment!.whatsapp_text);
                                    setPayMsg({ ok: true, text: "WhatsApp message copied." });
                                  }
                                }}
                              >
                                Copy WhatsApp text
                              </Button>
                              {detail.payment.is_local_public_url ? (
                                <button
                                  type="button"
                                  disabled
                                  title="Only works on this computer"
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5E7EB] px-3.5 py-2 text-xs font-semibold text-[#6B7280] cursor-not-allowed"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  Send on WhatsApp (Only works on this computer)
                                </button>
                              ) : (
                                <a
                                  href={detail.payment.whatsapp_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E6F4EC] px-3.5 py-2 text-xs font-semibold text-[#1B6E3C] hover:bg-[#D2ECDD]"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  Send on WhatsApp
                                </a>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[#4B5565]">
                        Save the plan as Plan ready, then send a 3-day payment link.
                      </p>
                    )}

                    {payMsg && (
                      <div className={`text-xs font-semibold ${payMsg.ok ? "text-[#1B6E3C]" : "text-[#B42332]"}`}>
                        {payMsg.text}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {(detail.status === "plan_ready" || detail.status === "link_expired") && (
                        <>
                          <Button
                            onClick={() => handleSendPaymentLink(false)}
                            disabled={payActionLoading || Boolean(detail.rate_missing)}
                          >
                            {detail.status === "link_expired" ? "Send new link" : "Send payment link"}
                          </Button>
                          {detail.rate_missing && (
                            <span className="text-xs font-semibold text-[#B42332]">Set the rate first</span>
                          )}
                        </>
                      )}
                      {detail.status === "link_sent" && (
                        <>
                          <Button variant="secondary" onClick={() => handleSendPaymentLink(true)} disabled={payActionLoading}>
                            Send new link
                          </Button>
                          {isAdmin && (
                            <Button variant="secondary" onClick={() => setShowMarkPaid((v) => !v)} disabled={payActionLoading}>
                              Mark as paid
                            </Button>
                          )}
                        </>
                      )}
                      {isAdmin && (detail.status === "paid" || detail.status === "released" || detail.status === "active") && (
                        <>
                          {detail.status === "paid" && (
                            <Button onClick={() => setShowReleaseConfirm(true)} disabled={payActionLoading}>
                              Confirm and release to patient app
                            </Button>
                          )}
                          {(detail.status === "released" || detail.status === "active") && (
                            <Button variant="secondary" onClick={handleResendAppLink} disabled={payActionLoading}>
                              Resend app link
                            </Button>
                          )}
                          <Button variant="secondary" onClick={() => setShowRefund((v) => !v)} disabled={payActionLoading}>
                            Refund
                          </Button>
                        </>
                      )}
                    </div>

                    {showReleaseConfirm && detail.status === "paid" && (
                      <div className="rounded-xl border border-[#C9B8FF] bg-[#F3F0FF] p-4 space-y-2.5">
                        <div className="text-xs font-bold text-[#4520B8]">
                          Confirm and release {detail.case_number} to the patient app?
                        </div>
                        <p className="text-xs text-[#1E1636]">
                          This makes the {detail.draft_visits.length} visits firm, unlocks the patient&apos;s plan, routine, and nutrition in the app, and notifies the assigned nurse.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button onClick={handleReleaseToApp} disabled={payActionLoading}>
                            {payActionLoading ? "Releasing..." : "Yes, confirm and release"}
                          </Button>
                          <Button variant="secondary" onClick={() => setShowReleaseConfirm(false)} disabled={payActionLoading}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}

                    {detail.checklist && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {[
                          { label: "Paid", done: detail.checklist.paid },
                          { label: "Account ready", done: detail.checklist.account_ready },
                          { label: "App link sent", done: detail.checklist.app_link_sent },
                          { label: "Patient signed in", done: detail.checklist.patient_signed_in },
                          { label: "Nurse accepted", done: detail.checklist.nurse_accepted },
                        ].map((chk) => (
                          <span
                            key={chk.label}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              chk.done ? "bg-[#E6F4EC] text-[#1B6E3C]" : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {chk.done ? "✓ " : "○ "}
                            {chk.label}
                          </span>
                        ))}
                      </div>
                    )}

                    {(detail.status === "released" || detail.status === "active") && detail.app_link_whatsapp_text && (
                      <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3 space-y-2">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-[#4B5565]">
                          App link WhatsApp message
                        </div>
                        <div className="text-xs text-[#1E1636] break-all">{detail.app_link_whatsapp_text}</div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button
                            variant="secondary"
                            onClick={() => {
                              if (typeof navigator !== "undefined" && navigator.clipboard) {
                                navigator.clipboard.writeText(detail.app_link_whatsapp_text || "");
                                setPayMsg({ ok: true, text: "App link message copied." });
                              }
                            }}
                          >
                            Copy app link text
                          </Button>
                          {detail.app_link_whatsapp_url && (
                            <a
                              href={detail.app_link_whatsapp_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E6F4EC] px-3.5 py-2 text-xs font-semibold text-[#1B6E3C] hover:bg-[#D2ECDD]"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              Send app link on WhatsApp
                            </a>
                          )}
                        </div>
                      </div>
                    )}

                    {showMarkPaid && (
                      <div className="flex flex-col gap-2 rounded-xl border border-[#D8D2EC] bg-[#FAF9FF] p-3 sm:flex-row">
                        <input
                          type="text"
                          value={markPaidReason}
                          onChange={(e) => setMarkPaidReason(e.target.value)}
                          placeholder="Reason for manual mark-as-paid (audit logged)"
                          className="flex-1 rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs"
                        />
                        <Button onClick={handleMarkPaid} disabled={payActionLoading}>
                          Confirm paid
                        </Button>
                      </div>
                    )}

                    {showRefund && (
                      <div className="flex flex-col gap-2 rounded-xl border border-[#F5C2C7] bg-[#FBE9EA] p-3 sm:flex-row">
                        <input
                          type="text"
                          value={refundReason}
                          onChange={(e) => setRefundReason(e.target.value)}
                          placeholder="Refund reason (follows refund policy)"
                          className="flex-1 rounded-lg border border-[#D8D2EC] bg-white px-3 py-1.5 text-xs"
                        />
                        <Button onClick={handleRefund} disabled={payActionLoading}>
                          Confirm refund
                        </Button>
                      </div>
                    )}
                  </Card>
                )}

                <Card className="p-5 sm:p-6 space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#1E1636]">Coordinator notes</h3>
                    <p className="text-xs text-[#4B5565]">Internal callback notes.</p>
                  </div>
                  <textarea
                    rows={3}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Record callback outcome, patient preferences, or follow-up notes..."
                    className="w-full rounded-xl border border-[#D8D2EC] p-3 text-xs text-[#1E1636] placeholder:text-slate-400"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-[#1B6E3C]">{notesNotice || ""}</span>
                    <Button onClick={handleSaveNotes} disabled={savingNotes}>
                      {savingNotes ? "Saving..." : "Save notes"}
                    </Button>
                  </div>
                </Card>
              </>
            )}
          </div>
        </div>
      </div>

      {showHowItWorks && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowHowItWorks(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#E6E0F5] pb-4">
              <div>
                <h2 className="text-lg font-bold text-[#1E1636]">Care Cases Guide</h2>
                <p className="text-xs text-[#4B5565]">
                  How the current workflow runs and how to handle high volume in the future.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHowItWorks(false)}
                className="rounded-lg p-1.5 text-[#4B5565] hover:bg-[#FAF9FF]"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setHowItWorksTab("current")}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold ${
                  howItWorksTab === "current"
                    ? "bg-[#4520B8] text-white"
                    : "border border-[#D8D2EC] bg-[#FAF9FF] text-[#4B5565]"
                }`}
              >
                How It Works (Current Flow)
              </button>
              <button
                type="button"
                onClick={() => setHowItWorksTab("future")}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold ${
                  howItWorksTab === "future"
                    ? "bg-[#4520B8] text-white"
                    : "border border-[#D8D2EC] bg-[#FAF9FF] text-[#4B5565]"
                }`}
              >
                In Future Plan: How to Handle This
              </button>
            </div>

            {howItWorksTab === "current" ? (
              <div className="space-y-3 text-xs text-[#1E1636]">
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">Step 1 · Patient / Family Uploads Document</div>
                  <p className="mt-1 text-[#4B5565]">
                    Patient or family submits full name, phone, email, address, city/area, and discharge summary PDF/photo on the landing page.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">Step 2 · Auto-Fill &amp; Review Care Plan</div>
                  <p className="mt-1 text-[#4B5565]">
                    Click <strong>Auto-Fill from Document</strong> to extract Doctor/Hospital, First 36 Hours, Daily Medicines, Daily Nutrition, and Daily Workout. If handwriting is unclear, zoom the document or call the family, then save.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">Step 3 · Region &amp; Date-Wise Free Nurse Assignment</div>
                  <p className="mt-1 text-[#4B5565]">
                    Pick the service area and start date. The nurse list automatically prioritizes nurses in that city/zone who are free on that date (marked with ✓ Free).
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">Step 4 · Razorpay Payment &amp; Release to App</div>
                  <p className="mt-1 text-[#4B5565]">
                    Send the Razorpay payment link via WhatsApp/Email. Once paid, click <strong>Confirm and send</strong> to activate the Patient &amp; Family accounts and notify the assigned nurse.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">Step 5 · Live Edit or Delete Anytime</div>
                  <p className="mt-1 text-[#4B5565]">
                    Even after release, Admin can update medicines, nutrition, or workout (<strong>Update Live Plan in App</strong>) or remove an active plan (<strong>Delete Plan from Patient App</strong>). Changes sync immediately.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-[#1E1636]">
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">1 · Region-Wise Care Coordinators (Admin Workload)</div>
                  <p className="mt-1 text-[#4B5565]">
                    When daily uploads grow, assign <code>care_coordinator</code> accounts per city/region (e.g., Mumbai West, Pune). Coordinators read summaries and schedule local nurses, while Admin handles final payment &amp; release.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">2 · Location &amp; Nurse Zone Discipline</div>
                  <p className="mt-1 text-[#4B5565]">
                    Keep each nurse&apos;s city, service zones, and leave calendar updated in <strong>Accounts &amp; Profiles</strong> so region-wise free-nurse filtering stays accurate with zero double-bookings.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">3 · Storage Scaling (Cloud Object Storage + Retention)</div>
                  <p className="mt-1 text-[#4B5565]">
                    Move uploaded PDFs/images from local disk to <strong>AWS S3 or Cloudflare R2</strong> so server disk never fills up. Keep the built-in <strong>Document Retention Cleanup</strong> active to auto-purge expired files.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">4 · Server &amp; Database Load Handling</div>
                  <p className="mt-1 text-[#4B5565]">
                    Offload PDF extraction, emails, and push notifications to a <strong>Redis + Background Worker</strong> queue, use <strong>PostgreSQL Connection Pooling (PgBouncer)</strong>, and scale <code>vivoquest-api</code> horizontally behind a Load Balancer.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] p-3.5">
                  <div className="font-bold text-[#4520B8]">5 · Patient Data Security (AI &amp; Files)</div>
                  <p className="mt-1 text-[#4B5565]">
                    Never send unmasked patient PII to free AI APIs. Use <strong>on-server local OCR</strong> or mask name/phone/address before calling a paid Zero-Data-Retention API. Keep all documents behind short-lived signed URLs.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
