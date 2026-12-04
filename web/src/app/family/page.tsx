"use client";

import { useCallback, useEffect, useState } from "react";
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
}

interface ReminderItem {
  id: number;
  reminder_type: string;
  title: string;
  dose: string;
  timing: string;
  time_of_day: string;
  advice_text: string;
  done_today: boolean;
}

interface PlanItem {
  id: number;
  approved_by_name: string;
  reviewed_at: string | null;
  plan: {
    medicines: { name: string; dose: string; timing: string; duration: string }[];
    nutrition_advice: string[];
    follow_up: { date: string; doctor: string };
  };
}

export default function FamilyPage() {
  const router = useRouter();
  const [patientName, setPatientName] = useState("");
  const [canViewPlan, setCanViewPlan] = useState(false);
  const [canTickReminders, setCanTickReminders] = useState(false);
  const [visits, setVisits] = useState<VisitItem[]>([]);
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [reportVisitId, setReportVisitId] = useState<number | null>(null);
  const [busyRemId, setBusyRemId] = useState<number | null>(null);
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
      setCanViewPlan(Boolean(me.can_view_plan));
      setCanTickReminders(Boolean(me.can_tick_reminders));

      const vRes = await fetch(`${API_URL}/visits`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (vRes.ok) setVisits(await vRes.json());

      if (me.can_view_plan) {
        const pRes = await fetch(`${API_URL}/patients/${me.patient_id}/plans`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (pRes.ok) setPlans(await pRes.json());
      } else {
        setPlans([]);
      }

      if (me.can_tick_reminders) {
        const rRes = await fetch(`${API_URL}/reminders`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (rRes.ok) setReminders(await rRes.json());
      } else {
        setReminders([]);
      }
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

  async function handleDoneReminder(remId: number) {
    const token = localStorage.getItem("vq_token");
    if (!token || busyRemId !== null) return;
    setBusyRemId(remId);
    try {
      await fetch(`${API_URL}/reminders/${remId}/done`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      await loadAll(token);
    } finally {
      setBusyRemId(null);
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
          <h1>Family View</h1>
          <div className="muted">
            {patientName ? `Viewing visits and completed reports for ${patientName}` : "Read-only access"}
          </div>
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

      {reportVisitId !== null && (
        <VisitReportCard visitId={reportVisitId} onClose={() => setReportVisitId(null)} />
      )}

      {canTickReminders && (
        <div className="card">
          <h2>Today&apos;s Reminders ({reminders.length})</h2>
          <table>
            <tbody>
              {reminders.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.reminder_type === "medicine"
                      ? `${r.title}${r.time_of_day ? ` (${r.time_of_day})` : ""} — ${r.dose}, ${r.timing}`
                      : r.advice_text}
                  </td>
                  <td>
                    {r.done_today ? (
                      <span style={{ color: "#065f46", fontWeight: 600 }}>Done today</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyRemId === r.id}
                        onClick={() => handleDoneReminder(r.id)}
                      >
                        {busyRemId === r.id ? "Please wait..." : "Mark Done"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canViewPlan && plans.length > 0 && (
        <SectionErrorBoundary title="Approved Care Plan">
          <div className="card">
            <h2>Approved Care Plan</h2>
            <div className="muted" style={{ marginBottom: 8 }}>
              Approved by {plans[0]?.approved_by_name || "Doctor"} on{" "}
              {plans[0]?.reviewed_at ? new Date(plans[0].reviewed_at).toLocaleDateString() : "-"}
            </div>
            {(Array.isArray(plans[0]?.plan?.medicines) ? plans[0].plan.medicines : []).length === 0 ? (
              <div className="muted">No medicines listed.</div>
            ) : (
              (plans[0]?.plan?.medicines || []).map((m, i) => (
                <div key={i}>
                  <strong>{m.name || "Medicine"}</strong> — {m.dose || "—"}, {m.timing || "—"} ({m.duration || "—"})
                </div>
              ))
            )}
          </div>
        </SectionErrorBoundary>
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
