"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, HelpCircle, Pencil, Plus, Trash2, X } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Button, Card, Column, ConfirmDialog, Input, PageHeader, Select, Skeleton, Table, Toast } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { formatInrFromPaise, validateRupeeAmount } from "@/lib/formatters";

interface RateCardRow {
  id: number;
  staff_type: "nursing" | "non_nursing";
  day_hourly_rate_paise: number;
  night_hourly_rate_paise: number;
  night_start_hour: number;
  night_end_hour: number;
  minimum_hours: number;
  full_day_rate_paise: number | null;
  flat_24h_rate_paise: number | null;
  night_shift_rate_paise: number | null;
  currency: string;
  is_active: boolean;
  effective_from: string | null;
  note: string;
}

const STAFF_META: Record<
  "nursing" | "non_nursing",
  { title: string; subtitle: string; badge: string; accent: string; softBg: string; border: string }
> = {
  nursing: {
    title: "Nursing Staff",
    subtitle: "Vitals, injections, IV, post-op & clinical care",
    badge: "Clinical",
    accent: "text-[#4520B8]",
    softBg: "bg-[#F5F2FC]",
    border: "border-[#DDD6FE]",
  },
  non_nursing: {
    title: "Non-nursing Staff",
    subtitle: "Bathing, feeding, mobility & home care attendants",
    badge: "Attendant",
    accent: "text-[#0F766E]",
    softBg: "bg-[#F0FDFA]",
    border: "border-[#B2E4DC]",
  },
};

