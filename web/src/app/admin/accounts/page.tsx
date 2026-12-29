"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  MapPin,
  PauseCircle,
  Phone,
  PlayCircle,
  Search,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface AccountRow {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  work_phone: string;
  role: string;
  staff_type: string | null;
  display_role: string;
  is_active: boolean;
  city: string;
  service_zones: string[];
  id_verification_status: string | null;
  patient_id: number | null;
  created_at: string | null;
}

interface CountsMap {
  all: number;
  patient: number;
  nurse: number;
  non_nursing: number;
  doctor: number;
  family: number;
  admin: number;
}

type RoleTab = keyof CountsMap;
type SortMode = "newest" | "oldest" | "name_asc" | "name_desc";

const PAGE_SIZE = 10;

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function roleBadgeTone(row: AccountRow): "success" | "warning" | "danger" | "neutral" {
  if (!row.is_active) return "danger";
  if (row.role === "doctor" || row.role === "admin") return "success";
  if (row.role === "nurse") return "warning";
  return "neutral";
}

export default function AdminAccountsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [items, setItems] = useState<AccountRow[]>([]);
  const [counts, setCounts] = useState<CountsMap>({
    all: 0,
    patient: 0,
    nurse: 0,
    non_nursing: 0,
    doctor: 0,
    family: 0,
    admin: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [roleTab, setRoleTab] = useState<RoleTab>("all");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const [profileAccount, setProfileAccount] = useState<AccountRow | null>(null);
  const [profileDetail, setProfileDetail] = useState<any>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const [editAccount, setEditAccount] = useState<AccountRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editWorkPhone, setEditWorkPhone] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editStaffType, setEditStaffType] = useState("nursing");

  const [deleteTarget, setDeleteTarget] = useState<AccountRow | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("nurse");
  const [newWorkPhone, setNewWorkPhone] = useState("");
  const [newCity, setNewCity] = useState("Mumbai");

  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadUsers = useCallback(
    async (token: string, roleVal: RoleTab, qVal: string, sortVal: SortMode) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ role: roleVal, sort: sortVal });
        if (qVal.trim()) params.set("q", qVal.trim());
        const res = await fetch(`${API_URL}/admin/users?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          clearSessionAndRedirect(router);
          return;
        }
        if (res.ok) {
          const d = await res.json();
          setItems(d.items || []);
          if (d.counts) setCounts(d.counts);
        }
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const session = getAdminSession();
    if (!session) {
      router.replace("/login");
      return;
    }
    setUserName(session.name);
    loadUsers(session.token, roleTab, query, sortMode);
  }, [loadUsers, query, roleTab, router, sortMode]);

  useEffect(() => {
    setPage(1);
  }, [roleTab, query, sortMode]);

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const pagedItems = useMemo(
    () => items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [items, page]
  );

  async function openProfile(row: AccountRow) {
    const session = getAdminSession();
    if (!session) return;
    setProfileAccount(row);
    setProfileDetail(null);
    setProfileLoading(true);
    try {
      if (row.role === "nurse") {
        const res = await fetch(`${API_URL}/admin/nurses/${row.id}/profile`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (res.ok) setProfileDetail(await res.json());
      } else if (row.role === "patient" && row.patient_id) {
        const res = await fetch(`${API_URL}/admin/patients/${row.patient_id}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (res.ok) setProfileDetail(await res.json());
      }
    } finally {
      setProfileLoading(false);
    }
  }

  function openEditModal(row: AccountRow) {
    setEditAccount(row);
    setEditName(row.full_name || "");
    setEditEmail(row.email || "");
    setEditPhone(row.phone || "");
    setEditWorkPhone(row.work_phone || "");
    setEditCity(row.city || "Mumbai");
    setEditStaffType(row.staff_type || "nursing");
  }

  async function handleSaveEdit() {
    if (!editAccount || busy) return;
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        full_name: editName.trim(),
        email: editEmail.trim(),
        phone: editPhone.trim(),
      };
      if (editAccount.role === "nurse") {
        payload.staff_type = editStaffType;
        payload.city = editCity.trim();
        payload.work_phone = editWorkPhone.trim();
      }
      const res = await fetch(`${API_URL}/admin/users/${editAccount.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: d?.detail || "Could not update account.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `${d.full_name} updated.`, tone: "success" });
      setEditAccount(null);
      await loadUsers(session.token, roleTab, query, sortMode);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(row: AccountRow) {
    if (busy) return;
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/users/${row.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !row.is_active }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: d?.detail || "Could not update status.", tone: "error" });
        return;
      }
      setToast({
        open: true,
        msg: d.is_active ? `${row.full_name} reactivated.` : `${row.full_name} stopped (login disabled).`,
        tone: "success",
      });
      await loadUsers(session.token, roleTab, query, sortMode);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || busy) return;
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/admin/users/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: d?.detail || "Could not delete account.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `${deleteTarget.full_name} permanently deleted.`, tone: "success" });
      setDeleteTarget(null);
      await loadUsers(session.token, roleTab, query, sortMode);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAccount() {
    if (!newName.trim() || !newEmail.trim() || busy) return;
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    try {
      const isNonNursing = newRole === "non_nursing";
      const apiRole = isNonNursing ? "nurse" : newRole;
      const res = await fetch(`${API_URL}/admin/users`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: newName.trim(),
          email: newEmail.trim(),
          ...(newPassword.trim() ? { password: newPassword.trim() } : {}),
          role: apiRole,
          ...(apiRole === "nurse"
            ? {
                work_phone: newWorkPhone.trim(),
                staff_type: isNonNursing ? "non_nursing" : "nursing",
                city: newCity.trim() || "Mumbai",
              }
            : { phone: newWorkPhone.trim() }),
          send_invite: true,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ open: true, msg: d?.detail || "Could not create account.", tone: "error" });
        return;
      }
      setToast({
        open: true,
        msg: `Account created for ${d.full_name}. Welcome email sent to ${d.email}.`,
        tone: "success",
      });
      setCreateOpen(false);
      setNewName("");
      setNewEmail("");
      setNewPassword("");
      setNewWorkPhone("");
      await loadUsers(session.token, roleTab, query, sortMode);
    } finally {
      setBusy(false);
    }
  }

  const startIdx = items.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(items.length, page * PAGE_SIZE);

  return (
    <AppShell
      role="admin"
      userName={userName}
      title="Accounts & Profiles"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-[#4520B8]">MANAGE</div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#17143A]">Accounts &amp; Profiles</h1>
          <p className="mt-1 text-sm text-[#667085]">
            View all Patients, Nurses, Non-Nursing Staff, Doctors, and Family accounts role-wise. Click any account to inspect its full profile, edit, stop, or delete permanently.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-[#4520B8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
        >
          <UserPlus className="h-4 w-4 shrink-0" />
          <span>Add Account</span>
        </button>
      </div>

      <div className="space-y-5">
        {/* Role-wise Filter Pills */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: "all", label: `All (${counts.all})` },
              { key: "patient", label: `Patients (${counts.patient})` },
              { key: "nurse", label: `Nurses (${counts.nurse})` },
              { key: "non_nursing", label: `Non-Nursing Staff (${counts.non_nursing})` },
              { key: "doctor", label: `Doctors (${counts.doctor})` },
              { key: "family", label: `Family (${counts.family})` },
              { key: "admin", label: `Admins (${counts.admin})` },
            ] as { key: RoleTab; label: string }[]
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setRoleTab(t.key)}
              className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                roleTab === t.key
                  ? "bg-[#4520B8] text-white shadow-sm"
                  : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Search + Sort Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, email, phone, city, ID..."
              className="w-full rounded-xl border border-[#E4DFF5] bg-white py-2 pl-9 pr-3 text-sm text-[#17143A] placeholder:text-[#98A2B3] focus:border-[#4520B8] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#667085]">Sort:</span>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-xl border border-[#E4DFF5] bg-white px-3 py-2 text-xs font-semibold text-[#17143A] focus:border-[#4520B8] focus:outline-none"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name_asc">Name (A → Z)</option>
              <option value="name_desc">Name (Z → A)</option>
            </select>
          </div>
        </div>

        {/* Accounts List */}
        <Card title="Registered Accounts">
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : pagedItems.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6 text-[#4520B8]" />}
              title="No accounts found"
              description="Try switching role filter or clearing your search."
            />
          ) : (
            <>
              <div className="space-y-2.5">
                {pagedItems.map((row) => (
                  <div
                    key={row.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 transition ${
                      row.is_active
                        ? "border-[#E8E3F7] bg-[#FAF9FE] hover:border-[#C9B8F5]"
                        : "border-rose-200 bg-rose-50/40"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openProfile(row)}
                          className="text-sm font-bold text-[#4520B8] underline-offset-2 hover:underline"
                        >
                          {row.full_name}
                        </button>
                        <Badge tone={roleBadgeTone(row)}>{row.display_role}</Badge>
                        {!row.is_active ? <Badge tone="danger">STOPPED</Badge> : null}
                        {row.id_verification_status ? (
                          <Badge tone={row.id_verification_status === "VERIFIED" ? "success" : "neutral"}>
                            {row.id_verification_status}
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#667085]">
                        <span>ID #{row.id}</span>
                        <span>{row.email}</span>
                        {(row.work_phone || row.phone) ? (
                          <a
                            href={`tel:${row.work_phone || row.phone}`}
                            className="inline-flex items-center gap-1 font-semibold text-[#4520B8] hover:underline"
                          >
                            <Phone className="h-3 w-3" />
                            {row.work_phone || row.phone}
                          </a>
                        ) : null}
                        {row.city ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-[#4520B8]" />
                            {row.city}
                          </span>
                        ) : null}
                        <span>Joined: {fmtDate(row.created_at)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openProfile(row)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DDD6F3] bg-white px-3 py-1.5 text-xs font-semibold text-[#4520B8] hover:bg-[#FAF8FF]"
                      >
                        <Eye className="h-3.5 w-3.5 shrink-0" />
                        <span>Profile</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(row)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DDD6F3] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF]"
                      >
                        <Edit3 className="h-3.5 w-3.5 shrink-0" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleActive(row)}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          row.is_active
                            ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        }`}
                      >
                        {row.is_active ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>Activate</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setDeleteTarget(row)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination (10 per page) */}
              {totalPages > 1 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE8F8] pt-4">
                  <div className="text-xs font-medium text-[#667085]">
                    Showing <span className="font-bold text-[#17143A]">{startIdx}–{endIdx}</span> of{" "}
                    <span className="font-bold text-[#17143A]">{items.length}</span> accounts
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev
                    </button>
                    {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                      .filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
                      .map((p, idx, arr) => {
                        const prev = arr[idx - 1];
                        const showDots = prev && p - prev > 1;
                        return (
                          <span key={p} className="inline-flex items-center gap-1.5">
                            {showDots ? <span className="px-1 text-xs text-[#667085]">…</span> : null}
                            <button
                              type="button"
                              onClick={() => setPage(p)}
                              className={`h-8 min-w-[32px] rounded-xl px-2 text-xs font-bold transition ${
                                p === page
                                  ? "bg-[#4520B8] text-white shadow-sm"
                                  : "border border-[#E4DFF5] bg-white text-[#4A4668] hover:bg-[#FAF8FF]"
                              }`}
                            >
                              {p}
                            </button>
                          </span>
                        );
                      })}
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E4DFF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] disabled:opacity-40"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </Card>
      </div>

      {/* Modal 1: Rich Role-Wise Profile Card */}
      {profileAccount !== null ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
          onClick={() => setProfileAccount(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#E4DFF5] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Role-Themed Banner */}
            {(() => {
              const grad =
                profileAccount.staff_type === "non_nursing"
                  ? "from-amber-700 via-amber-600 to-orange-500"
                  : profileAccount.role === "nurse"
                    ? "from-[#2D1480] via-[#4520B8] to-[#6B46E5]"
                    : profileAccount.role === "doctor"
                      ? "from-emerald-800 via-emerald-600 to-teal-500"
                      : profileAccount.role === "patient"
                        ? "from-blue-800 via-blue-600 to-indigo-500"
                        : "from-slate-800 via-slate-700 to-slate-600";
              const displayName =
                profileAccount.role === "patient" &&
                profileDetail?.name &&
                profileDetail.name !== "(CARE unavailable)"
                  ? profileDetail.name
                  : profileAccount.full_name;
              const initials = displayName
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((x: string) => x[0]?.toUpperCase() || "")
                .join("") || "VQ";
              const phoneVal =
                profileDetail?.work_phone ||
                profileDetail?.phone ||
                profileAccount.work_phone ||
                profileAccount.phone ||
                "";
              const lat = profileDetail?.home_lat ?? profileDetail?.location?.home_lat ?? null;
              const lng = profileDetail?.home_lng ?? profileDetail?.location?.home_lng ?? null;

              return (
                <>
                  <div className={`relative bg-gradient-to-r ${grad} px-6 py-5 text-white`}>
                    <button
                      type="button"
                      onClick={() => setProfileAccount(null)}
                      aria-label="Close profile"
                      className="absolute right-4 top-4 rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/25"
                    >
                      ✕
                    </button>
                    <div className="flex flex-wrap items-center gap-4">
                      {profileDetail?.photo_data_url ? (
                        <img
                          src={profileDetail.photo_data_url}
                          alt={displayName}
                          className="h-16 w-16 rounded-2xl border-2 border-white/50 object-cover shadow-md"
                        />
                      ) : (
                        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-white/40 bg-white/20 text-xl font-extrabold text-white shadow-md">
                          {initials}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-xl font-extrabold tracking-tight">{displayName}</h2>
                          <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">
                            {profileAccount.display_role}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              profileAccount.is_active ? "bg-emerald-400/25 text-white" : "bg-rose-500/40 text-white"
                            }`}
                          >
                            {profileAccount.is_active ? "Active" : "Stopped"}
                          </span>
                          {profileDetail?.id_verification_status ? (
                            <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">
                              {profileDetail.id_verification_status}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 text-xs text-white/85">
                          ID #{profileAccount.id} · {profileAccount.email} · Joined {fmtDate(profileAccount.created_at)}
                        </div>
                        {typeof profileDetail?.completeness_pct === "number" ? (
                          <div className="mt-2.5 flex items-center gap-2">
                            <div className="h-1.5 w-36 overflow-hidden rounded-full bg-white/25">
                              <div
                                className="h-full rounded-full bg-white"
                                style={{ width: `${Math.min(100, Math.max(0, profileDetail.completeness_pct))}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-bold text-white/90">
                              {profileDetail.completeness_pct}% profile complete
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {/* Quick Actions Bar */}
                    <div className="mt-4 flex flex-wrap gap-2">
                      {phoneVal ? (
                        <a
                          href={`tel:${phoneVal}`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-white/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/30"
                        >
                          <Phone className="h-3.5 w-3.5" />
                          Call {phoneVal}
                        </a>
                      ) : null}
                      <a
                        href={`mailto:${profileAccount.email}`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/30"
                      >
                        Email
                      </a>
                      {lat != null && lng != null ? (
                        <a
                          href={`https://maps.google.com/?q=${lat},${lng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-white/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/30"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                          Open in Maps
                        </a>
                      ) : null}
                    </div>
                  </div>

                  {/* Body */}
                  <div className="space-y-4 p-6 text-sm text-[#17143A]">
                    {profileLoading ? (
                      <Skeleton className="h-44 w-full" />
                    ) : profileAccount.role === "nurse" && profileDetail ? (
                      <>
                        {/* Contact & Location Card */}
                        <div className="rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF] p-4">
                          <div className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#4520B8]">
                            Contact &amp; Location
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <div className="text-[11px] font-semibold text-[#667085]">Work Phone</div>
                              <div className="text-xs font-bold">{profileDetail.work_phone || "—"}</div>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-[#667085]">Personal Phone</div>
                              <div className="text-xs font-bold">{profileDetail.phone || "—"}</div>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-[#667085]">City &amp; Service Zones</div>
                              <div className="text-xs font-semibold">
                                {profileDetail.city || "—"}
                                {Array.isArray(profileDetail.service_zones) && profileDetail.service_zones.length > 0
                                  ? ` · ${profileDetail.service_zones.join(", ")}`
                                  : ""}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-[#667085]">Gender &amp; Daily Limit</div>
                              <div className="text-xs font-semibold">
                                {profileDetail.gender || "—"} · {profileDetail.max_visits_per_day ?? 6} visits/day
                              </div>
                            </div>
                            <div className="sm:col-span-2">
                              <div className="text-[11px] font-semibold text-[#667085]">Home Address</div>
                              <div className="text-xs">{profileDetail.home_address || "Not filled yet"}</div>
                            </div>
                          </div>
                        </div>

                        {/* Skills & Languages Card */}
                        <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4">
                          <div className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#4520B8]">
                            Skills &amp; Languages
                          </div>
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-[#667085] mr-1">Skills:</span>
                              {(profileDetail.skills || []).length > 0 ? (
                                profileDetail.skills.map((s: string) => (
                                  <span key={s} className="rounded-full bg-[#F4F0FF] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8]">
                                    {s}
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs text-[#667085]">None added</span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-[#667085] mr-1">Languages:</span>
                              {(profileDetail.languages || []).length > 0 ? (
                                profileDetail.languages.map((l: string) => (
                                  <span key={l} className="rounded-full border border-[#E4DFF5] bg-[#FAF8FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#17143A]">
                                    {l}
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs text-[#667085]">None added</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Education & College Card */}
                        <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4">
                          <div className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#4520B8]">
                            Education &amp; College
                          </div>
                          {Array.isArray(profileDetail.education) && profileDetail.education.length > 0 ? (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {profileDetail.education.map((ed: any, idx: number) => (
                                <div key={idx} className="rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3 text-xs">
                                  <div className="font-bold text-[#17143A]">{ed.degree || ed.course || ed.title || "Qualification"}</div>
                                  <div className="mt-0.5 text-[#667085]">{ed.college || ed.institution || "—"}</div>
                                  {ed.year ? <div className="mt-0.5 text-[11px] font-semibold text-[#4520B8]">Year: {ed.year}</div> : null}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-xs text-[#667085]">No education / college details filled yet.</div>
                          )}
                        </div>

                        {/* Experience, Certificates & ID Documents Card */}
                        <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4">
                          <div className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#4520B8]">
                            Experience, Certifications &amp; ID Documents
                          </div>
                          {Array.isArray(profileDetail.certificates) && profileDetail.certificates.length > 0 ? (
                            <div className="space-y-2">
                              {profileDetail.certificates.map((c: any, idx: number) => (
                                <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFF5] bg-[#FAF8FF] p-3 text-xs">
                                  <div>
                                    <div className="font-bold text-[#17143A]">{c.title || c.name || "Certificate"}</div>
                                    <div className="text-[#667085]">
                                      {c.issuer || "Uploaded certificate"} {c.status ? `· ${c.status}` : ""}
                                    </div>
                                  </div>
                                  {c.file_url || c.image_data_url ? (
                                    <a
                                      href={c.file_url ? `${API_URL}${c.file_url}` : c.image_data_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="rounded-lg bg-[#4520B8] px-3 py-1 text-[11px] font-bold text-white hover:opacity-95"
                                    >
                                      View Image
                                    </a>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-xs text-[#667085]">No certificates or experience documents uploaded yet.</div>
                          )}
                          {Array.isArray(profileDetail.id_documents) && profileDetail.id_documents.length > 0 ? (
                            <div className="mt-2.5 border-t border-[#EFEAFF] pt-2.5 text-xs text-[#667085]">
                              ID Documents uploaded: <strong>{profileDetail.id_documents.length}</strong>
                            </div>
                          ) : null}
                        </div>
                      </>
                    ) : profileAccount.role === "patient" && profileDetail ? (
                      <>
                        <div className="rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF] p-4">
                          <div className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-blue-700">
                            Patient Details &amp; Location
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <div className="text-[11px] font-semibold text-[#667085]">Phone</div>
                              <div className="text-xs font-bold">{profileDetail.phone || profileAccount.phone || "—"}</div>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-[#667085]">Gender / Year of Birth</div>
                              <div className="text-xs font-semibold">
                                {profileDetail.sex || "—"} {profileDetail.year_of_birth ? `· ${profileDetail.year_of_birth}` : ""}
                              </div>
                            </div>
                            <div className="sm:col-span-2">
                              <div className="text-[11px] font-semibold text-[#667085]">City, Service Zone &amp; Address</div>
                              <div className="text-xs">
                                {[profileDetail.service_zone, profileDetail.city, profileDetail.state].filter(Boolean).join(", ") || "—"}
                                {profileDetail.address ? ` — ${profileDetail.address}` : ""}
                              </div>
                            </div>
                            {profileDetail.location ? (
                              <div className="sm:col-span-2">
                                <div className="text-[11px] font-semibold text-[#667085]">Pinned Location</div>
                                <div className="text-xs font-semibold">
                                  {profileDetail.location.label || `${profileDetail.location.home_lat}, ${profileDetail.location.home_lng}`}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </div>

                        <div className="rounded-2xl border border-[#E4DFF5] bg-white p-4">
                          <div className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-blue-700">
                            Care &amp; Emergency Contact
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                            <div>
                              <div className="text-[11px] font-semibold text-[#667085]">Total Visits</div>
                              <div className="font-bold">{profileDetail.visit_count ?? 0}</div>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-[#667085]">Emergency Contact</div>
                              <div className="font-semibold">
                                {profileDetail.emergency_contact_name
                                  ? `${profileDetail.emergency_contact_name} (${profileDetail.emergency_contact_relation || "—"}) · ${profileDetail.emergency_contact_phone || "—"}`
                                  : "Not set"}
                              </div>
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF] p-4">
                        <div className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#4520B8]">
                          Account Details
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                          <div>
                            <div className="text-[11px] font-semibold text-[#667085]">Full Name</div>
                            <div className="font-bold">{profileAccount.full_name}</div>
                          </div>
                          <div>
                            <div className="text-[11px] font-semibold text-[#667085]">Role</div>
                            <div className="font-semibold">{profileAccount.display_role}</div>
                          </div>
                          <div>
                            <div className="text-[11px] font-semibold text-[#667085]">Email</div>
                            <div>{profileAccount.email}</div>
                          </div>
                          <div>
                            <div className="text-[11px] font-semibold text-[#667085]">Phone</div>
                            <div className="font-bold">{profileAccount.phone || "—"}</div>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap justify-end gap-2 pt-2">
                      {profileAccount.role === "patient" && profileAccount.patient_id ? (
                        <Button variant="secondary" onClick={() => router.push(`/admin/patients/${profileAccount.patient_id}`)}>
                          Open Full Patient Page
                        </Button>
                      ) : null}
                      <Button onClick={() => setProfileAccount(null)}>Close</Button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      ) : null}

      {/* Modal 2: Edit Account */}
      <Modal
        open={editAccount !== null}
        onClose={() => !busy && setEditAccount(null)}
        title={editAccount ? `Edit Account · ${editAccount.full_name}` : "Edit Account"}
      >
        <div className="space-y-3">
          <Input label="Full Name" value={editName} onChange={(e) => setEditName(e.target.value)} />
          <Input label="Email" type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
          <Input label="Phone" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
          {editAccount?.role === "nurse" ? (
            <>
              <Select
                label="Staff Type"
                value={editStaffType}
                onChange={(e) => setEditStaffType(e.target.value)}
                options={[
                  { value: "nursing", label: "Nursing" },
                  { value: "non_nursing", label: "Non-Nursing Staff" },
                ]}
              />
              <Input label="Work Phone" value={editWorkPhone} onChange={(e) => setEditWorkPhone(e.target.value)} />
              <Input label="City" value={editCity} onChange={(e) => setEditCity(e.target.value)} />
            </>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => setEditAccount(null)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={handleSaveEdit}>
              {busy ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal 3: Confirm Permanent Delete */}
      <Modal
        open={deleteTarget !== null}
        onClose={() => !busy && setDeleteTarget(null)}
        title="Delete Account Permanently?"
      >
        <div className="space-y-3 text-sm text-[#17143A]">
          <p className="text-xs text-[#667085]">
            Are you sure you want to permanently delete{" "}
            <strong className="text-[#17143A]">{deleteTarget?.full_name}</strong> ({deleteTarget?.email})? This cannot be undone.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => setDeleteTarget(null)}>
              Keep Account
            </Button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDelete}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {busy ? "Deleting..." : "Yes, Delete Permanently"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal 4: Create Account */}
      <Modal
        open={createOpen}
        onClose={() => !busy && setCreateOpen(false)}
        title="Create Staff / Doctor / User Account"
      >
        <div className="space-y-3">
          <p className="text-xs text-[#667085]">
            Creates the account and immediately emails them: “Your account created successfully. You can go and access now.” On first login, they use <strong>Forgot Password</strong> to verify via OTP and set their new password.
          </p>
          <Select
            label="Role"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value)}
            options={[
              { value: "nurse", label: "Nurse" },
              { value: "non_nursing", label: "Non-Nursing Staff" },
              { value: "doctor", label: "Doctor" },
              { value: "patient", label: "Patient" },
              { value: "family", label: "Family" },
              { value: "admin", label: "Admin" },
            ]}
          />
          <Input label="Full Name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Input label="Email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          <Input
            label="Phone / Work Phone (+91...)"
            value={newWorkPhone}
            onChange={(e) => setNewWorkPhone(e.target.value)}
            placeholder="+919800000000"
          />
          {(newRole === "nurse" || newRole === "non_nursing") ? (
            <Input label="City" value={newCity} onChange={(e) => setNewCity(e.target.value)} placeholder="Mumbai" />
          ) : null}
          <Input
            label="Initial Password (optional)"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Leave blank — user sets via Forgot Password"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy || !newName.trim() || !newEmail.trim()} onClick={handleCreateAccount}>
              {busy ? "Creating..." : "Create Account"}
            </Button>
          </div>
        </div>
      </Modal>

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
