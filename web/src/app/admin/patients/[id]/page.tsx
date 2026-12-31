"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ClipboardList, Clock, Download, FileText, FileUp, Mail, MapPin, Phone, ShieldAlert, Stethoscope, UploadCloud, User } from "lucide-react";
import AppShell from "@/components/AppShell";
import PatientExtrasAndWoundsSection from "@/components/PatientExtrasAndWoundsSection";
import SectionErrorBoundary from "@/components/SectionErrorBoundary";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Select,
  Skeleton,
  StatusChip,
  Tabs,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface PatientDetail {
  id: number;
  care_patient_id: string;
  name: string;
  sex: string;
  year_of_birth?: number;
  phone: string;
  address: string;
  city?: string;
  service_zone?: string;
  patient_user_id?: number | null;
  patient_user_email?: string | null;
  assigned_nurse_id?: number | null;
  assigned_nurse_name?: string | null;
  assigned_nurse_phone?: string | null;
  price_per_visit?: number | null;
  total_price?: number | null;
  template_ids?: number[];
  location?: { home_lat?: number; home_lng?: number; label?: string } | null;
}

interface PatientFile {
  id: number;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

interface CarePlanRow {
  id: number;
  file_id: number;
  status: string;
  rejection_reason?: string;
  created_at: string;
}

interface VisitRow {
  id: number;
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_name?: string;
  completed_at?: string | null;
}

interface UserOption {
  id: number;
  full_name: string;
  email: string;
}

interface CareTemplateItem {
  id: number;
  name: string;
  description: string;
}

interface FamilyRow {
  id?: number;
  consent_id?: number;
  family_user_id: number;
  full_name: string;
  email: string;
  relation?: string;
  is_legal_guardian?: boolean;
  guardian_document_ref?: string;
  guardian_verified_at?: string | null;
  can_view_plan: boolean;
  can_tick_reminders: boolean;
  can_view_charges?: boolean;
  consented_at?: string;
}

export default function AdminPatientDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const patientId = Number(params?.id);

