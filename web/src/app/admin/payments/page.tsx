"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Card, Column, Skeleton, Table } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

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

export default function AdminPaymentsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [items, setItems] = useState<PaymentRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/payments`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setItems(d.items || []);
      }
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
    load(sess.token);
  }, [load, router]);

  const cols: Column<PaymentRow>[] = [
    {
      key: "req",
      header: "Request / Patient",
      render: (p) => (
        <div>
          <div className="font-bold text-slate-900">Request #{p.care_request_id}</div>
          <div className="text-xs text-slate-500">{p.patient_name}</div>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (p) => <span className="font-bold text-slate-900">₹{(p.amount_paise / 100).toFixed(2)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (p) => (
        <Badge tone={p.status === "paid" ? "success" : p.status === "failed" ? "danger" : "warning"}>
          {p.status.toUpperCase()}
        </Badge>
      ),
    },
    {
      key: "ref",
      header: "Gateway Reference",
      render: (p) => (
        <div className="text-xs text-slate-700">
          <div>{p.provider.toUpperCase()} · {p.gateway_order_id}</div>
          {p.gateway_payment_id ? <div className="text-slate-500">{p.gateway_payment_id}</div> : null}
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
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline"
          >
            {p.receipt_number || "PDF"} <ExternalLink className="h-3 w-3" />
          </a>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  return (
    <AppShell title="Extra Care Payments" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <Card title="Payments" subtitle="UPI orders, gateway references, and PDF receipts">
        {loading ? <Skeleton className="h-24 w-full" /> : <Table columns={cols} rows={items} rowKey={(r) => r.id} />}
      </Card>
    </AppShell>
  );
}
