"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const STATUSES = [
  "ALL",
  "UNASSIGNED",
  "PROPOSED",
  "NURSE_ACCEPTED",
  "PATIENT_ACCEPTED",
  "CONFIRMED",
  "CANCELLED",
  "COMPLETED",
];

interface VisitRow {
  id: number;
  patient_id: number;
  plan_id: number;
  nurse_name: string;
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_accepted: boolean;
  patient_accepted: boolean;
  price: number | null;
}

export default function AdminVisitsPage() {
  const router = useRouter();
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadVisits = useCallback(async (token: string, filter: string) => {
    setLoading(true);
    try {
      const qs = filter && filter !== "ALL" ? `?status_filter=${filter}` : "";
      const res = await fetch(`${API_URL}/visits${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setError("Failed to load visits");
        return;
      }
      setVisits(await res.json());
    } catch {
      setError("Could not reach backend");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    loadVisits(token, statusFilter);
  }, [loadVisits, router, statusFilter]);

  return (
    <div className="container">
      <div className="header">
        <div>
          <Link href="/admin" style={{ color: "#0f766e", fontSize: 14 }}>
            &larr; Back to Patients
          </Link>
          <h1 style={{ marginTop: 8 }}>Admin — All Visits ({visits.length})</h1>
        </div>
        <div style={{ width: 220 }}>
          <label htmlFor="statusFilter">Filter by Status</label>
          <select
            id="statusFilter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ marginBottom: 0 }}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="card">
        {error && <div className="error">{error}</div>}
        {loading ? (
          <div className="muted">Loading visits...</div>
        ) : visits.length === 0 ? (
          <div className="muted">No visits found.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Patient</th>
                <th>Nurse</th>
                <th>Date</th>
                <th>Time</th>
                <th>Status</th>
                <th>Handshake</th>
                <th>Price</th>
              </tr>
            </thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.id}>
                  <td>#{v.id}</td>
                  <td>
                    <Link href={`/admin/patients/${v.patient_id}`} style={{ color: "#0f766e" }}>
                      Patient #{v.patient_id}
                    </Link>
                  </td>
                  <td>{v.nurse_name || "Unassigned"}</td>
                  <td>{v.visit_date}</td>
                  <td>{v.visit_time}</td>
                  <td><strong>{v.status}</strong></td>
                  <td className="muted">
                    Nurse: {v.nurse_accepted ? "Yes" : "No"} | Patient: {v.patient_accepted ? "Yes" : "No"}
                  </td>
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
