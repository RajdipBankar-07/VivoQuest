"use client";

import { useState } from "react";
import { CalendarCheck } from "lucide-react";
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

export interface OverviewChartsProps {
  totalVisits: number;
  dailySeries: { date: string; visits: number; revenue_inr: number }[];
  visitsByStatus: { status: string; count: number }[];
  reduceMotion?: boolean;
}

// Purple theme palette only (no green series)
const PURPLE_SERIES = ["#4520B8", "#6D42E8", "#8B6BFF", "#A78BFF", "#C9B8FF", "#3A1A9C"];

export default function OverviewCharts({
  totalVisits,
  dailySeries,
  visitsByStatus,
  reduceMotion = false,
}: OverviewChartsProps) {
  const [chartMode, setChartMode] = useState<"visits" | "revenue">("visits");
  const hasSeries = dailySeries.some((d) => (chartMode === "visits" ? d.visits > 0 : d.revenue_inr > 0));
  const hasStatusData = visitsByStatus.length > 0;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <ChartCard
        title={chartMode === "visits" ? "Visits, last 14 days" : "Revenue, last 14 days"}
        subtitle="Each bar is one day (Indian time)"
        summaryText={
          chartMode === "visits"
            ? `Daily visit bar chart for the last 14 days in IST. Total visits: ${totalVisits}.`
            : "Daily revenue bar chart in INR for the last 14 days in IST."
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
            title={chartMode === "visits" ? "No visits in the last 14 days" : "No revenue in the last 14 days"}
            description="Bars will appear here as visits and paid orders are recorded."
          />
        ) : (
          <div className="h-64 w-full">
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
                  radius={[8, 8, 0, 0]}
                  isAnimationActive={!reduceMotion}
                  animationDuration={650}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      <ChartCard
        title="Visits by status"
        subtitle="All visits"
        summaryText={`Total visits: ${totalVisits}. ${visitsByStatus.map((s) => `${s.status}: ${s.count}`).join(", ")}.`}
        className="lg:col-span-4"
      >
        {!hasStatusData ? (
          <EmptyState
            icon={<CalendarCheck className="h-5 w-5" />}
            title="No visits recorded"
            description="Status breakdown appears once visits exist."
          />
        ) : (
          <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
            <div className="relative h-52 w-52 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={visitsByStatus}
                    dataKey="count"
                    nameKey="status"
                    innerRadius={52}
                    outerRadius={78}
                    paddingAngle={3}
                    isAnimationActive={!reduceMotion}
                    animationDuration={650}
                  >
                    {visitsByStatus.map((entry, idx) => (
                      <Cell key={entry.status} fill={PURPLE_SERIES[idx % PURPLE_SERIES.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-extrabold text-[#17143A]">{totalVisits}</span>
                <span className="text-[11px] font-semibold text-[#667085]">visits</span>
              </div>
            </div>

            <ul className="w-full space-y-2 text-xs">
              {visitsByStatus.map((s, idx) => (
                <li key={s.status} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-semibold text-[#17143A]">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: PURPLE_SERIES[idx % PURPLE_SERIES.length] }}
                    />
                    <span className="capitalize">{s.status.toLowerCase().replace(/_/g, " ")}</span>
                  </span>
                  <span className="font-bold text-[#4520B8]">{s.count}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
