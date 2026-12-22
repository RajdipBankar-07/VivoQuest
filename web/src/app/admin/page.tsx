"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileText,
  IndianRupee,
  MessageSquare,
  RefreshCw,
  Users,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  EmptyState,
  ErrorState,
  KpiCard,
  PageHeader,
  Skeleton,
  StatusChip,
  Card,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

const OverviewCharts = dynamic(() => import("@/components/admin/OverviewCharts"), {
  ssr: false,
  loading: () => (
    <div className="grid gap-6 lg:grid-cols-12">
      <Skeleton className="h-64 rounded-[20px] lg:col-span-8" />
      <Skeleton className="h-64 rounded-[20px] lg:col-span-4" />
    </div>
  ),
});

interface OverviewData {
  stats: {
    total_patients: number;
    plans_waiting_approval: number;
    visits_today: number;
    unassigned_visits: number;
    confirmed_visits_this_week: number;
    completed_visits_this_month: number;
    store_clicks: number;
  };
  needs_attention: {
    unassigned_visits: {
      visit_id: number;
      patient_id: number;
      patient_name: string;
      visit_date: string;
      visit_time: string;
    }[];
    plans_waiting: {
      plan_id: number;
      patient_id: number;
      patient_name: string;
      created_at: string;
    }[];
    stale_proposed_visits: {
      visit_id: number;
      patient_id: number;
      patient_name: string;
      visit_date: string;
      status: string;
      updated_at: string;
    }[];
  };
  recent_activity: {
    id: number;
    action: string;
    message: string;
    created_at: string;
  }[];
}

interface AnalyticsData {
  timezone: string;
  counts: {
    open_support_tickets: number;
    extra_care_requests: number;
    cover_requests: number;
    open_concerns: number;
    paid_payments_inr: number;
    total_visits: number;
  };
  visits_series: { date: string; current: number; previous: number }[];
  visits_by_status: { status: string; count: number }[];
  orders_series: { date: string; store_orders: number; payments_inr: number }[];
  nurse_workload: { name: string; visits: number }[];
}

