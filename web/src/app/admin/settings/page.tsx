"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, ConfirmDialog, ErrorState, Input, PageHeader, Skeleton, Toast } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

export default function AdminSettingsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [showFixedFee, setShowFixedFee] = useState(false);
  const [retentionDays, setRetentionDays] = useState("365");
  const [paymentProvider, setPaymentProvider] = useState("mock");
  const [razorpayLast4, setRazorpayLast4] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    { kind: "fee"; nextVal: boolean } | { kind: "retention"; days: number } | null
  >(null);
  const [showReplaceNote, setShowReplaceNote] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState("");
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [legalPlaceholders, setLegalPlaceholders] = useState<string[]>([]);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadSettings = useCallback(
    async (token: string) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`${API_URL}/admin/settings`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (!res.ok) {
          setError("Could not load settings.");
          return;
        }
        const data = await res.json();
        setShowFixedFee(Boolean(data.show_fixed_fee_to_patient));
        setRetentionDays(String(data.concern_retention_days ?? 365));
        setPaymentProvider(String(data.payment_provider || "mock"));
        setRazorpayLast4(String(data.razorpay_key_last4 || ""));
        fetch(`${API_URL}/admin/settings/legal-status`, {
          headers: { Authorization: `Bearer ${token}` },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((ld) => {
            if (ld?.placeholder_files) setLegalPlaceholders(ld.placeholder_files);
          })
          .catch(() => {});
      } catch {
        setError("Could not connect to backend.");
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
    loadSettings(sess.token);
  }, [loadSettings, router]);

  async function applySettingsPatch(payload: Record<string, unknown>) {
    if (saving) return;
    const sess = getAdminSession();
    if (!sess) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/admin/settings`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setToast({ open: true, msg: d.detail || "Could not update setting.", tone: "error" });
        return;
      }
      const data = await res.json();
      setShowFixedFee(Boolean(data.show_fixed_fee_to_patient));
      setRetentionDays(String(data.concern_retention_days ?? 365));
      setToast({ open: true, msg: "Setting saved and recorded in audit log.", tone: "success" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell title="Admin Settings" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="GOVERN"
        title="Settings"
        subtitle="Billing visibility, concern retention, and masked gateway status"
      />

      {legalPlaceholders.length > 0 && (
        <div className="mb-6 rounded-2xl border border-[#F5C2C7] bg-[#FBE9EA] px-4 py-3 text-xs font-semibold text-[#B42332]">
          Legal placeholder warning: Replace lawyer placeholder text in{" "}
          <span className="font-bold">docs/legal/</span> ({legalPlaceholders.join(", ")}) before going live in production.
        </div>
      )}

      {error && (
        <div className="mb-6">
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) loadSettings(sess.token);
            }}
          />
        </div>
      )}

      <div className="max-w-3xl space-y-6">
        <Card title="Patient Charges Visibility" subtitle="Control what appears on the patient charges statement">
          {loading ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-bold text-[#17143A]">Show fixed visit fee to patients</div>
                <div className="text-xs text-[#667085]">
                  When enabled, patients see the base visit fee alongside approved extra items.
                </div>
              </div>
              <Button
                variant={showFixedFee ? "primary" : "secondary"}
                disabled={saving}
                onClick={() => setPendingAction({ kind: "fee", nextVal: !showFixedFee })}
              >
                {showFixedFee ? "Enabled" : "Disabled"}
              </Button>
            </div>
          )}
        </Card>

        <Card title="Concern Reports Retention" subtitle="How long submitted Safety & Trust concerns are retained (30–3650 days)">
          {loading ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const d = Number(retentionDays);
                if (!Number.isInteger(d) || d < 30 || d > 3650) {
                  setToast({ open: true, msg: "Retention days must be a whole number between 30 and 3650.", tone: "error" });
                  return;
                }
                setPendingAction({ kind: "retention", days: d });
              }}
              className="flex flex-wrap items-end gap-3"
            >
              <div className="w-48">
                <Input
                  label="Retention (days)"
                  type="number"
                  min={30}
                  max={3650}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" variant="primary" loading={saving}>
                Save Retention
              </Button>
            </form>
          )}
        </Card>

        <Card title="Payment Gateway & Secrets" subtitle="Secrets are never sent to the browser">
          {loading ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] px-4 py-3">
                <div className="flex items-center gap-3">
                  <KeyRound className="h-5 w-5 text-[#4520B8]" />
                  <div>
                    <div className="flex items-center gap-2 text-sm font-bold text-[#17143A]">
                      <span>Active Provider: <span className="uppercase">{paymentProvider}</span></span>
                      {(paymentProvider === "mock" || !razorpayLast4) && (
                        <span className="rounded-full bg-[#FFE7A8] px-2.5 py-0.5 text-[11px] font-semibold text-[#8A5A00]">
                          Test mode
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#667085]">
                      Key ID: {razorpayLast4 ? `****${razorpayLast4}` : "Not configured (mock mode)"}
                    </div>
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setShowReplaceNote((v) => !v)}>
                  Replace
                </Button>
              </div>
              {showReplaceNote && (
                <p className="rounded-xl border border-[#DDD6F3] bg-[#F7F5FF] px-4 py-3 text-xs text-[#3A1A9C]">
                  To rotate or replace gateway keys, update <code className="font-bold">RAZORPAY_KEY_ID</code> and{" "}
                  <code className="font-bold">RAZORPAY_KEY_SECRET</code> in <code className="font-bold">backend/.env</code> and restart{" "}
                  <code className="font-bold">vivoquest-api</code>. Full keys are never stored or displayed in the browser.
                </p>
              )}
            </div>
          )}
        </Card>
        <Card title="Email (SMTP)" subtitle="SMTP_PASSWORD is never sent to or shown in the browser">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                label="Recipient email"
                type="email"
                placeholder="you@example.com"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
              />
            </div>
            <Button
              variant="secondary"
              loading={sendingTestEmail}
              onClick={async () => {
                if (!testEmailTo.trim()) return;
                const sess = getAdminSession();
                if (!sess) return;
                setSendingTestEmail(true);
                try {
                  const res = await fetch(`${API_URL}/admin/settings/test-email`, {
                    method: "POST",
                    headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
                    body: JSON.stringify({ to_email: testEmailTo.trim() }),
                  });
                  const d = await res.json();
                  setToast({
                    open: true,
                    msg: d.detail || (d.ok ? "Test email sent." : "SMTP not configured."),
                    tone: d.ok ? "success" : "error",
                  });
                } catch {
                  setToast({ open: true, msg: "Failed to send test email.", tone: "error" });
                } finally {
                  setSendingTestEmail(false);
                }
              }}
            >
              Send test email
            </Button>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction?.kind === "fee" ? "Change patient billing visibility?" : "Update concern retention policy?"}
        message={
          pendingAction?.kind === "fee"
            ? `This will ${pendingAction.nextVal ? "show" : "hide"} the fixed visit fee on patient statements and log the change.`
            : `Set concern report retention to ${pendingAction?.days} days?`
        }
        confirmLabel="Confirm & Save"
        loading={saving}
        onCancel={() => setPendingAction(null)}
        onConfirm={async () => {
          const act = pendingAction;
          setPendingAction(null);
          if (!act) return;
          if (act.kind === "fee") await applySettingsPatch({ show_fixed_fee_to_patient: act.nextVal });
          else await applySettingsPatch({ concern_retention_days: act.days });
        }}
      />

      <Toast open={toast.open} message={toast.msg} tone={toast.tone} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
