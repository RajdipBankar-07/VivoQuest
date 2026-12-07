"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, SlidersHorizontal, UserCheck, UserPlus } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Column,
  Drawer,
  EmptyState,
  Input,
  Skeleton,
  StatusChip,
  Table,
  Tabs,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface NurseProfileData {
  service_zones: string[];
  city: string;
  skills: string[];
  languages: string[];
  gender: string;
  max_visits_per_day: number;
  is_active: boolean;
}

interface NurseRow {
  id: number;
  full_name: string;
  email: string;
  visits_today?: number;
  visits_this_week?: number;
  profile?: NurseProfileData;
}

interface UnavailabilityRow {
  id: number;
  nurse_id: number;
  start_at: string;
  end_at: string;
  type: string;
  reason: string;
  status: string;
  decided_at: string | null;
}

interface DayAvailEntry {
  nurse_id: number;
  full_name: string;
  visits_count: number;
  max_visits_per_day: number;
  busy_windows: { start: string; end: string; kind: string }[];
}

function getWeekDates(): string[] {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < 7; i++) {
    const dt = new Date(d);
    dt.setDate(d.getDate() + i);
    out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

export default function AdminNursesPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [tab, setTab] = useState("nurses");
  const [nurses, setNurses] = useState<NurseRow[]>([]);
  const [leaves, setLeaves] = useState<UnavailabilityRow[]>([]);
  const [weeklyAvail, setWeeklyAvail] = useState<Record<string, DayAvailEntry[]>>({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [tempCredsBanner, setTempCredsBanner] = useState("");

  // Edit profile drawer
  const [editNurse, setEditNurse] = useState<NurseRow | null>(null);
  const [zonesText, setZonesText] = useState("");
  const [cityText, setCityText] = useState("Mumbai");
  const [skillsText, setSkillsText] = useState("");
  const [langsText, setLangsText] = useState("");
  const [genderText, setGenderText] = useState("");
  const [maxVisits, setMaxVisits] = useState("6");

  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const weekDates = getWeekDates();

  const loadNurses = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [nRes, lRes] = await Promise.all([
        fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/unavailability`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (nRes.status === 401 || nRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (nRes.ok) setNurses(await nRes.json());
      if (lRes.ok) setLeaves(await lRes.json());

      const avEntries = await Promise.all(
        weekDates.map(async (dt) => {
          const r = await fetch(`${API_URL}/admin/nurses/availability?date=${dt}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          return [dt, r.ok ? await r.json() : []] as const;
        })
      );
      const map: Record<string, DayAvailEntry[]> = {};
      for (const [dt, list] of avEntries) map[dt] = list;
      setWeeklyAvail(map);
    } catch {
      setToast({ open: true, msg: "Could not load nurses.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadNurses(sess.token);
  }, [loadNurses, router]);

  async function handleAddNurse(e: FormEvent) {
    e.preventDefault();
    const sess = getAdminSession();
    if (!sess) return;
    setFormError("");
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/admin/users`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fullName.trim(), email: email.trim(), role: "nurse" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.detail || "Could not create nurse account.");
        return;
      }
      setTempCredsBanner(
        `Nurse account created for ${data.email}. Temporary password: ${data.temporary_password} (shown once).`
      );
      setDrawerOpen(false);
      setFullName("");
      setEmail("");
      setToast({ open: true, msg: "Nurse account created.", tone: "success" });
      await loadNurses(sess.token);
    } catch {
      setFormError("Could not connect to backend.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!editNurse || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("save-profile");
    try {
      const res = await fetch(`${API_URL}/admin/nurses/${editNurse.id}/profile`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          service_zones: zonesText.split(",").map((s) => s.trim()).filter(Boolean),
          city: cityText.trim() || "Mumbai",
          skills: skillsText.split(",").map((s) => s.trim()).filter(Boolean),
          languages: langsText.split(",").map((s) => s.trim()).filter(Boolean),
          gender: genderText.trim(),
          max_visits_per_day: Math.max(1, Number(maxVisits) || 6),
          is_active: true,
        }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not save nurse profile.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Updated profile for ${editNurse.full_name}.`, tone: "success" });
      setEditNurse(null);
      await loadNurses(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLeaveDecision(unavailId: number, status: "APPROVED" | "REJECTED") {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`leave-${unavailId}`);
    try {
      const res = await fetch(`${API_URL}/admin/unavailability/${unavailId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not update leave request.", tone: "error" });
        return;
      }
      const d = await res.json();
      const count = Array.isArray(d.affected_visit_ids) ? d.affected_visit_ids.length : 0;
      setToast({
        open: true,
        msg: `Leave ${status.toLowerCase()}${count > 0 ? ` (${count} affected visit(s) marked cover needed)` : ""}.`,
        tone: "success",
      });
      await loadNurses(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  const columns: Column<NurseRow>[] = [
    {
      key: "name",
      header: "Nurse",
      render: (n) => (
        <div className="flex items-center gap-3">
          <Avatar name={n.full_name} size="sm" />
          <div>
            <div className="font-semibold text-slate-900">{n.full_name}</div>
            <div className="text-xs text-slate-500">{n.email}</div>
          </div>
        </div>
      ),
    },
    {
      key: "zones",
      header: "Zones & Skills",
      render: (n) => (
        <div className="text-xs text-slate-700 space-y-1">
          <div>Zones: {n.profile?.service_zones?.join(", ") || n.profile?.city || "Mumbai"}</div>
          <div>Skills: {n.profile?.skills?.join(", ") || "general"}</div>
          <div>Langs: {n.profile?.languages?.join(", ") || "en"}</div>
        </div>
      ),
    },
    {
      key: "today",
      header: "Load / Cap",
      render: (n) => (
        <div className="flex items-center gap-2">
          <Badge tone={(n.visits_today || 0) > 0 ? "info" : "neutral"}>
            Today {n.visits_today ?? 0}/{n.profile?.max_visits_per_day ?? 6}
          </Badge>
          <Badge tone="neutral">Week {n.visits_this_week ?? 0}</Badge>
        </div>
      ),
    },
    {
      key: "actions",
      header: "Profile",
      render: (n) => (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setEditNurse(n);
            setZonesText((n.profile?.service_zones || []).join(", "));
            setCityText(n.profile?.city || "Mumbai");
            setSkillsText((n.profile?.skills || []).join(", "));
            setLangsText((n.profile?.languages || []).join(", "));
            setGenderText(n.profile?.gender || "");
            setMaxVisits(String(n.profile?.max_visits_per_day ?? 6));
          }}
        >
          <SlidersHorizontal className="h-3.5 w-3.5 mr-1" />
          Edit
        </Button>
      ),
    },
  ];

  return (
    <AppShell
      title="Nurses, Leave & Availability"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        {tempCredsBanner && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-5 py-4 text-sm font-semibold text-emerald-900">
            {tempCredsBanner}
          </div>
        )}

        <Tabs
          activeKey={tab}
          onChange={setTab}
          tabs={[
            { key: "nurses", label: `Nurses & Profiles (${nurses.length})` },
            {
              key: "leave",
              label: `Leave Requests (${leaves.filter((l) => l.status === "REQUESTED").length})`,
            },
            { key: "weekly", label: "Weekly Availability" },
          ]}
        />

        {tab === "nurses" ? (
          <Card
            title="Active Nurses"
            subtitle="Zones, skills, languages, max visits/day, and workload"
            action={
              <Button variant="primary" onClick={() => setDrawerOpen(true)}>
                <UserPlus className="h-4 w-4" />
                Add Nurse
              </Button>
            }
          >
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : nurses.length === 0 ? (
              <EmptyState
                icon={<UserCheck className="h-6 w-6" />}
                title="No active nurses"
                description="Add a nurse account to start assigning home visits."
              />
            ) : (
              <Table columns={columns} rows={nurses} rowKey={(n) => n.id} />
            )}
          </Card>
        ) : tab === "leave" ? (
          <Card title="Nurse Leave & Unavailability Requests">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : leaves.length === 0 ? (
              <p className="text-sm text-slate-500">No leave requests submitted yet.</p>
            ) : (
              <div className="space-y-3">
                {leaves.map((l) => {
                  const nurseName = nurses.find((n) => n.id === l.nurse_id)?.full_name || `Nurse #${l.nurse_id}`;
                  const isBusy = busyKey === `leave-${l.id}`;
                  return (
                    <div
                      key={l.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">{nurseName}</span>
                          <Badge tone="neutral">{l.type}</Badge>
                          <StatusChip status={l.status} />
                        </div>
                        <div className="text-xs text-slate-600 mt-1">
                          {l.start_at.slice(0, 10)} → {l.end_at.slice(0, 10)}
                          {l.reason ? ` · ${l.reason}` : ""}
                        </div>
                      </div>
                      {l.status === "REQUESTED" ? (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busyKey !== null}
                            onClick={() => handleLeaveDecision(l.id, "REJECTED")}
                          >
                            Reject
                          </Button>
                          <Button
                            size="sm"
                            disabled={busyKey !== null}
                            onClick={() => handleLeaveDecision(l.id, "APPROVED")}
                          >
                            {isBusy ? "Saving..." : "Approve"}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        ) : (
          <Card title="7-Day Nurse Availability">
            {loading ? (
              <Skeleton className="h-32 w-full" />
            ) : (
              <div className="grid gap-3 md:grid-cols-7">
                {weekDates.map((dt) => {
                  const dayList = weeklyAvail[dt] || [];
                  return (
                    <div key={dt} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {dt}
                      </div>
                      {dayList.map((e) => (
                        <div key={e.nurse_id} className="rounded-lg border border-slate-200 bg-white p-2 text-xs">
                          <div className="font-semibold text-slate-900 truncate">{e.full_name}</div>
                          <div className="text-slate-600">
                            {e.visits_count}/{e.max_visits_per_day} visits
                          </div>
                          {e.busy_windows.some((w) => w.kind === "UNAVAILABLE") ? (
                            <span className="text-red-600 font-semibold">Unavailable</span>
                          ) : (
                            <span className="text-emerald-700 font-semibold">Available</span>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}
      </div>

      <Drawer open={drawerOpen} title="Add Nurse User" onClose={() => setDrawerOpen(false)}>
        <form onSubmit={handleAddNurse} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
              {formError}
            </div>
          )}
          <Input label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Nurse Ananya" required />
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ananya@vivoquest.com" required />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={submitting} loadingText="Please wait...">
              Create Nurse
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={editNurse !== null}
        title={editNurse ? `Edit Profile · ${editNurse.full_name}` : "Edit Profile"}
        onClose={() => !busyKey && setEditNurse(null)}
      >
        <form onSubmit={handleSaveProfile} className="space-y-3">
          <Input label="City" value={cityText} onChange={(e) => setCityText(e.target.value)} />
          <Input label="Service Zones (comma-separated)" value={zonesText} onChange={(e) => setZonesText(e.target.value)} placeholder="Bandra, Khar" />
          <Input label="Skills (comma-separated)" value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="general, diabetes_bp, wound_post_op" />
          <Input label="Languages (comma-separated)" value={langsText} onChange={(e) => setLangsText(e.target.value)} placeholder="en, mr, hi" />
          <Input label="Gender" value={genderText} onChange={(e) => setGenderText(e.target.value)} placeholder="female" />
          <Input label="Max Visits Per Day" type="number" value={maxVisits} onChange={(e) => setMaxVisits(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busyKey !== null} onClick={() => setEditNurse(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busyKey !== null}>
              {busyKey === "save-profile" ? "Saving..." : "Save Profile"}
            </Button>
          </div>
        </form>
      </Drawer>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
