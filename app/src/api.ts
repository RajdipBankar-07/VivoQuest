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
  completed_at?: string | null;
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

export interface CareTemplateField {
  key: string;
  label: string;
  type: "number" | "yes_no" | "choice" | "scale" | "text";
  unit?: string;
  choices?: string[];
  min?: number;
  max?: number;
  required?: boolean;
  highlight_rule?: {
    op: string;
    value: string | number | boolean;
  };
}

export interface VisitFormConfig {
  patient_id: number;
  templates: { id: number; slug?: string; name: string; description: string }[];
  fields: CareTemplateField[];
}

export function fetchVisitForm(
  token: string,
  patientId: number
): Promise<VisitFormConfig> {
  return apiFetch(`/patients/${patientId}/visit-form`, token);
}

export interface VitalComparisonItem {
  vital_key: string;
  label: string;
  current_value: string;
  unit: string;
  previous_value: string | null;
  previous_date: string | null;
  delta: number | null;
  direction: "increasing" | "decreasing" | "unchanged" | "no_previous";
  change_text: string;
  status: "normal" | "attention" | "review" | "urgent";
}

export interface VisitReportData {
  visit_id: number;
  patient_id: number;
  patient_name?: string;
  patient_age?: number | null;
  patient_sex?: string;
  visit_date: string;
  visit_time: string;
  nurse_name: string;
  treating_doctor?: string;
  doctor_review_status?: string;
  follow_up_date?: string;
  vitals: { name: string; value: string; unit: string; highlight?: boolean }[];
  comparisons?: VitalComparisonItem[];
  answers?: { key: string; label: string; value: string; highlight?: boolean }[];
  notes: string;
  photo_urls: string[];
}

