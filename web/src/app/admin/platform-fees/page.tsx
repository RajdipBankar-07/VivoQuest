"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Percent } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  Column,
  ConfirmDialog,
  ErrorState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Table,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { validatePercent } from "@/lib/formatters";

interface FeeRow {
  id: number;
  staff_type: "nursing" | "non_nursing";
  fee_percent: number;
  effective_from: string | null;
  note: string;
  created_by: number | null;
  created_at: string | null;
}

interface PlatformFeesResponse {
  current: {
    non_nursing: FeeRow | null;
    nursing: FeeRow | null;
  };
  nursing_fee_unset: boolean;
  history: FeeRow[];
}

export default function AdminPlatformFeesPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [data, setData] = useState<PlatformFeesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [staffType, setStaffType] = useState<"non_nursing" | "nursing">("nursing");
  const [feePercent, setFeePercent] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadFees = useCallback(
    async (token: string) => {
      setLoading(true);
      try {
        const res = await fetch(`${API_URL}/admin/platform-fees`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (res.ok) {
          setData(await res.json());
        }
      } catch {
        setToast({ open: true, msg: "Could not load platform fees.", tone: "error" });
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadFees(sess.token);
  }, [loadFees, router]);

  function handleRequestSave(e: FormEvent) {
    e.preventDefault();
    const err = validatePercent(feePercent);
    if (err || !Number.isInteger(Number(feePercent))) {
      setToast({ open: true, msg: err || "Enter a whole number between 0 and 100.", tone: "error" });
      return;
    }
    setConfirmOpen(true);
  }

  async function handleSaveFee() {
    const sess = getAdminSession();
    if (!sess || saving) return;
    const pct = Number(feePercent);
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/admin/platform-fees`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sess.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          staff_type: staffType,
          fee_percent: pct,
          note: note.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setToast({ open: true, msg: err.detail || "Could not update fee.", tone: "error" });
        return;
      }
      setFeePercent("");
      setNote("");
      setToast({ open: true, msg: `Updated ${staffType} platform fee to ${pct}%.`, tone: "success" });
      await loadFees(sess.token);
    } finally {
      setSaving(false);
    }
  }

  const columns: Column<FeeRow>[] = [
    {
      key: "staff_type",
      header: "Staff Type",
      render: (r) => (
        <Badge tone={r.staff_type === "non_nursing" ? "info" : "neutral"}>
          {r.staff_type === "non_nursing" ? "Non-nursing" : "Nursing"}
        </Badge>
      ),
    },
    {
      key: "fee_percent",
      header: "Platform Fee",
      render: (r) => <span className="font-bold text-slate-900">{r.fee_percent}%</span>,
    },
    {
      key: "effective_from",
      header: "Effective From",
      render: (r) => (
        <span className="text-xs text-slate-700">
          {r.effective_from ? new Date(r.effective_from).toLocaleString() : "—"}
        </span>
      ),
    },
    {
      key: "note",
      header: "Note",
      render: (r) => <span className="text-xs text-slate-600">{r.note || "—"}</span>,
    },
  ];

  return (
    <AppShell
      title="Platform Fees"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="COMMERCE AND INSIGHTS"
        title="Platform fees"
        subtitle="Configure platform fee percentages (0–100%) for nursing and non-nursing staff"
      />
      <div className="space-y-6">
        {data?.nursing_fee_unset && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <div className="font-bold">Nursing platform fee is not set</div>
              <div className="text-xs mt-0.5">
                Earnings calculation for nursing staff is blocked until an Admin sets the nursing platform fee percentage below.
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card title="Non-nursing Staff Fee" subtitle="Care attendants">
            {loading ? (
              <Skeleton className="h-12 w-32" />
            ) : (
              <div className="flex items-center justify-between">
                <div className="text-3xl font-extrabold text-indigo-700">
                  {data?.current.non_nursing ? `${data.current.non_nursing.fee_percent}%` : "Unset"}
                </div>
                <Badge tone="success">Active</Badge>
              </div>
            )}
          </Card>

          <Card title="Nursing Staff Fee" subtitle="Registered / Home Nurses">
            {loading ? (
              <Skeleton className="h-12 w-32" />
            ) : (
              <div className="flex items-center justify-between">
                <div className="text-3xl font-extrabold text-slate-900">
                  {data?.current.nursing ? `${data.current.nursing.fee_percent}%` : "Not set"}
                </div>
                <Badge tone={data?.current.nursing ? "success" : "warning"}>
                  {data?.current.nursing ? "Active" : "Action required"}
                </Badge>
              </div>
            )}
          </Card>
        </div>

        <Card title="Set Platform Fee" subtitle="New fee applies from now onward; past visit snapshots remain unchanged">
          <form onSubmit={handleSaveFee} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <Select
              label="Staff Type"
              value={staffType}
              onChange={(e) => setStaffType(e.target.value as "non_nursing" | "nursing")}
              options={[
                { value: "nursing", label: "Nursing" },
                { value: "non_nursing", label: "Non-nursing" },
              ]}
            />
            <Input
              label="Fee Percent (%)"
              type="number"
              min={0}
              max={100}
              value={feePercent}
              onChange={(e) => setFeePercent(e.target.value)}
              placeholder="e.g. 25"
              required
            />
            <Input
              label="Note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Reason for rate update"
            />
            <Button type="submit" variant="primary" loading={saving}>
              <Percent className="h-4 w-4" />
              Save Fee
            </Button>
          </form>
        </Card>

        <Card title="Fee Change History" subtitle="Audit trail of all platform fee configurations">
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <Table columns={columns} rows={data?.history || []} rowKey={(r) => r.id} />
          )}
        </Card>
      </div>

      <Toast
        open={toast.open}
        tone={toast.tone}
        message={toast.msg}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
