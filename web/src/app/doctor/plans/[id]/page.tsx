"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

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
  const planId = params.id;

  const [detail, setDetail] = useState<PlanDetail | null>(null);
  const [fileUrl, setFileUrl] = useState<string>("");
  const [visitPattern, setVisitPattern] = useState("");
  const [visitDates, setVisitDates] = useState("");
  const [medicines, setMedicines] = useState<MedicineItem[]>([]);
  const [nutritionText, setNutritionText] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpDoctor, setFollowUpDoctor] = useState("");
  const [templates, setTemplates] = useState<CareTemplateItem[]>([]);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<number[]>([]);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadPlan = useCallback(async (token: string) => {
    try {
      const [res, tRes] = await Promise.all([
        fetch(`${API_URL}/doctor/plans/${planId}`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/care-templates`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setError("Plan not found");
        return;
      }
      const data: PlanDetail = await res.json();
      setDetail(data);
      setSelectedTemplateIds(data.template_ids || []);
      if (tRes.ok) setTemplates(await tRes.json());
      setVisitPattern(data.plan.visits?.pattern || "");
      setVisitDates((data.plan.visits?.dates || []).join(", "));
      setMedicines(data.plan.medicines || []);
      setNutritionText((data.plan.nutrition_advice || []).join("\n"));
      setFollowUpDate(data.plan.follow_up?.date || "");
      setFollowUpDoctor(data.plan.follow_up?.doctor || "");

      const fRes = await fetch(
        `${API_URL}/patients/${data.patient_id}/files/${data.file_id}/download`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (fRes.ok) {
        const blob = await fRes.blob();
        setFileUrl(URL.createObjectURL(blob));
      }
    } catch {
      setError("Could not reach backend");
    }
  }, [planId, router]);

  useEffect(() => {
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    loadPlan(token);
  }, [loadPlan, router]);

  function buildPayload() {
    return {
      visits: {
        pattern: visitPattern,
        dates: visitDates.split(",").map((s) => s.trim()).filter(Boolean),
      },
      medicines,
      nutrition_advice: nutritionText.split("\n").map((s) => s.trim()).filter(Boolean),
      follow_up: {
        date: followUpDate,
        doctor: followUpDoctor,
        notes: detail?.plan.follow_up?.notes || "",
      },
    };
  }

  async function saveEdits(token: string) {
    const res = await fetch(`${API_URL}/doctor/plans/${planId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(buildPayload()),
    });
    if (!res.ok) {
      const d = await res.json();
      throw new Error(d.detail || "Failed to save edits");
    }
  }

  async function handleSave() {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      await saveEdits(token);
      setSuccess("Draft changes saved.");
      await loadPlan(token);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTemplates() {
    const token = localStorage.getItem("vq_token");
    if (!token || !detail || busy) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/patients/${detail.patient_id}/templates`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ template_ids: selectedTemplateIds }),
      });
      if (!res.ok) throw new Error("Failed to save templates");
      setSuccess("Care templates updated for this patient.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove() {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      await saveEdits(token);
      const res = await fetch(`${API_URL}/doctor/plans/${planId}/approve`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Approve failed");
      setSuccess(`Plan APPROVED and saved to CARE (Document ID: ${data.care_document_id})`);
      await loadPlan(token);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Approve failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    if (!rejectReason.trim()) {
      setError("Please enter a rejection reason");
      return;
    }
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/doctor/plans/${planId}/reject`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: rejectReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Reject failed");
      setSuccess("Plan REJECTED.");
      await loadPlan(token);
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
    <div className="container" style={{ maxWidth: 1200 }}>
      <div className="header">
        <div>
          <Link href="/doctor" style={{ color: "#0f766e", fontSize: 14 }}>
            &larr; Back to Plans
          </Link>
          <h1 style={{ marginTop: 8 }}>
            Plan #{planId} {detail ? `— ${detail.patient_name} (${detail.status})` : ""}
          </h1>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, alignItems: "start" }}>
        <div className="card">
          <h2>Original Discharge Summary</h2>
          <p className="muted" style={{ marginBottom: 12 }}>{detail?.file_name}</p>
          {!fileUrl ? (
            <div className="muted">Loading document preview...</div>
          ) : detail?.file_mime_type === "application/pdf" ? (
            <iframe
              src={fileUrl}
              title="Discharge Summary"
              style={{ width: "100%", height: 620, border: "1px solid #e5e7eb", borderRadius: 6 }}
            />
          ) : (
            <img
              src={fileUrl}
              alt="Discharge Summary"
              style={{ width: "100%", borderRadius: 6, border: "1px solid #e5e7eb" }}
            />
          )}
        </div>

        <div className="card">
          <h2>Care Plan ({detail?.status || "—"})</h2>
          {!isDraft ? (
            <div>
              <p className="muted" style={{ marginBottom: 12 }}>
                <strong>{detail?.status}</strong>
                {detail?.approved_by_name ? ` by ${detail.approved_by_name}` : ""}
                {detail?.reviewed_at ? ` on ${new Date(detail.reviewed_at).toLocaleString()}` : ""}
                {detail?.rejection_reason ? ` — Reason: ${detail.rejection_reason}` : ""}
              </p>

              <p><strong>Visit Pattern:</strong> {visitPattern || "—"}</p>
              <p><strong>Visit Dates:</strong> {visitDates || "—"}</p>

              <h3 style={{ marginTop: 14 }}>Medicines</h3>
              {medicines.length === 0 ? (
                <div className="muted">No medicines listed.</div>
              ) : (
                <ul style={{ paddingLeft: 20, marginTop: 6 }}>
                  {medicines.map((m, i) => (
                    <li key={i}>
                      <strong>{m.name}</strong> {m.dose ? `— ${m.dose}` : ""} {m.timing ? `(${m.timing})` : ""}{" "}
                      {m.duration ? `[${m.duration}]` : ""}
                    </li>
                  ))}
                </ul>
              )}

              <h3 style={{ marginTop: 14 }}>Nutrition Advice</h3>
              {nutritionText.trim() ? (
                <ul style={{ paddingLeft: 20, marginTop: 6 }}>
                  {nutritionText.split("\n").filter(Boolean).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : (
                <div className="muted">No nutrition advice listed.</div>
              )}

              <p style={{ marginTop: 14 }}>
                <strong>Follow-up:</strong> {followUpDate || "—"} {followUpDoctor ? `with ${followUpDoctor}` : ""}
              </p>
            </div>
          ) : (
            <>
              <label>Visit Pattern</label>
              <input value={visitPattern} onChange={(e) => setVisitPattern(e.target.value)} />

              <label>Visit Dates (comma separated)</label>
              <input value={visitDates} onChange={(e) => setVisitDates(e.target.value)} />

              <label>Medicines</label>
              {medicines.map((m, i) => (
                <div key={i} className="grid" style={{ gap: 8, marginBottom: 8 }}>
                  <input placeholder="Name" value={m.name} onChange={(e) => updateMed(i, "name", e.target.value)} />
                  <input placeholder="Dose" value={m.dose} onChange={(e) => updateMed(i, "dose", e.target.value)} />
                  <input placeholder="Timing" value={m.timing} onChange={(e) => updateMed(i, "timing", e.target.value)} />
                  <input placeholder="Duration" value={m.duration} onChange={(e) => updateMed(i, "duration", e.target.value)} />
                </div>
              ))}
              <button
                type="button"
                className="secondary"
                style={{ marginBottom: 14 }}
                onClick={() => setMedicines([...medicines, { name: "", dose: "", timing: "", duration: "" }])}
              >
                + Add Medicine
              </button>

              <label>Nutrition Advice (one per line)</label>
              <textarea rows={4} value={nutritionText} onChange={(e) => setNutritionText(e.target.value)} />

              <div className="grid">
                <div>
                  <label>Follow-up Date</label>
                  <input value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
                </div>
                <div>
                  <label>Follow-up Doctor</label>
                  <input value={followUpDoctor} onChange={(e) => setFollowUpDoctor(e.target.value)} />
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label>Visit Form Care Templates</label>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
                  {templates.map((t) => (
                    <label key={t.id} style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 400 }}>
                      <input
                        type="checkbox"
                        checked={selectedTemplateIds.includes(t.id)}
                        onChange={(e) =>
                          setSelectedTemplateIds((prev) =>
                            e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                          )
                        }
                        style={{ width: "auto", marginBottom: 0 }}
                      />
                      {t.name}
                    </label>
                  ))}
                </div>
                <button type="button" className="secondary" disabled={busy} onClick={handleSaveTemplates}>
                  {busy ? "Please wait..." : "Save Care Templates"}
                </button>
              </div>

              <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
                <button type="button" className="secondary" disabled={busy} onClick={handleSave}>
                  {busy ? "Please wait..." : "Save Edits"}
                </button>
                <button type="button" disabled={busy} onClick={handleApprove}>
                  {busy ? "Please wait..." : "Approve Plan"}
                </button>
              </div>
              <label>Rejection Reason (if rejecting)</label>
              <input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Reason for rejecting this draft..."
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleReject}
                style={{ background: "#b91c1c" }}
              >
                {busy ? "Please wait..." : "Reject Plan"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
