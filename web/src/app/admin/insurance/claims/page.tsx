"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, FileText, Search } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { formatInrFromPaise } from "@/lib/formatters";
import {
  adminInsuranceFetch,
  AdminInsuranceClaimRow,
  formatInsStatus,
  insStatusBadgeClass,
} from "@/lib/insuranceApi";

const PAGE_SIZE = 15;

export default function AdminInsuranceClaimsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Admin");
  const [claims, setClaims] = useState<AdminInsuranceClaimRow[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [docStatusFilter, setDocStatusFilter] = useState("all");
  const [insurerFilter, setInsurerFilter] = useState("all");
  const [submissionFilter, setSubmissionFilter] = useState("all");
  const [settlementFilter, setSettlementFilter] = useState("all");
  const [refundFilter, setRefundFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"newest" | "amount_desc">("newest");
  const [page, setPage] = useState(1);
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
      setClaims(await adminInsuranceFetch<AdminInsuranceClaimRow[]>("/admin/insurance/claims", sess.token, router));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load claims");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  const insurers = useMemo(
    () => Array.from(new Set(claims.map((c) => c.insurer_name).filter(Boolean))).sort(),
    [claims]
  );

  const counts = useMemo(
    () => ({
      prep: claims.filter((c) => ["draft", "submitted_to_vivoquest"].includes(c.claim_status)).length,
      ready: claims.filter((c) => c.claim_status === "ready_for_submission").length,
      submitted: claims.filter((c) => c.claim_status === "submitted_to_insurer").length,
      review: claims.filter((c) => c.claim_status === "under_review").length,
      queries: claims.filter((c) => c.claim_status === "insurer_query_received").length,
      awaitingSettlement: claims.filter((c) => ["approved", "partially_approved"].includes(c.claim_status) && c.settlement_status === "pending").length,
      rejected: claims.filter((c) => c.claim_status === "rejected").length,
    }),
    [claims]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = claims.filter((c) => {
      const pName = (c.patient_name || `Patient #${c.patient_id}`).toLowerCase();
      if (
        q &&
        !c.claim_number.toLowerCase().includes(q) &&
        !pName.includes(q) &&
        !c.insurer_name.toLowerCase().includes(q) &&
        !(c.insurer_reference_no || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      if (statusFilter !== "all" && c.claim_status !== statusFilter) return false;
      if (docStatusFilter !== "all" && c.doc_verification_status !== docStatusFilter) return false;
      if (insurerFilter !== "all" && c.insurer_name !== insurerFilter) return false;
      if (submissionFilter !== "all" && (c.submission_method || "none") !== submissionFilter) return false;
      if (settlementFilter !== "all" && c.settlement_status !== settlementFilter) return false;
      if (refundFilter !== "all" && c.refund_status !== refundFilter) return false;
      return true;
    });
    if (sortBy === "amount_desc") {
      return [...list].sort((a, b) => b.requested_claim_paise - a.requested_claim_paise);
    }
    return list;
  }, [claims, search, statusFilter, docStatusFilter, insurerFilter, submissionFilter, settlementFilter, refundFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <AppShell
      title="Insurance Claims"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / CLAIMS"
          title="Insurance Claims Management"
          subtitle="Manage claim preparation, manual insurer submission, insurer queries, decisions, and 4 independent status tracks."
          action={
            <Link href="/admin/insurance">
              <Button variant="secondary" size="sm">Back to Overview</Button>
            </Link>
          }
        />

        {/* Compact Actionable Counts */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {[
            { label: "Needs Prep", value: counts.prep, filter: "submitted_to_vivoquest" },
            { label: "Ready", value: counts.ready, filter: "ready_for_submission" },
            { label: "Submitted", value: counts.submitted, filter: "submitted_to_insurer" },
            { label: "Under Review", value: counts.review, filter: "under_review" },
            { label: "Insurer Queries", value: counts.queries, filter: "insurer_query_received" },
            { label: "Awaiting Settlement", value: counts.awaitingSettlement, filter: "approved" },
            { label: "Rejected", value: counts.rejected, filter: "rejected" },
          ].map((k) => (
            <button
              key={k.label}
              type="button"
              onClick={() => {
                setStatusFilter((prev) => (prev === k.filter ? "all" : k.filter));
                setPage(1);
              }}
              className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                statusFilter === k.filter
                  ? "border-[#4520B8] bg-[#F3F0FF]"
                  : "border-[#E4DFF5] bg-white hover:border-[#4520B8]/50"
              }`}
            >
              <div className="text-lg font-extrabold text-[#17143A]">{k.value}</div>
              <div className="text-[11px] font-semibold text-[#667085]">{k.label}</div>
            </button>
          ))}
        </div>

        <Card className="p-4">
          <div className="flex flex-wrap gap-2.5">
            <div className="relative flex-1 min-w-[210px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#667085]" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search Claim ID, external ref, patient, or insurer..."
                className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] py-2 pl-9 pr-3 text-xs text-[#17143A] outline-none focus:border-[#4520B8]"
              />
            </div>
            <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-2 text-xs font-semibold">
              <option value="all">All Claim Statuses</option>
              <option value="draft">Draft</option>
              <option value="submitted_to_vivoquest">Submitted to VivoQuest</option>
              <option value="ready_for_submission">Ready for Submission</option>
              <option value="submitted_to_insurer">Submitted to Insurer</option>
              <option value="under_review">Under Review</option>
              <option value="insurer_query_received">Insurer Query Received</option>
              <option value="additional_info_submitted">Additional Info Submitted</option>
              <option value="partially_approved">Partially Approved</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="withdrawal_requested">Withdrawal Requested</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="closed">Closed</option>
            </select>
            <select value={docStatusFilter} onChange={(e) => { setDocStatusFilter(e.target.value); setPage(1); }} className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-2 text-xs font-semibold">
              <option value="all">All Doc Statuses</option>
              <option value="submitted">Submitted</option>
              <option value="under_review">Under Review</option>
              <option value="additional_docs_required">Additional Docs Required</option>
              <option value="resubmitted">Resubmitted</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
            <select value={insurerFilter} onChange={(e) => { setInsurerFilter(e.target.value); setPage(1); }} className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-2 text-xs font-semibold">
              <option value="all">All Insurers</option>
              {insurers.map((ins) => <option key={ins} value={ins}>{ins}</option>)}
            </select>
            <select value={submissionFilter} onChange={(e) => { setSubmissionFilter(e.target.value); setPage(1); }} className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-2 text-xs font-semibold">
              <option value="all">All Submission Methods</option>
              <option value="manual_portal">Manual Portal</option>
              <option value="authorized_email">Authorized Email</option>
              <option value="none">Not Submitted</option>
            </select>
            <select value={settlementFilter} onChange={(e) => { setSettlementFilter(e.target.value); setPage(1); }} className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-2 text-xs font-semibold">
              <option value="all">All Settlements</option>
              <option value="pending">Pending</option>
              <option value="received">Received</option>
              <option value="paid_directly_to_patient">Paid to Patient</option>
              <option value="not_applicable">N/A</option>
            </select>
            <select value={refundFilter} onChange={(e) => { setRefundFilter(e.target.value); setPage(1); }} className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-2 text-xs font-semibold">
              <option value="all">All Refunds</option>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
              <option value="not_eligible">Not Eligible</option>
            </select>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as "newest" | "amount_desc")} className="rounded-xl border border-[#E4DFF5] bg-white px-2.5 py-2 text-xs font-semibold">
              <option value="newest">Newest First</option>
              <option value="amount_desc">Highest Requested</option>
            </select>
          </div>
        </Card>

        <Card className="p-4">
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6 text-[#4520B8]" />}
              title="No matching claims"
              description="Adjust your filters or wait for patients to raise insurance claims."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#EFEAF8] text-[11px] font-bold uppercase text-[#667085]">
                      <th className="py-2 pr-3">Claim ID</th>
                      <th className="py-2 pr-3">External Ref</th>
                      <th className="py-2 pr-3">Patient</th>
                      <th className="py-2 pr-3">Insurer</th>
                      <th className="py-2 pr-3">Paid</th>
                      <th className="py-2 pr-3">Requested</th>
                      <th className="py-2 pr-3">Approved</th>
                      <th className="py-2 pr-3">Docs</th>
                      <th className="py-2 pr-3">Claim</th>
                      <th className="py-2 pr-3">Settlement</th>
                      <th className="py-2 pr-3">Refund</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.map((c) => (
                      <tr key={c.id} className="border-b border-[#F5F2FF]">
                        <td className="py-2.5 pr-3 font-bold text-[#17143A]">{c.claim_number}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{c.insurer_reference_no || "—"}</td>
                        <td className="py-2.5 pr-3">{c.patient_name || `Patient #${c.patient_id}`}</td>
                        <td className="py-2.5 pr-3">{c.insurer_name}</td>
                        <td className="py-2.5 pr-3">{formatInrFromPaise(c.patient_paid_paise)}</td>
                        <td className="py-2.5 pr-3 font-semibold">{formatInrFromPaise(c.requested_claim_paise)}</td>
                        <td className="py-2.5 pr-3">{c.approved_amount_paise > 0 ? formatInrFromPaise(c.approved_amount_paise) : "—"}</td>
                        <td className="py-2.5 pr-3"><span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${insStatusBadgeClass(c.doc_verification_status)}`}>{formatInsStatus(c.doc_verification_status)}</span></td>
                        <td className="py-2.5 pr-3"><span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${insStatusBadgeClass(c.claim_status)}`}>{formatInsStatus(c.claim_status)}</span></td>
                        <td className="py-2.5 pr-3"><span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${insStatusBadgeClass(c.settlement_status)}`}>{formatInsStatus(c.settlement_status)}</span></td>
                        <td className="py-2.5 pr-3"><span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${insStatusBadgeClass(c.refund_status)}`}>{formatInsStatus(c.refund_status)}</span></td>
                        <td className="py-2.5 text-right">
                          <Link href={`/admin/insurance/claims/${c.id}`} className="inline-flex items-center gap-1 font-bold text-[#4520B8] hover:underline">
                            <Eye className="h-3.5 w-3.5" /> View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-[#667085]">
                <span>Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}</span>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((x) => x - 1)}>Prev</Button>
                  <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((x) => x + 1)}>Next</Button>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
