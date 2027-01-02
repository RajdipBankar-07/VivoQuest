"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileCheck2,
  FileWarning,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { adminInsuranceFetch, formatInsStatus, insStatusBadgeClass } from "@/lib/insuranceApi";

interface QueueItem {
  id: number;
  claim_number: string;
  patient_id: number;
  patient_name: string;
  insurer_name: string;
  policy_number_masked: string;
  document_count: number;
  doc_verification_status: string;
  claim_status: string;
  created_at: string | null;
}

interface QueueResponse {
  summary: {
    total: number;
    pending: number;
    under_review: number;
    additional_docs_required: number;
    verified: number;
    rejected: number;
  };
  insurers: string[];
  items: QueueItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

const STATUS_TABS = [
  { key: "all", label: "All Requests" },
  { key: "pending", label: "Pending" },
  { key: "under_review", label: "In Review" },
  { key: "additional_docs_required", label: "Docs Requested" },
  { key: "verified", label: "Verified" },
  { key: "rejected", label: "Rejected" },
];

const QUEUE_STATE_KEY = "vq_ins_ver_queue_state_v1";

function AdminInsuranceVerificationQueueInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [userName, setUserName] = useState("Admin");

  const [search, setSearch] = useState(() => searchParams.get("search") || "");
  const [status, setStatus] = useState(() => searchParams.get("status") || "all");
  const [insurer, setInsurer] = useState(() => searchParams.get("insurer") || "all");
  const [dateFrom, setDateFrom] = useState(() => searchParams.get("date_from") || "");
  const [dateTo, setDateTo] = useState(() => searchParams.get("date_to") || "");
  const [sort, setSort] = useState<"newest" | "oldest">(() =>
    searchParams.get("sort") === "oldest" ? "oldest" : "newest"
  );
  const [page, setPage] = useState(() => Math.max(1, Number(searchParams.get("page") || 1)));
  const [pageSize, setPageSize] = useState(() => {
    const n = Number(searchParams.get("page_size") || 25);
    return [10, 25, 50, 100].includes(n) ? n : 25;
  });

  const [data, setData] = useState<QueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const buildQueryString = useCallback(() => {
    const qs = new URLSearchParams();
    if (search.trim()) qs.set("search", search.trim());
    if (status !== "all") qs.set("status", status);
    if (insurer !== "all") qs.set("insurer", insurer);
    if (dateFrom) qs.set("date_from", dateFrom);
    if (dateTo) qs.set("date_to", dateTo);
    if (sort !== "newest") qs.set("sort", sort);
    qs.set("page", String(page));
    qs.set("page_size", String(pageSize));
    return qs.toString();
  }, [search, status, insurer, dateFrom, dateTo, sort, page, pageSize]);

