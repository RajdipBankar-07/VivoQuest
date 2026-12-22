"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus, Users } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Avatar,
  Button,
  Card,
  Column,
  Drawer,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  SearchBox,
  Select,
  Skeleton,
  StatusChip,
  Table,
  Textarea,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface PatientRow {
  id: number;
  care_patient_id: string;
  name: string;
  age?: number | null;
  sex: string;
  phone: string;
  address: string;
  latest_plan_status?: string | null;
  assigned_nurse_name?: string | null;
  next_visit_date?: string | null;
  next_visit_status?: string | null;
}

export default function AdminPatientsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState("ALL");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState("female");
  const [phone, setPhone] = useState("+91");
  const [address, setAddress] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadPatients = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/patients`, {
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

  async function handleCreatePatient(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setFormError("");
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/admin/patients`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ name, age: Number(age), sex, phone, address }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.detail || "Could not create patient.");
        return;
      }
      setDrawerOpen(false);
      setName("");
      setAge("");
      setPhone("+91");
      setAddress("");
      setToast({ open: true, msg: `Patient "${data.name}" registered in CARE.`, tone: "success" });
      await loadPatients(sess.token);
    } catch {
      setFormError("Could not connect to backend.");
    } finally {
      setSubmitting(false);
    }
  }

  const filtered = patients.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (p.name || "").toLowerCase().includes(q) ||
      (p.phone || "").toLowerCase().includes(q) ||
      (p.assigned_nurse_name || "").toLowerCase().includes(q);
    const matchesPlan =
      planFilter === "ALL" ||
      (planFilter === "NONE" ? !p.latest_plan_status : p.latest_plan_status === planFilter);
    return matchesSearch && matchesPlan;
  });

  const columns: Column<PatientRow>[] = [
    {
      key: "name",
      header: "Patient",
      render: (p) => (
        <div className="flex items-center gap-3">
          <Avatar name={p.name} size="sm" />
          <div>
            <div className="font-semibold text-slate-900">{p.name}</div>
            <div className="text-xs text-slate-500">{p.phone}</div>
          </div>
        </div>
      ),
    },
    {
      key: "age",
      header: "Age / Sex",
      render: (p) => (
        <span>
          {p.age ?? "—"} / <span className="capitalize">{p.sex || "—"}</span>
        </span>
      ),
    },
    {
      key: "plan",
      header: "Plan Status",
      render: (p) => (p.latest_plan_status ? <StatusChip status={p.latest_plan_status} /> : <span className="text-slate-400">None</span>),
    },
    {
      key: "nurse",
      header: "Assigned Nurse",
      render: (p) => p.assigned_nurse_name || <span className="text-slate-400">Unassigned</span>,
    },
    {
      key: "next_visit",
      header: "Next Visit",
      render: (p) =>
        p.next_visit_date ? (
          <div className="flex items-center gap-2">
            <span>{p.next_visit_date}</span>
            {p.next_visit_status && <StatusChip status={p.next_visit_status} />}
          </div>
        ) : (
          <span className="text-slate-400">No upcoming visit</span>
        ),
    },
    {
      key: "action",
      header: "Action",
      render: (p) => (
        <Link href={`/admin/patients/${p.id}`}>
          <Button variant="secondary" size="sm">
            Open
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <AppShell
      title="Patients"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="MANAGE"
        title="Patients"
        subtitle="Search, filter, or register a patient in CARE EMR"
        action={
          <Button variant="primary" onClick={() => setDrawerOpen(true)}>
            <UserPlus className="h-4 w-4" />
            Register Patient
          </Button>
        }
      />
      <div className="space-y-6">
        {error && (
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) loadPatients(sess.token);
            }}
          />
        )}
        <Card
          title="Registered Patients"
          subtitle="All active patient records"
        >
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <SearchBox
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, phone, or nurse..."
              className="w-full sm:w-72"
            />
            <div className="w-full sm:w-48">
              <Select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value)}
                options={[
                  { value: "ALL", label: "All Plan Statuses" },
                  { value: "APPROVED", label: "Approved" },
                  { value: "DRAFT", label: "Draft" },
                  { value: "REJECTED", label: "Rejected" },
                  { value: "NONE", label: "No Plan" },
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
              title="No matching patients"
              description="Try clearing your search filter or register a new patient."
              action={
                <Button variant="primary" onClick={() => setDrawerOpen(true)}>
                  Register Patient
                </Button>
              }
            />
          ) : (
            <Table columns={columns} rows={filtered} rowKey={(p) => p.id} />
          )}
        </Card>
      </div>

      <Drawer open={drawerOpen} title="Register New Patient" onClose={() => setDrawerOpen(false)}>
        <form onSubmit={handleCreatePatient} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
              {formError}
            </div>
          )}
          <Input label="Full Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Asha Devi" required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Age" type="number" min={1} max={120} value={age} onChange={(e) => setAge(e.target.value)} required />
            <Select
              label="Sex"
              value={sex}
              onChange={(e) => setSex(e.target.value)}
              options={[
                { value: "female", label: "Female" },
                { value: "male", label: "Male" },
                { value: "other", label: "Other" },
              ]}
            />
          </div>
          <Input label="Phone (+91...)" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          <Textarea label="Home Address" value={address} onChange={(e) => setAddress(e.target.value)} rows={3} required />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={submitting} loadingText="Please wait...">
              Register Patient
            </Button>
          </div>
        </form>
      </Drawer>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
