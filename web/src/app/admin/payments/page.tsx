"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, ExternalLink, IndianRupee } from "lucide-react";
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
  ChartCard,
  Column,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  StatusChip,
  Table,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell, formatInrFromPaise, maskSensitiveId } from "@/lib/formatters";

interface PaymentRow {
  id: number;
  care_request_id: number;
  patient_name: string;
  provider: string;
  gateway_order_id: string;
  gateway_payment_id: string;
  amount_paise: number;
  currency: string;
  status: string;
  receipt_number: string;
  paid_at: string | null;
}

const CHART_COLORS = ["#4520B8", "#18845B", "#8A4B00", "#B42318", "#6D42E8"];

export default function AdminPaymentsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [items, setItems] = useState<PaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`${API_URL}/admin/payments`, {
          headers: { Authorization: `Bearer ${token}` },
        });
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

  const { overTimeData, byStatusData, byMethodData } = useMemo(() => {
    const dayMap: Record<string, number> = {};
    const statusMap: Record<string, number> = {};
    const methodMap: Record<string, number> = {};

    for (const p of items) {
      const st = (p.status || "unknown").toUpperCase();
      statusMap[st] = (statusMap[st] || 0) + 1;

      const meth = (p.provider || "unknown").toUpperCase();
      methodMap[meth] = (methodMap[meth] || 0) + Math.round((p.amount_paise || 0) / 100);

      if (p.paid_at) {
        const istDay = new Date(p.paid_at).toLocaleDateString("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
        });
        dayMap[istDay] = (dayMap[istDay] || 0) + Math.round((p.amount_paise || 0) / 100);
      }
    }

    return {
      overTimeData: Object.entries(dayMap).map(([date, amount_inr]) => ({ date, amount_inr })),
      byStatusData: Object.entries(statusMap).map(([status, count]) => ({ status, count })),
      byMethodData: Object.entries(methodMap).map(([method, amount_inr]) => ({ method, amount_inr })),
    };
  }, [items]);

  function handleExportCsv() {
    const header = ["ID", "Care Request", "Patient", "Amount (INR)", "Status", "Method", "Masked Reference", "Paid At (IST)"];
    const rows = items.map((p) => [
      p.id,
      p.care_request_id,
      p.patient_name,
      (p.amount_paise / 100).toFixed(2),
      p.status,
      p.provider,
      maskSensitiveId(p.gateway_payment_id || p.gateway_order_id),
      p.paid_at ? new Date(p.paid_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "",
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvSafeCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vivoquest_payments.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const cols: Column<PaymentRow>[] = [
    {
      key: "req",
      header: "Request / Patient",
      render: (p) => (
        <div>
          <div className="font-bold text-[#17143A]">Request #{p.care_request_id}</div>
          <div className="text-xs text-[#667085]">{p.patient_name}</div>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (p) => <span className="font-bold text-[#17143A]">{formatInrFromPaise(p.amount_paise)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <StatusChip status={p.status} />,
    },
    {
      key: "ref",
      header: "Method & Masked Ref",
      render: (p) => (
        <div className="text-xs text-[#4A4766]">
          <div className="font-semibold">{p.provider.toUpperCase()}</div>
          <div className="text-[#667085]">{maskSensitiveId(p.gateway_payment_id || p.gateway_order_id)}</div>
        </div>
      ),
    },
    {
      key: "receipt",
      header: "Receipt",
      render: (p) =>
        p.status === "paid" ? (
          <a
            href={`${API_URL}/patient/care-requests/${p.care_request_id}/receipt.pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-bold text-[#4520B8] hover:underline"
          >
            PDF <ExternalLink className="h-3.5 w-3.5" />
          </a>
        ) : (
          <span className="text-xs text-[#667085]">—</span>
        ),
    },
  ];

  return (
    <AppShell title="Payments" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="COMMERCE AND INSIGHTS"
        title="Payments"
        subtitle="Extra-care payments in INR (stored in paise, displayed in ₹)"
        action={
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4520B8] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#3A1A9C] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) load(sess.token);
            }}
          />
        </div>
      )}

      {loading ? (
        <Skeleton className="h-64 w-full rounded-[20px]" />
      ) : (
        <div className="space-y-6">
          {/* 3 Real-data Payment Charts */}
          <div className="grid gap-6 lg:grid-cols-3">
            <ChartCard
              title="Paid over time (IST)"
              subtitle="Daily paid totals in INR"
              summaryText={`Paid totals across ${overTimeData.length} IST days.`}
            >
              {overTimeData.length === 0 ? (
                <EmptyState icon={<IndianRupee className="h-5 w-5" />} title="No paid dates" description="Paid timestamps appear here." />
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overTimeData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#667085" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#667085" }} />
                      <Tooltip />
                      <Bar dataKey="amount_inr" name="INR (₹)" fill="#4520B8" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </ChartCard>

            <ChartCard
              title="By status"
              subtitle="Count of payment records"
              summaryText={`Payment statuses across ${items.length} records.`}
            >
              {byStatusData.length === 0 ? (
                <EmptyState icon={<IndianRupee className="h-5 w-5" />} title="No status data" description="Payment statuses appear here." />
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={byStatusData} dataKey="count" nameKey="status" innerRadius={42} outerRadius={68} paddingAngle={3}>
                        {byStatusData.map((entry, idx) => (
                          <Cell key={entry.status} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </ChartCard>

            <ChartCard
              title="By method"
              subtitle="Total INR by gateway provider"
              summaryText="Payment totals grouped by provider."
            >
              {byMethodData.length === 0 ? (
                <EmptyState icon={<IndianRupee className="h-5 w-5" />} title="No method data" description="Payment methods appear here." />
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byMethodData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFEAFE" vertical={false} />
                      <XAxis dataKey="method" tick={{ fontSize: 11, fill: "#667085" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#667085" }} />
                      <Tooltip />
                      <Bar dataKey="amount_inr" name="INR (₹)" fill="#18845B" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </ChartCard>
          </div>

          {items.length === 0 ? (
            <EmptyState
              icon={<IndianRupee className="h-6 w-6" />}
              title="No payments recorded"
              description="Extra-care payments will appear here."
            />
          ) : (
            <Table columns={cols} rows={items} rowKey={(p) => p.id} />
          )}
        </div>
      )}
    </AppShell>
  );
}
