"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Button, Card, Skeleton, Toast } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

export default function AdminSettingsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [showFixedFee, setShowFixedFee] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadSettings = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/settings`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setShowFixedFee(Boolean(data.show_fixed_fee_to_patient));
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
    loadSettings(sess.token);
  }, [loadSettings, router]);

  async function handleToggle(nextVal: boolean) {
    if (saving) return;
    const sess = getAdminSession();
    if (!sess) return;
    setSaving(true);
    setShowFixedFee(nextVal);
    try {
      const res = await fetch(`${API_URL}/admin/settings`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ show_fixed_fee_to_patient: nextVal }),
      });
      if (!res.ok) {
        setShowFixedFee(!nextVal);
        setToast({ open: true, msg: "Could not update setting.", tone: "error" });
        return;
      }
      const data = await res.json();
      setShowFixedFee(Boolean(data.show_fixed_fee_to_patient));
      setToast({ open: true, msg: "Setting saved.", tone: "success" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell
      title="Admin Settings"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="max-w-2xl space-y-6">
        <Card title="Patient Charges Visibility" subtitle="Control what appears on the patient charges statement">
          {loading ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  Show fixed visit fee to patients
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  Default off. When enabled, patients also see the per-visit fee alongside approved extra items.
                </div>
              </div>
              <Button
                size="sm"
                variant={showFixedFee ? "primary" : "secondary"}
                disabled={saving}
                loading={saving}
                onClick={() => handleToggle(!showFixedFee)}
              >
                {showFixedFee ? "ON" : "OFF"}
              </Button>
            </div>
          )}
        </Card>
      </div>

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
