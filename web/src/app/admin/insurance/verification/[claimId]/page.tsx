"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileWarning,
  Send,
  XCircle,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import {
  adminInsuranceFetch,
  AdminInsuranceClaimRow,
  AdminInsurancePolicyRow,
  fetchAdminInsuranceDocBlobUrl,
  formatInsStatus,
  insStatusBadgeClass,
} from "@/lib/insuranceApi";

const CHECKLIST_ITEMS = [
  "Document is readable and uncropped",
  "Required pages are available",
  "Policyholder details match beneficiary",
  "Policy number matches submitted policy",
  "Insurance company information is consistent",
  "Policy validity dates are active",
  "Relevant service date & supporting docs reviewed",
  "Patient consent is valid and recorded",
];

const DOC_CATEGORIES = [
  { value: "policy_document", label: "Insurance Policy Document" },
  { value: "insurance_card", label: "Insurance Card" },
  { value: "identity_doc", label: "Policyholder Identification" },
  { value: "claim_form", label: "Claim Form" },
  { value: "prescription", label: "Doctor Prescription" },
  { value: "medical_report", label: "Medical Report" },
  { value: "discharge_summary", label: "Hospital Discharge Summary" },
  { value: "service_invoice", label: "Healthcare Service Invoice" },
  { value: "payment_receipt", label: "Payment Receipt" },
  { value: "visit_report", label: "Homecare Visit Report" },
  { value: "supporting_medical", label: "Supporting Medical Documents" },
  { value: "insurer_other", label: "Other Requested Documents" },
];

type DecisionAction = "under_review" | "verified" | "additional_docs_required" | "rejected";
const QUEUE_STATE_KEY = "vq_ins_ver_queue_state_v1";

export default function AdminInsuranceVerificationDetailPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const claimId = Number(params?.claimId || 0);
  const backQs = searchParams.toString();

  const [userName, setUserName] = useState("Admin");
  const [claim, setClaim] = useState<AdminInsuranceClaimRow | null>(null);
  const [policy, setPolicy] = useState<AdminInsurancePolicyRow | null>(null);
  const [queueIds, setQueueIds] = useState<number[]>([]);

  const [checklist, setChecklist] = useState<Record<number, boolean>>({});
  const [decision, setDecision] = useState<DecisionAction>("under_review");
  const [reason, setReason] = useState("");
  const [reqDocType, setReqDocType] = useState("policy_document");
  const [reqInstructions, setReqInstructions] = useState("");
  const [dirty, setDirty] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState("");
  const [previewName, setPreviewName] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(QUEUE_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.ids)) setQueueIds(parsed.ids.map(Number));
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const load = useCallback(async () => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    if (!claimId) {
      setError("Invalid verification request ID.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const detail = await adminInsuranceFetch<AdminInsuranceClaimRow>(
        `/admin/insurance/claims/${claimId}`,
        sess.token,
        router
      );
      setClaim(detail);
      const hasDocs = (detail.documents || []).length > 0;
      setDecision(hasDocs ? "verified" : "under_review");
      if (detail.policy_id) {
        const pol = await adminInsuranceFetch<AdminInsurancePolicyRow>(
          `/admin/insurance/policies/${detail.policy_id}`,
          sess.token,
          router
        ).catch(() => null);
        setPolicy(pol);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load verification request");
    } finally {
      setLoading(false);
    }
  }, [claimId, router]);

  useEffect(() => {
    load();
  }, [load]);

  const docs = claim?.documents || [];
  const hasDocuments = docs.length > 0;
  const checkedCount = CHECKLIST_ITEMS.filter((_, idx) => Boolean(checklist[idx])).length;
  const allChecked = checkedCount === CHECKLIST_ITEMS.length;

  const { prevId, nextId } = useMemo(() => {
    const idx = queueIds.indexOf(claimId);
    if (idx === -1) return { prevId: null, nextId: null };
    return {
      prevId: idx > 0 ? queueIds[idx - 1] : null,
      nextId: idx >= 0 && idx < queueIds.length - 1 ? queueIds[idx + 1] : null,
    };
  }, [queueIds, claimId]);

  function navigateSafely(href: string) {
    if (dirty && !window.confirm("You have unsaved verification notes or checklist changes. Leave without saving?")) {
      return;
    }
    setDirty(false);
    router.push(href);
  }

  async function handlePreviewDoc(docId: number, mimeType: string, fileName: string) {
    const sess = getAdminSession();
    if (!sess) return;
    try {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const url = await fetchAdminInsuranceDocBlobUrl(sess.token, docId);
      setPreviewUrl(url);
      setPreviewMime(mimeType);
      setPreviewName(fileName);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not preview document");
    }
  }

  async function handleSingleDocVerify(docId: number, status: "verified" | "rejected") {
    const sess = getAdminSession();
    if (!sess || !claim || submitting) return;
    if (status === "rejected" && !reason.trim()) {
      setError("Enter a rejection reason before rejecting a document.");
      return;
    }
    setSubmitting(true);
    setError("");
    setSuccessMsg("");
    try {
      await adminInsuranceFetch(`/admin/insurance/documents/${docId}/verify`, sess.token, router, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, reason: reason.trim() }),
      });
      setSuccessMsg(`Document marked as ${formatInsStatus(status)}.`);
      setDirty(false);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Document update failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitDecision() {
    const sess = getAdminSession();
    if (!sess || !claim || submitting) return;
    if (decision === "verified" && !hasDocuments) {
      setError("Cannot verify documents when no documents are uploaded. Request additional documents instead.");
      return;
    }
    if (decision === "rejected" && !reason.trim()) {
      setError("Please enter a clear rejection reason.");
      return;
    }
    if (decision === "additional_docs_required" && (!reason.trim() || !reqInstructions.trim())) {
      setError("Both an internal reason and patient-facing instructions are required.");
      return;
    }

    setSubmitting(true);
    setError("");
    setSuccessMsg("");
    try {
      if (decision === "additional_docs_required") {
        await adminInsuranceFetch("/admin/insurance/document-requests", sess.token, router, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            claim_id: claim.id,
            policy_id: claim.policy_id,
            doc_type: reqDocType,
            reason: reason.trim(),
            instructions: reqInstructions.trim(),
          }),
        });
        setReqInstructions("");
        setReason("");
        setDirty(false);
        setSuccessMsg("Additional document request sent to the patient's mobile app.");
        await load();
      } else {
        const updated = await adminInsuranceFetch<AdminInsuranceClaimRow>(
          `/admin/insurance/claims/${claim.id}/verify-documents`,
          sess.token,
          router,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: decision, reason: reason.trim() }),
          }
        );
        setClaim(updated);
        setReason("");
        setDirty(false);
        setSuccessMsg(
          `Status updated to ${formatInsStatus(decision)} — synchronized to the Patient Mobile App.`
        );
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Verification update failed");
    } finally {
      setSubmitting(false);
    }
  }

  const backHref = backQs ? `/admin/insurance/verification?${backQs}` : "/admin/insurance/verification";

  return (
    <AppShell
      title="Document Verification Details"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / VERIFICATION / REVIEW"
          title={claim ? `Review ${claim.claim_number}` : "Document Verification Details"}
          subtitle="Internal readability & consistency check only. Does not confirm insurer coverage or guarantee claim approval."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => navigateSafely(backHref)}>
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                Back to Verification Queue
              </Button>
              {prevId !== null && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigateSafely(`/admin/insurance/verification/${prevId}${backQs ? `?${backQs}` : ""}`)}
                >
                  <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                  Prev
                </Button>
              )}
              {nextId !== null && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigateSafely(`/admin/insurance/verification/${nextId}${backQs ? `?${backQs}` : ""}`)}
                >
                  Next
                  <ChevronRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          }
        />

        {loading ? (
          <Skeleton className="h-72 w-full" />
        ) : error && !claim ? (
          <ErrorState message={error} onRetry={load} />
        ) : claim ? (
          /* Two-Column Workspace: ~55% Left / ~45% Right on desktop */
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[55fr_45fr]">
            {/* Left Column — Patient, Policy & Documents */}
            <Card className="space-y-4 p-5 shadow-[0_6px_22px_rgba(69,32,184,0.05)]">
              <div className="flex items-center justify-between gap-2 border-b border-[#EFEAF8] pb-3">
                <h2 className="text-sm font-extrabold text-[#17143A]">Patient, Policy &amp; Documents</h2>
                <Link
                  href={`/admin/insurance/claims/${claim.id}`}
                  className="text-xs font-bold text-[#4520B8] hover:underline"
                >
                  Open Claim Lifecycle →
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#EFEAF8] bg-[#FAF8FF] p-3.5 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-[#667085]">Patient</span>
                  <div className="font-bold text-[#17143A]">{claim.patient_name || `Patient #${claim.patient_id}`}</div>
                </div>
                <div>
                  <span className="text-[#667085]">Claim Reference</span>
                  <div className="font-bold text-[#4520B8]">{claim.claim_number}</div>
                </div>
                <div>
                  <span className="text-[#667085]">Insurance Company</span>
                  <div className="font-semibold text-[#17143A]">{claim.insurer_name}</div>
                </div>
                <div>
                  <span className="text-[#667085]">Masked Policy Number</span>
                  <div className="font-mono font-semibold text-[#17143A]">{claim.policy_number_masked}</div>
                </div>
                <div>
                  <span className="text-[#667085]">Policy Validity</span>
                  <div className="font-semibold tabular-nums text-[#17143A]">
                    {policy ? `${policy.start_date} → ${policy.expiry_date}` : "-"}
                  </div>
                </div>
                <div>
                  <span className="text-[#667085]">Patient Consent</span>
                  <div className="font-semibold text-[#17143A]">
                    {policy?.consent_given ? `Active (${policy.consent_timestamp?.slice(0, 10) || "Recorded"})` : "Withdrawn / Missing"}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-[#667085]">Associated Healthcare Service</span>
                  <div className="font-semibold text-[#17143A]">
                    {formatInsStatus(claim.source_payment_type)} #{claim.source_payment_id}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                    Uploaded Documents ({docs.length})
                  </span>
                </div>

                {docs.length === 0 ? (
                  <div className="flex items-start gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
                    <div>
                      <div className="text-xs font-extrabold text-[#92400E]">No Documents Uploaded</div>
                      <p className="mt-0.5 text-xs text-[#92400E]/90">
                        Verification is disabled until required documents are uploaded and pass malware scanning. Use{" "}
                        <strong>Request Additional Documents</strong> in the right panel to notify the patient.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {docs.map((d) => {
                      const scanSt = d.malware_scan_status || "pending_scan";
                      const isClean = scanSt === "clean";
                      const scanCls = isClean
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : scanSt === "malware_detected" || scanSt === "quarantined"
                        ? "border-red-200 bg-red-50 text-red-700"
                        : "border-amber-200 bg-amber-50 text-amber-800";
                      return (
                        <div key={d.id} className="space-y-2 rounded-xl border border-[#E6E1F6] bg-[#FAF8FF] p-3.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-bold text-[#17143A]">
                                {d.file_name} <span className="text-[#4520B8]">v{d.version_number || 1}</span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-[#667085]">
                                {formatInsStatus(d.doc_type)} · {d.source_type}
                              </div>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${insStatusBadgeClass(d.verification_status)}`}>
                                {formatInsStatus(d.verification_status)}
                              </span>
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${scanCls}`}>
                                {formatInsStatus(scanSt)}
                              </span>
                            </div>
                          </div>

                          {!isClean && (
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800">
                              <FileWarning className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {scanSt === "malware_detected" || scanSt === "quarantined"
                                  ? "Quarantined by security policy. Preview & download disabled."
                                  : "Awaiting ClamAV security scan before preview or download."}
                              </span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <button
                              type="button"
                              disabled={!isClean}
                              onClick={() => handlePreviewDoc(d.id, d.mime_type, d.file_name)}
                              className={`inline-flex items-center gap-1 font-bold ${
                                isClean ? "cursor-pointer text-[#4520B8] hover:underline" : "cursor-not-allowed text-gray-400"
                              }`}
                            >
                              <Eye className="h-3.5 w-3.5" /> Preview
                            </button>
                            <button
                              type="button"
                              disabled={!isClean}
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
                              className={`inline-flex items-center gap-1 font-bold ${
                                isClean ? "cursor-pointer text-[#4520B8] hover:underline" : "cursor-not-allowed text-gray-400"
                              }`}
                            >
                              <Download className="h-3.5 w-3.5" /> Download
                            </button>
                            {!isClean && scanSt !== "malware_detected" && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const sess = getAdminSession();
                                  if (!sess) return;
                                  await adminInsuranceFetch(`/admin/insurance/documents/${d.id}/rescan`, sess.token, router, {
                                    method: "POST",
                                  });
                                  await load();
                                }}
                                className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#4520B8] hover:underline"
                              >
                                Re-scan
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleSingleDocVerify(d.id, "verified")}
                              className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#1B6E3C] hover:underline"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Verify Doc
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSingleDocVerify(d.id, "rejected")}
                              className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#B42318] hover:underline"
                            >
                              <XCircle className="h-3.5 w-3.5" /> Reject Doc
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {previewUrl && (
                <div className="space-y-2 rounded-xl border border-[#D4C6FF] bg-[#FAF8FF] p-3">
                  <div className="flex items-center justify-between">
                    <span className="truncate text-xs font-bold text-[#17143A]">Preview: {previewName}</span>
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(previewUrl);
                        setPreviewUrl(null);
                      }}
                      className="text-xs font-bold text-[#667085] hover:text-[#17143A]"
                    >
                      Close Preview
                    </button>
                  </div>
                  {previewMime === "application/pdf" ? (
                    <iframe src={previewUrl} className="h-[460px] w-full rounded-lg border border-[#E4DFF5] bg-white" title="Document Preview" />
                  ) : (
                    <img src={previewUrl} alt={previewName} className="max-h-[460px] w-full rounded-lg border border-[#E4DFF5] bg-white object-contain" />
                  )}
                </div>
              )}
            </Card>

            {/* Right Column — Review Checklist & Decision */}
            <Card className="space-y-3.5 p-5 shadow-[0_6px_22px_rgba(69,32,184,0.05)]">
              <div className="flex items-center justify-between border-b border-[#EFEAF8] pb-3">
                <h2 className="text-sm font-extrabold text-[#17143A]">Review Checklist &amp; Decision</h2>
                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${insStatusBadgeClass(claim.doc_verification_status)}`}>
                  {formatInsStatus(claim.doc_verification_status)}
                </span>
              </div>

              {/* Checklist */}
              <div className="space-y-1.5 rounded-xl border border-[#EFEAF8] bg-[#FAF8FF] p-3 text-xs">
                <div className="mb-1 flex items-center justify-between border-b border-[#E6E1F6] pb-1.5">
                  <span className="font-bold text-[#17143A]">Checklist ({checkedCount}/{CHECKLIST_ITEMS.length})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDirty(true);
                      if (allChecked) setChecklist({});
                      else {
                        const next: Record<number, boolean> = {};
                        CHECKLIST_ITEMS.forEach((_, i) => { next[i] = true; });
                        setChecklist(next);
                      }
                    }}
                    className="text-[11px] font-bold text-[#4520B8] hover:underline"
                  >
                    {allChecked ? "Clear All" : "Check All"}
                  </button>
                </div>
                {CHECKLIST_ITEMS.map((item, idx) => (
                  <label key={idx} className="flex cursor-pointer items-center gap-2 text-[#17143A]">
                    <input
                      type="checkbox"
                      checked={Boolean(checklist[idx])}
                      onChange={(e) => {
                        setDirty(true);
                        setChecklist((prev) => ({ ...prev, [idx]: e.target.checked }));
                      }}
                      className="accent-[#4520B8]"
                    />
                    <span>{item}</span>
                  </label>
                ))}
              </div>

              {/* Radio Decision Selector */}
              <div className="space-y-2 rounded-xl border border-[#E4DFF5] bg-white p-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">Verification Action</div>
                {(
                  [
                    { value: "under_review", label: "Start / Keep Under Review", desc: "Mark as actively being checked", disabled: false },
                    {
                      value: "verified",
                      label: "Verify Documents",
                      desc: hasDocuments ? "Documents are complete & readable" : "Disabled — no documents uploaded",
                      disabled: !hasDocuments,
                    },
                    { value: "additional_docs_required", label: "Request Additional Documents", desc: "Notify patient to upload missing or clearer files", disabled: false },
                    { value: "rejected", label: "Reject Documents", desc: "Documents are invalid or unreadable", disabled: false },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 transition ${
                      opt.disabled
                        ? "cursor-not-allowed border-[#EFEAF8] bg-gray-50 opacity-60"
                        : decision === opt.value
                        ? "cursor-pointer border-[#4520B8] bg-[#F5F2FF]"
                        : "cursor-pointer border-[#EFEAF8] hover:bg-[#FAF8FF]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="verification-decision"
                      value={opt.value}
                      disabled={opt.disabled}
                      checked={decision === opt.value}
                      onChange={() => {
                        setDirty(true);
                        setDecision(opt.value);
                      }}
                      className="mt-0.5 accent-[#4520B8]"
                    />
                    <div>
                      <div className="text-xs font-bold text-[#17143A]">{opt.label}</div>
                      <div className="text-[11px] text-[#667085]">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              {decision === "additional_docs_required" && (
                <div className="space-y-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3">
                  <div className="text-[11px] font-bold uppercase text-[#92400E]">Additional Document Request</div>
                  <select
                    value={reqDocType}
                    onChange={(e) => {
                      setDirty(true);
                      setReqDocType(e.target.value);
                    }}
                    className="w-full rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A]"
                  >
                    {DOC_CATEGORIES.map((dc) => (
                      <option key={dc.value} value={dc.value}>{dc.label}</option>
                    ))}
                  </select>
                  <textarea
                    value={reqInstructions}
                    onChange={(e) => {
                      setDirty(true);
                      setReqInstructions(e.target.value);
                    }}
                    rows={2}
                    placeholder="Patient-facing instructions (e.g., Please upload a clearer copy of your policy)..."
                    className="w-full rounded-xl border border-[#E4DFF5] bg-white p-2.5 text-xs text-[#17143A] outline-none focus:border-[#4520B8]"
                  />
                </div>
              )}

              <textarea
                value={reason}
                onChange={(e) => {
                  setDirty(true);
                  setReason(e.target.value);
                }}
                rows={2}
                placeholder={
                  decision === "rejected"
                    ? "Required: enter clear rejection reason..."
                    : decision === "additional_docs_required"
                    ? "Required: internal reason for requesting document..."
                    : "Optional admin notes..."
                }
                className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-2.5 text-xs text-[#17143A] outline-none focus:border-[#4520B8]"
              />

              <button
                type="button"
                disabled={submitting || (decision === "verified" && !hasDocuments)}
                onClick={handleSubmitDecision}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white transition ${
                  decision === "rejected"
                    ? "bg-[#B42318] hover:bg-[#912018]"
                    : "bg-[#4520B8] hover:bg-[#3A1B9D]"
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{submitting ? "Updating..." : "Update Verification Status"}</span>
              </button>

              {successMsg && (
                <div className="space-y-2 rounded-xl border border-[#B7E4C7] bg-[#E6F4EC] px-3 py-2.5 text-xs font-semibold text-[#1B6E3C]">
                  <div>{successMsg}</div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => navigateSafely(backHref)}
                      className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#1B6E3C] hover:underline"
                    >
                      Return to Queue
                    </button>
                    {nextId !== null && (
                      <button
                        type="button"
                        onClick={() =>
                          navigateSafely(`/admin/insurance/verification/${nextId}${backQs ? `?${backQs}` : ""}`)
                        }
                        className="rounded-lg bg-[#1B6E3C] px-2.5 py-1 text-[11px] font-bold text-white hover:opacity-90"
                      >
                        Review Next Request →
                      </button>
                    )}
                  </div>
                </div>
              )}

              {error && <p className="text-xs font-semibold text-[#B42318]">{error}</p>}
            </Card>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