  const [userName, setUserName] = useState("VivoQuest Admin");
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [files, setFiles] = useState<PatientFile[]>([]);
  const [plans, setPlans] = useState<CarePlanRow[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [patientUsers, setPatientUsers] = useState<UserOption[]>([]);
  const [templates, setTemplates] = useState<CareTemplateItem[]>([]);
  const [family, setFamily] = useState<FamilyRow[]>([]);

  const [selectedTemplateIds, setSelectedTemplateIds] = useState<number[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [pricePerVisit, setPricePerVisit] = useState("");

  const [famName, setFamName] = useState("");
  const [famEmail, setFamEmail] = useState("");
  const [famTempPw, setFamTempPw] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<FamilyRow | null>(null);

  const [guardName, setGuardName] = useState("");
  const [guardEmail, setGuardEmail] = useState("");
  const [guardRelation, setGuardRelation] = useState("Son");
  const [guardDocRef, setGuardDocRef] = useState("");
  const [guardDocsChecked, setGuardDocsChecked] = useState(false);
  const [editingGuardian, setEditingGuardian] = useState<FamilyRow | null>(null);
  const [editGuardDocRef, setEditGuardDocRef] = useState("");
  const [editGuardRelation, setEditGuardRelation] = useState("Other");

  const [emgName, setEmgName] = useState("");
  const [emgPhone, setEmgPhone] = useState("");
  const [emgEmail, setEmgEmail] = useState("");
  const [emgRelation, setEmgRelation] = useState("");
  const [emgConsent, setEmgConsent] = useState(false);

  const loadAll = useCallback(async (token: string) => {
    setLoading(true);
    setError("");
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [pRes, fRes, plRes, puRes, tRes, vRes, famRes, emgRes] = await Promise.all([
        fetch(`${API_URL}/admin/patients/${patientId}`, { headers }),
        fetch(`${API_URL}/patients/${patientId}/files`, { headers }),
        fetch(`${API_URL}/patients/${patientId}/plans`, { headers }),
        fetch(`${API_URL}/admin/patient-users`, { headers }),
        fetch(`${API_URL}/care-templates`, { headers }),
        fetch(`${API_URL}/visits?patient_id=${patientId}`, { headers }),
        fetch(`${API_URL}/patients/${patientId}/family`, { headers }),
        fetch(`${API_URL}/admin/patients/${patientId}/emergency-contact`, { headers }),
      ]);
      if (pRes.status === 401 || pRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!pRes.ok) {
        setError("Patient not found.");
        return;
      }
      const pData: PatientDetail = await pRes.json();
      setPatient(pData);
      setSelectedTemplateIds(Array.isArray(pData.template_ids) ? pData.template_ids : []);
      setSelectedUserId(pData.patient_user_id ? String(pData.patient_user_id) : "");
      setPricePerVisit(pData.price_per_visit ? String(pData.price_per_visit) : "");

      if (fRes.ok) setFiles(await fRes.json());
      if (plRes.ok) setPlans(await plRes.json());
      if (puRes.ok) setPatientUsers(await puRes.json());
      if (tRes.ok) setTemplates(await tRes.json());
      if (vRes.ok) setVisits(await vRes.json());
      if (famRes.ok) setFamily(await famRes.json());
      if (emgRes.ok) {
        const emg = await emgRes.json();
        setEmgName(emg.emergency_contact_name || "");
        setEmgPhone(emg.emergency_contact_phone || "");
        setEmgEmail(emg.emergency_contact_email || "");
        setEmgRelation(emg.emergency_contact_relation || "");
        setEmgConsent(Boolean(emg.emergency_contact_consent));
      }
    } catch {
      setError("Could not load patient details.");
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
    if (patientId) loadAll(sess.token);
  }, [loadAll, patientId, router]);

  function showToast(msg: string, tone: "success" | "error" = "success") {
    setToast({ open: true, msg, tone });
  }

  async function handleSaveTemplates() {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("templates");
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/templates`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ template_ids: selectedTemplateIds }),
      });
      if (!res.ok) throw new Error("Failed to save care templates");
      showToast("Care templates saved.");
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleUploadFile(fileToUpload: File | null) {
    if (!fileToUpload || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("upload");
    try {
      const fd = new FormData();
      fd.append("file", fileToUpload);
      const res = await fetch(`${API_URL}/patients/${patientId}/files`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Upload failed");
      setSelectedFile(null);
      showToast(`Uploaded "${fileToUpload.name}" to CARE.`);
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Upload failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDownloadFile(fileId: number, fileName: string) {
    const sess = getAdminSession();
    if (!sess) return;
    const res = await fetch(`${API_URL}/patients/${patientId}/files/${fileId}/download`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    });
    if (!res.ok) {
      showToast("Could not download file.", "error");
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

  async function handleCreateDraft(fileId: number) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`draft-${fileId}`);
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/files/${fileId}/draft-plan`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not create draft plan");
      showToast(`Draft Plan #${data.id} created.`);
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateVisits(planId: number) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`visits-${planId}`);
    try {
      const res = await fetch(`${API_URL}/admin/plans/${planId}/create-visits`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        const det = data?.detail;
        const msg = det && typeof det === "object" ? det.message : det;
        throw new Error(msg || "Could not create visits");
      }
      showToast(`Created ${Array.isArray(data) ? data.length : 0} scheduled visits.`);
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLinkUser(e: FormEvent) {
    e.preventDefault();
    if (!selectedUserId || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("link-user");
    try {
      const res = await fetch(`${API_URL}/admin/patients/${patientId}/link-user`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ user_id: Number(selectedUserId) }),
      });
      if (!res.ok) throw new Error("Could not link login user");
      showToast("Patient login linked.");
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleInviteFamily(e: FormEvent) {
    e.preventDefault();
    if (!famName.trim() || !famEmail.trim() || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("invite-fam");
    setFamTempPw("");
    try {
      const res = await fetch(`${API_URL}/patients/${patientId}/family`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ full_name: famName.trim(), email: famEmail.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not add family member");
      setFamTempPw(`Temporary password for ${data.email}: ${data.temporary_password}`);
      setFamName("");
      setFamEmail("");
      showToast("Family member added.");
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRevokeFamily() {
    if (!revokeTarget || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("revoke-fam");
    try {
      const targetId = revokeTarget.id ?? revokeTarget.consent_id;
      const endpoint = revokeTarget.is_legal_guardian
        ? `${API_URL}/admin/patients/${patientId}/legal-guardian/${targetId}`
        : `${API_URL}/patients/${patientId}/family/${targetId}`;
      const res = await fetch(endpoint, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) throw new Error("Could not revoke access");
      setRevokeTarget(null);
      showToast(revokeTarget.is_legal_guardian ? "Legal guardian removed." : "Family access revoked.");
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAddGuardian(e: FormEvent) {
    e.preventDefault();
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("add-guard");
    try {
      const res = await fetch(`${API_URL}/admin/patients/${patientId}/legal-guardian`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({
          full_name: guardName.trim(),
          email: guardEmail.trim(),
          relation: guardRelation,
          document_ref: guardDocRef.trim(),
          documents_checked: guardDocsChecked,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not add legal guardian");
      setGuardName("");
      setGuardEmail("");
      setGuardDocRef("");
      setGuardDocsChecked(false);
      showToast("Legal guardian verified and added.");
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleUpdateGuardian(e: FormEvent) {
    e.preventDefault();
    if (!editingGuardian || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("edit-guard");
    try {
      const targetId = editingGuardian.id ?? editingGuardian.consent_id;
      const res = await fetch(`${API_URL}/admin/patients/${patientId}/legal-guardian/${targetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({
          relation: editGuardRelation,
          document_ref: editGuardDocRef.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not update legal guardian");
      setEditingGuardian(null);
      showToast("Legal guardian updated.");
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveEmergencyContact(e: FormEvent) {
    e.preventDefault();
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("save-emg");
    try {
      const res = await fetch(`${API_URL}/admin/patients/${patientId}/emergency-contact`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({
          emergency_contact_name: emgName.trim(),
          emergency_contact_phone: emgPhone.trim(),
          emergency_contact_email: emgEmail.trim() || null,
          emergency_contact_relation: emgRelation.trim(),
          emergency_contact_consent: emgConsent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not save emergency contact");
      showToast("Emergency contact saved.");
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSavePricing(e: FormEvent) {
    e.preventDefault();
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("pricing");
    try {
      const res = await fetch(`${API_URL}/admin/patients/${patientId}/pricing`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ price_per_visit: Number(pricePerVisit) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not update pricing");
      showToast("Pricing updated.");
      await loadAll(sess.token);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  const approvedPlan = plans.find((p) => p.status === "APPROVED");

  return (
    <AppShell
      title={patient?.name || `Patient #${patientId}`}
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => (window.history.length > 1 ? router.back() : router.push("/admin/visits"))}
              className="inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>Back</span>
            </Button>
            {patient?.care_patient_id && (
              <Badge tone="neutral">CARE ID: {patient.care_patient_id.slice(0, 8)}…</Badge>
            )}
          </div>
          <Link href="/admin/visits">
            <Button variant="secondary" size="sm">
              Assign Nurse / Visits
            </Button>
          </Link>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <Card title="Loading Patient">
            <Skeleton className="h-32 w-full" />
          </Card>
        ) : (
          <>
            {/* VivoQuest Patient Profile Hero Card */}
            <div className="rounded-2xl border border-[#E4DFF5] bg-gradient-to-r from-[#4520B8] via-[#5A32D6] to-[#6D44E8] p-5 text-white shadow-lg shadow-[#4520B8]/15">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-xl font-extrabold text-white backdrop-blur-sm">
                    {(patient?.name || "P").trim().slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-xl font-extrabold tracking-tight text-white">
                        {patient?.name || `Patient #${patientId}`}
                      </h1>
                      {patient?.sex && (
                        <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-white">
                          {patient.sex}{patient.year_of_birth ? ` · ${new Date().getFullYear() - patient.year_of_birth} yrs` : ""}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/90">
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5" />
                        {patient?.phone || "No phone"}
                      </span>
                      {patient?.patient_user_email && (
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5" />
                          {patient.patient_user_email}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5" />
                        {patient?.address || patient?.city || "Location not set"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white">
                        <Stethoscope className="h-3.5 w-3.5" />
                        Assigned Nurse:{" "}
                        {patient?.assigned_nurse_name
                          ? `${patient.assigned_nurse_name}${patient.assigned_nurse_phone ? ` (${patient.assigned_nurse_phone})` : ""}`
                          : "Not assigned yet"}
                      </span>
                      {patient?.location?.home_lat && patient?.location?.home_lng && (
                        <a
                          href={`https://maps.google.com/?q=${patient.location.home_lat},${patient.location.home_lng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#4520B8] hover:bg-[#FAF8FF]"
                        >
                          <MapPin className="h-3 w-3" />
                          Open Map
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:shrink-0">
                  {[
                    { label: "Visits", val: visits.length },
                    { label: "Files", val: files.length },
                    { label: "Plans", val: plans.length },
                    { label: "Per Visit", val: patient?.price_per_visit ? `₹${patient.price_per_visit}` : "—" },
                  ].map((s) => (
                    <div key={s.label} className="rounded-xl bg-white/12 px-3.5 py-2 text-center backdrop-blur-sm">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-white/75">{s.label}</div>
                      <div className="mt-0.5 text-base font-extrabold text-white">{s.val}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Sleek VivoQuest Pill Tabs */}
            <div className="flex flex-wrap gap-1.5 rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF] p-1.5">
              {[
                { key: "overview", label: "Overview" },
                { key: "files", label: `Discharge Files (${files.length})` },
                { key: "plan", label: `Care Plan (${plans.length})` },
                { key: "visits", label: `Visits (${visits.length})` },
                { key: "family", label: "Family & Login" },
                { key: "pricing", label: "Pricing" },
              ].map((t) => {
                const active = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setActiveTab(t.key)}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
                      active
                        ? "bg-[#4520B8] text-white shadow-sm"
                        : "text-[#4B5565] hover:bg-white hover:text-[#4520B8]"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {activeTab === "overview" && (
              <SectionErrorBoundary title="Overview">
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card title="Patient & Location Details" subtitle="Verified contact, home location & assigned nurse">
                    <dl className="space-y-3 text-sm">
                      <div className="flex items-center justify-between gap-4 rounded-xl bg-[#FAF8FF] px-3.5 py-2.5">
                        <dt className="inline-flex items-center gap-2 text-xs font-semibold text-[#667085]">
                          <User className="h-3.5 w-3.5 text-[#4520B8]" /> Full Name
                        </dt>
                        <dd className="font-bold text-[#17143A]">{patient?.name || "—"}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-4 rounded-xl bg-[#FAF8FF] px-3.5 py-2.5">
                        <dt className="inline-flex items-center gap-2 text-xs font-semibold text-[#667085]">
                          <Phone className="h-3.5 w-3.5 text-[#4520B8]" /> Phone
                        </dt>
                        <dd className="font-semibold text-[#17143A]">{patient?.phone || "—"}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-4 rounded-xl bg-[#FAF8FF] px-3.5 py-2.5">
                        <dt className="inline-flex items-center gap-2 text-xs font-semibold text-[#667085]">
                          <Mail className="h-3.5 w-3.5 text-[#4520B8]" /> Email
                        </dt>
                        <dd className="font-semibold text-[#17143A]">{patient?.patient_user_email || "—"}</dd>
                      </div>
                      <div className="flex items-start justify-between gap-4 rounded-xl bg-[#FAF8FF] px-3.5 py-2.5">
                        <dt className="inline-flex items-center gap-2 text-xs font-semibold text-[#667085]">
                          <MapPin className="h-3.5 w-3.5 text-[#4520B8]" /> Address / Location
                        </dt>
                        <dd className="text-right font-semibold text-[#17143A]">
                          {patient?.address || patient?.city || "—"}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-4 rounded-xl border border-[#E4DFF5] bg-[#F4F0FF] px-3.5 py-2.5">
                        <dt className="inline-flex items-center gap-2 text-xs font-bold text-[#4520B8]">
                          <Stethoscope className="h-3.5 w-3.5" /> Assigned Nurse
                        </dt>
                        <dd className="font-bold text-[#4520B8]">
                          {patient?.assigned_nurse_name
                            ? `${patient.assigned_nurse_name}${patient.assigned_nurse_phone ? ` · ${patient.assigned_nurse_phone}` : ""}`
                            : "Not assigned"}
                        </dd>
                      </div>
                    </dl>
                  </Card>

                  <Card title="Care Templates" subtitle="Condition-based visit checklists for the nurse app">
                    <div className="space-y-2.5">
                      {templates.map((t) => (
                        <label
                          key={t.id}
                          className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50"
                        >
                          <input
                            type="checkbox"
                            checked={selectedTemplateIds.includes(t.id)}
                            onChange={(e) =>
                              setSelectedTemplateIds((prev) =>
                                e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                              )
                            }
                            className="mt-1 h-4 w-4 accent-[#4520B8]"
                          />
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{t.name}</div>
                            <div className="text-xs text-slate-500">{t.description}</div>
                          </div>
                        </label>
                      ))}
                    </div>
                    <div className="mt-4">
                      <Button
                        variant="primary"
                        loading={busyKey === "templates"}
                        loadingText="Please wait..."
                        onClick={handleSaveTemplates}
                      >
                        Save Care Templates
                      </Button>
                    </div>
                  </Card>
                </div>
              </SectionErrorBoundary>
            )}

            {activeTab === "files" && (
              <SectionErrorBoundary title="Discharge Files">
                <div className="space-y-6">
                  <Card title="Upload Discharge Summary" subtitle="Drag and drop a PDF, JPG, or PNG file (stored in CARE)">
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(true);
                      }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOver(false);
                        const dropped = e.dataTransfer.files?.[0];
                        if (dropped) {
                          setSelectedFile(dropped);
                          handleUploadFile(dropped);
                        }
                      }}
                      className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
                        dragOver ? "border-[#4520B8] bg-[#F3EFFE]/60" : "border-[#DDD6F3] bg-[#FAF9FE]"
                      }`}
                    >
                      <UploadCloud className="mb-2 h-8 w-8 text-[#4520B8]" />
                      <p className="text-sm font-semibold text-slate-800">
                        {selectedFile ? selectedFile.name : "Drop discharge summary here, or choose a file"}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png"
                          onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                          className="text-sm text-slate-600"
                        />
                        <Button
                          variant="primary"
                          disabled={!selectedFile}
                          loading={busyKey === "upload"}
                          loadingText="Please wait..."
                          onClick={() => handleUploadFile(selectedFile)}
                        >
                          <FileUp className="h-4 w-4" />
                          Upload File
                        </Button>
                      </div>
                    </div>
                  </Card>

                  <Card title="Uploaded Files">
                    {files.length === 0 ? (
                      <EmptyState title="No files uploaded" description="Upload a discharge summary above to get started." />
                    ) : (
                      <div className="space-y-3">
                        {files.map((f) => (
                          <div
                            key={f.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF]/70 p-4 transition hover:border-[#4520B8]/40 hover:bg-white"
                          >
                            <div className="flex items-center gap-3">
                              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAE4FF] text-[#4520B8]">
                                <FileText className="h-5 w-5" />
                              </span>
                              <div>
                                <div className="text-sm font-bold text-[#17143A]">{f.file_name}</div>
                                <div className="text-xs text-[#667085]">
                                  {f.mime_type} • {Math.round(f.size_bytes / 1024)} KB •{" "}
                                  {new Date(f.created_at).toLocaleString()}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button variant="secondary" size="sm" onClick={() => handleDownloadFile(f.id, f.file_name)}>
                                <Download className="h-4 w-4" />
                                View
                              </Button>
                              <Button
                                variant="primary"
                                size="sm"
                                loading={busyKey === `draft-${f.id}`}
                                loadingText="Please wait..."
                                onClick={() => handleCreateDraft(f.id)}
                              >
                                Create Draft Plan
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </SectionErrorBoundary>
            )}

            {activeTab === "plan" && (
              <SectionErrorBoundary title="Care Plan">
                <Card title="Care Plans" subtitle="Draft plans are reviewed and approved by a doctor">
                  {plans.length === 0 ? (
                    <EmptyState
                      title="No care plans yet"
                      description="Go to the Discharge Files tab and click Create Draft Plan on an uploaded file."
                    />
                  ) : (
                    <div className="space-y-3">
                      {plans.map((pl) => (
                        <div
                          key={pl.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF]/70 p-4 transition hover:border-[#4520B8]/40 hover:bg-white"
                        >
                          <div className="flex items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAE4FF] text-[#4520B8]">
                              <ClipboardList className="h-5 w-5" />
                            </span>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-extrabold text-[#17143A]">Plan #{pl.id}</span>
                                <StatusChip status={pl.status} />
                              </div>
                              <div className="text-xs text-[#667085]">
                                Created {new Date(pl.created_at).toLocaleString()}
                              </div>
                            </div>
                          </div>
                          <Link href={`/doctor/plans/${pl.id}`}>
                            <Button variant="secondary" size="sm">
                              Doctor Review Link
                            </Button>
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {activeTab === "visits" && (
              <SectionErrorBoundary title="Visits">
                <Card
                  title="Scheduled Visits"
                  subtitle="Create visits once a care plan is APPROVED"
                  action={
                    approvedPlan ? (
                      <Button
                        variant="primary"
                        loading={busyKey === `visits-${approvedPlan.id}`}
                        loadingText="Please wait..."
                        onClick={() => handleCreateVisits(approvedPlan.id)}
                      >
                        Create Visits from Plan #{approvedPlan.id}
                      </Button>
                    ) : undefined
                  }
                >
                  {visits.length === 0 ? (
                    <EmptyState
                      title="No visits created"
                      description={
                        approvedPlan
                          ? "Click Create Visits above to generate the visit schedule."
                          : "Visits can be created once a doctor approves a care plan."
                      }
                    />
                  ) : (
                    <div className="space-y-3">
                      {visits.map((v) => (
                        <div
                          key={v.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF]/70 p-4 transition hover:border-[#4520B8]/40 hover:bg-white"
                        >
                          <div className="flex items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAE4FF] text-[#4520B8]">
                              <Clock className="h-5 w-5" />
                            </span>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-extrabold text-[#17143A]">
                                  Visit #{v.id}
                                </span>
                                <span className="text-xs font-bold text-[#4520B8]">
                                  {v.visit_date} at {v.visit_time}
                                </span>
                              </div>
                              <div className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-[#667085]">
                                <Stethoscope className="h-3.5 w-3.5 text-[#18845B]" />
                                <span>Nurse: {v.nurse_name || "Unassigned"}</span>
                                {v.status === "COMPLETED" && v.completed_at
                                  ? ` • Completed ${new Date(v.completed_at).toLocaleDateString()}`
                                  : ""}
                              </div>
                            </div>
                          </div>
                          <StatusChip status={v.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </SectionErrorBoundary>
            )}

            {activeTab === "family" && (
              <SectionErrorBoundary title="Family and Login">
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card title="Link Patient Login" subtitle="Connect this patient record to a patient user account">
                    <form onSubmit={handleLinkUser} className="space-y-4">
                      <Select
                        label="Patient User Account"
                        value={selectedUserId}
                        onChange={(e) => setSelectedUserId(e.target.value)}
                        options={[
                          { value: "", label: "Select patient user..." },
                          ...patientUsers.map((u) => ({ value: String(u.id), label: `${u.full_name} (${u.email})` })),
                        ]}
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={!selectedUserId}
                        loading={busyKey === "link-user"}
                        loadingText="Please wait..."
                      >
                        Link Patient Login
                      </Button>
                    </form>
                  </Card>

                  <Card title={`Family Members (${family.length}/6)`} subtitle="Invite or revoke read-only family access">
                    {famTempPw && (
                      <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
                        {famTempPw}
                      </div>
                    )}
                    <form onSubmit={handleInviteFamily} className="mb-5 space-y-3">
                      <Input label="Family Member Name" value={famName} onChange={(e) => setFamName(e.target.value)} required />
                      <Input label="Email" type="email" value={famEmail} onChange={(e) => setFamEmail(e.target.value)} required />
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={family.length >= 6}
                        loading={busyKey === "invite-fam"}
                        loadingText="Please wait..."
                      >
                        Add Family Member
                      </Button>
                    </form>

                    {family.length === 0 ? (
                      <EmptyState title="No family members" description="Add up to 6 family members with read-only access." />
                    ) : (
                      <ul className="divide-y divide-slate-200">
                        {family.map((f) => {
                          const cid = f.id ?? f.consent_id;
                          return (
                            <li key={cid} className="flex items-center justify-between gap-3 py-2.5">
                              <div>
                                <div className="font-semibold text-slate-900">
                                  {f.full_name} {f.relation ? `(${f.relation})` : ""}
                                </div>
                                <div className="text-xs text-slate-500">{f.email}</div>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {f.is_legal_guardian && (
                                    <Badge tone="info">
                                      Legal Guardian {f.guardian_document_ref ? `• Doc: ${f.guardian_document_ref}` : ""}
                                    </Badge>
                                  )}
                                  <Badge tone={f.can_view_charges ? "success" : "neutral"}>
                                    Can view charges: {f.can_view_charges ? "Yes" : "No"}
                                  </Badge>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {f.is_legal_guardian && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                      setEditingGuardian(f);
                                      setEditGuardRelation(f.relation || "Other");
                                      setEditGuardDocRef(f.guardian_document_ref || "");
                                    }}
                                  >
                                    Edit
                                  </Button>
                                )}
                                <Button variant="danger" size="sm" onClick={() => setRevokeTarget(f)}>
                                  <ShieldAlert className="h-4 w-4" />
                                  {f.is_legal_guardian ? "Remove Guardian" : "Revoke"}
                                </Button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Card>

                  <Card
                    title="Legal Guardian / Authorised Representative"
                    subtitle="Set only by Admin after checking documents. Patient cannot remove this member."
                  >
                    {editingGuardian ? (
                      <form onSubmit={handleUpdateGuardian} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-sm font-semibold text-slate-800">
                          Editing Guardian: {editingGuardian.full_name}
                        </div>
                        <Select
                          label="Relation"
                          value={editGuardRelation}
                          onChange={(e) => setEditGuardRelation(e.target.value)}
                          options={["Son", "Daughter", "Spouse", "Parent", "Sibling", "Other"].map((r) => ({
                            value: r,
                            label: r,
                          }))}
                        />
                        <Input
                          label="Document Reference"
                          value={editGuardDocRef}
                          onChange={(e) => setEditGuardDocRef(e.target.value)}
                          required
                        />
                        <div className="flex gap-2">
                          <Button type="submit" variant="primary" size="sm" loading={busyKey === "edit-guard"}>
                            Save Guardian
                          </Button>
                          <Button type="button" variant="secondary" size="sm" onClick={() => setEditingGuardian(null)}>
                            Cancel
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={handleAddGuardian} className="space-y-3">
                        <Input label="Full Name" value={guardName} onChange={(e) => setGuardName(e.target.value)} required />
                        <Input label="Email" type="email" value={guardEmail} onChange={(e) => setGuardEmail(e.target.value)} required />
                        <Select
                          label="Relation"
                          value={guardRelation}
                          onChange={(e) => setGuardRelation(e.target.value)}
                          options={["Son", "Daughter", "Spouse", "Parent", "Sibling", "Other"].map((r) => ({
                            value: r,
                            label: r,
                          }))}
                        />
                        <Input
                          label="Verified Document Reference (e.g. Power of Attorney / ID #)"
                          value={guardDocRef}
                          onChange={(e) => setGuardDocRef(e.target.value)}
                          required
                        />
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                          <input
                            type="checkbox"
                            checked={guardDocsChecked}
                            onChange={(e) => setGuardDocsChecked(e.target.checked)}
                          />
                          I have checked and verified the legal authorisation documents.
                        </label>
                        <Button
                          type="submit"
                          variant="primary"
                          disabled={!guardDocsChecked || !guardDocRef.trim()}
                          loading={busyKey === "add-guard"}
                          loadingText="Saving..."
                        >
                          Add Legal Guardian
                        </Button>
                      </form>
                    )}
                  </Card>

                  <Card
                    title="Separate Emergency Contact"
                    subtitle="Collected with patient consent. Receives ONLY short alerts for serious events (no chat, no reports)."
                  >
                    <form onSubmit={handleSaveEmergencyContact} className="space-y-3">
                      <Input label="Emergency Contact Name" value={emgName} onChange={(e) => setEmgName(e.target.value)} />
                      <Input label="Phone Number" value={emgPhone} onChange={(e) => setEmgPhone(e.target.value)} />
                      <Input label="Email (optional)" type="email" value={emgEmail} onChange={(e) => setEmgEmail(e.target.value)} />
                      <Input label="Relation" value={emgRelation} onChange={(e) => setEmgRelation(e.target.value)} />
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={emgConsent}
                          onChange={(e) => setEmgConsent(e.target.checked)}
                        />
                        Patient consented to sending serious urgent alerts to this contact.
                      </label>
                      <Button type="submit" variant="primary" loading={busyKey === "save-emg"} loadingText="Saving...">
                        Save Emergency Contact
                      </Button>
                    </form>
                  </Card>
                </div>
              </SectionErrorBoundary>
            )}

            {activeTab === "pricing" && (
              <SectionErrorBoundary title="Pricing">
                <Card title="Visit Pricing" subtitle="Set per-visit fee in rupees; total updates automatically">
                  <div className="mb-4 grid gap-4 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="text-xs font-semibold uppercase text-slate-500">Per Visit</div>
                      <div className="mt-1 text-xl font-bold text-slate-900">
                        {patient?.price_per_visit ? `₹${patient.price_per_visit}` : "Not set"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="text-xs font-semibold uppercase text-slate-500">Scheduled Visits</div>
                      <div className="mt-1 text-xl font-bold text-slate-900">{visits.length}</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="text-xs font-semibold uppercase text-slate-500">Total Package</div>
                      <div className="mt-1 text-xl font-bold text-[#4520B8]">
                        {patient?.total_price ? `₹${patient.total_price}` : "—"}
                      </div>
                    </div>
                  </div>
                  <form onSubmit={handleSavePricing} className="flex flex-wrap items-end gap-3">
                    <div className="w-56">
                      <Input
                        label="Price per Visit (₹)"
                        type="number"
                        min={1}
                        value={pricePerVisit}
                        onChange={(e) => setPricePerVisit(e.target.value)}
                        required
                      />
                    </div>
                    <Button type="submit" variant="primary" loading={busyKey === "pricing"} loadingText="Please wait...">
                      Save Pricing
                    </Button>
                  </form>
                </Card>
              </SectionErrorBoundary>
            )}

            <PatientExtrasAndWoundsSection patientId={Number(patientId)} />
          </>
        )}
      </div>

      <ConfirmDialog
        open={!!revokeTarget}
        title="Revoke Family Access?"
        message={`${revokeTarget?.full_name || "This family member"} will immediately lose access to visits and reports.`}
        confirmLabel="Revoke Access"
        danger
        loading={busyKey === "revoke-fam"}
        onConfirm={handleRevokeFamily}
        onCancel={() => setRevokeTarget(null)}
      />

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
