"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, Search } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { adminInsuranceFetch, AdminInsuranceAuditRow } from "@/lib/insuranceApi";

export default function AdminInsuranceAuditPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Admin");
  const [rows, setRows] = useState<AdminInsuranceAuditRow[]>([]);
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
      setRows(await adminInsuranceFetch<AdminInsuranceAuditRow[]>("/admin/insurance/audit-log", sess.token, router));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load audit history");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.action.toLowerCase().includes(q) ||
        r.resource.toLowerCase().includes(q) ||
        r.details.toLowerCase().includes(q)
    );
  }, [rows, search]);

  return (
    <AppShell
      title="Insurance Audit History"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-4">
        <PageHeader
          eyebrow="INSURANCE / AUDIT HISTORY"
          title="Insurance Audit History"
          subtitle="Immutable read-only log of policy registrations, verifications, claim transitions, settlements, and refunds."
          action={
            <Link href="/admin/insurance">
              <Button variant="secondary" size="sm">Back to Overview</Button>
            </Link>
          }
        />

        <Card className="p-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#667085]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, resource, or details..."
              className="w-full rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] py-2 pl-9 pr-3 text-xs text-[#17143A] outline-none focus:border-[#4520B8]"
            />
          </div>
        </Card>

        <Card className="p-4">
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Activity className="h-6 w-6 text-[#4520B8]" />}
              title="No audit events"
              description="Insurance actions will be recorded here automatically."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EFEAF8] text-[11px] font-bold uppercase text-[#667085]">
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Actor User</th>
                    <th className="py-2 pr-3">Resource</th>
                    <th className="py-2 pr-3">Details / Notes</th>
                    <th className="py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.id} className="border-b border-[#F5F2FF]">
                      <td className="py-2.5 pr-3 font-bold text-[#17143A]">{r.action}</td>
                      <td className="py-2.5 pr-3">{r.user_id ? `User #${r.user_id}` : "System"}</td>
                      <td className="py-2.5 pr-3 font-mono">{r.resource}</td>
                      <td className="py-2.5 pr-3 text-[#4B5565]">{r.details}</td>
                      <td className="py-2.5 text-[#667085]">{r.created_at?.replace("T", " ").slice(0, 16) || "-"}</td>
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
