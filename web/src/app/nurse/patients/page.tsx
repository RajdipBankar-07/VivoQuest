"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import AppShell from "@/components/AppShell";
import VisitReportCard from "@/components/VisitReportCard";
import { Avatar, Badge, Button, Card, EmptyState, Modal, Skeleton, StatusChip } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface NursePatient {
  id: number;
  name: string;
  age?: number | null;
  sex: string;
  phone: string;
  address: string;
  templates: { id: number; name: string }[];
  next_visit_date?: string | null;
  next_visit_status?: string | null;
  latest_report?: { visit_id: number; visit_date: string } | null;
}

export default function NursePatientsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Nurse");
  const [patients, setPatients] = useState<NursePatient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);

  const loadPatients = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/nurse/patients`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Could not load assigned patients.");
        return;
      }
      setPatients(await res.json());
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
    loadPatients(sess.token);
  }, [loadPatients, router]);

  return (
    <AppShell
      title="My Patients"
      userName={userName}
      role="nurse"
      onNotificationsClick={() => router.push("/nurse/alerts")}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <Card title="Assigned Patients" subtitle="Patients assigned to your care with their latest completed visit report">
        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : patients.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No assigned patients yet"
            description="Patients assigned to you by an admin will appear here."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {patients.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={p.name} size="md" />
                    <div>
                      <div className="font-bold text-slate-900">{p.name}</div>
                      <div className="text-xs text-slate-500 capitalize">
                        {p.age ?? "—"} yrs • {p.sex || "—"} • {p.phone}
                      </div>
                    </div>
                  </div>
                  {p.next_visit_status && <StatusChip status={p.next_visit_status} />}
                </div>

                {p.address && <p className="mt-2.5 text-sm text-slate-600">{p.address}</p>}

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(p.templates || []).map((t) => (
                    <Badge key={t.id} tone="info">{t.name}</Badge>
                  ))}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-sm">
                  <span className="text-slate-500">
                    {p.next_visit_date ? `Next visit: ${p.next_visit_date}` : "No upcoming visit"}
                  </span>
                  {p.latest_report ? (
                    <Button variant="secondary" size="sm" onClick={() => setReportVisitId(p.latest_report!.visit_id)}>
                      Latest Report ({p.latest_report.visit_date})
                    </Button>
                  ) : (
                    <span className="text-xs text-slate-400">No reports yet</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={reportVisitId !== null} title={`Visit #${reportVisitId} Report`} onClose={() => setReportVisitId(null)}>
        {reportVisitId !== null && <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />}
      </Modal>
    </AppShell>
  );
}
