"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, IndianRupee, Languages, UserPlus, XCircle } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface CareRequestRow {
  id: number;
  patient_id: number;
  patient_name: string;
  care_type: string;
  start_date: string;
  duration_text: string;
  duration_value?: number;
  duration_unit?: string;
  hours_per_day?: number | null;
  note: string;
  original_text?: string;
  original_lang?: string;
  translated_en?: string | null;
  translation_status?: string;
  input_method?: string;
  status: string;
  payment_status?: string;
  staff_type?: string;
  gender_preference?: string;
  start_time?: string;
  price_total?: number | null;
  price_total_paise?: number | null;
  price_per_day?: number | null;
  assigned_nurse_id?: number | null;
  assigned_nurse_name?: string | null;
  admin_message?: string | null;
  decline_reason?: string | null;
  created_at?: string | null;
}

const CARE_TYPE_LABELS: Record<string, string> = {
  CHECKUP_VISIT: "Checkup visit",
  FEW_HOURS: "Stay a few hours",
  FULL_DAY: "Full day care",
  BED_CARE: "Bed care",
  OTHER: "Other",
};

function getStatusTone(status: string): { label: string; tone: "neutral" | "info" | "warning" | "success" | "danger" } {
  switch (status) {
    case "sent":
    case "REQUESTED":
      return { label: "Sent", tone: "info" };
    case "admin_reviewing":
      return { label: "Reviewing", tone: "info" };
    case "price_offered":
      return { label: "Price offered", tone: "warning" };
    case "awaiting_payment":
      return { label: "Awaiting payment", tone: "warning" };
    case "paid":
      return { label: "Paid · Assign provider", tone: "success" };
    case "patient_agreed":
      return { label: "Patient agreed · Assign nurse", tone: "success" };
    case "confirmed":
    case "ASSIGNED":
      return { label: "Confirmed", tone: "success" };
    case "patient_declined":
      return { label: "Patient declined", tone: "danger" };
    case "admin_declined":
    case "NOT_AVAILABLE":
      return { label: "Declined", tone: "danger" };
    case "cancelled":
    case "CANCELLED":
      return { label: "Cancelled", tone: "neutral" };
    case "expired":
      return { label: "Expired", tone: "neutral" };
    default:
      return { label: status, tone: "neutral" };
  }
}

