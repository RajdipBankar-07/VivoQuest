"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HelpCircle, Plus, Trash2, X } from "lucide-react";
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

type RefundScope = "extra_care" | "care_cases" | "store";

interface ScopeSummary {
  enabled: boolean;
  tier_count: number;
  version: number;
}

const SCOPE_META: Record<
  RefundScope,
  {
    title: string;
    shortDesc: string;
    whereShown: string;
    hoursLabel: string;
    defaultLabel: string;
  }
> = {
  extra_care: {
    title: "Extra Care (Staff)",
    shortDesc: "Nursing & non-nursing 24h / hourly staff bookings",
    whereShown: "Patient App → Extra Care Request & Payment Modal",
    hoursLabel: "Min Hours Before Start",
    defaultLabel: "12–24 hours before start: 50% refund",
  },
  care_cases: {
    title: "Care Cases & Visits",
    shortDesc: "Scheduled discharge-plan visits & care cases",
    whereShown: "Patient Care Case Payment & PDF Receipt",
    hoursLabel: "Min Hours Before Visit",
    defaultLabel: "12–24 hours before scheduled visit: 50% refund",
  },
  store: {
    title: "Medical Store",
    shortDesc: "Store product purchases, cancellations & returns",
    whereShown: "Patient App → Store Cart & Checkout",
    hoursLabel: "Return / Cancel Window (Hours)",
    defaultLabel: "Within 12 hours of delivery (unopened): 50% refund",
  },
};

