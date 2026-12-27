"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Download, Info } from "lucide-react";
import AppShell from "@/components/AppShell";
import { ErrorState, Skeleton } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell } from "@/lib/formatters";

const OverviewCharts = dynamic(() => import("@/components/admin/OverviewCharts"), {
  ssr: false,
  loading: () => (
    <div className="grid gap-6 lg:grid-cols-12">
      <Skeleton className="h-72 rounded-[20px] lg:col-span-8" />
      <Skeleton className="h-72 rounded-[20px] lg:col-span-4" />
    </div>
  ),
});

type RangeKey = "today" | "7d" | "30d";

interface OverviewPayload {
  timezone: string;
  server_time_ist: string;
  needs_action: {
    extra_care_requests: number;
    unassigned_visits: number;
    plans_waiting_approval: number;
    plans_to_schedule: number;
    open_support_tickets: number;
    cover_requests: number;
    open_concerns: number;
    overdue_service_leads?: number;
    cases_waiting_confirmation?: number;
    payment_links_expiring_soon?: number;
  };
  service_leads_sla?: {
    total_in_range: number;
    called_within_2h: number;
    called_within_2h_pct: number | null;
    overdue_count: number;
  };
  kpis: {
    visits_today: number;
    visits_yesterday: number;
    visits_this_week: number;
    active_patients: number;
    completed_this_month: number;
    revenue_this_month_inr: number;
  };
  sparklines: {
    visits: number[];
    completed: number[];
    revenue: number[];
  };
  daily_series: { date: string; visits: number; previous_visits: number; revenue_inr: number }[];
  visits_by_status: { status: string; count: number }[];
  visits_by_city: { city: string; count: number }[];
  extra_care_pipeline: { stage: string; count: number }[];
  visit_completion: { scheduled: number; completed_with_report: number; rate_percent: number };
  support_by_sender: { series: { sender: string; count: number }[]; oldest_open_label: string };
  revenue_split: { extra_care_inr: number; store_inr: number };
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
  system_status: {
    server: string;
    database: string;
    email_sending: string;
    last_backup: string;
    checked_at_ist: string;
  };
}

function getIstGreeting(fullName: string): { greeting: string; dateStr: string } {
  const now = new Date();
  const hourStr = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    hour12: false,
  }).format(now);
  const h = Number(hourStr) || 9;
  const salutation = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const words = (fullName || "").trim().split(/\s+/).filter(Boolean);
  const firstWord = words.find((w) => w.toLowerCase() !== "vivoquest") || "Admin";
  const dateStr = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
  return { greeting: `${salutation}, ${firstWord}`, dateStr };
}

function Sparkline({ values }: { values: number[] }) {
  if (!values || values.length < 2) return null;
  const max = Math.max(1, ...values);
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * 72;
      const y = 24 - (v / max) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox="0 0 72 26" className="h-6 w-18 shrink-0" aria-hidden="true">
      <polyline fill="none" stroke="#6D42E8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
}

function AnimatedNumber({ value, reduceMotion, prefix = "" }: { value: number; reduceMotion: boolean; prefix?: string }) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef<number | null>(null);

  useEffect(() => {
    if (reduceMotion || prevRef.current !== null) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }
    prevRef.current = value;
    const start = performance.now();
    const dur = 550;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      setDisplay(Math.round(value * p));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduceMotion]);

  return (
    <span>
      {prefix}
      {display.toLocaleString("en-IN")}
    </span>
  );
}

