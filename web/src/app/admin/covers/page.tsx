"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface HistoryRow {
  id: number;
  visit_id: number;
  from_nurse: number | null;
  to_nurse: number | null;
  reason: string;
  at: string;
}

interface AreaAlertRow {
  id: number;
  visit_id: number;
  nurse_id: number | null;
  nurse_name: string;
  patient_id: number;
  patient_name: string;
  patient_phone: string;
  area: string;
  visit_date: string;
  visit_time: string;
  reason: string;
  cover_needed: boolean;
  at: string;
}

interface CoverRequestRow {
  id: number;
  visit_id: number;
  patient_id: number | null;
  patient_name: string;
  patient_phone: string;
  area: string;
  visit_date: string;
  visit_time: string;
  from_nurse: number;
  from_nurse_name: string;
  to_nurse: number;
  to_nurse_name: string;
  status: string;
  note: string;
  created_at: string;
  expires_at: string | null;
  decided_at: string | null;
  patient_email?: string;
  patient_address?: string;
  visit_kind?: "extra_care" | "regular";
  visit_kind_label?: string;
  care_request_id?: number | null;
  visit_benefit?: string;
  payment_status?: string;
  amount_inr?: number | null;
}

interface VisitRow {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_phone?: string;
  patient_email?: string;
  patient_address?: string;
  area?: string;
  staff_type?: string;
  nurse_id: number | null;
  nurse_name: string;
  visit_date: string;
  visit_time: string;
  status: string;
  cover_needed?: boolean;
  needs_nurse?: boolean;
  latest_alert?: AreaAlertRow | null;
  visit_kind?: "extra_care" | "regular";
  visit_kind_label?: string;
  care_request_id?: number | null;
  visit_benefit?: string;
  payment_status?: string;
  amount_inr?: number | null;
  visit_number?: number;
  visits_in_plan?: number;
  patient_lat?: number | null;
  patient_lng?: number | null;
  nurse_phone?: string;
  nurse_email?: string;
  receipt_number?: string;
  gateway_payment_id?: string;
  unassigned_reason?: string;
}

type TabKey = "needs_cover" | "all_visits" | "nurse_requests" | "covered" | "manual";

const PAGE_SIZE = 6;

function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

function statusTone(st: string): "success" | "warning" | "danger" | "neutral" {
  const s = (st || "").toUpperCase();
  if (s === "ACCEPTED") return "success";
  if (s === "PENDING") return "warning";
  if (s === "DECLINED" || s === "EXPIRED") return "danger";
  return "neutral";
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isoOffsetDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

function startOfWeekSunday(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() - copy.getDay());
  return copy;
}

function getWeekDays(sunday: Date): { iso: string; dayShort: string; dayNum: number; monthShort: string }[] {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + i);
    return {
      iso: toIsoDate(dt),
      dayShort: days[i],
      dayNum: dt.getDate(),
      monthShort: months[dt.getMonth()],
    };
  });
}

