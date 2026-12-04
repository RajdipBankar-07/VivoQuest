"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const MAX_BYTES = 10 * 1024 * 1024;

interface PatientDetail {
  id: number;
  care_patient_id: string;
  patient_user_id: number | null;
  patient_user_email: string | null;
  patient_user_name: string | null;
  assigned_nurse_id: number | null;
  price_per_visit: number | null;
  total_price: number | null;
  visit_count: number;
  template_ids: number[];
  name: string;
  sex: string;
  year_of_birth: number | null;
  phone: string;
  address: string;
}

interface PatientFileItem {
  id: number;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

interface CarePlanItem {
  id: number;
  file_id: number;
  status: string;
  rejection_reason: string;
  created_at: string;
}

interface NurseItem {
  id: number;
  email: string;
  full_name: string;
}

interface PatientUserItem {
  id: number;
  email: string;
  full_name: string;
}

interface VisitItem {
  id: number;
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_name: string;
  price: number | null;
}

interface CareTemplateItem {
  id: number;
  slug: string;
  name: string;
  description: string;
}

export default function PatientDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const patientId = params.id;

  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [files, setFiles] = useState<PatientFileItem[]>([]);
  const [plans, setPlans] = useState<CarePlanItem[]>([]);
  const [nurses, setNurses] = useState<NurseItem[]>([]);
  const [patientUsers, setPatientUsers] = useState<PatientUserItem[]>([]);
  const [templates, setTemplates] = useState<CareTemplateItem[]>([]);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<number[]>([]);
  const [visits, setVisits] = useState<VisitItem[]>([]);
  const [selectedNurseId, setSelectedNurseId] = useState<string>("");
  const [selectedPatientUserId, setSelectedPatientUserId] = useState<string>("");
  const [pricePerVisit, setPricePerVisit] = useState<string>("");
  const [totalPrice, setTotalPrice] = useState<string>("");

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [draftingFileId, setDraftingFileId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadData = useCallback(async (token: string) => {
    try {
      const [pRes, fRes, plRes, nRes, puRes, tRes, vRes] = await Promise.all([
        fetch(`${API_URL}/admin/patients/${patientId}`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/patients/${patientId}/files`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/patients/${patientId}/plans`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/patient-users`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/care-templates`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/visits?patient_id=${patientId}`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (pRes.status === 401 || pRes.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (!pRes.ok) {
        setError("Patient not found");
        return;
      }
      const pData: PatientDetail = await pRes.json();
      setPatient(pData);
      setSelectedTemplateIds(pData.template_ids || []);
      if (pData.assigned_nurse_id) setSelectedNurseId(String(pData.assigned_nurse_id));
      if (pData.patient_user_id) setSelectedPatientUserId(String(pData.patient_user_id));
      if (pData.price_per_visit != null) setPricePerVisit(String(pData.price_per_visit));
      if (pData.total_price != null) setTotalPrice(String(pData.total_price));
      if (fRes.ok) setFiles(await fRes.json());
      if (plRes.ok) setPlans(await plRes.json());
      if (nRes.ok) {
        const nList: NurseItem[] = await nRes.json();
        setNurses(nList);
        if (!pData.assigned_nurse_id && nList.length > 0) setSelectedNurseId(String(nList[0].id));
      }
      if (puRes.ok) {
        const puList: PatientUserItem[] = await puRes.json();
        setPatientUsers(puList);
        if (!pData.patient_user_id && puList.length > 0) setSelectedPatientUserId(String(puList[0].id));
      }
      if (tRes.ok) setTemplates(await tRes.json());
      if (vRes.ok) setVisits(await vRes.json());
    } catch {
      setError("Could not reach backend");
    }
  }, [patientId, router]);

  useEffect(() => {
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    loadData(token);
  }, [loadData, router]);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;
    if (selectedFile.size > MAX_BYTES) {
      setError("File exceeds 10 MB limit");
      return;
    }
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setError("");
    setSuccess("");
    setUploading(true);
    const formData = new FormData();
    formData.append("file", selectedFile);
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/files`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Upload failed");
        return;
      }
      setSuccess(`Uploaded "${data.file_name}"`);
      setSelectedFile(null);
      await loadData(token);
    } catch {
      setError("Could not reach backend");
    } finally {
      setUploading(false);
    }
  }

  async function handleDownload(fileId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setError("");
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError("Failed to download file");
        return;
      }
      const blob = await res.blob();
      window.open(URL.createObjectURL(blob), "_blank", "noopener,noreferrer");
    } catch {
      setError("Could not download file");
    }
  }

  async function handleCreateDraft(fileId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setError("");
    setSuccess("");
    setDraftingFileId(fileId);
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/files/${fileId}/draft-plan`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to create draft plan");
        return;
      }
      setSuccess(`Draft plan #${data.id} created (status: ${data.status}).`);
      await loadData(token);
    } catch {
      setError("Could not reach backend");
    } finally {
      setDraftingFileId(null);
    }
  }

  async function handleCreateVisits(planId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/plans/${planId}/create-visits`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to create visits");
        return;
      }
      setSuccess(`Created ${data.length} UNASSIGNED visits from plan #${planId}.`);
      await loadData(token);
    } catch {
      setError("Could not reach backend");
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignNurse(e: FormEvent) {
    e.preventDefault();
    const token = localStorage.getItem("vq_token");
    if (!token || !selectedNurseId) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/patients/${patientId}/assign-nurse`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ nurse_id: Number(selectedNurseId) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to assign nurse");
        return;
      }
      if (data.proposed_count === 0) {
        setSuccess("No visits created yet. Create visits first.");
      } else {
        setSuccess(`Nurse assigned. ${data.proposed_count} visits moved to PROPOSED.`);
      }
      await loadData(token);
    } catch {
      setError("Could not reach backend");
    } finally {
      setBusy(false);
    }
  }

  async function handleLinkPatientUser(e: FormEvent) {
    e.preventDefault();
    const token = localStorage.getItem("vq_token");
    if (!token || !selectedPatientUserId) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/patients/${patientId}/link-user`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ user_id: Number(selectedPatientUserId) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to link patient login");
        return;
      }
      setSuccess("Patient login linked.");
      await loadData(token);
    } catch {
      setError("Could not reach backend");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTemplates(e: FormEvent) {
    e.preventDefault();
    const token = localStorage.getItem("vq_token");
    if (!token || busy) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/templates`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ template_ids: selectedTemplateIds }),
      });
      if (!res.ok) {
        setError("Failed to save care templates");
        return;
      }
      setSuccess("Care templates updated.");
      await loadData(token);
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePricing(e: FormEvent) {
    e.preventDefault();
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const body = {
        price_per_visit: Number(pricePerVisit || 0),
        total_price: totalPrice !== "" ? Number(totalPrice) : null,
      };
      const res = await fetch(`${API_URL}/admin/patients/${patientId}/pricing`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to update pricing");
        return;
      }
      setSuccess(`Pricing saved: Rs ${data.price_per_visit}/visit, Total Rs ${data.total_price}.`);
      await loadData(token);
    } catch {
      setError("Could not reach backend");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <Link href="/admin" style={{ color: "#0f766e", fontSize: 14 }}>
            &larr; Back to Patients
          </Link>
          <h1 style={{ marginTop: 8 }}>{patient ? patient.name : "Patient"}</h1>
          {patient && (
            <div className="muted">
              Sex: {patient.sex} | Birth Year: {patient.year_of_birth ?? "-"} | Phone: {patient.phone} | CARE ID:{" "}
              {patient.care_patient_id}
            </div>
          )}
        </div>
        <Link href="/admin/visits">
          <button type="button" className="secondary">All Visits</button>
        </Link>
      </div>

      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      <div className="card">
        <h2>Upload Discharge Summary</h2>
        <p className="muted" style={{ marginBottom: 12 }}>
          Accepted formats: PDF, JPG, PNG, WEBP (max 10 MB).
        </p>
        <form onSubmit={handleUpload}>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            required
          />
          <button type="submit" disabled={uploading || !selectedFile}>
            {uploading ? "Please wait..." : "Upload File"}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Uploaded Files ({files.length})</h2>
        {files.length === 0 ? (
          <div className="muted">No files uploaded yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>File Name</th>
                <th>Type</th>
                <th>Size</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td>{f.file_name}</td>
                  <td>{f.mime_type}</td>
                  <td>{(f.size_bytes / 1024).toFixed(1)} KB</td>
                  <td style={{ display: "flex", gap: 8 }}>
                    <button type="button" className="secondary" onClick={() => handleDownload(f.id)}>
                      View / Download
                    </button>
                    <button
                      type="button"
                      disabled={draftingFileId === f.id}
                      onClick={() => handleCreateDraft(f.id)}
                    >
                      {draftingFileId === f.id ? "Please wait..." : "Create Draft Plan"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Care Plans ({plans.length})</h2>
        {!plans.some((pl) => pl.status === "APPROVED") && (
          <div className="muted" style={{ marginBottom: 10 }}>
            Create visits needs an approved plan. Waiting for doctor approval.
          </div>
        )}
        {plans.length === 0 ? (
          <div className="muted">No plans created yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Plan ID</th>
                <th>Status</th>
                <th>Rejection Reason</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((pl) => (
                <tr key={pl.id}>
                  <td>#{pl.id}</td>
                  <td><strong>{pl.status}</strong></td>
                  <td>{pl.rejection_reason || "-"}</td>
                  <td>
                    {pl.status === "APPROVED" ? (
                      <button type="button" disabled={busy} onClick={() => handleCreateVisits(pl.id)}>
                        {busy ? "Please wait..." : "Create Visits"}
                      </button>
                    ) : (
                      <span className="muted">Waiting for doctor approval</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="grid">
        <div className="card">
          <h2>Link Patient Login</h2>
          <div className="muted" style={{ marginBottom: 10 }}>
            Currently linked:{" "}
            {patient?.patient_user_email
              ? `${patient.patient_user_name} (${patient.patient_user_email})`
              : "Not linked yet"}
          </div>
          <form onSubmit={handleLinkPatientUser}>
            <label htmlFor="patientUserSelect">Patient Login</label>
            <select
              id="patientUserSelect"
              value={selectedPatientUserId}
              onChange={(e) => setSelectedPatientUserId(e.target.value)}
              required
            >
              {patientUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} ({u.email})
                </option>
              ))}
            </select>
            <button type="submit" disabled={busy || patientUsers.length === 0}>
              {busy ? "Please wait..." : "Save Patient Login"}
            </button>
          </form>
        </div>

        <div className="card">
          <h2>Assign Nurse</h2>
          <form onSubmit={handleAssignNurse}>
            <label htmlFor="nurseSelect">Nurse</label>
            <select
              id="nurseSelect"
              value={selectedNurseId}
              onChange={(e) => setSelectedNurseId(e.target.value)}
              required
            >
              {nurses.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.full_name} ({n.email})
                </option>
              ))}
            </select>
            <button type="submit" disabled={busy || nurses.length === 0}>
              {busy ? "Please wait..." : "Assign Nurse & Propose Visits"}
            </button>
          </form>
        </div>

        <div className="card">
          <h2>Pricing ({visits.length} visits)</h2>
          <form onSubmit={handleSavePricing}>
            <label htmlFor="ppv">Price per Visit (Rs)</label>
            <input
              id="ppv"
              type="number"
              min={0}
              value={pricePerVisit}
              onChange={(e) => {
                const v = e.target.value;
                setPricePerVisit(v);
                if (v !== "") setTotalPrice(String(Number(v) * visits.length));
              }}
              required
            />
            <label htmlFor="tot">Total Price (Rs)</label>
            <input
              id="tot"
              type="number"
              min={0}
              value={totalPrice}
              onChange={(e) => setTotalPrice(e.target.value)}
            />
            <button type="submit" disabled={busy}>
              {busy ? "Please wait..." : "Save Pricing"}
            </button>
          </form>
        </div>
      </div>

      <div className="card">
        <h2>Care Templates (Visit Form)</h2>
        <div className="muted" style={{ marginBottom: 10 }}>
          If none selected, the nurse gets the General template.
        </div>
        <form onSubmit={handleSaveTemplates}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8, marginBottom: 12 }}>
            {templates.map((t) => (
              <label key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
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
                <span><strong>{t.name}</strong></span>
              </label>
            ))}
          </div>
          <button type="submit" disabled={busy}>
            {busy ? "Please wait..." : "Save Care Templates"}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Patient Visits ({visits.length})</h2>
        {visits.length === 0 ? (
          <div className="muted">No visits scheduled yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Time</th>
                <th>Nurse</th>
                <th>Status</th>
                <th>Price</th>
              </tr>
            </thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.id}>
                  <td>{v.visit_date}</td>
                  <td>{v.visit_time}</td>
                  <td>{v.nurse_name || "Unassigned"}</td>
                  <td><strong>{v.status}</strong></td>
                  <td>{v.price != null ? `Rs ${v.price}` : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