function csvSafeCell(val: string | number): string {
  const s = String(val ?? "");
  const needsGuard = /^[=+\-@\t\r]/.test(s);
  const guarded = needsGuard ? `'${s}` : s;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export default function AdminOverviewPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [data, setData] = useState<OverviewData | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAll = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const [ovRes, anRes] = await Promise.all([
          fetch(`${API_URL}/admin/overview`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/admin/analytics/overview`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        if (ovRes.status === 401 || ovRes.status === 403 || anRes.status === 401 || anRes.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!ovRes.ok || !anRes.ok) {
          setError("Could not load overview metrics. Please try again.");
          return;
        }
        setData(await ovRes.json());
        setAnalytics(await anRes.json());
      } catch {
        setError("Could not connect to the backend server.");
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
    loadAll(sess.token);
  }, [loadAll, router]);

  function handleDownloadCsv() {
    if (!data || !analytics) return;
    const rows: [string, string | number][] = [
      ["Metric", "Value"],
      ["Timezone", analytics.timezone],
      ["Total Patients", data.stats.total_patients],
      ["Plans Waiting Approval", data.stats.plans_waiting_approval],
      ["Visits Today (IST)", data.stats.visits_today],
      ["Unassigned Visits", data.stats.unassigned_visits],
      ["Confirmed This Week (IST)", data.stats.confirmed_visits_this_week],
      ["Completed This Month (IST)", data.stats.completed_visits_this_month],
      ["Store Clicks", data.stats.store_clicks],
      ["Open Support Tickets", analytics.counts.open_support_tickets],
      ["Extra Care Requests", analytics.counts.extra_care_requests],
      ["Cover Requests", analytics.counts.cover_requests],
      ["Open Concerns", analytics.counts.open_concerns],
      ["Paid Payments (INR)", analytics.counts.paid_payments_inr],
    ];
    const csv = rows.map(([k, v]) => `${csvSafeCell(k)},${csvSafeCell(v)}`).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vivoquest_operations_summary.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const visitSpark = analytics?.visits_series.map((d) => d.current) || [];

  const attentionCount = data
    ? data.needs_attention.unassigned_visits.length +
      data.needs_attention.plans_waiting.length +
      data.needs_attention.stale_proposed_visits.length
    : 0;

  return (
    <AppShell
      title="Operations center"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="PLATFORM OVERVIEW"
        title="Operations center"
        subtitle="Live metrics in Indian Standard Time (IST) from your backend."
        action={
          <button
            type="button"
            disabled={!data || !analytics}
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4520B8] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#3A1A9C] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Download summary
          </button>
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) loadAll(sess.token);
            }}
          />
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="rounded-[20px] border border-[#E8E3F7] bg-white p-5">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="mt-4 h-8 w-16" />
                <Skeleton className="mt-4 h-4 w-24" />
              </div>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-12">
            <Skeleton className="h-72 rounded-[20px] lg:col-span-8" />
            <Skeleton className="h-72 rounded-[20px] lg:col-span-4" />
          </div>
        </div>
      ) : (
        data &&
        analytics && (
          <div className="space-y-6">
            {/* Real KPI Grid */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard
                label="TOTAL PATIENTS"
                value={data.stats.total_patients}
                changeLabel="Active records"
                tone="neutral"
                icon={<Users className="h-4 w-4" />}
              />
              <KpiCard
                label="VISITS TODAY (IST)"
                value={data.stats.visits_today}
                changeLabel={`${data.stats.confirmed_visits_this_week} this week`}
                tone="success"
                sparkline={visitSpark}
                icon={<Clock className="h-4 w-4" />}
              />
              <KpiCard
                label="UNASSIGNED VISITS"
                value={data.stats.unassigned_visits}
                changeLabel={data.stats.unassigned_visits > 0 ? "Action needed" : "All assigned"}
                tone={data.stats.unassigned_visits > 0 ? "danger" : "success"}
                icon={<AlertTriangle className="h-4 w-4" />}
              />
              <KpiCard
                label="COMPLETED THIS MONTH"
                value={data.stats.completed_visits_this_month}
                changeLabel="IST month"
                tone="success"
                icon={<CheckCircle2 className="h-4 w-4" />}
              />
              <KpiCard
                label="PLANS WAITING APPROVAL"
                value={data.stats.plans_waiting_approval}
                changeLabel={data.stats.plans_waiting_approval > 0 ? "Needs review" : "Clear"}
                tone={data.stats.plans_waiting_approval > 0 ? "warning" : "neutral"}
                icon={<FileText className="h-4 w-4" />}
              />
              <KpiCard
                label="OPEN SUPPORT TICKETS"
                value={analytics.counts.open_support_tickets}
                changeLabel={`${analytics.counts.cover_requests} cover req`}
                tone={analytics.counts.open_support_tickets > 0 ? "warning" : "neutral"}
                icon={<MessageSquare className="h-4 w-4" />}
              />
              <KpiCard
                label="EXTRA CARE REQUESTS"
                value={analytics.counts.extra_care_requests}
                changeLabel={`${analytics.counts.open_concerns} open concerns`}
                tone="neutral"
                icon={<ClipboardList className="h-4 w-4" />}
              />
              <KpiCard
                label="PAID PAYMENTS (INR)"
                value={`₹${analytics.counts.paid_payments_inr.toLocaleString("en-IN")}`}
                changeLabel={`${data.stats.store_clicks} store clicks`}
                tone="success"
                icon={<IndianRupee className="h-4 w-4" />}
              />
            </div>

            {/* Lazy-loaded Recharts Analytics */}
            <OverviewCharts
              totalVisits={analytics.counts.total_visits}
              visitsSeries={analytics.visits_series}
              visitsByStatus={analytics.visits_by_status}
              ordersSeries={analytics.orders_series}
              nurseWorkload={analytics.nurse_workload}
            />

            {/* Needs Attention & Recent Activity */}
            <div className="grid gap-6 lg:grid-cols-12">
              <Card
                title="Needs attention"
                subtitle="Unassigned visits, draft plans, and pending proposals"
                action={
                  <Link
                    href="/admin/visits"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] px-3 py-1.5 text-xs font-bold text-[#4520B8] hover:border-[#4520B8]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Open Visits
                  </Link>
                }
                className="lg:col-span-7"
              >
                {attentionCount === 0 ? (
                  <EmptyState
                    icon={<CheckCircle2 className="h-5 w-5" />}
                    title="Everything is on track"
                    description="No unassigned visits, pending plans, or overdue proposals right now."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {data.needs_attention.unassigned_visits.map((v) => (
                      <div
                        key={`u-${v.visit_id}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3"
                      >
                        <div>
                          <div className="text-sm font-bold text-[#17143A]">{v.patient_name}</div>
                          <div className="text-xs text-[#667085]">
                            Unassigned visit · {v.visit_date} at {v.visit_time}
                          </div>
                        </div>
                        <Link href="/admin/visits" className="text-xs font-bold text-[#B42318] underline">
                          Assign nurse →
                        </Link>
                      </div>
                    ))}
                    {data.needs_attention.plans_waiting.map((p) => (
                      <div
                        key={`p-${p.plan_id}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] px-4 py-3"
                      >
                        <div>
                          <div className="text-sm font-bold text-[#17143A]">{p.patient_name}</div>
                          <div className="text-xs text-[#667085]">Care plan waiting doctor approval</div>
                        </div>
                        <StatusChip status="DRAFT" />
                      </div>
                    ))}
                    {data.needs_attention.stale_proposed_visits.map((v) => (
                      <div
                        key={`s-${v.visit_id}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] px-4 py-3"
                      >
                        <div>
                          <div className="text-sm font-bold text-[#17143A]">{v.patient_name}</div>
                          <div className="text-xs text-[#667085]">Proposal overdue · {v.visit_date}</div>
                        </div>
                        <StatusChip status={v.status} />
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card
                title="Recent activity"
                subtitle="Latest actions recorded in the audit log"
                className="lg:col-span-5"
              >
                {data.recent_activity.length === 0 ? (
                  <EmptyState
                    icon={<Clock className="h-5 w-5" />}
                    title="No recent activity"
                    description="Audit log events will appear here."
                  />
                ) : (
                  <ul className="divide-y divide-[#F1EEFA]">
                    {data.recent_activity.map((ev) => (
                      <li key={ev.id} className="py-2.5">
                        <div className="text-sm font-semibold text-[#17143A]">{ev.message}</div>
                        <div className="mt-0.5 text-xs text-[#667085]">
                          {new Date(ev.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </div>
        )
      )}
    </AppShell>
  );
}