export interface HealthAlertItem {
  id: number;
  patient_id: number;
  alert_type: "missed_medication" | "vital_threshold" | "report_comparison" | "follow_up" | "nurse_observation" | string;
  category: "health" | "medication" | string;
  priority: "info" | "attention" | "review" | "urgent" | string;
  title: string;
  message: string;
  details: Record<string, any>;
  is_read: boolean;
  is_critical: boolean;
  created_at: string;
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

let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(cb: () => void) {
  onUnauthorized = cb;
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
  if (res.status === 401) {
    await clearSession();
    onUnauthorized?.();
  }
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

export function markAllNotificationsRead(token: string) {
  return apiFetch(`/notifications/read-all`, token, { method: "POST" });
}

export function dismissNotification(token: string, notifId: number) {
  return apiFetch(`/notifications/${notifId}/dismiss`, token, { method: "POST" });
}

export function fetchHealthAlerts(
  token: string,
  filterBy: "all" | "unread" | "health" | "medication" = "all"
): Promise<HealthAlertItem[]> {
  return apiFetch(`/alerts?filter_by=${encodeURIComponent(filterBy)}`, token);
}

export function markHealthAlertRead(token: string, alertId: number) {
  return apiFetch(`/alerts/${alertId}/read`, token, { method: "POST" });
}

export function dismissHealthAlert(token: string, alertId: number) {
  return apiFetch(`/alerts/${alertId}/dismiss`, token, { method: "POST" });
}

export async function submitVisitReport(
  token: string,
  visitId: number,
  form: {
    answers?: Record<string, string | number>;
    bp_systolic?: string;
    bp_diastolic?: string;
    pulse?: string;
    weight?: string;
    blood_sugar?: string;
    spo2?: string;
    temperature?: string;
    temperature_unit: "F" | "C";
    notes: string;
    photos: { file_name: string; content_type: string; data_base64: string }[];
  }
) {
  const payload: Record<string, unknown> = {
    temperature_unit: form.temperature_unit,
    notes: form.notes,
    photos: form.photos,
  };
  if (form.answers) {
    payload.answers = form.answers;
  }
  if (form.bp_systolic !== undefined && form.bp_systolic !== "") {
    payload.bp_systolic = Number(form.bp_systolic);
  }
  if (form.bp_diastolic !== undefined && form.bp_diastolic !== "") {
    payload.bp_diastolic = Number(form.bp_diastolic);
  }
  if (form.pulse !== undefined && form.pulse !== "") {
    payload.pulse = Number(form.pulse);
  }
  if (form.weight !== undefined && form.weight !== "") {
    payload.weight = Number(form.weight);
  }
  if (form.blood_sugar !== undefined && form.blood_sugar !== "") {
    payload.blood_sugar = Number(form.blood_sugar);
  }
  if (form.spo2 !== undefined && form.spo2 !== "") {
    payload.spo2 = Number(form.spo2);
  }
  if (form.temperature !== undefined && form.temperature !== "") {
    payload.temperature = Number(form.temperature);
  }
  return apiFetch(`/visits/${visitId}/report-json`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchApprovedPlans(token: string, patientId: number): Promise<ApprovedPlanItem[]> {
  return apiFetch(`/patients/${patientId}/plans`, token);
}

export interface PatientMeInfo {
  id: number;
  care_patient_id: string;
  assigned_nurse_id?: number | null;
  assigned_nurse_name?: string;
  treating_doctor_name?: string;
}

export interface TrendPoint {
  visit_id: number;
  visit_date: string;
  bp: string | null;
  bp_systolic: number | null;
  bp_diastolic: number | null;
  pulse: string | null;
  pulse_num: number | null;
  weight: string | null;
  weight_num: number | null;
  blood_sugar: string | null;
  sugar_num: number | null;
  spo2: string | null;
  spo2_num: number | null;
  temperature: string | null;
  temp_num: number | null;
  alerts: string[];
}

export interface PatientTrendsResponse {
  patient_id: number;
  report_count: number;
  points: TrendPoint[];
  comparisons: VitalComparisonItem[];
  summary_status: "insufficient_data" | "stable" | "attention" | "needs_attention" | string;
  summary_text: string;
}

export interface PatientMessageItem {
  id: number;
  patient_id: number;
  sender_user_id: number;
  recipient_user_id: number;
  is_mine: boolean;
  body: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface MessagesThreadResponse {
  patient_id: number;
  patient_name: string;
  assigned_nurse: { id: number; full_name: string } | null;
  messages: PatientMessageItem[];
}

export function fetchPatientMe(token: string): Promise<PatientMeInfo> {
  return apiFetch("/patient/me", token);
}

export function fetchPatientTrends(token: string, patientId: number): Promise<PatientTrendsResponse> {
  return apiFetch(`/patients/${patientId}/trends`, token);
}

export function fetchMessages(token: string, patientId?: number): Promise<MessagesThreadResponse> {
  const qs = patientId ? `?patient_id=${patientId}` : "";
  return apiFetch(`/messages${qs}`, token);
}

export function sendMessage(token: string, body: string, patientId?: number): Promise<PatientMessageItem> {
  return apiFetch("/messages", token, {
    method: "POST",
    body: JSON.stringify({ body, ...(patientId ? { patient_id: patientId } : {}) }),
  });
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

export interface StoreProduct {
  id: number;
  name: string;
  short_description: string;
  price_inr: number;
  category: string;
  image_url: string;
  buy_link: string;
  seller_name: string;
}

export function fetchStoreProducts(token: string, category?: string): Promise<StoreProduct[]> {
  const qs = category && category !== "All" ? `?category=${encodeURIComponent(category)}` : "";
  return apiFetch(`/store/products${qs}`, token);
}

export function trackStoreProductClick(
  token: string,
  productId: number
): Promise<{ ok: boolean; product_id: number; buy_link: string }> {
  return apiFetch(`/store/products/${productId}/click`, token, { method: "POST" });
}

/** Local-timezone-safe YYYY-MM-DD (avoids UTC shift for IST and other timezones). */
export function getLocalIsoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
