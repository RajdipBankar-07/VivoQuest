"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { formatInrFromPaise } from "@/lib/formatters";
import {
  adminInsuranceFetch,
  AdminInsuranceClaimRow,
  AdminInsuranceReports,
  formatInsStatus,
  insStatusBadgeClass,
} from "@/lib/insuranceApi";

interface RefundIntentApiRow {
  id: number;
  refund_ref: string;
  claim_id: number;
  patient_id: number;
  original_payment_id: string;
  refund_amount_paise: number;
  status: string;
  gateway_refund_id: string;
  gateway_status: string;
  attempt_count: number;
  failure_reason: string;
  processed_at: string | null;
  created_at: string | null;
}

export default function AdminInsuranceRefundsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Admin");
  const [claims, setClaims] = useState<AdminInsuranceClaimRow[]>([]);
  const [refunds, setRefunds] = useState<RefundIntentApiRow[]>([]);
  const [reports, setReports] = useState<(AdminInsuranceReports & { financial_execution_enabled?: boolean }) | null>(null);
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
      const [cls, rfs, rep] = await Promise.all([
        adminInsuranceFetch<AdminInsuranceClaimRow[]>("/admin/insurance/claims", sess.token, router),
        adminInsuranceFetch<RefundIntentApiRow[]>("/admin/insurance/refunds", sess.token, router),
        adminInsuranceFetch<AdminInsuranceReports & { financial_execution_enabled?: boolean }>("/admin/insurance/reports", sess.token, router),
      ]);
      setClaims(cls);
      setRefunds(rfs);
      setReports(rep);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load refunds");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  const summary = useMemo(() => {
    return {
      totalEligiblePaise: claims.reduce((acc, c) => acc + (c.eligible_refund_paise || 0), 0),
      pendingApproval: refunds.filter((r) => r.status === "pending_approval").length,
      processing: refunds.filter((r) => ["approved_for_processing", "reserved", "initiating", "processing"].includes(r.status)).length,
      completed: refunds.filter((r) => ["completed", "processed"].includes(r.status)).length,
      failedOrRecon: refunds.filter((r) => ["failed", "reconciliation_required"].includes(r.status)).length,
    };
  }, [claims, refunds]);

  const gateEnabled = Boolean(reports?.financial_execution_enabled);

  async function runRefundAction(path: string) {
    const sess = getAdminSession();
    if (!sess) return;
    setError("");
    try {
      await adminInsuranceFetch(path, sess.token, router, { method: "POST" });
      load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Refund action failed");
    }
  }

  return (
    <AppShell
      title="Patient Refunds"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / REFUNDS"
          title="Patient Insurance Refunds"
          subtitle={
            gateEnabled
              ? "Maker-checker approval & Razorpay idempotent refund execution enabled."
              : "Financial execution gate is disabled (insurance_financial_execution_enabled = False)."
          }
          action={
            <Link href="/admin/insurance">
              <Button variant="secondary" size="sm">Back to Overview</Button>
            </Link>
          }
        />

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Eligible Refunds</div>
            <div className="mt-2 text-xl font-extrabold text-[#17143A]">{formatInrFromPaise(summary.totalEligiblePaise)}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Pending Approval</div>
            <div className="mt-2 text-xl font-extrabold text-[#D97706]">{summary.pendingApproval}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Processing / Reserved</div>
            <div className="mt-2 text-xl font-extrabold text-[#4520B8]">{summary.processing}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Completed</div>
            <div className="mt-2 text-xl font-extrabold text-[#1B6E3C]">{summary.completed}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Failed / Recon</div>
            <div className="mt-2 text-xl font-extrabold text-[#B42318]">{summary.failedOrRecon}</div>
          </Card>
        </div>

        <Card className="p-4">
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : refunds.length === 0 ? (
            <EmptyState
              icon={<RotateCcw className="h-6 w-6 text-[#4520B8]" />}
              title="No insurance refund intents yet"
              description="Refund intents created after verified VivoQuest settlement receipt will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EFEAF8] text-[11px] font-bold uppercase text-[#667085]">
                    <th className="py-2 pr-3">Refund Ref</th>
                    <th className="py-2 pr-3">Claim</th>
                    <th className="py-2 pr-3">Original Pay ID</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">Gateway Ref</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {refunds.map((r) => (
                    <tr key={r.id} className="border-b border-[#F5F2FF]">
                      <td className="py-2.5 pr-3 font-mono font-bold text-[#17143A]">{r.refund_ref || `#${r.id}`}</td>
                      <td className="py-2.5 pr-3">
                        <Link href={`/admin/insurance/claims/${r.claim_id}`} className="font-bold text-[#4520B8] hover:underline">
                          Claim #{r.claim_id}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{r.original_payment_id || "—"}</td>
                      <td className="py-2.5 pr-3 font-semibold">{formatInrFromPaise(r.refund_amount_paise)}</td>
                      <td className="py-2.5 pr-3 font-mono">{r.gateway_refund_id || "—"}</td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${insStatusBadgeClass(r.status)}`}>
                          {formatInsStatus(r.status)}
                        </span>
                      </td>
                      <td className="py-2.5 text-right space-x-2">
                        {r.status === "pending_approval" && (
                          <Button variant="secondary" size="sm" disabled={!gateEnabled} onClick={() => runRefundAction(`/admin/insurance/refunds/${r.id}/approve`)}>
                            Approve
                          </Button>
                        )}
                        {(r.status === "approved_for_processing" || r.status === "failed") && (
                          <Button variant="primary" size="sm" disabled={!gateEnabled} onClick={() => runRefundAction(`/admin/insurance/refunds/${r.id}/execute`)}>
                            Execute
                          </Button>
                        )}
                        {r.status === "reconciliation_required" && (
                          <Button variant="secondary" size="sm" disabled={!gateEnabled} onClick={() => runRefundAction(`/admin/insurance/refunds/${r.id}/reconcile`)}>
                            Reconcile
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
