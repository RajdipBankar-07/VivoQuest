"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  IndianRupee,
  RotateCcw,
  Search,
  ShoppingBag,
  Stethoscope,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  ChartCard,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  StatusChip,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell, formatInrFromPaise, maskSensitiveId } from "@/lib/formatters";

type SourceKey = "scheduled_visits" | "extra_care" | "store" | "extra_charges";
type SourceTab = "all" | SourceKey | "refunds";
type ChartPeriod = "daily" | "weekly" | "monthly";

interface PaymentRow {
  id: number;
  uid?: string;
  care_request_id: number;
  source?: SourceKey;
  source_label?: string;
  title?: string;
  patient_name: string;
  provider: string;
  gateway_order_id: string;
  gateway_payment_id: string;
  amount_paise: number;
  refund_amount_paise?: number;
  pending_refund_paise?: number;
  retained_fee_paise?: number;
  refund_reason?: string;
  net_paise?: number;
  currency: string;
  status: string;
  receipt_number: string;
  paid_at: string | null;
  refunded_at?: string | null;
  created_at?: string | null;
}

interface PaymentsSummary {
  today_gross_paise: number;
  today_refund_paise: number;
  today_net_paise: number;
  week_gross_paise: number;
  week_refund_paise: number;
  week_net_paise: number;
  month_gross_paise: number;
  month_refund_paise: number;
  month_net_paise: number;
  total_gross_paise: number;
  total_refund_paise: number;
  total_net_paise: number;
  by_source: Record<SourceKey, { gross_paise: number; refund_paise: number; net_paise: number; count: number }>;
}

interface ChartPoint {
  label: string;
  scheduled_visits: number;
  extra_care: number;
  store: number;
  extra_charges: number;
  refunds: number;
  net: number;
}

const CHART_COLORS = ["#4520B8", "#18845B", "#8A4B00", "#B42318", "#6D42E8"];
const PAGE_SIZE = 20;

