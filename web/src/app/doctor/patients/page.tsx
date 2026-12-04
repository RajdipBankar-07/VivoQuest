"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface DoctorPatientRow {
  id: number;
  name: string;
  age: number;
  sex: string;
  phone: string;
  address: string;
  latest_plan_status: string | null;
  visit_count: number;
  completed_visit_count: number;
}

export default function DoctorPatientsPage() {
  const router = useRouter();
  const [patients, setPatients] = useState<DoctorPatientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadPatients = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/doctor/patients`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setError("Failed to load patients");
        return;
      }
      setPatients(await res.json());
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
    loadPatients(token);
  }, [loadPatients, router]);

  function handleLogout() {
    localStorage.removeItem("vq_token");
    localStorage.removeItem("vq_user");
    router.replace("/login");
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>Doctor — Patients</h1>
          <div className="muted">View patient history, approved plans, vitals trends, and clinical notes</div>
        </div>
        <div className="row">
          <Link href="/doctor">
            <button type="button" className="secondary">Plan Reviews</button>
          </Link>
          <button type="button" className="secondary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>

      <div className="card">
        {error && <div className="error">{error}</div>}
        {loading ? (
          <div className="muted">Loading patients...</div>
        ) : patients.length === 0 ? (
          <div className="muted">No patients found.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Age / Sex</th>
                <th>Phone</th>
                <th>Latest Plan</th>
                <th>Visits</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.id}>
                  <td>#{p.id}</td>
                  <td><strong>{p.name}</strong></td>
                  <td>{p.age} / {p.sex}</td>
                  <td>{p.phone}</td>
                  <td>{p.latest_plan_status || "None"}</td>
                  <td>{p.completed_visit_count} / {p.visit_count} completed</td>
                  <td>
                    <Link href={`/doctor/patients/${p.id}`}>
                      <button type="button">Open</button>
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
