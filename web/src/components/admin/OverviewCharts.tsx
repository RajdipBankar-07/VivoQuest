"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, CheckCircle2, Headphones, IndianRupee, MapPin } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartCard, EmptyState } from "@/components/ui";
import { formatInr } from "@/lib/formatters";

export interface OverviewChartsProps {
  rangeLabel: string;
  totalVisits: number;
  dailySeries: { date: string; visits: number; revenue_inr: number }[];
  visitsByCity: { city: string; count: number }[];
  extraCarePipeline: { stage: string; count: number }[];
  visitCompletion: { scheduled: number; completed_with_report: number; rate_percent: number };
  supportBySender: { series: { sender: string; count: number }[]; oldest_open_label: string };
  revenueSplit: { extra_care_inr: number; store_inr: number };
  teamWorkload: {
    daily_limit: number;
    nursing_count: number;
    non_nursing_count: number;
    on_duty_count: number;
    nursing_top5: { staff_id: number; name: string; visits: number }[];
    non_nursing_top5: { staff_id: number; name: string; visits: number }[];
  };
  systemStatus: {
    server: string;
    database: string;
    email_sending: string;
    last_backup: string;
  };
  reduceMotion?: boolean;
}

const PURPLE_SERIES = ["#4520B8", "#6D42E8", "#8B6BFF", "#A78BFF", "#C9B8FF"];