function PaginationBar({
  page,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (p: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalPages <= 1) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE8F8] pt-4">
      <div className="text-xs font-medium text-[#667085]">
        Showing <span className="font-bold text-[#17143A]">{start}–{end}</span> of{" "}
        <span className="font-bold text-[#17143A]">{totalItems}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        {Array.from({ length: totalPages }, (_, idx) => idx + 1)
          .filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
          .map((p, idx, arr) => {
            const prev = arr[idx - 1];
            const showDots = prev && p - prev > 1;
            return (
              <span key={p} className="inline-flex items-center gap-1.5">
                {showDots ? <span className="px-1 text-xs text-[#667085]">…</span> : null}
                <button
                  type="button"
                  onClick={() => onPageChange(p)}
                  className={`h-8 min-w-[32px] rounded-xl px-2 text-xs font-bold transition ${
                    p === page
                      ? "bg-[#4520B8] text-white shadow-sm"
                      : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
                  }`}
                >
                  {p}
                </button>
              </span>
            );
          })}
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] disabled:opacity-40"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function AdminCoversPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [needsNurse, setNeedsNurse] = useState<VisitRow[]>([]);
  const [allVisits, setAllVisits] = useState<VisitRow[]>([]);
  const [areaAlerts, setAreaAlerts] = useState<AreaAlertRow[]>([]);
  const [coverRequests, setCoverRequests] = useState<CoverRequestRow[]>([]);
  const [covered, setCovered] = useState<HistoryRow[]>([]);
  const [manual, setManual] = useState<HistoryRow[]>([]);
  const [nurses, setNurses] = useState<{ id: number; full_name: string }[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [tab, setTab] = useState<TabKey>("all_visits");
  const [query, setQuery] = useState("");
  const [staffFilter, setStaffFilter] = useState<"all" | "nursing" | "non_nursing">("all");
  const [areaFilter, setAreaFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [weekStart, setWeekStart] = useState<Date>(() => startOfWeekSunday(new Date()));
  const [selectedDate, setSelectedDate] = useState<string>(() => toIsoDate(new Date()));
  const [infoOpen, setInfoOpen] = useState(false);

  const [overrideVisit, setOverrideVisit] = useState<VisitRow | null>(null);
  const [overrideNurseId, setOverrideNurseId] = useState("");

  const [reschedVisit, setReschedVisit] = useState<VisitRow | null>(null);
  const [reschedDate, setReschedDate] = useState("");
  const [reschedTime, setReschedTime] = useState("10:00 AM");
  const [reschedReason, setReschedReason] = useState("No nurse available in area at scheduled time");

  const [msgVisit, setMsgVisit] = useState<VisitRow | null>(null);
  const [msgText, setMsgText] = useState("");

  const [patientModalOpen, setPatientModalOpen] = useState(false);
  const [patientProfile, setPatientProfile] = useState<any>(null);
  const [patientProfileLoading, setPatientProfileLoading] = useState(false);

  const [nurseModalOpen, setNurseModalOpen] = useState(false);
  const [nurseProfile, setNurseProfile] = useState<any>(null);
  const [nurseProfileLoading, setNurseProfileLoading] = useState(false);

  const [detailVisit, setDetailVisit] = useState<VisitRow | null>(null);

  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadAll = useCallback(async (token: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [repRes, nRes] = await Promise.all([
        fetch(`${API_URL}/admin/replacements`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (repRes.status === 401 || repRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      let repData: any = null;
      let nursesData: any = null;
      if (repRes.ok) {
        repData = await repRes.json();
        setNeedsNurse(repData.needs_nurse || []);
        setAllVisits(repData.all_visits || []);
        setAreaAlerts(repData.area_alerts || []);
        setCoverRequests(repData.cover_requests || []);
        setCovered(repData.covered || []);
        setManual(repData.manually_reassigned || []);
      }
      if (nRes.ok) {
        nursesData = await nRes.json();
        setNurses(nursesData);
      }
      if (repData || nursesData) {
        try {
          sessionStorage.setItem(
            "vq_admin_covers_cache",
            JSON.stringify({ rep: repData, nurses: nursesData }),
          );
        } catch {}
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const session = getAdminSession();
    if (!session) {
      router.replace("/login");
      return;
    }
    setUserName(session.name);
    let hasCached = false;
    try {
      const raw = sessionStorage.getItem("vq_admin_covers_cache");
      if (raw) {
        const cached = JSON.parse(raw);
        if (cached?.rep) {
          setNeedsNurse(cached.rep.needs_nurse || []);
          setAllVisits(cached.rep.all_visits || []);
          setAreaAlerts(cached.rep.area_alerts || []);
          setCoverRequests(cached.rep.cover_requests || []);
          setCovered(cached.rep.covered || []);
          setManual(cached.rep.manually_reassigned || []);
          hasCached = true;
        }
        if (Array.isArray(cached?.nurses)) {
          setNurses(cached.nurses);
        }
        if (hasCached) setLoading(false);
      }
    } catch {}
    loadAll(session.token, hasCached);
    const timer = window.setInterval(() => {
      loadAll(session.token, true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [loadAll, router]);

  useEffect(() => {
    setPage(1);
  }, [tab, query, selectedDate, staffFilter, areaFilter]);

  const nurseMap = useMemo(() => {
    const m: Record<number, string> = {};
    for (const n of nurses) m[n.id] = n.full_name;
    return m;
  }, [nurses]);

  const visitMap = useMemo(() => {
    const m: Record<number, VisitRow> = {};
    for (const v of visits) m[v.id] = v;
    return m;
  }, [visits]);

  const weekDays = useMemo(() => getWeekDays(weekStart), [weekStart]);

  const dateCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (tab === "all_visits") {
      for (const v of allVisits) counts[v.visit_date] = (counts[v.visit_date] || 0) + 1;
    } else if (tab === "needs_cover") {
      for (const v of needsNurse) counts[v.visit_date] = (counts[v.visit_date] || 0) + 1;
    } else if (tab === "nurse_requests") {
      for (const r of coverRequests) counts[r.visit_date] = (counts[r.visit_date] || 0) + 1;
    } else if (tab === "covered") {
      for (const c of covered) {
        const d = visitMap[c.visit_id]?.visit_date;
        if (d) counts[d] = (counts[d] || 0) + 1;
      }
    } else {
      for (const m of manual) {
        const d = visitMap[m.visit_id]?.visit_date;
        if (d) counts[d] = (counts[d] || 0) + 1;
      }
    }
    return counts;
  }, [allVisits, coverRequests, covered, manual, needsNurse, tab, visitMap]);

  const q = query.trim().toLowerCase();

  function renderVisitBox(v: VisitRow) {
    const isUnassigned = !v.nurse_id || v.status === "UNASSIGNED";
    const statusLabel = v.latest_alert
      ? "No Nurse in Area"
      : v.cover_needed
        ? "Cover Needed"
        : isUnassigned
          ? "Nurse Needed"
          : v.status === "CONFIRMED"
            ? "Confirmed"
            : v.status === "COMPLETED"
              ? "Completed"
              : v.status;
    const statusToneVal: "success" | "warning" | "danger" | "neutral" = v.latest_alert || isUnassigned
      ? "danger"
      : v.cover_needed || v.status === "PROPOSED"
        ? "warning"
        : "success";

    return (
      <div
        key={v.id}
        className={`rounded-2xl border-2 p-4 shadow-2xs transition ${
          v.latest_alert
            ? "border-amber-300 bg-amber-50/40"
            : isUnassigned
              ? "border-rose-200 bg-rose-50/20"
              : "border-[#E4DFF5] bg-white"
        }`}
      >
        {/* Top Row: Patient + Visit Type + Status + Payment */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EFEBF9] pb-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => openPatientProfile(v.patient_id)}
              className="cursor-pointer text-base font-extrabold text-[#17143A] underline-offset-2 hover:text-[#4520B8] hover:underline"
              title="Click to view full patient profile"
            >
              {v.patient_name}
            </button>
            <button
              type="button"
              onClick={() => setDetailVisit(v)}
              className="cursor-pointer rounded-full bg-[#F4F0FF] px-2.5 py-0.5 text-xs font-bold text-[#4520B8] hover:bg-[#EAE3FF]"
              title="Click to open visit details"
            >
              Visit #{v.id}
            </button>
            <Badge tone={statusToneVal}>{statusLabel}</Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={v.visit_kind === "extra_care" ? "warning" : "success"}>
              {v.visit_kind_label || (v.care_request_id ? "Extra Care Visit" : "Regular Home Care")}
            </Badge>
            <Badge tone="neutral">
              {(v.staff_type || "nursing") === "non_nursing" ? "Non-Nursing" : "Nursing"}
            </Badge>
            {v.payment_status === "paid" ? (
              <Badge tone="success">
                Paid{v.amount_inr ? ` · ₹${v.amount_inr}` : ""}
              </Badge>
            ) : v.payment_status === "plan_covered" ? (
              <Badge tone="neutral">Included in Plan</Badge>
            ) : v.payment_status ? (
              <Badge tone="warning">
                {v.payment_status.replace(/_/g, " ")}
                {v.amount_inr ? ` · ₹${v.amount_inr}` : ""}
              </Badge>
            ) : null}
          </div>
        </div>

        {/* 4-Box Themed Info Grid */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="overflow-hidden rounded-xl border border-indigo-200 bg-indigo-50/30">
            <div className="flex items-center gap-1.5 bg-indigo-100/90 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-indigo-950">
              <Calendar className="h-3.5 w-3.5 text-indigo-700" />
              <span>Date &amp; Time</span>
            </div>
            <div className="p-2.5">
              <div className="text-sm font-extrabold text-[#17143A]">{v.visit_date}</div>
              <div className="text-xs font-bold text-indigo-700">{v.visit_time}</div>
            </div>
          </div>

          <div
            className={`overflow-hidden rounded-xl border ${
              v.nurse_id ? "border-emerald-200 bg-emerald-50/30" : "border-rose-200 bg-rose-50/40"
            }`}
          >
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide ${
                v.nurse_id ? "bg-emerald-100/90 text-emerald-950" : "bg-rose-100 text-rose-950"
              }`}
            >
              <UserCheck className={`h-3.5 w-3.5 ${v.nurse_id ? "text-emerald-700" : "text-rose-700"}`} />
              <span>Assigned Nurse</span>
            </div>
            <div className="p-2.5">
              {v.nurse_id ? (
                <button
                  type="button"
                  onClick={() => openNurseProfile(v.nurse_id)}
                  className="cursor-pointer text-left text-sm font-extrabold text-emerald-900 underline-offset-2 hover:text-[#4520B8] hover:underline"
                  title="Click to view nurse profile"
                >
                  {v.nurse_name || `Nurse #${v.nurse_id}`}
                </button>
              ) : (
                <div className="text-sm font-extrabold text-rose-700">Not Assigned Yet</div>
              )}
              {v.patient_phone ? (
                <div>
                  <a
                    href={`tel:${v.patient_phone}`}
                    className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-[#475467] hover:text-[#4520B8]"
                  >
                    <Phone className="h-3 w-3" />
                    {v.patient_phone}
                  </a>
                </div>
              ) : null}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#D7CCF7] bg-[#F7F4FF]">
            <div className="flex items-center gap-1.5 bg-[#EAE2FF] px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-[#3A1A9C]">
              <MapPin className="h-3.5 w-3.5 text-[#4520B8]" />
              <span>Location / Address</span>
            </div>
            <div className="p-2.5 text-sm font-bold leading-snug text-[#17143A]">
              {v.patient_address || v.area || "Address not on file"}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-sky-200 bg-sky-50/30">
            <div className="flex items-center gap-1.5 bg-sky-100/90 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-sky-950">
              <Info className="h-3.5 w-3.5 text-sky-700" />
              <span>Care / Visit Benefit</span>
            </div>
            <div className="p-2.5 text-xs font-semibold leading-relaxed text-[#17143A]">
              {v.visit_benefit || "Standard home care visit"}
            </div>
          </div>
        </div>

        {v.latest_alert ? (
          <div className="mt-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
            <button
              type="button"
              onClick={() => openNurseProfile(v.latest_alert?.nurse_id)}
              className="cursor-pointer font-bold text-[#4520B8] hover:underline"
            >
              {v.latest_alert.nurse_name || "Nurse"}
            </button>{" "}
            <span className="font-bold">alert:</span> {v.latest_alert.reason}
          </div>
        ) : null}

        {/* Clear Clickable Action Buttons */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#EFEBF9] pt-2.5">
          <button
            type="button"
            onClick={() => openAssignModal(v)}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#4520B8] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#371896]"
          >
            <UserPlus className="h-3.5 w-3.5 shrink-0" />
            <span>{v.nurse_id ? "Change Nurse" : "Assign Nurse"}</span>
          </button>
          <button
            type="button"
            onClick={() => setDetailVisit(v)}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D7CCF7] bg-[#F4F0FF] px-4 py-2 text-xs font-bold text-[#4520B8] transition hover:bg-[#EAE3FF]"
          >
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>View Full Details</span>
          </button>
          <button
            type="button"
            onClick={() => openRescheduleModal(v)}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-bold text-[#344054] transition hover:bg-[#F9FAFB]"
          >
            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
            <span>Reschedule</span>
          </button>
          <button
            type="button"
            onClick={() => openMessageModal(v)}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0" />
            <span>Call / Message Patient</span>
          </button>
        </div>
      </div>
    );
  }

  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const v of [...allVisits, ...needsNurse]) {
      const a = (v.area || "").trim();
      if (a) set.add(a);
    }
    return Array.from(set).sort();
  }, [allVisits, needsNurse]);

  const filteredAllVisits = useMemo(() => {
    return allVisits.filter((v) => {
      if (selectedDate && v.visit_date !== selectedDate) return false;
      if (staffFilter !== "all" && (v.staff_type || "nursing") !== staffFilter) return false;
      if (areaFilter !== "all" && (v.area || "").trim().toLowerCase() !== areaFilter.toLowerCase()) return false;
      if (!q) return true;
      return `${v.id} ${v.patient_name} ${v.nurse_name} ${v.area || ""} ${v.patient_address || ""} ${v.visit_date} ${v.status}`.toLowerCase().includes(q);
    });
  }, [allVisits, areaFilter, q, selectedDate, staffFilter]);

  const filteredNeeds = useMemo(() => {
    return needsNurse.filter((v) => {
      if (selectedDate && v.visit_date !== selectedDate) return false;
      if (staffFilter !== "all" && (v.staff_type || "nursing") !== staffFilter) return false;
      if (areaFilter !== "all" && (v.area || "").trim().toLowerCase() !== areaFilter.toLowerCase()) return false;
      if (!q) return true;
      return `${v.id} ${v.patient_name} ${v.nurse_name} ${v.area || ""} ${v.visit_date}`.toLowerCase().includes(q);
    });
  }, [areaFilter, needsNurse, q, selectedDate, staffFilter]);

  const filteredRequests = useMemo(() => {
    return coverRequests.filter((r) => {
      if (selectedDate && r.visit_date !== selectedDate) return false;
      if (!q) return true;
      return `${r.visit_id} ${r.patient_name} ${r.from_nurse_name} ${r.to_nurse_name} ${r.area} ${r.status} ${r.note}`
        .toLowerCase()
        .includes(q);
    });
  }, [coverRequests, q, selectedDate]);

  const filteredCovered = useMemo(() => {
    return covered.filter((c) => {
      const v = visitMap[c.visit_id];
      if (selectedDate && v?.visit_date !== selectedDate) return false;
      if (!q) return true;
      const fn = c.from_nurse ? nurseMap[c.from_nurse] || "" : "";
      const tn = c.to_nurse ? nurseMap[c.to_nurse] || "" : "";
      return `${c.visit_id} ${v?.patient_name || ""} ${fn} ${tn} ${c.reason}`.toLowerCase().includes(q);
    });
  }, [covered, nurseMap, q, selectedDate, visitMap]);

  const filteredManual = useMemo(() => {
    return manual.filter((m) => {
      const v = visitMap[m.visit_id];
      if (selectedDate && v?.visit_date !== selectedDate) return false;
      if (!q) return true;
      const fn = m.from_nurse ? nurseMap[m.from_nurse] || "" : "";
      const tn = m.to_nurse ? nurseMap[m.to_nurse] || "" : "";
      return `${m.visit_id} ${fn} ${tn} ${m.reason}`.toLowerCase().includes(q);
    });
  }, [manual, nurseMap, q, selectedDate, visitMap]);

  const pagedNeeds = useMemo(
    () => filteredNeeds.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredNeeds, page]
  );
  const pagedRequests = useMemo(
    () => filteredRequests.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredRequests, page]
  );
  const pagedCovered = useMemo(
    () => filteredCovered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredCovered, page]
  );
  const pagedManual = useMemo(
    () => filteredManual.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredManual, page]
  );

  const pendingReqCount = useMemo(
    () => coverRequests.filter((r) => r.status === "PENDING").length,
    [coverRequests]
  );

  async function handleOverrideAssign() {
    if (!overrideVisit || !overrideNurseId || busy) return;
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${overrideVisit.id}/assign-nurse`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ nurse_id: Number(overrideNurseId), reason: "Admin cover override" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = typeof data?.detail === "object" ? data.detail.message : data?.detail;
        setToast({ open: true, msg: msg || "Could not override cover.", tone: "error" });
        return;
      }
      setToast({
        open: true,
        msg: `Visit #${overrideVisit.id} reassigned. Daily schedule updated automatically.`,
        tone: "success",
      });
      setOverrideVisit(null);
      await loadAll(session.token);
    } finally {
      setBusy(false);
    }
  }

  async function handleReschedule() {
    if (!reschedVisit || !reschedDate || busy) return;
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${reschedVisit.id}/reschedule`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          visit_date: reschedDate,
          visit_time: reschedTime,
          reason: reschedReason,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: data?.detail || "Could not reschedule visit.", tone: "error" });
        return;
      }
      setToast({
        open: true,
        msg: `Visit #${reschedVisit.id} rescheduled to ${reschedDate} ${reschedTime}. Patient notified.`,
        tone: "success",
      });
      setReschedVisit(null);
      await loadAll(session.token);
    } finally {
      setBusy(false);
    }
  }

  async function handleSendMessage() {
    if (!msgVisit || !msgText.trim() || busy) return;
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${msgVisit.id}/message-patient`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: msgText.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: data?.detail || "Could not send message.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Message sent to ${msgVisit.patient_name} (Support Chat).`, tone: "success" });
      setMsgVisit(null);
      setMsgText("");
    } finally {
      setBusy(false);
    }
  }

  function openAssignModal(v: VisitRow) {
    setOverrideVisit(v);
    setOverrideNurseId(nurses[0] ? String(nurses[0].id) : "");
  }

  function openRescheduleModal(v: VisitRow) {
    setReschedVisit(v);
    setReschedDate(v.visit_date || isoOffsetDays(1));
    setReschedTime(v.visit_time || "10:00 AM");
    setReschedReason("No nurse available in area at scheduled time");
  }

  function openMessageModal(v: VisitRow) {
    setMsgVisit(v);
    setMsgText(
      `Hello ${v.patient_name}, no nurse is available for your visit on ${v.visit_date} at ${v.visit_time}. We can move your visit to today/tomorrow or assign a replacement nurse. Please call us if urgent.`
    );
  }

  async function openPatientProfile(patientId: number | null | undefined) {
    if (!patientId) return;
    const session = getAdminSession();
    if (!session) return;
    setPatientModalOpen(true);
    setPatientProfile(null);
    setPatientProfileLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/patients/${patientId}`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.ok) {
        setPatientProfile(await res.json());
      } else {
        setToast({ open: true, msg: "Could not load patient profile.", tone: "error" });
        setPatientModalOpen(false);
      }
    } finally {
      setPatientProfileLoading(false);
    }
  }

  async function openNurseProfile(nurseId: number | null | undefined) {
    if (!nurseId) return;
    const session = getAdminSession();
    if (!session) return;
    setNurseModalOpen(true);
    setNurseProfile(null);
    setNurseProfileLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/nurses/${nurseId}/profile`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.ok) {
        setNurseProfile(await res.json());
      } else {
        setToast({ open: true, msg: "Could not load nurse profile.", tone: "error" });
        setNurseModalOpen(false);
      }
    } finally {
      setNurseProfileLoading(false);
    }
  }

  const weekRangeLabel = `${weekDays[0].dayNum} ${weekDays[0].monthShort} – ${weekDays[6].dayNum} ${weekDays[6].monthShort}`;

  return (
    <AppShell
      role="admin"
      userName={userName}
      title="Cover Requests & Assignments"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      {/* Clean Top Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-[#4520B8]">MONITOR</div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#17143A]">Cover requests</h1>
          <p className="mt-1 text-sm text-[#667085]">
            Manage nurse-to-nurse visit covers, area alerts, and single-visit reassignments — daily schedules update automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-[#DDD6F3] bg-white px-4 py-2.5 text-sm font-semibold text-[#4520B8] shadow-sm transition hover:bg-[#FAF8FF]"
          >
            <Info className="h-4 w-4 shrink-0" />
            <span>How it works</span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/admin/visits?day_tab=needs_attention")}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-[#4520B8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
          >
            <Calendar className="h-4 w-4 shrink-0" />
            <span>Open Discharge Visits</span>
          </button>
        </div>
      </div>

      <div className="space-y-5">
        {/* 4 Refined KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Needs Cover / Nurse</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F4F0FF] text-[#4520B8]">
                <UserPlus className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-[#17143A]">{needsNurse.length}</span>
              <Badge tone={needsNurse.length > 0 ? "warning" : "success"}>
                {needsNurse.length > 0 ? "Action needed" : "All clear"}
              </Badge>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Area Alerts (No Nurse)</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <AlertTriangle className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-[#17143A]">{areaAlerts.length}</span>
              <Badge tone={areaAlerts.length > 0 ? "danger" : "neutral"}>
                {areaAlerts.length > 0 ? "Escalated" : "None"}
              </Badge>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Nurse-to-Nurse Transfers</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F4F0FF] text-[#4520B8]">
                <RefreshCw className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-[#17143A]">{coverRequests.length}</span>
              <Badge tone={pendingReqCount > 0 ? "warning" : "neutral"}>{pendingReqCount} pending</Badge>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Covered & Reassigned</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <UserCheck className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-[#17143A]">{covered.length + manual.length}</span>
              <Badge tone="success">24h auto-return</Badge>
            </div>
          </div>
        </div>

        {/* Weekly 7-Day Schedule Strip (Sun - Sat) */}
        <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#4520B8]" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#17143A]">
                Week Schedule · {weekRangeLabel}
              </span>
              {selectedDate ? (
                <button
                  type="button"
                  onClick={() => setSelectedDate("")}
                  className="rounded-full bg-[#F4F0FF] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8] hover:bg-[#E8E0FF]"
                >
                  Showing {selectedDate} · Clear
                </button>
              ) : (
                <span className="text-xs text-[#667085]">Click any day to filter visits</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const prev = new Date(weekStart);
                  prev.setDate(prev.getDate() - 7);
                  setWeekStart(prev);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev Week
              </button>
              <button
                type="button"
                onClick={() => {
                  setWeekStart(startOfWeekSunday(new Date()));
                  setSelectedDate("");
                }}
                className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-1.5 text-xs font-bold text-[#4520B8] hover:bg-[#F0EBFF]"
              >
                All Dates
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = new Date(weekStart);
                  next.setDate(next.getDate() + 7);
                  setWeekStart(next);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF]"
              >
                Next Week
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2">
            {weekDays.map((d) => {
              const cnt = dateCounts[d.iso] || 0;
              const active = selectedDate === d.iso;
              const isToday = d.iso === toIsoDate(new Date());
              return (
                <button
                  key={d.iso}
                  type="button"
                  onClick={() => setSelectedDate(active ? "" : d.iso)}
                  className={`flex flex-col items-center rounded-xl border px-2 py-2.5 text-center transition ${
                    active
                      ? "border-[#4520B8] bg-[#4520B8] text-white shadow-sm"
                      : isToday
                        ? "border-[#C9B8F5] bg-[#FAF8FF] text-[#17143A] hover:border-[#4520B8]"
                        : "border-[#E4DFF5] bg-white text-[#17143A] hover:bg-[#FAF8FF]"
                  }`}
                >
                  <span className={`text-[11px] font-semibold ${active ? "text-white/80" : "text-[#667085]"}`}>
                    {d.dayShort}
                  </span>
                  <span className="mt-0.5 text-sm font-extrabold">{d.dayNum}</span>
                  <span
                    className={`mt-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active
                        ? "bg-white/20 text-white"
                        : cnt > 0
                          ? "bg-[#F4F0FF] text-[#4520B8]"
                          : "bg-slate-100 text-slate-400"
                    }`}
                  >
                    {cnt} {cnt === 1 ? "visit" : "visits"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Area Escalation Banner */}
        {areaAlerts.length > 0 ? (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
              <div className="flex-1">
                <div className="text-sm font-bold text-amber-950">
                  {areaAlerts.length} {areaAlerts.length === 1 ? "visit has" : "visits have"} a “No nurse available in area” alert
                </div>
                <p className="text-xs text-amber-900 mt-0.5">
                  A nurse could not attend and no replacement was available in that area. Assign another nurse, reschedule to today/tomorrow, or call/message the patient below.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {/* Tabs + Filters + Search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { key: "all_visits", label: `All Visits (${filteredAllVisits.length})` },
                { key: "needs_cover", label: `Needs Cover & Alerts (${filteredNeeds.length})` },
                { key: "nurse_requests", label: `Nurse-to-Nurse Requests (${filteredRequests.length})` },
                { key: "covered", label: `Covered (${filteredCovered.length})` },
                { key: "manual", label: `Admin Reassigned (${filteredManual.length})` },
              ] as { key: TabKey; label: string }[]
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                  tab === t.key
                    ? "bg-[#4520B8] text-white shadow-sm"
                    : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value as "all" | "nursing" | "non_nursing")}
              aria-label="Filter by staff type"
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] focus:border-[#4520B8] focus:outline-none"
            >
              <option value="all">Staff: All</option>
              <option value="nursing">Nursing</option>
              <option value="non_nursing">Non-Nursing</option>
            </select>
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              aria-label="Filter by region"
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] focus:border-[#4520B8] focus:outline-none"
            >
              <option value="all">Region: All</option>
              {areaOptions.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search patient, nurse, area, visit #..."
                className="w-full rounded-xl border border-[#E4DFF5] bg-white py-2 pl-9 pr-3 text-sm text-[#17143A] placeholder:text-[#98A2B3] focus:border-[#4520B8] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Tab 1: Needs Cover & Alerts */}
        {tab === "needs_cover" ? (
          <Card title="Visits Needing Cover or Admin Action">
            {loading ? (
              <Skeleton className="h-28 w-full" />
            ) : pagedNeeds.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6 text-emerald-600" />}
                title={selectedDate ? `No visits needing cover on ${selectedDate}` : "No visits waiting for cover"}
                description={
                  selectedDate
                    ? "Click 'All Visits' above to see all confirmed & scheduled visits for this date, or select another day."
                    : "All visits are assigned. Any nurse cover request or area alert will appear here automatically."
                }
                action={
                  selectedDate ? (
                    <Button variant="secondary" onClick={() => setTab("all_visits")}>
                      View All Visits ({allVisits.filter((v) => v.visit_date === selectedDate).length}) on {selectedDate}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <div className="space-y-4">
                  {pagedNeeds.map((v) => renderVisitBox(v))}
                </div>
                <PaginationBar
                  page={page}
                  totalItems={filteredNeeds.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPage}
                />
              </>
            )}
          </Card>
        ) : null}

        {/* Tab: All Visits (Confirmed, Proposed, Unassigned, Extra Care) */}
        {tab === "all_visits" ? (
          <Card title={selectedDate ? `All Scheduled Visits on ${selectedDate}` : "All Scheduled Visits"}>
            {loading ? (
              <Skeleton className="h-28 w-full" />
            ) : filteredAllVisits.length === 0 ? (
              <EmptyState
                icon={<Calendar className="h-6 w-6 text-[#4520B8]" />}
                title={selectedDate ? `No scheduled visits on ${selectedDate}` : "No scheduled visits found"}
                description="Try selecting another date in the Week Schedule or clearing the search filter."
              />
            ) : (
              <>
                <div className="space-y-4">
                  {filteredAllVisits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((v) => renderVisitBox(v))}
                </div>
                <PaginationBar
                  page={page}
                  totalItems={filteredAllVisits.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPage}
                />
              </>
            )}
          </Card>
        ) : null}

        {/* Tab 2: Nurse-to-Nurse Cover Requests */}
        {tab === "nurse_requests" ? (
          <Card title="Nurse-to-Nurse Cover & Exchange Requests">
            {loading ? (
              <Skeleton className="h-28 w-full" />
            ) : pagedRequests.length === 0 ? (
              <EmptyState
                icon={<RefreshCw className="h-6 w-6 text-[#4520B8]" />}
                title="No nurse-to-nurse requests found"
                description="When a nurse requests another nurse to cover their visit, the transfer status appears here."
              />
            ) : (
              <>
                <div className="space-y-3">
                  {pagedRequests.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E3F7] bg-white p-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={statusTone(r.status)}>{r.status}</Badge>
                          <span className="text-sm font-bold text-[#17143A]">
                            Visit #{r.visit_id} ·{" "}
                            <button
                              type="button"
                              onClick={() => openPatientProfile(r.patient_id)}
                              className="text-[#4520B8] underline-offset-2 hover:underline"
                            >
                              {r.patient_name || `Patient #${r.patient_id}`}
                            </button>
                          </span>
                          <span className="text-xs text-[#667085]">
                            ({r.visit_date} · {r.visit_time} · {r.area})
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#17143A]">
                          <button
                            type="button"
                            onClick={() => openNurseProfile(r.from_nurse)}
                            className="text-[#4520B8] underline-offset-2 hover:underline"
                          >
                            {r.from_nurse_name}
                          </button>
                          <ArrowRight className="h-3.5 w-3.5 text-[#4520B8]" />
                          <button
                            type="button"
                            onClick={() => openNurseProfile(r.to_nurse)}
                            className="text-[#4520B8] underline-offset-2 hover:underline"
                          >
                            {r.to_nurse_name}
                          </button>
                          {r.note ? <span className="font-normal text-[#667085]">· Note: “{r.note}”</span> : null}
                        </div>
                        <div className="text-[11px] text-[#667085]">
                          Requested: {fmtDateTime(r.created_at)}
                          {r.decided_at ? ` · Updated: ${fmtDateTime(r.decided_at)}` : ""}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <PaginationBar
                  page={page}
                  totalItems={filteredRequests.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPage}
                />
              </>
            )}
          </Card>
        ) : null}

        {/* Tab 3: Covered (Schedule Updated) */}
        {tab === "covered" ? (
          <Card title="Accepted Covers (Daily Schedule Automatically Updated)">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : pagedCovered.length === 0 ? (
              <EmptyState
                icon={<UserCheck className="h-6 w-6 text-[#4520B8]" />}
                title="No accepted covers found"
                description="When a nurse accepts a cover request, the visit moves to their daily schedule for that visit and future visits return to the main nurse."
              />
            ) : (
              <>
                <div className="space-y-2.5">
                  {pagedCovered.map((c) => {
                    const v = visitMap[c.visit_id];
                    return (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFF5] bg-white p-3.5"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="success">COVERED · SCHEDULE UPDATED</Badge>
                            <span className="text-sm font-bold text-[#17143A]">
                              Visit #{c.visit_id}{" "}
                              {v ? (
                                <>
                                  ·{" "}
                                  <button
                                    type="button"
                                    onClick={() => openPatientProfile(v.patient_id)}
                                    className="text-[#4520B8] underline-offset-2 hover:underline"
                                  >
                                    {v.patient_name}
                                  </button>{" "}
                                  ({v.visit_date} {v.visit_time})
                                </>
                              ) : (
                                ""
                              )}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-[#4A4668]">
                            {c.from_nurse ? (
                              <button
                                type="button"
                                onClick={() => openNurseProfile(c.from_nurse)}
                                className="font-semibold text-[#4520B8] hover:underline"
                              >
                                {nurseMap[c.from_nurse] || `Nurse #${c.from_nurse}`}
                              </button>
                            ) : (
                              <span>—</span>
                            )}
                            <ArrowRight className="h-3.5 w-3.5 text-[#4520B8]" />
                            {c.to_nurse ? (
                              <button
                                type="button"
                                onClick={() => openNurseProfile(c.to_nurse)}
                                className="font-semibold text-emerald-700 hover:underline"
                              >
                                {nurseMap[c.to_nurse] || `Nurse #${c.to_nurse}`}
                              </button>
                            ) : (
                              <span>—</span>
                            )}
                            <span className="text-[#667085]">· {c.reason} · {fmtDateTime(c.at)}</span>
                          </div>
                        </div>
                        {v ? (
                          <Button size="sm" variant="secondary" onClick={() => openAssignModal(v)}>
                            Override
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <PaginationBar
                  page={page}
                  totalItems={filteredCovered.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPage}
                />
              </>
            )}
          </Card>
        ) : null}

        {/* Tab 4: Admin Reassigned */}
        {tab === "manual" ? (
          <Card title="Admin Single-Visit Overrides">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : pagedManual.length === 0 ? (
              <EmptyState
                icon={<UserPlus className="h-6 w-6 text-[#4520B8]" />}
                title="No manual overrides found"
                description="Single-visit nurse assignments made by Admin appear here."
              />
            ) : (
              <>
                <div className="space-y-2.5">
                  {pagedManual.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4DFF5] bg-white p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="neutral">ADMIN OVERRIDE</Badge>
                        <span className="font-bold text-[#17143A]">Visit #{m.visit_id}</span>
                        <span>
                          {m.from_nurse ? (
                            <button
                              type="button"
                              onClick={() => openNurseProfile(m.from_nurse)}
                              className="font-semibold text-[#4520B8] hover:underline"
                            >
                              {nurseMap[m.from_nurse] || `Nurse #${m.from_nurse}`}
                            </button>
                          ) : (
                            "Unassigned"
                          )}{" "}
                          →{" "}
                          {m.to_nurse ? (
                            <button
                              type="button"
                              onClick={() => openNurseProfile(m.to_nurse)}
                              className="font-bold text-[#4520B8] hover:underline"
                            >
                              {nurseMap[m.to_nurse] || `Nurse #${m.to_nurse}`}
                            </button>
                          ) : (
                            "—"
                          )}
                        </span>
                        <span className="text-[#667085]">({m.reason})</span>
                      </div>
                      <span className="text-[#667085]">{fmtDateTime(m.at)}</span>
                    </div>
                  ))}
                </div>
                <PaginationBar
                  page={page}
                  totalItems={filteredManual.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPage}
                />
              </>
            )}
          </Card>
        ) : null}
      </div>

      {/* Modal 1: How This Page Works */}
      <Modal open={infoOpen} onClose={() => setInfoOpen(false)} title="How Cover Requests Work">
        <div className="space-y-3 text-sm text-[#17143A]">
          <div className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3">
            <div className="font-bold text-[#4520B8]">1. Nurse cannot attend a visit</div>
            <p className="text-xs text-[#4A4668] mt-1">
              If a nurse has a personal or schedule issue, they request another eligible nurse to cover that single visit — or send a <strong>“No nurse in area”</strong> alert directly to Admin.
            </p>
          </div>
          <div className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3">
            <div className="font-bold text-[#4520B8]">2. Daily schedule updates &amp; 24-hour return</div>
            <p className="text-xs text-[#4A4668] mt-1">
              When another nurse accepts, that single visit’s nurse changes automatically on the Daily Schedule &amp; Visits page. After the covered visit completes (within 24 hours), the patient’s future visits automatically stay with / return to the first (main) nurse.
            </p>
          </div>
          <div className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3">
            <div className="font-bold text-[#4520B8]">3. Uncovered visits &amp; area alerts come here</div>
            <p className="text-xs text-[#4A4668] mt-1">
              If no nurse is available in that area, or the request is declined/expired, the visit appears in <strong>Needs Cover &amp; Alerts</strong>. Use the 7-day week strip (Sun–Sat) to view any day’s schedule.
            </p>
          </div>
          <div className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3">
            <div className="font-bold text-[#4520B8]">4. Admin resolves in one click</div>
            <p className="text-xs text-[#4A4668] mt-1">
              You can <strong>Assign Nurse</strong> for that single visit, <strong>Reschedule</strong> to today or tomorrow, or <strong>Call / Message the Patient</strong> (goes directly to their app Support Chat).
            </p>
          </div>
          <div className="flex justify-end pt-2">
            <Button onClick={() => setInfoOpen(false)}>Got it</Button>
          </div>
        </div>
      </Modal>

      {/* Modal 2: Assign / Override Single Visit */}
      <Modal
        open={overrideVisit !== null}
        onClose={() => !busy && setOverrideVisit(null)}
        title={overrideVisit ? `Assign / Override Visit #${overrideVisit.id}` : "Override"}
      >
        <div className="space-y-3">
          {overrideVisit ? (
            <p className="text-xs text-[#667085]">
              Patient: <strong>{overrideVisit.patient_name}</strong> · {overrideVisit.visit_date} {overrideVisit.visit_time}. Only this single visit will be updated on the daily schedule; future visits remain with the main nurse.
            </p>
          ) : null}
          <Select
            label="Select Nurse"
            value={overrideNurseId}
            onChange={(e) => setOverrideNurseId(e.target.value)}
            options={nurses.map((n) => ({ value: String(n.id), label: n.full_name }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => setOverrideVisit(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !overrideNurseId} onClick={handleOverrideAssign}>
              {busy ? "Assigning..." : "Assign for this visit only"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal 3: Reschedule Visit */}
      <Modal
        open={reschedVisit !== null}
        onClose={() => !busy && setReschedVisit(null)}
        title={reschedVisit ? `Reschedule Visit #${reschedVisit.id}` : "Reschedule"}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setReschedDate(isoOffsetDays(0))}>
              Today ({isoOffsetDays(0)})
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setReschedDate(isoOffsetDays(1))}>
              Tomorrow ({isoOffsetDays(1)})
            </Button>
          </div>
          <Input
            label="New Date (YYYY-MM-DD)"
            type="date"
            value={reschedDate}
            onChange={(e) => setReschedDate(e.target.value)}
          />
          <Input
            label="New Time"
            value={reschedTime}
            onChange={(e) => setReschedTime(e.target.value)}
            placeholder="e.g. 10:00 AM"
          />
          <Input
            label="Reason (sent to patient)"
            value={reschedReason}
            onChange={(e) => setReschedReason(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => setReschedVisit(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !reschedDate} onClick={handleReschedule}>
              {busy ? "Saving..." : "Reschedule & Notify Patient"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal 4: Call / Message Patient */}
      <Modal
        open={msgVisit !== null}
        onClose={() => !busy && setMsgVisit(null)}
        title={msgVisit ? `Contact ${msgVisit.patient_name}` : "Contact Patient"}
      >
        <div className="space-y-3">
          {msgVisit?.patient_phone ? (
            <div className="flex items-center justify-between rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3">
              <div>
                <div className="text-xs text-[#667085]">Patient Phone</div>
                <div className="text-sm font-bold text-[#17143A]">{msgVisit.patient_phone}</div>
              </div>
              <a
                href={`tel:${msgVisit.patient_phone}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#4520B8] px-3 py-2 text-xs font-bold text-white hover:opacity-95"
              >
                <Phone className="h-3.5 w-3.5" />
                Call Now
              </a>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-1.5">
            {[
              "No nurse available at this time — can we move your visit to today or tomorrow?",
              "We are transferring your visit to another nurse and will confirm shortly.",
              "Urgent schedule update for your visit — please call us back.",
            ].map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => setMsgText(tpl)}
                className="rounded-full border border-[#E4DFF5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4520B8] hover:bg-[#FAF8FF]"
              >
                {tpl.slice(0, 38)}…
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#4A4668]">
              Support Chat message to patient &amp; family
            </label>
            <textarea
              rows={4}
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              className="w-full rounded-xl border border-[#E4DFF5] p-3 text-sm text-[#17143A] focus:border-[#4520B8] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => setMsgVisit(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !msgText.trim()} onClick={handleSendMessage}>
              {busy ? "Sending..." : "Send Message"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal 5: Patient Full Profile */}
      <Modal
        open={patientModalOpen}
        onClose={() => setPatientModalOpen(false)}
        title={patientProfile ? `Patient Profile · ${patientProfile.name || `#${patientProfile.id}`}` : "Patient Profile"}
      >
        {patientProfileLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : patientProfile ? (
          <div className="space-y-3 text-sm text-[#17143A]">
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3 sm:grid-cols-2">
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Full Name</div>
                <div className="font-bold">{patientProfile.name || `Patient #${patientProfile.id}`}</div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Phone</div>
                {patientProfile.phone ? (
                  <a href={`tel:${patientProfile.phone}`} className="inline-flex items-center gap-1 font-bold text-[#4520B8] hover:underline">
                    <Phone className="h-3.5 w-3.5" />
                    {patientProfile.phone}
                  </a>
                ) : (
                  <span className="text-[#667085]">—</span>
                )}
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Email</div>
                <div className="text-xs font-medium">{patientProfile.patient_user_email || "—"}</div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Gender / YOB</div>
                <div className="text-xs font-medium">
                  {patientProfile.sex || "—"} {patientProfile.year_of_birth ? `· ${patientProfile.year_of_birth}` : ""}
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[11px] font-semibold uppercase text-[#667085]">City / Service Zone / Address</div>
                <div className="text-xs font-medium">
                  {[patientProfile.service_zone, patientProfile.city, patientProfile.state].filter(Boolean).join(", ") || "—"}
                  {patientProfile.address ? ` — ${patientProfile.address}` : ""}
                </div>
              </div>
              {patientProfile.location ? (
                <div className="sm:col-span-2">
                  <div className="text-[11px] font-semibold uppercase text-[#667085]">Pinned Location</div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span>{patientProfile.location.label || `${patientProfile.location.home_lat}, ${patientProfile.location.home_lng}`}</span>
                    <a
                      href={`https://maps.google.com/?q=${patientProfile.location.home_lat},${patientProfile.location.home_lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-[#4520B8] hover:underline"
                    >
                      Open in Maps
                    </a>
                  </div>
                </div>
              ) : null}
              {(patientProfile.emergency_contact_name || patientProfile.emergency_contact_phone) ? (
                <div className="sm:col-span-2">
                  <div className="text-[11px] font-semibold uppercase text-[#667085]">Emergency Contact</div>
                  <div className="text-xs">
                    {patientProfile.emergency_contact_name || "Contact"}{" "}
                    {patientProfile.emergency_contact_relation ? `(${patientProfile.emergency_contact_relation})` : ""} ·{" "}
                    {patientProfile.emergency_contact_phone || "—"}
                  </div>
                </div>
              ) : null}
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Assigned Main Nurse</div>
                <div className="text-xs font-semibold">
                  {patientProfile.assigned_nurse_id
                    ? nurseMap[patientProfile.assigned_nurse_id] || `Nurse #${patientProfile.assigned_nurse_id}`
                    : "Unassigned"}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Total Visits</div>
                <div className="text-xs font-bold">{patientProfile.visit_count ?? 0}</div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={() => setPatientModalOpen(false)}>Close</Button>
              <Button onClick={() => router.push(`/admin/patients/${patientProfile.id}`)}>Open Full Patient Page</Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Modal 6: Nurse Full Profile */}
      <Modal
        open={nurseModalOpen}
        onClose={() => setNurseModalOpen(false)}
        title={nurseProfile ? `Nurse Profile · ${nurseProfile.full_name}` : "Nurse Profile"}
      >
        {nurseProfileLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : nurseProfile ? (
          <div className="space-y-3 text-sm text-[#17143A]">
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3 sm:grid-cols-2">
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Full Name</div>
                <div className="font-bold">{nurseProfile.full_name}</div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Work Phone</div>
                {nurseProfile.work_phone || nurseProfile.phone ? (
                  <a
                    href={`tel:${nurseProfile.work_phone || nurseProfile.phone}`}
                    className="inline-flex items-center gap-1 font-bold text-[#4520B8] hover:underline"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    {nurseProfile.work_phone || nurseProfile.phone}
                  </a>
                ) : (
                  <span className="text-[#667085]">—</span>
                )}
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Email</div>
                <div className="text-xs font-medium">{nurseProfile.email || "—"}</div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Staff Type / Verification</div>
                <div className="text-xs font-semibold">
                  {nurseProfile.staff_type || "nursing"} · {nurseProfile.id_verification_status || "UNVERIFIED"}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">City &amp; Service Zones</div>
                <div className="text-xs font-medium">
                  {nurseProfile.city || "—"}
                  {Array.isArray(nurseProfile.service_zones) && nurseProfile.service_zones.length > 0
                    ? ` (${nurseProfile.service_zones.join(", ")})`
                    : ""}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Gender / Max Visits</div>
                <div className="text-xs font-medium">
                  {nurseProfile.gender || "—"} · {nurseProfile.max_visits_per_day ?? 6}/day
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Home Address / Location</div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span>{nurseProfile.home_address || "—"}</span>
                  {nurseProfile.home_lat != null && nurseProfile.home_lng != null ? (
                    <a
                      href={`https://maps.google.com/?q=${nurseProfile.home_lat},${nurseProfile.home_lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-[#4520B8] hover:underline"
                    >
                      Open in Maps
                    </a>
                  ) : null}
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Skills &amp; Languages</div>
                <div className="text-xs">
                  Skills: {Array.isArray(nurseProfile.skills) && nurseProfile.skills.length > 0 ? nurseProfile.skills.join(", ") : "—"}
                  {" · "}
                  Languages: {Array.isArray(nurseProfile.languages) && nurseProfile.languages.length > 0 ? nurseProfile.languages.join(", ") : "—"}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={() => setNurseModalOpen(false)}>Close</Button>
              <Button onClick={() => router.push("/admin/accounts")}>Open Accounts &amp; Profiles</Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(detailVisit)}
        onClose={() => setDetailVisit(null)}
        title={detailVisit ? `Visit #${detailVisit.id} · Full Visit Details` : "Visit Details"}
      >
        {detailVisit ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={detailVisit.visit_kind === "extra_care" ? "warning" : "success"}>
                {detailVisit.visit_kind_label || (detailVisit.care_request_id ? "Extra Care Visit" : "Regular Home Care")}
              </Badge>
              <Badge tone={detailVisit.latest_alert ? "danger" : detailVisit.cover_needed ? "warning" : "neutral"}>
                {detailVisit.status}
              </Badge>
              {detailVisit.payment_status === "paid" ? (
                <Badge tone="success">
                  Paid{detailVisit.amount_inr ? ` · ₹${detailVisit.amount_inr}` : ""}
                </Badge>
              ) : detailVisit.payment_status === "plan_covered" ? (
                <Badge tone="neutral">Included in Care Plan</Badge>
              ) : detailVisit.payment_status ? (
                <Badge tone="warning">
                  Payment: {detailVisit.payment_status.replace(/_/g, " ")}
                  {detailVisit.amount_inr ? ` · ₹${detailVisit.amount_inr}` : ""}
                </Badge>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF] p-4 text-sm sm:grid-cols-2">
              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Patient Details</div>
                <button
                  type="button"
                  onClick={() => {
                    const pid = detailVisit.patient_id;
                    setDetailVisit(null);
                    router.push(`/admin/patients/${pid}`);
                  }}
                  className="cursor-pointer font-bold text-[#4520B8] hover:underline"
                >
                  {detailVisit.patient_name}
                </button>
                {detailVisit.patient_phone ? (
                  <div>
                    <a href={`tel:${detailVisit.patient_phone}`} className="text-xs font-semibold text-[#17143A] hover:underline">
                      {detailVisit.patient_phone}
                    </a>
                  </div>
                ) : null}
                {detailVisit.patient_email ? (
                  <div className="text-xs text-[#667085]">{detailVisit.patient_email}</div>
                ) : null}
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Assigned Nurse</div>
                <div className={`font-bold ${detailVisit.nurse_id ? "text-[#18845B]" : "text-[#B42318]"}`}>
                  {detailVisit.nurse_name || (detailVisit.nurse_id ? `Nurse #${detailVisit.nurse_id}` : "Unassigned (Needs Nurse)")}
                </div>
                {detailVisit.nurse_phone ? (
                  <div className="text-xs font-semibold text-[#17143A]">{detailVisit.nurse_phone}</div>
                ) : null}
                {detailVisit.nurse_email ? (
                  <div className="text-xs text-[#667085]">{detailVisit.nurse_email}</div>
                ) : null}
                <div className="text-xs text-[#667085]">
                  Schedule: {detailVisit.visit_date} · {detailVisit.visit_time}
                </div>
                {detailVisit.visit_number && detailVisit.visits_in_plan ? (
                  <div className="text-xs font-semibold text-[#4520B8]">
                    Visit {detailVisit.visit_number} of {detailVisit.visits_in_plan}
                  </div>
                ) : null}
              </div>

              {(detailVisit.latest_alert?.reason || (!detailVisit.nurse_id && detailVisit.unassigned_reason)) && (
                <div className="sm:col-span-2 rounded-xl border border-[#FECDCA] bg-[#FEF2F2] p-3">
                  <div className="text-[11px] font-bold uppercase text-[#B42318]">
                    Why Nurse Is Not Assigned / Problem Reason
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-[#991B1B]">
                    {detailVisit.latest_alert?.reason || detailVisit.unassigned_reason}
                  </div>
                </div>
              )}

              <div className="sm:col-span-2">
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Full Location / Address</div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#17143A]">
                  <span>{detailVisit.patient_address || detailVisit.area || "—"}</span>
                  {detailVisit.patient_lat && detailVisit.patient_lng ? (
                    <a
                      href={`https://maps.google.com/?q=${detailVisit.patient_lat},${detailVisit.patient_lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full bg-[#EAE4FF] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8] hover:bg-[#DDD6F3]"
                    >
                      Open in Maps
                    </a>
                  ) : null}
                </div>
              </div>

              <div className="sm:col-span-2">
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Visit Type &amp; Care Details</div>
                <div className="text-xs font-medium text-[#17143A]">
                  {detailVisit.visit_benefit || "Standard home nursing visit"}
                </div>
              </div>

              <div className="sm:col-span-2 rounded-xl border border-[#E4DFF5] bg-white p-3">
                <div className="text-[11px] font-semibold uppercase text-[#667085]">Payment Details</div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-bold text-[#17143A]">
                      Status:{" "}
                      {detailVisit.payment_status === "paid"
                        ? "Paid"
                        : detailVisit.payment_status === "plan_covered"
                          ? "Included in Care Plan"
                          : (detailVisit.payment_status || "Pending").replace(/_/g, " ")}
                      {detailVisit.amount_inr ? ` · ₹${detailVisit.amount_inr}` : ""}
                    </div>
                    {detailVisit.receipt_number ? (
                      <div className="text-[#667085]">Receipt: {detailVisit.receipt_number}</div>
                    ) : null}
                    {detailVisit.gateway_payment_id ? (
                      <div className="text-[#667085]">Payment Ref: {detailVisit.gateway_payment_id}</div>
                    ) : null}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setDetailVisit(null);
                      router.push("/admin/payments");
                    }}
                  >
                    View Payments
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setDetailVisit(null)}>
                Close
              </Button>
              {detailVisit.care_request_id ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDetailVisit(null);
                    router.push("/admin/care-requests");
                  }}
                >
                  Open Extra Care Requests
                </Button>
              ) : null}
              <Button
                onClick={() => {
                  const v = detailVisit;
                  setDetailVisit(null);
                  openAssignModal(v);
                }}
              >
                Assign Nurse
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
