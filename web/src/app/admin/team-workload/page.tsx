"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Card,
  Column,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  SearchBox,
  Select,
  Skeleton,
  Table,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface WorkloadRow {
  id: number;
  name: string;
  staff_type: "nursing" | "non_nursing";
  city: string;
  zones: string[];
  visits_today: number;
  max_visits_per_day: number;
  on_leave: boolean;
  over_limit: boolean;
}

interface WorkloadResponse {
  items: WorkloadRow[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  daily_limit: number;
  summary: {
    nursing_count: number;
    non_nursing_count: number;
    on_duty_count: number;
    free_today_count: number;
    on_leave_count: number;
  };
}

const PAGE_SIZE = 25;

export default function AdminTeamWorkloadPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [data, setData] = useState<WorkloadResponse | null>(null);
  const [staffType, setStaffType] = useState<"all" | "nursing" | "non_nursing">("all");
  const [duty, setDuty] = useState<"all" | "on_duty" | "free" | "on_leave">("all");
  const [zone, setZone] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"busiest" | "least_busy" | "name">("busiest");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadWorkload = useCallback(
    async (token: string, pg: number) => {
      setLoading(true);
      setError("");
      try {
        const p = new URLSearchParams({
          staff_type: staffType,
          duty,
          sort,
          limit: String(PAGE_SIZE),
          offset: String((pg - 1) * PAGE_SIZE),
        });
        if (zone.trim()) p.set("zone", zone.trim());
        if (q.trim()) p.set("q", q.trim().slice(0, 100));

        const res = await fetch(`${API_URL}/admin/team-workload?${p.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) {
          setError("Could not load team workload.");
          return;
        }
        setData(await res.json());
      } catch {
        setError("Could not reach backend.");
      } finally {
        setLoading(false);
      }
    },
    [staffType, duty, sort, zone, q, router]
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadWorkload(sess.token, page);
  }, [loadWorkload, page, router]);

  const dailyLimit = data?.daily_limit ?? 6;
  const cols: Column<WorkloadRow>[] = [
    {
      key: "name",
      header: "Staff Member",
      render: (r) => (
        <div>
          <div className="font-bold text-[#17143A]">{r.name}</div>
          <div className="text-xs text-[#667085]">
            {r.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"} · {r.city}
          </div>
        </div>
      ),
    },
    {
      key: "zones",
      header: "Zones",
      render: (r) => <span className="text-xs text-[#4A4766]">{r.zones.join(", ") || "—"}</span>,
    },
    {
      key: "status",
      header: "Duty Status",
      render: (r) =>
        r.on_leave ? (
          <Badge tone="warning">On leave</Badge>
        ) : r.visits_today > 0 ? (
          <Badge tone="success">On duty</Badge>
        ) : (
          <Badge tone="info">Free today</Badge>
        ),
    },
    {
      key: "load",
      header: `Visits Today (Limit ${dailyLimit})`,
      render: (r) => {
        const pct = Math.min(100, Math.round((r.visits_today / Math.max(dailyLimit + 2, 1)) * 100));
        return (
          <div className="flex min-w-[140px] items-center gap-2.5">
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#F3EFFE]">
              <div
                className={`h-full rounded-full ${r.over_limit ? "bg-[#B42318]" : "bg-[#4520B8]"}`}
                style={{ width: `${Math.max(pct, r.visits_today > 0 ? 10 : 0)}%` }}
              />
            </div>
            <span className={`w-6 text-right text-xs font-bold ${r.over_limit ? "text-[#B42318]" : "text-[#17143A]"}`}>
              {r.visits_today}
            </span>
          </div>
        );
      },
    },
  ];

  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / PAGE_SIZE));

  return (
    <AppShell title="Team workload" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="MANAGE"
        title="Team workload"
        subtitle="Server-side paginated daily workload across nursing and non-nursing staff (IST)"
      />

      {error && (
        <div className="mb-6">
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) loadWorkload(sess.token, page);
            }}
          />
        </div>
      )}

      {data && (
        <div className="mb-4 flex flex-wrap gap-2 text-xs font-bold">
          <span className="rounded-full bg-[#F3EFFE] px-3 py-1 text-[#4520B8]">
            Nursing {data.summary.nursing_count}
          </span>
          <span className="rounded-full bg-[#F3EFFE] px-3 py-1 text-[#4520B8]">
            Non-nursing {data.summary.non_nursing_count}
          </span>
          <span className="rounded-full bg-[#ECFDF3] px-3 py-1 text-[#18845B]">
            On duty {data.summary.on_duty_count}
          </span>
          <span className="rounded-full bg-[#F8F7FC] px-3 py-1 text-[#4A4766]">
            Free today {data.summary.free_today_count}
          </span>
          <span className="rounded-full bg-[#FFFAEB] px-3 py-1 text-[#8A4B00]">
            On leave {data.summary.on_leave_count}
          </span>
        </div>
      )}

      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <SearchBox
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Search staff name..."
          />
          <Select
            label="Role"
            value={staffType}
            onChange={(e) => {
              setPage(1);
              setStaffType(e.target.value as "all" | "nursing" | "non_nursing");
            }}
            options={[
              { value: "all", label: "All staff" },
              { value: "nursing", label: "Nursing" },
              { value: "non_nursing", label: "Non-nursing" },
            ]}
          />
          <Select
            label="Duty"
            value={duty}
            onChange={(e) => {
              setPage(1);
              setDuty(e.target.value as "all" | "on_duty" | "free" | "on_leave");
            }}
            options={[
              { value: "all", label: "All" },
              { value: "on_duty", label: "On duty" },
              { value: "free", label: "Free today" },
              { value: "on_leave", label: "On leave" },
            ]}
          />
          <SearchBox
            value={zone}
            onChange={(e) => {
              setPage(1);
              setZone(e.target.value);
            }}
            placeholder="Filter zone or city..."
          />
          <Select
            label="Sort"
            value={sort}
            onChange={(e) => {
              setPage(1);
              setSort(e.target.value as "busiest" | "least_busy" | "name");
            }}
            options={[
              { value: "busiest", label: "Busiest first" },
              { value: "least_busy", label: "Least busy first" },
              { value: "name", label: "Name (A–Z)" },
            ]}
          />
        </div>

        {loading ? (
          <Skeleton className="h-48 w-full" />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No matching staff"
            description="Adjust filters to view team workload."
          />
        ) : (
          <>
            <Table columns={cols} rows={data.items} rowKey={(r) => r.id} />
            <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
          </>
        )}
      </Card>
    </AppShell>
  );
}
