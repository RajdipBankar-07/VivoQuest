"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface DoctorPlanRow {
  id: number;
  patient_id: number;
  patient_name: string;
  file_name: string;
  status: string;
  created_at: string;
}

export default function DoctorDashboardPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<DoctorPlanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadPlans = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/doctor/plans`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setError("Failed to load plans");
        return;
      }
      setPlans(await res.json());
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
    loadPlans(token);
  }, [loadPlans, router]);

  function handleLogout() {
    localStorage.removeItem("vq_token");
    localStorage.removeItem("vq_user");
    router.replace("/login");
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>Doctor — Care Plan Review</h1>
          <div className="muted">Review draft plans against the original discharge summary</div>
        </div>
        <div className="row">
          <Link href="/doctor/patients">
            <button type="button">My Patients</button>
          </Link>
          <button type="button" className="secondary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>

      <div className="card">
        {error && <div className="error">{error}</div>}
        {loading ? (
          <div className="muted">Loading plans...</div>
        ) : plans.length === 0 ? (
          <div className="muted">No care plans found.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Plan</th>
                <th>Patient</th>
                <th>Source File</th>
                <th>Status</th>
                <th>Created</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id}>
                  <td>#{p.id}</td>
                  <td>{p.patient_name || `Patient #${p.patient_id}`}</td>
                  <td>{p.file_name}</td>
                  <td><strong>{p.status}</strong></td>
                  <td className="muted">{new Date(p.created_at).toLocaleString()}</td>
                  <td>
                    <Link href={`/doctor/plans/${p.id}`} style={{ color: "#0f766e", fontWeight: 500 }}>
                      {p.status === "DRAFT" ? "Review" : "View"}
                    </Link>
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
