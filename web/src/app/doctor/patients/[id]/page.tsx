"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Download, FileText, Image as ImageIcon } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AppShell from "@/components/AppShell";
import CheckinHistoryStripWeb, { CheckinHistoryItem } from "@/components/CheckinHistoryStripWeb";
import PatientExtrasAndWoundsSection from "@/components/PatientExtrasAndWoundsSection";
import SectionErrorBoundary from "@/components/SectionErrorBoundary";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  Skeleton,
  StatusChip,
  Tabs,
  Textarea,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface CompletedReportItem {
  visit_id: number;
  visit_date: string;
  visit_time: string;
  nurse_name: string;
  vitals: { name: string; value: string; unit: string; highlight?: boolean }[];
  answers?: { key: string; label: string; value: string; highlight?: boolean }[];
  notes: string;
  photo_urls: string[];
}

interface TrendPoint {
  visit_id: number;
  visit_date: string;
  bp: string | null;
  bp_systolic?: number | null;
  bp_diastolic?: number | null;
  pulse: string | null;
  pulse_num?: number | null;
  weight: string | null;
  weight_num?: number | null;
  blood_sugar: string | null;
  sugar_num?: number | null;
  spo2: string | null;
  spo2_num?: number | null;
  temperature: string | null;
  temp_num?: number | null;
  alerts?: string[];
}

interface DoctorPatientDetail {
  patient?: {
    id: number;
    name?: string;
    age?: number | null;
    sex?: string;
    phone?: string;
    address?: string;
    assigned_nurse_name?: string | null;
    templates?: { id: number; slug: string; name: string }[];
  };
  approved_plan?: {
    id: number;
    status?: string;
    approved_by_name?: string;
    reviewed_at?: string | null;
    plan?: {
      visits?: { pattern?: string; dates?: string[] };
      medicines?: { name?: string; dose?: string; timing?: string; duration?: string }[];
      nutrition_advice?: string[];
      follow_up?: { date?: string; doctor?: string; notes?: string } | string;
    };
  } | null;
  files?: {
    id: number;
    file_name: string;
    mime_type: string;
    size_bytes: number;
    created_at: string;
  }[];
  visits?: {
    id: number;
    visit_date: string;
    visit_time: string;
    status: string;
    completed_at?: string | null;
    nurse_name?: string;
  }[];
  completed_reports?: CompletedReportItem[];
  vitals_trend?: TrendPoint[];
  safe_ranges?: Record<string, { min: number; max: number; unit: string }>;
  doctor_notes?: {
    id: number;
    doctor_id: number;
    doctor_name: string;
    created_at: string;
    note: string;
  }[];
}

