"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface PatientItem {
  id: number;
  care_patient_id: string;
  name: string;
  sex: string;
  year_of_birth: number | null;
  phone: string;
  address: string;
  created_at: string;
}

export default function AdminPage() {
  const router = useRouter();
  const [patients, setPatients] = useState<PatientItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [name, setName] = useState("");
  const [ageOrYear, setAgeOrYear] = useState("");
  const [ageMode, setAgeMode] = useState<"age" | "year">("age");
  const [sex, setSex] = useState("female");
  const [phone, setPhone] = useState("+91");
  const [address, setAddress] = useState("");

  const loadPatients = useCallback(async (token: string) => {
    setLoadingList(true);
    try {
      const res = await fetch(`${API_URL}/admin/patients`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to load patients");
        return;
      }
      setPatients(data);
    } catch {
      setError("Could not reach backend");
    } finally {
      setLoadingList(false);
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

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    setError("");
    setSuccess("");
    setSubmitting(true);

    const numVal = Number(ageOrYear);
    const body = {
      name,
      sex,
      phone,
      address,
      ...(ageMode === "age" ? { age: numVal } : { year_of_birth: numVal }),
    };

    try {
      const res = await fetch(`${API_URL}/admin/patients`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to register patient");
        return;
      }
      setSuccess(`Patient "${data.name}" registered (CARE ID: ${data.care_patient_id})`);
      setName("");
      setAgeOrYear("");
      setPhone("+91");
      setAddress("");
      await loadPatients(token);
    } catch {
      setError("Could not reach backend");
    } finally {
      setSubmitting(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem("vq_token");
    localStorage.removeItem("vq_user");
    router.replace("/login");
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>Admin — Patients</h1>
          <div className="muted">Register patients in CARE EMR and view registered patients</div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <Link href="/admin/visits">
            <button type="button" className="secondary">All Visits</button>
          </Link>
          <Link href="/admin/store">
            <button type="button" className="secondary">Manage Store</button>
          </Link>
          <button type="button" className="secondary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Register Patient</h2>
        {error && <div className="error">{error}</div>}
        {success && <div className="success">{success}</div>}
        <form onSubmit={handleRegister}>
          <div className="grid">
            <div>
              <label htmlFor="name">Full Name</label>
              <input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Asha Devi"
                required
              />
            </div>
            <div>
              <label htmlFor="sex">Sex</label>
              <select id="sex" value={sex} onChange={(e) => setSex(e.target.value)}>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="non_binary">Non-binary</option>
                <option value="transgender">Transgender</option>
              </select>
            </div>
            <div>
              <label htmlFor="ageMode">Age / Year of Birth</label>
              <div style={{ display: "flex", gap: 8 }}>
                <select
                  id="ageMode"
                  value={ageMode}
                  onChange={(e) => setAgeMode(e.target.value as "age" | "year")}
                  style={{ width: "45%" }}
                >
                  <option value="age">Age</option>
                  <option value="year">Birth Year</option>
                </select>
                <input
                  type="number"
                  value={ageOrYear}
                  onChange={(e) => setAgeOrYear(e.target.value)}
                  placeholder={ageMode === "age" ? "54" : "1972"}
                  required
                />
              </div>
            </div>
            <div>
              <label htmlFor="phone">Phone (+91...)</label>
              <input
                id="phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                required
              />
            </div>
          </div>

          <label htmlFor="address">Address</label>
          <textarea
            id="address"
            rows={2}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street, City, Pincode"
          />

          <button type="submit" disabled={submitting}>
            {submitting ? "Registering..." : "Register Patient"}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Patients ({patients.length})</h2>
        {loadingList ? (
          <div className="muted">Loading patients...</div>
        ) : patients.length === 0 ? (
          <div className="muted">No patients registered yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Sex</th>
                <th>Birth Year</th>
                <th>Phone</th>
                <th>Address</th>
                <th>CARE ID</th>
                <th>Files</th>
              </tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.id}>
                  <td>{p.id}</td>
                  <td>
                    <Link href={`/admin/patients/${p.id}`} style={{ color: "#0f766e", fontWeight: 500 }}>
                      {p.name}
                    </Link>
                  </td>
                  <td>{p.sex}</td>
                  <td>{p.year_of_birth ?? "-"}</td>
                  <td>{p.phone}</td>
                  <td>{p.address || "-"}</td>
                  <td className="muted">{p.care_patient_id}</td>
                  <td>
                    <Link href={`/admin/patients/${p.id}`} style={{ color: "#0f766e" }}>
                      Open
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
