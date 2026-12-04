"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import VisitReportCard from "@/components/VisitReportCard";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface CompletedReportItem {
  visit_id: number;
  visit_date: string;
  visit_time: string;
  nurse_name: string;
  vitals: { name: string; value: string; unit: string; highlight?: boolean }[];
  answers?: { key: string; label: string; value: string; highlight?: boolean }[];
  notes: string;
  photo_urls: string[];
}

interface DoctorPatientDetail {
  patient: {
    id: number;
    name: string;
    age: number;
    sex: string;
    phone: string;
    address: string;
    templates: { id: number; slug: string; name: string }[];
  };
  approved_plan: {
    id: number;
    version: number;
    approved_by_name?: string;
    approved_at?: string;
    content_json: {
      medications?: { name: string; dose?: string; timing?: string; duration?: string }[];
      nutrition?: string;
      follow_up?: string;
      notes?: string;
    };
  } | null;
  files: {
    id: number;
    file_name: string;
    mime_type: string;
    size_bytes: number;
    created_at: string;
  }[];
  visits: {
    id: number;
    visit_date: string;
    visit_time: string;
    status: string;
    nurse_name?: string;
  }[];
  completed_reports: CompletedReportItem[];
  vitals_trend: {
    visit_id: number;
    visit_date: string;
    bp: string | null;
    pulse: string | null;
    weight: string | null;
    blood_sugar: string | null;
    spo2: string | null;
    temperature: string | null;
    alerts: string[];
  }[];
  doctor_notes: {
    id: number;
    doctor_id: number;
    doctor_name: string;
    created_at: string;
    note: string;
  }[];
}

