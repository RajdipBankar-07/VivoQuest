"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Plus, XCircle } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Skeleton,
  StatusChip,
  Textarea,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface MedicineItem {
  name: string;
  dose: string;
  timing: string;
  duration: string;
}

interface PlanDetail {
  id: number;
  patient_id: number;
  patient_name: string;
  file_id: number;
  file_name: string;
  file_mime_type: string;
  template_ids: number[];
  status: string;
  rejection_reason: string;
  approved_by_name?: string;
  reviewed_at?: string | null;
  care_document_id: string | null;
  plan: {
    visits?: { pattern?: string; dates?: string[] };
    medicines?: MedicineItem[];
    nutrition_advice?: string[];
    follow_up?: { date?: string; doctor?: string; notes?: string };
  };
}

interface CareTemplateItem {
  id: number;
  name: string;
}

export default function DoctorPlanReviewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const planId = params?.id;

  const [userName, setUserName] = useState("Doctor");
  const [detail, setDetail] = useState<PlanDetail | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [visitPattern, setVisitPattern] = useState("");
  const [visitDates, setVisitDates] = useState("");
  const [medicines, setMedicines] = useState<MedicineItem[]>([]);
  const [nutritionText, setNutritionText] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpDoctor, setFollowUpDoctor] = useState("");
  const [templates, setTemplates] = useState<CareTemplateItem[]>([]);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<number[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadPlan = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/doctor/plans/${planId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Plan not found.");
        return;
      }
      const data: PlanDetail = await res.json();
      setDetail(data);
      setVisitPattern(data.plan?.visits?.pattern || "");
      setVisitDates((data.plan?.visits?.dates || []).join(", "));
      setMedicines(Array.isArray(data.plan?.medicines) ? data.plan.medicines : []);
      setNutritionText((data.plan?.nutrition_advice || []).join("\n"));
      setFollowUpDate(data.plan?.follow_up?.date || "");
      setFollowUpDoctor(data.plan?.follow_up?.doctor || "");
      setSelectedTemplateIds(Array.isArray(data.template_ids) ? data.template_ids : []);

      const [fRes, tRes] = await Promise.all([
        fetch(`${API_URL}/patients/${data.patient_id}/files/${data.file_id}/download`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_URL}/care-templates`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      if (fRes.ok) {
        const blob = await fRes.blob();
        setFileUrl(URL.createObjectURL(blob));
      }
      if (tRes.ok) setTemplates(await tRes.json());
    } catch {
      setError("Could not load plan.");
    } finally {
      setLoading(false);
    }
  }, [planId, router]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    if (planId) loadPlan(sess.token);
  }, [loadPlan, planId, router]);

  async function saveEdits(token: string) {
    const dates = visitDates.split(",").map((s) => s.trim()).filter(Boolean);
    const nutrition = nutritionText.split("\n").map((s) => s.trim()).filter(Boolean);
    const res = await fetch(`${API_URL}/doctor/plans/${planId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        visits: { pattern: visitPattern, dates },
        medicines,
        nutrition_advice: nutrition,
        follow_up: { date: followUpDate, doctor: followUpDoctor },
      }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(d.detail || "Failed to save edits");
    }
  }

  async function handleSave() {
    if (busy) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    setError("");
    try {
      await saveEdits(sess.token);
      setToast({ open: true, msg: "Draft plan edits saved.", tone: "success" });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTemplates() {
    if (!detail || busy) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/patients/${detail.patient_id}/templates`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ template_ids: selectedTemplateIds }),
      });
      if (!res.ok) throw new Error("Failed to save care templates");
      setToast({ open: true, msg: "Care templates updated.", tone: "success" });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove() {
    if (busy) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    setError("");
    try {
      await saveEdits(sess.token);
      const res = await fetch(`${API_URL}/doctor/plans/${planId}/approve`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Approve failed");
      setToast({ open: true, msg: "Plan approved and saved to CARE.", tone: "success" });
      await loadPlan(sess.token);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Approve failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    if (busy) return;
    if (!rejectReason.trim()) {
      setError("Please enter a rejection reason.");
      return;
    }
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/doctor/plans/${planId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Reject failed");
      setRejectModalOpen(false);
      setToast({ open: true, msg: "Plan rejected.", tone: "success" });
      await loadPlan(sess.token);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Reject failed");
    } finally {
      setBusy(false);
    }
  }

  function updateMed(idx: number, field: keyof MedicineItem, val: string) {
    setMedicines((prev) => prev.map((m, i) => (i === idx ? { ...m, [field]: val } : m)));
  }

  const isDraft = detail?.status === "DRAFT";

  return (
    <AppShell
      title={`Plan #${planId}${detail ? ` — ${detail.patient_name}` : ""}`}
      userName={userName}
      role="doctor"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/doctor">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back to Overview
            </Button>
          </Link>
          {detail && <StatusChip status={detail.status} />}
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Discharge Summary"><Skeleton className="h-96 w-full" /></Card>
            <Card title="Care Plan"><Skeleton className="h-96 w-full" /></Card>
          </div>
        ) : detail ? (
          <div className="grid gap-6 lg:grid-cols-2 items-start">
            {/* Left: Original Discharge File */}
            <Card title="Original Discharge Summary" subtitle={detail.file_name}>
              {!fileUrl ? (
                <Skeleton className="h-96 w-full" />
              ) : detail.file_mime_type === "application/pdf" ? (
                <iframe
                  src={fileUrl}
                  title="Discharge Summary"
                  className="h-[640px] w-full rounded-lg border border-slate-200"
                />
              ) : (
                <img
                  src={fileUrl}
                  alt="Discharge Summary"
                  className="w-full rounded-lg border border-slate-200"
                />
              )}
            </Card>

            {/* Right: Draft or Read-Only Approved/Rejected Plan */}
            <div className="space-y-5">
              {/* Banner */}
              <div
                className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                  isDraft
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : detail.status === "APPROVED"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-red-200 bg-red-50 text-red-900"
                }`}
              >
                {isDraft ? (
                  <span>Draft plan awaiting your clinical review. Verify against the discharge summary before approving.</span>
                ) : (
                  <span>
                    <strong>{detail.status}</strong>
                    {detail.approved_by_name ? ` by ${detail.approved_by_name}` : ""}
                    {detail.reviewed_at ? ` on ${new Date(detail.reviewed_at).toLocaleString()}` : ""}
                    {detail.rejection_reason ? ` — Reason: ${detail.rejection_reason}` : ""}
                  </span>
                )}
              </div>

              {!isDraft ? (
                <Card title="Approved / Reviewed Care Plan (Read-Only)">
                  <div className="space-y-5 text-[15px]">
                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Visits</h3>
                      <p className="mt-1 text-slate-800">
                        Pattern: <strong>{visitPattern || "—"}</strong>
                      </p>
                      <p className="text-slate-700">Dates: {visitDates || "—"}</p>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Medicines</h3>
                      {medicines.length === 0 ? (
                        <p className="mt-1 text-slate-500">No medicines listed.</p>
                      ) : (
                        <ul className="mt-2 space-y-1.5">
                          {medicines.map((m, i) => (
                            <li key={i} className="rounded-lg bg-slate-50 px-3 py-2 text-slate-800">
                              <strong>{m.name}</strong> {m.dose ? `— ${m.dose}` : ""} {m.timing ? `(${m.timing})` : ""}{" "}
                              {m.duration ? `[${m.duration}]` : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Nutrition Advice</h3>
                      {nutritionText.trim() ? (
                        <ul className="mt-2 list-disc pl-5 space-y-1 text-slate-800">
                          {nutritionText.split("\n").filter(Boolean).map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-slate-500">None listed.</p>
                      )}
                    </div>

                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Follow-up</h3>
                      <p className="mt-1 text-slate-800">
                        {followUpDate || "—"} {followUpDoctor ? `with ${followUpDoctor}` : ""}
                      </p>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">Care Templates</h3>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {templates
                          .filter((t) => selectedTemplateIds.includes(t.id))
                          .map((t) => (
                            <Badge key={t.id} tone="info">{t.name}</Badge>
                          ))}
                        {selectedTemplateIds.length === 0 && <Badge tone="neutral">General</Badge>}
                      </div>
                    </div>
                  </div>
                </Card>
              ) : (
                <div className="space-y-5">
                  <Card title="Visits">
                    <div className="space-y-3">
                      <Input label="Visit Pattern" value={visitPattern} onChange={(e) => setVisitPattern(e.target.value)} />
                      <Input label="Visit Dates (comma separated)" value={visitDates} onChange={(e) => setVisitDates(e.target.value)} />
                    </div>
                  </Card>

                  <Card
                    title="Medicines"
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setMedicines([...medicines, { name: "", dose: "", timing: "", duration: "" }])}
                      >
                        <Plus className="h-4 w-4" />
                        Add Medicine
                      </Button>
                    }
                  >
                    <div className="space-y-3">
                      {medicines.map((m, i) => (
                        <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 p-3">
                          <Input placeholder="Name" value={m.name} onChange={(e) => updateMed(i, "name", e.target.value)} />
                          <Input placeholder="Dose" value={m.dose} onChange={(e) => updateMed(i, "dose", e.target.value)} />
                          <Input placeholder="Timing" value={m.timing} onChange={(e) => updateMed(i, "timing", e.target.value)} />
                          <Input placeholder="Duration" value={m.duration} onChange={(e) => updateMed(i, "duration", e.target.value)} />
                        </div>
                      ))}
                    </div>
                  </Card>

                  <Card title="Nutrition & Follow-up">
                    <div className="space-y-3">
                      <Textarea label="Nutrition Advice (one per line)" rows={3} value={nutritionText} onChange={(e) => setNutritionText(e.target.value)} />
                      <div className="grid grid-cols-2 gap-3">
                        <Input label="Follow-up Date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
                        <Input label="Follow-up Doctor" value={followUpDoctor} onChange={(e) => setFollowUpDoctor(e.target.value)} />
                      </div>
                    </div>
                  </Card>

                  <Card title="Care Templates">
                    <div className="flex flex-wrap gap-3 mb-3">
                      {templates.map((t) => (
                        <label key={t.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedTemplateIds.includes(t.id)}
                            onChange={(e) =>
                              setSelectedTemplateIds((prev) =>
                                e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                              )
                            }
                            className="h-4 w-4 accent-teal-700"
                          />
                          {t.name}
                        </label>
                      ))}
                    </div>
                    <Button variant="secondary" size="sm" loading={busy} loadingText="Please wait..." onClick={handleSaveTemplates}>
                      Save Care Templates
                    </Button>
                  </Card>

                  {/* Sticky Approve / Reject Bar */}
                  <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur-xs">
                    <Button variant="secondary" loading={busy} loadingText="Please wait..." onClick={handleSave}>
                      Save Draft Edits
                    </Button>
                    <div className="flex items-center gap-2.5">
                      <Button variant="danger" disabled={busy} onClick={() => setRejectModalOpen(true)}>
                        <XCircle className="h-4 w-4" />
                        Reject
                      </Button>
                      <Button variant="primary" loading={busy} loadingText="Please wait..." onClick={handleApprove}>
                        <CheckCircle2 className="h-4 w-4" />
                        Approve Plan
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      <Modal
        open={rejectModalOpen}
        title="Reject Draft Plan"
        onClose={() => setRejectModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejectModalOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} loadingText="Please wait..." onClick={handleReject}>
              Confirm Reject
            </Button>
          </>
        }
      >
        <Textarea
          label="Rejection Reason"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="Explain what needs correction..."
          rows={3}
        />
      </Modal>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
