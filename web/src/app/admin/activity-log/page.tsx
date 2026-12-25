"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Download, Search } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface AuditRow {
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
  tags?: string[];
}

interface ActivityResponse {
  items: AuditRow[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  users: { id: number; name: string }[];
  summary: {
    actions_today: number;
    sign_ins_today: number;
    security_events_today: number;
    money_changes_today: number;
    retention_days: number;
  };
}

function fmtIst(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function initials(name: string): string {
  return (
    (name || "S")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || "")
      .join("") || "U"
  );
}

function roleLabel(r: string): string {
  const low = (r || "").toLowerCase();
  if (low === "nurse") return "Nursing staff";
  if (low === "non_nursing") return "Non-nursing staff";
  if (low === "admin") return "Admin";
  if (low === "doctor") return "Doctor";
  if (low === "patient") return "Patient";
  if (low === "family") return "Family";
  return r || "System";
}

function tagClass(tag: string): string {
  if (tag === "Security") return "bg-[#FEF2F2] text-[#B42318]";
  if (tag === "Money") return "bg-[#FFF4E5] text-[#8A4B00]";
  if (tag === "Export") return "bg-[#F3EFFE] text-[#4520B8]";
  if (tag === "Delete") return "bg-[#FEF2F2] text-[#B42318]";
  return "bg-[#F4F3FA] text-[#4B5565]";
}

export default function AdminActivityLogPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [data, setData] = useState<ActivityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [userId, setUserId] = useState("");
  const [role, setRole] = useState("all");
  const [actionType, setActionType] = useState("all");
  const [datePreset, setDatePreset] = useState("all");
  const [hideSignIns, setHideSignIns] = useState(false);
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);

  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);

  const buildQueryString = useCallback(
    (includePaging = true, overrideUserId?: number | null) => {
      const p = new URLSearchParams();
      const uid = overrideUserId !== undefined ? (overrideUserId ? String(overrideUserId) : "") : userId;
      if (uid) p.set("user_id", uid);
      if (role !== "all") p.set("role", role);
      if (actionType !== "all") p.set("action_type", actionType);
      if (hideSignIns) p.set("hide_sign_ins", "true");
      if (q.trim()) p.set("q", q.trim());

      const nowIst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
      const todayIso = nowIst.toISOString().slice(0, 10);
      if (datePreset === "today") {
        p.set("date_from", todayIso);
        p.set("date_to", todayIso);
      } else if (datePreset === "7d") {
        const d0 = new Date(nowIst);
        d0.setDate(d0.getDate() - 6);
        p.set("date_from", d0.toISOString().slice(0, 10));
        p.set("date_to", todayIso);
      } else if (datePreset === "30d") {
        const d0 = new Date(nowIst);
        d0.setDate(d0.getDate() - 29);
        p.set("date_from", d0.toISOString().slice(0, 10));
        p.set("date_to", todayIso);
      }

      if (includePaging) {
        p.set("limit", "50");
        p.set("offset", String(offset));
      }
      return p.toString();
    },
    [actionType, datePreset, hideSignIns, offset, q, role, userId],
  );

  const load = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`${API_URL}/admin/activity-log?${buildQueryString(true)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) throw new Error("Could not load activity log.");
        const json: ActivityResponse = await res.json();
        setData(json);
        if (selectedUserId === null) {
          const firstWithUser = json.items.find((x) => x.user_id !== null);
          if (firstWithUser?.user_id) setSelectedUserId(firstWithUser.user_id);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load activity log.");
      } finally {
        setLoading(false);
      }
    },
    [buildQueryString, router, selectedUserId],
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      clearSessionAndRedirect(router);
      return;
    }
    setUserName(sess.name || "VivoQuest Admin");
    load(sess.token);
  }, [load, router]);

  async function handleExportCsv(forUserId?: number | null) {
    const sess = getAdminSession();
    if (!sess) return;
    const qs = buildQueryString(false, forUserId);
    const res = await fetch(`${API_URL}/admin/activity-log/export-csv?${qs}`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    });
    if (!res.ok) return;
    const text = await res.text();
    const blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = forUserId ? `activity_log_user_${forUserId}.csv` : "vivoquest_activity_log.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const timelineItems = useMemo(() => {
    if (!data || selectedUserId === null) return [];
    return data.items.filter((it) => it.user_id === selectedUserId).slice(0, 6);
  }, [data, selectedUserId]);

  const selectedUserInfo = useMemo(() => {
    if (!timelineItems.length) return null;
    return {
      id: timelineItems[0].user_id,
      name: timelineItems[0].user_name,
      role: timelineItems[0].role,
    };
  }, [timelineItems]);

  return (
    <AppShell
      title="Activity log"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="GOVERN"
        title="Activity log"
        subtitle="Everything every user did. Read only: nobody can edit or delete an entry."
        action={
          <Button variant="secondary" onClick={() => handleExportCsv(undefined)}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />

      {/* 4 Summary Tiles */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[20px] border border-[#E4DFF5] bg-white p-4">
          <div className="text-xs font-bold text-[#667085]">Actions today</div>
          <div className="mt-1 text-3xl font-extrabold text-[#17143A]">
            {data?.summary?.actions_today ?? 0}
          </div>
        </div>
        <div className="rounded-[20px] border border-[#DDD6F3] bg-[#F3EFFE] p-4">
          <div className="text-xs font-bold text-[#4520B8]">Sign-ins</div>
          <div className="mt-1 text-3xl font-extrabold text-[#4520B8]">
            {data?.summary?.sign_ins_today ?? 0}
          </div>
        </div>
        <div className="rounded-[20px] border border-[#FECACA] bg-[#FEF2F2] p-4">
          <div className="text-xs font-bold text-[#B42318]">Security events</div>
          <div className="mt-1 text-3xl font-extrabold text-[#B42318]">
            {data?.summary?.security_events_today ?? 0}
          </div>
        </div>
        <div className="rounded-[20px] border border-[#FDE68A] bg-[#FFF4E5] p-4">
          <div className="text-xs font-bold text-[#8A4B00]">Money changes</div>
          <div className="mt-1 text-3xl font-extrabold text-[#8A4B00]">
            {data?.summary?.money_changes_today ?? 0}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by user"
          value={userId}
          onChange={(e) => {
            setUserId(e.target.value);
            setOffset(0);
          }}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold"
        >
          <option value="">User: Anyone</option>
          {(data?.users || []).map((u) => (
            <option key={u.id} value={String(u.id)}>
              {u.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by role"
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setOffset(0);
          }}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold"
        >
          <option value="all">Role: All</option>
          <option value="admin">Admin</option>
          <option value="doctor">Doctor</option>
          <option value="nurse">Staff</option>
          <option value="patient">Patient</option>
          <option value="family">Family</option>
        </select>

        <select
          aria-label="Filter by action type"
          value={actionType}
          onChange={(e) => {
            setActionType(e.target.value);
            setOffset(0);
          }}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold"
        >
          <option value="all">Action: All types</option>
          <option value="sign_in">Sign-ins</option>
          <option value="data_change">Data changes</option>
          <option value="price_rate">Price / rate changes</option>
          <option value="refund">Refunds</option>
          <option value="export">Exports</option>
          <option value="delete">Deletes / cancels</option>
          <option value="security">Security events</option>
        </select>

        <select
          aria-label="Filter by date"
          value={datePreset}
          onChange={(e) => {
            setDatePreset(e.target.value);
            setOffset(0);
          }}
          className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold"
        >
          <option value="all">Date: All time</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
        </select>

        <button
          type="button"
          role="switch"
          aria-checked={hideSignIns}
          onClick={() => {
            setHideSignIns((v) => !v);
            setOffset(0);
          }}
          className="inline-flex items-center gap-2 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A] cursor-pointer"
        >
          <span
            className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
              hideSignIns ? "bg-[#4520B8]" : "bg-[#D9D2EE]"
            }`}
          >
            <span
              className={`h-3 w-3 rounded-full bg-white transition-transform ${
                hideSignIns ? "translate-x-3" : "translate-x-0"
              }`}
            />
          </span>
          Hide sign-ins
        </button>

        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="Search by user, action or item"
            className="w-full rounded-xl border border-[#E4DFF5] bg-white py-1.5 pl-9 pr-3 text-xs"
          />
        </div>
      </div>

      {error && (
        <div className="mb-5">
          <ErrorState
            message={error}
            onRetry={() => {
              const s = getAdminSession();
              if (s) load(s.token);
            }}
          />
        </div>
      )}

      {loading ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Skeleton className="h-96 rounded-[20px] lg:col-span-8" />
          <Skeleton className="h-80 rounded-[20px] lg:col-span-4" />
        </div>
      ) : !data || data.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Activity className="h-7 w-7 text-[#4520B8]" />}
            title="No matching activity entries"
            description="Try clearing filters or changing the date range."
          />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Table */}
          <Card className="lg:col-span-8">
            <div className="divide-y divide-[#EFEAFF]">
              {data.items.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => {
                    if (row.user_id) setSelectedUserId(row.user_id);
                  }}
                  className={`flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left transition-colors cursor-pointer hover:bg-[#FAF8FF] ${
                    selectedUserId && row.user_id === selectedUserId ? "bg-[#FAF8FF]" : ""
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-28 shrink-0 text-[11px] font-medium text-[#667085]">
                      {fmtIst(row.created_at)}
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3EFFE] text-[11px] font-extrabold text-[#4520B8]">
                      {initials(row.user_name)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-[#17143A]">{row.user_name}</span>
                        <span className="rounded-full bg-[#F3EFFE] px-2 py-0.5 text-[10px] font-bold text-[#4520B8]">
                          {roleLabel(row.role)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-[#17143A]">
                        <strong>{row.readable_action}</strong>{" "}
                        <span className="text-[#667085]">{row.target}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {(row.tags || []).map((tg) => (
                      <span key={tg} className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tagClass(tg)}`}>
                        {tg}
                      </span>
                    ))}
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        row.result === "Blocked"
                          ? "bg-[#FEF2F2] text-[#B42318]"
                          : "bg-[#ECFDF5] text-[#18845B]"
                      }`}
                    >
                      {row.result}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#EFEAFF] pt-3 text-xs">
              <span className="font-medium text-[#667085]">
                Showing {data.items.length} of {data.total}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={offset <= 0}
                  onClick={() => setOffset((o) => Math.max(0, o - 50))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!data.has_more}
                  onClick={() => setOffset((o) => o + 50)}
                >
                  Next page
                </Button>
              </div>
            </div>
          </Card>

          {/* Right User Timeline + Good to know */}
          <div className="space-y-4 lg:col-span-4">
            <Card>
              {selectedUserInfo ? (
                <>
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#4520B8] text-xs font-extrabold text-white">
                      {initials(selectedUserInfo.name)}
                    </span>
                    <div>
                      <div className="text-sm font-extrabold text-[#17143A]">{selectedUserInfo.name}</div>
                      <div className="text-xs text-[#667085]">{roleLabel(selectedUserInfo.role)}</div>
                    </div>
                  </div>
                  <div className="mt-4 text-xs font-extrabold text-[#17143A]">User timeline</div>
                  <div className="mt-2 space-y-2.5">
                    {timelineItems.map((it) => (
                      <div key={it.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#4520B8]" />
                          <span className="truncate text-[#17143A]">{it.readable_action}</span>
                        </div>
                        <span className="shrink-0 text-[11px] text-[#667085]">
                          {fmtIst(it.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-4 w-full justify-center"
                    onClick={() => handleExportCsv(selectedUserInfo.id)}
                  >
                    Export this user&apos;s log
                  </Button>
                </>
              ) : (
                <p className="text-xs text-[#667085]">Click any log row to inspect that user&apos;s timeline.</p>
              )}
            </Card>

            <div className="rounded-[20px] bg-[#F3EFFE] p-4 text-xs leading-relaxed text-[#3A1A9C]">
              <div className="font-extrabold text-[#17143A]">Good to know</div>
              <p className="mt-1">
                Security and money changes are marked with a coloured tag. Passwords, tokens and message texts
                are never stored here. Entries are kept for {data.summary?.retention_days ?? 365} days.
              </p>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
