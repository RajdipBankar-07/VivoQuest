"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FlaskConical,
  PackagePlus,
  Plus,
  QrCode,
  Receipt,
  Search,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatusChip,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell } from "@/lib/formatters";

interface ExtraItemRow {
  id: number;
  visit_id: number;
  nurse_id: number;
  catalog_id: number | null;
  name: string;
  quantity: number;
  unit_price: number;
  total: number;
  original_total?: number | null;
  reason: string;
  receipt_photo: string | null;
  is_reimbursable: boolean;
  status: string;
  is_pending?: boolean;
  patient_ack: boolean;
  admin_note?: string;
  updated_by_vivoquest?: boolean;
  patient_update_note?: string;
  created_at: string;
}

interface VisitRow {
  id: number;
  patient_name: string;
  nurse_name: string;
  visit_date: string;
  visit_time: string;
  price?: number | null;
  visit_total?: number;
  charges_status?: "OPEN" | "SETTLED";
  charges_settled_at?: string | null;
  charges_settled_note?: string | null;
}

interface ExtraTestCatalogRow {
  id: number;
  name: string;
  unit: string;
  normal_low: number | null;
  normal_high: number | null;
  default_price: number | null;
  is_active: boolean;
  needs_clinical_review: boolean;
}

interface SupplyCatalogRow {
  id: number;
  name: string;
  unit: string;
  price: number;
  is_active: boolean;
}

type MainTab = "charges" | "tests" | "supplies";
type SortMode = "pending_first" | "newest" | "highest_amount";

const PAGE_SIZE = 10;
const isPendingStatus = (s: string) => s === "PENDING_REVIEW" || s === "PENDING";
const isConfirmedStatus = (s: string) =>
  s === "CONFIRMED" || s === "ADJUSTED" || s === "APPROVED" || s === "SETTLED";

