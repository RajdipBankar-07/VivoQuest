"use client";

import { CalendarCheck, ShoppingBag, Users } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartCard, EmptyState } from "@/components/ui";

export interface OverviewAnalyticsChartsProps {
  totalVisits: number;
  visitsSeries: { date: string; current: number; previous: number }[];
  visitsByStatus: { status: string; count: number }[];
  ordersSeries: { date: string; store_orders: number; payments_inr: number }[];
  nurseWorkload: { name: string; visits: number }[];
}

const DONUT_COLORS = ["#4520B8", "#6D42E8", "#18845B", "#8A4B00", "#B42318", "#9E77ED"];

export default function OverviewCharts({
  totalVisits,
  visitsSeries,
  visitsByStatus,
  ordersSeries,
  nurseWorkload,
}: OverviewAnalyticsChartsProps) {
  const hasVisitSeries = visitsSeries.some((d) => d.current > 0 || d.previous > 0);
  const hasStatusData = visitsByStatus.length > 0;
  const hasOrdersData = ordersSeries.some((d) => d.store_orders > 0 || d.payments_inr > 0);
  const hasWorkloadData = nurseWorkload.length > 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        <ChartCard
          title="Home visits (Last 14 days, IST)"
          subtitle="Solid line: current 14 days · Dashed line: previous 14 days"
          summaryText={`Total visits across all statuses: ${totalVisits}.`}
          className="lg:col-span-8"
        >
          {!hasVisitSeries ? (
            <EmptyState
              icon={<CalendarCheck className="h-5 w-5" />}
              title="No visit trend data yet"
              description="Daily visit counts will appear here once visits are scheduled in IST."
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={visitsSeries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="vqVisitFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6D42E8" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#6D42E8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#667085" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#667085" }} />
                  <Tooltip />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="current"
                    name="Current 14 days"
                    stroke="#4520B8"
                    strokeWidth={2.5}
                    fill="url(#vqVisitFill)"
                  />
                  <Line
                    type="monotone"
                    dataKey="previous"
                    name="Previous period"
                    stroke="#A78BFF"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    dot={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Visits by status"
          subtitle="Current breakdown across all visits"
          summaryText={`Total visits: ${totalVisits}.`}
          className="lg:col-span-4"
        >
          {!hasStatusData ? (
            <EmptyState
              icon={<CalendarCheck className="h-5 w-5" />}
              title="No visits recorded"
              description="Status distribution appears once visits exist."
            />
          ) : (
            <div className="relative h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={visitsByStatus}
                    dataKey="count"
                    nameKey="status"
                    innerRadius={52}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {visitsByStatus.map((entry, idx) => (
                      <Cell key={entry.status} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-7">
                <span className="text-xl font-extrabold text-[#17143A]">{totalVisits}</span>
                <span className="text-[11px] font-semibold text-[#667085]">visits</span>
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <ChartCard
          title="Payments & Store orders (Last 14 days, IST)"
          subtitle="Paid extra-care payments (INR) and store orders"
          summaryText="Daily store orders and paid extra-care payments for the last 14 days."
          className="lg:col-span-6"
        >
          {!hasOrdersData ? (
            <EmptyState
              icon={<ShoppingBag className="h-5 w-5" />}
              title="No recent orders or payments"
              description="Store orders and paid extra-care payments over the last 14 days will appear here."
            />
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ordersSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#667085" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#667085" }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="payments_inr" name="Payments (₹)" fill="#4520B8" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="store_orders" name="Store Orders" fill="#18845B" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Nurse workload"
          subtitle="Active non-cancelled visits per assigned nurse"
          summaryText="Assigned non-cancelled visit counts grouped by nurse."
          className="lg:col-span-6"
        >
          {!hasWorkloadData ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No assigned nurse visits"
              description="Assign nurses to visits to see workload distribution."
            />
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={nurseWorkload} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#667085" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#667085" }} />
                  <Tooltip />
                  <Bar dataKey="visits" name="Assigned Visits" fill="#6D42E8" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>
    </div>
  );
}
