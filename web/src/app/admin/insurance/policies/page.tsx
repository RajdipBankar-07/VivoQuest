"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import {
  adminInsuranceFetch,
  AdminInsurancePolicyRow,
  fetchAdminPatientMap,
  formatInsStatus,
  insStatusBadgeClass,
  isPolicyExpired,
} from "@/lib/insuranceApi";

const PAGE_SIZE = 50;

export default function AdminInsurancePoliciesPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Admin");
  const [policies, setPolicies] = useState<AdminInsurancePolicyRow[]>([]);
  const [patientMap, setPatientMap] = useState<Record<number, string>>({});
  const [search, setSearch] = useState("");
  const [insurerFilter, setInsurerFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [validityFilter, setValidityFilter] = useState<"all" | "active" | "expired">("all");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdminInsurancePolicyRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionMsg, setActionMsg] = useState("");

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
      const [pols, pMap] = await Promise.all([
        adminInsuranceFetch<AdminInsurancePolicyRow[]>("/admin/insurance/policies", sess.token, router),
        fetchAdminPatientMap(sess.token, router),
      ]);
      setPolicies(pols);
      setPatientMap(pMap);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load policies");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  const insurers = useMemo(
    () => Array.from(new Set(policies.map((p) => p.insurer_name).filter(Boolean))).sort(),
    [policies]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...policies]
      .sort((a, b) => {
        const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
        const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
        if (tb !== ta) return tb - ta;
        return b.id - a.id;
      })
      .filter((p) => {
        const patName = (patientMap[p.patient_id] || `Patient #${p.patient_id}`).toLowerCase();
        const expired = isPolicyExpired(p.expiry_date);
        if (q && !patName.includes(q) && !p.insurer_name.toLowerCase().includes(q) && !p.policy_number_masked.toLowerCase().includes(q)) {
          return false;
        }
        if (insurerFilter !== "all" && p.insurer_name !== insurerFilter) return false;
        if (statusFilter !== "all" && p.verification_status !== statusFilter) return false;
        if (validityFilter === "active" && expired) return false;
        if (validityFilter === "expired" && !expired) return false;
        return true;
      });
  }, [policies, patientMap, search, insurerFilter, statusFilter, validityFilter]);

  const summary = useMemo(() => {
    const verified = policies.filter((p) => p.verification_status === "verified").length;
    const pending = policies.filter((p) =>
      ["pending", "under_review", "resubmitted", "additional_docs_required"].includes(p.verification_status)
    ).length;
    const expired = policies.filter((p) => isPolicyExpired(p.expiry_date)).length;
    return { total: policies.length, verified, pending, expired };
  }, [policies]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  async function confirmDeletePolicy() {
    if (!deleteTarget) return;
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setDeleting(true);
    setActionError("");
    setActionMsg("");
    try {
      await adminInsuranceFetch(`/admin/insurance/policies/${deleteTarget.id}`, sess.token, router, {
        method: "DELETE",
      });
      setPolicies((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      setActionMsg(`Deleted policy ${deleteTarget.insurer_name} (${deleteTarget.policy_number_masked}).`);
      setDeleteTarget(null);
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : "Could not delete policy");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AppShell
      title="Patient Insurance Policies"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / POLICIES"
          title="Patient Insurance Policies"
          subtitle="Review registered policies, consent status, validity dates, and verification state."
          action={
            <Link href="/admin/insurance">
              <Button variant="secondary" size="sm">Back to Overview</Button>
            </Link>
          }
        />

        {/* 4 Summary KPI Boxes */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Total Policies", value: summary.total, hint: "Newest appear first", accent: "border-t-[#5B33D6]", iconWrap: "bg-[#EDE7FF] text-[#4520B8]", icon: <ShieldCheck className="h-5 w-5" /> },
            { label: "Verified Policies", value: summary.verified, hint: "Ready for claims", accent: "border-t-[#16A34A]", iconWrap: "bg-[#DCFCE7] text-[#15803D]", icon: <CheckCircle2 className="h-5 w-5" /> },
            { label: "Pending Review", value: summary.pending, hint: "Awaiting verification", accent: "border-t-[#D97706]", iconWrap: "bg-[#FEF3C7] text-[#B45309]", icon: <Clock className="h-5 w-5" /> },
            { label: "Expired Policies", value: summary.expired, hint: "Past expiry date", accent: "border-t-[#DC2626]", iconWrap: "bg-[#FEE2E2] text-[#B91C1C]", icon: <AlertTriangle className="h-5 w-5" /> },
          ].map((k) => (
            <Card key={k.label} className={`border-t-[3px] ${k.accent} p-4 shadow-[0_6px_22px_rgba(69,32,184,0.05)]`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#667085]">{k.label}</div>
                  <div className="mt-1.5 text-[24px] font-extrabold tabular-nums leading-none text-[#17143A]">{k.value}</div>
                  <div className="mt-1.5 text-[11px] font-medium text-[#7C7696]">{k.hint}</div>
                </div>
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${k.iconWrap}`}>{k.icon}</div>
              </div>
            </Card>
          ))}
        </div>

        {actionMsg ? (
          <div className="rounded-xl border border-[#B7E4C7] bg-[#E6F4EC] px-4 py-2.5 text-xs font-semibold text-[#1B6E3C]">
            {actionMsg}
          </div>
        ) : null}
        {actionError ? (
          <div className="rounded-xl border border-[#FECDCA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-semibold text-[#B42318]">
            {actionError}
          </div>
        ) : null}

        <Card className="p-4 shadow-[0_6px_22px_rgba(69,32,184,0.05)]">
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#667085]" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by patient, masked policy no., or insurer..."
                className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] py-2 pl-9 pr-3 text-xs text-[#17143A] outline-none focus:border-[#4520B8]"
              />
            </div>
            <select
              value={insurerFilter}
              onChange={(e) => {
                setInsurerFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A]"
            >
              <option value="all">All Insurers</option>
              {insurers.map((ins) => (
                <option key={ins} value={ins}>{ins}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A]"
            >
              <option value="all">All Verification Status</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="additional_docs_required">Additional Docs Required</option>
              <option value="rejected">Rejected</option>
            </select>
            <select
              value={validityFilter}
              onChange={(e) => {
                setValidityFilter(e.target.value as "all" | "active" | "expired");
                setPage(1);
              }}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A]"
            >
              <option value="all">All Validity</option>
              <option value="active">Active</option>
              <option value="expired">Expired</option>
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
              icon={<ShieldCheck className="h-6 w-6 text-[#4520B8]" />}
              title="No matching policies"
              description="Adjust your search or filters to view registered patient policies."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E1F6] bg-[#FAF8FF] text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                      <th className="py-2.5 pl-3 pr-3">Patient</th>
                      <th className="py-2.5 pr-3">Insurance Company</th>
                      <th className="py-2.5 pr-3">Masked Policy No.</th>
                      <th className="py-2.5 pr-3">Type</th>
                      <th className="py-2.5 pr-3">Valid From</th>
                      <th className="py-2.5 pr-3">Valid Until</th>
                      <th className="py-2.5 pr-3">Consent</th>
                      <th className="py-2.5 pr-3">Verification</th>
                      <th className="py-2.5 pr-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.map((p) => {
                      const expired = isPolicyExpired(p.expiry_date);
                      return (
                        <tr key={p.id} className="border-b border-[#F2EEFF] transition hover:bg-[#FAF8FF]">
                          <td className="py-3 pl-3 pr-3 font-bold text-[#17143A]">
                            {patientMap[p.patient_id] || `Patient #${p.patient_id}`}
                          </td>
                          <td className="py-3 pr-3 font-medium text-[#344054]">{p.insurer_name}</td>
                          <td className="py-3 pr-3 font-mono text-[#4B5565]">{p.policy_number_masked}</td>
                          <td className="py-3 pr-3">{formatInsStatus(p.policy_type)}</td>
                          <td className="py-3 pr-3 tabular-nums">{p.start_date}</td>
                          <td className="py-3 pr-3 tabular-nums">
                            <span>{p.expiry_date}</span>
                            {expired && (
                              <span className="ml-1.5 rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-bold text-[#B42318]">
                                Expired
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-3">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${p.consent_given ? "bg-[#E6F4EC] text-[#1B6E3C] border-[#B7E4C7]" : "bg-[#FEF2F2] text-[#B42318] border-[#FECDCA]"}`}>
                              {p.consent_given ? "Consented" : "Missing"}
                            </span>
                          </td>
                          <td className="py-3 pr-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${insStatusBadgeClass(p.verification_status)}`}>
                              {formatInsStatus(p.verification_status)}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <Link
                                href={`/admin/insurance/policies/${p.id}`}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#EDE7FF] px-2.5 py-1 text-[11px] font-bold text-[#4520B8] transition hover:bg-[#DDD3FF]"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>View</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionError("");
                                  setDeleteTarget(p);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#FEF2F2] px-2.5 py-1 text-[11px] font-bold text-[#B42318] transition hover:bg-[#FEE2E2]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2EEFF] pt-3 text-xs font-semibold text-[#667085]">
                <span>
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} · Page {safePage} of {totalPages} · 50 per page
                </span>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={safePage <= 1} onClick={() => setPage((x) => Math.max(1, x - 1))}>
                    <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                    Prev
                  </Button>
                  <Button variant="secondary" size="sm" disabled={safePage >= totalPages} onClick={() => setPage((x) => Math.min(totalPages, x + 1))}>
                    Next
                    <ChevronRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FEE2E2] text-[#B91C1C]">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-[#17143A]">Delete Insurance Policy?</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#4B5565]">
                  This will permanently remove <strong>{deleteTarget.insurer_name}</strong> ({deleteTarget.policy_number_masked}) and its unlinked uploaded documents. Policies with linked claims cannot be deleted.
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" size="sm" disabled={deleting} onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={deleting}
                onClick={confirmDeletePolicy}
              >
                {deleting ? "Deleting..." : "Permanently Delete"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
