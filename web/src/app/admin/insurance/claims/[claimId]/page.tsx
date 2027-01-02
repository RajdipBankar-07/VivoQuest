"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { CheckCircle2, Clock, Download, Eye, FileBox, Send } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { formatInrFromPaise } from "@/lib/formatters";
import {
  adminInsuranceFetch,
  AdminInsuranceAuditRow,
  AdminInsuranceClaimRow,
  AdminInsurancePolicyRow,
  fetchAdminInsuranceDocBlobUrl,
  formatInsStatus,
  insStatusBadgeClass,
} from "@/lib/insuranceApi";

type DetailTab = "overview" | "documents" | "queries" | "timeline" | "payment" | "activity";

export default function AdminInsuranceClaimDetailPage() {
  const router = useRouter();
  const params = useParams<{ claimId: string }>();
  const claimId = Number(params?.claimId);
  const [userName, setUserName] = useState("Admin");
  const [claim, setClaim] = useState<AdminInsuranceClaimRow | null>(null);
  const [policy, setPolicy] = useState<AdminInsurancePolicyRow | null>(null);
  const [auditRows, setAuditRows] = useState<AdminInsuranceAuditRow[]>([]);
  const [tab, setTab] = useState<DetailTab>("overview");

  // Submission form
  const [subMethod, setSubMethod] = useState<"manual_portal" | "authorized_email">("manual_portal");
  const [subChannel, setSubChannel] = useState("");
  const [extClaimRef, setExtClaimRef] = useState("");
  const [tpaName, setTpaName] = useState("");
  const [tpaRef, setTpaRef] = useState("");
  const [subEvidence, setSubEvidence] = useState("");

  // Decision form
  const [nextStatus, setNextStatus] = useState("under_review");
  const [approvedInr, setApprovedInr] = useState("");
  const [insurerRef, setInsurerRef] = useState("");
  const [decisionDate, setDecisionDate] = useState(new Date().toISOString().slice(0, 10));
  const [decisionEvidence, setDecisionEvidence] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Query form
  const [qRef, setQRef] = useState("");
  const [qDate, setQDate] = useState(new Date().toISOString().slice(0, 10));
  const [qInfo, setQInfo] = useState("");
  const [qDocType, setQDocType] = useState("");
  const [qInstructions, setQInstructions] = useState("");
  const [qRespEvidence, setQRespEvidence] = useState("");

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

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
      const [cl, pols, aud] = await Promise.all([
        adminInsuranceFetch<AdminInsuranceClaimRow>(`/admin/insurance/claims/${claimId}`, sess.token, router),
        adminInsuranceFetch<AdminInsurancePolicyRow[]>("/admin/insurance/policies", sess.token, router),
        adminInsuranceFetch<AdminInsuranceAuditRow[]>("/admin/insurance/audit-log", sess.token, router),
      ]);
      setClaim(cl);
      setPolicy(pols.find((p) => p.id === cl.policy_id) || null);
      setAuditRows(aud.filter((a) => a.resource === `insurance_claim:${cl.id}`));
      setInsurerRef(cl.insurer_reference_no || "");
      if (cl.approved_amount_paise > 0) setApprovedInr(String(Math.round(cl.approved_amount_paise / 100)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load claim details");
    } finally {
      setLoading(false);
    }
  }, [claimId, router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handlePreparePackage() {
    const sess = getAdminSession();
    if (!sess || !claim || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const updated = await adminInsuranceFetch<AdminInsuranceClaimRow>(
        `/admin/insurance/claims/${claim.id}/prepare-package`,
        sess.token,
        router,
        { method: "POST" }
      );
      setClaim(updated);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not prepare claim package");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManualSubmit() {
    const sess = getAdminSession();
    if (!sess || !claim || submitting) return;
    if (!subChannel.trim() || !extClaimRef.trim() || !subEvidence.trim()) {
      setError("Submission channel, external claim reference, and submission evidence are required.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const updated = await adminInsuranceFetch<AdminInsuranceClaimRow>(
        `/admin/insurance/claims/${claim.id}/submit`,
        sess.token,
        router,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            submission_method: subMethod,
            submission_channel: subChannel.trim(),
            external_claim_ref: extClaimRef.trim(),
            tpa_name: tpaName.trim(),
            tpa_reference_no: tpaRef.trim(),
            submission_evidence: subEvidence.trim(),
          }),
        }
      );
      setClaim(updated);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not record submission");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusUpdate() {
    const sess = getAdminSession();
    if (!sess || !claim || submitting) return;
    if (nextStatus === "rejected" && (!rejectionReason.trim() || !decisionEvidence.trim())) {
      setError("Rejection reason and supporting decision evidence are required.");
      return;
    }
    if ((nextStatus === "approved" || nextStatus === "partially_approved") && (!approvedInr.trim() || !decisionEvidence.trim())) {
      setError("Approved amount and supporting decision evidence are required.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        claim_status: nextStatus,
        insurer_reference_no: insurerRef.trim(),
        decision_date: decisionDate.trim(),
        decision_evidence: decisionEvidence.trim(),
        rejection_reason: rejectionReason.trim(),
      };
      if (approvedInr.trim()) {
        body.approved_amount_paise = Math.round(Number(approvedInr) * 100);
      }
      const updated = await adminInsuranceFetch<AdminInsuranceClaimRow>(
        `/admin/insurance/claims/${claim.id}/status`,
        sess.token,
        router,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      setClaim(updated);
      setConfirmOpen(false);
      load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Status update failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordQuery() {
    const sess = getAdminSession();
    if (!sess || !claim || submitting) return;
    if (!qInfo.trim() || !qInstructions.trim()) {
      setError("Requested information and patient instructions are required.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const updated = await adminInsuranceFetch<AdminInsuranceClaimRow>(
        `/admin/insurance/claims/${claim.id}/queries`,
        sess.token,
        router,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query_reference: qRef.trim(),
            received_date: qDate.trim(),
            requested_info: qInfo.trim(),
            requested_doc_type: qDocType,
            patient_instructions: qInstructions.trim(),
          }),
        }
      );
      setClaim(updated);
      setQInfo("");
      setQInstructions("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not record insurer query");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRespondQuery(queryId: number) {
    const sess = getAdminSession();
    if (!sess || !claim || submitting) return;
    if (!qRespEvidence.trim()) {
      setError("Supporting evidence is required to mark query response submitted.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const updated = await adminInsuranceFetch<AdminInsuranceClaimRow>(
        `/admin/insurance/claims/${claim.id}/queries/${queryId}/respond`,
        sess.token,
        router,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ supporting_evidence: qRespEvidence.trim() }),
        }
      );
      setClaim(updated);
      setQRespEvidence("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not submit query response");
    } finally {
      setSubmitting(false);
    }
  }

  const patientDisplay = claim ? claim.patient_name || `Patient #${claim.patient_id}` : "";

  return (
    <AppShell
      title="Claim Details"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / CLAIMS / DETAILS"
          title={claim ? `${claim.claim_number} — ${patientDisplay}` : "Claim Details"}
          subtitle={claim ? `${claim.insurer_name} (${claim.policy_number_masked}) · ${formatInsStatus(claim.service_category || "home_nursing_visits")}` : ""}
          action={
            <Link href="/admin/insurance/claims">
              <Button variant="secondary" size="sm">Back to Claims</Button>
            </Link>
          }
        />

        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : error && !claim ? (
          <ErrorState message={error} onRetry={load} />
        ) : claim ? (
          <>
            {/* 4 Independent Status Tracks */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: "1. Document Verification", status: claim.doc_verification_status },
                { label: "2. Insurance Claim", status: claim.claim_status },
                { label: "3. Insurance Settlement", status: claim.settlement_status },
                { label: "4. Patient Refund", status: claim.refund_status },
              ].map((t) => (
                <Card key={t.label} className="p-3.5">
                  <div className="text-[11px] font-bold uppercase text-[#667085]">{t.label}</div>
                  <div className="mt-2">
                    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${insStatusBadgeClass(t.status)}`}>
                      {formatInsStatus(t.status)}
                    </span>
                  </div>
                </Card>
              ))}
            </div>

            {/* Internal Tabs */}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["overview", "Preparation & Submission"],
                  ["documents", `Documents (${(claim.documents || []).length})`],
                  ["queries", `Insurer Queries (${(claim.insurer_queries || []).length})`],
                  ["timeline", `Claim Timeline (${(claim.status_history || []).length})`],
                  ["payment", "Payment & Refund"],
                  ["activity", `Activity History (${auditRows.length})`],
                ] as [DetailTab, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                    tab === k ? "bg-[#4520B8] text-white" : "border border-[#E4DFF5] bg-white text-[#4B5565] hover:text-[#4520B8]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "overview" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {/* Left 2 cols: Patient/Policy + Claim Package + Manual Submission */}
                <div className="space-y-4 lg:col-span-2">
                  <Card className="space-y-3 p-5">
                    <h2 className="text-sm font-bold text-[#17143A]">Claim Preparation Summary</h2>
                    <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                      <div><span className="text-[#667085]">Patient:</span> <Link href={`/admin/patients/${claim.patient_id}`} className="font-bold text-[#4520B8] hover:underline">{patientDisplay}</Link></div>
                      <div><span className="text-[#667085]">Insurer:</span> <strong>{claim.insurer_name}</strong> ({claim.policy_number_masked})</div>
                      <div><span className="text-[#667085]">Service Category:</span> <strong>{formatInsStatus(claim.service_category || "home_nursing_visits")}</strong></div>
                      <div><span className="text-[#667085]">Coverage Status:</span> <strong>{formatInsStatus(claim.coverage_status || "unknown")}</strong></div>
                      <div><span className="text-[#667085]">Policy Validity:</span> <strong>{policy ? `${policy.start_date} → ${policy.expiry_date}` : "-"}</strong></div>
                      <div><span className="text-[#667085]">Consent:</span> <strong>{policy?.consent_given && !policy?.consent_withdrawn_at ? "Active" : "Withdrawn / Missing"}</strong></div>
                      <div><span className="text-[#667085]">External Claim Ref:</span> <strong className="font-mono">{claim.insurer_reference_no || "—"}</strong></div>
                      <div><span className="text-[#667085]">TPA Ref:</span> <strong className="font-mono">{claim.tpa_reference_no || "—"}</strong></div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEAF8] pt-3">
                      <Button variant="primary" size="sm" disabled={submitting || claim.doc_verification_status !== "verified"} onClick={handlePreparePackage}>
                        <FileBox className="h-3.5 w-3.5" />
                        {claim.package_ready ? "Refresh Claim Package" : "Prepare Claim Package"}
                      </Button>
                      {claim.package_ready && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            const blob = new Blob([JSON.stringify(claim.package_manifest || {}, null, 2)], { type: "application/json" });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = `${claim.claim_number}_package_manifest.json`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                        >
                          <Download className="h-3.5 w-3.5" /> Download Manifest
                        </Button>
                      )}
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${claim.package_ready ? "bg-[#E6F4EC] text-[#1B6E3C] border-[#B7E4C7]" : "bg-[#FFF7E6] text-[#8A5A00] border-[#FFE7A8]"}`}>
                        {claim.package_ready ? "Package Ready" : "Package Not Ready"}
                      </span>
                    </div>
                  </Card>

                  {/* Manual / Authorized Email Submission */}
                  <Card className="space-y-3 p-5">
                    <h2 className="text-sm font-bold text-[#17143A]">Insurer Submission Record</h2>
                    {claim.submitted_at ? (
                      <div className="space-y-1 text-xs text-[#4B5565]">
                        <div><strong>Method:</strong> {formatInsStatus(claim.submission_method || "")} ({claim.submission_channel})</div>
                        <div><strong>External Reference:</strong> <span className="font-mono">{claim.insurer_reference_no}</span></div>
                        <div><strong>Submitted At:</strong> {claim.submitted_at.replace("T", " ").slice(0, 16)}</div>
                        <div><strong>Evidence:</strong> {claim.submission_evidence}</div>
                      </div>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        <p className="text-[#667085]">
                          Requires verified documents, active consent, prepared package, and real insurer acknowledgement evidence. Automated insurer APIs remain disabled.
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <select value={subMethod} onChange={(e) => setSubMethod(e.target.value as "manual_portal" | "authorized_email")} className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 font-semibold">
                            <option value="manual_portal">Manual Insurer / TPA Portal</option>
                            <option value="authorized_email">Authorized Email Submission</option>
                          </select>
                          <input value={subChannel} onChange={(e) => setSubChannel(e.target.value)} placeholder="Official Portal URL or Verified Email" className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2" />
                          <input value={extClaimRef} onChange={(e) => setExtClaimRef(e.target.value)} placeholder="External Claim Reference *" className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2" />
                          <input value={tpaName} onChange={(e) => setTpaName(e.target.value)} placeholder="TPA Name (optional)" className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2" />
                          <input value={tpaRef} onChange={(e) => setTpaRef(e.target.value)} placeholder="TPA Reference (optional)" className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2" />
                        </div>
                        <textarea value={subEvidence} onChange={(e) => setSubEvidence(e.target.value)} rows={2} placeholder="Submission acknowledgement / receipt details *" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-2.5" />
                        <Button variant="primary" size="sm" disabled={submitting || !claim.package_ready} onClick={handleManualSubmit}>
                          <Send className="h-3.5 w-3.5" /> Record Insurer Submission
                        </Button>
                      </div>
                    )}
                  </Card>
                </div>

                {/* Right Col: Insurer Decision & Status Transition */}
                <Card className="space-y-3 p-5">
                  <h2 className="text-sm font-bold text-[#17143A]">Record Insurer Decision / Status</h2>
                  <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold">
                    <option value="under_review">Under Insurer Review</option>
                    <option value="partially_approved">Partially Approved</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                    <option value="withdrawn">Confirm Withdrawn</option>
                    <option value="closed">Close Claim</option>
                  </select>
                  <input value={insurerRef} onChange={(e) => setInsurerRef(e.target.value)} placeholder="Insurer Decision / Claim Ref" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2 text-xs" />
                  <input type="date" value={decisionDate} onChange={(e) => setDecisionDate(e.target.value)} className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2 text-xs" />
                  {(nextStatus === "approved" || nextStatus === "partially_approved") && (
                    <input value={approvedInr} onChange={(e) => setApprovedInr(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Approved Amount (INR) *" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2 text-xs" />
                  )}
                  <textarea value={decisionEvidence} onChange={(e) => setDecisionEvidence(e.target.value)} rows={2} placeholder="Supporting insurer decision evidence *" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-2.5 text-xs" />
                  {nextStatus === "rejected" && (
                    <textarea value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} rows={2} placeholder="Actual insurer rejection reason *" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-2.5 text-xs" />
                  )}
                  {error && <p className="text-xs font-semibold text-[#B42318]">{error}</p>}
                  {!confirmOpen ? (
                    <Button variant="primary" size="sm" className="w-full" onClick={() => setConfirmOpen(true)}>Update Claim Status</Button>
                  ) : (
                    <div className="space-y-2 rounded-xl border border-[#FFE7A8] bg-[#FFF7E6] p-3 text-xs">
                      <div className="font-bold text-[#8A5A00]">Confirm transition to {formatInsStatus(nextStatus)}?</div>
                      <div className="flex gap-2">
                        <Button variant="primary" size="sm" disabled={submitting} onClick={handleStatusUpdate}>Confirm</Button>
                        <Button variant="secondary" size="sm" onClick={() => setConfirmOpen(false)}>Cancel</Button>
                      </div>
                    </div>
                  )}
                </Card>
              </div>
            )}

            {tab === "queries" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="space-y-3 p-5">
                  <h2 className="text-sm font-bold text-[#17143A]">Record Insurer Query</h2>
                  <input value={qRef} onChange={(e) => setQRef(e.target.value)} placeholder="Query Reference" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2 text-xs" />
                  <input type="date" value={qDate} onChange={(e) => setQDate(e.target.value)} className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2 text-xs" />
                  <input value={qDocType} onChange={(e) => setQDocType(e.target.value)} placeholder="Requested doc_type (optional, e.g. discharge_summary)" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] px-3 py-2 text-xs" />
                  <textarea value={qInfo} onChange={(e) => setQInfo(e.target.value)} rows={2} placeholder="Requested information from insurer *" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-2.5 text-xs" />
                  <textarea value={qInstructions} onChange={(e) => setQInstructions(e.target.value)} rows={2} placeholder="Patient-facing instructions *" className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-2.5 text-xs" />
                  <Button variant="primary" size="sm" disabled={submitting} onClick={handleRecordQuery}>Record Insurer Query</Button>
                </Card>

                <Card className="space-y-3 p-5">
                  <h2 className="text-sm font-bold text-[#17143A]">Insurer Queries ({(claim.insurer_queries || []).length})</h2>
                  {(claim.insurer_queries || []).length === 0 ? (
                    <p className="text-xs text-[#667085]">No insurer queries recorded.</p>
                  ) : (
                    (claim.insurer_queries || []).map((q) => (
                      <div key={q.id} className="space-y-2 rounded-xl border border-[#EFEAF8] bg-[#FAF8FF] p-3 text-xs">
                        <div className="flex justify-between">
                          <span className="font-bold text-[#17143A]">{q.query_reference || `Query #${q.id}`}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${insStatusBadgeClass(q.status)}`}>{formatInsStatus(q.status)}</span>
                        </div>
                        <div className="text-[#4B5565]">{q.requested_info}</div>
                        <div className="text-[11px] text-[#667085]">Patient instructions: {q.patient_instructions}</div>
                        {q.status === "open" && (
                          <div className="space-y-2 pt-1">
                            <input value={qRespEvidence} onChange={(e) => setQRespEvidence(e.target.value)} placeholder="Evidence of response submission to insurer *" className="w-full rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-1.5 text-xs" />
                            <Button variant="secondary" size="sm" disabled={submitting} onClick={() => handleRespondQuery(q.id)}>Mark Response Submitted</Button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </Card>
              </div>
            )}

            {tab === "documents" && (
              <Card className="space-y-3 p-5">
                <h2 className="text-sm font-bold text-[#17143A]">Claim Documents</h2>
                {(claim.documents || []).map((d) => (
                  <div key={d.id} className="flex items-center justify-between rounded-xl border border-[#EFEAF8] bg-[#FAF8FF] px-3.5 py-2.5 text-xs">
                    <div>
                      <div className="font-bold text-[#17143A]">{d.file_name} (v{d.version_number || 1})</div>
                      <div className="text-[11px] text-[#667085]">{formatInsStatus(d.doc_type)} · {formatInsStatus(d.verification_status)}</div>
                    </div>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={async () => {
                          const sess = getAdminSession();
                          if (!sess) return;
                          if (previewUrl) URL.revokeObjectURL(previewUrl);
                          const url = await fetchAdminInsuranceDocBlobUrl(sess.token, d.id);
                          setPreviewUrl(url);
                          setPreviewMime(d.mime_type);
                        }}
                        className="inline-flex items-center gap-1 font-bold text-[#4520B8] hover:underline cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const sess = getAdminSession();
                          if (!sess) return;
                          const url = await fetchAdminInsuranceDocBlobUrl(sess.token, d.id);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = d.file_name;
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(url), 5000);
                        }}
                        className="inline-flex items-center gap-1 font-bold text-[#4520B8] hover:underline cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </button>
                    </div>
                  </div>
                ))}
                {previewUrl && (
                  <div className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-2">
                    {previewMime === "application/pdf" ? (
                      <iframe src={previewUrl} className="h-80 w-full rounded-lg" title="Document Preview" />
                    ) : (
                      <img src={previewUrl} alt="Document Preview" className="max-h-80 w-full rounded-lg object-contain" />
                    )}
                  </div>
                )}
              </Card>
            )}

            {tab === "timeline" && (
              <Card className="space-y-3 p-5">
                <h2 className="text-sm font-bold text-[#17143A]">Status History Timeline</h2>
                {(claim.status_history || []).map((h) => (
                  <div key={h.id} className="flex items-start gap-3 border-b border-[#F5F2FF] pb-2.5 text-xs">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4520B8]" />
                    <div>
                      <div className="font-bold text-[#17143A]">{formatInsStatus(h.track)}: {formatInsStatus(h.to_status)}</div>
                      {h.reason && <div className="text-[#4B5565]">{h.reason}</div>}
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#667085]">
                        <Clock className="h-3 w-3" />
                        <span>{h.created_at?.replace("T", " ").slice(0, 16) || "-"}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </Card>
            )}

            {tab === "payment" && (
              <Card className="space-y-3 p-5">
                <h2 className="text-sm font-bold text-[#17143A]">Payment, Approval &amp; Refund Breakdown</h2>
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                  <div className="rounded-xl bg-[#FAF8FF] p-3"><div className="text-[#667085]">Original Paid</div><div className="mt-1 text-base font-extrabold">{formatInrFromPaise(claim.patient_paid_paise)}</div></div>
                  <div className="rounded-xl bg-[#FAF8FF] p-3"><div className="text-[#667085]">Requested Claim</div><div className="mt-1 text-base font-extrabold">{formatInrFromPaise(claim.requested_claim_paise)}</div></div>
                  <div className="rounded-xl bg-[#FAF8FF] p-3"><div className="text-[#667085]">Approved (Not Yet Settled)</div><div className="mt-1 text-base font-extrabold">{formatInrFromPaise(claim.approved_amount_paise)}</div></div>
                  <div className="rounded-xl bg-[#FAF8FF] p-3"><div className="text-[#667085]">Disallowed</div><div className="mt-1 text-base font-extrabold">{formatInrFromPaise(claim.disallowed_amount_paise || 0)}</div></div>
                  <div className="rounded-xl bg-[#FAF8FF] p-3"><div className="text-[#667085]">Settlement Received</div><div className="mt-1 text-base font-extrabold">{formatInrFromPaise(claim.settlement_received_paise)}</div></div>
                  <div className="rounded-xl bg-[#FAF8FF] p-3"><div className="text-[#667085]">Eligible Refund</div><div className="mt-1 text-base font-extrabold">{formatInrFromPaise(claim.eligible_refund_paise)}</div></div>
                </div>
              </Card>
            )}

            {tab === "activity" && (
              <Card className="space-y-2 p-5">
                <h2 className="text-sm font-bold text-[#17143A]">Audit Activity</h2>
                {auditRows.map((a) => (
                  <div key={a.id} className="border-b border-[#F5F2FF] pb-2 text-xs">
                    <div className="font-bold text-[#17143A]">{a.action}</div>
                    <div className="text-[#4B5565]">{a.details}</div>
                    <div className="text-[11px] text-[#667085]">{a.created_at?.replace("T", " ").slice(0, 16) || "-"}</div>
                  </div>
                ))}
              </Card>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
