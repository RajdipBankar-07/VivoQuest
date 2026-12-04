"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Camera, ClipboardCheck, HeartPulse, Trash2 } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Skeleton,
  Textarea,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface CareField {
  key: string;
  label: string;
  type: "number" | "yes_no" | "choice" | "scale" | "text";
  unit?: string;
  choices?: string[];
  min?: number;
  max?: number;
  required?: boolean;
}

interface PhotoItem {
  file_name: string;
  content_type: string;
  data_base64: string;
  preview_url: string;
}

const VITAL_KEYS = new Set(["bp_systolic", "bp_diastolic", "pulse", "temperature", "spo2", "weight", "blood_sugar"]);

export default function NurseVisitReportFormPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const visitId = Number(params?.id);

  const [userName, setUserName] = useState("Nurse");
  const [patientName, setPatientName] = useState("");
  const [visitDate, setVisitDate] = useState("");
  const [templateNames, setTemplateNames] = useState<string[]>([]);
  const [fields, setFields] = useState<CareField[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [tempUnit, setTempUnit] = useState<"F" | "C">("F");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<PhotoItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [validatedAnswers, setValidatedAnswers] = useState<Record<string, string | number> | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadForm = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const vRes = await fetch(`${API_URL}/nurse/visits`, { headers });
      if (vRes.status === 401 || vRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      const visits = vRes.ok ? await vRes.json() : [];
      const visit = visits.find((v: { id: number }) => v.id === visitId);
      if (!visit) {
        setError("Visit not found or not assigned to you.");
        return;
      }
      setPatientName(visit.patient_name || `Patient #${visit.patient_id}`);
      setVisitDate(visit.visit_date || "");

      const fRes = await fetch(`${API_URL}/patients/${visit.patient_id}/visit-form`, { headers });
      if (!fRes.ok) {
        setError("Could not load care template form.");
        return;
      }
      const cfg = await fRes.json();
      setFields(Array.isArray(cfg.fields) ? cfg.fields : []);
      setTemplateNames((cfg.templates || []).map((t: { name: string }) => t.name));
    } catch {
      setError("Could not reach backend.");
    } finally {
      setLoading(false);
    }
  }, [router, visitId]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    if (visitId) loadForm(sess.token);
  }, [loadForm, router, visitId]);

  function setVal(key: string, val: string) {
    setValues((prev) => ({ ...prev, [key]: val }));
  }

  function handlePhotoSelect(fileList: FileList | null) {
    if (!fileList) return;
    setError("");
    const incoming = Array.from(fileList);
    if (photos.length + incoming.length > 3) {
      setError("Maximum 3 photos allowed per visit.");
      return;
    }
    for (const file of incoming) {
      const mime = (file.type || "").toLowerCase();
      if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(mime)) {
        setError("Photos must be JPG, PNG, or WEBP.");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setError(`"${file.name}" exceeds the 5 MB limit.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const b64 = dataUrl.includes(",") ? dataUrl.split(",", 2)[1] : dataUrl;
        setPhotos((prev) => [
          ...prev,
          {
            file_name: file.name,
            content_type: mime === "image/jpg" ? "image/jpeg" : mime,
            data_base64: b64,
            preview_url: dataUrl,
          },
        ]);
      };
      reader.readAsDataURL(file);
    }
  }

  function handleReviewClick() {
    setError("");
    const built: Record<string, string | number> = {};
    for (const f of fields) {
      const raw = (values[f.key] ?? "").trim();
      if (f.required && !raw) {
        setError(`Please fill in: ${f.label}`);
        return;
      }
      if (!raw) continue;
      if (f.type === "number" || f.type === "scale") {
        const num = Number(raw);
        if (Number.isNaN(num)) {
          setError(`${f.label} must be a valid number.`);
          return;
        }
        if (f.key !== "temperature") {
          if (f.min !== undefined && num < f.min) {
            setError(`${f.label} must be at least ${f.min}.`);
            return;
          }
          if (f.max !== undefined && num > f.max) {
            setError(`${f.label} must be at most ${f.max}.`);
            return;
          }
        }
        built[f.key] = num;
      } else {
        built[f.key] = raw;
      }
    }
    setValidatedAnswers(built);
    setSummaryOpen(true);
  }

  async function handleFinalSubmit() {
    if (busy || !validatedAnswers) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/visits/${visitId}/report-json`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({
          answers: validatedAnswers,
          temperature_unit: tempUnit,
          notes: notes.trim(),
          photos: photos.map((p) => ({
            file_name: p.file_name,
            content_type: p.content_type,
            data_base64: p.data_base64,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSummaryOpen(false);
        setError(data.detail || "Could not submit report. Your entries are still saved.");
        return;
      }
      setSummaryOpen(false);
      setToast({ open: true, msg: "Visit report submitted! Visit marked COMPLETED.", tone: "success" });
      setTimeout(() => router.push("/nurse"), 900);
    } catch {
      setSummaryOpen(false);
      setError("Could not reach backend. Your entries are still saved.");
    } finally {
      setBusy(false);
    }
  }

  function renderField(f: CareField) {
    const val = values[f.key] ?? "";

    if (f.type === "yes_no") {
      return (
        <div key={f.key} className="space-y-1.5">
          <label className="block text-sm font-semibold text-slate-700">
            {f.label} {f.required ? "*" : ""}
          </label>
          <div className="flex gap-2">
            {(["yes", "no"] as const).map((opt) => (
              <Button
                key={opt}
                variant={val === opt ? "primary" : "secondary"}
                size="sm"
                onClick={() => setVal(f.key, opt)}
                className="flex-1 capitalize"
              >
                {opt}
              </Button>
            ))}
          </div>
        </div>
      );
    }

    if (f.type === "choice") {
      return (
        <div key={f.key} className="space-y-1.5">
          <label className="block text-sm font-semibold text-slate-700">
            {f.label} {f.required ? "*" : ""}
          </label>
          <div className="flex flex-wrap gap-2">
            {(f.choices || []).map((opt) => (
              <Button
                key={opt}
                variant={val === opt ? "primary" : "secondary"}
                size="sm"
                onClick={() => setVal(f.key, opt)}
                className="capitalize"
              >
                {opt}
              </Button>
            ))}
          </div>
        </div>
      );
    }

    if (f.type === "scale") {
      const min = f.min ?? 0;
      const max = f.max ?? 10;
      const nums = Array.from({ length: max - min + 1 }, (_, i) => min + i);
      return (
        <div key={f.key} className="space-y-1.5 sm:col-span-2">
          <label className="block text-sm font-semibold text-slate-700">
            {f.label} ({min}–{max}) {f.required ? "*" : ""}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {nums.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setVal(f.key, String(n))}
                className={`h-10 min-w-10 rounded-lg border px-2 text-sm font-bold transition-colors cursor-pointer ${
                  val === String(n)
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (f.key === "temperature") {
      return (
        <div key={f.key} className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="block text-sm font-semibold text-slate-700">
              {f.label} (°{tempUnit}) {f.required ? "*" : ""}
            </label>
            <div className="flex gap-1">
              {(["F", "C"] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setTempUnit(u)}
                  className={`rounded px-2 py-0.5 text-xs font-bold cursor-pointer ${
                    tempUnit === u ? "bg-teal-700 text-white" : "bg-slate-200 text-slate-700"
                  }`}
                >
                  °{u}
                </button>
              ))}
            </div>
          </div>
          <Input
            type="number"
            step="0.1"
            value={val}
            onChange={(e) => setVal(f.key, e.target.value)}
            placeholder={tempUnit === "F" ? "98.6" : "37.0"}
          />
        </div>
      );
    }

    if (f.type === "number") {
      return (
        <Input
          key={f.key}
          label={`${f.label}${f.unit ? ` (${f.unit})` : ""}${f.required ? " *" : ""}`}
          type="number"
          step="any"
          value={val}
          onChange={(e) => setVal(f.key, e.target.value)}
        />
      );
    }

    return (
      <Input
        key={f.key}
        label={`${f.label}${f.required ? " *" : ""}`}
        value={val}
        onChange={(e) => setVal(f.key, e.target.value)}
      />
    );
  }

  const vitalFields = fields.filter((f) => VITAL_KEYS.has(f.key));
  const checkFields = fields.filter((f) => !VITAL_KEYS.has(f.key));

  return (
    <AppShell
      title={`Visit #${visitId} Report`}
      userName={userName}
      role="nurse"
      onNotificationsClick={() => router.push("/nurse/alerts")}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/nurse">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back to Today
            </Button>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-700">
              {patientName} {visitDate ? `• ${visitDate}` : ""}
            </span>
            {templateNames.map((t) => (
              <Badge key={t} tone="info">{t}</Badge>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <Card title="Loading Visit Form"><Skeleton className="h-48 w-full" /></Card>
        ) : (
          <div className="space-y-6">
            {vitalFields.length > 0 && (
              <Card
                title="Vital Signs"
                action={<HeartPulse className="h-5 w-5 text-teal-700" />}
              >
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {vitalFields.map(renderField)}
                </div>
              </Card>
            )}

            {checkFields.length > 0 && (
              <Card
                title="Condition Checks"
                action={<ClipboardCheck className="h-5 w-5 text-teal-700" />}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  {checkFields.map(renderField)}
                </div>
              </Card>
            )}

            <Card
              title="Notes & Photos"
              subtitle="Optional nurse notes and up to 3 photos (JPG, PNG, or WEBP, max 5 MB each)"
              action={<Camera className="h-5 w-5 text-teal-700" />}
            >
              <div className="space-y-4">
                <Textarea
                  label="Nurse Observations"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Write any patient observations..."
                  rows={3}
                />

                <div>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                    <Camera className="h-4 w-4" />
                    <span>Add Photos ({photos.length}/3)</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={photos.length >= 3}
                      className="hidden"
                      onChange={(e) => handlePhotoSelect(e.target.files)}
                    />
                  </label>
                </div>

                {photos.length > 0 && (
                  <div className="flex flex-wrap gap-3">
                    {photos.map((p, idx) => (
                      <div key={idx} className="rounded-lg border border-slate-200 p-2">
                        <img src={p.preview_url} alt={p.file_name} className="h-24 w-24 rounded object-cover" />
                        <button
                          type="button"
                          onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                          className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            <div className="flex justify-end">
              <Button variant="primary" size="lg" disabled={busy} onClick={handleReviewClick}>
                Review &amp; Submit Report
              </Button>
            </div>
          </div>
        )}
      </div>

      <Modal
        open={summaryOpen}
        title="Confirm Visit Report Summary"
        onClose={() => setSummaryOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSummaryOpen(false)} disabled={busy}>
              Back to Edit
            </Button>
            <Button variant="primary" loading={busy} loadingText="Please wait..." onClick={handleFinalSubmit}>
              Submit Report
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm">
          <p className="text-slate-600">
            Once submitted, Visit #{visitId} will be marked <strong>COMPLETED</strong>.
          </p>
          <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
            {fields.map((f) => (
              <div key={f.key} className="flex justify-between gap-2">
                <span className="text-slate-600">{f.label}:</span>
                <strong className="text-slate-900">
                  {validatedAnswers?.[f.key] ?? "—"}
                  {f.key === "temperature" ? ` °${tempUnit}` : f.unit ? ` ${f.unit}` : ""}
                </strong>
              </div>
            ))}
            <div className="flex justify-between gap-2 border-t border-slate-200 pt-1">
              <span className="text-slate-600">Photos:</span>
              <strong className="text-slate-900">{photos.length}</strong>
            </div>
          </div>
        </div>
      </Modal>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
