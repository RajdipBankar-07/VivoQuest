"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  ShoppingBag,
  Users,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Button, Card, EmptyState, Skeleton, StatCard, StatusChip } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface OverviewData {
  stats: {
    total_patients: number;
    plans_waiting_approval: number;
    visits_today: number;
    unassigned_visits: number;
    confirmed_visits_this_week: number;
    completed_visits_this_month: number;
    store_clicks: number;
  };
  needs_attention: {
    unassigned_visits: {
      visit_id: number;
      patient_id: number;
      patient_name: string;
      visit_date: string;
      visit_time: string;
    }[];
    plans_waiting: {
      plan_id: number;
      patient_id: number;
      patient_name: string;
      created_at: string;
    }[];
    stale_proposed_visits: {
      visit_id: number;
      patient_id: number;
      patient_name: string;
      visit_date: string;
      status: string;
      updated_at: string;
    }[];
  };
  recent_activity: {
    id: number;
    action: string;
    message: string;
    created_at: string;
  }[];
}

export default function AdminOverviewPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [data, setData] = useState<OverviewData | null>(null);
  const [openSupportCount, setOpenSupportCount] = useState(0);
  const [needsNurseCount, setNeedsNurseCount] = useState(0);
  const [pendingChargesCount, setPendingChargesCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadOverview = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Could not load overview statistics.");
        return;
      }
      setData(await res.json());
      const [srRes, repRes, eiRes] = await Promise.all([
        fetch(`${API_URL}/admin/support-requests`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
        fetch(`${API_URL}/admin/replacements`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
        fetch(`${API_URL}/admin/extra-items?status=pending`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
      ]);
      if (srRes && srRes.ok) {
        const srList = await srRes.json();
        setOpenSupportCount(Array.isArray(srList) ? srList.filter((s: { status: string }) => s.status !== "RESOLVED").length : 0);
      }
      if (repRes && repRes.ok) {
        const repData = await repRes.json();
        setNeedsNurseCount(Array.isArray(repData?.needs_nurse) ? repData.needs_nurse.length : 0);
      }
      if (eiRes && eiRes.ok) {
        const eiList = await eiRes.json();
        setPendingChargesCount(Array.isArray(eiList) ? eiList.length : 0);
      }
    } catch {
      setError("Could not connect to backend.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadOverview(sess.token);
    const id = setInterval(() => loadOverview(sess.token), 60000);
    return () => clearInterval(id);
  }, [loadOverview, router]);

  const stats = data?.stats;
  const attention = data?.needs_attention;
  const totalAttention =
    (attention?.unassigned_visits?.length || 0) +
    (attention?.plans_waiting?.length || 0) +
    (attention?.stale_proposed_visits?.length || 0) +
    pendingChargesCount;

  return (
    <AppShell
      title="Admin Overview"
      userName={userName}
      role="admin"
      unreadCount={totalAttention}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      {error && (
        <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-white p-5">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="mt-3 h-8 w-1/3" />
              </div>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Needs Attention">
              <Skeleton className="h-24 w-full" />
            </Card>
            <Card title="Recent Activity">
              <Skeleton className="h-24 w-full" />
            </Card>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 7 Stat Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total Patients" value={stats?.total_patients ?? 0} icon={<Users className="h-5 w-5" />} />
            <StatCard
              label="Plans Waiting Approval"
              value={stats?.plans_waiting_approval ?? 0}
              icon={<FileText className="h-5 w-5" />}
            />
            <StatCard label="Visits Today" value={stats?.visits_today ?? 0} icon={<Clock className="h-5 w-5" />} />
            <StatCard
              label="Unassigned Visits"
              value={stats?.unassigned_visits ?? 0}
              icon={<AlertTriangle className="h-5 w-5" />}
            />
            <StatCard
              label="Confirmed This Week"
              value={stats?.confirmed_visits_this_week ?? 0}
              icon={<CalendarCheck className="h-5 w-5" />}
            />
            <StatCard
              label="Completed This Month"
              value={stats?.completed_visits_this_month ?? 0}
              icon={<CheckCircle2 className="h-5 w-5" />}
            />
            <StatCard label="Store Clicks" value={stats?.store_clicks ?? 0} icon={<ShoppingBag className="h-5 w-5" />} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Needs Attention */}
            <Card
              title="Needs Attention"
              subtitle="Items waiting for assignment, doctor review, or patient/nurse response"
              action={
                <Link href="/admin/visits">
                  <Button variant="secondary" size="sm">
                    Open Visits
                  </Button>
                </Link>
              }
            >
              {totalAttention === 0 ? (
                <EmptyState
                  icon={<CheckCircle2 className="h-6 w-6" />}
                  title="Everything is on track"
                  description="No unassigned visits, pending plans, or overdue proposals right now."
                />
              ) : (
                <div className="space-y-4">
                  {pendingChargesCount > 0 && (
                    <Link
                      href="/admin/extra-charges"
                      className="block rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm transition hover:bg-amber-100/70"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-bold text-amber-900">
                          <ClipboardList className="h-4 w-4 text-amber-600" />
                          Charges to confirm
                        </div>
                        <Badge tone="warning">{pendingChargesCount}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-amber-800">
                        Review nurse-entered extra charges waiting for confirmation.
                      </p>
                    </Link>
                  )}

                  {(openSupportCount > 0 || needsNurseCount > 0) && (
                    <Link
                      href="/admin/support-requests"
                      className="block rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm transition hover:bg-red-100/70"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-bold text-red-900">
                          <AlertTriangle className="h-4 w-4 text-red-600" />
                          Visits needing a nurse
                        </div>
                        <Badge tone="danger">{Math.max(openSupportCount, needsNurseCount)}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-red-700">
                        Open Support Queue to assign a cover nurse, reschedule, or mark critical.
                      </p>
                    </Link>
                  )}

                  {(attention?.unassigned_visits || []).length > 0 && (
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-800">Unassigned Visits</span>
                        <Badge tone="warning">{attention!.unassigned_visits.length}</Badge>
                      </div>
                      <ul className="space-y-2">
                        {attention!.unassigned_visits.slice(0, 5).map((u) => (
                          <li
                            key={u.visit_id}
                            className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
                          >
                            <div>
                              <span className="font-semibold text-slate-900">{u.patient_name}</span>
                              <span className="ml-2 text-slate-500">
                                {u.visit_date} • {u.visit_time}
                              </span>
                            </div>
                            <Link href="/admin/visits" className="font-semibold text-teal-700 hover:underline">
                              Assign
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(attention?.plans_waiting || []).length > 0 && (
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-800">Plans Waiting for Doctor</span>
                        <Badge tone="info">{attention!.plans_waiting.length}</Badge>
                      </div>
                      <ul className="space-y-2">
                        {attention!.plans_waiting.slice(0, 5).map((p) => (
                          <li
                            key={p.plan_id}
                            className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
                          >
                            <div>
                              <span className="font-semibold text-slate-900">{p.patient_name}</span>
                              <span className="ml-2 text-slate-500">Draft Plan #{p.plan_id}</span>
                            </div>
                            <Link
                              href={`/admin/patients/${p.patient_id}`}
                              className="font-semibold text-teal-700 hover:underline"
                            >
                              View Patient
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(attention?.stale_proposed_visits || []).length > 0 && (
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-800">
                          Proposed &gt; 24 Hours Without Acceptance
                        </span>
                        <Badge tone="danger">{attention!.stale_proposed_visits.length}</Badge>
                      </div>
                      <ul className="space-y-2">
                        {attention!.stale_proposed_visits.slice(0, 5).map((s) => (
                          <li
                            key={s.visit_id}
                            className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50/50 px-3.5 py-2.5 text-sm"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900">{s.patient_name}</span>
                              <span className="text-slate-600">{s.visit_date}</span>
                              <StatusChip status={s.status} />
                            </div>
                            <Link href="/admin/visits" className="font-semibold text-teal-700 hover:underline">
                              Check
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </Card>

            {/* Recent Activity */}
            <Card title="Recent Activity" subtitle="Latest actions recorded in the audit log">
              {(data?.recent_activity || []).length === 0 ? (
                <EmptyState
                  icon={<ClipboardList className="h-6 w-6" />}
                  title="No activity yet"
                  description="Actions such as patient registration, plan approvals, and visit updates will appear here."
                />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data!.recent_activity.map((item) => (
                    <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                      <p className="text-sm font-medium text-slate-800">{item.message}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {new Date(item.created_at).toLocaleString()}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </AppShell>
  );
}
