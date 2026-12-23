"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Download } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Card,
  Column,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Pagination,
  SearchBox,
  Select,
  Skeleton,
  Table,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface ActivityRow {
  id: number;
  created_at: string | null;
  user_id: number | null;
  user_name: string;
  role: string;
  action: string;
  readable_action: string;
  target: string;
  details: string;
  result: string;
  is_security_event: boolean;
}

const PAGE_SIZE = 50;

export default function AdminActivityLogPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [items, setItems] = useState<ActivityRow[]>([]);
  const [users, setUsers] = useState<{ id: number; name: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);

  const [userId, setUserId] = useState("");
  const [role, setRole] = useState("all");
  const [actionType, setActionType] = useState("all");
  const [hideSignIns, setHideSignIns] = useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const buildParams = useCallback(
    (pg: number) => {
      const p = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String((pg - 1) * PAGE_SIZE),
        sort,
      });
      if (userId) p.set("user_id", userId);
      if (role !== "all") p.set("role", role);
      if (actionType !== "all") p.set("action_type", actionType);
      if (hideSignIns) p.set("hide_sign_ins", "true");
      if (dateFrom) p.set("date_from", dateFrom);
      if (dateTo) p.set("date_to", dateTo);
      if (q.trim()) p.set("q", q.trim().slice(0, 100));
      return p;
    },
    [userId, role, actionType, hideSignIns, dateFrom, dateTo, q, sort]
  );

  const loadLogs = useCallback(
    async (token: string, pg: number) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`${API_URL}/admin/activity-log?${buildParams(pg).toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) {
          setError("Could not load activity log.");
          return;
        }
        const d = await res.json();
        setItems(d.items || []);
        setTotal(Number(d.total || 0));
        if (Array.isArray(d.users)) setUsers(d.users);
      } catch {
        setError("Could not reach backend.");
      } finally {
        setLoading(false);
      }
    },
    [buildParams, router]
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadLogs(sess.token, page);
  }, [loadLogs, page, router]);

  async function handleExportCsv() {
    const sess = getAdminSession();
    if (!sess) return;
    const res = await fetch(`${API_URL}/admin/activity-log/export-csv?${buildParams(1).toString()}`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vivoquest_activity_log.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const cols: Column<ActivityRow>[] = [
    {
      key: "time",
      header: "Time (IST)",
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-[#667085]">
          {r.created_at ? new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}
        </span>
      ),
    },
    {
      key: "user",
      header: "User & Role",
      render: (r) => (
        <div>
          <div className="font-bold text-[#17143A]">{r.user_name}</div>
          <div className="text-xs capitalize text-[#667085]">{r.role}</div>
        </div>
      ),
    },
    {
      key: "action",
      header: "Action",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#17143A]">{r.readable_action}</span>
          {r.is_security_event && <Badge tone="warning">Security</Badge>}
        </div>
      ),
    },
    {
      key: "target",
      header: "Target",
      render: (r) => <span className="text-xs text-[#4A4766]">{r.target}</span>,
    },
    {
      key: "result",
      header: "Result",
      render: (r) => (
        <Badge tone={r.result === "Blocked" ? "danger" : "success"}>{r.result}</Badge>
      ),
    },
  ];

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <AppShell title="Activity log" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="GOVERN"
        title="Activity log"
        subtitle="Read-only audit trail in Indian Standard Time (50 entries per page)"
        action={
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4520B8] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#3A1A9C] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Export filtered CSV
          </button>
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) loadLogs(sess.token, page);
            }}
          />
        </div>
      )}

      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SearchBox
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Search action, user, target..."
          />
          <Select
            label="User"
            value={userId}
            onChange={(e) => {
              setPage(1);
              setUserId(e.target.value);
            }}
            options={[
              { value: "", label: "All users" },
              ...users.map((u) => ({ value: String(u.id), label: u.name })),
            ]}
          />
          <Select
            label="Role"
            value={role}
            onChange={(e) => {
              setPage(1);
              setRole(e.target.value);
            }}
            options={[
              { value: "all", label: "All roles" },
              { value: "admin", label: "Admin" },
              { value: "doctor", label: "Doctor" },
              { value: "nurse", label: "Nurse" },
              { value: "patient", label: "Patient" },
              { value: "family", label: "Family" },
            ]}
          />
          <Select
            label="Action type"
            value={actionType}
            onChange={(e) => {
              setPage(1);
              setActionType(e.target.value);
            }}
            options={[
              { value: "all", label: "All actions" },
              { value: "security", label: "Security events only" },
              { value: "auth", label: "Sign-ins & Auth" },
              { value: "changes", label: "Created / Updated / Deleted" },
            ]}
          />
          <Input
            label="From (IST)"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setPage(1);
              setDateFrom(e.target.value);
            }}
          />
          <Input
            label="To (IST)"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setPage(1);
              setDateTo(e.target.value);
            }}
          />
          <Select
            label="Sort"
            value={sort}
            onChange={(e) => {
              setPage(1);
              setSort(e.target.value as "newest" | "oldest");
            }}
            options={[
              { value: "newest", label: "Newest first" },
              { value: "oldest", label: "Oldest first" },
            ]}
          />
          <label className="flex items-center gap-2.5 self-end rounded-xl border border-[#E8E3F7] bg-[#FAF9FE] px-3.5 py-2.5 text-sm font-semibold text-[#17143A] cursor-pointer">
            <input
              type="checkbox"
              checked={hideSignIns}
              onChange={(e) => {
                setPage(1);
                setHideSignIns(e.target.checked);
              }}
              className="h-4 w-4 accent-[#4520B8]"
            />
            Hide sign-ins
          </label>
        </div>

        {loading ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Activity className="h-6 w-6" />}
            title="No matching activity entries"
            description="Adjust filters or date range to view recorded events."
          />
        ) : (
          <>
            <Table columns={cols} rows={items} rowKey={(r) => r.id} />
            <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
          </>
        )}
      </Card>
    </AppShell>
  );
}
