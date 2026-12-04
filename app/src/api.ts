import * as SecureStore from "expo-secure-store";
import { API_BASE_URL } from "./config";

const TOKEN_KEY = "vq_token";
const USER_KEY = "vq_user";

export interface AuthUser {
  id: number;
  email: string;
  full_name: string;
  role: string;
}

export interface Visit {
  id: number;
  patient_id: number;
  patient_name: string;
  nurse_name: string;
  visit_date: string;
  visit_time: string;
  status: string;
  nurse_accepted: boolean;
  patient_accepted: boolean;
  change_reason: string;
}

export interface NotificationItem {
  id: number;
  text: string;
  is_read: boolean;
  created_at: string;
}

export interface ReminderItem {
  id: number;
  reminder_type: string;
  title: string;
  dose: string;
  timing: string;
  time_of_day: string;
  duration: string;
  end_date: string | null;
  advice_text: string;
  done_today: boolean;
}

export interface FamilyMemberItem {
  id: number;
  family_user_id: number;
  full_name: string;
  email: string;
  can_view_plan: boolean;
  can_tick_reminders: boolean;
  created_at: string;
}

export interface ApprovedPlanItem {
  id: number;
  status: string;
  approved_by_name: string;
  reviewed_at: string | null;
  plan: {
    visits: { pattern: string; dates: string[] };
    medicines: { name: string; dose: string; timing: string; duration: string }[];
    nutrition_advice: string[];
    follow_up: { date: string; doctor: string; notes?: string };
  };
}

export interface VisitReportData {
  visit_id: number;
  patient_id: number;
  visit_date: string;
  visit_time: string;
  nurse_name: string;
  vitals: { name: string; value: string; unit: string }[];
  notes: string;
  photo_urls: string[];
}

export async function saveSession(token: string, user: AuthUser) {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
}

export async function loadSession(): Promise<{ token: string; user: AuthUser } | null> {
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  const rawUser = await SecureStore.getItemAsync(USER_KEY);
  if (!token || !rawUser) return null;
  try {
    return { token, user: JSON.parse(rawUser) };
  } catch {
    return null;
  }
}

export async function clearSession() {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(USER_KEY);
}

async function apiFetch(path: string, token: string, init: RequestInit = {}) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Request failed (${res.status})`);
  }
  return data;
}

export async function login(email: string, password: string) {
  const res = await fetch(`${API_BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || "Login failed");
  }
  await saveSession(data.access_token, data.user);
  return data as { access_token: string; user: AuthUser };
}

export function fetchVisits(token: string): Promise<Visit[]> {
  return apiFetch("/visits", token);
}

export function acceptVisit(token: string, visitId: number): Promise<Visit> {
  return apiFetch(`/visits/${visitId}/accept`, token, { method: "POST" });
}

export function proposeVisitTime(
  token: string,
  visitId: number,
  visitDate: string,
  visitTime: string,
  reason: string
): Promise<Visit> {
  return apiFetch(`/visits/${visitId}/propose-time`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visit_date: visitDate, visit_time: visitTime, reason }),
  });
}

export function fetchNotifications(token: string): Promise<NotificationItem[]> {
  return apiFetch("/notifications", token);
}

export function markNotificationRead(token: string, notifId: number) {
  return apiFetch(`/notifications/${notifId}/read`, token, { method: "POST" });
}

export async function submitVisitReport(
  token: string,
  visitId: number,
  form: {
    bp_systolic: string;
    bp_diastolic: string;
    pulse: string;
    weight: string;
    blood_sugar: string;
    spo2: string;
    temperature: string;
    temperature_unit: "F" | "C";
    notes: string;
    photos: { file_name: string; content_type: string; data_base64: string }[];
  }
) {
  return apiFetch(`/visits/${visitId}/report-json`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bp_systolic: Number(form.bp_systolic),
      bp_diastolic: Number(form.bp_diastolic),
      pulse: Number(form.pulse),
      weight: Number(form.weight),
      blood_sugar: Number(form.blood_sugar),
      spo2: Number(form.spo2),
      temperature: Number(form.temperature),
      temperature_unit: form.temperature_unit,
      notes: form.notes,
      photos: form.photos,
    }),
  });
}

export function fetchApprovedPlans(token: string, patientId: number): Promise<ApprovedPlanItem[]> {
  return apiFetch(`/patients/${patientId}/plans`, token);
}

export function fetchPatientMe(token: string): Promise<{ id: number; care_patient_id: string }> {
  return apiFetch("/patient/me", token);
}

export function fetchReminders(token: string): Promise<ReminderItem[]> {
  return apiFetch("/reminders", token);
}

export function markReminderDone(token: string, reminderId: number) {
  return apiFetch(`/reminders/${reminderId}/done`, token, { method: "POST" });
}

export function fetchVisitReport(token: string, visitId: number): Promise<VisitReportData> {
  return apiFetch(`/visits/${visitId}/report`, token);
}

export function fetchFamilyMe(
  token: string
): Promise<{
  patient_id: number;
  patient_name: string;
  granted_at: string;
  can_view_plan: boolean;
  can_tick_reminders: boolean;
}> {
  return apiFetch("/family/me", token);
}

export function fetchFamilyMembers(token: string, patientId: number): Promise<FamilyMemberItem[]> {
  return apiFetch(`/patients/${patientId}/family`, token);
}

export function inviteFamilyMember(
  token: string,
  patientId: number,
  fullName: string,
  email: string,
  canViewPlan: boolean,
  canTickReminders: boolean
): Promise<FamilyMemberItem & { temporary_password: string }> {
  return apiFetch(`/patients/${patientId}/family`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      full_name: fullName,
      email,
      can_view_plan: canViewPlan,
      can_tick_reminders: canTickReminders,
    }),
  });
}

export function updateFamilyPermissions(
  token: string,
  patientId: number,
  consentId: number,
  canViewPlan: boolean,
  canTickReminders: boolean
) {
  return apiFetch(`/patients/${patientId}/family/${consentId}`, token, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      can_view_plan: canViewPlan,
      can_tick_reminders: canTickReminders,
    }),
  });
}

export function removeFamilyMember(token: string, patientId: number, consentId: number) {
  return apiFetch(`/patients/${patientId}/family/${consentId}`, token, { method: "DELETE" });
}