export default function AdminPaymentsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [items, setItems] = useState<PaymentRow[]>([]);
  const [summary, setSummary] = useState<PaymentsSummary | null>(null);
  const [charts, setCharts] = useState<{ daily: ChartPoint[]; weekly: ChartPoint[]; monthly: ChartPoint[] }>({
    daily: [],
    weekly: [],
    monthly: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [reconciliation, setReconciliation] = useState<{
    total_settlement_received_paise?: number;
    direct_to_patient_settlement_paise?: number;
    total_refunded_paise?: number;
    reserved_refund_paise?: number;
  } | null>(null);
  const [sourceTab, setSourceTab] = useState<SourceTab>("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>("daily");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const load = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const [res, insRes] = await Promise.all([
          fetch(`${API_URL}/admin/payments`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/admin/insurance/reports`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) {
          setError("Could not load payment records.");
          return;
        }
        const d = await res.json();
        setItems(d.items || []);
        if (d.summary) setSummary(d.summary);
        if (d.charts) setCharts(d.charts);
        if (insRes.ok) setReconciliation(await insRes.json());
      } catch {
        setError("Could not reach backend.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    load(sess.token);
  }, [load, router]);

  useEffect(() => {
    setPage(1);
  }, [sourceTab, statusFilter, query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((p) => {
      if (sourceTab === "refunds") {
        const stLow = (p.status || "").toLowerCase();
        if (
          stLow !== "refunded" &&
          stLow !== "refund_pending" &&
          !(p.refund_amount_paise && p.refund_amount_paise > 0) &&
          !(p.pending_refund_paise && p.pending_refund_paise > 0)
        ) {
          return false;
        }
      } else if (sourceTab !== "all") {
        if (p.source !== sourceTab) return false;
      }
      if (statusFilter !== "all" && (p.status || "").toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return `${p.patient_name} ${p.title || ""} ${p.source_label || ""} ${p.gateway_payment_id} ${p.gateway_order_id} ${p.receipt_number}`
        .toLowerCase()
        .includes(q);
    });
  }, [items, query, sourceTab, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pagedItems = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  const byStatusData = useMemo(() => {
    const statusMap: Record<string, number> = {};
    for (const p of filtered) {
      const st = (p.status || "unknown").toUpperCase();
      statusMap[st] = (statusMap[st] || 0) + 1;
    }
    return Object.entries(statusMap).map(([name, value]) => ({ name, value }));
  }, [filtered]);

  function exportCsv() {
    const header = [
      "Source",
      "Details",
      "Patient",
      "Gross INR",
      "Refund INR",
      "Net INR",
      "Status",
      "Provider",
      "Gateway Order",
      "Gateway Payment",
      "Receipt",
      "Paid At",
    ];
    const lines = [header.map(csvSafeCell).join(",")];
    for (const r of filtered) {
      lines.push(
        [
          r.source_label || r.source || "Extra Care",
          r.title || `Request #${r.care_request_id}`,
          r.patient_name,
          (r.amount_paise / 100).toFixed(2),
          ((r.refund_amount_paise || 0) / 100).toFixed(2),
          ((r.net_paise ?? r.amount_paise) / 100).toFixed(2),
          r.status,
          r.provider,
          r.gateway_order_id,
          r.gateway_payment_id,
          r.receipt_number,
          r.paid_at || "",
        ]
          .map(csvSafeCell)
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vivoquest_payments_${sourceTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeChartData = charts[chartPeriod] || [];

  return (
    <AppShell
      role="admin"
      userName={userName}
      title="Payments"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="COMMERCE AND INSIGHTS"
        title="Payments & Revenue (Razorpay)"
        subtitle="All Razorpay INR streams — Scheduled Visits, Extra Care, Store Purchases, and Extra Charges — with Refunds automatically subtracted."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => router.push("/admin/insurance")}>
              Insurance Management →
            </Button>
            <Button variant="secondary" onClick={() => router.push("/admin/refund-policy")}>
              <RotateCcw className="h-4 w-4 mr-1.5" />
              Refund Policy
            </Button>
            <Button onClick={exportCsv} disabled={filtered.length === 0}>
              <Download className="h-4 w-4 mr-1.5" />
              Export CSV
            </Button>
          </div>
        }
      />

      {error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            const s = getAdminSession();
            if (s) load(s.token);
          }}
        />
      ) : null}

      {reconciliation ? (
        <Card className="mb-4 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">
              Insurance Settlement &amp; Refund Reconciliation (Separate from Healthcare Revenue)
            </span>
            <Button variant="secondary" size="sm" onClick={() => router.push("/admin/insurance/settlements")}>
              Open Settlements
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-xl bg-[#FAF8FF] p-3">
              <div className="text-[#667085]">Verified Insurer Settlements</div>
              <div className="mt-1 text-base font-extrabold text-[#17143A]">{formatInrFromPaise(reconciliation.total_settlement_received_paise || 0)}</div>
            </div>
            <div className="rounded-xl bg-[#FAF8FF] p-3">
              <div className="text-[#667085]">Direct-to-Patient Settlements</div>
              <div className="mt-1 text-base font-extrabold text-[#4520B8]">{formatInrFromPaise(reconciliation.direct_to_patient_settlement_paise || 0)}</div>
            </div>
            <div className="rounded-xl bg-[#FAF8FF] p-3">
              <div className="text-[#667085]">Insurance Patient Refunds</div>
              <div className="mt-1 text-base font-extrabold text-[#1B6E3C]">{formatInrFromPaise(reconciliation.total_refunded_paise || 0)}</div>
            </div>
            <div className="rounded-xl bg-[#FAF8FF] p-3">
              <div className="text-[#667085]">Reserved Refund Amounts</div>
              <div className="mt-1 text-base font-extrabold text-[#D97706]">{formatInrFromPaise(reconciliation.reserved_refund_paise || 0)}</div>
            </div>
          </div>
        </Card>
      ) : null}

      {loading ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-24 rounded-2xl" />
          </div>
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* 4 Net Revenue KPI Cards (Today / Week / Month / Refunds) */}
          {summary ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4 shadow-sm">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Today Net Revenue</div>
                <div className="mt-1.5 text-2xl font-extrabold text-[#17143A]">
                  {formatInrFromPaise(summary.today_net_paise)}
                </div>
                <div className="mt-1 text-[11px] text-[#667085]">
                  Gross {formatInrFromPaise(summary.today_gross_paise)} − Refund{" "}
                  <span className="font-semibold text-rose-600">{formatInrFromPaise(summary.today_refund_paise)}</span>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4 shadow-sm">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">This Week Net</div>
                <div className="mt-1.5 text-2xl font-extrabold text-[#17143A]">
                  {formatInrFromPaise(summary.week_net_paise)}
                </div>
                <div className="mt-1 text-[11px] text-[#667085]">
                  Gross {formatInrFromPaise(summary.week_gross_paise)} − Refund{" "}
                  <span className="font-semibold text-rose-600">{formatInrFromPaise(summary.week_refund_paise)}</span>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4 shadow-sm">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">This Month Net</div>
                <div className="mt-1.5 text-2xl font-extrabold text-[#18845B]">
                  {formatInrFromPaise(summary.month_net_paise)}
                </div>
                <div className="mt-1 text-[11px] text-[#667085]">
                  Gross {formatInrFromPaise(summary.month_gross_paise)} − Refund{" "}
                  <span className="font-semibold text-rose-600">{formatInrFromPaise(summary.month_refund_paise)}</span>
                </div>
              </div>

              <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4 shadow-sm">
                <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Total Refunds Deducted</div>
                <div className="mt-1.5 text-2xl font-extrabold text-rose-700">
                  −{formatInrFromPaise(summary.total_refund_paise)}
                </div>
                <div className="mt-1 text-[11px] text-rose-800">
                  All-time Net: <strong>{formatInrFromPaise(summary.total_net_paise)}</strong>
                  {(summary as { pending_refund_paise?: number }).pending_refund_paise ? (
                    <span className="ml-2 text-amber-700 font-bold">
                      · Pending: {formatInrFromPaise((summary as { pending_refund_paise?: number }).pending_refund_paise || 0)}
                    </span>
                  ) : null}
                  {(summary as { total_retained_fee_paise?: number }).total_retained_fee_paise ? (
                    <span className="ml-2 text-emerald-700 font-bold">
                      · 20% Fee Retained: +{formatInrFromPaise((summary as { total_retained_fee_paise?: number }).total_retained_fee_paise || 0)}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {/* 4 Clickable Source Cards */}
          {summary ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  {
                    key: "scheduled_visits",
                    title: "Scheduled Visits / Plans",
                    icon: <Calendar className="h-4 w-4 text-[#4520B8]" />,
                    bg: "bg-[#F4F0FF]",
                  },
                  {
                    key: "extra_care",
                    title: "Extra Care Requests",
                    icon: <Users className="h-4 w-4 text-emerald-700" />,
                    bg: "bg-emerald-50",
                  },
                  {
                    key: "store",
                    title: "Store Purchases",
                    icon: <ShoppingBag className="h-4 w-4 text-amber-700" />,
                    bg: "bg-amber-50",
                  },
                  {
                    key: "extra_charges",
                    title: "Extra Visit Charges",
                    icon: <Stethoscope className="h-4 w-4 text-blue-700" />,
                    bg: "bg-blue-50",
                  },
                ] as { key: SourceKey; title: string; icon: React.ReactNode; bg: string }[]
              ).map((s) => {
                const stat = summary.by_source[s.key];
                const active = sourceTab === s.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setSourceTab(active ? "all" : s.key)}
                    className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                      active
                        ? "border-[#4520B8] bg-[#FAF8FF] ring-2 ring-[#4520B8]/20"
                        : "border-[#E4DFF5] bg-white hover:border-[#C9B8F5]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#17143A]">{s.title}</span>
                      <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${s.bg}`}>{s.icon}</span>
                    </div>
                    <div className="mt-2 flex items-baseline justify-between">
                      <span className="text-lg font-extrabold text-[#17143A]">{formatInrFromPaise(stat.net_paise)}</span>
                      <span className="text-[11px] font-semibold text-[#667085]">{stat.count} txns</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Revenue Charts: Daily / Weekly / Monthly + Status Breakdown */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <ChartCard
                title="Revenue by Source & Refunds (₹)"
                subtitle={
                  chartPeriod === "daily"
                    ? "Last 14 days (IST)"
                    : chartPeriod === "weekly"
                      ? "Last 8 weeks"
                      : "Last 6 months"
                }
                action={
                  <div className="flex rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-0.5 text-xs font-bold">
                    {(
                      [
                        { key: "daily", label: "Daily" },
                        { key: "weekly", label: "Weekly" },
                        { key: "monthly", label: "Monthly" },
                      ] as { key: ChartPeriod; label: string }[]
                    ).map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setChartPeriod(p.key)}
                        className={`rounded-lg px-2.5 py-1 transition ${
                          chartPeriod === p.key ? "bg-[#4520B8] text-white" : "text-[#667085] hover:text-[#17143A]"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                }
              >
                <div className="h-[240px]">
                  {activeChartData.length === 0 ? (
                    <EmptyState icon={<IndianRupee className="h-5 w-5" />} title="No chart data" description="Payments will appear here." />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E4DFF5" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#667085" }} />
                        <YAxis tick={{ fontSize: 11, fill: "#667085" }} />
                        <Tooltip formatter={(val) => [`₹${Number(val ?? 0).toFixed(2)}`]} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="scheduled_visits" name="Scheduled Visits" stackId="rev" fill="#4520B8" />
                        <Bar dataKey="extra_care" name="Extra Care" stackId="rev" fill="#18845B" />
                        <Bar dataKey="store" name="Store" stackId="rev" fill="#D97706" />
                        <Bar dataKey="extra_charges" name="Extra Charges" stackId="rev" fill="#2563EB" />
                        <Bar dataKey="refunds" name="Refunds (−)" fill="#E11D48" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </ChartCard>
            </div>

            <div className="lg:col-span-4">
              <ChartCard title="By Status" subtitle="Filtered transaction count">
                <div className="h-[240px]">
                  {byStatusData.length === 0 ? (
                    <EmptyState icon={<IndianRupee className="h-5 w-5" />} title="No records" description="Transactions appear here." />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={byStatusData} dataKey="value" nameKey="name" innerRadius={46} outerRadius={78} paddingAngle={2}>
                          {byStatusData.map((entry, idx) => (
                            <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: 11 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </ChartCard>
            </div>
          </div>

          {/* Source Filter Tabs + Status + Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { key: "all", label: `All (${items.length})` },
                  { key: "scheduled_visits", label: "Scheduled Visits" },
                  { key: "extra_care", label: "Extra Care" },
                  { key: "store", label: "Store" },
                  { key: "extra_charges", label: "Extra Charges" },
                  { key: "refunds", label: "Refunds" },
                ] as { key: SourceTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setSourceTab(t.key)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    sourceTab === t.key
                      ? "bg-[#4520B8] text-white shadow-xs"
                      : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A]"
              >
                <option value="all">Status: All</option>
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
                <option value="refunded">Refunded</option>
                <option value="failed">Failed</option>
              </select>
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search patient, ref, receipt..."
                  className="w-full rounded-xl border border-[#E4DFF5] bg-white py-2 pl-9 pr-3 text-xs text-[#17143A] focus:border-[#4520B8] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Payments List */}
          <Card title="Transactions">
            {pagedItems.length === 0 ? (
              <EmptyState
                icon={<IndianRupee className="h-6 w-6 text-[#4520B8]" />}
                title="No matching payments"
                description="Try switching source tab or clearing filters."
              />
            ) : (
              <>
                <div className="divide-y divide-[#EFEAFF]">
                  {pagedItems.map((p) => (
                    <div key={p.uid || `${p.source}-${p.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="neutral">{p.source_label || "Extra Care"}</Badge>
                          <span className="text-sm font-bold text-[#17143A]">{p.title || `Request #${p.care_request_id}`}</span>
                          <StatusChip status={p.status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#667085]">
                          <span>
                            Patient: <strong className="text-[#17143A]">{p.patient_name}</strong>
                          </span>
                          <span>
                            Gateway: <strong className="text-[#17143A]">{(p.provider || "razorpay").toUpperCase()}</strong>{" "}
                            {maskSensitiveId(p.gateway_payment_id || p.gateway_order_id)}
                          </span>
                          {p.receipt_number ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#4520B8]">
                              {p.receipt_number}
                              <ExternalLink className="h-3 w-3" />
                            </span>
                          ) : null}
                          {p.paid_at ? <span>Paid: {new Date(p.paid_at).toLocaleString()}</span> : null}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-sm font-extrabold text-[#17143A]">
                          {formatInrFromPaise(p.amount_paise)}
                        </div>
                        {p.status === "refund_pending" && p.pending_refund_paise ? (
                          <div className="mt-1 space-y-1">
                            <div className="text-[11px] font-bold text-amber-700">
                              Refund Pending: {formatInrFromPaise(p.pending_refund_paise)}
                              {p.retained_fee_paise && p.retained_fee_paise > 0
                                ? ` · 20% Fee: ${formatInrFromPaise(p.retained_fee_paise)}`
                                : ""}
                            </div>
                            {p.source === "extra_care" && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const sess = getAdminSession();
                                  if (!sess) return;
                                  const res = await fetch(`${API_URL}/admin/extra-care-payments/${p.id}/confirm-refund`, {
                                    method: "POST",
                                    headers: { Authorization: `Bearer ${sess.token}` },
                                  });
                                  if (res.ok) load(sess.token);
                                }}
                                className="rounded-lg bg-[#18845B] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#146948] cursor-pointer"
                              >
                                Confirm Refund Paid
                              </button>
                            )}
                          </div>
                        ) : p.refund_amount_paise && p.refund_amount_paise > 0 ? (
                          <div className="text-[11px] font-bold text-rose-600">
                            Refund: −{formatInrFromPaise(p.refund_amount_paise)}
                            {p.retained_fee_paise && p.retained_fee_paise > 0
                              ? ` · 20% Fee Retained: +${formatInrFromPaise(p.retained_fee_paise)}`
                              : ` (Net ${formatInrFromPaise(p.net_paise ?? 0)})`}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>

                {filtered.length > 0 ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE8F8] pt-4">
                    <div className="text-xs font-medium text-[#667085]">
                      Showing <span className="font-bold text-[#17143A]">{(page - 1) * PAGE_SIZE + 1}–{Math.min(filtered.length, page * PAGE_SIZE)}</span> of{" "}
                      <span className="font-bold text-[#17143A]">{filtered.length}</span> transactions (20 per page)
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((x) => Math.max(1, x - 1))}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Prev
                      </button>
                      {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                        .filter((pNum) => pNum === 1 || pNum === totalPages || Math.abs(pNum - page) <= 1)
                        .map((pNum, idx, arr) => {
                          const prev = arr[idx - 1];
                          const showDots = prev && pNum - prev > 1;
                          return (
                            <span key={pNum} className="inline-flex items-center gap-1.5">
                              {showDots ? <span className="px-1 text-xs text-[#667085]">…</span> : null}
                              <button
                                type="button"
                                onClick={() => setPage(pNum)}
                                className={`h-8 min-w-[32px] rounded-xl px-2 text-xs font-bold transition ${
                                  pNum === page
                                    ? "bg-[#4520B8] text-white shadow-sm"
                                    : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
                                }`}
                              >
                                {pNum}
                              </button>
                            </span>
                          );
                        })}
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((x) => Math.min(totalPages, x + 1))}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] disabled:opacity-40"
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
      )}
    </AppShell>
  );
}