export default function AdminOverviewPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [range, setRange] = useState<RangeKey>("7d");
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("vq_overview_range");
      if (saved === "today" || saved === "7d" || saved === "30d") setRange(saved);
    } catch {}
    if (typeof window !== "undefined" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      setReduceMotion(mq.matches);
      const onChange = (e: MediaQueryListEvent) => setReduceMotion(e.matches);
      mq.addEventListener?.("change", onChange);
      return () => mq.removeEventListener?.("change", onChange);
    }
  }, []);

  const load = useCallback(
    async (token: string, r: RangeKey, isRefresh = false) => {
      if (!isRefresh) setLoading(true);
      setError("");
      try {
        const res = await fetch(`${API_URL}/admin/analytics/overview?range=${r}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) throw new Error("Could not load overview metrics.");
        setData(await res.json());
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load overview metrics.");
      } finally {
        if (!isRefresh) setLoading(false);
      }
    },
    [router],
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      clearSessionAndRedirect(router);
      return;
    }
    setUserName(sess.name || "VivoQuest Admin");
    load(sess.token, range, false);
    const timer = window.setInterval(() => load(sess.token, range, true), 60_000);
    return () => window.clearInterval(timer);
  }, [load, range, router]);

  function handleRangeChange(next: RangeKey) {
    setRange(next);
    try {
      window.localStorage.setItem("vq_overview_range", next);
    } catch {}
  }

  function handleDownloadCsv() {
    if (!data) return;
    const rows: string[][] = [
      ["Metric", "Value"],
      ["Visits today (IST)", String(data.kpis.visits_today)],
      ["Visits this week (IST)", String(data.kpis.visits_this_week)],
      ["Active patients", String(data.kpis.active_patients)],
      ["Completed this month", String(data.kpis.completed_this_month)],
      ["Revenue this month (INR)", String(data.kpis.revenue_this_month_inr)],
      ["Extra care pending", String(data.needs_action.extra_care_requests)],
      ["Plans to schedule", String(data.needs_action.plans_to_schedule)],
      ["Unassigned visits", String(data.needs_action.unassigned_visits)],
      ["Open support tickets", String(data.needs_action.open_support_tickets)],
      ["Cover requests", String(data.needs_action.cover_requests)],
    ];
    const csv = rows.map((r) => r.map(csvSafeCell).join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vivoquest_overview_${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const { greeting, dateStr } = getIstGreeting(userName);
  const rangeLabel = range === "today" ? "Today" : range === "7d" ? "Last 7 days" : "Last 30 days";

  const actionCards = data
    ? [
        { label: "Extra care requests", count: data.needs_action.extra_care_requests, href: "/admin/care-requests?stage=requested" },
        { label: "Plans to schedule", count: data.needs_action.plans_to_schedule, href: "/admin/visits?day_tab=to_schedule" },
        { label: "Unassigned visits", count: data.needs_action.unassigned_visits, href: "/admin/visits?day_tab=needs_attention" },
        { label: "Open support tickets", count: data.needs_action.open_support_tickets, href: "/admin/support-requests?status=open" },
        { label: "Cover requests", count: data.needs_action.cover_requests, href: "/admin/covers" },
        {
          label: "Cases waiting for confirmation",
          count: data.needs_action.cases_waiting_confirmation ?? 0,
          href: "/admin/care-cases?tab=paid_confirm",
        },
        {
          label: "Payment links expiring soon",
          count: data.needs_action.payment_links_expiring_soon ?? 0,
          href: "/admin/care-cases?tab=awaiting_payment",
        },
        ...(data.needs_action.open_concerns > 0
          ? [{ label: "Open concerns", count: data.needs_action.open_concerns, href: "/admin/concerns" }]
          : []),
        ...((data.needs_action.overdue_service_leads ?? 0) > 0
          ? [
              {
                label: "Overdue service leads",
                count: data.needs_action.overdue_service_leads ?? 0,
                href: "/admin/service-leads?due=overdue",
              },
            ]
          : []),
      ]
    : [];

  const staffRows = [];

  return (
    <AppShell
      title="Overview"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-[#6D42E8]">
            PLATFORM OVERVIEW
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#17143A] sm:text-3xl">
            {greeting}
          </h1>
          <p className="mt-1 text-xs font-medium text-[#667085]">{dateStr} · Indian time</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-xl border border-[#E4DFF5] bg-white p-1" role="group" aria-label="Date range">
            {(
              [
                { key: "today", label: "Today" },
                { key: "7d", label: "7 days" },
                { key: "30d", label: "30 days" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => handleRangeChange(opt.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  range === opt.key ? "bg-[#4520B8] text-white" : "text-[#4A4766] hover:text-[#17143A]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Link
            href="/admin/activity-log"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6F3] bg-white px-3.5 py-2 text-xs font-bold text-[#17143A] hover:bg-[#F3EFFE]"
          >
            <Activity className="h-4 w-4 text-[#4520B8]" />
            View activity log
          </Link>

          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#4520B8] px-4 py-2 text-xs font-bold text-white hover:bg-[#3A1A9C] disabled:opacity-50 cursor-pointer"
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
              const s = getAdminSession();
              if (s) load(s.token, range, false);
            }}
          />
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-[20px]" />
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
            {/* Needs your action today */}
            <section aria-labelledby="needs-action-heading">
              <h2 id="needs-action-heading" className="mb-3 text-sm font-extrabold text-[#17143A]">
                Needs your action today
              </h2>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {actionCards.map((c) => {
                  const isZero = c.count === 0;
                  return (
                    <Link
                      key={c.label}
                      href={c.href}
                      className={`flex flex-col justify-between rounded-2xl border px-3.5 py-2.5 transition-all ${
                        reduceMotion ? "" : "hover:-translate-y-0.5 hover:shadow-md"
                      } ${
                        isZero
                          ? "border-[#CBEBD9] bg-[#ECFDF5] text-[#14693A]"
                          : "border-[#F9D3AE] bg-[#FFF4E5] text-[#8A4B00]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold">{c.label}</span>
                        <span className={`h-2 w-2 shrink-0 rounded-full ${isZero ? "bg-[#18845B]" : "bg-[#D97706]"}`} />
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between gap-2">
                        <div className="text-xl font-extrabold leading-none text-[#17143A]">
                          <AnimatedNumber value={c.count} reduceMotion={reduceMotion} />
                        </div>
                        <span className="text-[11px] font-semibold">
                          {isZero ? "Clear" : "Needs review"}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* 4 KPI cards with real sparklines */}
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Key metrics">
              <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Visits today</div>
                    <div className="mt-1 text-3xl font-extrabold text-[#17143A]">
                      <AnimatedNumber value={data.kpis.visits_today} reduceMotion={reduceMotion} />
                    </div>
                  </div>
                  <Sparkline values={data.sparklines.visits} />
                </div>
                <div className="mt-2 text-xs font-bold text-[#4520B8]">{data.kpis.visits_this_week} this week</div>
              </div>

              <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-xs">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Active patients</div>
                <div className="mt-1 text-3xl font-extrabold text-[#17143A]">
                  <AnimatedNumber value={data.kpis.active_patients} reduceMotion={reduceMotion} />
                </div>
                <div className="mt-2 text-xs font-bold text-[#4520B8]">Active records</div>
              </div>

              <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Completed this month</div>
                    <div className="mt-1 text-3xl font-extrabold text-[#17143A]">
                      <AnimatedNumber value={data.kpis.completed_this_month} reduceMotion={reduceMotion} />
                    </div>
                  </div>
                  <Sparkline values={data.sparklines.completed} />
                </div>
                <div className="mt-2 text-xs font-bold text-[#4520B8]">IST month</div>
              </div>

              <div
                className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-xs"
                title="Sum of paid Extra Care payments plus paid Store orders in the current IST month."
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                      Revenue this month <Info className="h-3.5 w-3.5 text-[#667085]" />
                    </div>
                    <div className="mt-1 text-3xl font-extrabold text-[#17143A]">
                      <AnimatedNumber value={data.kpis.revenue_this_month_inr} prefix="₹" reduceMotion={reduceMotion} />
                    </div>
                  </div>
                  <Sparkline values={data.sparklines.revenue} />
                </div>
                <div className="mt-2 text-xs font-bold text-[#4520B8]">Extra care + Store</div>
              </div>
            </section>

            {data.service_leads_sla && (
              <section className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-[#ECE8F8] bg-white px-5 py-3.5 shadow-sm shadow-[#4520B8]/5">
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                      Leads called within 2 hours ({rangeLabel})
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="text-xl font-extrabold text-[#17143A]">
                        {data.service_leads_sla.called_within_2h_pct !== null
                          ? `${data.service_leads_sla.called_within_2h_pct}%`
                          : "No leads in range"}
                      </span>
                      {data.service_leads_sla.total_in_range > 0 && (
                        <span className="text-xs font-medium text-[#667085]">
                          {data.service_leads_sla.called_within_2h} of {data.service_leads_sla.total_in_range}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="h-8 w-px bg-[#ECE8F8]" />
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                      Overdue leads
                    </div>
                    <div
                      className={`mt-0.5 text-xl font-extrabold ${
                        data.service_leads_sla.overdue_count > 0 ? "text-[#B42318]" : "text-[#18845B]"
                      }`}
                    >
                      {data.service_leads_sla.overdue_count}
                    </div>
                  </div>
                </div>
                <Link
                  href="/admin/service-leads"
                  className="rounded-xl bg-[#F3EFFE] px-3.5 py-2 text-xs font-bold text-[#3A1A9C] hover:bg-[#EAE4FF]"
                >
                  Open Service leads
                </Link>
              </section>
            )}

            {/* Charts + Workload + Revenue split + System status */}
            <OverviewCharts
              rangeLabel={rangeLabel}
              totalVisits={data.total_visits}
              dailySeries={data.daily_series}
              visitsByCity={data.visits_by_city}
              extraCarePipeline={data.extra_care_pipeline}
              visitCompletion={data.visit_completion}
              supportBySender={data.support_by_sender}
              revenueSplit={data.revenue_split}
              teamWorkload={data.team_workload}
              systemStatus={data.system_status}
              reduceMotion={reduceMotion}
            />
          </div>
        )
      )}
    </AppShell>
  );
}
