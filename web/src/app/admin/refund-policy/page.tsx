"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Button, Card, ConfirmDialog, ErrorState, Input, PageHeader, Skeleton, Toast } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { MAX_INR_AMOUNT } from "@/lib/formatters";

interface Tier {
  min_hours_before_start: number;
  refund_percent: number;
  deduction_paise: number;
  label: string;
}

export default function AdminRefundPolicyPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [version, setVersion] = useState(1);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [deleteIdx, setDeleteIdx] = useState<number | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const load = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/refund-policy`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setVersion(d.version || 1);
        setTiers(d.tiers || []);
      }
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
    load(sess.token);
  }, [load, router]);

  function handleRequestSave(e: FormEvent) {
    e.preventDefault();
    for (const t of tiers) {
      if (t.refund_percent < 0 || t.refund_percent > 100) {
        setToast({ open: true, msg: "Refund percent must be between 0 and 100.", tone: "error" });
        return;
      }
      if (t.deduction_paise < 0 || t.deduction_paise > MAX_INR_AMOUNT * 100) {
        setToast({ open: true, msg: "Deduction amount is invalid or too large.", tone: "error" });
        return;
      }
      if (t.min_hours_before_start < 0) {
        setToast({ open: true, msg: "Min hours before start cannot be negative.", tone: "error" });
        return;
      }
    }
    setConfirmSaveOpen(true);
  }

  async function handleSave() {
    const sess = getAdminSession();
    if (!sess || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/admin/refund-policy`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ tiers }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setToast({ open: true, msg: d.detail || "Could not save refund policy.", tone: "error" });
        return;
      }
      const updated = await res.json();
      setVersion(updated.version);
      setTiers(updated.tiers || []);
      setToast({ open: true, msg: `Saved Refund Policy v${updated.version}.`, tone: "success" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell title="Cancellation & Refund Policy" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="COMMERCE AND INSIGHTS"
        title="Refund policy"
        subtitle="Cancellation & refund policy tiers shown before payment"
      />
      <div className="space-y-6">
        <Card
          title={`Active Policy (Version ${version})`}
          subtitle="Shown to patients in quote terms before payment. Actual refund execution is Phase F."
          action={<Badge tone="info">v{version}</Badge>}
        >
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <form onSubmit={handleRequestSave} className="space-y-4">
              {tiers.map((t, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] p-3.5">
                  <Input
                    label="Min Hours Before Start"
                    type="number"
                    value={String(t.min_hours_before_start)}
                    onChange={(e) => {
                      const next = [...tiers];
                      next[idx] = { ...t, min_hours_before_start: Number(e.target.value) || 0 };
                      setTiers(next);
                    }}
                  />
                  <Input
                    label="Refund %"
                    type="number"
                    value={String(t.refund_percent)}
                    onChange={(e) => {
                      const next = [...tiers];
                      next[idx] = { ...t, refund_percent: Number(e.target.value) || 0 };
                      setTiers(next);
                    }}
                  />
                  <Input
                    label="Deduction (paise)"
                    type="number"
                    value={String(t.deduction_paise)}
                    onChange={(e) => {
                      const next = [...tiers];
                      next[idx] = { ...t, deduction_paise: Number(e.target.value) || 0 };
                      setTiers(next);
                    }}
                  />
                  <Input
                    label="Display Label"
                    value={t.label}
                    onChange={(e) => {
                      const next = [...tiers];
                      next[idx] = { ...t, label: e.target.value };
                      setTiers(next);
                    }}
                    required
                  />
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={tiers.length <= 1}
                    onClick={() => setDeleteIdx(idx)}
                  >
                    <Trash2 className="h-4 w-4" /> Remove
                  </Button>
                </div>
              ))}
              <div className="flex justify-between">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setTiers([
                      ...tiers,
                      { min_hours_before_start: 12, refund_percent: 50, deduction_paise: 0, label: "12–24 hours before start: 50% refund" },
                    ])
                  }
                >
                  <Plus className="h-4 w-4" /> Add Tier
                </Button>
                <Button type="submit" variant="primary" loading={saving}>
                  Save Policy
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>
      <ConfirmDialog
        open={confirmSaveOpen}
        title="Save new refund policy version?"
        message="This will publish a new active refund policy version for all upcoming bookings."
        confirmLabel="Save Policy"
        loading={saving}
        onCancel={() => setConfirmSaveOpen(false)}
        onConfirm={async () => {
          setConfirmSaveOpen(false);
          await handleSave();
        }}
      />
      <ConfirmDialog
        open={deleteIdx !== null}
        title="Remove refund tier?"
        message="This tier will be removed from the draft policy until you save."
        confirmLabel="Remove"
        danger
        onCancel={() => setDeleteIdx(null)}
        onConfirm={() => {
          if (deleteIdx !== null) {
            setTiers(tiers.filter((_, i) => i !== deleteIdx));
          }
          setDeleteIdx(null);
        }}
      />
      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
