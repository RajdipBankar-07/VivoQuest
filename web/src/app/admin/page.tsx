"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  CheckCircle2,
  Clock,
  Database,
  Download,
  HardDrive,
  Info,
  Mail,
  Search,
  Server,
  ShieldAlert,
  Users,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import { Card, EmptyState, ErrorState, Skeleton, StatusChip } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell, formatInr } from "@/lib/formatters";

const OverviewCharts = dynamic(() => import("@/components/admin/OverviewCharts"), {
  ssr: false,
  loading: () => (
    <div className="grid gap-6 lg:grid-cols-12">
      <Skeleton className="h-72 rounded-[20px] lg:col-span-8" />
      <Skeleton className="h-72 rounded-[20px] lg:col-span-4" />
    </div>
  ),
});

interface OverviewPayload {
  timezone: string;
  server_time_ist: string;
  needs_action: {
    extra_care_requests: number;
    unassigned_visits: number;
    plans_waiting_approval: number;
    open_support_tickets: number;
    cover_requests: number;
    open_concerns: number;
  };
  kpis: {
    visits_today: number;
    visits_yesterday: number;
    visits_this_week: number;
    active_patients: number;
    completed_this_month: number;
    revenue_this_month_inr: number;
  };
  daily_series: { date: string; visits: number; revenue_inr: number }[];
  visits_by_status: { status: string; count: number }[];
  total_visits: number;
  todays_visits: {
    visit_id: number;
    time: string;
    patient_label: string;
    nurse_name: string;
    status: string;
  }[];
  todays_visits_total: number;
  team_workload: {
    daily_limit: number;
    nursing_count: number;
    non_nursing_count: number;
    on_duty_count: number;
    free_today_count: number;
    nursing_top5: { staff_id: number; name: string; visits: number }[];
    non_nursing_top5: { staff_id: number; name: string; visits: number }[];
  };
  important_events: {
    id: number;
    created_at: string | null;
    readable_action: string;
    target: string;
    result: string;
    is_security_event: boolean;
  }[];
  system_status: {
    server: string;
    database: string;
    email_sending: string;
    last_backup: string;
  };
}

function getIstGreeting(firstName: string): { greeting: string; dateStr: string } {
  const now = new Date();
  const hourStr = now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false });
  const hr = parseInt(hourStr, 10) || 9;
  const part = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const dateStr = now.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return { greeting: `${part}, ${firstName}`, dateStr };
}

