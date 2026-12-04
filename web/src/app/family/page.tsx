"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import VisitReportCard from "@/components/VisitReportCard";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface VisitItem {
  id: number;
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_name: string;
}

export default function FamilyPage() {
  const router = useRouter();
  const [patientName, setPatientName] = useState("");
  const [visits, setVisits] = useState<VisitItem[]>([]);
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const loadAll = useCallback(async (token: string) => {
    try {
      const meRes = await fetch(`${API_URL}/family/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (meRes.status === 401) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (meRes.status === 403) {
        setError("Access denied: your family consent has been removed or not granted.");
        return;
      }
      const me = await meRes.json();
      setPatientName(me.patient_name || "");

      const vRes = await fetch(`${API_URL}/visits`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (vRes.ok) setVisits(await vRes.json());
    } catch {
      setError("Could not reach backend");
    }
  }, [router]);

  useEffect(() => {
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    loadAll(token);
  }, [loadAll, router]);

  function handleLogout() {
    localStorage.removeItem("vq_token");
    localStorage.removeItem("vq_user");
    router.replace("/login");
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>Family View (Read-Only)</h1>
          <div className="muted">
            {patientName ? `Viewing visits and completed reports for ${patientName}` : "Read-only access"}
          </div>
        </div>
        <button type="button" className="secondary" onClick={handleLogout}>
          Logout
        </button>
      </div>

      {error && <div className="error">{error}</div>}

      {reportVisitId !== null && (
        <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />
      )}

      <div className="card">
        <h2>Visit Schedule ({visits.length})</h2>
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
                <th>Report</th>
              </tr>
            </thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.id}>
                  <td>{v.visit_date}</td>
                  <td>{v.visit_time}</td>
                  <td>{v.nurse_name || "-"}</td>
                  <td><strong>{v.status}</strong></td>
                  <td>
                    {v.status === "COMPLETED" ? (
                      <button type="button" className="secondary" onClick={() => setReportVisitId(v.id)}>
                        View Report
                      </button>
                    ) : (
                      <span className="muted">-</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