export default function OverviewCharts({
  rangeLabel,
  totalVisits,
  dailySeries,
  visitsByCity,
  extraCarePipeline,
  visitCompletion,
  supportBySender,
  revenueSplit,
  teamWorkload,
  systemStatus,
  reduceMotion = false,
}: OverviewChartsProps) {
  const router = useRouter();
  const [chartMode, setChartMode] = useState<"visits" | "revenue">("visits");
  const [teamTab, setTeamTab] = useState<"nursing" | "non_nursing">("nursing");

  const hasSeries = dailySeries.some((d) => (chartMode === "visits" ? d.visits > 0 : d.revenue_inr > 0));
  const totalSupport = supportBySender.series.reduce((acc, s) => acc + s.count, 0);
  const revData = [
    { name: "Extra care", value: revenueSplit.extra_care_inr },
    { name: "Store", value: revenueSplit.store_inr },
  ].filter((x) => x.value > 0);
  const totalRev = revenueSplit.extra_care_inr + revenueSplit.store_inr;

  const maxCity = Math.max(1, ...visitsByCity.map((c) => c.count));
  const maxPipe = Math.max(1, ...extraCarePipeline.map((p) => p.count));
  const staffRows = teamTab === "nursing" ? teamWorkload.nursing_top5 : teamWorkload.non_nursing_top5;
  const maxStaff = Math.max(1, teamWorkload.daily_limit || 6, ...staffRows.map((s) => s.visits));

  const pipeColor = (stage: string) => {
    if (stage === "requested") return "#4520B8";
    if (stage === "awaiting_payment" || stage === "quote_sent") return "#F59E0B";
    if (stage === "paid" || stage === "unmatched") return "#C2410C";
    if (stage === "assigned" || stage === "accepted") return "#4520B8";
    if (stage === "in_progress" || stage === "completed") return "#18845B";
    return "#6D42E8";
  };

  return (
    <div className="space-y-6">
      {/* Row 3: Visits Bar Chart (8 cols) + Visits by city (4 cols) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <ChartCard
          title={chartMode === "visits" ? `Visits, ${rangeLabel.toLowerCase()}` : `Revenue, ${rangeLabel.toLowerCase()}`}
          subtitle="Hover a bar for the day's number"
          summaryText={
            chartMode === "visits"
              ? `Daily visit bar chart (${rangeLabel}). Total visits: ${totalVisits}.`
              : `Daily revenue bar chart in INR (${rangeLabel}).`
          }
          action={
            <div className="inline-flex rounded-xl border border-[#E8E3F7] bg-[#FAF9FE] p-1">
              <button
                type="button"
                onClick={() => setChartMode("visits")}
                className={`rounded-lg px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  chartMode === "visits" ? "bg-[#4520B8] text-white" : "text-[#4A4766] hover:text-[#17143A]"
                }`}
              >
                Visits
              </button>
              <button
                type="button"
                onClick={() => setChartMode("revenue")}
                className={`rounded-lg px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  chartMode === "revenue" ? "bg-[#4520B8] text-white" : "text-[#4A4766] hover:text-[#17143A]"
                }`}
              >
                Revenue
              </button>
            </div>
          }
          className="lg:col-span-8"
        >
          {!hasSeries ? (
            <EmptyState
              icon={<CalendarCheck className="h-5 w-5" />}
              title={chartMode === "visits" ? "No visits in this range" : "No revenue in this range"}
              description="Bars will appear here as visits and paid orders are recorded."
            />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#667085" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#667085" }} />
                  <Tooltip />
                  <Bar
                    dataKey={chartMode === "visits" ? "visits" : "revenue_inr"}
                    name={chartMode === "visits" ? "Visits" : "Revenue (₹)"}
                    fill="#4520B8"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={!reduceMotion}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Visits by city"
          subtitle="Tap a city to open it."
          summaryText={`Visits by city: ${visitsByCity.map((c) => `${c.city} ${c.count}`).join(", ")}`}
          className="lg:col-span-4"
        >
          {visitsByCity.length === 0 ? (
            <EmptyState icon={<MapPin className="h-5 w-5" />} title="No city visits in range" description="Discharge visits grouped by city appear here." />
          ) : (
            <div className="space-y-3 py-1">
              {visitsByCity.map((c, idx) => (
                <button
                  key={c.city}
                  type="button"
                  onClick={() => router.push(`/admin/visits?city=${encodeURIComponent(c.city)}`)}
                  className="flex w-full items-center gap-3 text-left text-xs hover:opacity-85 cursor-pointer"
                >
                  <span className="w-24 shrink-0 truncate font-semibold text-[#17143A]">{c.city}</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#EFEAFF]">
                    <div
                      style={{
                        width: `${Math.max(8, Math.round((c.count / maxCity) * 100))}%`,
                        backgroundColor: PURPLE_SERIES[idx % PURPLE_SERIES.length],
                      }}
                      className="h-full rounded-full"
                    />
                  </div>
                  <span className="w-6 text-right font-extrabold text-[#17143A]">{c.count}</span>
                </button>
              ))}
            </div>
          )}
        </ChartCard>
      </div>

      {/* Row 4: Extra care pipeline | Visit completion | Support by sender */}
      <div className="grid gap-6 lg:grid-cols-3">
        <ChartCard
          title="Extra care pipeline"
          subtitle="Where every request stands"
          summaryText={`Extra care pipeline: ${extraCarePipeline.map((s) => `${s.stage} ${s.count}`).join(", ")}`}
        >
          {extraCarePipeline.length === 0 ? (
            <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="No extra care requests" description="Requests by stage will appear here." />
          ) : (
            <div className="space-y-3 py-1">
              {extraCarePipeline.map((s) => (
                <button
                  key={s.stage}
                  type="button"
                  onClick={() => router.push(`/admin/care-requests?stage=${encodeURIComponent(s.stage)}`)}
                  className="flex w-full items-center gap-3 text-left text-xs hover:opacity-85 cursor-pointer"
                >
                  <span className="w-24 shrink-0 truncate font-semibold capitalize text-[#17143A]">
                    {s.stage.replace("_", " ")}
                  </span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#EFEAFF]">
                    <div
                      style={{
                        width: `${Math.max(10, Math.round((s.count / maxPipe) * 100))}%`,
                        backgroundColor: pipeColor(s.stage),
                      }}
                      className="h-full rounded-full"
                    />
                  </div>
                  <span className="w-5 text-right font-extrabold text-[#17143A]">{s.count}</span>
                </button>
              ))}
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Visit completion"
          subtitle="This week"
          summaryText={`${visitCompletion.rate_percent}% (${visitCompletion.completed_with_report} of ${visitCompletion.scheduled} scheduled visits finished with a report).`}
        >
          <div className="flex items-baseline gap-2.5">
            <span className="text-3xl font-extrabold text-[#4520B8]">{visitCompletion.rate_percent}%</span>
            <span className="text-xs font-medium text-[#667085]">
              {visitCompletion.completed_with_report} of {visitCompletion.scheduled} visits finished with a report
            </span>
          </div>
          <div className="mt-4 space-y-2.5 text-xs">
            {[
              { label: "Scheduled", count: visitCompletion.scheduled, color: "#A78BFF" },
              { label: "Report in", count: visitCompletion.completed_with_report, color: "#18845B" },
            ].map((row) => (
              <div key={row.label} className="flex items-center gap-3">
                <span className="w-20 shrink-0 font-semibold text-[#17143A]">{row.label}</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#EFEAFF]">
                  <div
                    style={{
                      width: `${visitCompletion.scheduled > 0 ? Math.max(8, Math.round((row.count / visitCompletion.scheduled) * 100)) : 0}%`,
                      backgroundColor: row.color,
                    }}
                    className="h-full rounded-full"
                  />
                </div>
                <span className="w-6 text-right font-extrabold text-[#17143A]">{row.count}</span>
              </div>
            ))}
          </div>
        </ChartCard>

        <ChartCard
          title="Support by sender"
          subtitle={`Open tickets. Oldest waits ${supportBySender.oldest_open_label}`}
          summaryText={`Total ${totalSupport} support tickets. Oldest open wait: ${supportBySender.oldest_open_label}.`}
        >
          {totalSupport === 0 ? (
            <EmptyState icon={<Headphones className="h-5 w-5" />} title="No support tickets" description="Support counts by sender appear here." />
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="relative h-36 w-36 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={supportBySender.series.filter((x) => x.count > 0)}
                      dataKey="count"
                      nameKey="sender"
                      innerRadius={40}
                      outerRadius={60}
                      isAnimationActive={!reduceMotion}
                    >
                      {supportBySender.series.map((_, idx) => (
                        <Cell key={idx} fill={PURPLE_SERIES[idx % PURPLE_SERIES.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="text-xl font-extrabold text-[#17143A]">{totalSupport}</span>
                </div>
              </div>
              <div className="flex-1 space-y-1.5 text-xs">
                {supportBySender.series.map((s, idx) => (
                  <div key={s.sender} className="flex items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: PURPLE_SERIES[idx % PURPLE_SERIES.length] }} />
                    <span className="truncate font-semibold text-[#17143A]">{s.sender}</span>
                    <span className="ml-auto font-extrabold text-[#17143A]">{s.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Row 5: Team workload | Revenue split | System status */}
      <div className="grid gap-6 lg:grid-cols-3">
        <ChartCard
          title="Team workload"
          subtitle={`Busiest first. Top 5 of ${teamWorkload.nursing_count + teamWorkload.non_nursing_count} staff`}
          summaryText={`Top 5 busiest ${teamTab} staff.`}
          action={
            <Link href="/admin/team-workload" className="text-xs font-bold text-[#4520B8] hover:underline">
              View all
            </Link>
          }
        >
          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setTeamTab("nursing")}
              className={`rounded-full px-2.5 py-1 font-bold cursor-pointer ${
                teamTab === "nursing" ? "bg-[#4520B8] text-white" : "bg-[#F3EFFE] text-[#4520B8]"
              }`}
            >
              Nursing {teamWorkload.nursing_count}
            </button>
            <button
              type="button"
              onClick={() => setTeamTab("non_nursing")}
              className={`rounded-full px-2.5 py-1 font-bold cursor-pointer ${
                teamTab === "non_nursing" ? "bg-[#4520B8] text-white" : "bg-[#F3EFFE] text-[#4520B8]"
              }`}
            >
              Non-nursing {teamWorkload.non_nursing_count}
            </button>
            <span className="rounded-full bg-[#ECFDF5] px-2.5 py-1 font-bold text-[#18845B]">
              On duty {teamWorkload.on_duty_count}
            </span>
          </div>

          <div className="space-y-2.5">
            {staffRows.map((s) => {
              const over = s.visits > teamWorkload.daily_limit;
              const pct = Math.min(100, Math.round((s.visits / maxStaff) * 100));
              return (
                <div key={s.staff_id} className="flex items-center gap-2.5 text-xs">
                  <span className="w-20 truncate font-bold text-[#17143A]">{s.name}</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#EFEAFF]">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full rounded-full ${over ? "bg-[#B42318]" : "bg-[#4520B8]"}`}
                    />
                  </div>
                  <span className={`w-5 text-right font-extrabold ${over ? "text-[#B42318]" : "text-[#17143A]"}`}>
                    {s.visits}
                  </span>
                </div>
              );
            })}
          </div>
        </ChartCard>

        <ChartCard
          title="Revenue split"
          subtitle={rangeLabel}
          summaryText={`Total ${formatInr(totalRev)}: Extra care ${formatInr(revenueSplit.extra_care_inr)}, Store ${formatInr(revenueSplit.store_inr)}.`}
        >
          {totalRev === 0 ? (
            <EmptyState icon={<IndianRupee className="h-5 w-5" />} title="No paid revenue in range" description="Extra care and store revenue split will appear here." />
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="relative h-36 w-36 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={revData} dataKey="value" nameKey="name" innerRadius={40} outerRadius={60} isAnimationActive={!reduceMotion}>
                      {revData.map((_, idx) => (
                        <Cell key={idx} fill={PURPLE_SERIES[idx % PURPLE_SERIES.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="text-lg font-extrabold text-[#17143A]">{totalRev}</span>
                </div>
              </div>
              <div className="flex-1 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#4520B8]" />
                  <span>Extra care</span>
                  <strong className="ml-auto">{formatInr(revenueSplit.extra_care_inr)}</strong>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#6D42E8]" />
                  <span>Store</span>
                  <strong className="ml-auto">{formatInr(revenueSplit.store_inr)}</strong>
                </div>
              </div>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="System status"
          subtitle="Checked from live health"
          summaryText={`Server: ${systemStatus.server}, Database: ${systemStatus.database}, Email: ${systemStatus.email_sending}, Last backup: ${systemStatus.last_backup}.`}
        >
          <dl className="space-y-2 text-xs">
            {[
              { label: "Server", value: systemStatus.server, ok: systemStatus.server === "Working" },
              { label: "Database", value: systemStatus.database, ok: systemStatus.database === "Working" },
              { label: "Email sending", value: systemStatus.email_sending, ok: systemStatus.email_sending === "Configured" },
              { label: "Last backup", value: systemStatus.last_backup, ok: systemStatus.last_backup !== "Not recorded" },
            ].map((r) => (
              <div key={r.label} className="flex items-center justify-between border-b border-[#EFEAFF] pb-1.5 last:border-b-0">
                <dt className="text-[#667085]">{r.label}</dt>
                <dd className={`font-bold ${r.ok ? "text-[#18845B]" : r.value === "Not set up" ? "text-[#8A4B00]" : "text-[#17143A]"}`}>
                  {r.value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-1.5">
            <Link href="/admin/visits" className="rounded-xl bg-[#F3EFFE] px-2.5 py-1.5 text-[11px] font-bold text-[#4520B8] hover:bg-[#EAE4FF]">
              Assign a visit
            </Link>
            <Link href="/admin/accounts" className="rounded-xl bg-[#F3EFFE] px-2.5 py-1.5 text-[11px] font-bold text-[#4520B8] hover:bg-[#EAE4FF]">
              Add a nurse
            </Link>
            <Link href="/admin/visits?day_tab=to_schedule" className="rounded-xl bg-[#F3EFFE] px-2.5 py-1.5 text-[11px] font-bold text-[#4520B8] hover:bg-[#EAE4FF]">
              Approve plans
            </Link>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