function useCountUp(target: number, reduceMotion: boolean, animateOnceRef: React.MutableRefObject<boolean>): number {
  const [val, setVal] = useState(target);
  useEffect(() => {
    if (reduceMotion || animateOnceRef.current) {
      setVal(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const dur = 580;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(target * eased));
      if (p < 1) frame = requestAnimationFrame(step);
      else animateOnceRef.current = true;
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, reduceMotion, animateOnceRef]);
  return val;
}

export default function AdminOverviewPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [workloadTab, setWorkloadTab] = useState<"nursing" | "non_nursing">("nursing");
  const [staffSearch, setStaffSearch] = useState("");
  const [reduceMotion, setReduceMotion] = useState(false);
  const animatedRef = useRef(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      setReduceMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
  }, []);

  const loadOverview = useCallback(
    async (token: string, silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await fetch(`${API_URL}/admin/analytics/overview`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) {
          setError("Could not load overview metrics. Please try again.");
          return;
        }
        setData(await res.json());
      } catch {
        setError("Could not reach backend server.");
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
    loadOverview(sess.token, false);
    const id = window.setInterval(() => loadOverview(sess.token, true), 60_000);
    return () => window.clearInterval(id);
  }, [loadOverview, router]);

  function handleDownloadCsv() {
    if (!data) return;
    const rows: [string, string | number][] = [
      ["Metric", "Value"],
      ["Timezone", data.timezone],
      ["Extra care requests", data.needs_action.extra_care_requests],
      ["Unassigned visits", data.needs_action.unassigned_visits],
      ["Plans waiting approval", data.needs_action.plans_waiting_approval],
      ["Open support tickets", data.needs_action.open_support_tickets],
      ["Cover requests", data.needs_action.cover_requests],
      ["Open concerns", data.needs_action.open_concerns],
      ["Visits today (IST)", data.kpis.visits_today],
      ["Visits this week (IST)", data.kpis.visits_this_week],
      ["Active patients", data.kpis.active_patients],
      ["Completed this month (IST)", data.kpis.completed_this_month],
      ["Revenue this month (INR)", data.kpis.revenue_this_month_inr],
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

  const firstName = (userName || "Admin").trim().split(/\s+/)[0];
  const { greeting, dateStr } = getIstGreeting(firstName);

  const kpis = data?.kpis;
  const visitsTodayAnim = useCountUp(kpis?.visits_today ?? 0, reduceMotion, animatedRef);
  const activePatientsAnim = useCountUp(kpis?.active_patients ?? 0, reduceMotion, animatedRef);
  const completedMonthAnim = useCountUp(kpis?.completed_this_month ?? 0, reduceMotion, animatedRef);
  const revenueMonthAnim = useCountUp(kpis?.revenue_this_month_inr ?? 0, reduceMotion, animatedRef);

  const actionCards = data
    ? [
        { label: "Extra care requests", count: data.needs_action.extra_care_requests, href: "/admin/care-requests" },
        { label: "Unassigned visits", count: data.needs_action.unassigned_visits, href: "/admin/visits" },
        { label: "Plans waiting approval", count: data.needs_action.plans_waiting_approval, href: "/admin/patients" },
        { label: "Open support tickets", count: data.needs_action.open_support_tickets, href: "/admin/support" },
        { label: "Cover requests", count: data.needs_action.cover_requests, href: "/admin/covers" },
        ...(data.needs_action.open_concerns > 0
          ? [{ label: "Open concerns", count: data.needs_action.open_concerns, href: "/admin/concerns" }]
          : []),
      ]
    : [];

  const workloadList = data
    ? (workloadTab === "nursing" ? data.team_workload.nursing_top5 : data.team_workload.non_nursing_top5).filter((s) =>
        !staffSearch.trim() ? true : s.name.toLowerCase().includes(staffSearch.trim().toLowerCase())
      )
    : [];

  const deltaVisits =
    kpis && kpis.visits_yesterday > 0
      ? Math.round(((kpis.visits_today - kpis.visits_yesterday) / kpis.visits_yesterday) * 100)
      : null;

  return (
    <AppShell
      title="Overview"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      {/* 1. HEADER */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#4520B8]">
            PLATFORM OVERVIEW
          </div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#17143A] sm:text-[30px]">
            {greeting}
          </h1>
          <p className="mt-1 text-xs font-medium text-[#667085] sm:text-sm">
            {dateStr} · Indian time
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/admin/activity-log"
            className="inline-flex items-center gap-2 rounded-xl border border-[#DDD6F3] bg-white px-4 py-2.5 text-sm font-bold text-[#17143A] shadow-xs transition hover:bg-[#FAF9FE]"
          >
            <Activity className="h-4 w-4 text-[#4520B8]" />
            Activity log
          </Link>
          <button
            type="button"
            disabled={!data}
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4520B8] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#3A1A9C] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Download summary
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6">
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) loadOverview(sess.token, false);
            }}
          />
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-[18px]" />
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 rounded-[20px]" />
            ))}
          </div>
          <Skeleton className="h-72 rounded-[20px]" />
        </div>
      ) : (
        data && (
          <div className="space-y-6">
            {/* 2. NEEDS YOUR ACTION TODAY */}
            <section aria-label="Needs your action today">
              <h2 className="mb-3 text-sm font-bold text-[#17143A]">Needs your action today</h2>
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                {actionCards.map((c) => {
                  const needs = c.count > 0;
                  return (
                    <Link
                      key={c.label}
                      href={c.href}
                      className={`group rounded-[18px] border p-4 transition duration-200 motion-reduce:transition-none hover:-translate-y-0.5 hover:shadow-md ${
                        needs
                          ? "border-[#FEDF89] bg-[#FFF8EB]"
                          : "border-[#ABEFC6] bg-[#F2FBF7]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#17143A]">{c.label}</span>
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            needs ? "bg-[#D97706]" : "bg-[#18845B]"
                          }`}
                        />
                      </div>
                      <div className="mt-2 text-2xl font-extrabold text-[#17143A]">{c.count}</div>
                      <div
                        className={`mt-1 text-[11px] font-bold ${
                          needs ? "text-[#8A4B00]" : "text-[#18845B]"
                        }`}
                      >
                        {needs ? "Needs review" : "Clear"}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* 3. KPI ROW (4 cards) */}
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Key metrics">
              <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-[0_8px_30px_rgba(43,21,135,0.04)] transition duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">VISITS TODAY</div>
                <div className="mt-2 text-3xl font-extrabold text-[#17143A]">{visitsTodayAnim}</div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#F3EFFE] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8]">
                    {data.kpis.visits_this_week} this week
                  </span>
                  {deltaVisits !== null && (
                    <span className="rounded-full bg-[#ECFDF3] px-2.5 py-0.5 text-[11px] font-bold text-[#18845B]">
                      {deltaVisits >= 0 ? `+${deltaVisits}%` : `${deltaVisits}%`} vs yesterday
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-[0_8px_30px_rgba(43,21,135,0.04)] transition duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">ACTIVE PATIENTS</div>
                <div className="mt-2 text-3xl font-extrabold text-[#17143A]">{activePatientsAnim}</div>
                <div className="mt-2.5">
                  <span className="rounded-full bg-[#F3EFFE] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8]">
                    Registered records
                  </span>
                </div>
              </div>

              <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-[0_8px_30px_rgba(43,21,135,0.04)] transition duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">COMPLETED THIS MONTH</div>
                <div className="mt-2 text-3xl font-extrabold text-[#17143A]">{completedMonthAnim}</div>
                <div className="mt-2.5">
                  <span className="rounded-full bg-[#F3EFFE] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8]">
                    IST month
                  </span>
                </div>
              </div>

              <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-[0_8px_30px_rgba(43,21,135,0.04)] transition duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                    REVENUE THIS MONTH
                  </span>
                  <span
                    title="Extra care paid payments + Store paid orders (in INR)"
                    aria-label="Extra care paid payments plus Store paid orders in INR"
                    className="text-[#667085] cursor-help"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="mt-2 text-3xl font-extrabold text-[#17143A]">
                  {formatInr(revenueMonthAnim)}
                </div>
                <div className="mt-2.5">
                  <span className="rounded-full bg-[#F3EFFE] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8]">
                    Extra care + store
                  </span>
                </div>
              </div>
            </section>

            {/* 4. CHART ROW */}
            <OverviewCharts
              totalVisits={data.total_visits}
              dailySeries={data.daily_series}
              visitsByStatus={data.visits_by_status}
              reduceMotion={reduceMotion}
            />

            {/* 5. TODAY'S VISITS + TEAM WORKLOAD */}
            <div className="grid gap-6 lg:grid-cols-12">
              <Card
                title="Today's visits"
                subtitle={`Next ${data.todays_visits.length} of ${data.todays_visits_total} visits today (IST)`}
                action={
                  <Link href="/admin/visits" className="text-xs font-bold text-[#4520B8] hover:underline">
                    View all {data.todays_visits_total}
                  </Link>
                }
                className="lg:col-span-7"
              >
                {data.todays_visits.length === 0 ? (
                  <EmptyState
                    icon={<Clock className="h-5 w-5" />}
                    title="No visits scheduled today"
                    description="Today's IST visits will appear here."
                  />
                ) : (
                  <ul className="divide-y divide-[#F1EEFA]">
                    {data.todays_visits.map((v) => {
                      const unassigned = v.nurse_name === "Not assigned";
                      return (
                        <li key={v.visit_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                          <div className="flex items-center gap-3 text-sm">
                            <span className="w-16 font-bold text-[#17143A]">{v.time}</span>
                            <span className="font-semibold text-[#17143A]">{v.patient_label}</span>
                            <span className="text-[#667085]">· {v.nurse_name}</span>
                          </div>
                          {unassigned ? (
                            <span className="rounded-full border border-[#FEDF89] bg-[#FFFAEB] px-2.5 py-0.5 text-xs font-bold text-[#8A4B00]">
                              Needs nurse
                            </span>
                          ) : (
                            <StatusChip status={v.status} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>

              <Card
                title="Team workload"
                subtitle={`Busiest first · Top 5 of ${data.team_workload.nursing_count + data.team_workload.non_nursing_count} staff`}
                action={
                  <Link href="/admin/team-workload" className="text-xs font-bold text-[#4520B8] hover:underline">
                    View all
                  </Link>
                }
                className="lg:col-span-5"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setWorkloadTab("nursing")}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                        workloadTab === "nursing"
                          ? "bg-[#4520B8] text-white"
                          : "border border-[#E8E3F7] bg-[#FAF9FE] text-[#4A4766]"
                      }`}
                    >
                      Nursing {data.team_workload.nursing_count}
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorkloadTab("non_nursing")}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                        workloadTab === "non_nursing"
                          ? "bg-[#4520B8] text-white"
                          : "border border-[#E8E3F7] bg-[#FAF9FE] text-[#4A4766]"
                      }`}
                    >
                      Non-nursing {data.team_workload.non_nursing_count}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                    <span className="rounded-full bg-[#ECFDF3] px-2.5 py-0.5 text-[#18845B]">
                      ● On duty {data.team_workload.on_duty_count}
                    </span>
                    <span className="rounded-full bg-[#F3EFFE] px-2.5 py-0.5 text-[#4520B8]">
                      Free {data.team_workload.free_today_count}
                    </span>
                  </div>

                  {workloadList.length === 0 ? (
                    <EmptyState
                      icon={<Users className="h-5 w-5" />}
                      title="No matching staff"
                      description="No active staff found in this category."
                    />
                  ) : (
                    <div className="space-y-2.5 pt-1">
                      {workloadList.map((s) => {
                        const over = s.visits > data.team_workload.daily_limit;
                        const pct = Math.min(100, Math.round((s.visits / Math.max(data.team_workload.daily_limit + 2, 1)) * 100));
                        return (
                          <div key={s.staff_id} className="grid grid-cols-12 items-center gap-2 text-xs">
                            <span className="col-span-4 truncate font-semibold text-[#17143A]">{s.name}</span>
                            <div className="col-span-7 h-2.5 overflow-hidden rounded-full bg-[#F3EFFE]">
                              <div
                                className={`h-full rounded-full transition-all duration-500 motion-reduce:transition-none ${
                                  over ? "bg-[#B42318]" : "bg-[#4520B8]"
                                }`}
                                style={{ width: `${Math.max(pct, s.visits > 0 ? 12 : 4)}%` }}
                              />
                            </div>
                            <span className={`col-span-1 text-right font-bold ${over ? "text-[#B42318]" : "text-[#17143A]"}`}>
                              {s.visits}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="relative pt-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]" />
                    <input
                      type="search"
                      value={staffSearch}
                      onChange={(e) => setStaffSearch(e.target.value)}
                      placeholder="Search staff by name"
                      aria-label="Search top staff by name"
                      className="w-full rounded-xl border border-[#E8E3F7] bg-[#FAF9FE] py-1.5 pl-8 pr-3 text-xs text-[#17143A] placeholder:text-[#667085] focus:border-[#4520B8] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </Card>
            </div>

            {/* 6. IMPORTANT EVENTS + SYSTEM STATUS & QUICK ACTIONS */}
            <div className="grid gap-6 lg:grid-cols-12">
              <Card
                title="Important events"
                subtitle="Only security & financial changes. Sign-ins are in the activity log."
                action={
                  <Link href="/admin/activity-log" className="text-xs font-bold text-[#4520B8] hover:underline">
                    View full activity log
                  </Link>
                }
                className="lg:col-span-7"
              >
                {data.important_events.length === 0 ? (
                  <EmptyState
                    icon={<ShieldAlert className="h-5 w-5" />}
                    title="No security events yet"
                    description="Price changes, failed sign-ins, refunds, and deletes will appear here."
                  />
                ) : (
                  <ul className="divide-y divide-[#F1EEFA]">
                    {data.important_events.map((ev) => (
                      <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              ev.result === "Blocked" ? "bg-[#B42318]" : "bg-[#4520B8]"
                            }`}
                          />
                          <span className="font-semibold text-[#17143A]">{ev.readable_action}</span>
                          <span className="text-xs text-[#667085]">({ev.target})</span>
                        </div>
                        <span className="text-xs text-[#667085]">
                          {ev.created_at
                            ? new Date(ev.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                            : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <div className="space-y-6 lg:col-span-5">
                <Card
                  title="System status"
                  subtitle="Checked from live health"
                  action={
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        data.system_status.server === "Working" && data.system_status.database === "Working"
                          ? "bg-[#ECFDF5] text-[#18845B]"
                          : "bg-[#FEF2F2] text-[#B42318]"
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          data.system_status.server === "Working" && data.system_status.database === "Working"
                            ? `bg-[#18845B] ${reduceMotion ? "" : "animate-pulse"}`
                            : "bg-[#B42318]"
                        }`}
                        aria-hidden="true"
                      />
                      {data.system_status.server === "Working" && data.system_status.database === "Working"
                        ? "Core live"
                        : "Check needed"}
                    </span>
                  }
                >
                  <div className="space-y-2.5">
                    {[
                      {
                        label: "Server",
                        hint: "API runtime",
                        value: data.system_status.server,
                        icon: Server,
                        tone:
                          data.system_status.server === "Working"
                            ? "ok"
                            : "bad",
                      },
                      {
                        label: "Database",
                        hint: "PostgreSQL",
                        value: data.system_status.database,
                        icon: Database,
                        tone:
                          data.system_status.database === "Working"
                            ? "ok"
                            : "bad",
                      },
                      {
                        label: "Email sending",
                        hint: "SMTP alerts",
                        value: data.system_status.email_sending,
                        icon: Mail,
                        tone:
                          data.system_status.email_sending === "Configured"
                            ? "ok"
                            : "warn",
                      },
                      {
                        label: "Last backup",
                        hint: "Snapshot record",
                        value: data.system_status.last_backup,
                        icon: HardDrive,
                        tone:
                          data.system_status.last_backup === "Not recorded"
                            ? "neutral"
                            : "ok",
                      },
                    ].map((row) => {
                      const Icon = row.icon;
                      const iconBox =
                        row.tone === "ok"
                          ? "bg-[#ECFDF5] text-[#18845B]"
                          : row.tone === "bad"
                            ? "bg-[#FEF2F2] text-[#B42318]"
                            : row.tone === "warn"
                              ? "bg-[#FFF4E5] text-[#8A4B00]"
                              : "bg-[#F3EFFE] text-[#4520B8]";
                      const pillStyle =
                        row.tone === "ok"
                          ? "bg-[#ECFDF5] text-[#18845B] border-[#A7F3D0]"
                          : row.tone === "bad"
                            ? "bg-[#FEF2F2] text-[#B42318] border-[#FECACA]"
                            : row.tone === "warn"
                              ? "bg-[#FFF4E5] text-[#8A4B00] border-[#FDE68A]"
                              : "bg-[#F4F3FA] text-[#4B5565] border-[#E4DFF5]";
                      const dotStyle =
                        row.tone === "ok"
                          ? "bg-[#18845B]"
                          : row.tone === "bad"
                            ? "bg-[#B42318]"
                            : row.tone === "warn"
                              ? "bg-[#D97706]"
                              : "bg-[#667085]";
                      return (
                        <div
                          key={row.label}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-[#EFEAFF] bg-[#FAF8FF] px-3.5 py-2.5 transition-colors hover:border-[#DDD5FA] hover:bg-white"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconBox}`}
                              aria-hidden="true"
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#17143A]">{row.label}</p>
                              <p className="text-[11px] font-medium text-[#667085]">{row.hint}</p>
                            </div>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${pillStyle}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} aria-hidden="true" />
                            {row.value}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#EFEAFF] pt-2.5 text-[11px] text-[#667085]">
                    <span>
                      IST{" "}
                      {new Date(data.server_time_ist).toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <Link href="/admin/settings" className="font-bold text-[#4520B8] hover:underline">
                      Settings
                    </Link>
                  </div>
                </Card>

                <Card title="Quick actions">
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/admin/visits"
                      className="rounded-xl bg-[#F3EFFE] px-3.5 py-2 text-xs font-bold text-[#4520B8] hover:bg-[#EAE4FF]"
                    >
                      Assign a visit
                    </Link>
                    <Link
                      href="/admin/nurses"
                      className="rounded-xl bg-[#F3EFFE] px-3.5 py-2 text-xs font-bold text-[#4520B8] hover:bg-[#EAE4FF]"
                    >
                      Add a nurse
                    </Link>
                    <Link
                      href="/admin/patients"
                      className="rounded-xl bg-[#F3EFFE] px-3.5 py-2 text-xs font-bold text-[#4520B8] hover:bg-[#EAE4FF]"
                    >
                      Approve plans
                    </Link>
                  </div>
                </Card>
              </div>
            </div>
          </div>
        )
      )}
    </AppShell>
  );
}