export default function DoctorPatientDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const patientId = Number(params?.id);

  const [userName, setUserName] = useState("Doctor");
  const [activeTab, setActiveTab] = useState("summary");
  const [data, setData] = useState<DoctorPatientDetail | null>(null);
  const [checkins, setCheckins] = useState<CheckinHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [noteText, setNoteText] = useState("");
  const [busy, setBusy] = useState(false);
  const [openReportId, setOpenReportId] = useState<number | null>(null);
  const [photoSrcs, setPhotoSrcs] = useState<Record<number, string[]>>({});
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadDetail = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const [res, cRes] = await Promise.all([
        fetch(`${API_URL}/doctor/patients/${patientId}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_URL}/doctor/patients/${patientId}/checkins?days=14`, {
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => null),
      ]);
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Could not load patient record.");
        return;
      }
      const json: DoctorPatientDetail = await res.json();
      setData(json);
      if (cRes && cRes.ok) {
        setCheckins(await cRes.json());
      }
      const firstRep = json.completed_reports?.[0];
      if (firstRep) setOpenReportId(firstRep.visit_id);
    } catch {
      setError("Could not reach backend.");
    } finally {
      setLoading(false);
    }
  }, [patientId, router]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    if (patientId) loadDetail(sess.token);
  }, [loadDetail, patientId, router]);

  async function loadPhotosForReport(rep: CompletedReportItem) {
    if (photoSrcs[rep.visit_id] || rep.photo_urls.length === 0) return;
    const sess = getAdminSession();
    if (!sess) return;
    const urls: string[] = [];
    for (const path of rep.photo_urls) {
      try {
        const res = await fetch(`${API_URL}${path}`, {
          headers: { Authorization: `Bearer ${sess.token}` },
        });
        if (res.ok) {
          const blob = await res.blob();
          urls.push(URL.createObjectURL(blob));
        }
      } catch {
        // ignore individual broken image
      }
    }
    setPhotoSrcs((prev) => ({ ...prev, [rep.visit_id]: urls }));
  }

  async function handleDownloadFile(fileId: number, fileName: string) {
    const sess = getAdminSession();
    if (!sess) return;
    const res = await fetch(`${API_URL}/patients/${patientId}/files/${fileId}/download`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    });
    if (!res.ok) {
      setToast({ open: true, msg: "Could not download file.", tone: "error" });
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleAddNote(e: FormEvent) {
    e.preventDefault();
    if (busy || !noteText.trim()) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/doctor/patients/${patientId}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ note: noteText.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setToast({ open: true, msg: err.detail || "Could not save note.", tone: "error" });
        return;
      }
      setNoteText("");
      setToast({ open: true, msg: "Clinical note saved in CARE.", tone: "success" });
      await loadDetail(sess.token);
    } catch {
      setToast({ open: true, msg: "Could not reach backend.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const patient = data?.patient;
  const approvedPlan = data?.approved_plan;
  const planBody = approvedPlan?.plan;
  const medicines = Array.isArray(planBody?.medicines) ? planBody.medicines : [];
  const nutritionList = Array.isArray(planBody?.nutrition_advice) ? planBody.nutrition_advice : [];
  const followUp = planBody?.follow_up;
  const files = Array.isArray(data?.files) ? data.files : [];
  const visits = Array.isArray(data?.visits) ? data.visits : [];
  const upcomingVisits = visits.filter((v) => v.status !== "COMPLETED" && v.status !== "CANCELLED");
  const completedReports = Array.isArray(data?.completed_reports) ? data.completed_reports : [];
  const vitalsTrend = Array.isArray(data?.vitals_trend) ? data.vitals_trend : [];
  const doctorNotes = Array.isArray(data?.doctor_notes) ? data.doctor_notes : [];
  const templateList = Array.isArray(patient?.templates) ? patient.templates : [];
  const ranges = data?.safe_ranges || {};

  return (
    <AppShell
      title={patient?.name || `Patient #${patientId}`}
      userName={userName}
      role="doctor"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/doctor/patients">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-4 w-4" />
              All Patients
            </Button>
          </Link>
          <span className="text-xs text-slate-500">
            Visual red highlights show vitals outside safe ranges for review. This app never diagnoses.
          </span>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {loading || !data ? (
          <Card title="Loading Patient"><Skeleton className="h-40 w-full" /></Card>
        ) : (
          <>
            <Tabs
              tabs={[
                { key: "summary", label: "Summary" },
                { key: "plan", label: "Plan" },
                { key: "reports", label: `Reports (${completedReports.length})` },
                { key: "trends", label: "Trends" },
                { key: "files", label: `Files (${files.length})` },
                { key: "notes", label: `Notes (${doctorNotes.length})` },
              ]}
              activeKey={activeTab}
              onChange={setActiveTab}
            />

            {activeTab === "summary" && (
              <SectionErrorBoundary title="Summary">
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card title="Patient Summary">
                    <dl className="space-y-2.5 text-[15px]">
                      <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                        <dt className="text-slate-500">Age / Sex</dt>
                        <dd className="font-semibold text-slate-900 capitalize">
                          {patient?.age ?? "—"} / {patient?.sex || "—"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                        <dt className="text-slate-500">Phone</dt>
                        <dd className="font-medium text-slate-900">{patient?.phone || "—"}</dd>
                      </div>
                      <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                        <dt className="text-slate-500">Assigned Nurse</dt>
                        <dd className="font-medium text-slate-900">{patient?.assigned_nurse_name || "Unassigned"}</dd>
                      </div>
                      <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                        <dt className="text-slate-500">Care Templates</dt>
                        <dd className="flex flex-wrap justify-end gap-1.5">
                          {templateList.map((t) => (
                            <Badge key={t.id} tone="info">{t.name}</Badge>
                          ))}
                          {templateList.length === 0 && <Badge tone="neutral">General</Badge>}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-slate-500">Address</dt>
                        <dd className="text-right font-medium text-slate-900">{patient?.address || "—"}</dd>
                      </div>
                    </dl>
                  </Card>

                  <Card title="Upcoming Visits">
                    {upcomingVisits.length === 0 ? (
                      <EmptyState title="No upcoming visits" description="All scheduled visits are completed or none have been created yet." />
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {upcomingVisits.map((v) => (
                          <li key={v.id} className="flex items-center justify-between py-2.5 text-sm">
                            <div>
                              <span className="font-semibold text-slate-900">{v.visit_date}</span> at {v.visit_time}
                              <div className="text-xs text-slate-500">Nurse: {v.nurse_name || "Unassigned"}</div>
                            </div>
                            <StatusChip status={v.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                </div>

                <div className="mt-6">
                  <Card title="Daily Check-ins (How are you feeling?)">
                    <CheckinHistoryStripWeb checkins={checkins} />
                  </Card>
                </div>
              </SectionErrorBoundary>
            )}

            {activeTab === "plan" && (
              <SectionErrorBoundary title="Approved Plan">
                <Card title="Approved Care Plan (Read-Only)">
                  {!approvedPlan || !planBody ? (
                    <EmptyState icon={<FileText className="h-6 w-6" />} title="No approved plan yet" description="This patient does not have an approved care plan yet." />
                  ) : (
                    <div className="space-y-4 text-[15px]">
                      <p className="text-sm text-slate-600">
                        Plan #{approvedPlan.id} — Approved by <strong>{approvedPlan.approved_by_name || "Doctor"}</strong>
                        {approvedPlan.reviewed_at ? ` on ${new Date(approvedPlan.reviewed_at).toLocaleString()}` : ""}
                      </p>
                      <div>
                        <h4 className="text-sm font-bold uppercase text-slate-500">Medicines</h4>
                        {medicines.length === 0 ? (
                          <p className="text-slate-500">No medicines listed.</p>
                        ) : (
                          <ul className="mt-2 space-y-1.5">
                            {medicines.map((m, i) => (
                              <li key={i} className="rounded-lg bg-slate-50 px-3 py-2">
                                <strong>{m.name || "Medicine"}</strong> {m.dose ? `— ${m.dose}` : ""}{" "}
                                {m.timing ? `(${m.timing})` : ""} {m.duration ? `[${m.duration}]` : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {nutritionList.length > 0 && (
                        <div>
                          <h4 className="text-sm font-bold uppercase text-slate-500">Nutrition Advice</h4>
                          <ul className="mt-1 list-disc pl-5 space-y-1">
                            {nutritionList.map((n, i) => <li key={i}>{n}</li>)}
                          </ul>
                        </div>
                      )}
                      {followUp && (
                        <p>
                          <strong>Follow-up:</strong>{" "}
                          {typeof followUp === "string"
                            ? followUp
                            : [followUp.date, followUp.doctor, followUp.notes].filter(Boolean).join(" — ") || "—"}
                        </p>
                      )}
                    </div>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {activeTab === "reports" && (
              <SectionErrorBoundary title="Completed Visit Reports">
                <Card title="Completed Visit Reports">
                  {completedReports.length === 0 ? (
                    <EmptyState title="No completed visit reports" description="Completed nurse visit reports will appear here." />
                  ) : (
                    <div className="space-y-4">
                      {completedReports.map((rep) => {
                        const isOpen = openReportId === rep.visit_id;
                        const repVitals = Array.isArray(rep.vitals) ? rep.vitals : [];
                        const repAnswers = Array.isArray(rep.answers) ? rep.answers : [];
                        const repPhotos = Array.isArray(rep.photo_urls) ? rep.photo_urls : [];
                        const loadedImgs = photoSrcs[rep.visit_id] || [];
                        return (
                          <div key={rep.visit_id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <div className="font-semibold text-slate-900">
                                  Visit #{rep.visit_id} — {rep.visit_date} ({rep.visit_time})
                                </div>
                                <div className="text-xs text-slate-500">Nurse: {rep.nurse_name || "—"}</div>
                              </div>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  const next = isOpen ? null : rep.visit_id;
                                  setOpenReportId(next);
                                  if (next !== null) loadPhotosForReport(rep);
                                }}
                              >
                                {isOpen ? "Hide Details" : "Open Report"}
                              </Button>
                            </div>

                            {isOpen && (
                              <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
                                <div className="grid gap-3 sm:grid-cols-3">
                                  {repVitals.map((v, i) => (
                                    <div
                                      key={i}
                                      className={`rounded-lg border p-3 ${
                                        v.highlight ? "border-red-300 bg-red-50" : "border-slate-200 bg-white"
                                      }`}
                                    >
                                      <div className="text-xs text-slate-500">{v.name}</div>
                                      <div className={`mt-0.5 text-lg font-bold ${v.highlight ? "text-red-700" : "text-slate-900"}`}>
                                        {v.value} {v.unit}
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                {repAnswers.length > 0 && (
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    {repAnswers.map((a, i) => (
                                      <div
                                        key={a.key || i}
                                        className={`rounded-lg border p-3 ${
                                          a.highlight ? "border-red-300 bg-red-50" : "border-slate-200 bg-white"
                                        }`}
                                      >
                                        <div className="text-xs text-slate-500">{a.label}</div>
                                        <div className={`font-semibold ${a.highlight ? "text-red-700" : "text-slate-900"}`}>
                                          {a.value}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {rep.notes && (
                                  <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800">
                                    <strong className="text-slate-600">Nurse Notes: </strong>
                                    {rep.notes}
                                  </div>
                                )}

                                {repPhotos.length > 0 && (
                                  <div>
                                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-500">
                                      <ImageIcon className="h-4 w-4" />
                                      Photos ({repPhotos.length})
                                    </div>
                                    {loadedImgs.length === 0 ? (
                                      <Button variant="secondary" size="sm" onClick={() => loadPhotosForReport(rep)}>
                                        Load Photos
                                      </Button>
                                    ) : (
                                      <div className="flex flex-wrap gap-3">
                                        {loadedImgs.map((src, idx) => (
                                          <button
                                            key={idx}
                                            type="button"
                                            onClick={() => setLightboxSrc(src)}
                                            className="overflow-hidden rounded-lg border border-slate-200 hover:opacity-90 cursor-pointer"
                                          >
                                            <img src={src} alt={`Visit photo ${idx + 1}`} className="h-24 w-24 object-cover" />
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {activeTab === "trends" && (
              <SectionErrorBoundary title="Vitals Trends">
                {vitalsTrend.length === 0 ? (
                  <Card title="Vitals Trends">
                    <EmptyState title="No vitals trend data yet" description="Charts will appear once at least one visit report is completed." />
                  </Card>
                ) : (
                  <div className="grid gap-6 lg:grid-cols-2">
                    <Card title="Blood Pressure (mmHg)" subtitle="Shaded band: Systolic safe range (90–160)">
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={vitalsTrend}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                            <XAxis dataKey="visit_date" stroke="#64748B" />
                            <YAxis stroke="#64748B" domain={[40, 200]} />
                            <Tooltip />
                            {ranges.bp_systolic && (
                              <ReferenceArea y1={ranges.bp_systolic.min} y2={ranges.bp_systolic.max} fill="#DCFCE7" fillOpacity={0.5} />
                            )}
                            <Line type="monotone" dataKey="bp_systolic" stroke="#0F766E" strokeWidth={2.5} name="Systolic" />
                            <Line type="monotone" dataKey="bp_diastolic" stroke="#1D4ED8" strokeWidth={2.5} name="Diastolic" />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </Card>

                    <Card title="Blood Sugar (mg/dL)" subtitle="Shaded band: Safe range (70–250)">
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={vitalsTrend}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                            <XAxis dataKey="visit_date" stroke="#64748B" />
                            <YAxis stroke="#64748B" />
                            <Tooltip />
                            {ranges.blood_sugar && (
                              <ReferenceArea y1={ranges.blood_sugar.min} y2={ranges.blood_sugar.max} fill="#DCFCE7" fillOpacity={0.5} />
                            )}
                            <Line type="monotone" dataKey="sugar_num" stroke="#0F766E" strokeWidth={2.5} name="Blood Sugar" />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </Card>

                    <Card title="Pulse (bpm)" subtitle="Shaded band: Safe range (50–110)">
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={vitalsTrend}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                            <XAxis dataKey="visit_date" stroke="#64748B" />
                            <YAxis stroke="#64748B" />
                            <Tooltip />
                            {ranges.pulse && (
                              <ReferenceArea y1={ranges.pulse.min} y2={ranges.pulse.max} fill="#DCFCE7" fillOpacity={0.5} />
                            )}
                            <Line type="monotone" dataKey="pulse_num" stroke="#1D4ED8" strokeWidth={2.5} name="Pulse" />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </Card>

                    <Card title="Weight (kg) & Temperature (°F)" subtitle="Weight and temperature over completed visits">
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={vitalsTrend}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                            <XAxis dataKey="visit_date" stroke="#64748B" />
                            <YAxis stroke="#64748B" />
                            <Tooltip />
                            <Line type="monotone" dataKey="weight_num" stroke="#0F766E" strokeWidth={2.5} name="Weight (kg)" />
                            <Line type="monotone" dataKey="temp_num" stroke="#D97706" strokeWidth={2.5} name="Temp" />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </Card>
                  </div>
                )}
              </SectionErrorBoundary>
            )}

            {activeTab === "files" && (
              <SectionErrorBoundary title="Discharge Files">
                <Card title="Discharge Files">
                  {files.length === 0 ? (
                    <EmptyState title="No discharge files" description="No files have been uploaded for this patient." />
                  ) : (
                    <ul className="divide-y divide-slate-200">
                      {files.map((f) => (
                        <li key={f.id} className="flex items-center justify-between gap-3 py-3">
                          <div>
                            <div className="font-semibold text-slate-900">{f.file_name}</div>
                            <div className="text-xs text-slate-500">
                              {f.mime_type} • {new Date(f.created_at).toLocaleString()}
                            </div>
                          </div>
                          <Button variant="secondary" size="sm" onClick={() => handleDownloadFile(f.id, f.file_name)}>
                            <Download className="h-4 w-4" />
                            View / Download
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {activeTab === "notes" && (
              <SectionErrorBoundary title="Doctor Clinical Notes">
                <Card title="Doctor Clinical Notes (Doctors Only)" subtitle="Saved in CARE linked to this patient; hidden from patients, family, and nurses">
                  <form onSubmit={handleAddNote} className="mb-6 space-y-3">
                    <Textarea
                      label="Add Clinical Note"
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Write a clinical note..."
                      rows={3}
                    />
                    <Button type="submit" variant="primary" disabled={!noteText.trim()} loading={busy} loadingText="Please wait...">
                      Save Clinical Note
                    </Button>
                  </form>

                  {doctorNotes.length === 0 ? (
                    <EmptyState title="No doctor notes yet" description="Add a clinical note above to record it in CARE." />
                  ) : (
                    <ul className="divide-y divide-slate-200">
                      {doctorNotes.map((n) => (
                        <li key={n.id} className="py-3">
                          <div className="text-xs text-slate-500">
                            <strong className="text-slate-800">{n.doctor_name}</strong> (Doctor #{n.doctor_id}) •{" "}
                            {n.created_at ? new Date(n.created_at).toLocaleString() : "—"}
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-[15px] text-slate-800">{n.note}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            <PatientExtrasAndWoundsSection patientId={Number(patientId)} />
          </>
        )}
      </div>

      <Modal open={lightboxSrc !== null} title="Visit Photo" onClose={() => setLightboxSrc(null)}>
        {lightboxSrc && <img src={lightboxSrc} alt="Visit report" className="w-full rounded-lg" />}
      </Modal>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
