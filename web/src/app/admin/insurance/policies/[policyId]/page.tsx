"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Button, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { formatInrFromPaise } from "@/lib/formatters";
import {
  adminInsuranceFetch,
  AdminInsuranceClaimRow,
  AdminInsurancePolicyRow,
  fetchAdminPatientMap,
  formatInsStatus,
  insStatusBadgeClass,
  isPolicyExpired,
} from "@/lib/insuranceApi";

export default function AdminInsurancePolicyDetailPage() {
  const router = useRouter();
  const params = useParams<{ policyId: string }>();
  const policyId = Number(params?.policyId);
  const [userName, setUserName] = useState("Admin");
  const [policy, setPolicy] = useState<AdminInsurancePolicyRow | null>(null);
  const [claims, setClaims] = useState<AdminInsuranceClaimRow[]>([]);
  const [patientName, setPatientName] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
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
      const [found, cls] = await Promise.all([
        adminInsuranceFetch<AdminInsurancePolicyRow>(`/admin/insurance/policies/${policyId}`, sess.token, router),
        adminInsuranceFetch<AdminInsuranceClaimRow[]>("/admin/insurance/claims", sess.token, router),
      ]);
      setPolicy(found);
      setNotes(found.verification_notes || "");
      setPatientName(found.patient_name || `Patient #${found.patient_id}`);
      setClaims(cls.filter((c) => c.policy_id === policyId));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load policy");
    } finally {
      setLoading(false);
    }
  }, [policyId, router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleVerify(status: "verified" | "additional_docs_required" | "rejected") {
    const sess = getAdminSession();
    if (!sess || !policy || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const updated = await adminInsuranceFetch<AdminInsurancePolicyRow>(
        `/admin/insurance/policies/${policy.id}/verify`,
        sess.token,
        router,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, notes }),
        }
      );
      setPolicy(updated);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to update verification");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell
      title="Policy Details"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / POLICIES / DETAILS"
          title={policy ? `${policy.insurer_name} (${policy.policy_number_masked})` : "Policy Details"}
          subtitle={patientName}
          action={
            <Link href="/admin/insurance/policies">
              <Button variant="secondary" size="sm">Back to Policies</Button>
            </Link>
          }
        />

        {loading ? (
          <Skeleton className="h-56 w-full" />
        ) : error && !policy ? (
          <ErrorState message={error} onRetry={load} />
        ) : policy ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="space-y-3 p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#17143A]">Policy &amp; Consent Information</h2>
                <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${insStatusBadgeClass(policy.verification_status)}`}>
                  {formatInsStatus(policy.verification_status)}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div><span className="text-[#667085]">Patient:</span> <Link href={`/admin/patients/${policy.patient_id}`} className="font-bold text-[#4520B8] hover:underline">{patientName}</Link></div>
                <div><span className="text-[#667085]">Policyholder:</span> <strong>{policy.policyholder_name}</strong> ({policy.relationship_to_patient})</div>
                <div><span className="text-[#667085]">Policy Type:</span> <strong>{formatInsStatus(policy.policy_type)}</strong></div>
                <div><span className="text-[#667085]">Sum Insured:</span> <strong>{formatInrFromPaise(policy.sum_insured_paise)}</strong></div>
                <div>
                  <span className="text-[#667085]">Validity:</span> <strong>{policy.start_date} → {policy.expiry_date}</strong>
                  {isPolicyExpired(policy.expiry_date) && (
                    <span className="ml-2 rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-bold text-[#B42318]">Expired</span>
                  )}
                </div>
                <div><span className="text-[#667085]">Consent:</span> <strong>{policy.consent_given ? `Yes (${policy.consent_timestamp?.slice(0, 10) || ""})` : "No"}</strong></div>
              </div>

              <div className="border-t border-[#EFEAF8] pt-3">
                <h3 className="mb-2 text-xs font-bold uppercase text-[#667085]">Linked Claims ({claims.length})</h3>
                {claims.length === 0 ? (
                  <p className="text-xs text-[#667085]">No claims linked to this policy yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {claims.map((c) => (
                      <Link
                        key={c.id}
                        href={`/admin/insurance/claims/${c.id}`}
                        className="flex items-center justify-between rounded-xl border border-[#EFEAF8] bg-[#FAF8FF] px-3 py-2 text-xs hover:border-[#4520B8]"
                      >
                        <span className="font-bold text-[#17143A]">{c.claim_number}</span>
                        <span>{formatInsStatus(c.claim_status)}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            <Card className="space-y-3 p-5">
              <h2 className="text-sm font-bold text-[#17143A]">Internal Policy Verification</h2>
              <p className="text-xs text-[#667085]">
                Internal verification confirms document completeness only and does not guarantee insurer approval.
              </p>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={4}
                placeholder="Admin verification notes or reason..."
                className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3 text-xs text-[#17143A] outline-none focus:border-[#4520B8]"
              />
              {error && <p className="text-xs font-semibold text-[#B42318]">{error}</p>}
              <div className="space-y-2">
                <Button variant="primary" size="sm" className="w-full" disabled={submitting} onClick={() => handleVerify("verified")}>
                  Verify Policy
                </Button>
                <Button variant="secondary" size="sm" className="w-full" disabled={submitting} onClick={() => handleVerify("additional_docs_required")}>
                  Request Additional Documents
                </Button>
                <Button variant="secondary" size="sm" className="w-full border-[#FECDCA] bg-[#FEF2F2] text-[#B42318]" disabled={submitting} onClick={() => handleVerify("rejected")}>
                  Reject Policy
                </Button>
              </div>
            </Card>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