export default function AdminCareRequestsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [requests, setRequests] = useState<CareRequestRow[]>([]);
  const [nurses, setNurses] = useState<{ id: number; full_name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showOriginalMap, setShowOriginalMap] = useState<Record<number, boolean>>({});

  // Offer price modal
  const [priceTarget, setPriceTarget] = useState<CareRequestRow | null>(null);
  const [priceTotal, setPriceTotal] = useState("");
  const [pricePerDay, setPricePerDay] = useState("");
  const [priceMessage, setPriceMessage] = useState("");

  // Decline modal
  const [declineTarget, setDeclineTarget] = useState<CareRequestRow | null>(null);
  const [declineReason, setDeclineReason] = useState("");

  // Assign nurse modal (only after patient_agreed)
  const [assignTarget, setAssignTarget] = useState<CareRequestRow | null>(null);
  const [assignNurseId, setAssignNurseId] = useState("");
  const [assignMessage, setAssignMessage] = useState("");

  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadAll = useCallback(
    async (token: string) => {
      setLoading(true);
      try {
        const [reqRes, nRes] = await Promise.all([
          fetch(`${API_URL}/admin/care-requests`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        if (reqRes.status === 401 || reqRes.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (reqRes.ok) setRequests(await reqRes.json());
        if (nRes.ok) setNurses(await nRes.json());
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
    loadAll(sess.token);
  }, [loadAll, router]);

  async function handleOfferPrice() {
    if (!priceTarget || busy) return;
    const total = Number(priceTotal);
    if (!Number.isFinite(total) || total <= 0) {
      setToast({ open: true, msg: "Enter a valid total price.", tone: "error" });
      return;
    }
    const perDay = pricePerDay.trim() ? Number(pricePerDay) : null;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/care-requests/${priceTarget.id}/offer-price`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({
          price_total: Math.round(total),
          price_per_day: perDay && Number.isFinite(perDay) ? Math.round(perDay) : null,
          admin_message: priceMessage.trim() || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setToast({ open: true, msg: err.detail || "Could not send price.", tone: "error" });
        return;
      }
      setPriceTarget(null);
      setPriceTotal("");
      setPricePerDay("");
      setPriceMessage("");
      setToast({ open: true, msg: "Price sent to patient.", tone: "success" });
      await loadAll(sess.token);
    } finally {
      setBusy(false);
    }
  }

  async function handleDecline() {
    if (!declineTarget || busy) return;
    if (!declineReason.trim()) {
      setToast({ open: true, msg: "Please enter a decline reason.", tone: "error" });
      return;
    }
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/care-requests/${declineTarget.id}/decline`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ reason: declineReason.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setToast({ open: true, msg: err.detail || "Could not decline request.", tone: "error" });
        return;
      }
      setDeclineTarget(null);
      setDeclineReason("");
      setToast({ open: true, msg: "Request declined.", tone: "success" });
      await loadAll(sess.token);
    } finally {
      setBusy(false);
    }
  }

  async function handleAssign() {
    if (!assignTarget || busy || !assignNurseId) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/care-requests/${assignTarget.id}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({
          assigned_nurse_id: Number(assignNurseId),
          admin_message: assignMessage.trim() || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setToast({ open: true, msg: err.detail || "Could not assign care provider.", tone: "error" });
        return;
      }
      setAssignTarget(null);
      setAssignNurseId("");
      setAssignMessage("");
      setToast({ open: true, msg: "Care provider assigned and visit(s) scheduled.", tone: "success" });
      await loadAll(sess.token);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="Extra care requests"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-600">
            Review patient requests, send a price quote, and assign a care provider only after the patient agrees.
          </p>
        </div>

        {loading ? (
          <Card title="Loading Extra Care Requests">
            <Skeleton className="h-40 w-full" />
          </Card>
        ) : requests.length === 0 ? (
          <Card title="Extra care requests">
            <EmptyState
              title="No extra care requests"
              description="Patient requests for additional care will appear here."
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {requests.map((r) => {
              const st = getStatusTone(r.status);
              const hasTranslation = Boolean(
                r.translated_en &&
                  r.original_text &&
                  r.translated_en.trim() !== r.original_text.trim()
              );
              const showOriginal = Boolean(showOriginalMap[r.id]);
              const canSendPrice = r.status === "sent" || r.status === "admin_reviewing" || r.status === "REQUESTED";
              const canAssign = r.status === "patient_agreed" || r.status === "paid";
              const canDecline =
                r.status === "sent" ||
                r.status === "admin_reviewing" ||
                r.status === "price_offered" ||
                r.status === "REQUESTED";

              return (
                <Card
                  key={r.id}
                  title={`${r.patient_name} — ${CARE_TYPE_LABELS[r.care_type] || r.care_type}`}
                  subtitle={`Request #${r.id} · ${r.staff_type || "nursing"}${r.gender_preference ? ` · Pref: ${r.gender_preference}` : ""} · Start ${r.start_date} ${r.start_time || ""} · ${r.duration_text}`}
                  action={
                    <div className="flex items-center gap-1.5">
                      {r.payment_status && r.payment_status !== "none" ? (
                        <Badge tone={r.payment_status === "paid" ? "success" : "warning"}>
                          Pay: {r.payment_status}
                        </Badge>
                      ) : null}
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                  }
                >
                  <div className="space-y-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {showOriginal
                            ? `Original (${r.original_lang || "auto"})`
                            : hasTranslation
                              ? `Translated from ${r.original_lang || "patient language"}`
                              : "Patient note"}
                        </span>
                        {hasTranslation && (
                          <button
                            type="button"
                            onClick={() =>
                              setShowOriginalMap((prev) => ({ ...prev, [r.id]: !prev[r.id] }))
                            }
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#4520B8] hover:underline"
                          >
                            <Languages className="h-3.5 w-3.5" />
                            {showOriginal ? "Show translation" : "Show original"}
                          </button>
                        )}
                      </div>
                      <p className="whitespace-pre-wrap">
                        {showOriginal ? r.original_text || r.note : r.translated_en || r.note}
                      </p>
                    </div>

                    {r.price_total != null && (
                      <div className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
                        <span className="font-semibold text-slate-900">
                          Offered price: ₹{r.price_total.toLocaleString("en-IN")}
                        </span>
                        {r.price_per_day != null && (
                          <span className="text-slate-500">
                            (₹{r.price_per_day.toLocaleString("en-IN")}/day)
                          </span>
                        )}
                      </div>
                    )}

                    {r.assigned_nurse_name && (
                      <div className="flex items-center gap-2 text-sm font-medium text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" />
                        Assigned care provider: {r.assigned_nurse_name}
                      </div>
                    )}

                    {(r.decline_reason || r.admin_message) && (
                      <p className="text-xs text-slate-500">Note: {r.decline_reason || r.admin_message}</p>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      {canSendPrice && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setPriceTarget(r);
                            setPriceTotal("");
                            setPricePerDay("");
                            setPriceMessage("");
                          }}
                        >
                          <IndianRupee className="h-4 w-4" />
                          Send price
                        </Button>
                      )}
                      {canAssign && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setAssignTarget(r);
                            setAssignNurseId(nurses[0] ? String(nurses[0].id) : "");
                            setAssignMessage("");
                          }}
                        >
                          <UserPlus className="h-4 w-4" />
                          Assign care provider
                        </Button>
                      )}
                      {canDecline && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setDeclineTarget(r);
                            setDeclineReason("");
                          }}
                        >
                          <XCircle className="h-4 w-4" />
                          Decline request
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Send Price Modal */}
      <Modal
        open={Boolean(priceTarget)}
        onClose={() => setPriceTarget(null)}
        title={`Send Price — Request #${priceTarget?.id ?? ""}`}
      >
        <div className="space-y-4">
          <Input
            label="Total amount (₹)"
            type="number"
            value={priceTotal}
            onChange={(e) => setPriceTotal(e.target.value)}
            placeholder="e.g. 5400"
          />
          <Input
            label="Per-day amount (₹, optional for multi-day)"
            type="number"
            value={pricePerDay}
            onChange={(e) => setPricePerDay(e.target.value)}
            placeholder="e.g. 1800"
          />
          <Textarea
            label="Message to patient (optional)"
            value={priceMessage}
            onChange={(e) => setPriceMessage(e.target.value)}
            placeholder="e.g. Includes 8 hours/day bedside care."
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPriceTarget(null)}>
              Cancel
            </Button>
            <Button onClick={handleOfferPrice} disabled={busy}>
              Send price
            </Button>
          </div>
        </div>
      </Modal>

      {/* Decline Modal */}
      <Modal
        open={Boolean(declineTarget)}
        onClose={() => setDeclineTarget(null)}
        title={`Decline Request #${declineTarget?.id ?? ""}`}
      >
        <div className="space-y-4">
          <Textarea
            label="Reason for declining"
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            placeholder="Explain why this request cannot be fulfilled..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeclineTarget(null)}>
              Cancel
            </Button>
            <Button onClick={handleDecline} disabled={busy}>
              Decline request
            </Button>
          </div>
        </div>
      </Modal>

      {/* Assign Care Provider Modal */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={`Assign Care Provider — Request #${assignTarget?.id ?? ""}`}
      >
        <div className="space-y-4">
          <Select
            label="Care provider (Nurse)"
            value={assignNurseId}
            onChange={(e) => setAssignNurseId(e.target.value)}
            options={nurses.map((n) => ({ value: String(n.id), label: n.full_name }))}
          />
          <Textarea
            label="Confirmation note (optional)"
            value={assignMessage}
            onChange={(e) => setAssignMessage(e.target.value)}
            placeholder="Optional note for patient and nurse..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAssignTarget(null)}>
              Cancel
            </Button>
            <Button onClick={handleAssign} disabled={busy || !assignNurseId}>
              Confirm & assign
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
