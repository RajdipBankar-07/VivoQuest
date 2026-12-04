"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import SectionErrorBoundary from "@/components/SectionErrorBoundary";
import VisitReportCard from "@/components/VisitReportCard";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface VisitItem {
  id: number;
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_name: string;
  nurse_accepted: boolean;
  patient_accepted: boolean;
  completed_at?: string | null;
  change_reason: string;
}

interface ReminderItem {
  id: number;
  reminder_type: string;
  title: string;
  dose: string;
  timing: string;
  time_of_day: string;
  duration: string;
  advice_text: string;
  done_today: boolean;
}

interface FamilyItem {
  id: number;
  full_name: string;
  email: string;
  can_view_plan: boolean;
  can_tick_reminders: boolean;
  created_at: string;
}

interface NotificationItem {
  id: number;
  text: string;
  is_read: boolean;
  created_at: string;
}

interface ApprovedPlanItem {
  id: number;
  status: string;
  plan: {
    visits: { pattern: string };
    medicines: { name: string; dose: string; timing: string; duration: string }[];
    nutrition_advice: string[];
    follow_up: { date: string; doctor: string };
  };
}

export default function PatientPage() {
  const router = useRouter();
  const [patientId, setPatientId] = useState<number | null>(null);
  const [visits, setVisits] = useState<VisitItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [family, setFamily] = useState<FamilyItem[]>([]);
  const [plans, setPlans] = useState<ApprovedPlanItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");

  const [famName, setFamName] = useState("");
  const [famEmail, setFamEmail] = useState("");
  const [canViewPlan, setCanViewPlan] = useState(false);
  const [canTickReminders, setCanTickReminders] = useState(false);
  const [tempPasswordMsg, setTempPasswordMsg] = useState("");

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadAll = useCallback(async (token: string) => {
    try {
      const meRes = await fetch(`${API_URL}/patient/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (meRes.status === 401 || meRes.status === 403) {
        localStorage.removeItem("vq_token");
        router.replace("/login");
        return;
      }
      if (!meRes.ok) {
        setError("No patient record is linked to this login yet.");
        return;
      }
      const me = await meRes.json();
      setPatientId(me.id);

      const [vRes, rRes, fRes, pRes, nRes] = await Promise.all([
        fetch(`${API_URL}/visits`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/reminders`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/patients/${me.id}/family`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/patients/${me.id}/plans`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/notifications`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (vRes.ok) setVisits(await vRes.json());
      if (rRes.ok) setReminders(await rRes.json());
      if (fRes.ok) setFamily(await fRes.json());
      if (pRes.ok) setPlans(await pRes.json());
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
    if (!token || busyKey) return;
    setError("");
    setSuccess("");
    setBusyKey(`acc-${visitId}`);
    try {
      const res = await fetch(`${API_URL}/visits/${visitId}/accept`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Could not accept");
        return;
      }
      setSuccess(`Visit #${visitId} status: ${data.status}`);
      await loadAll(token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePropose(e: FormEvent, visitId: number) {
    e.preventDefault();
    const token = localStorage.getItem("vq_token");
    if (!token || busyKey) return;
    setError("");
    setSuccess("");
    setBusyKey(`prop-${visitId}`);
    try {
      const res = await fetch(`${API_URL}/visits/${visitId}/propose-time`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ visit_date: newDate, visit_time: newTime, reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Could not propose time");
        return;
      }
      setSuccess(`Proposed new time for Visit #${visitId}`);
      setEditingId(null);
      setReason("");
      await loadAll(token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDoneReminder(remId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token || busyKey) return;
    setBusyKey(`rem-${remId}`);
    try {
      await fetch(`${API_URL}/reminders/${remId}/done`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      await loadAll(token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleInviteFamily(e: FormEvent) {
    e.preventDefault();
    const token = localStorage.getItem("vq_token");
    if (!token || !patientId || busyKey) return;
    setError("");
    setSuccess("");
    setTempPasswordMsg("");
    setBusyKey("invite-fam");
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/family`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          full_name: famName,
          email: famEmail,
          can_view_plan: canViewPlan,
          can_tick_reminders: canTickReminders,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Could not add family member");
        return;
      }
      setTempPasswordMsg(
        `Added ${data.full_name} (${data.email}). Temporary password (shown once): ${data.temporary_password}`
      );
      setFamName("");
      setFamEmail("");
      setCanViewPlan(false);
      setCanTickReminders(false);
      await loadAll(token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleFamilyPerm(f: FamilyItem, field: "can_view_plan" | "can_tick_reminders", value: boolean) {
    const token = localStorage.getItem("vq_token");
    if (!token || !patientId || busyKey) return;
    setBusyKey(`perm-${f.id}`);
    try {
      await fetch(`${API_URL}/patients/${patientId}/family/${f.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          can_view_plan: field === "can_view_plan" ? value : f.can_view_plan,
          can_tick_reminders: field === "can_tick_reminders" ? value : f.can_tick_reminders,
        }),
      });
      await loadAll(token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemoveFamily(consentId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token || !patientId || busyKey) return;
    setError("");
    setBusyKey(`rem-fam-${consentId}`);
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/family/${consentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError("Could not remove family member");
        return;
      }
      setSuccess("Family access removed.");
      await loadAll(token);
    } finally {
      setBusyKey(null);
    }
  }

  async function markRead(notifId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token || busyKey) return;
    setBusyKey(`notif-${notifId}`);
    try {
      await fetch(`${API_URL}/notifications/${notifId}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      await loadAll(token);
    } finally {
      setBusyKey(null);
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
          <h1>Patient Portal</h1>
          <div className="muted">Visits, reminders, approved plan, reports, and family consent</div>
        </div>
        <div className="row">
          <button type="button" className="secondary" onClick={() => router.push("/store")}>
            Store
          </button>
          <button type="button" className="secondary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}
      {tempPasswordMsg && <div className="success">{tempPasswordMsg}</div>}

      {reportVisitId !== null && (
        <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />
      )}

      <div className="card">
        <h2>Today&apos;s Reminders ({reminders.length})</h2>
        {reminders.length === 0 ? (
          <div className="muted">No active reminders yet (created once a plan is approved).</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Details</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {reminders.map((r) => (
                <tr key={r.id}>
                  <td>{r.reminder_type}</td>
                  <td>
                    {r.reminder_type === "medicine" ? (
                      <>
                        <strong>{r.title}</strong>
                        {r.time_of_day ? ` (${r.time_of_day})` : ""} — {r.dose}, {r.timing} ({r.duration})
                      </>
                    ) : (
                      r.advice_text
                    )}
                  </td>
                  <td>
                    {r.done_today ? (
                      <span style={{ color: "#065f46", fontWeight: 600 }}>Done today</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyKey === `rem-${r.id}`}
                        onClick={() => handleDoneReminder(r.id)}
                      >
                        {busyKey === `rem-${r.id}` ? "Please wait..." : "Mark Done"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>My Visits ({visits.length})</h2>
        {visits.length === 0 ? (
          <div className="muted">No visits scheduled yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Date &amp; Time</th>
                <th>Nurse</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.id}>
                  <td>
                    {v.visit_date} at {v.visit_time}
                  </td>
                  <td>{v.nurse_name || "-"}</td>
                  <td>
                    <strong>
                      {v.status === "COMPLETED"
                        ? `Completed${v.completed_at ? ` (${new Date(v.completed_at).toLocaleDateString()})` : ""}`
                        : v.status}
                    </strong>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {v.status !== "COMPLETED" && v.status !== "CANCELLED" && v.status !== "UNASSIGNED" && (
                        <>
                          <button
                            type="button"
                            disabled={busyKey === `acc-${v.id}`}
                            onClick={() => handleAccept(v.id)}
                          >
                            {busyKey === `acc-${v.id}` ? "Please wait..." : "Accept"}
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            disabled={busyKey === `prop-${v.id}`}
                            onClick={() => {
                              setEditingId(editingId === v.id ? null : v.id);
                              setNewDate(v.visit_date);
                              setNewTime(v.visit_time);
                            }}
                          >
                            Propose New Time
                          </button>
                        </>
                      )}
                      {v.status === "COMPLETED" && (
                        <button type="button" className="secondary" onClick={() => setReportVisitId(v.id)}>
                          View Report
                        </button>
                      )}
                    </div>
                    {editingId === v.id && (
                      <form onSubmit={(e) => handlePropose(e, v.id)} style={{ marginTop: 8 }}>
                        <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
                        <input value={newTime} onChange={(e) => setNewTime(e.target.value)} required />
                        <input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="Reason for time change"
                          required
                        />
                        <button type="submit" disabled={busyKey === `prop-${v.id}`}>
                          {busyKey === `prop-${v.id}` ? "Please wait..." : "Send Proposal"}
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

      <SectionErrorBoundary title="Approved Care Plan">
        <div className="card">
          <h2>Approved Care Plan</h2>
          {plans.length === 0 || !plans[0]?.plan ? (
            <div className="muted">No approved care plan yet.</div>
          ) : (
            <div>
              <div><strong>Visits:</strong> {plans[0]?.plan?.visits?.pattern || "—"}</div>
              <div style={{ marginTop: 6 }}>
                <strong>Follow-up:</strong> {plans[0]?.plan?.follow_up?.date || "—"} with {plans[0]?.plan?.follow_up?.doctor || "—"}
              </div>
            </div>
          )}
        </div>
      </SectionErrorBoundary>

      <div className="card">
        <h2>Family Members ({family.length}/6)</h2>
        <form onSubmit={handleInviteFamily} style={{ marginBottom: 16 }}>
          <div className="grid">
            <input
              placeholder="Family member name"
              value={famName}
              onChange={(e) => setFamName(e.target.value)}
              required
            />
            <input
              type="email"
              placeholder="Family member email"
              value={famEmail}
              onChange={(e) => setFamEmail(e.target.value)}
              required
            />
          </div>
          <div style={{ display: "flex", gap: 20, marginBottom: 12, flexWrap: "wrap" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 400 }}>
              <input
                type="checkbox"
                checked={canViewPlan}
                onChange={(e) => setCanViewPlan(e.target.checked)}
                style={{ width: "auto", marginBottom: 0 }}
              />
              Can see medicines and plan
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 400 }}>
              <input
                type="checkbox"
                checked={canTickReminders}
                onChange={(e) => setCanTickReminders(e.target.checked)}
                style={{ width: "auto", marginBottom: 0 }}
              />
              Can tick reminders as done
            </label>
          </div>
          <button type="submit" disabled={busyKey === "invite-fam" || family.length >= 6}>
            {busyKey === "invite-fam" ? "Please wait..." : "Add Family Member"}
          </button>
        </form>
        {family.length === 0 ? (
          <div className="muted">No family members added.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Permissions</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {family.map((f) => (
                <tr key={f.id}>
                  <td>{f.full_name}</td>
                  <td>{f.email}</td>
                  <td>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 400 }}>
                      <input
                        type="checkbox"
                        checked={f.can_view_plan}
                        disabled={busyKey === `perm-${f.id}`}
                        onChange={(e) => handleToggleFamilyPerm(f, "can_view_plan", e.target.checked)}
                        style={{ width: "auto", marginBottom: 0 }}
                      />
                      Plan
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 400 }}>
                      <input
                        type="checkbox"
                        checked={f.can_tick_reminders}
                        disabled={busyKey === `perm-${f.id}`}
                        onChange={(e) => handleToggleFamilyPerm(f, "can_tick_reminders", e.target.checked)}
                        style={{ width: "auto", marginBottom: 0 }}
                      />
                      Reminders
                    </label>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="secondary"
                      disabled={busyKey === `rem-fam-${f.id}`}
                      onClick={() => handleRemoveFamily(f.id)}
                    >
                      {busyKey === `rem-fam-${f.id}` ? "Please wait..." : "Remove"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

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
                  <td>
                    {!n.is_read ? (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busyKey === `notif-${n.id}`}
                        onClick={() => markRead(n.id)}
                      >
                        {busyKey === `notif-${n.id}` ? "Please wait..." : "Mark Read"}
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
    </div>
  );
}
