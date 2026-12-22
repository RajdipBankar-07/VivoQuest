"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HeartPulse, ShieldAlert } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Select, Skeleton, StatusChip, Toast } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface ConcernRow {
  id: number;
  reference_number: string;
  reporter_name: string;
  contact: string;
  city: string;
  category: string;
  description: string;
  status: string;
  mentions_health_details?: boolean;
  created_at: string | null;
}

export default function AdminConcernsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [rows, setRows] = useState<ConcernRow[]>([]);
  const [retentionDays, setRetentionDays] = useState(365);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const load = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const [res, setRes] = await Promise.all([
          fetch(`${API_URL}/admin/concerns`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/admin/settings`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
        ]);
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) {
          setError("Could not load concern reports.");
          return;
        }
        setRows(await res.json());
        if (setRes && setRes.ok) {
          const s = await setRes.json();
          setRetentionDays(Number(s.concern_retention_days ?? 365));
        }
      } catch {
        setError("Could not connect to backend.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    load(sess.token);
  }, [load, router]);

  async function updateStatus(id: number, status: string) {
    const sess = getAdminSession();
    if (!sess) return;
    try {
      const res = await fetch(`${API_URL}/admin/concerns/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not update concern status.", tone: "error" });
        return;
      }
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      setToast({ open: true, msg: "Concern status updated.", tone: "success" });
    } catch {
      setToast({ open: true, msg: "Could not reach backend.", tone: "error" });
    }
  }

  const filtered = filter === "all" ? rows : rows.filter((r) => r.status === filter);

  return (
    <AppShell title="Concerns" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="GOVERN"
        title="Safety & trust concerns"
        subtitle={`Submitted from /safety · Retained for ${retentionDays} days (configure in Settings)`}
        action={
          <div className="w-44">
            <Select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              options={[
                { value: "all", label: `All (${rows.length})` },
                { value: "open", label: "Open" },
                { value: "in_review", label: "In review" },
                { value: "resolved", label: "Resolved" },
              ]}
            />
          </div>
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) load(sess.token);
            }}
          />
        </div>
      )}

      {loading ? (
        <Skeleton className="h-48 w-full rounded-[20px]" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert className="h-6 w-6" />}
          title="No concern reports in this view"
          description="Concerns submitted on the public /safety page appear here."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((r) => (
            <Card key={r.id}>
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#4520B8]">{r.reference_number}</span>
                    <StatusChip status={r.status} />
                    {r.mentions_health_details && (
                      <Badge tone="warning">
                        <HeartPulse className="mr-1 h-3 w-3" />
                        Health details
                      </Badge>
                    )}
                    <span className="text-xs text-[#667085]">
                      {r.created_at
                        ? new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                        : ""}
                    </span>
                  </div>

                  {/* All user-submitted text is rendered strictly as React text nodes (auto-escaped) */}
                  <div className="text-sm font-bold text-[#17143A]">
                    {r.category} — {r.reporter_name}
                  </div>
                  <div className="text-xs text-[#667085]">
                    Contact: {r.contact} {r.city ? `· City: ${r.city}` : ""}
                  </div>
                  <p className="mt-2 rounded-xl bg-[#FAF9FE] p-3 text-sm text-[#17143A]">{r.description}</p>
                </div>

                <div className="w-40 shrink-0">
                  <Select
                    label="Status"
                    value={r.status}
                    onChange={(e) => updateStatus(r.id, e.target.value)}
                    options={[
                      { value: "open", label: "Open" },
                      { value: "in_review", label: "In review" },
                      { value: "resolved", label: "Resolved" },
                    ]}
                  />
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Toast open={toast.open} message={toast.msg} tone={toast.tone} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
