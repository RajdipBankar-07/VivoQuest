"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell, formatInrFromPaise } from "@/lib/formatters";
import {
  adminInsuranceFetch,
  AdminInsuranceClaimRow,
  AdminInsurancePolicyRow,
  AdminInsuranceReports,
} from "@/lib/insuranceApi";

export default function AdminInsuranceReportsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Admin");
  const [reports, setReports] = useState<AdminInsuranceReports | null>(null);
  const [policies, setPolicies] = useState<AdminInsurancePolicyRow[]>([]);
  const [claims, setClaims] = useState<AdminInsuranceClaimRow[]>([]);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    setLoading(true);
    setError("");
    try {
      const [rep, pols, cls] = await Promise.all([
        adminInsuranceFetch<AdminInsuranceReports>("/admin/insurance/reports", sess.token, router),
        adminInsuranceFetch<AdminInsurancePolicyRow[]>("/admin/insurance/policies", sess.token, router),
        adminInsuranceFetch<AdminInsuranceClaimRow[]>("/admin/insurance/claims", sess.token, router),
      ]);
      setReports(rep);
      setPolicies(pols);
      setClaims(cls);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load insurance reports");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  function exportCsv(category: string) {
    const filteredClaims = claims.filter((c) => {
      const d = (c.created_at || "").slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    });

    const lines: string[] = [];
    if (category === "policies") {
      lines.push(["Policy ID", "Patient ID", "Insurer", "Masked Policy No", "Type", "Valid From", "Valid Until", "Verification"].map(csvSafeCell).join(","));
      for (const p of policies) {
        lines.push([p.id, p.patient_id, p.insurer_name, p.policy_number_masked, p.policy_type, p.start_date, p.expiry_date, p.verification_status].map(csvSafeCell).join(","));
      }
    } else {
      lines.push(["Claim Number", "Patient ID", "Insurer", "Paid (INR)", "Requested (INR)", "Approved (INR)", "Settlement (INR)", "Refund (INR)", "Claim Status", "Settlement Status", "Refund Status"].map(csvSafeCell).join(","));
      for (const c of filteredClaims) {
        if (category === "pending" && ["approved", "rejected"].includes(c.claim_status)) continue;
        lines.push([
          c.claim_number,
          c.patient_id,
          c.insurer_name,
          (c.patient_paid_paise / 100).toFixed(2),
          (c.requested_claim_paise / 100).toFixed(2),
          (c.approved_amount_paise / 100).toFixed(2),
          (c.settlement_received_paise / 100).toFixed(2),
          (c.eligible_refund_paise / 100).toFixed(2),
          c.claim_status,
          c.settlement_status,
          c.refund_status,
        ].map(csvSafeCell).join(","));
      }
    }

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vivoquest_insurance_${category}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const categories = [
    { key: "policies", title: "Insurance Policy Summary", desc: `${policies.length} registered policies (masked policy numbers)` },
    { key: "claims", title: "Claim Status Summary", desc: `${claims.length} total claims across all tracks` },
    { key: "settlement", title: "Insurance Settlement Summary", desc: `Total received: ${formatInrFromPaise(reports?.total_settlement_received_paise || 0)}` },
    { key: "refund", title: "Patient Refund Summary", desc: `Total refunded: ${formatInrFromPaise(reports?.total_refunded_paise || 0)}` },
    { key: "pending", title: "Pending Claims Report", desc: "Claims awaiting document review or insurer decision" },
    { key: "reconciliation", title: "Financial Reconciliation Report", desc: "Upfront payments vs. settlements vs. eligible refunds" },
  ];

  return (
    <AppShell
      title="Insurance Reports"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / REPORTS"
          title="Insurance Reports"
          subtitle="Export masked, RBAC-protected CSV summaries from live backend records."
          action={
            <Link href="/admin/insurance">
              <Button variant="secondary" size="sm">Back to Overview</Button>
            </Link>
          }
        />

        <Card className="flex flex-wrap items-center gap-3 p-4 text-xs">
          <span className="font-bold text-[#17143A]">Date Filter:</span>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-xl border border-[#E4DFF5] px-3 py-1.5" />
          <span>to</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-xl border border-[#E4DFF5] px-3 py-1.5" />
        </Card>

        {loading ? (
          <Skeleton className="h-44 w-full" />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {categories.map((cat) => (
              <Card key={cat.key} className="flex items-center justify-between gap-4 p-4">
                <div>
                  <div className="text-sm font-bold text-[#17143A]">{cat.title}</div>
                  <div className="mt-1 text-xs text-[#667085]">{cat.desc}</div>
                </div>
                <Button variant="primary" size="sm" onClick={() => exportCsv(cat.key)}>
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </Button>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
