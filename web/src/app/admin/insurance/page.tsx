"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileCheck2,
  Landmark,
  RotateCcw,
  ShieldCheck,
  XCircle,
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
import { Button, Card, ChartCard, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { formatInrFromPaise } from "@/lib/formatters";
import {
  adminInsuranceFetch,
  AdminInsuranceClaimRow,
  AdminInsuranceOverview,
  AdminInsurancePolicyRow,
  AdminInsuranceReports,
  fetchAdminPatientMap,
  formatInsStatus,
  insStatusBadgeClass,
} from "@/lib/insuranceApi";

const PIE_COLORS = ["#5B33D6", "#16A34A", "#D97706", "#DC2626", "#2563EB"];
const SUMMARY_BAR_COLORS = ["#5B33D6", "#16A34A", "#2563EB", "#0D9488"];
const RECENT_CLAIMS_PAGE_SIZE = 20;

export default function AdminInsuranceOverviewPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Admin");
  const [overview, setOverview] = useState<AdminInsuranceOverview | null>(null);
  const [policies, setPolicies] = useState<AdminInsurancePolicyRow[]>([]);
  const [claims, setClaims] = useState<AdminInsuranceClaimRow[]>([]);
  const [reports, setReports] = useState<AdminInsuranceReports | null>(null);
  const [patientMap, setPatientMap] = useState<Record<number, string>>({});
  const [claimsPage, setClaimsPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    setLoading(true);
    setError("");
    try {
      const [ov, pols, cls, rep, pMap] = await Promise.all([
        adminInsuranceFetch<AdminInsuranceOverview>("/admin/insurance/overview", sess.token, router),
        adminInsuranceFetch<AdminInsurancePolicyRow[]>("/admin/insurance/policies", sess.token, router),
        adminInsuranceFetch<AdminInsuranceClaimRow[]>("/admin/insurance/claims", sess.token, router),
        adminInsuranceFetch<AdminInsuranceReports>("/admin/insurance/reports", sess.token, router),
        fetchAdminPatientMap(sess.token, router),
      ]);
      setOverview(ov);
      setPolicies(pols);
      setClaims(cls);
      setReports(rep);
      setPatientMap(pMap);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load Insurance overview");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  const metrics = useMemo(() => {
    const activeClaims = claims.filter((c) => c.claim_status !== "rejected").length;
    const approvedClaims = claims.filter((c) =>
      ["approved", "partially_approved"].includes(c.claim_status)
    ).length;
    const rejectedClaims = claims.filter((c) => c.claim_status === "rejected").length;
    return {
      totalPolicies: policies.length,
      pendingVerification: (overview?.pending_policies || 0) + (overview?.pending_doc_verification || 0),
      activeClaims,
      approvedClaims,
      settlementsReceived: reports?.total_settlement_received_paise || 0,
      pendingRefunds: overview?.refunds_pending || 0,
      completedRefunds: reports?.total_refunded_paise || 0,
      rejectedClaims,
    };
  }, [overview, policies, claims, reports]);

  const statusDistribution = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of claims) {
      const k = formatInsStatus(c.claim_status);
      counts[k] = (counts[k] || 0) + 1;
    }
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [claims]);

  const claimTrends = useMemo(() => {
    const byDate: Record<string, { date: string; submitted: number; approved: number; rejected: number }> = {};
    for (const c of claims) {
      const d = (c.created_at || "").slice(0, 10) || "Unknown";
      if (!byDate[d]) byDate[d] = { date: d, submitted: 0, approved: 0, rejected: 0 };
      byDate[d].submitted += 1;
      if (["approved", "partially_approved"].includes(c.claim_status)) byDate[d].approved += 1;
      if (c.claim_status === "rejected") byDate[d].rejected += 1;
    }
    return Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date)).slice(-7);
  }, [claims]);

  const settlementRefundSummary = useMemo(
    () => [
      { name: "Requested", amount: Math.round((reports?.total_requested_paise || 0) / 100) },
      { name: "Approved", amount: Math.round((reports?.total_approved_paise || 0) / 100) },
      { name: "Settlement", amount: Math.round((reports?.total_settlement_received_paise || 0) / 100) },
      { name: "Refunded", amount: Math.round((reports?.total_refunded_paise || 0) / 100) },
    ],
    [reports]
  );

  const sortedClaims = useMemo(
    () =>
      [...claims].sort((a, b) => {
        const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
        const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
        if (tb !== ta) return tb - ta;
        return b.id - a.id;
      }),
    [claims]
  );

  const totalClaimPages = Math.max(1, Math.ceil(sortedClaims.length / RECENT_CLAIMS_PAGE_SIZE));
  const safeClaimPage = Math.min(claimsPage, totalClaimPages);
  const pagedClaims = useMemo(() => {
    const start = (safeClaimPage - 1) * RECENT_CLAIMS_PAGE_SIZE;
    return sortedClaims.slice(start, start + RECENT_CLAIMS_PAGE_SIZE);
  }, [sortedClaims, safeClaimPage]);

  const kpiCards = [
    {
      label: "Total Policies",
      value: String(metrics.totalPolicies),
      hint: "Registered patient policies",
      accent: "border-t-[#5B33D6]",
      iconWrap: "bg-[#EDE7FF] text-[#4520B8]",
      icon: <ShieldCheck className="h-5 w-5" />,
    },
    {
      label: "Pending Verification",
      value: String(metrics.pendingVerification),
      hint: "Policies & docs awaiting review",
      accent: "border-t-[#D97706]",
      iconWrap: "bg-[#FEF3C7] text-[#B45309]",
      icon: <Clock className="h-5 w-5" />,
    },
    {
      label: "Active Claims",
      value: String(metrics.activeClaims),
      hint: "Claims currently in progress",
      accent: "border-t-[#2563EB]",
      iconWrap: "bg-[#DBEAFE] text-[#1D4ED8]",
      icon: <FileCheck2 className="h-5 w-5" />,
    },
    {
      label: "Approved Claims",
      value: String(metrics.approvedClaims),
      hint: "Approved by insurer",
      accent: "border-t-[#16A34A]",
      iconWrap: "bg-[#DCFCE7] text-[#15803D]",
      icon: <CheckCircle2 className="h-5 w-5" />,
    },
    {
      label: "Settlements Received",
      value: formatInrFromPaise(metrics.settlementsReceived),
      hint: "Verified insurer payouts",
      accent: "border-t-[#4520B8]",
      iconWrap: "bg-[#EDE7FF] text-[#4520B8]",
      icon: <Landmark className="h-5 w-5" />,
    },
    {
      label: "Pending Refunds",
      value: String(metrics.pendingRefunds),
      hint: "Awaiting approval / payout",
      accent: "border-t-[#D97706]",
      iconWrap: "bg-[#FEF3C7] text-[#B45309]",
      icon: <RotateCcw className="h-5 w-5" />,
    },
    {
      label: "Completed Refunds",
      value: formatInrFromPaise(metrics.completedRefunds),
      hint: "Refunded to patients",
      accent: "border-t-[#0D9488]",
      iconWrap: "bg-[#CCFBF1] text-[#0F766E]",
      icon: <CheckCircle2 className="h-5 w-5" />,
    },
    {
      label: "Rejected Claims",
      value: String(metrics.rejectedClaims),
      hint: "Declined by insurer",
      accent: "border-t-[#DC2626]",
      iconWrap: "bg-[#FEE2E2] text-[#B91C1C]",
      icon: <XCircle className="h-5 w-5" />,
    },
  ];

  return (
    <AppShell
      title="Insurance Management"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-5">
        <PageHeader
          eyebrow="COMMERCE AND INSIGHTS · INSURANCE"
          title="Insurance Management"
          subtitle="Manage patient insurance policies, claims, settlements and refunds."
          action={
            <div className="flex flex-wrap gap-2">
              <Link href="/admin/insurance/verification">
                <Button variant="secondary" size="sm">Document Queue</Button>
              </Link>
              <Link href="/admin/insurance/claims">
                <Button variant="primary" size="sm">View All Claims</Button>
              </Link>
            </div>
          }
        />

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            {/* Row 1 & Row 2: 8 Styled KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {kpiCards.map((k) => (
                <Card
                  key={k.label}
                  className={`border-t-[3px] ${k.accent} p-4 shadow-[0_6px_22px_rgba(69,32,184,0.06)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(69,32,184,0.11)]`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#667085]">
                        {k.label}
                      </div>
                      <div className="mt-2 font-bold tabular-nums text-[26px] leading-none tracking-tight text-[#17143A]">
                        {k.value}
                      </div>
                      <div className="mt-2 text-[11.5px] font-medium text-[#7C7696]">
                        {k.hint}
                      </div>
                    </div>
                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${k.iconWrap}`}>
                      {k.icon}
                    </div>
                  </div>
                </Card>
              ))}
            </div>

            {/* Needs Your Attention */}
            <Card className="p-5 shadow-[0_6px_22px_rgba(69,32,184,0.05)]">
              <div className="mb-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#17143A]">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EDE7FF] text-[#4520B8]">
                    <AlertCircle className="h-4 w-4" />
                  </span>
                  <span>Needs Your Attention</span>
                </div>
                <span className="text-xs font-semibold text-[#667085]">Click any item to review</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "Policies awaiting verification", count: overview?.pending_policies || 0, href: "/admin/insurance/policies?status=pending" },
                  { label: "Documents & resubmissions", count: (overview?.pending_doc_verification || 0) + (overview?.patient_resubmissions || 0), href: "/admin/insurance/verification" },
                  { label: "Ready for insurer submission", count: overview?.claims_ready_for_submission || 0, href: "/admin/insurance/claims?status=ready_for_insurer_submission" },
                  { label: "Open insurer queries", count: overview?.open_insurer_queries || 0, href: "/admin/insurance/claims?status=insurer_query_received" },
                  { label: "Approved awaiting settlement", count: overview?.settlements_pending || 0, href: "/admin/insurance/settlements" },
                  { label: "Settlements awaiting verification", count: overview?.settlements_awaiting_verification || 0, href: "/admin/insurance/settlements" },
                  { label: "Refunds awaiting approval", count: overview?.refunds_awaiting_approval || 0, href: "/admin/insurance/refunds" },
                  { label: "Refunds requiring reconciliation", count: overview?.refunds_requiring_reconciliation || 0, href: "/admin/insurance/refunds" },
                  { label: "Documents awaiting scan", count: overview?.docs_pending_scan || 0, href: "/admin/insurance/verification" },
                  { label: "Scan failures", count: overview?.docs_scan_failed || 0, href: "/admin/insurance/verification" },
                  { label: "Quarantined documents", count: overview?.docs_quarantined || 0, href: "/admin/insurance/verification" },
                ].map((item) => {
                  const urgent = item.count > 0;
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={`group flex items-center justify-between rounded-xl border px-3.5 py-3 transition ${
                        urgent
                          ? "border-[#F59E0B]/45 bg-[#FFFBEB] hover:border-[#D97706]"
                          : "border-[#E6E1F6] bg-[#FAF8FF] hover:border-[#5B33D6]"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-2">
                          <span className={`text-xl font-extrabold tabular-nums ${urgent ? "text-[#92400E]" : "text-[#17143A]"}`}>
                            {item.count}
                          </span>
                          {urgent ? (
                            <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#92400E]">
                              Action
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-[12px] font-semibold text-[#4B5565]">{item.label}</div>
                      </div>
                      <ArrowRight
                        className={`h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${
                          urgent ? "text-[#B45309]" : "text-[#5B33D6]"
                        }`}
                      />
                    </Link>
                  );
                })}
              </div>
            </Card>

            {/* Charts */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <ChartCard title="Insurance Claim Trends" subtitle="Submitted, approved & rejected by date">
                {claimTrends.length === 0 ? (
                  <div className="flex h-60 items-center justify-center text-xs text-[#667085]">No claim trend data yet.</div>
                ) : (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={claimTrends} barGap={4}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFEAF8" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#667085" }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#667085" }} axisLine={false} tickLine={false} />
                        <Tooltip
                          contentStyle={{ borderRadius: 12, borderColor: "#E2DAF5", fontSize: 12, boxShadow: "0 8px 24px rgba(69,32,184,0.12)" }}
                        />
                        <Legend wrapperStyle={{ fontSize: 12, paddingTop: 6 }} />
                        <Bar dataKey="submitted" fill="#5B33D6" name="Submitted" radius={[6, 6, 0, 0]} maxBarSize={36} />
                        <Bar dataKey="approved" fill="#16A34A" name="Approved" radius={[6, 6, 0, 0]} maxBarSize={36} />
                        <Bar dataKey="rejected" fill="#DC2626" name="Rejected" radius={[6, 6, 0, 0]} maxBarSize={36} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>

              <ChartCard title="Claim Status Distribution" subtitle="Breakdown across all submitted claims">
                {statusDistribution.length === 0 ? (
                  <div className="flex h-60 items-center justify-center text-xs text-[#667085]">No claims submitted yet.</div>
                ) : (
                  <div className="relative h-60 w-full">
                    <div className="pointer-events-none absolute inset-x-0 top-[41%] flex flex-col items-center justify-center">
                      <span className="text-2xl font-extrabold tabular-nums text-[#17143A]">{claims.length}</span>
                      <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#667085]">Claims</span>
                    </div>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={statusDistribution}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={78}
                          paddingAngle={2}
                        >
                          {statusDistribution.map((_, idx) => (
                            <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ borderRadius: 12, borderColor: "#E2DAF5", fontSize: 12, boxShadow: "0 8px 24px rgba(69,32,184,0.12)" }}
                        />
                        <Legend wrapperStyle={{ fontSize: 11.5 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>

              <ChartCard title="Settlement & Refund Summary" subtitle="Stage-wise amounts in INR (₹)">
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={settlementRefundSummary}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFEAF8" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#667085" }} axisLine={false} tickLine={false} />
                      <YAxis
                        tick={{ fontSize: 11, fill: "#667085" }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `₹${Number(v).toLocaleString("en-IN")}`}
                      />
                      <Tooltip
                        formatter={(val) => [`₹${Number(val || 0).toLocaleString("en-IN")}`, "Amount"]}
                        contentStyle={{ borderRadius: 12, borderColor: "#E2DAF5", fontSize: 12, boxShadow: "0 8px 24px rgba(69,32,184,0.12)" }}
                      />
                      <Bar dataKey="amount" name="Amount (₹)" radius={[6, 6, 0, 0]} maxBarSize={44}>
                        {settlementRefundSummary.map((_, idx) => (
                          <Cell key={idx} fill={SUMMARY_BAR_COLORS[idx % SUMMARY_BAR_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            </div>

            {/* Recent Claims Table (20 per page, newest first) */}
            <Card className="p-5 shadow-[0_6px_22px_rgba(69,32,184,0.05)]">
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-[#17143A]">Recent Claims</h2>
                  <p className="text-xs font-medium text-[#667085]">
                    Newest claims appear first · Showing{" "}
                    {sortedClaims.length === 0
                      ? "0"
                      : `${(safeClaimPage - 1) * RECENT_CLAIMS_PAGE_SIZE + 1}–${Math.min(
                          safeClaimPage * RECENT_CLAIMS_PAGE_SIZE,
                          sortedClaims.length
                        )}`}{" "}
                    of {sortedClaims.length}
                  </p>
                </div>
                <Link href="/admin/insurance/claims" className="text-xs font-bold text-[#4520B8] hover:underline">
                  View All Claims →
                </Link>
              </div>
              {sortedClaims.length === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="h-6 w-6 text-[#4520B8]" />}
                  title="No insurance claims yet"
                  description="Patient-submitted claims will appear here automatically."
                />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E6E1F6] bg-[#FAF8FF] text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                          <th className="py-2.5 pl-3 pr-3">Claim ID</th>
                          <th className="py-2.5 pr-3">Patient</th>
                          <th className="py-2.5 pr-3">Insurer</th>
                          <th className="py-2.5 pr-3">Requested</th>
                          <th className="py-2.5 pr-3">Claim Status</th>
                          <th className="py-2.5 pr-3">Settlement</th>
                          <th className="py-2.5 pr-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedClaims.map((c) => (
                          <tr key={c.id} className="border-b border-[#F2EEFF] transition hover:bg-[#FAF8FF]">
                            <td className="py-3 pl-3 pr-3 font-extrabold text-[#17143A]">{c.claim_number}</td>
                            <td className="py-3 pr-3 font-medium text-[#344054]">
                              {patientMap[c.patient_id] || `Patient #${c.patient_id}`}
                            </td>
                            <td className="py-3 pr-3 text-[#4B5565]">{c.insurer_name}</td>
                            <td className="py-3 pr-3 font-bold tabular-nums text-[#17143A]">
                              {formatInrFromPaise(c.requested_claim_paise)}
                            </td>
                            <td className="py-3 pr-3">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${insStatusBadgeClass(c.claim_status)}`}>
                                {formatInsStatus(c.claim_status)}
                              </span>
                            </td>
                            <td className="py-3 pr-3">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${insStatusBadgeClass(c.settlement_status)}`}>
                                {formatInsStatus(c.settlement_status)}
                              </span>
                            </td>
                            <td className="py-3 pr-3 text-right">
                              <Link
                                href={`/admin/insurance/claims/${c.id}`}
                                className="inline-flex items-center rounded-lg bg-[#EDE7FF] px-2.5 py-1 text-[11px] font-bold text-[#4520B8] transition hover:bg-[#DDD3FF]"
                              >
                                View Details
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination (20 per page) */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2EEFF] pt-3">
                    <span className="text-xs font-semibold text-[#667085]">
                      Page {safeClaimPage} of {totalClaimPages} · 20 claims per page
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={safeClaimPage <= 1}
                        onClick={() => setClaimsPage((p) => Math.max(1, p - 1))}
                      >
                        <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                        Prev
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={safeClaimPage >= totalClaimPages}
                        onClick={() => setClaimsPage((p) => Math.min(totalClaimPages, p + 1))}
                      >
                        Next
                        <ChevronRight className="ml-1 h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