  const load = useCallback(async () => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    setLoading(true);
    setError("");
    const qs = buildQueryString();
    try {
      const res = await adminInsuranceFetch<QueueResponse>(
        `/admin/insurance/verification-queue?${qs}`,
        sess.token,
        router
      );
      setData(res);
      try {
        sessionStorage.setItem(
          QUEUE_STATE_KEY,
          JSON.stringify({
            qs,
            ids: res.items.map((x) => x.id),
          })
        );
      } catch {
        // ignore storage failures
      }
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", `/admin/insurance/verification?${qs}`);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load verification queue");
    } finally {
      setLoading(false);
    }
  }, [router, buildQueryString]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 120);
    return () => clearTimeout(timer);
  }, [load]);

  function openDetails(claimId: number) {
    const qs = buildQueryString();
    router.push(`/admin/insurance/verification/${claimId}?${qs}`);
  }

  const summary = data?.summary || {
    total: 0,
    pending: 0,
    under_review: 0,
    additional_docs_required: 0,
    verified: 0,
    rejected: 0,
  };
  const items = data?.items || [];
  const totalFiltered = data?.total || 0;
  const totalPages = data?.total_pages || 1;
  const startIdx = totalFiltered === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIdx = Math.min(page * pageSize, totalFiltered);

  return (
    <AppShell
      title="Document Verification"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / VERIFICATION"
          title="Document Verification Queue"
          subtitle="Review incoming insurance documents at scale. Click any request to open the dedicated two-column review page."
          action={
            <Link href="/admin/insurance">
              <Button variant="secondary" size="sm">Back to Overview</Button>
            </Link>
          }
        />

        {/* 6 Compact Summary Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {[
            { label: "Total Requests", value: summary.total, accent: "border-t-[#5B33D6]", icon: <ShieldCheck className="h-4 w-4 text-[#4520B8]" /> },
            { label: "Pending Verification", value: summary.pending, accent: "border-t-[#D97706]", icon: <Clock className="h-4 w-4 text-[#B45309]" /> },
            { label: "Under Review", value: summary.under_review, accent: "border-t-[#2563EB]", icon: <FileCheck2 className="h-4 w-4 text-[#1D4ED8]" /> },
            { label: "Docs Requested", value: summary.additional_docs_required, accent: "border-t-[#EA580C]", icon: <FileWarning className="h-4 w-4 text-[#C2410C]" /> },
            { label: "Verified", value: summary.verified, accent: "border-t-[#16A34A]", icon: <CheckCircle2 className="h-4 w-4 text-[#15803D]" /> },
            { label: "Rejected", value: summary.rejected, accent: "border-t-[#DC2626]", icon: <XCircle className="h-4 w-4 text-[#B91C1C]" /> },
          ].map((k) => (
            <Card key={k.label} className={`border-t-[3px] ${k.accent} p-3.5 shadow-[0_4px_16px_rgba(69,32,184,0.05)]`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#667085]">{k.label}</span>
                {k.icon}
              </div>
              <div className="mt-1.5 text-2xl font-extrabold tabular-nums text-[#17143A]">{k.value}</div>
            </Card>
          ))}
        </div>

        {/* Status Tabs + Search & Filters */}
        <Card className="space-y-3 p-4 shadow-[0_4px_16px_rgba(69,32,184,0.05)]">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setStatus(t.key);
                  setPage(1);
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  status === t.key
                    ? "bg-[#4520B8] text-white shadow-sm"
                    : "bg-[#F5F2FF] text-[#4B5565] hover:bg-[#EDE7FF]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
            <div className="relative md:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#667085]" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search patient, claim ref, insurer, or last 4..."
                className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] py-2 pl-9 pr-3 text-xs text-[#17143A] outline-none focus:border-[#4520B8]"
              />
            </div>

            <select
              value={insurer}
              onChange={(e) => {
                setInsurer(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] md:col-span-2"
            >
              <option value="all">All Insurers</option>
              {(data?.insurers || []).map((ins) => (
                <option key={ins} value={ins}>{ins}</option>
              ))}
            </select>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              aria-label="Submitted from date"
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-medium text-[#17143A] md:col-span-2"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              aria-label="Submitted to date"
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-medium text-[#17143A] md:col-span-2"
            />

            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value === "oldest" ? "oldest" : "newest");
                setPage(1);
              }}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] md:col-span-2"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>
        </Card>

        {/* Full-Width Verification Requests Table */}
        <Card className="p-4 shadow-[0_6px_22px_rgba(69,32,184,0.05)]">
          {loading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-11 w-full" />
              ))}
            </div>
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={<FileCheck2 className="h-6 w-6 text-[#4520B8]" />}
              title="No matching verification requests"
              description="Try adjusting your search query, status tab, insurer, or submitted date range."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E1F6] bg-[#FAF8FF] text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                      <th className="py-2.5 pl-3 pr-2">#</th>
                      <th className="py-2.5 pr-3">Patient Name</th>
                      <th className="py-2.5 pr-3">Claim Reference</th>
                      <th className="py-2.5 pr-3">Insurance Company</th>
                      <th className="py-2.5 pr-3">Masked Policy No.</th>
                      <th className="py-2.5 pr-3 text-center">Documents</th>
                      <th className="py-2.5 pr-3">Submitted Date</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row, idx) => (
                      <tr
                        key={row.id}
                        onClick={() => openDetails(row.id)}
                        className="cursor-pointer border-b border-[#F2EEFF] transition hover:bg-[#FAF8FF]"
                      >
                        <td className="py-3 pl-3 pr-2 tabular-nums font-semibold text-[#667085]">
                          {(page - 1) * pageSize + idx + 1}
                        </td>
                        <td className="py-3 pr-3 font-bold text-[#17143A]">{row.patient_name}</td>
                        <td className="py-3 pr-3 font-extrabold text-[#4520B8]">{row.claim_number}</td>
                        <td className="py-3 pr-3 font-medium text-[#344054]">{row.insurer_name}</td>
                        <td className="py-3 pr-3 font-mono text-[#4B5565]">{row.policy_number_masked}</td>
                        <td className="py-3 pr-3 text-center">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                              row.document_count === 0
                                ? "bg-[#FEF2F2] text-[#B42318]"
                                : "bg-[#EDE7FF] text-[#4520B8]"
                            }`}
                          >
                            {row.document_count}
                          </span>
                        </td>
                        <td className="py-3 pr-3 tabular-nums text-[#4B5565]">
                          {row.created_at ? row.created_at.slice(0, 10) : "-"}
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${insStatusBadgeClass(
                              row.doc_verification_status
                            )}`}
                          >
                            {formatInsStatus(row.doc_verification_status)}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetails(row.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4520B8] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#3A1B9D]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Review Documents</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Server-Side Pagination Footer */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#F2EEFF] pt-3 text-xs font-semibold text-[#667085]">
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    Showing {startIdx}–{endIdx} of {totalFiltered} · Page {page} of {totalPages}
                  </span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    aria-label="Records per page"
                    className="rounded-lg border border-[#E4DFF5] bg-white px-2 py-1 text-xs font-semibold text-[#17143A]"
                  >
                    <option value={10}>10 / page</option>
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                    Prev
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                    <ChevronRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>
    </AppShell>
  );
}

export default function AdminInsuranceVerificationQueuePage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs font-semibold text-[#667085]">Loading verification queue...</div>}>
      <AdminInsuranceVerificationQueueInner />
    </Suspense>
  );
}