export default function AdminExtraChargesPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [mainTab, setMainTab] = useState<MainTab>("charges");

  const [items, setItems] = useState<ExtraItemRow[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [nurses, setNurses] = useState<{ id: number; full_name: string }[]>([]);
  const [tests, setTests] = useState<ExtraTestCatalogRow[]>([]);
  const [supplies, setSupplies] = useState<SupplyCatalogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Filters, sorting, pagination for Extra Charges
  const [query, setQuery] = useState("");
  const [nurseFilter, setNurseFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("pending_first");
  const [page, setPage] = useState(1);

  // Detail modal for a single visit's extra charges
  const [detailVisitId, setDetailVisitId] = useState<number | null>(null);

  // Confirm/Adjust/Withdraw modal
  const [decideItem, setDecideItem] = useState<{
    item: ExtraItemRow;
    action: "CONFIRMED" | "ADJUSTED" | "WITHDRAWN";
    requireNote?: boolean;
  } | null>(null);
  const [adjustedTotal, setAdjustedTotal] = useState("");
  const [adminNote, setAdminNote] = useState("");

  // Settle modal
  const [settleVisitId, setSettleVisitId] = useState<number | null>(null);
  const [settleDate, setSettleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [settleNote, setSettleNote] = useState("");

  // Razorpay QR / Payment Link modal
  const [qrResult, setQrResult] = useState<{
    visit_id: number;
    amount_rupees: number;
    payment_url: string;
    payment_link_id: string;
    provider: string;
  } | null>(null);

  // Catalogs drawers
  const [testDrawer, setTestDrawer] = useState<ExtraTestCatalogRow | "new" | null>(null);
  const [tName, setTName] = useState("");
  const [tUnit, setTUnit] = useState("");
  const [tLow, setTLow] = useState("");
  const [tHigh, setTHigh] = useState("");
  const [tPrice, setTPrice] = useState("");
  const [tActive, setTActive] = useState(false);

  const [supplyDrawer, setSupplyDrawer] = useState(false);
  const [sName, setSName] = useState("");
  const [sUnit, setSUnit] = useState("unit");
  const [sPrice, setSPrice] = useState("");

  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadAll = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [eiRes, vRes, nRes, tRes, sRes] = await Promise.all([
        fetch(`${API_URL}/admin/extra-items`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/visits`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/extra-test-catalog`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/supply-catalog`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (eiRes.status === 401 || eiRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (eiRes.ok) setItems(await eiRes.json());
      if (vRes.ok) setVisits(await vRes.json());
      if (nRes.ok) setNurses(await nRes.json());
      if (tRes.ok) setTests(await tRes.json());
      if (sRes.ok) setSupplies(await sRes.json());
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

  useEffect(() => {
    setPage(1);
  }, [query, nurseFilter, statusFilter, dateFrom, dateTo, sortMode]);

  const visitMap = useMemo(() => {
    const m: Record<number, VisitRow> = {};
    for (const v of visits) m[v.id] = v;
    return m;
  }, [visits]);

  const nurseMap = useMemo(() => {
    const m: Record<number, string> = {};
    for (const n of nurses) m[n.id] = n.full_name;
    return m;
  }, [nurses]);

  const visitGroups = useMemo(() => {
    const g: Record<number, ExtraItemRow[]> = {};
    for (const it of items) {
      if (!g[it.visit_id]) g[it.visit_id] = [];
      g[it.visit_id].push(it);
    }
    const q = query.trim().toLowerCase();
    const list = Object.entries(g).map(([vidStr, listItems]) => {
      const vid = Number(vidStr);
      const v = visitMap[vid];
      const confirmedTotal = listItems.filter((x) => isConfirmedStatus(x.status)).reduce((s, x) => s + x.total, 0);
      const pendingTotal = listItems.filter((x) => isPendingStatus(x.status)).reduce((s, x) => s + x.total, 0);
      const pendingCount = listItems.filter((x) => isPendingStatus(x.status)).length;
      const nurseIds = new Set(listItems.map((x) => x.nurse_id));
      const nurseNames = Array.from(nurseIds).map((nid) => nurseMap[nid] || `Nurse #${nid}`).join(", ");
      const chargesStatus = v?.charges_status || "OPEN";
      const visitDate = v?.visit_date || (listItems[0]?.created_at || "").slice(0, 10);
      return {
        visitId: vid,
        visit: v,
        items: listItems,
        confirmedTotal,
        pendingTotal,
        pendingCount,
        nurseIds,
        nurseNames,
        chargesStatus,
        visitDate,
        patientName: v?.patient_name || `Patient (Visit #${vid})`,
      };
    });

    const filtered = list.filter((row) => {
      if (nurseFilter !== "ALL" && !row.nurseIds.has(Number(nurseFilter))) return false;
      if (statusFilter === "PENDING" && row.pendingCount === 0) return false;
      if (statusFilter === "OPEN" && row.chargesStatus !== "OPEN") return false;
      if (statusFilter === "SETTLED" && row.chargesStatus !== "SETTLED") return false;
      if (dateFrom && row.visitDate < dateFrom) return false;
      if (dateTo && row.visitDate > dateTo) return false;
      if (!q) return true;
      return `${row.visitId} ${row.patientName} ${row.nurseNames} ${row.items.map((x) => x.name).join(" ")}`
        .toLowerCase()
        .includes(q);
    });

    filtered.sort((a, b) => {
      if (sortMode === "pending_first") {
        if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
        return b.visitId - a.visitId;
      }
      if (sortMode === "highest_amount") {
        return (b.confirmedTotal + b.pendingTotal) - (a.confirmedTotal + a.pendingTotal);
      }
      return b.visitId - a.visitId;
    });

    return filtered;
  }, [dateFrom, dateTo, items, nurseFilter, nurseMap, query, sortMode, statusFilter, visitMap]);

  const totalPages = Math.max(1, Math.ceil(visitGroups.length / PAGE_SIZE));
  const pagedGroups = useMemo(
    () => visitGroups.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [page, visitGroups]
  );

  const detailGroup = useMemo(
    () => visitGroups.find((g) => g.visitId === detailVisitId) || null,
    [detailVisitId, visitGroups]
  );

  const pendingItemsTotal = useMemo(
    () => items.filter((i) => isPendingStatus(i.status)).length,
    [items]
  );

  async function submitDecision() {
    if (!decideItem || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    const payload: Record<string, unknown> = { status: decideItem.action };
    if (decideItem.action === "ADJUSTED") {
      const n = Number(adjustedTotal);
      if (!Number.isFinite(n) || n < 0) {
        setToast({ open: true, msg: "Enter a valid adjusted amount.", tone: "error" });
        return;
      }
      payload.adjusted_total = Math.round(n);
    }
    if (adminNote.trim()) {
      payload.admin_note = adminNote.trim();
      payload.patient_update_note = adminNote.trim();
    }
    setBusyKey(`decide-${decideItem.item.id}`);
    try {
      const res = await fetch(`${API_URL}/admin/extra-items/${decideItem.item.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: d?.detail || "Could not update item.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Updated ${decideItem.item.name}.`, tone: "success" });
      setDecideItem(null);
      setAdminNote("");
      setAdjustedTotal("");
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleGenerateRazorpayLink(visitId: number) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`rzp-${visitId}`);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${visitId}/extra-charges/payment-link`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: d?.detail || "Could not generate Razorpay link.", tone: "error" });
        return;
      }
      setQrResult(d);
      setToast({ open: true, msg: `Razorpay payment link sent to patient for Visit #${visitId}.`, tone: "success" });
    } finally {
      setBusyKey(null);
    }
  }

  async function submitSettle() {
    if (!settleVisitId || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`settle-${settleVisitId}`);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${settleVisitId}/charges/settle`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "SETTLED",
          settled_at: `${settleDate}T12:00:00Z`,
          note: settleNote.trim(),
        }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not mark visit settled.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Visit #${settleVisitId} marked SETTLED.`, tone: "success" });
      setSettleVisitId(null);
      setSettleNote("");
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  function exportCsv() {
    const rows = items.filter((it) => {
      if (!isConfirmedStatus(it.status) || !it.is_reimbursable) return false;
      if (nurseFilter !== "ALL" && String(it.nurse_id) !== nurseFilter) return false;
      const d = (visitMap[it.visit_id]?.visit_date || it.created_at || "").slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      return true;
    });
    const header = ["Visit ID", "Date", "Nurse", "Item", "Qty", "Total INR", "Status", "Reason"];
    const lines = [header.map(csvSafeCell).join(",")];
    for (const r of rows) {
      lines.push(
        [
          `#${r.visit_id}`,
          visitMap[r.visit_id]?.visit_date || r.created_at.slice(0, 10),
          nurseMap[r.nurse_id] || `Nurse #${r.nurse_id}`,
          r.name,
          r.quantity,
          r.total,
          r.status,
          r.reason,
        ]
          .map(csvSafeCell)
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vivoquest-extra-charges.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleToggleTestActive(row: ExtraTestCatalogRow) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`toggle-${row.id}`);
    try {
      const res = await fetch(`${API_URL}/admin/extra-test-catalog/${row.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !row.is_active }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not update test.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `${row.name} ${row.is_active ? "deactivated" : "activated"}.`, tone: "success" });
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveTest(e: FormEvent) {
    e.preventDefault();
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    const payload: Record<string, unknown> = {
      name: tName.trim(),
      unit: tUnit.trim(),
      normal_low: tLow.trim() ? Number(tLow) : null,
      normal_high: tHigh.trim() ? Number(tHigh) : null,
      default_price: tPrice.trim() ? Number(tPrice) : null,
      is_active: tActive,
    };
    const isNew = testDrawer === "new";
    setBusyKey("save-test");
    try {
      const url = isNew
        ? `${API_URL}/admin/extra-test-catalog`
        : `${API_URL}/admin/extra-test-catalog/${(testDrawer as ExtraTestCatalogRow).id}`;
      const res = await fetch(url, {
        method: isNew ? "POST" : "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not save extra test.", tone: "error" });
        return;
      }
      setTestDrawer(null);
      setToast({ open: true, msg: isNew ? "Extra test added." : "Extra test updated.", tone: "success" });
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveSupply(e: FormEvent) {
    e.preventDefault();
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("save-supply");
    try {
      const res = await fetch(`${API_URL}/admin/supply-catalog`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: sName.trim(),
          unit: sUnit.trim() || "unit",
          price: Number(sPrice),
          is_active: true,
        }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not add supply.", tone: "error" });
        return;
      }
      setSupplyDrawer(false);
      setSName("");
      setSPrice("");
      setToast({ open: true, msg: "Supply item added.", tone: "success" });
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <AppShell
      role="admin"
      userName={userName}
      title="Extra Charges & Catalogs"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="COMMERCE AND INSIGHTS"
        title="Extra Charges & Catalogs"
        subtitle="Manage visit extra items, Razorpay QR collection, Extra Tests, and locked Supplies prices in one place."
        action={
          mainTab === "charges" ? (
            <Button variant="secondary" onClick={exportCsv}>
              <Download className="h-4 w-4 mr-1.5" />
              Export CSV
            </Button>
          ) : mainTab === "tests" ? (
            <Button
              onClick={() => {
                setTName("");
                setTUnit("");
                setTLow("");
                setTHigh("");
                setTPrice("");
                setTActive(false);
                setTestDrawer("new");
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add Extra Test
            </Button>
          ) : (
            <Button onClick={() => setSupplyDrawer(true)}>
              <PackagePlus className="h-4 w-4 mr-1.5" />
              Add Supply
            </Button>
          )
        }
      />

      {/* Merged Tabs */}
      <div className="mb-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMainTab("charges")}
          className={`rounded-full px-4 py-2 text-xs font-bold transition ${
            mainTab === "charges"
              ? "bg-[#4520B8] text-white shadow-xs"
              : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
          }`}
        >
          Extra Charges ({visitGroups.length})
          {pendingItemsTotal > 0 ? ` · ${pendingItemsTotal} pending` : ""}
        </button>
        <button
          type="button"
          onClick={() => setMainTab("tests")}
          className={`rounded-full px-4 py-2 text-xs font-bold transition ${
            mainTab === "tests"
              ? "bg-[#4520B8] text-white shadow-xs"
              : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
          }`}
        >
          Extra Tests Catalog ({tests.length})
        </button>
        <button
          type="button"
          onClick={() => setMainTab("supplies")}
          className={`rounded-full px-4 py-2 text-xs font-bold transition ${
            mainTab === "supplies"
              ? "bg-[#4520B8] text-white shadow-xs"
              : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
          }`}
        >
          Supplies Catalog ({supplies.length})
        </button>
      </div>

      {/* TAB 1: Compact Extra Charges with Filters, Sorting & Pagination */}
      {mainTab === "charges" ? (
        <div className="space-y-4">
          <Card>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search patient, nurse, visit #, item..."
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white py-2 pl-9 pr-3 text-xs focus:border-[#4520B8] focus:outline-none"
                />
              </div>
              <select
                value={nurseFilter}
                onChange={(e) => setNurseFilter(e.target.value)}
                className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="ALL">Nurse: All</option>
                {nurses.map((n) => (
                  <option key={n.id} value={String(n.id)}>{n.full_name}</option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="ALL">Status: All</option>
                <option value="PENDING">Pending Review</option>
                <option value="OPEN">Open / Unpaid</option>
                <option value="SETTLED">Settled / Paid</option>
              </select>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="From date"
                className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-2 text-xs font-semibold"
              />
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="pending_first">Sort: Pending first</option>
                <option value="newest">Sort: Newest first</option>
                <option value="highest_amount">Sort: Highest ₹</option>
              </select>
            </div>
          </Card>

          <Card title="Patient & Visit Extra Charges">
            {loading ? (
              <Skeleton className="h-36 w-full" />
            ) : pagedGroups.length === 0 ? (
              <EmptyState
                icon={<Receipt className="h-6 w-6 text-[#4520B8]" />}
                title="No matching extra charges"
                description="When a nurse adds extra supplies or tests during a visit, they appear here."
              />
            ) : (
              <>
                <div className="divide-y divide-[#EFEAFF]">
                  {pagedGroups.map((g) => (
                    <div
                      key={g.visitId}
                      onClick={() => setDetailVisitId(g.visitId)}
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5 px-2 rounded-xl hover:bg-[#FAF8FF] cursor-pointer transition"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#17143A]">
                            Visit #{g.visitId} · {g.patientName}
                          </span>
                          <Badge tone={g.chargesStatus === "SETTLED" ? "success" : "warning"}>
                            {g.chargesStatus === "SETTLED" ? "PAID / SETTLED" : "UNPAID / OPEN"}
                          </Badge>
                          {g.pendingCount > 0 ? (
                            <Badge tone="danger">{g.pendingCount} pending</Badge>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#667085]">
                          <span>Date: <strong className="text-[#17143A]">{g.visitDate}</strong></span>
                          <span>Nurse: <strong className="text-[#17143A]">{g.nurseNames}</strong></span>
                          <span>{g.items.length} {g.items.length === 1 ? "item" : "items"}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-sm font-extrabold text-[#17143A]">₹{g.confirmedTotal}</div>
                          {g.pendingTotal > 0 ? (
                            <div className="text-[11px] font-bold text-amber-700">+₹{g.pendingTotal} pending</div>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetailVisitId(g.visitId);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#DDD6F3] bg-white px-3 py-1.5 text-xs font-bold text-[#4520B8] hover:bg-[#F4F0FF]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Details
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {totalPages > 1 ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE8F8] pt-4">
                    <div className="text-xs text-[#667085]">
                      Showing <strong>{(page - 1) * PAGE_SIZE + 1}–{Math.min(visitGroups.length, page * PAGE_SIZE)}</strong> of{" "}
                      <strong>{visitGroups.length}</strong> visits
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
                      >
                        Next
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </Card>
        </div>
      ) : null}

      {/* TAB 2: Extra Tests Catalog */}
      {mainTab === "tests" ? (
        <Card title="Extra Tests Catalog" subtitle="Active tests appear in the nurse visit form; normal ranges flag High/Low in reports.">
          {loading ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <div className="space-y-3">
              {tests.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] p-3.5"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <FlaskConical className="h-4 w-4 text-[#4520B8]" />
                      <span className="text-sm font-bold text-[#17143A]">{t.name}</span>
                      <Badge tone={t.is_active ? "success" : "warning"}>
                        {t.is_active ? "Active" : "Draft / Inactive"}
                      </Badge>
                      {t.needs_clinical_review ? <Badge tone="danger">Needs clinical review</Badge> : null}
                    </div>
                    <div className="text-xs text-[#667085] mt-1">
                      Unit: {t.unit} · Range:{" "}
                      {t.normal_low != null && t.normal_high != null ? `${t.normal_low} – ${t.normal_high}` : "Not configured"}
                      {t.default_price != null ? ` · ₹${t.default_price}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setTName(t.name);
                        setTUnit(t.unit);
                        setTLow(t.normal_low != null ? String(t.normal_low) : "");
                        setTHigh(t.normal_high != null ? String(t.normal_high) : "");
                        setTPrice(t.default_price != null ? String(t.default_price) : "");
                        setTActive(t.is_active);
                        setTestDrawer(t);
                      }}
                    >
                      Edit Range
                    </Button>
                    <Button
                      size="sm"
                      variant={t.is_active ? "secondary" : "primary"}
                      disabled={busyKey === `toggle-${t.id}`}
                      onClick={() => handleToggleTestActive(t)}
                    >
                      {t.is_active ? "Deactivate" : "Activate"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {/* TAB 3: Supplies Catalog */}
      {mainTab === "supplies" ? (
        <Card title="Supplies Catalog" subtitle="Prices shown from catalog are locked for nurses during visits.">
          {loading ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <div className="space-y-2.5">
              {supplies.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] p-3.5"
                >
                  <div>
                    <div className="text-sm font-bold text-[#17143A]">{s.name}</div>
                    <div className="text-xs text-[#667085]">Unit: {s.unit} · Locked Price: ₹{s.price}</div>
                  </div>
                  <Badge tone={s.is_active ? "success" : "neutral"}>{s.is_active ? "Active" : "Inactive"}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {/* Detail Modal for Selected Visit Extra Charges */}
      <Modal
        open={detailGroup !== null}
        onClose={() => setDetailVisitId(null)}
        title={detailGroup ? `Visit #${detailGroup.visitId} · ${detailGroup.patientName}` : "Extra Charges"}
      >
        {detailGroup ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3 text-xs">
              <div>
                <div><strong>Nurse:</strong> {detailGroup.nurseNames}</div>
                <div><strong>Date:</strong> {detailGroup.visitDate} · <strong>Confirmed:</strong> ₹{detailGroup.confirmedTotal}</div>
              </div>
              <Badge tone={detailGroup.chargesStatus === "SETTLED" ? "success" : "warning"}>
                {detailGroup.chargesStatus}
              </Badge>
            </div>

            <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {detailGroup.items.map((it) => (
                <div key={it.id} className="rounded-xl border border-[#E8E3F7] bg-white p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#17143A]">{it.name} × {it.quantity}</span>{" "}
                      <span className="font-extrabold text-[#4520B8]">₹{it.total}</span>
                      <span className="ml-2"><StatusChip status={it.status} /></span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {isPendingStatus(it.status) ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setDecideItem({ item: it, action: "CONFIRMED" });
                            setAdminNote("");
                          }}
                        >
                          Confirm
                        </Button>
                      ) : null}
                      {it.status !== "WITHDRAWN" ? (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setDecideItem({ item: it, action: "ADJUSTED", requireNote: true });
                              setAdjustedTotal(String(it.total));
                              setAdminNote("");
                            }}
                          >
                            Adjust
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => {
                              setDecideItem({ item: it, action: "WITHDRAWN", requireNote: true });
                              setAdminNote("");
                            }}
                          >
                            Withdraw
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {it.reason ? <div className="mt-1 text-[#667085]">Reason: {it.reason}</div> : null}
                  {it.admin_note ? <div className="mt-0.5 text-[#4520B8]">Admin note: {it.admin_note}</div> : null}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE8F8] pt-3">
              <div className="flex flex-wrap gap-2">
                {detailGroup.confirmedTotal > 0 && detailGroup.chargesStatus !== "SETTLED" ? (
                  <Button
                    size="sm"
                    disabled={busyKey === `rzp-${detailGroup.visitId}`}
                    onClick={() => handleGenerateRazorpayLink(detailGroup.visitId)}
                  >
                    <QrCode className="h-4 w-4 mr-1.5" />
                    {busyKey === `rzp-${detailGroup.visitId}` ? "Generating..." : "Razorpay QR / Send to App"}
                  </Button>
                ) : null}
                {detailGroup.chargesStatus !== "SETTLED" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setSettleVisitId(detailGroup.visitId);
                      setSettleNote("");
                    }}
                  >
                    <CheckCircle2 className="h-4 w-4 mr-1.5" />
                    Mark Settled
                  </Button>
                ) : null}
              </div>
              <Button size="sm" variant="secondary" onClick={() => setDetailVisitId(null)}>
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Razorpay QR & Payment Link Modal */}
      <Modal
        open={qrResult !== null}
        onClose={() => setQrResult(null)}
        title={qrResult ? `Razorpay Payment QR · Visit #${qrResult.visit_id}` : "Razorpay QR"}
      >
        {qrResult ? (
          <div className="space-y-3 text-center text-sm text-[#17143A]">
            <div className="text-xs text-[#667085]">
              Amount Due: <strong className="text-base text-[#17143A]">₹{qrResult.amount_rupees}</strong> ({qrResult.provider.toUpperCase()})
            </div>
            <div className="flex justify-center">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrResult.payment_url)}`}
                alt="Razorpay Payment QR"
                className="h-48 w-48 rounded-2xl border border-[#E4DFF5] p-2 bg-white"
              />
            </div>
            <div className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-2.5 text-xs break-all">
              <a href={qrResult.payment_url} target="_blank" rel="noreferrer" className="font-bold text-[#4520B8] hover:underline">
                {qrResult.payment_url}
              </a>
            </div>
            <p className="text-xs text-emerald-700 font-semibold">
              Sent to the patient &amp; family Support Chat and Notifications in the app.
            </p>
            <Button onClick={() => setQrResult(null)}>Done</Button>
          </div>
        ) : null}
      </Modal>

      {/* Confirm / Adjust / Withdraw Modal */}
      <Modal
        open={decideItem !== null}
        onClose={() => !busyKey && setDecideItem(null)}
        title={decideItem ? `${decideItem.action}: ${decideItem.item.name}` : "Update Item"}
      >
        <div className="space-y-3">
          {decideItem?.action === "ADJUSTED" ? (
            <Input
              label="Adjusted Total (₹)"
              type="number"
              value={adjustedTotal}
              onChange={(e) => setAdjustedTotal(e.target.value)}
            />
          ) : null}
          <Input
            label={decideItem?.requireNote ? "Note to patient / audit (recommended)" : "Optional note"}
            value={adminNote}
            onChange={(e) => setAdminNote(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setDecideItem(null)}>Cancel</Button>
            <Button disabled={Boolean(busyKey)} onClick={submitDecision}>Save</Button>
          </div>
        </div>
      </Modal>

      {/* Settle Modal */}
      <Modal
        open={settleVisitId !== null}
        onClose={() => !busyKey && setSettleVisitId(null)}
        title={settleVisitId ? `Mark Visit #${settleVisitId} Settled` : "Settle"}
      >
        <div className="space-y-3">
          <Input label="Settled Date" type="date" value={settleDate} onChange={(e) => setSettleDate(e.target.value)} />
          <Input label="Payment Ref / Note" value={settleNote} onChange={(e) => setSettleNote(e.target.value)} placeholder="Razorpay payment ID or cash note" />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setSettleVisitId(null)}>Cancel</Button>
            <Button disabled={Boolean(busyKey)} onClick={submitSettle}>Confirm Settled</Button>
          </div>
        </div>
      </Modal>

      {/* Extra Test Drawer */}
      <Drawer
        open={testDrawer !== null}
        onClose={() => setTestDrawer(null)}
        title={testDrawer === "new" ? "Add Extra Test" : "Edit Extra Test"}
      >
        <form onSubmit={handleSaveTest} className="space-y-3">
          <Input label="Test Name" required value={tName} onChange={(e) => setTName(e.target.value)} />
          <Input label="Unit (e.g. mg/dL, %)" required value={tUnit} onChange={(e) => setTUnit(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <Input label="Normal Low" type="number" step="any" value={tLow} onChange={(e) => setTLow(e.target.value)} />
            <Input label="Normal High" type="number" step="any" value={tHigh} onChange={(e) => setTHigh(e.target.value)} />
          </div>
          <Input label="Default Price (₹)" type="number" value={tPrice} onChange={(e) => setTPrice(e.target.value)} />
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" checked={tActive} onChange={(e) => setTActive(e.target.checked)} />
            Active in nurse visit form
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setTestDrawer(null)}>Cancel</Button>
            <Button type="submit" disabled={busyKey === "save-test"}>Save</Button>
          </div>
        </form>
      </Drawer>

      {/* Supply Drawer */}
      <Drawer open={supplyDrawer} onClose={() => setSupplyDrawer(false)} title="Add Supply Item">
        <form onSubmit={handleSaveSupply} className="space-y-3">
          <Input label="Supply Name" required value={sName} onChange={(e) => setSName(e.target.value)} />
          <Input label="Unit (e.g. pack, piece)" required value={sUnit} onChange={(e) => setSUnit(e.target.value)} />
          <Input label="Locked Price (₹)" type="number" required value={sPrice} onChange={(e) => setSPrice(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSupplyDrawer(false)}>Cancel</Button>
            <Button type="submit" disabled={busyKey === "save-supply"}>Save</Button>
          </div>
        </form>
      </Drawer>

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