export default function DoctorPatientDetailPage() {
  const params = useParams();
  const router = useRouter();
  const patientId = Number(params.id);

  const [data, setData] = useState<DoctorPatientDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [noteText, setNoteText] = useState("");
  const [busy, setBusy] = useState(false);
  const [noteMsg, setNoteMsg] = useState("");
  const [openPhotoVisitId, setOpenPhotoVisitId] = useState<number | null>(null);

  const loadDetail = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/doctor/patients/${patientId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setError("Could not load patient record.");
        return;
      }
      setData(await res.json());
    } catch {
      setError("Could not reach backend.");
    } finally {
      setLoading(false);
    }
  }, [patientId, router]);

  useEffect(() => {
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    if (patientId) loadDetail(token);
  }, [patientId, loadDetail, router]);

  async function handleDownloadFile(fileId: number, fileName: string) {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    const res = await fetch(`${API_URL}/patients/${patientId}/files/${fileId}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setError("Could not download file.");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !noteText.trim()) return;
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setBusy(true);
    setError("");
    setNoteMsg("");
    try {
      const res = await fetch(`${API_URL}/doctor/patients/${patientId}/notes`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ note: noteText.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.detail || "Could not save clinical note.");
        return;
      }
      setNoteText("");
      setNoteMsg("Clinical note saved in CARE.");
      await loadDetail(token);
    } catch {
      setError("Could not reach backend.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>{data ? data.patient.name : `Patient #${patientId}`}</h1>
          <div className="muted">Doctor-only patient view</div>
        </div>
        <Link href="/doctor/patients">
          <button type="button" className="secondary">← All Patients</button>
        </Link>
      </div>

      {error && <div className="card error">{error}</div>}

      {loading || !data ? (
        <div className="card muted">{loading ? "Loading patient details..." : "No data"}</div>
      ) : (
        <>
          <div className="card">
            <h3>Patient Details</h3>
            <p>
              <strong>Age / Sex:</strong> {data.patient.age} / {data.patient.sex} •{" "}
              <strong>Phone:</strong> {data.patient.phone}
            </p>
            <p><strong>Address:</strong> {data.patient.address}</p>
            <p>
              <strong>Care Templates:</strong>{" "}
              {data.patient.templates.map((t) => t.name).join(", ") || "General"}
            </p>
            <p className="muted" style={{ marginTop: 8 }}>
              Visual highlights (red) indicate vitals outside configured safe ranges for doctor review. This app never diagnoses.
            </p>
          </div>

          <div className="card">
            <h3>Approved Care Plan (Read-Only)</h3>
            {!data.approved_plan ? (
              <div className="muted">No approved care plan yet.</div>
            ) : (
              <>
                <p className="muted">
                  Plan #{data.approved_plan.id} (v{data.approved_plan.version}) — Approved by{" "}
                  <strong>{data.approved_plan.approved_by_name || "Doctor"}</strong> on{" "}
                  {data.approved_plan.approved_at
                    ? new Date(data.approved_plan.approved_at).toLocaleString()
                    : "—"}
                </p>
                {data.approved_plan.content_json.medications && data.approved_plan.content_json.medications.length > 0 && (
                  <ul style={{ marginTop: 8, paddingLeft: 20 }}>
                    {data.approved_plan.content_json.medications.map((m, idx) => (
                      <li key={idx}>
                        <strong>{m.name}</strong> {m.dose ? `— ${m.dose}` : ""} {m.timing ? `(${m.timing})` : ""}{" "}
                        {m.duration ? `[${m.duration}]` : ""}
                      </li>
                    ))}
                  </ul>
                )}
                {data.approved_plan.content_json.nutrition && (
                  <p style={{ marginTop: 8 }}><strong>Nutrition:</strong> {data.approved_plan.content_json.nutrition}</p>
                )}
                {data.approved_plan.content_json.follow_up && (
                  <p style={{ marginTop: 4 }}><strong>Follow-up:</strong> {data.approved_plan.content_json.follow_up}</p>
                )}
              </>
            )}
          </div>

          <div className="card">
            <h3>Discharge Files</h3>
            {data.files.length === 0 ? (
              <div className="muted">No files uploaded.</div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Type</th>
                    <th>Uploaded</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.files.map((f) => (
                    <tr key={f.id}>
                      <td>{f.file_name}</td>
                      <td className="muted">{f.mime_type}</td>
                      <td className="muted">{new Date(f.created_at).toLocaleString()}</td>
                      <td>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => handleDownloadFile(f.id, f.file_name)}
                        >
                          View / Download
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h3>Vitals Trend</h3>
            {data.vitals_trend.length === 0 ? (
              <div className="muted">No completed visit vitals yet.</div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>BP (mmHg)</th>
                    <th>Pulse</th>
                    <th>Weight</th>
                    <th>Blood Sugar</th>
                    <th>SpO2</th>
                    <th>Temp</th>
                  </tr>
                </thead>
                <tbody>
                  {data.vitals_trend.map((pt) => (
                    <tr key={pt.visit_id}>
                      <td>{pt.visit_date}</td>
                      <td style={pt.alerts.includes("Blood pressure") ? { color: "#b91c1c", fontWeight: 700 } : undefined}>
                        {pt.bp || "—"}
                      </td>
                      <td style={pt.alerts.includes("Pulse") ? { color: "#b91c1c", fontWeight: 700 } : undefined}>
                        {pt.pulse || "—"}
                      </td>
                      <td>{pt.weight || "—"}</td>
                      <td style={pt.alerts.includes("Blood sugar") ? { color: "#b91c1c", fontWeight: 700 } : undefined}>
                        {pt.blood_sugar || "—"}
                      </td>
                      <td style={pt.alerts.includes("Oxygen level (SpO2)") ? { color: "#b91c1c", fontWeight: 700 } : undefined}>
                        {pt.spo2 || "—"}
                      </td>
                      <td style={pt.alerts.includes("Body temperature") ? { color: "#b91c1c", fontWeight: 700 } : undefined}>
                        {pt.temperature || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h3>Visit History & Completed Reports</h3>
            {data.visits.length === 0 ? (
              <div className="muted">No visits scheduled.</div>
            ) : (
              <table style={{ marginBottom: 16 }}>
                <thead>
                  <tr>
                    <th>Visit</th>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Nurse</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.visits.map((v) => (
                    <tr key={v.id}>
                      <td>#{v.id}</td>
                      <td>{v.visit_date}</td>
                      <td>{v.visit_time}</td>
                      <td>{v.nurse_name || "Unassigned"}</td>
                      <td><strong>{v.status}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {data.completed_reports.map((rep) => (
              <div key={rep.visit_id} className="card" style={{ marginTop: 14, background: "#f9fafb" }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <strong>
                    Visit #{rep.visit_id} — {rep.visit_date} ({rep.visit_time}) • Nurse: {rep.nurse_name || "—"}
                  </strong>
                  {rep.photo_urls.length > 0 && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setOpenPhotoVisitId(openPhotoVisitId === rep.visit_id ? null : rep.visit_id)}
                    >
                      {openPhotoVisitId === rep.visit_id ? "Hide Photos" : `View Photos (${rep.photo_urls.length})`}
                    </button>
                  )}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 8 }}>
                  {rep.vitals.map((v, i) => (
                    <div key={i}>
                      <span className="muted">{v.name}: </span>
                      <strong style={v.highlight ? { color: "#b91c1c" } : undefined}>
                        {v.value} {v.unit}
                      </strong>
                    </div>
                  ))}
                </div>
                {rep.answers && rep.answers.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 8 }}>
                    {rep.answers.map((a, i) => (
                      <div key={a.key || i}>
                        <span className="muted">{a.label}: </span>
                        <strong style={a.highlight ? { color: "#b91c1c" } : undefined}>{a.value}</strong>
                      </div>
                    ))}
                  </div>
                )}
                {rep.notes && (
                  <div style={{ marginTop: 8 }}>
                    <span className="muted">Nurse notes: </span>
                    {rep.notes}
                  </div>
                )}
                {openPhotoVisitId === rep.visit_id && (
                  <div style={{ marginTop: 10 }}>
                    <VisitReportCard visitId={rep.visit_id} onClose={() => setOpenPhotoVisitId(null)} />
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="card">
            <h3>Doctor Clinical Notes (Doctors Only)</h3>
            <p className="muted" style={{ marginBottom: 10 }}>
              Saved in CARE linked to this patient. Not visible to patients, family members, or nurses.
            </p>
            <form onSubmit={handleAddNote} style={{ marginBottom: 16 }}>
              <textarea
                rows={3}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Write a clinical note..."
                style={{ width: "100%", padding: 10, marginBottom: 8 }}
              />
              <button type="submit" disabled={busy || !noteText.trim()}>
                {busy ? "Please wait..." : "Save Clinical Note"}
              </button>
              {noteMsg && <span style={{ marginLeft: 12, color: "#0f766e", fontWeight: 600 }}>{noteMsg}</span>}
            </form>

            {data.doctor_notes.length === 0 ? (
              <div className="muted">No doctor notes recorded yet.</div>
            ) : (
              data.doctor_notes.map((n) => (
                <div key={n.id} style={{ padding: "10px 0", borderTop: "1px solid #e5e7eb" }}>
                  <div className="muted" style={{ fontSize: 13 }}>
                    <strong>{n.doctor_name}</strong> (Doctor #{n.doctor_id}) •{" "}
                    {new Date(n.created_at).toLocaleString()}
                  </div>
                  <div style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{n.note}</div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
