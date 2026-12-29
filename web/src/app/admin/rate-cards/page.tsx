"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Plus } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Button, Card, Column, ConfirmDialog, ErrorState, Input, PageHeader, Select, Skeleton, Table, Toast } from "@/components/ui";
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

  const [staffType, setStaffType] = useState<"nursing" | "non_nursing">("non_nursing");
  const [dayRs, setDayRs] = useState("");
  const [nightRs, setNightRs] = useState("");
  const [nightStart, setNightStart] = useState("22");
  const [nightEnd, setNightEnd] = useState("6");
  const [minHours, setMinHours] = useState("2");
  const [fullDayRs, setFullDayRs] = useState("");
  const [flat24hRs, setFlat24hRs] = useState("");
  const [nightShiftRs, setNightShiftRs] = useState("");
  const [note, setNote] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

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

  const load = useCallback(async (token: string) => {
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
        setCurrent(d.current || { nursing: null, non_nursing: null });
        setHistory(d.history || []);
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

  function handleRequestSubmit(e: FormEvent) {
    e.preventDefault();
    const dErr = validateRupeeAmount(dayRs);
    const nErr = validateRupeeAmount(nightRs);
    const fdErr = fullDayRs.trim() ? validateRupeeAmount(fullDayRs) : null;
    const fErr = flat24hRs.trim() ? validateRupeeAmount(flat24hRs) : null;
    const nsErr = nightShiftRs.trim() ? validateRupeeAmount(nightShiftRs) : null;
    if (dErr || nErr || fdErr || fErr || nsErr) {
      setToast({ open: true, msg: dErr || nErr || fdErr || fErr || nsErr || "Invalid amount.", tone: "error" });
      return;
    }
    setConfirmOpen(true);
  }

  async function handleSubmit() {
    const sess = getAdminSession();
    if (!sess || saving) return;
    const dayPaise = Math.round(Number(dayRs) * 100);
    const nightPaise = Math.round(Number(nightRs) * 100);
    const fullDayPaise = fullDayRs.trim() ? Math.round(Number(fullDayRs) * 100) : null;
    const flatPaise = flat24hRs.trim() ? Math.round(Number(flat24hRs) * 100) : null;
    const nightShiftPaise = nightShiftRs.trim() ? Math.round(Number(nightShiftRs) * 100) : null;
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/admin/extra-care/rate-cards`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          staff_type: staffType,
          day_hourly_rate_paise: dayPaise,
          night_hourly_rate_paise: nightPaise,
          night_start_hour: Number(nightStart) || 22,
          night_end_hour: Number(nightEnd) || 6,
          minimum_hours: Math.max(1, Number(minHours) || 2),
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
      setDayRs("");
      setNightRs("");
      setFullDayRs("");
      setFlat24hRs("");
      setNightShiftRs("");
      setNote("");
      setToast({ open: true, msg: `Saved ${staffType} rate card.`, tone: "success" });
      await load(sess.token);
    } finally {
      setSaving(false);
    }
  }

  const cols: Column<RateCardRow>[] = [
    {
      key: "staff_type",
      header: "Staff Type",
      render: (r) => <Badge tone={r.staff_type === "non_nursing" ? "info" : "neutral"}>{r.staff_type}</Badge>,
    },
    {
      key: "rates",
      header: "Day / Night (Rs/hr)",
      render: (r) => (
        <span className="font-semibold text-slate-900">
          ₹{(r.day_hourly_rate_paise / 100).toFixed(0)} / ₹{(r.night_hourly_rate_paise / 100).toFixed(0)}
        </span>
      ),
    },
    {
      key: "window",
      header: "Night Window & Min Hrs",
      render: (r) => (
        <span className="text-xs text-slate-700">
          {r.night_start_hour}:00–{r.night_end_hour}:00 · Min {r.minimum_hours}h
          {r.full_day_rate_paise ? ` · Full Day ₹${(r.full_day_rate_paise / 100).toFixed(0)}` : ""}
          {r.flat_24h_rate_paise ? ` · 24h ₹${(r.flat_24h_rate_paise / 100).toFixed(0)}` : ""}
          {r.night_shift_rate_paise ? ` · Night ₹${(r.night_shift_rate_paise / 100).toFixed(0)}` : ""}
        </span>
      ),
    },
    {
      key: "effective_from",
      header: "Effective From",
      render: (r) => (
        <span className="text-xs text-slate-600">
          {r.effective_from ? new Date(r.effective_from).toLocaleString() : "—"}
        </span>
      ),
    },
  ];

  return (
    <AppShell title="Extra Care Rate Cards" userName={userName} role="admin" onLogout={() => clearSessionAndRedirect(router)}>
      <PageHeader
        eyebrow="COMMERCE AND INSIGHTS"
        title="Rate cards"
        subtitle="Hourly & 24-hour rates in INR (stored internally in paise)"
      />
      <div className="space-y-6">
        {(!current.nursing || !current.non_nursing) && !loading && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900">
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card title="Nursing Rate Card" subtitle="4 shift rates: Hourly, Full Day, 24h & Night">
            {current.nursing ? (
              <div className="text-sm space-y-1">
                <div>Hourly: <strong>{formatInrFromPaise(current.nursing.day_hourly_rate_paise)}/hr</strong> (Night {formatInrFromPaise(current.nursing.night_hourly_rate_paise)}/hr)</div>
                <div className="text-xs text-[#667085]">
                  Full Day: <strong>{current.nursing.full_day_rate_paise ? formatInrFromPaise(current.nursing.full_day_rate_paise) : "Hourly sum"}</strong> ·
                  24h: <strong>{current.nursing.flat_24h_rate_paise ? formatInrFromPaise(current.nursing.flat_24h_rate_paise) : "Hourly sum"}</strong> ·
                  Night Shift: <strong>{current.nursing.night_shift_rate_paise ? formatInrFromPaise(current.nursing.night_shift_rate_paise) : "8h night"}</strong>
                </div>
              </div>
            ) : (
              <Badge tone="warning">Not configured</Badge>
            )}
          </Card>

          <Card title="Non-nursing Rate Card" subtitle="4 shift rates: Hourly, Full Day, 24h & Night">
            {current.non_nursing ? (
              <div className="text-sm space-y-1">
                <div>Hourly: <strong>{formatInrFromPaise(current.non_nursing.day_hourly_rate_paise)}/hr</strong> (Night {formatInrFromPaise(current.non_nursing.night_hourly_rate_paise)}/hr)</div>
                <div className="text-xs text-[#667085]">
                  Full Day: <strong>{current.non_nursing.full_day_rate_paise ? formatInrFromPaise(current.non_nursing.full_day_rate_paise) : "Hourly sum"}</strong> ·
                  24h: <strong>{current.non_nursing.flat_24h_rate_paise ? formatInrFromPaise(current.non_nursing.flat_24h_rate_paise) : "Hourly sum"}</strong> ·
                  Night Shift: <strong>{current.non_nursing.night_shift_rate_paise ? formatInrFromPaise(current.non_nursing.night_shift_rate_paise) : "8h night"}</strong>
                </div>
              </div>
            ) : (
              <Badge tone="warning">Not configured</Badge>
            )}
          </Card>
        </div>

        <Card title="Create / Update Rate Card" subtitle="Enter amounts in INR (stored internally in paise)">
          <form onSubmit={handleRequestSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <Select
              label="Staff Type"
              value={staffType}
              onChange={(e) => setStaffType(e.target.value as "nursing" | "non_nursing")}
              options={[
                { value: "non_nursing", label: "Non-nursing" },
                { value: "nursing", label: "Nursing" },
              ]}
            />
            <Input label="Day Hourly Rate (Rs/hr)" type="number" value={dayRs} onChange={(e) => setDayRs(e.target.value)} required />
            <Input label="Night Hourly Rate (Rs/hr)" type="number" value={nightRs} onChange={(e) => setNightRs(e.target.value)} required />
            <Input label="Whole Day Rate (Rs)" type="number" value={fullDayRs} onChange={(e) => setFullDayRs(e.target.value)} placeholder="e.g. 1500" />
            <Input label="24-Hour Shift Rate (Rs)" type="number" value={flat24hRs} onChange={(e) => setFlat24hRs(e.target.value)} placeholder="e.g. 2400" />
            <Input label="Night Shift Rate (Rs)" type="number" value={nightShiftRs} onChange={(e) => setNightShiftRs(e.target.value)} placeholder="e.g. 1200" />
            <Input label="Night Start Hour (0-23)" type="number" value={nightStart} onChange={(e) => setNightStart(e.target.value)} />
            <Input label="Night End Hour (0-23)" type="number" value={nightEnd} onChange={(e) => setNightEnd(e.target.value)} />
            <Input label="Minimum Hours" type="number" value={minHours} onChange={(e) => setMinHours(e.target.value)} />
            <Input label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Rate note" />
            <div className="md:col-span-4 flex justify-end">
              <Button type="submit" variant="primary" loading={saving}>
                <Plus className="h-4 w-4" /> Save Rate Card
              </Button>
            </div>
          </form>
        </Card>

        <Card title="Rate Card History">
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
                { value: "Thane", label: "Thane" },
                { value: "Navi Mumbai", label: "Navi Mumbai" },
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
            <Input
              label="Per-Visit Rate (Rs)"
              type="number"
              value={visitRateRs}
              onChange={(e) => setVisitRateRs(e.target.value)}
              required
            />
            <Input
              label="Start Date"
              type="date"
              value={visitEffDate}
              onChange={(e) => setVisitEffDate(e.target.value)}
            />
            <Input
              label="Note"
              value={visitNote}
              onChange={(e) => setVisitNote(e.target.value)}
              placeholder="Reason / note"
            />
            <div className="md:col-span-5 flex justify-end">
              <Button type="submit" variant="primary" loading={saving}>
                <Plus className="h-4 w-4" /> Save Per-Visit Rate
              </Button>
            </div>
          </form>

          {visitHistory.length > 0 && (
            <div className="space-y-1.5 text-xs">
              {visitHistory.slice(0, 10).map((vr) => (
                <div key={vr.id} className="flex flex-wrap justify-between rounded-xl border border-[#E8E3F7] bg-[#FAF9FE] px-3 py-2">
                  <span className="font-semibold text-[#17143A]">
                    {vr.city} · {vr.service_type}
                  </span>
                  <span className="font-bold text-[#4520B8]">{formatInrFromPaise(vr.per_visit_rate_paise)}</span>
                  <span className="text-[#667085]">
                    Effective: {vr.effective_from ? new Date(vr.effective_from).toLocaleDateString("en-IN") : "Now"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <ConfirmDialog
        open={confirmVisitRateOpen}
        title="Save per-visit rate?"
        message={`Set ${visitCity} (${visitServiceType}) per-visit rate to ₹${visitRateRs}? Recorded in audit log.`}
        confirmLabel="Confirm & Save"
        loading={saving}
        onCancel={() => setConfirmVisitRateOpen(false)}
        onConfirm={async () => {
          setConfirmVisitRateOpen(false);
          const sess = getAdminSession();
          if (!sess) return;
          setSaving(true);
          try {
            const res = await fetch(`${API_URL}/admin/visit-rate-cards`, {
              method: "POST",
              headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
              body: JSON.stringify({
                city: visitCity,
                service_type: visitServiceType,
                per_visit_rate_paise: Math.round(Number(visitRateRs) * 100),
                effective_from: visitEffDate,
                note: visitNote,
              }),
            });
            if (!res.ok) throw new Error();
            setToast({ open: true, msg: "Per-visit rate saved.", tone: "success" });
            setVisitRateRs("");
            setVisitNote("");
            load(sess.token);
          } catch {
            setToast({ open: true, msg: "Failed to save per-visit rate.", tone: "error" });
          } finally {
            setSaving(false);
          }
        }}
      />
      <ConfirmDialog
        open={confirmOpen}
        title="Save new rate card?"
        message={`Set ${staffType === "nursing" ? "Nursing" : "Non-nursing"} day rate to ₹${dayRs}/hr and night rate to ₹${nightRs}/hr?`}
        confirmLabel="Save Rate Card"
        loading={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => {
          setConfirmOpen(false);
          await handleSubmit();
        }}
      />
      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
