"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ClipboardCheck, FileText, Pill } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Button, Card, EmptyState, Skeleton, StatCard, StatusChip } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface DoctorOverviewData {
  stats: {
    plans_waiting_approval: number;
    patients_with_abnormal_vitals: number;
    reports_received_today: number;
    medicine_doses_missed_today: number;
  };
  plans_waiting: {
    plan_id: number;
    patient_id: number;
    patient_name: string;
    file_name: string;
    created_at: string;
  }[];
  recent_reports: {
    visit_id: number;
    patient_id: number;
    patient_name: string;
    nurse_name: string;
    visit_date: string;
    visit_time: string;
    completed_at: string | null;
    has_abnormal_vital: boolean;
    abnormal_vitals: string[];
  }[];
  patients_needing_attention: {
    patient_id: number;
    patient_name: string;
    visit_id: number;
    visit_date: string;
    abnormal_vitals: string[];
  }[];
}

export default function DoctorOverviewPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Doctor");
  const [data, setData] = useState<DoctorOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadOverview = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/doctor/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Could not load doctor overview.");
        return;
      }
      setData(await res.json());
    } catch {
      setError("Could not reach backend.");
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
  }, [loadOverview, router]);

  const stats = data?.stats;
  const plansWaiting = Array.isArray(data?.plans_waiting) ? data.plans_waiting : [];
  const recentReports = Array.isArray(data?.recent_reports) ? data.recent_reports : [];
  const attentionList = Array.isArray(data?.patients_needing_attention) ? data.patients_needing_attention : [];

  return (
    <AppShell
      title="Doctor Overview"
      userName={userName}
      role="doctor"
      unreadCount={(stats?.plans_waiting_approval || 0) + (stats?.patients_with_abnormal_vitals || 0)}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-slate-200 bg-white p-5">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="mt-3 h-8 w-1/3" />
                </div>
              ))}
            </div>
            <Card title="Plans Waiting for Review"><Skeleton className="h-24 w-full" /></Card>
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Plans Waiting Approval"
                value={stats?.plans_waiting_approval ?? 0}
                icon={<FileText className="h-5 w-5" />}
              />
              <StatCard
                label="Abnormal Vitals"
                value={stats?.patients_with_abnormal_vitals ?? 0}
                icon={<AlertTriangle className="h-5 w-5" />}
              />
              <StatCard
                label="Reports Received Today"
                value={stats?.reports_received_today ?? 0}
                icon={<ClipboardCheck className="h-5 w-5" />}
              />
              <StatCard
                label="Medicine Doses Missed Today"
                value={stats?.medicine_doses_missed_today ?? 0}
                icon={<Pill className="h-5 w-5" />}
              />
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card title="Plans Waiting for Review" subtitle="Compare extracted draft plans with the discharge summary">
                {plansWaiting.length === 0 ? (
                  <EmptyState
                    icon={<CheckCircle2 className="h-6 w-6" />}
                    title="No pending draft plans"
                    description="All uploaded care plans have been reviewed."
                  />
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {plansWaiting.map((p) => (
                      <li key={p.plan_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">{p.patient_name}</span>
                            <StatusChip status="DRAFT" />
                          </div>
                          <div className="text-xs text-slate-500">
                            Plan #{p.plan_id} • {p.file_name || "Discharge summary"}
                          </div>
                        </div>
                        <Link href={`/doctor/plans/${p.plan_id}`}>
                          <Button variant="primary" size="sm">Review</Button>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card title="Patients Needing Attention" subtitle="Visual highlight when latest vitals are outside safe ranges">
                {attentionList.length === 0 ? (
                  <EmptyState
                    icon={<CheckCircle2 className="h-6 w-6" />}
                    title="All vitals within safe ranges"
                    description="No patients currently have out-of-range vitals on their latest visit."
                  />
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {attentionList.map((pt) => (
                      <li key={pt.patient_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div>
                          <div className="font-semibold text-slate-900">{pt.patient_name}</div>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {pt.abnormal_vitals.map((av) => (
                              <Badge key={av} tone="danger">{av}</Badge>
                            ))}
                          </div>
                        </div>
                        <Link href={`/doctor/patients/${pt.patient_id}`}>
                          <Button variant="secondary" size="sm">Open Patient</Button>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <Card
              title="Recent Completed Visit Reports"
              subtitle="Latest nurse reports submitted from home visits"
              action={
                <Link href="/doctor/patients">
                  <Button variant="secondary" size="sm">All Patients</Button>
                </Link>
              }
            >
              {recentReports.length === 0 ? (
                <EmptyState
                  title="No completed visit reports yet"
                  description="Reports submitted by nurses will appear here."
                />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {recentReports.map((r) => (
                    <li key={r.visit_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{r.patient_name}</span>
                          {r.has_abnormal_vital ? (
                            <Badge tone="danger">Flag: {r.abnormal_vitals.join(", ")}</Badge>
                          ) : (
                            <Badge tone="success">Vitals Normal</Badge>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          Nurse: {r.nurse_name || "—"} • {r.visit_date} ({r.visit_time})
                        </div>
                      </div>
                      <Link href={`/doctor/patients/${r.patient_id}`}>
                        <Button variant="secondary" size="sm">View Report</Button>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
