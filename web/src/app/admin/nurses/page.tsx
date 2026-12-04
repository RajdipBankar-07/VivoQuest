"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserCheck, UserPlus } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Column,
  Drawer,
  EmptyState,
  Input,
  Skeleton,
  Table,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface NurseRow {
  id: number;
  full_name: string;
  email: string;
  visits_today?: number;
  visits_this_week?: number;
}

export default function AdminNursesPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [nurses, setNurses] = useState<NurseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [tempCredsBanner, setTempCredsBanner] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadNurses = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/nurses`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) setNurses(await res.json());
    } catch {
      setToast({ open: true, msg: "Could not load nurses.", tone: "error" });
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
    loadNurses(sess.token);
  }, [loadNurses, router]);

  function generateTempPassword(): string {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    let pw = "Vq";
    for (let i = 0; i < 8; i++) pw += chars[Math.floor(Math.random() * chars.length)];
    return `${pw}!`;
  }

  async function handleAddNurse(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const sess = getAdminSession();
    if (!sess) return;
    setFormError("");
    setSubmitting(true);
    const tempPassword = generateTempPassword();
    try {
      const res = await fetch(`${API_URL}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim(),
          password: tempPassword,
          role: "nurse",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.detail || "Could not create nurse account.");
        return;
      }
      setDrawerOpen(false);
      setTempCredsBanner(`Nurse "${data.full_name}" created (${data.email}) — Temporary password (shown once): ${tempPassword}`);
      setFullName("");
      setEmail("");
      setToast({ open: true, msg: "Nurse account created.", tone: "success" });
      await loadNurses(sess.token);
    } catch {
      setFormError("Could not connect to backend.");
    } finally {
      setSubmitting(false);
    }
  }

  const columns: Column<NurseRow>[] = [
    {
      key: "name",
      header: "Nurse",
      render: (n) => (
        <div className="flex items-center gap-3">
          <Avatar name={n.full_name} size="sm" />
          <div>
            <div className="font-semibold text-slate-900">{n.full_name}</div>
            <div className="text-xs text-slate-500">{n.email}</div>
          </div>
        </div>
      ),
    },
    {
      key: "today",
      header: "Visits Today",
      render: (n) => <Badge tone={(n.visits_today || 0) > 0 ? "info" : "neutral"}>{n.visits_today ?? 0}</Badge>,
    },
    {
      key: "week",
      header: "Visits This Week",
      render: (n) => <Badge tone={(n.visits_this_week || 0) > 0 ? "success" : "neutral"}>{n.visits_this_week ?? 0}</Badge>,
    },
  ];

  return (
    <AppShell
      title="Nurses"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        {tempCredsBanner && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-5 py-4 text-sm font-semibold text-emerald-900">
            {tempCredsBanner}
          </div>
        )}

        <Card
          title="Active Nurses"
          subtitle="Track today's and this week's workload or add a new nurse"
          action={
            <Button variant="primary" onClick={() => setDrawerOpen(true)}>
              <UserPlus className="h-4 w-4" />
              Add Nurse
            </Button>
          }
        >
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : nurses.length === 0 ? (
            <EmptyState
              icon={<UserCheck className="h-6 w-6" />}
              title="No active nurses"
              description="Add a nurse account to start assigning home visits."
              action={
                <Button variant="primary" onClick={() => setDrawerOpen(true)}>
                  Add Nurse
                </Button>
              }
            />
          ) : (
            <Table columns={columns} rows={nurses} rowKey={(n) => n.id} />
          )}
        </Card>
      </div>

      <Drawer open={drawerOpen} title="Add Nurse User" onClose={() => setDrawerOpen(false)}>
        <form onSubmit={handleAddNurse} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
              {formError}
            </div>
          )}
          <p className="text-sm text-slate-600">
            A temporary password will be generated and shown once after creating the account.
          </p>
          <Input label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Nurse Ananya" required />
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ananya@vivoquest.com" required />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={submitting} loadingText="Please wait...">
              Create Nurse
            </Button>
          </div>
        </form>
      </Drawer>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
