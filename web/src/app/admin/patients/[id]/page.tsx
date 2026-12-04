"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const MAX_BYTES = 10 * 1024 * 1024;

interface PatientDetail {
  id: number;
  care_patient_id: string;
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

export default function PatientDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const patientId = params.id;

  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [files, setFiles] = useState<PatientFileItem[]>([]);
  const [plans, setPlans] = useState<CarePlanItem[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [draftingFileId, setDraftingFileId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadData = useCallback(async (token: string) => {
    try {
      const [pRes, fRes, plRes] = await Promise.all([
        fetch(`${API_URL}/admin/patients/${patientId}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_URL}/patients/${patientId}/files`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_URL}/patients/${patientId}/plans`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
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
      setPatient(await pRes.json());
      if (fRes.ok) setFiles(await fRes.json());
      if (plRes.ok) setPlans(await plRes.json());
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
    if (!token) {
      router.replace("/login");
      return;
    }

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
    if (!token) {
      router.replace("/login");
      return;
    }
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
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      setError("Could not download file");
    }
  }

  async function handleCreateDraft(fileId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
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
      setSuccess(`Draft plan #${data.id} created (status: ${data.status}). Waiting for doctor review.`);
      await loadData(token);
    } catch {
      setError("Could not reach backend");
    } finally {
      setDraftingFileId(null);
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
      </div>

      <div className="card">
        <h2>Upload Discharge Summary</h2>
        <p className="muted" style={{ marginBottom: 12 }}>
          Accepted formats: PDF, JPG, PNG, WEBP (max 10 MB).
        </p>
        {error && <div className="error">{error}</div>}
        {success && <div className="success">{success}</div>}
        <form onSubmit={handleUpload}>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            required
          />
          <button type="submit" disabled={uploading || !selectedFile}>
            {uploading ? "Uploading..." : "Upload File"}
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
                <th>Uploaded At</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td>{f.file_name}</td>
                  <td>{f.mime_type}</td>
                  <td>{(f.size_bytes / 1024).toFixed(1)} KB</td>
                  <td className="muted">{new Date(f.created_at).toLocaleString()}</td>
                  <td style={{ display: "flex", gap: 8 }}>
                    <button type="button" className="secondary" onClick={() => handleDownload(f.id)}>
                      View / Download
                    </button>
                    <button
                      type="button"
                      disabled={draftingFileId === f.id}
                      onClick={() => handleCreateDraft(f.id)}
                    >
                      {draftingFileId === f.id ? "Creating..." : "Create Draft Plan"}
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
        {plans.length === 0 ? (
          <div className="muted">No plans created yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Plan ID</th>
                <th>Status</th>
                <th>Rejection Reason</th>
                <th>Created At</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((pl) => (
                <tr key={pl.id}>
                  <td>#{pl.id}</td>
                  <td><strong>{pl.status}</strong></td>
                  <td>{pl.rejection_reason || "-"}</td>
                  <td className="muted">{new Date(pl.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
