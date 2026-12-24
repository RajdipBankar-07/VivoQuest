"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, UserPlus } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface HistoryRow {
  id: number;
  visit_id: number;
  from_nurse: number | null;
  to_nurse: number | null;
  reason: string;
  at: string;
}

interface VisitRow {
  id: number;
  patient_id: number;
  patient_name: string;
  nurse_id: number | null;
  nurse_name: string;
  visit_date: string;
  visit_time: string;
  status: string;
  cover_needed?: boolean;
}

export default function AdminCoversPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [needsNurse, setNeedsNurse] = useState<VisitRow[]>([]);
  const [covered, setCovered] = useState<HistoryRow[]>([]);
  const [manual, setManual] = useState<HistoryRow[]>([]);
  const [nurses, setNurses] = useState<{ id: number; full_name: string }[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [overrideVisit, setOverrideVisit] = useState<VisitRow | null>(null);
  const [overrideNurseId, setOverrideNurseId] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadAll = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [repRes, nRes, vRes] = await Promise.all([
        fetch(`${API_URL}/admin/replacements`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/visits`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (repRes.status === 401 || repRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (repRes.ok) {
        const d = await repRes.json();
        setNeedsNurse(d.needs_nurse || []);
        setCovered(d.covered || []);
        setManual(d.manually_reassigned || []);
      }
      if (nRes.ok) setNurses(await nRes.json());
      if (vRes.ok) setVisits(await vRes.json());
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const session = getAdminSession();
    if (!session) {
      router.replace("/login");
      return;
    }
    setUserName(session.name);
    loadAll(session.token);
  }, [loadAll, router]);

  const nurseMap = useMemo(() => {
    const m: Record<number, string> = {};
    for (const n of nurses) m[n.id] = n.full_name;
    return m;
  }, [nurses]);

  const visitMap = useMemo(() => {
    const m: Record<number, VisitRow> = {};
    for (const v of visits) m[v.id] = v;
    return m;
  }, [visits]);

  async function handleOverrideAssign() {
    if (!overrideVisit || !overrideNurseId || busy) return;
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/visits/${overrideVisit.id}/assign-nurse`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ nurse_id: Number(overrideNurseId), reason: "Admin cover override" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = typeof data?.detail === "object" ? data.detail.message : data?.detail;
        setToast({ open: true, msg: msg || "Could not override cover.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Visit #${overrideVisit.id} reassigned.`, tone: "success" });
      setOverrideVisit(null);
      await loadAll(session.token);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell role="admin" userName={userName} title="Cover Requests & Assignments" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="MONITOR"
        title="Cover requests"
        subtitle="Visits needing nurse cover and accepted single-visit covers"
        action={
          <Button variant="secondary" onClick={() => router.push("/admin/visits?day_tab=needs_attention")}>
            Open Discharge Visits
          </Button>
        }
      />
      <div className="space-y-6">
        <Card title="Visits Needing Cover or Nurse">
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : needsNurse.length === 0 ? (
            <EmptyState
              icon={<RefreshCw className="h-6 w-6 text-[#4520B8]" />}
              title="No pending cover visits"
              description="Visits marked cover needed appear here so admin can override or assign."
            />
          ) : (
            <div className="space-y-3">
              {needsNurse.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] p-3.5"
                >
                  <div>
                    <div className="text-sm font-bold text-[#17143A]">
                      Visit #{v.id} · {v.patient_name} ({v.visit_date} {v.visit_time})
                    </div>
                    <div className="text-xs text-[#667085]">
                      Current nurse: {v.nurse_name || "Unassigned"}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      setOverrideVisit(v);
                      setOverrideNurseId(nurses[0] ? String(nurses[0].id) : "");
                    }}
                  >
                    <UserPlus className="h-4 w-4 mr-1" />
                    Override / Assign single visit
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Accepted Covers (Single Visit)">
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : covered.length === 0 ? (
            <p className="text-sm text-slate-500">No accepted covers recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {covered.map((c) => {
                const v = visitMap[c.visit_id];
                return (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone="success">COVERED</Badge>
                        <span className="text-sm font-bold text-slate-900">
                          Visit #{c.visit_id} {v ? `· ${v.patient_name} (${v.visit_date} ${v.visit_time})` : ""}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        {c.from_nurse ? nurseMap[c.from_nurse] || `Nurse #${c.from_nurse}` : "—"} →{" "}
                        {c.to_nurse ? nurseMap[c.to_nurse] || `Nurse #${c.to_nurse}` : "—"} · {c.reason}
                      </div>
                    </div>
                    {v ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setOverrideVisit(v);
                          setOverrideNurseId(nurses[0] ? String(nurses[0].id) : "");
                        }}
                      >
                        Override
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {manual.length > 0 ? (
          <Card title="Admin Single-Visit Overrides">
            <div className="space-y-2">
              {manual.map((m) => (
                <div key={m.id} className="rounded-lg border border-slate-200 p-3 text-xs text-slate-700">
                  Visit #{m.visit_id}: {m.from_nurse ? nurseMap[m.from_nurse] || `#${m.from_nurse}` : "—"} →{" "}
                  {m.to_nurse ? nurseMap[m.to_nurse] || `#${m.to_nurse}` : "—"} ({m.reason})
                </div>
              ))}
            </div>
          </Card>
        ) : null}
      </div>

      <Modal
        open={overrideVisit !== null}
        onClose={() => !busy && setOverrideVisit(null)}
        title={overrideVisit ? `Assign / Override Visit #${overrideVisit.id}` : "Override"}
      >
        <div className="space-y-3">
          <Select
            label="Select Nurse"
            value={overrideNurseId}
            onChange={(e) => setOverrideNurseId(e.target.value)}
            options={nurses.map((n) => ({ value: String(n.id), label: n.full_name }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => setOverrideVisit(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !overrideNurseId} onClick={handleOverrideAssign}>
              {busy ? "Assigning..." : "Assign for this visit only"}
            </Button>
          </div>
        </div>
      </Modal>

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