export default function AdminRefundPolicyPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [scope, setScope] = useState<RefundScope>("extra_care");
  const [enabled, setEnabled] = useState(true);
  const [version, setVersion] = useState(1);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [scopesSummary, setScopesSummary] = useState<Record<string, ScopeSummary>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [deleteIdx, setDeleteIdx] = useState<number | null>(null);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const load = useCallback(async (token: string, targetScope: RefundScope) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/refund-policy?scope=${targetScope}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setVersion(d.version || 1);
        setEnabled(d.enabled !== false);
        setTiers(d.tiers || []);
        if (d.scopes_summary) setScopesSummary(d.scopes_summary);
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
    load(sess.token, scope);
  }, [load, router, scope]);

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
        body: JSON.stringify({ scope, enabled, tiers }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setToast({ open: true, msg: d.detail || "Could not save refund policy.", tone: "error" });
        return;
      }
      const updated = await res.json();
      setVersion(updated.version);
      setEnabled(updated.enabled !== false);
      setTiers(updated.tiers || []);
      if (updated.scopes_summary) setScopesSummary(updated.scopes_summary);
      setToast({ open: true, msg: `Saved ${SCOPE_META[scope].title} Policy v${updated.version}.`, tone: "success" });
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
        action={
          <Button type="button" variant="secondary" onClick={() => setHowItWorksOpen(true)}>
            <HelpCircle className="h-4 w-4" /> How it works
          </Button>
        }
      />
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(["extra_care", "care_cases", "store"] as RefundScope[]).map((sc) => {
            const meta = SCOPE_META[sc];
            const sum = scopesSummary[sc];
            const isSelected = scope === sc;
            const isActiveScope = sum ? sum.enabled : true;
            return (
              <button
                key={sc}
                type="button"
                onClick={() => setScope(sc)}
                className={`text-left rounded-2xl border p-4 transition-all ${
                  isSelected
                    ? "border-[#5B33D6] bg-[#F5F2FC] shadow-sm"
                    : "border-[#E8E3F7] bg-white hover:border-[#C4B5FD]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-[#1E1540]">{meta.title}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isActiveScope ? "bg-[#E6F6EC] text-[#14693A]" : "bg-[#F1F5F9] text-[#64748B]"
                    }`}
                  >
                    {isActiveScope ? "Active" : "Off"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#5B5478]">{meta.shortDesc}</p>
              </button>
            );
          })}
        </div>

        <Card
          title={`${SCOPE_META[scope].title} Policy (Version ${version})`}
          subtitle={`Where it appears: ${SCOPE_META[scope].whereShown}`}
          action={
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 cursor-pointer rounded-xl border border-[#E8E3F7] bg-[#FAF9FE] px-3 py-1.5 text-xs font-bold text-[#1E1540]">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[#5B33D6]"
                />
                Apply to {SCOPE_META[scope].title}
              </label>
              <Badge tone="info">v{version}</Badge>
            </div>
          }
        >
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <form onSubmit={handleRequestSave} className="space-y-4">
              {tiers.map((t, idx) => (
                <div key={idx} className="rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E3F7] pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-[#EFEAFF] px-2.5 py-0.5 text-xs font-bold text-[#4B27B8]">
                        Tier {idx + 1}
                      </span>
                      <span className="text-xs text-[#5B5478]">
                        {t.min_hours_before_start}h+ before start · {t.refund_percent}% refund
                        {t.deduction_paise > 0 ? ` · ₹${(t.deduction_paise / 100).toFixed(0)} fee` : ""}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => setDeleteIdx(idx)}
                    >
                      <Trash2 className="h-4 w-4" /> Remove
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <Input
                      label={SCOPE_META[scope].hoursLabel}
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
                      label={`Deduction (paise${t.deduction_paise > 0 ? ` = ₹${(t.deduction_paise / 100).toFixed(2)}` : ""})`}
                      type="number"
                      value={String(t.deduction_paise)}
                      onChange={(e) => {
                        const next = [...tiers];
                        next[idx] = { ...t, deduction_paise: Number(e.target.value) || 0 };
                        setTiers(next);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B5478]">
                        Display Label (Full text shown to patients)
                      </label>
                      <span className="text-[11px] font-medium text-[#7C739A]">
                        {t.label.length} characters
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      value={t.label}
                      onChange={(e) => {
                        const next = [...tiers];
                        next[idx] = { ...t, label: e.target.value };
                        setTiers(next);
                      }}
                      placeholder="e.g. At least 24 hours before start: 100% refund"
                      required
                      className="w-full rounded-xl border border-[#DDD6FE] bg-white px-3.5 py-2.5 text-sm text-[#1E1540] focus:border-[#5B33D6] focus:outline-none focus:ring-2 focus:ring-[#5B33D6]/15 resize-y"
                    />
                  </div>
                </div>
              ))}
              {tiers.length === 0 && (
                <div className="rounded-2xl border border-dashed border-[#DDD6FE] bg-[#FAF9FE] p-6 text-center text-sm text-[#5B5478]">
                  All tiers removed. Click <strong>Add Tier</strong> to add a new tier, or uncheck <strong>Apply to {SCOPE_META[scope].title}</strong> and click <strong>Save Policy</strong> to disable this policy.
                </div>
              )}
              <div className="flex justify-between">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setTiers([
                      ...tiers,
                      { min_hours_before_start: 12, refund_percent: 50, deduction_paise: 0, label: SCOPE_META[scope].defaultLabel },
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
            const next = tiers.filter((_, i) => i !== deleteIdx);
            setTiers(next);
            if (next.length === 0) {
              setEnabled(false);
            }
          }
          setDeleteIdx(null);
        }}
      />
      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
      {howItWorksOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl border border-[#E8E3F7] space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#5B33D6]">Guide</p>
                <h2 className="text-xl font-bold text-[#1E1540]">How Refund Policy Works</h2>
              </div>
              <button
                type="button"
                onClick={() => setHowItWorksOpen(false)}
                className="rounded-xl p-1.5 text-[#5B5478] hover:bg-[#F5F2FC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-[#3B3355]">
              <div className="rounded-2xl bg-[#FAF9FE] border border-[#E8E3F7] p-3.5">
                <p className="font-bold text-[#1E1540]">1. Choose Service &amp; Configure Tiers</p>
                <p className="mt-1">
                  Pick a service tab (<strong>Extra Care</strong>, <strong>Care Cases &amp; Visits</strong>, or <strong>Medical Store</strong>), toggle whether the refund policy applies to it, and set hours, refund %, deduction (paise), and clear patient-facing text.
                </p>
              </div>
              <div className="rounded-2xl bg-[#FAF9FE] border border-[#E8E3F7] p-3.5">
                <p className="font-bold text-[#1E1540]">2. Where Patients See It</p>
                <p className="mt-1">
                  <strong>Extra Care:</strong> Patient App Extra Care Request &amp; Payment Modal.<br />
                  <strong>Medical Store:</strong> Patient App Store Cart &amp; Checkout before paying.<br />
                  <strong>Care Cases:</strong> Patient Care Case payment &amp; PDF receipts.<br />
                  Hidden from nurses, non-nursing staff, and doctors.
                </p>
              </div>
              <div className="rounded-2xl bg-[#FAF9FE] border border-[#E8E3F7] p-3.5">
                <p className="font-bold text-[#1E1540]">3. Automatic Refund Calculation</p>
                <p className="mt-1">
                  When a paid booking is cancelled, VivoQuest checks the hours remaining before the scheduled start time, applies the matching tier (Refund % minus deduction), and refunds the amount back to the original Razorpay payment method.
                </p>
              </div>
            </div>
            <div className="flex justify-end pt-1">
              <Button type="button" variant="primary" onClick={() => setHowItWorksOpen(false)}>
                Got it
              </Button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
