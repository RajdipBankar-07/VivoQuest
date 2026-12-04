"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface VisitItem {
  id: number;
  patient_id: number;
  nurse_name: string;
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_accepted: boolean;
  patient_accepted: boolean;
  change_reason: string;
}

interface NotificationItem {
  id: number;
  text: string;
  is_read: boolean;
  created_at: string;
}

export default function VisitHandshakeView({ role }: { role: "nurse" | "patient" }) {
  const router = useRouter();
  const [visits, setVisits] = useState<VisitItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadAll = useCallback(async (token: string) => {
    try {
      const [vRes, nRes] = await Promise.all([
        fetch(`${API_URL}/visits`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/notifications`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (vRes.status === 401 || vRes.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (vRes.ok) setVisits(await vRes.json());
      if (nRes.ok) setNotifications(await nRes.json());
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

  async function handleAccept(visitId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token || busyId === visitId) return;
    setError("");
    setSuccess("");
    setBusyId(visitId);
    try {
      const res = await fetch(`${API_URL}/visits/${visitId}/accept`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Could not accept visit");
        return;
      }
      setSuccess(`Visit #${visitId} status: ${data.status}`);
      await loadAll(token);
    } finally {
      setBusyId(null);
    }
  }

  async function handlePropose(e: FormEvent, visitId: number) {
    e.preventDefault();
    const token = localStorage.getItem("vq_token");
    if (!token || busyId === visitId) return;
    setError("");
    setSuccess("");
    setBusyId(visitId);
    try {
      const res = await fetch(`${API_URL}/visits/${visitId}/propose-time`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ visit_date: newDate, visit_time: newTime, reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Could not propose new time");
        return;
      }
      setSuccess(`New time proposed for Visit #${visitId}. Waiting for the other side.`);
      setEditingId(null);
      setReason("");
      await loadAll(token);
    } finally {
      setBusyId(null);
    }
  }

  async function markRead(notifId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    await fetch(`${API_URL}/notifications/${notifId}/read`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    await loadAll(token);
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
          <h1>{role === "nurse" ? "Nurse — My Visits" : "Patient — My Visits"}</h1>
          <div className="muted">Accept proposed visits or suggest another date and time</div>
        </div>
        <button type="button" className="secondary" onClick={handleLogout}>
          Logout
        </button>
      </div>

      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      <div className="card">
        <h2>Notifications ({notifications.filter((n) => !n.is_read).length} unread)</h2>
        {notifications.length === 0 ? (
          <div className="muted">No notifications yet.</div>
        ) : (
          <table>
            <tbody>
              {notifications.map((n) => (
                <tr key={n.id}>
                  <td style={{ fontWeight: n.is_read ? 400 : 600 }}>{n.text}</td>
                  <td className="muted">{new Date(n.created_at).toLocaleString()}</td>
                  <td>
                    {!n.is_read ? (
                      <button type="button" className="secondary" onClick={() => markRead(n.id)}>
                        Mark Read
                      </button>
                    ) : (
                      <span className="muted">Read</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Visits ({visits.length})</h2>
        {visits.length === 0 ? (
          <div className="muted">No visits assigned yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Visit</th>
                <th>Date &amp; Time</th>
                <th>Status</th>
                <th>Handshake</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.id}>
                  <td>#{v.id} (Patient #{v.patient_id})</td>
                  <td>
                    {v.visit_date} at {v.visit_time}
                    {v.change_reason && <div className="muted">Note: {v.change_reason}</div>}
                  </td>
                  <td><strong>{v.status}</strong></td>
                  <td className="muted">
                    Nurse: {v.nurse_accepted ? "Yes" : "No"} | Patient: {v.patient_accepted ? "Yes" : "No"}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 8, marginBottom: editingId === v.id ? 8 : 0 }}>
                      <button type="button" disabled={busyId === v.id} onClick={() => handleAccept(v.id)}>
                        {busyId === v.id ? "Please wait..." : "Accept"}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busyId === v.id}
                        onClick={() => {
                          setEditingId(editingId === v.id ? null : v.id);
                          setNewDate(v.visit_date);
                          setNewTime(v.visit_time);
                        }}
                      >
                        Propose New Time
                      </button>
                    </div>
                    {editingId === v.id && (
                      <form onSubmit={(e) => handlePropose(e, v.id)} style={{ marginTop: 8 }}>
                        <input
                          type="date"
                          value={newDate}
                          onChange={(e) => setNewDate(e.target.value)}
                          required
                        />
                        <input
                          value={newTime}
                          onChange={(e) => setNewTime(e.target.value)}
                          placeholder="e.g. 04:00 PM"
                          required
                        />
                        <input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="Reason for time change"
                          required
                        />
                        <button type="submit" disabled={busyId === v.id}>
                          {busyId === v.id ? "Please wait..." : "Send Proposal"}
                        </button>
                      </form>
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
