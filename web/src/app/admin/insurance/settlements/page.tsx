"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Landmark, Search } from "lucide-react";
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

interface SettlementApiRow {
  id: number;
  settlement_ref: string;
  claim_id: number;
  insurer_name: string;
  tpa_name: string;
  external_claim_ref: string;
  currency: string;
  receiver_type: string;
  payment_method: string;
  received_amount_paise: number;
  allocated_amount_paise: number;
  utr_or_reference: string;
  settlement_date: string;
  verification_status: string;
  received_at: string | null;
}

export default function AdminInsuranceSettlementsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Admin");
  const [claims, setClaims] = useState<AdminInsuranceClaimRow[]>([]);
  const [settlements, setSettlements] = useState<SettlementApiRow[]>([]);
  const [reports, setReports] = useState<(AdminInsuranceReports & { financial_execution_enabled?: boolean }) | null>(null);
  const [search, setSearch] = useState("");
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
      const [cls, stls, rep] = await Promise.all([
        adminInsuranceFetch<AdminInsuranceClaimRow[]>("/admin/insurance/claims", sess.token, router),
        adminInsuranceFetch<SettlementApiRow[]>("/admin/insurance/settlements", sess.token, router),
        adminInsuranceFetch<AdminInsuranceReports & { financial_execution_enabled?: boolean }>("/admin/insurance/reports", sess.token, router),
      ]);
      setClaims(cls);
      setSettlements(stls);
      setReports(rep);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load settlements");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  const summary = useMemo(() => {
    return {
      totalVerified: reports?.total_settlement_received_paise || 0,
      awaitingCount: claims.filter((c) => ["approved", "partially_approved"].includes(c.claim_status) && c.settlement_status === "pending").length,
      partialCount: claims.filter((c) => c.settlement_status === "partially_settled").length,
      reconCount: settlements.filter((s) => s.verification_status === "reconciliation_required").length,
    };
  }, [claims, settlements, reports]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return settlements;
    return settlements.filter(
      (s) =>
        s.settlement_ref.toLowerCase().includes(q) ||
        s.utr_or_reference.toLowerCase().includes(q) ||
        s.insurer_name.toLowerCase().includes(q) ||
        s.external_claim_ref.toLowerCase().includes(q)
    );
  }, [settlements, search]);

  const gateEnabled = Boolean(reports?.financial_execution_enabled);

  async function handleVerify(settlementId: number, status: "verified" | "reconciliation_required") {
    const sess = getAdminSession();
    if (!sess) return;
    setError("");
    try {
      await adminInsuranceFetch(`/admin/insurance/settlements/${settlementId}/verify`, sess.token, router, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, notes: `Admin ${status}` }),
      });
      load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Verification failed");
    }
  }

  return (
    <AppShell
      title="Insurance Settlements"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / SETTLEMENTS"
          title="Insurance Settlements & Verification"
          subtitle={
            gateEnabled
              ? "Maker-checker settlement verification enabled in authorized mode."
              : "Financial execution gate is disabled (insurance_financial_execution_enabled = False)."
          }
          action={
            <Link href="/admin/insurance">
              <Button variant="secondary" size="sm">Back to Overview</Button>
            </Link>
          }
        />

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Total Verified Settlement</div>
            <div className="mt-2 text-2xl font-extrabold text-[#17143A]">{formatInrFromPaise(summary.totalVerified)}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Awaiting Settlement</div>
            <div className="mt-2 text-2xl font-extrabold text-[#D97706]">{summary.awaitingCount}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Partially Settled Claims</div>
            <div className="mt-2 text-2xl font-extrabold text-[#4520B8]">{summary.partialCount}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase text-[#667085]">Reconciliation Required</div>
            <div className="mt-2 text-2xl font-extrabold text-[#B42318]">{summary.reconCount}</div>
          </Card>
        </div>

        <Card className="p-4">
          <div className="mb-3 relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#667085]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search settlement ref, UTR, insurer, or claim ref..."
              className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] py-2 pl-9 pr-3 text-xs text-[#17143A] outline-none focus:border-[#4520B8]"
            />
          </div>

          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Landmark className="h-6 w-6 text-[#4520B8]" />}
              title="No settlement records yet"
              description="Recorded insurer settlements and direct-to-patient payouts will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EFEAF8] text-[11px] font-bold uppercase text-[#667085]">
                    <th className="py-2 pr-3">Settlement Ref</th>
                    <th className="py-2 pr-3">Claim</th>
                    <th className="py-2 pr-3">Insurer</th>
                    <th className="py-2 pr-3">Receiver</th>
                    <th className="py-2 pr-3">Allocated</th>
                    <th className="py-2 pr-3">UTR / Ref</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Verification</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => (
                    <tr key={s.id} className="border-b border-[#F5F2FF]">
                      <td className="py-2.5 pr-3 font-mono font-bold text-[#17143A]">{s.settlement_ref || `#${s.id}`}</td>
                      <td className="py-2.5 pr-3">
                        <Link href={`/admin/insurance/claims/${s.claim_id}`} className="font-bold text-[#4520B8] hover:underline">
                          Claim #{s.claim_id}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3">{s.insurer_name || "—"}</td>
                      <td className="py-2.5 pr-3">{s.receiver_type === "patient" ? "Paid Directly to Patient" : "VivoQuest"}</td>
                      <td className="py-2.5 pr-3 font-semibold">{formatInrFromPaise(s.allocated_amount_paise)}</td>
                      <td className="py-2.5 pr-3 font-mono">{s.utr_or_reference || "—"}</td>
                      <td className="py-2.5 pr-3">{s.settlement_date || s.received_at?.slice(0, 10) || "-"}</td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${insStatusBadgeClass(s.verification_status)}`}>
                          {formatInsStatus(s.verification_status)}
                        </span>
                      </td>
                      <td className="py-2.5 text-right space-x-2">
                        {s.verification_status === "verification_pending" && (
                          <Button variant="primary" size="sm" disabled={!gateEnabled} onClick={() => handleVerify(s.id, "verified")}>
                            Verify Receipt
                          </Button>
                        )}
                        <Link href={`/admin/insurance/claims/${s.claim_id}`} className="font-bold text-[#4520B8] hover:underline">
                          View
                        </Link>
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
