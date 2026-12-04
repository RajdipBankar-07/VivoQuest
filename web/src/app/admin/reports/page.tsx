"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AppShell from "@/components/AppShell";
import { Card, EmptyState, Skeleton } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface ReportsData {
  visits_per_week: {
    week: string;
    COMPLETED: number;
    CONFIRMED: number;
    PROPOSED: number;
    UNASSIGNED: number;
    CANCELLED: number;
  }[];
  store_clicks_by_product: { name: string; clicks: number }[];
  new_patients_per_month: { month: string; count: number }[];
}

export default function AdminReportsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [data, setData] = useState<ReportsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadReports = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/reports`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Could not load reports.");
        return;
      }
      setData(await res.json());
    } catch {
      setError("Could not connect to backend.");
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
    loadReports(sess.token);
  }, [loadReports, router]);

  return (
    <AppShell
      title="Reports & Analytics"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Visits per Week"><Skeleton className="h-64 w-full" /></Card>
            <Card title="Store Clicks"><Skeleton className="h-64 w-full" /></Card>
          </div>
        ) : (
          <>
            <Card title="Visits per Week by Status" subtitle="Weekly breakdown of completed, confirmed, proposed, and unassigned visits">
              {(data?.visits_per_week || []).length === 0 ? (
                <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="No visit data yet" description="Visit trends will appear once visits are created." />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data!.visits_per_week}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="week" stroke="#64748B" />
                      <YAxis allowDecimals={false} stroke="#64748B" />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="COMPLETED" stackId="a" fill="#15803D" name="Completed" />
                      <Bar dataKey="CONFIRMED" stackId="a" fill="#1D4ED8" name="Confirmed" />
                      <Bar dataKey="PROPOSED" stackId="a" fill="#D97706" name="Proposed" />
                      <Bar dataKey="UNASSIGNED" stackId="a" fill="#64748B" name="Unassigned" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card title="Store Clicks by Product" subtitle="Buy button clicks recorded per product">
                {(data?.store_clicks_by_product || []).length === 0 ? (
                  <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="No store products" description="Add products to see click analytics." />
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data!.store_clicks_by_product}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" stroke="#64748B" />
                        <YAxis allowDecimals={false} stroke="#64748B" />
                        <Tooltip />
                        <Bar dataKey="clicks" fill="#0F766E" name="Clicks" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>

              <Card title="New Patients per Month" subtitle="Monthly patient registrations">
                {(data?.new_patients_per_month || []).length === 0 ? (
                  <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="No patient data" description="Patient registrations per month will appear here." />
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data!.new_patients_per_month}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="month" stroke="#64748B" />
                        <YAxis allowDecimals={false} stroke="#64748B" />
                        <Tooltip />
                        <Line type="monotone" dataKey="count" stroke="#0F766E" strokeWidth={2.5} name="New Patients" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
