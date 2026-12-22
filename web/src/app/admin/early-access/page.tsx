"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, RefreshCw, Trash2, Users } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Button,
  Card,
  Column,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PageHeader,
  SearchBox,
  Skeleton,
  Table,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface LeadRow {
  id: number;
  name: string;
  email: string;
  phone: string;
  message: string;
  created_at: string | null;
}

export default function AdminEarlyAccessPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<LeadRow | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadLeads = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`${API_URL}/admin/early-access`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) {
          setError("Failed to load early access leads.");
          return;
        }
        setLeads(await res.json());
      } catch {
        setError("Could not load leads.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const s = getAdminSession();
    if (!s) {
      router.replace("/login");
      return;
    }
    setUserName(s.name);
    loadLeads(s.token);
  }, [loadLeads, router]);

  async function handleExportCsv() {
    const s = getAdminSession();
    if (!s) return;
    const res = await fetch(`${API_URL}/admin/early-access/export-csv`, {
      headers: { Authorization: `Bearer ${s.token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "early_access_leads.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleDeleteLead(lead: LeadRow) {
    const s = getAdminSession();
    if (!s) return;
    setBusyId(lead.id);
    try {
      const res = await fetch(`${API_URL}/admin/early-access/${lead.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${s.token}` },
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not delete lead.", tone: "error" });
        return;
      }
      setLeads((prev) => prev.filter((l) => l.id !== lead.id));
      setToast({ open: true, msg: `Deleted lead #${lead.id}.`, tone: "success" });
    } finally {
      setBusyId(null);
    }
  }

  const filtered = leads.filter((l) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      l.name.toLowerCase().includes(q) ||
      l.email.toLowerCase().includes(q) ||
      l.phone.toLowerCase().includes(q) ||
      l.message.toLowerCase().includes(q)
    );
  });

  const cols: Column<LeadRow>[] = [
    {
      key: "name",
      header: "Name",
      render: (l) => <span className="font-bold text-[#17143A]">{l.name}</span>,
    },
    {
      key: "email",
      header: "Email",
      render: (l) => <span className="text-sm text-[#4A4766]">{l.email}</span>,
    },
    {
      key: "phone",
      header: "Phone",
      render: (l) => <span className="text-sm text-[#4A4766]">{l.phone || "—"}</span>,
    },
    {
      key: "message",
      header: "Message",
      render: (l) => <span className="text-xs text-[#667085]">{l.message || "—"}</span>,
    },
    {
      key: "date",
      header: "Submitted (IST)",
      render: (l) => (
        <span className="text-xs text-[#667085]">
          {l.created_at ? new Date(l.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}
        </span>
      ),
    },
    {
      key: "action",
      header: "Action",
      render: (l) => (
        <Button
          size="sm"
          variant="danger"
          disabled={busyId === l.id}
          onClick={() => setDeleteTarget(l)}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </Button>
      ),
    },
  ];

  return (
    <AppShell title="Early Access Leads" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="GOVERN"
        title="Early access leads"
        subtitle="Leads submitted from the public landing page"
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const s = getAdminSession();
                if (s) loadLeads(s.token);
              }}
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
            <Button variant="primary" size="sm" disabled={leads.length === 0} onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </div>
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorState
            message={error}
            onRetry={() => {
              const s = getAdminSession();
              if (s) loadLeads(s.token);
            }}
          />
        </div>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <SearchBox
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, phone, or message..."
            className="w-full sm:w-80"
          />
          <span className="text-xs font-semibold text-[#667085]">
            Showing {filtered.length} of {leads.length}
          </span>
        </div>

        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No early access leads"
            description="Leads submitted from the public landing page will appear here."
          />
        ) : (
          <Table columns={cols} rows={filtered} rowKey={(l) => l.id} />
        )}
      </Card>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete this lead?"
        message={
          deleteTarget
            ? `Permanently delete early access lead from ${deleteTarget.name} (${deleteTarget.email})?`
            : ""
        }
        confirmLabel="Delete Lead"
        danger
        loading={busyId !== null}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) await handleDeleteLead(target);
        }}
      />

      <Toast open={toast.open} message={toast.msg} tone={toast.tone} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
