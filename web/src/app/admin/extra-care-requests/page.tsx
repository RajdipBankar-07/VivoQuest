"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Settings, UserCheck } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Button, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface BroadcastOfferItem {
  id: number;
  staff_id: number;
  staff_name: string;
  status: string;
  staff_amount_paise: number;
  notified_at: string | null;
  seen_at: string | null;
  responded_at: string | null;
  decline_reason: string;
}

interface ExtraCareMatchingRow {
  id: number;
  patient_id: number;
  patient_name: string;
  staff_type: string;
  care_type: string;
  gender_preference: string;
  start_date: string;
  start_time: string;
  duration_text: string;
  status: string;
  patient_price_paise: number;
  platform_fee_percent: number | null;
  platform_fee_paise: number | null;
  staff_amount_paise: number;
  matched_staff_name: string | null;
  gateway_refund_id: string;
  matching_deadline_at: string | null;
  notified_count: number;
  seen_count: number;
  accepted_by_name: string | null;
  accepted_at: string | null;
  reminder_count: number;
  offers: BroadcastOfferItem[];
}

interface StaffOption {
  id: number;
  full_name: string;
  staff_type?: string;
  id_verification_status?: string;
}

function fmtRupees(paise: number | null | undefined): string {
  if (paise == null) return "—";
  return `₹${(paise / 100).toFixed(2)}`;
}

function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

function statusVariant(st: string): "success" | "warning" | "danger" | "neutral" {
  if (st === "confirmed" || st === "ASSIGNED" || st === "accepted") return "success";
  if (st === "matching" || st === "open") return "warning";
  if (st === "unmatched" || st === "refunded" || st === "declined" || st === "expired") return "danger";
  return "neutral";
}

export default function AdminExtraCareMatchingPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [items, setItems] = useState<ExtraCareMatchingRow[]>([]);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  // Broadcast settings
  const [deadlineHours, setDeadlineHours] = useState("20");
  const [reminderMins, setReminderMins] = useState("120");
  const [maxReminders, setMaxReminders] = useState("2");
  const [serviceAreasText, setServiceAreasText] = useState("Mumbai");
  const [savingCfg, setSavingCfg] = useState(false);

  // Manual assign selector
  const [assignReqId, setAssignReqId] = useState<number | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState<string>("");

  const load = useCallback(async (token: string, filterVal: string) => {
    setLoading(true);
    setError("");
    try {
      const url = filterVal
        ? `${API_URL}/admin/extra-care-requests?status_filter=${encodeURIComponent(filterVal)}`
        : `${API_URL}/admin/extra-care-requests`;
      const [reqRes, cfgRes, nurseRes] = await Promise.all([
        fetch(url, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/extra-care-matching-config`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (reqRes.status === 401 || reqRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (reqRes.ok) {
        const reqData = await reqRes.json();
        setItems(Array.isArray(reqData) ? reqData : (reqData?.items || []));
      }
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        setDeadlineHours(String(cfg.matching_deadline_hours ?? 20));
        setReminderMins(String(cfg.reminder_after_minutes ?? 120));
        setMaxReminders(String(cfg.max_reminders ?? 2));
        setServiceAreasText(Array.isArray(cfg.service_areas) ? cfg.service_areas.join(", ") : "Mumbai");
      }
      if (nurseRes.ok) {
        const nd = await nurseRes.json();
        setStaffList(Array.isArray(nd) ? nd : nd.items || []);
      }
    } catch {
      setError("Failed to load extra care matching queue.");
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
    load(sess.token, statusFilter);
  }, [load, router, statusFilter]);

  async function saveConfig() {
    const sess = getAdminSession();
    if (!sess) return;
    const dl = Number(deadlineHours);
    if (!Number.isFinite(dl) || dl < 1 || dl >= 24) {
      setError("Matching deadline hours must be between 1 and 23 (under 24 hours).");
      return;
    }
    setSavingCfg(true);
    setError("");
    setMsg("");
    try {
      const areas = serviceAreasText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch(`${API_URL}/admin/extra-care-matching-config`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({
          matching_deadline_hours: dl,
          reminder_after_minutes: Number(reminderMins),
          max_reminders: Number(maxReminders),
          service_areas: areas.length ? areas : ["Mumbai"],
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.detail || "Could not save matching settings.");
      } else {
        setMsg("Broadcast matching settings saved.");
      }
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleRetry(requestId: number) {
    const sess = getAdminSession();
    if (!sess) return;
    setBusyId(requestId);
    setError("");
    setMsg("");
    try {
      const res = await fetch(`${API_URL}/admin/extra-care-requests/${requestId}/retry-matching`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.detail || "Could not retry matching.");
      } else {
        setMsg(`Broadcast retried for Request #${requestId}.`);
        await load(sess.token, statusFilter);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleManualAssign(requestId: number) {
    const sess = getAdminSession();
    if (!sess || !selectedStaffId) return;
    setBusyId(requestId);
    setError("");
    setMsg("");
    try {
      const res = await fetch(`${API_URL}/admin/care-requests/${requestId}/assign`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ assigned_nurse_id: Number(selectedStaffId) }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.detail || "Could not assign staff.");
      } else {
        setAssignReqId(null);
        setSelectedStaffId("");
        setMsg(`Request #${requestId} manually assigned.`);
        await load(sess.token, statusFilter);
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AppShell role="admin" title="Extra Care Broadcast Matching" userName={userName} onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="MONITOR"
        title="Auto-matching"
        subtitle="Broadcast matching settings and live extra-care offer queue"
      />
      <div className="space-y-6">
        {error ? (
          <ErrorState
            message={error}
            onRetry={() => {
              const sess = getAdminSession();
              if (sess) load(sess.token, statusFilter);
            }}
          />
        ) : null}
        {msg ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{msg}</div>
        ) : null}

        {/* Settings Box */}
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Settings className="h-4 w-4 text-indigo-600" />
            Broadcast Matching Settings
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
            <label className="block text-xs font-medium text-slate-600">
              Matching deadline (hrs, &lt; 24)
              <input
                type="number"
                min={1}
                max={23}
                value={deadlineHours}
                onChange={(e) => setDeadlineHours(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Reminder after (minutes)
              <input
                type="number"
                min={1}
                max={720}
                value={reminderMins}
                onChange={(e) => setReminderMins(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Max reminders (0-2)
              <input
                type="number"
                min={0}
                max={2}
                value={maxReminders}
                onChange={(e) => setMaxReminders(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Service areas (comma-separated)
              <input
                type="text"
                value={serviceAreasText}
                onChange={(e) => setServiceAreasText(e.target.value)}
                placeholder="Mumbai, Thane"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <div className="flex items-end">
              <Button onClick={saveConfig} disabled={savingCfg}>
                {savingCfg ? "Saving..." : "Save Settings"}
              </Button>
            </div>
          </div>
        </Card>

        {/* Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { key: "", label: "All Paid / Matching" },
            { key: "matching", label: "Matching" },
            { key: "unmatched", label: "Unmatched" },
            { key: "confirmed", label: "Confirmed" },
            { key: "refunded", label: "Refunded" },
          ].map((tab) => (
            <button
              key={tab.key || "all"}
              onClick={() => setStatusFilter(tab.key)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                statusFilter === tab.key
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Requests List */}
        {loading ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-500">
            No extra care requests in this view.
          </Card>
        ) : (
          <div className="space-y-4">
            {items.map((r) => (
              <Card key={r.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-slate-900">
                        Request #{r.id} · {r.patient_name}
                      </span>
                      <Badge tone={statusVariant(r.status)}>{r.status}</Badge>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {r.staff_type}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600">
                      {r.care_type} · {r.start_date} {r.start_time} · {r.duration_text}
                      {r.gender_preference ? ` · Pref: ${r.gender_preference}` : ""}
                    </p>
                    <p className="text-xs text-slate-600">
                      Patient price: <strong>{fmtRupees(r.patient_price_paise)}</strong> · Platform fee:{" "}
                      <strong>
                        {r.platform_fee_percent != null
                          ? `${r.platform_fee_percent}% (${fmtRupees(r.platform_fee_paise)})`
                          : "Not set"}
                      </strong>{" "}
                      · Staff amount: <strong>{fmtRupees(r.staff_amount_paise)}</strong>
                    </p>
                    <p className="text-xs text-slate-600">
                      Notified: <strong>{r.notified_count}</strong> · Seen: <strong>{r.seen_count}</strong> · Reminders sent: <strong>{r.reminder_count}/2</strong>
                    </p>
                    {r.accepted_by_name ? (
                      <p className="text-xs font-semibold text-emerald-700">
                        Accepted by {r.accepted_by_name} {r.accepted_at ? `at ${fmtDateTime(r.accepted_at)}` : ""}
                      </p>
                    ) : null}
                    {r.gateway_refund_id ? (
                      <p className="text-xs font-semibold text-red-700">
                        Refund ID: {r.gateway_refund_id}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(r.status === "unmatched" || r.status === "paid" || r.status === "matching") && (
                      <>
                        <Button
                          variant="secondary"
                          disabled={busyId === r.id}
                          onClick={() => handleRetry(r.id)}
                        >
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                          Retry matching
                        </Button>
                        <Button
                          disabled={busyId === r.id}
                          onClick={() => setAssignReqId(assignReqId === r.id ? null : r.id)}
                        >
                          <UserCheck className="mr-1.5 h-3.5 w-3.5" />
                          Assign manually
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {assignReqId === r.id ? (
                  <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3">
                    <select
                      value={selectedStaffId}
                      onChange={(e) => setSelectedStaffId(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    >
                      <option value="">Select staff...</option>
                      {staffList
                        .filter((s) => !s.staff_type || s.staff_type === r.staff_type)
                        .map((s) => (
                          <option key={s.id} value={String(s.id)}>
                            {s.full_name} ({s.staff_type || "nursing"} · {s.id_verification_status || "UNVERIFIED"})
                          </option>
                        ))}
                    </select>
                    <Button
                      disabled={!selectedStaffId || busyId === r.id}
                      onClick={() => handleManualAssign(r.id)}
                    >
                      Confirm Assign
                    </Button>
                  </div>
                ) : null}

                {/* Broadcast Offer List */}
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Broadcast Offers ({r.offers.length})
                  </p>
                  {r.offers.length === 0 ? (
                    <p className="text-xs text-slate-400">No eligible staff notified yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {r.offers.map((o) => (
                        <div
                          key={o.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2 text-xs"
                        >
                          <span>
                            {o.staff_name} · {fmtRupees(o.staff_amount_paise)} · Notified {fmtDateTime(o.notified_at)}
                            {o.seen_at ? ` · Seen ${fmtDateTime(o.seen_at)}` : ""}
                          </span>
                          <div className="flex items-center gap-2">
                            {o.decline_reason ? (
                              <span className="text-slate-500">({o.decline_reason})</span>
                            ) : null}
                            <Badge tone={statusVariant(o.status)}>{o.status}</Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
