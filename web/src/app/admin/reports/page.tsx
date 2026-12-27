"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, Download } from "lucide-react";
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
import { Badge, Card, ChartCard, EmptyState, ErrorState, Input, PageHeader, Select, Skeleton } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell } from "@/lib/formatters";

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
  const [completedVisits, setCompletedVisits] = useState<{ id: number; patient_name: string; nurse_name: string; visit_date: string; visit_time: string; visits_in_plan?: number }[]>([]);
  const [extraTests, setExtraTests] = useState<{ visit_id: number | null }[]>([]);
  const [extraItems, setExtraItems] = useState<{ visit_id: number; status: string }[]>([]);
  const [searchPatient, setSearchPatient] = useState("");
  const [nurseFilter, setNurseFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadReports = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const [res, vRes, etRes, eiRes] = await Promise.all([
        fetch(`${API_URL}/admin/reports`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/visits`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/doctor/extra-tests`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/extra-items`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Could not load reports.");
        return;
      }
      setData(await res.json());
      if (vRes.ok) {
        const allV = await vRes.json();
        setCompletedVisits(allV.filter((v: { status: string }) => v.status === "COMPLETED"));
      }
      if (etRes.ok) setExtraTests(await etRes.json());
      if (eiRes.ok) setExtraItems(await eiRes.json());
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

  const filteredVisits = completedVisits.filter((v) => {
    if (searchPatient.trim() && !v.patient_name.toLowerCase().includes(searchPatient.trim().toLowerCase())) return false;
    if (nurseFilter !== "ALL" && v.nurse_name !== nurseFilter) return false;
    return true;
  });

  function handleExportVisitsCsv() {
    const header = ["Visit ID", "Patient", "Nurse", "Date", "Time"];
    const rows = filteredVisits.map((v) => [v.id, v.patient_name, v.nurse_name || "", v.visit_date, v.visit_time]);
    const csv = [header, ...rows].map((r) => r.map(csvSafeCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vivoquest_completed_visits.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell
      title="Reports & Analytics"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="INSIGHT"
        title="Reports"
        subtitle="Weekly visit trends, store clicks, and patient registrations (IST)"
        action={
          <button
            type="button"
            disabled={filteredVisits.length === 0}
            onClick={handleExportVisitsCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4520B8] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#3A1A9C] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Export Visits CSV
          </button>
        }
      />
      <div className="space-y-6">
        {error && (
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) loadReports(sess.token);
            }}
          />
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
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" />
                      <XAxis dataKey="week" stroke="#667085" />
                      <YAxis allowDecimals={false} stroke="#667085" />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="COMPLETED" stackId="a" fill="#18845B" name="Completed" />
                      <Bar dataKey="CONFIRMED" stackId="a" fill="#4520B8" name="Confirmed" />
                      <Bar dataKey="PROPOSED" stackId="a" fill="#8A4B00" name="Proposed" />
                      <Bar dataKey="UNASSIGNED" stackId="a" fill="#9E77ED" name="Unassigned" />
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
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" />
                        <XAxis dataKey="name" stroke="#667085" />
                        <YAxis allowDecimals={false} stroke="#667085" />
                        <Tooltip />
                        <Bar dataKey="clicks" fill="#4520B8" name="Clicks" radius={[6, 6, 0, 0]} />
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
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" />
                        <XAxis dataKey="month" stroke="#667085" />
                        <YAxis allowDecimals={false} stroke="#667085" />
                        <Tooltip />
                        <Line type="monotone" dataKey="count" stroke="#6D42E8" strokeWidth={2.5} name="New Patients" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>
            </div>

            <Card title="Submitted Visit Reports Search" subtitle="Search by patient name or filter by nurse">
              <div className="mb-4 grid gap-3 sm:grid-cols-2">
                <Input
                  label="Patient Name"
                  value={searchPatient}
                  onChange={(e) => setSearchPatient(e.target.value)}
                  placeholder="Search patient..."
                />
                <Select
                  label="Nurse"
                  value={nurseFilter}
                  onChange={(e) => setNurseFilter(e.target.value)}
                  options={[
                    { value: "ALL", label: "All Nurses" },
                    ...Array.from(new Set(completedVisits.map((v) => v.nurse_name).filter(Boolean))).map((n) => ({
                      value: n,
                      label: n,
                    })),
                  ]}
                />
              </div>
              <div className="space-y-2">
                {filteredVisits.map((v) => {
                    const etCount = extraTests.filter((t) => t.visit_id === v.id).length;
                    const eiList = extraItems.filter((i) => i.visit_id === v.id);
                    return (
                      <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] p-3.5 text-sm">
                        <div>
                          <div className="font-bold text-[#17143A]">
                            {v.patient_name} · {v.visit_date} ({v.visit_time})
                          </div>
                          <div className="text-xs text-[#667085]">Nurse: {v.nurse_name || "—"}</div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {etCount > 0 ? <Badge tone="info">Extra tests ({etCount})</Badge> : null}
                          {eiList.length > 0 ? (
                            <Badge tone={eiList.some((x) => x.status === "APPROVED") ? "success" : "warning"}>
                              Extra items ({eiList.length})
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