export default function AdminRateCardsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [current, setCurrent] = useState<{ nursing: RateCardRow | null; non_nursing: RateCardRow | null }>({
    nursing: null,
    non_nursing: null,
  });
  const [history, setHistory] = useState<RateCardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [staffType, setStaffType] = useState<"nursing" | "non_nursing">("nursing");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [hourlyRs, setHourlyRs] = useState("");
  const [fullDayRs, setFullDayRs] = useState("");
  const [nightShiftRs, setNightShiftRs] = useState("");
  const [flat24hRs, setFlat24hRs] = useState("");
  const [note, setNote] = useState("");

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RateCardRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);

  // Per-visit Care Case rates by city & service type
  const [visitCity, setVisitCity] = useState("Mumbai");
  const [visitServiceType, setVisitServiceType] = useState<"nursing" | "non_nursing">("nursing");
  const [visitRateRs, setVisitRateRs] = useState("");
  const [visitEffDate, setVisitEffDate] = useState("");
  const [visitNote, setVisitNote] = useState("");
  const [visitHistory, setVisitHistory] = useState<Array<{
    id: number;
    city: string;
    service_type: string;
    per_visit_rate_paise: number;
    effective_from: string | null;
    note: string;
  }>>([]);
  const [confirmVisitRateOpen, setConfirmVisitRateOpen] = useState(false);

  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  useEffect(() => {
    if (!toast.open) return;
    const t = window.setTimeout(() => setToast((prev) => ({ ...prev, open: false })), 3200);
    return () => window.clearTimeout(t);
  }, [toast.open, toast.msg]);

  const populateFromCard = useCallback((card: RateCardRow | null, st: "nursing" | "non_nursing") => {
    setStaffType(st);
    if (card) {
      setEditingId(card.id);
      setHourlyRs(String(Math.round(card.day_hourly_rate_paise / 100)));
      setFullDayRs(card.full_day_rate_paise ? String(Math.round(card.full_day_rate_paise / 100)) : "");
      setNightShiftRs(card.night_shift_rate_paise ? String(Math.round(card.night_shift_rate_paise / 100)) : "");
      setFlat24hRs(card.flat_24h_rate_paise ? String(Math.round(card.flat_24h_rate_paise / 100)) : "");
      setNote(card.note || "");
    } else {
      setEditingId(null);
      setHourlyRs("");
      setFullDayRs("");
      setNightShiftRs("");
      setFlat24hRs("");
      setNote("");
    }
  }, []);

  const load = useCallback(async (token: string, selectScope?: "nursing" | "non_nursing") => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/extra-care/rate-cards`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) {
        const d = await res.json();
        const nextCur = d.current || { nursing: null, non_nursing: null };
        setCurrent(nextCur);
        setHistory(d.history || []);
        const targetScope = selectScope || staffType;
        populateFromCard(nextCur[targetScope], targetScope);
      }
      const vrRes = await fetch(`${API_URL}/admin/visit-rate-cards`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (vrRes.ok) {
        const vrd = await vrRes.json();
        setVisitHistory(vrd.history || []);
      }
    } finally {
      setLoading(false);
    }
  }, [router, populateFromCard, staffType]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    load(sess.token, "nursing");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSelectScope(st: "nursing" | "non_nursing") {
    populateFromCard(current[st], st);
  }

  function handleRequestSubmit(e: FormEvent) {
    e.preventDefault();
    const hErr = validateRupeeAmount(hourlyRs);
    const fdErr = validateRupeeAmount(fullDayRs);
    const nsErr = validateRupeeAmount(nightShiftRs);
    const fErr = validateRupeeAmount(flat24hRs);
    if (hErr || fdErr || nsErr || fErr) {
      setToast({ open: true, msg: hErr || fdErr || nsErr || fErr || "Please enter all 4 rate amounts.", tone: "error" });
      return;
    }
    setConfirmOpen(true);
  }

  async function handleSubmit() {
    const sess = getAdminSession();
    if (!sess || saving) return;
    const hourlyPaise = Math.round(Number(hourlyRs) * 100);
    const fullDayPaise = Math.round(Number(fullDayRs) * 100);
    const nightShiftPaise = Math.round(Number(nightShiftRs) * 100);
    const flatPaise = Math.round(Number(flat24hRs) * 100);
    setSaving(true);
    try {
      const url = editingId
        ? `${API_URL}/admin/extra-care/rate-cards/${editingId}`
        : `${API_URL}/admin/extra-care/rate-cards`;
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          staff_type: staffType,
          day_hourly_rate_paise: hourlyPaise,
          night_hourly_rate_paise: hourlyPaise,
          night_start_hour: 22,
          night_end_hour: 6,
          minimum_hours: 2,
          full_day_rate_paise: fullDayPaise,
          flat_24h_rate_paise: flatPaise,
          night_shift_rate_paise: nightShiftPaise,
          note: note.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setToast({ open: true, msg: err.detail || "Could not save rate card.", tone: "error" });
        return;
      }
      setToast({
        open: true,
        msg: editingId ? `Updated ${STAFF_META[staffType].title} rate card.` : `Saved ${STAFF_META[staffType].title} rate card.`,
        tone: "success",
      });
      await load(sess.token, staffType);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCard() {
    const sess = getAdminSession();
    if (!sess || !deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`${API_URL}/admin/extra-care/rate-cards/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setToast({ open: true, msg: err.detail || "Could not delete rate card.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Deleted ${STAFF_META[deleteTarget.staff_type].title} rate card.`, tone: "success" });
      await load(sess.token, staffType);
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  const activeMeta = STAFF_META[staffType];
  const activeCard = current[staffType];

  const cols: Column<RateCardRow>[] = [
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
      key: "rates",
      header: "4 Shift Rates",
      render: (r) => (
        <div className="text-xs text-slate-800 space-y-0.5 tabular-nums">
          <div>
            Hourly: <strong>₹{(r.day_hourly_rate_paise / 100).toFixed(0)}/hr</strong> · Full Day:{" "}
            <strong>{r.full_day_rate_paise ? `₹${(r.full_day_rate_paise / 100).toFixed(0)}` : "—"}</strong>
          </div>
          <div>
            Night: <strong>{r.night_shift_rate_paise ? `₹${(r.night_shift_rate_paise / 100).toFixed(0)}` : "—"}</strong> · 24-Hour:{" "}
            <strong>{r.flat_24h_rate_paise ? `₹${(r.flat_24h_rate_paise / 100).toFixed(0)}` : "—"}</strong>
          </div>
          {r.note ? <div className="text-[#5B5478]">Note: {r.note}</div> : null}
        </div>
      ),
    },
    {
      key: "effective_from",
      header: "Updated",
      render: (r) => (
        <span className="text-xs text-slate-600">
          {r.effective_from ? new Date(r.effective_from).toLocaleString() : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (r) => (
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" size="sm" className="!flex-row items-center gap-1.5 whitespace-nowrap" onClick={() => populateFromCard(r, r.staff_type)}>
            <Pencil className="h-3.5 w-3.5 shrink-0" />
            <span>Edit</span>
          </Button>
          <Button type="button" variant="danger" size="sm" className="!flex-row items-center gap-1.5 whitespace-nowrap" onClick={() => setDeleteTarget(r)}>
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span>Delete</span>
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell title="Extra Care Rate Cards" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="COMMERCE AND INSIGHTS"
        title="Rate cards"
        subtitle="Configure the 4 shift rates (Hourly, Full Day, Night, 24-Hour) shown in the Patient & Family App"
        action={
          <Button type="button" variant="secondary" className="!flex-row items-center gap-1.5 whitespace-nowrap" onClick={() => setHowItWorksOpen(true)}>
            <HelpCircle className="h-4 w-4 shrink-0" />
            <span>How it works</span>
          </Button>
        }
      />
      <div className="space-y-6">
        {(!current.nursing || !current.non_nursing) && !loading && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <div className="font-bold">Unconfigured staff types show &ldquo;Not available right now&rdquo;</div>
              <div className="text-xs mt-0.5">
                {!current.nursing ? "Nursing rate card not set. " : ""}
                {!current.non_nursing ? "Non-nursing rate card not set." : ""}
              </div>
            </div>
          </div>
        )}

        {/* Top Selector Cards — Refund Policy style */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(["nursing", "non_nursing"] as const).map((st) => {
            const m = STAFF_META[st];
            const card = current[st];
            const isSelected = staffType === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => handleSelectScope(st)}
                className={`text-left rounded-2xl border p-5 transition-all cursor-pointer ${
                  isSelected
                    ? "border-[#5B33D6] bg-[#F5F2FC] shadow-sm"
                    : "border-[#E8E3F7] bg-white hover:border-[#C4B5FD]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-extrabold tracking-tight text-[#17143A]">{m.title}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      card ? "bg-[#E6F6EC] text-[#14693A]" : "bg-[#FEF3C7] text-[#92400E]"
                    }`}
                  >
                    {card ? "Active" : "Not set"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#5B5478]">{m.subtitle}</p>
                {card ? (
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold tabular-nums text-[#3F1FA8]">
                    <span className="rounded-lg bg-white/90 border border-[#E8E3F7] px-2.5 py-1">Hr ₹{Math.round(card.day_hourly_rate_paise / 100)}</span>
                    <span className="rounded-lg bg-white/90 border border-[#E8E3F7] px-2.5 py-1">Day ₹{card.full_day_rate_paise ? Math.round(card.full_day_rate_paise / 100).toLocaleString("en-IN") : "—"}</span>
                    <span className="rounded-lg bg-white/90 border border-[#E8E3F7] px-2.5 py-1">Night ₹{card.night_shift_rate_paise ? Math.round(card.night_shift_rate_paise / 100).toLocaleString("en-IN") : "—"}</span>
                    <span className="rounded-lg bg-white/90 border border-[#E8E3F7] px-2.5 py-1">24h ₹{card.flat_24h_rate_paise ? Math.round(card.flat_24h_rate_paise / 100).toLocaleString("en-IN") : "—"}</span>
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Focused 4-Card Editor — Refund Policy style */}
        <Card
          title={`${activeMeta.title} Rate Card`}
          subtitle="Where it appears: Patient & Family App → Need Extra Care (4-shift pricing & live total)"
          action={
            <div className="flex items-center gap-2">
              {activeCard && (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  className="!flex-row items-center gap-1.5 whitespace-nowrap"
                  onClick={() => setDeleteTarget(activeCard)}
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Delete</span>
                </Button>
              )}
              {editingId && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="!flex-row items-center gap-1.5 whitespace-nowrap"
                  onClick={() => populateFromCard(null, staffType)}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>New Card</span>
                </Button>
              )}
            </div>
          }
        >
          {loading ? (
            <Skeleton className="h-36 w-full" />
          ) : (
            <form onSubmit={handleRequestSubmit} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className={`rounded-2xl border ${activeMeta.border} ${activeMeta.softBg} p-4 space-y-2`}>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#5B5478]">1. Per Hour (₹/hr)</div>
                  <Input
                    label=""
                    type="number"
                    value={hourlyRs}
                    onChange={(e) => setHourlyRs(e.target.value)}
                    placeholder="e.g. 150"
                    required
                  />
                </div>
                <div className={`rounded-2xl border ${activeMeta.border} ${activeMeta.softBg} p-4 space-y-2`}>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#5B5478]">2. Full Day (₹)</div>
                  <Input
                    label=""
                    type="number"
                    value={fullDayRs}
                    onChange={(e) => setFullDayRs(e.target.value)}
                    placeholder="e.g. 2000"
                    required
                  />
                </div>
                <div className={`rounded-2xl border ${activeMeta.border} ${activeMeta.softBg} p-4 space-y-2`}>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#5B5478]">3. Night Shift (₹)</div>
                  <Input
                    label=""
                    type="number"
                    value={nightShiftRs}
                    onChange={(e) => setNightShiftRs(e.target.value)}
                    placeholder="e.g. 2800"
                    required
                  />
                </div>
                <div className={`rounded-2xl border ${activeMeta.border} ${activeMeta.softBg} p-4 space-y-2`}>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#5B5478]">4. 24-Hour Shift (₹)</div>
                  <Input
                    label=""
                    type="number"
                    value={flat24hRs}
                    onChange={(e) => setFlat24hRs(e.target.value)}
                    placeholder="e.g. 5000"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B5478]">
                    Note (Shown in Patient &amp; Family App)
                  </label>
                  <span className="text-[11px] font-medium text-[#7C739A]">{note.length} characters</span>
                </div>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note shown below the 4 rate cards in the Patient & Family mobile app..."
                  className="w-full rounded-xl border border-[#DDD6FE] bg-[#FAF9FE] px-3.5 py-2.5 text-sm text-[#1E1540] focus:border-[#5B33D6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B33D6]/15 resize-y"
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button type="submit" variant="primary" loading={saving} className="!flex-row items-center gap-1.5 whitespace-nowrap">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{editingId ? `Update ${activeMeta.title} Rates` : `Save ${activeMeta.title} Rates`}</span>
                </Button>
              </div>
            </form>
          )}
        </Card>

        <Card title="Rate Card History" subtitle="Edit or delete any saved Nursing or Non-nursing rate card">
          {loading ? <Skeleton className="h-24 w-full" /> : <Table columns={cols} rows={history} rowKey={(r) => r.id} />}
        </Card>

        <Card
          title="Per-Visit Care Case Rates (by City & Service Type)"
          subtitle="Used when building Care Cases; frozen when the payment link is sent"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const err = validateRupeeAmount(visitRateRs);
              if (err) {
                setToast({ open: true, msg: err, tone: "error" });
                return;
              }
              setConfirmVisitRateOpen(true);
            }}
            className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end mb-4"
          >
            <Select
              label="City"
              value={visitCity}
              onChange={(e) => setVisitCity(e.target.value)}
              options={[
                { value: "Mumbai", label: "Mumbai" },
                { value: "Pune", label: "Pune" },
                { value: "Nagpur", label: "Nagpur" },
                { value: "Thane", label: "Thane" },
              ]}
            />
            <Select
              label="Service Type"
              value={visitServiceType}
              onChange={(e) => setVisitServiceType(e.target.value as "nursing" | "non_nursing")}
              options={[
                { value: "nursing", label: "Nursing" },
                { value: "non_nursing", label: "Non-nursing" },
              ]}
            />
            <Input label="Per-Visit Rate (Rs)" type="number" value={visitRateRs} onChange={(e) => setVisitRateRs(e.target.value)} required />
            <Input label="Start Date" type="date" value={visitEffDate} onChange={(e) => setVisitEffDate(e.target.value)} />
            <Input label="Note" value={visitNote} onChange={(e) => setVisitNote(e.target.value)} placeholder="Reason / note" />
            <div className="md:col-span-5 flex justify-end">
              <Button type="submit" variant="primary" className="!flex-row items-center gap-1.5 whitespace-nowrap">
                <Plus className="h-4 w-4 shrink-0" />
                <span>Save Per-Visit Rate</span>
              </Button>
            </div>
          </form>
          {visitHistory.length > 0 && (
            <div className="space-y-1.5 text-xs text-[#667085]">
              {visitHistory.slice(0, 8).map((v) => (
                <div key={v.id} className="flex items-center justify-between border-t border-[#F1ECFA] pt-1.5">
                  <span><strong>{v.city}</strong> · {v.service_type}</span>
                  <span><strong>{formatInrFromPaise(v.per_visit_rate_paise)}</strong> / visit {v.note ? `· ${v.note}` : ""}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={editingId ? `Update ${activeMeta.title} rates?` : `Save new ${activeMeta.title} rates?`}
        message="This will immediately update the 4 shift prices shown to Patients and Family members in the mobile app."
        confirmLabel={editingId ? "Update Rates" : "Save Rates"}
        loading={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => {
          setConfirmOpen(false);
          await handleSubmit();
        }}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete this rate card?"
        message={
          deleteTarget
            ? `Are you sure you want to delete the ${STAFF_META[deleteTarget.staff_type].title} rate card (#${deleteTarget.id})?`
            : ""
        }
        confirmLabel="Yes, Delete"
        danger
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteCard}
      />
      <ConfirmDialog
        open={confirmVisitRateOpen}
        title="Save per-visit Care Case rate?"
        message={`This will set ${visitCity} (${visitServiceType}) per-visit rate to Rs ${visitRateRs || 0}.`}
        confirmLabel="Save Per-Visit Rate"
        onCancel={() => setConfirmVisitRateOpen(false)}
        onConfirm={async () => {
          setConfirmVisitRateOpen(false);
          const sess = getAdminSession();
          if (!sess) return;
          const res = await fetch(`${API_URL}/admin/visit-rate-cards`, {
            method: "POST",
            headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              city: visitCity,
              service_type: visitServiceType,
              per_visit_rate_paise: Math.round(Number(visitRateRs) * 100),
              effective_from: visitEffDate ? new Date(visitEffDate).toISOString() : null,
              note: visitNote.trim(),
            }),
          });
          if (res.ok) {
            setVisitRateRs("");
            setVisitNote("");
            setToast({ open: true, msg: "Saved per-visit rate.", tone: "success" });
            await load(sess.token, staffType);
          } else {
            const d = await res.json().catch(() => ({}));
            setToast({ open: true, msg: d.detail || "Could not save per-visit rate.", tone: "error" });
          }
        }}
      />
      {howItWorksOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl border border-[#E8E3F7] space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#5B33D6]">Guide</p>
                <h2 className="text-xl font-bold text-[#1E1540]">How Rate Cards Work</h2>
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
                <p className="font-bold text-[#1E1540]">1. Pick Nursing or Non-nursing</p>
                <p className="mt-1">
                  Click the <strong>Nursing Staff</strong> or <strong>Non-nursing Staff</strong> card at the top to view and edit its 4 shift prices: <strong>Per Hour</strong>, <strong>Full Day</strong>, <strong>Night Shift</strong>, and <strong>24-Hour Shift</strong>.
                </p>
              </div>
              <div className="rounded-2xl bg-[#FAF9FE] border border-[#E8E3F7] p-3.5">
                <p className="font-bold text-[#1E1540]">2. Where Patients &amp; Family See Them</p>
                <p className="mt-1">
                  In the <strong>Patient &amp; Family Mobile App → Need Extra Care</strong>, all 4 rate cards and your note appear automatically and calculate the live total fee for Razorpay payment.
                </p>
              </div>
              <div className="rounded-2xl bg-[#FAF9FE] border border-[#E8E3F7] p-3.5">
                <p className="font-bold text-[#1E1540]">3. Edit or Delete Anytime</p>
                <p className="mt-1">
                  Update the 4 amounts directly and click <strong>Update Rates</strong>, click <strong>New Card</strong> to publish a fresh rate version, or click <strong>Delete</strong> to remove an outdated card.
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
      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
