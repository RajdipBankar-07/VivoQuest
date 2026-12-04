"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Column,
  EmptyState,
  SearchBox,
  Select,
  Skeleton,
  StatusChip,
  Table,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface DoctorPatientRow {
  id: number;
  name: string;
  age?: number | null;
  sex: string;
  phone: string;
  assigned_nurse_name?: string | null;
  latest_plan_status: string | null;
  visit_count: number;
  completed_visit_count: number;
  last_visit_date?: string | null;
  last_bp?: string | null;
  last_sugar?: string | null;
  last_spo2?: string | null;
  has_abnormal_vital?: boolean;
}

export default function DoctorPatientsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Doctor");
  const [patients, setPatients] = useState<DoctorPatientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState("ALL");

  const loadPatients = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/doctor/patients`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Failed to load patients.");
        return;
      }
      setPatients(await res.json());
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
    loadPatients(sess.token);
  }, [loadPatients, router]);

  const filtered = patients.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      (p.name || "").toLowerCase().includes(q) ||
      (p.assigned_nurse_name || "").toLowerCase().includes(q);
    const matchPlan =
      planFilter === "ALL" ||
      (planFilter === "ABNORMAL" ? !!p.has_abnormal_vital : p.latest_plan_status === planFilter);
    return matchSearch && matchPlan;
  });

  const columns: Column<DoctorPatientRow>[] = [
    {
      key: "name",
      header: "Patient",
      render: (p) => (
        <div className="flex items-center gap-3">
          <Avatar name={p.name} size="sm" />
          <div>
            <div className="font-semibold text-slate-900">{p.name}</div>
            <div className="text-xs text-slate-500">
              {p.age ?? "—"} yrs • <span className="capitalize">{p.sex || "—"}</span>
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "plan",
      header: "Plan",
      render: (p) =>
        p.latest_plan_status ? <StatusChip status={p.latest_plan_status} /> : <span className="text-slate-400">None</span>,
    },
    {
      key: "nurse",
      header: "Nurse",
      render: (p) => p.assigned_nurse_name || <span className="text-slate-400">Unassigned</span>,
    },
    {
      key: "vitals",
      header: "Last Vitals",
      render: (p) =>
        p.last_visit_date ? (
          <div className="space-y-1 text-xs">
            <div className="text-slate-700">
              BP: <strong>{p.last_bp || "—"}</strong> • SpO2: <strong>{p.last_spo2 || "—"}</strong> • Sugar:{" "}
              <strong>{p.last_sugar || "—"}</strong>
            </div>
            {p.has_abnormal_vital && <Badge tone="danger">Out of safe range</Badge>}
          </div>
        ) : (
          <span className="text-slate-400">No reports yet</span>
        ),
    },
    {
      key: "action",
      header: "Action",
      render: (p) => (
        <Link href={`/doctor/patients/${p.id}`}>
          <Button variant="secondary" size="sm">Open</Button>
        </Link>
      ),
    },
  ];

  return (
    <AppShell
      title="My Patients"
      userName={userName}
      role="doctor"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <Card title="Patients" subtitle="View patient summaries, vitals trends, reports, and clinical notes">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <SearchBox
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by patient or nurse..."
            className="w-full sm:w-72"
          />
          <div className="w-full sm:w-52">
            <Select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              options={[
                { value: "ALL", label: "All Patients" },
                { value: "ABNORMAL", label: "Abnormal Vitals Only" },
                { value: "APPROVED", label: "Approved Plan" },
                { value: "DRAFT", label: "Draft Plan" },
              ]}
            />
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No patients found"
            description="Try clearing your search or filter criteria."
          />
        ) : (
          <Table columns={columns} rows={filtered} rowKey={(p) => p.id} />
        )}
      </Card>
    </AppShell>
  );
}
