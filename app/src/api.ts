import * as SecureStore from "expo-secure-store";
import { API_BASE_URL } from "./config";
import { BUILD_LABEL, logWarn } from "./utils/logger";

const TOKEN_KEY = "vq_token";
const USER_KEY = "vq_user";

export interface AuthUser {
  id: number;
  email: string;
  full_name: string;
  role: string;
  phone?: string | null;
  staff_type?: "nursing" | "non_nursing" | string;
}

import type { CanonicalVisitStatus } from "./utils/visitStatus";

export interface Visit {
  id: number;
  patient_id: number;
  patient_name: string;
  nurse_name: string;
  nurse_phone?: string | null;
  in_progress?: boolean;
  visit_date: string;
  original_visit_date?: string | null;
  visit_time: string;
  status: string;
  canonical_status?: CanonicalVisitStatus;
  visit_number?: number;
  visits_in_plan?: number;
  nurse_accepted: boolean;
  patient_accepted: boolean;
  accepted_by_user_id?: number | null;
  accepted_by_name?: string | null;
  completed_at?: string | null;
  change_reason: string;
  proposed_by_role?: "nurse" | "patient" | string | null;
  previous_visit_date?: string | null;
  previous_visit_time?: string | null;
  proposal_version?: number;
  needs_nurse?: boolean;
  cover_needed?: boolean;
  arrived_at?: string | null;
  finished_at?: string | null;
  staff_type?: string;
  care_request_id?: number | null;
  staff_amount_paise?: number | null;
  care_request_help_note?: string;
  extra_charges_total?: number;
  has_pending_extra_charges?: boolean;
  extra_charges_pending_count?: number;
  charges_status?: "OPEN" | "SETTLED";
  charges_settled_at?: string | null;
  actual_duration_minutes?: number | null;
}

export interface NotificationItem {
  id: number;
  text: string;
  category?: string;
  event_type?: string;
  title?: string;
  title_key?: string;
  message_key?: string;
  template_params?: Record<string, any>;
  entity_type?: string;
  entity_id?: number | null;
  navigation_target?: string;
  is_read: boolean;
  read_at?: string | null;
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
  can_tick?: boolean;
  available_from?: string | null;
}

export type FamilyRelation = "Son" | "Daughter" | "Spouse" | "Parent" | "Sibling" | "Other";

export interface FamilyMemberItem {
  id: number;
  family_user_id: number;
  full_name: string;
  email: string;
  phone?: string | null;
  relation?: FamilyRelation | string;
  is_emergency_contact?: boolean;
  emergency_contact_consent?: boolean;
  is_legal_guardian?: boolean;
  guardian_document_ref?: string;
  guardian_verified_at?: string | null;
  invite_status?: "PENDING" | "ACCEPTED" | "CANCELLED" | string;
  can_view_plan: boolean;
  can_tick_reminders: boolean;
  can_view_visits?: boolean;
  can_view_care_plan?: boolean;
  can_view_medication_records?: boolean;
  can_view_reports?: boolean;
  can_view_checkins?: boolean;
  can_view_charges?: boolean;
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
  type:
    | "number"
    | "number_pair"
    | "yes_no"
    | "yes_no_unknown"
    | "choice"
    | "single_select"
    | "multi_select"
    | "scale"
    | "checklist"
    | "short_text"
    | "long_text"
    | "photo"
    | "text"
    | string;
  unit?: string;
  choices?: string[];
  min?: number;
  max?: number;
  normalMin?: number | null;
  normalMax?: number | null;
  last_value?: string | null;
  last_unit?: string | null;
  question?: string;
  hint?: string;
  required?: boolean;
  section?: string;
  visibility?: "shared" | "internal";
  show_if?: { key: string; op?: string; value: string };
  max_photos?: number;
  highlight_rule?: {
    op: string;
    value: string | number | boolean;
  };
}

export interface VisitFormConfig {
  patient_id: number;
  templates: { id: number; slug?: string; name: string; description?: string }[];
  fields: CareTemplateField[];
  supplies?: string[];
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
  visit_number?: number;
  patient_id: number;
  patient_name?: string;
  patient_age?: number | null;
  patient_sex?: string;
  visit_date: string;
  original_visit_date?: string | null;
  visit_time: string;
  nurse_name: string;
  nurse_phone?: string | null;
  in_progress?: boolean;
  treating_doctor?: string;
  doctor_review_status?: string;
  follow_up_date?: string;
  vitals: {
    name: string;
    value: string;
    unit: string;
    highlight?: boolean;
    flag?: "HIGH" | "LOW" | string | null;
    normal_range?: string | null;
  }[];
  comparisons?: VitalComparisonItem[];
  answers?: { key: string; label: string; value: string; highlight?: boolean }[];
  notes: string;
  internal_notes?: string;
  photo_urls: string[];
  version?: number;
  edited_at?: string | null;
  edit_reason?: string;
  sync_status?: string;
  extra_tests?: ExtraTestItem[];
  approved_extra_items?: VisitExtraItemRecord[];
  visits_in_plan?: number;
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
  is_dismissed?: boolean;
  source_ref?: string;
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
let onFamilyRevoked: ((message: string) => void) | null = null;

export function setUnauthorizedHandler(cb: () => void) {
  onUnauthorized = cb;
}

export function setFamilyRevokedHandler(cb: (message: string) => void) {
  onFamilyRevoked = cb;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  build: string;
  detailObj?: Record<string, unknown>;

  constructor(message: string, status: number, detailObj?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.build = BUILD_LABEL;
    this.detailObj = detailObj;
    this.code = typeof detailObj?.code === "string" ? detailObj.code : undefined;
  }
}

async function apiFetch(path: string, token: string, init: RequestInit = {}) {
  const isStringBody = typeof init.body === "string";
  const hasContentType =
    init.headers &&
    Object.keys(init.headers as Record<string, string>).some(
      (k) => k.toLowerCase() === "content-type"
    );
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(isStringBody && !hasContentType ? { "Content-Type": "application/json" } : {}),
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
    const det = data?.detail;
    if (det && typeof det === "object") {
      const msg = det.message || `Request failed (${res.status})`;
      logWarn("API", `${init.method || "GET"} ${path} -> ${res.status}: ${msg}`);
      throw new ApiError(msg, res.status, det);
    }
    const msg = typeof det === "string" ? det : `Request failed (${res.status})`;
    if (res.status === 403 && msg.toLowerCase().includes("access was ended by the patient")) {
      onFamilyRevoked?.(msg);
    }
    logWarn("API", `${init.method || "GET"} ${path} -> ${res.status}: ${msg}`);
    throw new ApiError(msg, res.status);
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

export function acceptVisit(token: string, visitId: number, proposalVersion?: number): Promise<Visit> {
  return apiFetch(`/visits/${visitId}/accept`, token, {
    method: "POST",
    body: proposalVersion !== undefined ? JSON.stringify({ proposal_version: proposalVersion }) : undefined,
  });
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

export function fetchNotifications(
  token: string,
  opts?: { category?: string; unreadOnly?: boolean; limit?: number; offset?: number }
): Promise<NotificationItem[]> {
  const qs = new URLSearchParams();
  if (opts?.category && opts.category !== "all") qs.set("category", opts.category);
  if (opts?.unreadOnly) qs.set("unread_only", "true");
  if (opts?.limit) qs.set("limit", String(opts.limit));
  if (opts?.offset) qs.set("offset", String(opts.offset));
  const q = qs.toString();
  return apiFetch(`/notifications${q ? `?${q}` : ""}`, token);
}

export function fetchUnreadNotificationCount(
  token: string
): Promise<{ unread_count: number; insurance_unread_count: number }> {
  return apiFetch("/notifications/unread-count", token);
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
    internal_notes?: string;
    notes_lang?: string;
    notes_translated_text?: string | null;
    notes_translated_lang?: string | null;
    skipped_reasons?: Record<string, string>;
    photos: { file_name: string; content_type: string; data_base64: string }[];
  }
) {
  const payload: Record<string, unknown> = {
    temperature_unit: form.temperature_unit,
    notes: form.notes,
    photos: form.photos,
  };
  if (form.internal_notes !== undefined) {
    payload.internal_notes = form.internal_notes;
  }
  if (form.notes_lang) payload.notes_lang = form.notes_lang;
  if (form.notes_translated_text) payload.notes_translated_text = form.notes_translated_text;
  if (form.notes_translated_lang) payload.notes_translated_lang = form.notes_translated_lang;
  if (form.skipped_reasons && Object.keys(form.skipped_reasons).length > 0) {
    payload.skipped_reasons = form.skipped_reasons;
  }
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

export function translateNurseNotePreview(
  token: string,
  text: string,
  target_lang: string,
  source_lang = "auto"
): Promise<{ translated_text: string; target_lang: string; source_lang: string }> {
  return apiFetch("/nurse/translate-preview", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, target_lang, source_lang }),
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
  visit_time?: string | null;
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

export type HealthMetricType = "single" | "range" | "pair" | "scale" | "yesno";

export interface HealthMetricReading {
  value: number | string | boolean | null;
  secondaryValue?: number | string | null;
  date: string;
  recorded_at?: string;
}

export interface HealthMetricItem {
  key: string;
  label: string;
  unit: string;
  type: HealthMetricType;
  normalMin: number | null;
  normalMax: number | null;
  secondaryNormalMin?: number | null;
  secondaryNormalMax?: number | null;
  scaleMax?: number | null;
  pairLabels?: [string, string];
  needsReview?: boolean;
  status?: string;
  statusLabel?: string;
  measuredThisVisit?: boolean;
  readings: HealthMetricReading[];
}

export interface PatientTrendsResponse {
  patient_id: number;
  report_count: number;
  points: TrendPoint[];
  comparisons: VitalComparisonItem[];
  normal_ranges?: Record<string, { min: number | null; max: number | null }>;
  metrics?: HealthMetricItem[];
  summary_status: "insufficient_data" | "stable" | "attention" | "needs_attention" | string;
  summary_text: string;
}

export interface PatientMessageItem {
  id: number;
  patient_id: number;
  sender_user_id: number;
  sender_name?: string;
  sender_role?: string;
  recipient_user_id: number | null;
  is_mine: boolean;
  body: string;
  message_type?: "TEXT" | "LOCATION" | "LIVE_LOCATION";
  lat?: number | null;
  lng?: number | null;
  live_is_active?: boolean;
  live_expires_at?: string | null;
  live_ended_at?: string | null;
  live_duration_label?: string | null;
  deleted_for_everyone?: boolean;
  can_delete_for_everyone?: boolean;
  is_edited?: boolean;
  edited_at?: string | null;
  can_edit?: boolean;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface CareCircleMember {
  id: number;
  full_name: string;
  role: string;
  relation?: string;
  profile?: {
    age?: number | null;
    gender?: string;
    city?: string;
    condition?: string;
    service_zone?: string;
    skills?: string[];
    languages?: string[];
    service_zones?: string[];
    staff_type?: string;
    verified?: boolean;
    relation?: string;
    is_emergency_contact?: boolean;
    is_legal_guardian?: boolean;
    joined_at?: string | null;
  };
}

export interface MessagesThreadResponse {
  patient_id: number;
  patient_name: string;
  assigned_nurse: { id: number; full_name: string } | null;
  members?: CareCircleMember[];
  joined_events?: Array<{ id: string; text: string; created_at: string | null }>;
  join_notices?: string[];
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

export function sendMessage(
  token: string,
  body: string,
  patientId?: number,
  options?: {
    message_type?: "TEXT" | "LOCATION" | "LIVE_LOCATION";
    lat?: number;
    lng?: number;
    duration_minutes?: number;
    duration_label?: string;
    live_expires_at?: string;
  }
): Promise<PatientMessageItem> {
  return apiFetch("/messages", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      body,
      ...(patientId ? { patient_id: patientId } : {}),
      ...(options?.message_type ? { message_type: options.message_type } : {}),
      ...(options?.lat !== undefined ? { lat: options.lat } : {}),
      ...(options?.lng !== undefined ? { lng: options.lng } : {}),
      ...(options?.duration_minutes !== undefined ? { duration_minutes: options.duration_minutes } : {}),
      ...(options?.duration_label ? { duration_label: options.duration_label } : {}),
      ...(options?.live_expires_at ? { live_expires_at: options.live_expires_at } : {}),
    }),
  });
}

export function updateChatLiveLocation(
  token: string,
  messageId: number,
  lat: number,
  lng: number
): Promise<PatientMessageItem> {
  return apiFetch(`/messages/${messageId}/live-location`, token, {
    method: "PATCH",
    body: JSON.stringify({ lat, lng }),
  });
}

export function stopChatLiveLocation(
  token: string,
  messageId: number
): Promise<PatientMessageItem> {
  return apiFetch(`/messages/${messageId}/stop-live`, token, {
    method: "POST",
  });
}

export function deleteChatMessages(
  token: string,
  messageIds: number[],
  scope: "for_me" | "for_everyone"
): Promise<{ deleted_ids: number[]; scope: "for_me" | "for_everyone" }> {
  return apiFetch("/messages/delete", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message_ids: messageIds, scope }),
  });
}

export function clearChatMessages(
  token: string,
  patientId?: number
): Promise<{ cleared: boolean; patient_id: number }> {
  return apiFetch("/messages/clear", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patientId ? { patient_id: patientId } : {}),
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
  my_name?: string;
  patient_id: number;
  patient_name: string;
  relation?: string;
  is_emergency_contact?: boolean;
  is_legal_guardian?: boolean;
  granted_at: string;
  can_view_plan: boolean;
  can_tick_reminders: boolean;
  can_view_visits?: boolean;
  can_view_care_plan?: boolean;
  can_view_medication_records?: boolean;
  can_view_reports?: boolean;
  can_view_checkins?: boolean;
}> {
  return apiFetch("/family/me", token);
}

export interface FamilyHomeResponse {
  patient_id: number;
  patient_name: string;
  patient_first_name?: string;
  patient_age?: number | null;
  patient_gender?: string;
  patient_condition?: string;
  care_circle?: string[];
  patient_phone: string;
  relation: string;
  unread_notifications_count?: number;
  permissions: {
    can_view_visits: boolean;
    can_view_care_plan: boolean;
    can_view_medication_records: boolean;
    can_view_reports: boolean;
    can_view_checkins: boolean;
  };
  urgent_alerts: Array<{
    id: string | number;
    title: string;
    message: string;
    priority: string;
    is_critical: boolean;
    report_date?: string;
    source_type?: "report" | "checkin" | string;
    created_at: string;
  }>;
  next_visit: Visit | null;
  medicines_today: Array<{
    id: number;
    title: string;
    dose: string;
    time_of_day: string;
    reminder_type: string;
    is_when_needed?: boolean;
    status: "TAKEN" | "MISSED" | "PENDING" | "AS_NEEDED";
  }> | null;
  care_plan_today?: {
    done: number;
    total: number;
    items: Array<{
      id: string;
      title: string;
      category: string;
      done_today: boolean;
      completed_by: string | null;
    }>;
  } | null;
  today_timeline?: Array<{
    id: string;
    label: string;
    time: string;
    sort_ts: string;
    kind: string;
  }>;
  latest_readings: {
    recorded_at: string;
    visit_id?: number | null;
    temperature_unit?: string;
    bp: string | null;
    blood_sugar: string | number | null;
    spo2: string | number | null;
    pulse: string | number | null;
    temperature: string | number | null;
    is_abnormal?: {
      bp?: boolean;
      pulse?: boolean;
      blood_sugar?: boolean;
      spo2?: boolean;
      temperature?: boolean;
    };
  } | null;
}

export function fetchFamilyHome(token: string): Promise<FamilyHomeResponse> {
  return apiFetch("/family/home", token);
}

export function editChatMessage(
  token: string,
  messageId: number,
  body: string
): Promise<PatientMessageItem> {
  return apiFetch(`/messages/${messageId}/edit`, token, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

export function fetchFamilyNotificationPrefs(
  token: string
): Promise<{ chat_muted: boolean; safety_alerts_always_on: boolean }> {
  return apiFetch("/family/notification-preferences", token);
}

export function updateFamilyNotificationPrefs(
  token: string,
  chatMuted: boolean
): Promise<{ chat_muted: boolean; safety_alerts_always_on: boolean }> {
  return apiFetch("/family/notification-preferences", token, {
    method: "PATCH",
    body: JSON.stringify({ chat_muted: chatMuted }),
  });
}

export function leaveCareCircle(token: string): Promise<{ left: boolean; patient_id: number }> {
  return apiFetch("/family/leave", token, { method: "POST" });
}

export function changePassword(
  token: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean }> {
  return apiFetch("/auth/change-password", token, {
    method: "POST",
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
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

export interface FamilyPermissionsPayload {
  can_view_plan?: boolean;
  can_tick_reminders?: boolean;
  can_view_visits?: boolean;
  can_view_care_plan?: boolean;
  can_view_medication_records?: boolean;
  can_view_reports?: boolean;
  can_view_checkins?: boolean;
  can_view_charges?: boolean;
  relation?: FamilyRelation | string;
  is_emergency_contact?: boolean;
  emergency_contact_consent?: boolean;
}

export function updateFamilyPermissions(
  token: string,
  patientId: number,
  consentId: number,
  canViewPlanOrPayload: boolean | FamilyPermissionsPayload,
  canTickReminders?: boolean
) {
  const payload: FamilyPermissionsPayload =
    typeof canViewPlanOrPayload === "boolean"
      ? { can_view_plan: canViewPlanOrPayload, can_tick_reminders: Boolean(canTickReminders) }
      : canViewPlanOrPayload;
  return apiFetch(`/patients/${patientId}/family/${consentId}`, token, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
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

export interface StoreOrderItem {
  id: number;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price_paise: number;
}

export interface StoreOrder {
  id: number;
  patient_id: number;
  ordered_by_name: string;
  ordered_by_role: "patient" | "family" | string;
  is_mine: boolean;
  delivery_address: string;
  total_paise: number;
  currency: string;
  status: string;
  created_at: string | null;
  paid_at: string | null;
  items: StoreOrderItem[];
  paid_by_name?: string;
  receipt_name?: string;
  receipt_number?: string;
  provider?: string;
  gateway_order_id?: string;
  gateway_payment_id?: string;
  refunded_at?: string | null;
  refund_amount_paise?: number | null;
  refund_reason?: string;
}

export interface StoreDuplicateWarning {
  product_id: number;
  product_name: string;
  ordered_by_name: string;
  ordered_at: string | null;
  message: string;
}

export function fetchStoreDefaultAddress(
  token: string
): Promise<{ patient_id: number; delivery_address: string }> {
  return apiFetch("/store/default-address", token);
}

export function checkStoreOrderDuplicates(
  token: string,
  productIds: number[]
): Promise<{ warnings: StoreDuplicateWarning[] }> {
  return apiFetch("/store/orders/check-duplicates", token, {
    method: "POST",
    body: JSON.stringify({ product_ids: productIds }),
  });
}

export function createStoreOrder(
  token: string,
  items: Array<{ product_id: number; quantity: number }>,
  deliveryAddress?: string
): Promise<{
  order: StoreOrder;
  payment: {
    provider: "razorpay" | "mock" | string;
    key_id: string;
    order_id: string;
    amount_paise: number;
    currency: string;
    test_mode: boolean;
  };
}> {
  return apiFetch("/store/orders", token, {
    method: "POST",
    body: JSON.stringify({ items, delivery_address: deliveryAddress || null }),
  });
}

export function verifyStoreOrderPayment(
  token: string,
  orderId: number,
  payload: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
): Promise<StoreOrder> {
  return apiFetch(`/store/orders/${orderId}/verify`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function mockPayStoreOrder(token: string, orderId: number): Promise<StoreOrder> {
  return apiFetch(`/store/orders/${orderId}/mock-pay`, token, { method: "POST" });
}

export function fetchStoreOrders(token: string): Promise<StoreOrder[]> {
  return apiFetch("/store/orders", token);
}

export function refundStoreOrder(
  token: string,
  orderId: number,
  reason = ""
): Promise<StoreOrder> {
  return apiFetch(`/store/orders/${orderId}/refund`, token, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/** Local-timezone-safe YYYY-MM-DD (avoids UTC shift for IST and other timezones). */
export function getLocalIsoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export type CheckinMood = "GOOD" | "OKAY" | "NOT_WELL";
export type CheckinInputMethod = "TYPED" | "VOICE";
export type TextLang = "en" | "mr" | "hi" | "other";

export interface PatientCheckinItem {
  id: number;
  patient_id: number;
  checkin_date: string;
  mood: CheckinMood;
  symptoms: string[];
  note: string;
  original_text?: string;
  original_lang?: string;
  translated_en?: string | null;
  translated_text?: string | null;
  translated_lang?: string;
  translation_status?: string;
  input_method: CheckinInputMethod;
  alert_level: "NONE" | "ADVISE_DOCTOR" | string;
  escalated?: boolean;
  alert_keywords: string[];
  advice_message: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export function fetchPatientCheckins(token: string, days = 14): Promise<PatientCheckinItem[]> {
  return apiFetch(`/patient/checkins?days=${days}`, token);
}

export function upsertPatientCheckin(
  token: string,
  payload: {
    mood: CheckinMood;
    symptoms: string[];
    note: string;
    original_text?: string;
    original_lang?: string;
    input_method: CheckinInputMethod;
    checkin_date?: string;
  }
): Promise<PatientCheckinItem> {
  return apiFetch("/patient/checkins", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type CareRequestType = "CHECKUP_VISIT" | "FEW_HOURS" | "FULL_DAY" | "NIGHT_SHIFT" | "BED_CARE" | "OTHER";
export type ExtraCareStaffType = "nursing" | "non_nursing" | "not_sure";
export type CareRequestStatus =
  | "sent"
  | "awaiting_payment"
  | "paid"
  | "matching"
  | "unmatched"
  | "refunded"
  | "admin_reviewing"
  | "price_offered"
  | "patient_agreed"
  | "confirmed"
  | "patient_declined"
  | "admin_declined"
  | "cancelled"
  | "expired"
  | "REQUESTED"
  | "ASSIGNED"
  | "NOT_AVAILABLE"
  | "CANCELLED";

export interface CareRequestItem {
  id: number;
  patient_id: number;
  patient_name?: string;
  care_type: CareRequestType;
  staff_type?: ExtraCareStaffType;
  gender_preference?: string;
  start_date: string;
  start_time?: string;
  duration_text: string;
  duration_value?: number;
  duration_unit?: "hours" | "days" | "24h" | "night";
  hours_per_day?: number | null;
  note: string;
  original_text?: string;
  original_lang?: string;
  translated_en?: string | null;
  translation_status?: string;
  input_method?: CheckinInputMethod;
  status: CareRequestStatus;
  stage?: string;
  payment_status?: string;
  price_total?: number | null;
  price_total_paise?: number | null;
  price_per_day?: number | null;
  terms_version?: number | null;
  terms_accepted_at?: string | null;
  price_offered_at?: string | null;
  responded_at?: string | null;
  decline_reason?: string | null;
  confirmed_visit_ids?: number[];
  visit_id?: number | null;
  assigned_nurse_id: number | null;
  assigned_nurse_name: string | null;
  assigned_nurse_first_name?: string | null;
  assigned_nurse_photo_url?: string | null;
  assignment_expires_at?: string | null;
  matched_staff_name?: string | null;
  staff_care_notes?: string;
  start_photo_data_url?: string | null;
  completion_photo_data_url?: string | null;
  visit_summary?: {
    patient_age?: string;
    patient_gender?: string;
    health_overview?: string;
    disease_details?: string;
    needs_extra_care?: string;
    start_notes?: string;
    start_photo_taken_at?: string;
    start_photo_2_data_url?: string | null;
    start_photo_2_taken_at?: string;
    stay_duration_text?: string;
    final_health_status?: string;
    visit_feedback?: string;
    completion_photo_taken_at?: string;
    completion_photo_2_data_url?: string | null;
    completion_photo_2_taken_at?: string;
  };
  admin_message: string | null;
  can_act?: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export async function transcribeSpeechAudio(
  token: string,
  fileUri: string
): Promise<{ text: string; language_code: string }> {
  const form = new FormData();
  form.append("file", {
    uri: fileUri,
    name: "voice.m4a",
    type: "audio/m4a",
  } as unknown as Blob);
  const res = await fetch(`${API_BASE_URL}/patient/speech-to-text`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`STT failed (${res.status})`);
  }
  return res.json();
}

export function fetchPatientCareRequests(token: string): Promise<CareRequestItem[]> {
  return apiFetch("/patient/care-requests", token);
}

export function createPatientCareRequest(
  token: string,
  payload: {
    care_type: CareRequestType;
    staff_type?: ExtraCareStaffType;
    gender_preference?: "" | "any" | "female" | "male";
    start_date: string;
    start_time?: string;
    duration_text?: string;
    duration_value?: number;
    duration_unit?: "hours" | "days" | "24h" | "night";
    hours_per_day?: number | null;
    note: string;
    original_text?: string;
    original_lang?: string;
    input_method?: CheckinInputMethod;
    terms_accepted?: boolean;
    request_only?: boolean;
    patient_name?: string;
    patient_phone?: string;
    patient_email?: string;
    patient_address?: string;
  }
): Promise<CareRequestItem> {
  return apiFetch("/patient/care-requests", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function editPatientCareRequest(
  token: string,
  requestId: number,
  payload: {
    start_date?: string;
    start_time?: string;
    duration_value?: number;
    duration_unit?: "hours" | "days" | "24h" | "night";
    note?: string;
  }
): Promise<CareRequestItem> {
  return apiFetch(`/patient/care-requests/${requestId}`, token, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deletePatientCareRequest(
  token: string,
  requestId: number
): Promise<{ ok: boolean; deleted_id: number }> {
  return apiFetch(`/patient/care-requests/${requestId}`, token, {
    method: "DELETE",
  });
}

export interface ExtraCareAvailability {
  nursing_available: boolean;
  non_nursing_available: boolean;
  nursing_minimum_hours: number | null;
  non_nursing_minimum_hours: number | null;
  nursing_has_24h: boolean;
  non_nursing_has_24h: boolean;
}

export interface ExtraCareQuote {
  staff_type: "nursing" | "non_nursing";
  care_type: CareRequestType;
  day_hours: number;
  night_hours: number;
  total_hours: number;
  total_paise: number;
  currency: string;
  minimum_hours_applied: number;
  terms_text: string;
  terms_version: number;
}

export interface RefundPolicyTierItem {
  id: number;
  min_hours_before_start: number;
  refund_percent: number;
  deduction_paise: number;
  label: string;
}

export interface ActiveRefundPolicy {
  scope?: string;
  enabled?: boolean;
  version: number;
  terms_text: string;
  tiers: RefundPolicyTierItem[];
}

export function fetchRefundPolicy(
  token: string,
  scope: "extra_care" | "care_cases" | "store" = "extra_care"
): Promise<ActiveRefundPolicy> {
  return apiFetch(`/refund-policy?scope=${encodeURIComponent(scope)}`, token);
}

export interface ExtraCarePaymentInfo {
  id: number;
  care_request_id: number;
  patient_id: number;
  provider: string;
  key_id?: string;
  order_id?: string;
  gateway_order_id: string;
  gateway_payment_id: string;
  qr_id?: string;
  qr_image_url?: string;
  upi_qr_payload: string;
  upi_intent_url: string;
  amount_paise: number;
  currency: string;
  status: "pending" | "paid" | "failed" | "expired" | "none";
  expires_at: string | null;
  paid_at: string | null;
  failure_reason: string;
  test_mode: boolean;
  receipt_number: string;
}

export function fetchExtraCareAvailability(token: string): Promise<ExtraCareAvailability> {
  return apiFetch("/extra-care/availability", token);
}

export interface ExtraCareRateCard {
  id: number;
  staff_type: "nursing" | "non_nursing";
  day_hourly_rate_paise: number;
  night_hourly_rate_paise: number;
  night_start_hour: number;
  night_end_hour: number;
  minimum_hours: number;
  full_day_rate_paise: number | null;
  flat_24h_rate_paise: number | null;
  night_shift_rate_paise: number | null;
  currency: string;
  note?: string;
}

export function fetchExtraCareRateCards(
  token: string
): Promise<{ nursing: ExtraCareRateCard | null; non_nursing: ExtraCareRateCard | null }> {
  return apiFetch("/extra-care/rate-cards", token);
}

export function fetchExtraCareQuote(
  token: string,
  payload: {
    staff_type: "nursing" | "non_nursing";
    care_type: CareRequestType;
    start_date: string;
    start_time: string;
    duration_value: number;
    duration_unit: "hours" | "days" | "24h" | "night";
    hours_per_day?: number | null;
  }
): Promise<ExtraCareQuote> {
  return apiFetch("/extra-care/quote", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function initiateCareRequestPayment(
  token: string,
  requestId: number
): Promise<ExtraCarePaymentInfo> {
  return apiFetch(`/patient/care-requests/${requestId}/pay`, token, { method: "POST" });
}

export function fetchCareRequestPaymentStatus(
  token: string,
  requestId: number
): Promise<ExtraCarePaymentInfo> {
  return apiFetch(`/patient/care-requests/${requestId}/payment-status`, token);
}

export function mockPayCareRequest(
  token: string,
  requestId: number,
  outcome: "paid" | "failed" = "paid"
): Promise<ExtraCarePaymentInfo> {
  return apiFetch(`/patient/care-requests/${requestId}/mock-pay`, token, {
    method: "POST",
    body: JSON.stringify({ outcome }),
  });
}

export function verifyCareRequestRazorpayPayment(
  token: string,
  requestId: number,
  payload: {
    razorpay_payment_id: string;
    razorpay_order_id: string;
    razorpay_signature: string;
  }
): Promise<ExtraCarePaymentInfo> {
  return apiFetch(`/patient/care-requests/${requestId}/payment/verify`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function careRequestReceiptUrl(requestId: number): string {
  return `${API_BASE_URL}/patient/care-requests/${requestId}/receipt.pdf`;
}

export function agreePatientCareRequest(token: string, requestId: number): Promise<CareRequestItem> {
  return apiFetch(`/patient/care-requests/${requestId}/agree`, token, { method: "POST" });
}

export function declinePatientCareRequest(token: string, requestId: number): Promise<CareRequestItem> {
  return apiFetch(`/patient/care-requests/${requestId}/decline`, token, { method: "POST" });
}

export function cancelPatientCareRequest(token: string, requestId: number): Promise<CareRequestItem> {
  return apiFetch(`/patient/care-requests/${requestId}/cancel`, token, { method: "PATCH" });
}

export interface MedicineHistoryDose {
  medicine: string;
  slot: string;
  scheduled_time: string | null;
  taken_at: string | null;
  status: "TAKEN" | "MISSED" | "UPCOMING" | "NO_DATA" | "AS_NEEDED_TAKEN" | "AS_NEEDED";
  taken_late?: boolean;
}

export interface MedicineHistoryDay {
  date: string;
  taken: number;
  expected: number;
  doses: MedicineHistoryDose[];
}

export interface MedicineHistoryResponse {
  from: string;
  to: string;
  streak: number;
  schedule_warnings: string[];
  days: MedicineHistoryDay[];
}

export function fetchPatientMedicineHistory(
  token: string,
  fromDate: string,
  toDate: string
): Promise<MedicineHistoryResponse> {
  return apiFetch(
    `/patient/medicine-history?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`,
    token
  );
}

export interface VisitSummarySubMetric {
  key: string;
  label: string;
  unit: string;
  normalMin: number | null;
  normalMax: number | null;
  has_range: boolean;
  measured_this_visit: boolean;
  current_value: string | null;
  current_num: number | null;
  previous_value: string | null;
  previous_num: number | null;
  is_first_reading: boolean;
  delta: number | null;
  direction: string;
  change_text: string;
  status: "higher" | "lower" | "normal" | "no_range" | "not_measured" | string;
  status_label: string;
  out_of_range: boolean;
}

export interface VisitSummaryMetric extends VisitSummarySubMetric {
  type: "single" | "pair" | "scale" | "yesno" | string;
  order: number;
  secondaryNormalMin?: number | null;
  secondaryNormalMax?: number | null;
  pairLabels?: string[];
  scaleMax?: number | null;
  sub_metrics?: VisitSummarySubMetric[];
}

export interface VisitSummaryVital {
  key?: string;
  name: string;
  value: string;
  unit: string;
  out_of_range: boolean;
  needs_review: boolean;
  status: string;
  status_label?: string;
}

export interface LatestVisitSummaryResponse {
  visit: {
    visit_id: number;
    visit_date: string;
    visit_time: string;
    nurse_name?: string;
    visit_number?: number;
    visits_in_plan?: number;
    previous_visit_date?: string | null;
  } | null;
  vitals: VisitSummaryVital[];
  metrics?: VisitSummaryMetric[];
  answers: Array<{ key: string; label: string; value: string; highlight: boolean }>;
  disclaimer: string;
}

export function fetchLatestVisitSummary(token: string): Promise<LatestVisitSummaryResponse> {
  return apiFetch("/patient/visit-summary/latest", token);
}

export function fetchPatientCurrentVisits(token: string): Promise<Visit[]> {
  return apiFetch("/patient/visits?scope=current", token);
}

export interface PatientReportHistoryEntry {
  report_id: number;
  visit_id: number;
  visit_date: string;
  original_visit_date?: string | null;
  visit_time: string;
  nurse_name: string;
  nurse_phone?: string | null;
  in_progress?: boolean;
  created_at: string | null;
}

export interface PatientReportHistoryEpisode {
  episode_id: number;
  started_at: string | null;
  closed_at: string | null;
  date_range: { from: string; to: string };
  visit_count: number;
  reports: PatientReportHistoryEntry[];
}

export function fetchPatientReportHistory(token: string): Promise<PatientReportHistoryEpisode[]> {
  return apiFetch("/patient/reports?scope=history", token);
}

export function deletePatientReport(token: string, reportId: number): Promise<{ id: number; hidden: boolean }> {
  return apiFetch(`/patient/reports/${reportId}`, token, { method: "DELETE" });
}

export interface PatientAddress {
  line: string;
  city: string;
  state: string;
  pincode: string;
}

export interface PatientProfile {
  patient_id: number;
  full_name: string;
  email: string;
  phone: string;
  role: string;
  address: PatientAddress;
  date_of_birth: string;
  gender: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  preferred_language: "en" | "hi" | "mr" | string;
  pending_changes?: Record<string, string>;
  verification?: Record<string, { status: string; dev_otp?: string }>;
}

export function fetchPatientProfile(token: string): Promise<PatientProfile> {
  return apiFetch("/patient/profile", token);
}

export function updatePatientProfile(
  token: string,
  payload: Partial<{
    full_name: string;
    email: string;
    phone: string;
    address: PatientAddress;
    date_of_birth: string;
    gender: "male" | "female" | "other";
    emergency_contact_name: string;
    emergency_contact_phone: string;
    preferred_language: "en" | "hi" | "mr";
  }>
): Promise<PatientProfile> {
  return apiFetch("/patient/profile", token, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function verifyPatientContact(
  token: string,
  changeType: "email" | "phone",
  otpCode: string
): Promise<PatientProfile> {
  return apiFetch("/patient/profile/verify-contact", token, {
    method: "POST",
    body: JSON.stringify({ change_type: changeType, otp_code: otpCode }),
  });
}

export function inviteFamilyMemberV2(
  token: string,
  payload: {
    full_name: string;
    email: string;
    relation: FamilyRelation | string;
    is_emergency_contact?: boolean;
    emergency_contact_consent?: boolean;
    can_view_visits?: boolean;
    can_view_care_plan?: boolean;
    can_view_medication_records?: boolean;
    can_view_reports?: boolean;
    can_view_checkins?: boolean;
  }
): Promise<
  FamilyMemberItem & {
    invite_token: string;
    invite_link: string;
    app_download_url: string;
    expires_at: string;
    otp_code: string;
  }
> {
  return apiFetch("/patient/family/invite", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function resendFamilyInvite(
  token: string,
  consentId: number
): Promise<{
  id: number;
  invite_status: string;
  invite_token: string;
  invite_link: string;
  otp_code: string;
  expires_at: string;
}> {
  return apiFetch(`/patient/family/${consentId}/resend`, token, {
    method: "POST",
  });
}

export function cancelFamilyInvite(
  token: string,
  consentId: number
): Promise<{ cancelled: boolean; id: number }> {
  return apiFetch(`/patient/family/${consentId}/cancel`, token, {
    method: "POST",
  });
}

export async function acceptFamilyInvite(payload: {
  invite_token?: string;
  email?: string;
  phone?: string;
  otp_code?: string;
  new_password: string;
}): Promise<{ access_token: string; token_type: string; user: AuthUser }> {
  const res = await fetch(`${API_BASE_URL}/family/accept-invite`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      typeof data?.detail === "string" ? data.detail : `Request failed (${res.status})`,
      res.status
    );
  }
  await saveSession(data.access_token, data.user);
  return data;
}

export async function requestFamilyAccess(payload: {
  email?: string;
  note?: string;
  token?: string;
}): Promise<{ requested: boolean; message: string }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (payload.token) {
    headers.Authorization = `Bearer ${payload.token}`;
  }
  const res = await fetch(`${API_BASE_URL}/family/request-access`, {
    method: "POST",
    headers,
    body: JSON.stringify({ email: payload.email, note: payload.note || "" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      typeof data?.detail === "string" ? data.detail : `Request failed (${res.status})`,
      res.status
    );
  }
  await saveSession(data.access_token, data.user);
  return data;
}

export interface FamilyPreviewResponse {
  consent_id: number;
  permissions: Record<string, boolean>;
  visits: Visit[] | null;
  care_plan: ApprovedPlanItem[] | null;
  medication_records: Array<{ id: number; title: string; slot: string; last_done_date: string | null }> | null;
  reports: Array<{ report_id: number; visit_id: number; visit_date: string }> | null;
  checkins: PatientCheckinItem[] | null;
}

export function fetchFamilyPreview(token: string, consentId: number): Promise<FamilyPreviewResponse> {
  return apiFetch(`/patient/family/${consentId}/preview`, token);
}

export interface PrivacyDeleteRequestItem {
  id: number;
  status: string;
  reason: string;
  admin_note?: string;
  created_at: string | null;
}

export function requestPrivacyDelete(token: string, reason: string): Promise<PrivacyDeleteRequestItem> {
  return apiFetch("/patient/privacy/delete-request", token, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function fetchPrivacyDeleteRequests(token: string): Promise<PrivacyDeleteRequestItem[]> {
  return apiFetch("/patient/privacy/delete-request", token);
}

export interface NotificationPrefs {
  medicine_reminders: boolean;
  visit_updates: boolean;
  alerts: boolean;
  daily_checkin_reminder?: boolean;
  daily_checkin_reminder_time?: string;
  insurance_in_app?: boolean;
  insurance_email?: boolean;
  insurance_push?: boolean;
  preferred_language?: "en" | "hi" | "mr";
  urgent_health_alerts: boolean;
  urgent_health_alerts_locked: boolean;
}

export function fetchNotificationPrefs(token: string): Promise<NotificationPrefs> {
  return apiFetch("/patient/notification-preferences", token);
}

export function updateNotificationPrefs(
  token: string,
  payload: Partial<{
    medicine_reminders: boolean;
    visit_updates: boolean;
    alerts: boolean;
    daily_checkin_reminder: boolean;
    insurance_in_app: boolean;
    insurance_email: boolean;
    insurance_push: boolean;
    preferred_language: "en" | "hi" | "mr";
  }>
): Promise<NotificationPrefs> {
  return apiFetch("/patient/notification-preferences", token, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export interface NurseVisit extends Visit {
  duration_minutes?: number;
  last_patient_reminder_at?: string | null;
  patient_age?: number | null;
  patient_address?: string;
  template_names?: string[];
  assigned_at?: string | null;
  in_progress?: boolean;
  is_replacement?: boolean;
  cover_needed?: boolean;
  priority?: "NORMAL" | "CRITICAL" | string;
  first_visit_done?: boolean;
  covered_by?: string | null;
  covering_for?: string | null;
  arrived_at?: string | null;
  finished_at?: string | null;
  staff_type?: string;
  care_request_id?: number | null;
  staff_amount_paise?: number | null;
  care_request_help_note?: string;
  extra_charges_total?: number;
  has_pending_extra_charges?: boolean;
  extra_charges_pending_count?: number;
  charges_status?: "OPEN" | "SETTLED";
  charges_settled_at?: string | null;
  actual_duration_minutes?: number | null;
  handover_note?: string;
}

export interface NursePatient {
  id: number;
  name: string;
  age: number | null;
  sex: string;
  phone: string;
  address: string;
  templates: { id: number; name: string }[];
  next_visit_date: string | null;
  next_visit_status: string | null;
  last_visit_date?: string | null;
  missed_doses_7d?: number;
  latest_report: VisitReportData | null;
  access_ends_at?: string | null;
  cover_only?: boolean;
}

export function fetchNurseVisits(token: string): Promise<NurseVisit[]> {
  return apiFetch("/nurse/visits", token);
}

export function fetchNursePatients(token: string): Promise<NursePatient[]> {
  return apiFetch("/nurse/patients", token);
}

export function remindPatientVisit(
  token: string,
  visitId: number
): Promise<{ visit_id: number; reminded_at: string; disabled_until: string }> {
  return apiFetch(`/nurse/visits/${visitId}/remind-patient`, token, {
    method: "POST",
  });
}

export interface NurseOverviewReport {
  visit_id: number;
  visit_number: number;
  visit_date: string;
  original_visit_date?: string | null;
  visit_time: string;
  visited_by_name: string;
  covered_by_another_nurse: boolean;
  vitals: {
    name: string;
    value: string;
    unit: string;
    highlight?: boolean;
    flag?: "HIGH" | "LOW" | string | null;
    normal_range?: string | null;
  }[];
  notes?: string;
}

export interface NurseOverviewCareTest {
  key: string;
  label: string;
  unit: string;
  type: string;
  normal_min?: number | null;
  normal_max?: number | null;
}

export interface NurseOverviewUpcomingVisit {
  id: number;
  visit_date: string;
  original_visit_date?: string | null;
  visit_time: string;
  status: string;
  nurse_accepted: boolean;
  patient_accepted: boolean;
  accepted_by_user_id?: number | null;
  accepted_by_name?: string | null;
  covered_by_another_nurse: boolean;
  covered_by_nurse_name?: string | null;
}

export interface NursePatientOverviewResponse {
  is_cover_nurse: boolean;
  assigned_nurse_name: string;
  access_ends_at: string | null;
  edit_window_hours: number;
  patient: {
    id: number;
    name: string;
    age: number | null;
    sex: string;
    phone: string;
    address: string;
    templates: { id: number; name: string }[];
  };
  total_planned_visits: number;
  completed_visits_count: number;
  covered_visit: (NurseVisit & { patient_address?: string }) | null;
  care_plan_tests: NurseOverviewCareTest[];
  completed_reports: NurseOverviewReport[];
  upcoming_visits: NurseOverviewUpcomingVisit[];
}

export function fetchNursePatientOverview(
  token: string,
  patientId: number,
  lang = "en"
): Promise<NursePatientOverviewResponse> {
  return apiFetch(`/nurse/patients/${patientId}/overview?lang=${encodeURIComponent(lang)}`, token);
}

export function fetchNursePatientCheckins(
  token: string,
  patientId: number,
  days = 14,
  targetLang?: string
): Promise<PatientCheckinItem[]> {
  const q = targetLang ? `&target_lang=${encodeURIComponent(targetLang)}` : "";
  return apiFetch(`/nurse/patients/${patientId}/checkins?days=${days}${q}`, token);
}

export function fetchDoctorPatientCheckins(
  token: string,
  patientId: number,
  days = 14,
  targetLang?: string
): Promise<PatientCheckinItem[]> {
  const q = targetLang ? `&target_lang=${encodeURIComponent(targetLang)}` : "";
  return apiFetch(`/doctor/patients/${patientId}/checkins?days=${days}${q}`, token);
}

export function fetchFamilyPatientCheckins(
  token: string,
  patientId: number,
  days = 14,
  targetLang?: string
): Promise<PatientCheckinItem[]> {
  const q = targetLang ? `&target_lang=${encodeURIComponent(targetLang)}` : "";
  return apiFetch(`/family/patients/${patientId}/checkins?days=${days}${q}`, token);
}

export interface ScheduleCheckResponse {
  available: boolean;
  conflict: {
    code?: string;
    conflicting_visit_id?: number;
    visit_date?: string;
    visit_time?: string;
    conflicting_care_request_id?: number;
    start_date?: string;
    care_type?: string;
  } | null;
  suggested_slots: string[];
}

export function checkNurseSchedule(
  token: string,
  startIso: string,
  duration = 60
): Promise<ScheduleCheckResponse> {
  return apiFetch(
    `/nurse/schedule-check?start=${encodeURIComponent(startIso)}&duration=${duration}`,
    token
  );
}

export interface NurseReportItem {
  id?: number;
  visit_id: number;
  patient_id: number;
  patient_name: string;
  visit_date: string;
  original_visit_date?: string | null;
  visit_time: string;
  visit_status?: string;
  visit_number?: number;
  total_visits?: number;
  extra_tests_awaiting?: number;
  version?: number;
  sync_status?: string;
  can_edit?: boolean;
  edit_deadline?: string;
  submitted_at?: string;
  edited_at?: string | null;
  overdue?: boolean;
  extra_tests_count?: number;
  extra_items_pending?: number;
  extra_items_approved?: number;
}

export function fetchNurseReports(
  token: string,
  status: "to_fill" | "draft" | "submitted",
  params?: { q?: string; from?: string; to?: string }
): Promise<NurseReportItem[]> {
  const sp = new URLSearchParams({ status });
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  if (params?.from?.trim()) sp.set("from", params.from.trim());
  if (params?.to?.trim()) sp.set("to", params.to.trim());
  return apiFetch(`/nurse/reports?${sp.toString()}`, token);
}

export function sendNurseDraftWarning(
  token: string,
  patientId: number,
  visitId: number,
  deadlineLabel: string
): Promise<{ sent: boolean }> {
  return apiFetch("/nurse/draft-warning", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      patient_id: patientId,
      visit_id: visitId,
      deadline_label: deadlineLabel,
    }),
  });
}

export function editNurseVisitReport(
  token: string,
  visitId: number,
  payload: {
    edit_reason: string;
    answers?: Record<string, unknown>;
    temperature_unit?: "F" | "C";
    notes?: string;
    internal_notes?: string;
    bp_systolic?: number;
    bp_diastolic?: number;
    pulse?: number;
    weight?: number;
    blood_sugar?: number;
    spo2?: number;
    temperature?: number;
  }
): Promise<{
  id: number;
  visit_id: number;
  status: string;
  version: number;
  edited_at: string | null;
  edit_reason: string;
  sync_status: string;
}> {
  return apiFetch(`/nurse/visits/${visitId}/report`, token, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export interface ClinicalThreshold {
  vital_key: string;
  label: string;
  unit: string;
  low_threshold: number | null;
  high_threshold: number | null;
}

export function fetchClinicalThresholds(token: string): Promise<ClinicalThreshold[]> {
  return apiFetch("/clinical-thresholds", token);
}

export interface ReassignmentResult {
  reassigned: boolean;
  visit_id: number;
  from_nurse_id?: number | null;
  to_nurse_id?: number | null;
  to_nurse_name?: string | null;
  needs_nurse: boolean;
  decision_log?: string[];
}

export interface CoverCandidate {
  nurse_id: number;
  first_name: string;
  display_name?: string;
  phone?: string | null;
  can_message?: boolean;
  city?: string;
  area: string;
  distance_km: number | null;
  skills: string[];
  languages?: string[];
  free_window?: string;
  free_minutes?: number;
  todays_load: number;
  seen_before?: boolean;
}

export interface VisitCoverOptions {
  visit_id: number;
  visit_date: string;
  original_visit_date?: string | null;
  visit_time: string;
  priority: string;
  cover_needed: boolean;
  cover_candidates: CoverCandidate[];
  can_reschedule: boolean;
  reschedule_block_reason: "CRITICAL_VISIT" | "FIRST_VISIT" | "TOO_FAR" | string | null;
  can_support: boolean;
  visits?: VisitCoverOptions[];
}

export interface CoverRequestItem {
  id: number;
  visit_id: number;
  from_nurse?: number;
  to_nurse?: number;
  requester_name?: string;
  requester_phone?: string | null;
  requester_can_message?: boolean;
  area?: string;
  visit_date?: string;
  visit_time?: string;
  duration_minutes?: number;
  care_type?: string[];
  status: string;
  note?: string;
  created_at?: string;
  expires_at: string;
  server_now?: string;
}

export function cannotAttendVisit(
  token: string,
  visitId: number,
  reason: string,
  note: string = "",
  visitIds?: number[]
): Promise<VisitCoverOptions> {
  return apiFetch(`/nurse/visits/${visitId}/cannot-attend`, token, {
    method: "POST",
    body: JSON.stringify({ reason, note, ...(visitIds && visitIds.length ? { visit_ids: visitIds } : {}) }),
  });
}

export function fetchCoverCandidates(token: string, visitId: number): Promise<CoverCandidate[]> {
  return apiFetch(`/nurse/visits/${visitId}/cover-candidates`, token);
}

export function createCoverRequest(
  token: string,
  visitId: number,
  candidateNurseId: number,
  note: string = ""
): Promise<CoverRequestItem> {
  return apiFetch(`/nurse/visits/${visitId}/cover-requests`, token, {
    method: "POST",
    body: JSON.stringify({ candidate_nurse_id: candidateNurseId, note }),
  });
}

export function escalateVisitCoverToAdmin(
  token: string,
  visitId: number,
  reason: string = "",
  area: string = ""
): Promise<{ ok: boolean; visit_id: number; cover_needed: boolean; area: string }> {
  return apiFetch(`/nurse/visits/${visitId}/cover-escalate`, token, {
    method: "POST",
    body: JSON.stringify({ reason, area }),
  });
}

export function fetchIncomingCoverRequests(token: string): Promise<CoverRequestItem[]> {
  return apiFetch("/nurse/cover-requests/incoming", token);
}

export function acceptCoverRequest(
  token: string,
  reqId: number
): Promise<{ id: number; status: string; visit_id: number; nurse_id: number }> {
  return apiFetch(`/nurse/cover-requests/${reqId}/accept`, token, {
    method: "POST",
  });
}

export function declineCoverRequest(
  token: string,
  reqId: number,
  reason: string = ""
): Promise<{ id: number; status: string; visit_id: number }> {
  return apiFetch(`/nurse/cover-requests/${reqId}/decline`, token, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function cancelCoverRequest(
  token: string,
  reqId: number
): Promise<{ id: number; status: string; visit_id: number }> {
  return apiFetch(`/nurse/cover-requests/${reqId}/cancel`, token, {
    method: "POST",
  });
}

export interface NurseCredentialItem {
  id: string;
  title: string;
  institute: string;
  year: string;
  photo_data_url?: string | null;
  status: "Waiting for admin" | "Verified" | "Rejected" | string;
  rejection_reason?: string | null;
}

export interface WeeklyAvailabilityDay {
  enabled: boolean;
  start: string;
  end: string;
}

export type WeeklyAvailabilityMap = Record<
  "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun",
  WeeklyAvailabilityDay
>;

export interface NurseSelfProfile {
  nurse_id: number;
  full_name: string;
  email?: string;
  role?: string;
  work_phone: string | null;
  home_address?: string;
  photo_data_url?: string | null;
  share_phone_with_colleagues: boolean;
  profile_complete?: boolean;
  completeness_pct?: number;
  phone_shared_consent_at?: string | null;
  organization_id?: string;
  service_zones?: string[];
  city?: string;
  skills?: string[];
  languages?: string[];
  max_visits_per_day?: number;
  education?: NurseCredentialItem[];
  certificates?: NurseCredentialItem[];
  weekly_availability?: WeeklyAvailabilityMap;
}

export interface NurseMeResponse {
  id: number;
  email: string;
  full_name: string;
  role: string;
  staff_type?: string;
  id_verification_status?: string;
  work_phone: string | null;
  profile_complete: boolean;
  phone_shared_consent_at: string | null;
}

export function fetchNurseMe(token: string): Promise<NurseMeResponse> {
  return apiFetch("/nurse/me", token);
}

export function confirmNursePhoneConsent(
  token: string
): Promise<{ nurse_id: number; phone_shared_consent_at: string; already_consented: boolean }> {
  return apiFetch("/nurse/profile/consent", token, { method: "POST" });
}

export function fetchNurseProfile(token: string): Promise<NurseSelfProfile> {
  return apiFetch("/nurse/profile", token);
}

export function patchNurseProfile(
  token: string,
  payload: {
    full_name?: string;
    work_phone?: string | null;
    home_address?: string;
    photo_data_url?: string | null;
    share_phone_with_colleagues?: boolean;
    languages?: string[];
    service_zones?: string[];
    education?: NurseCredentialItem[];
    certificates?: NurseCredentialItem[];
    weekly_availability?: WeeklyAvailabilityMap;
  }
): Promise<NurseSelfProfile> {
  return apiFetch("/nurse/profile", token, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export interface NurseColleagueProfile {
  nurse_id: number;
  full_name: string;
  photo_data_url?: string | null;
  languages: string[];
  service_zones: string[];
  city: string;
  work_phone: string | null;
  weekly_availability: WeeklyAvailabilityMap;
  verified_certificates: NurseCredentialItem[];
}

export function fetchNurseColleagueProfile(
  token: string,
  nurseId: number
): Promise<NurseColleagueProfile> {
  return apiFetch(`/nurse/colleagues/${nurseId}/profile`, token);
}

export function reportNurseProblem(
  token: string,
  payload: {
    note: string;
    screenshot_data_url?: string | null;
    build_label?: string;
    device_info?: string;
  }
): Promise<{ ok: boolean }> {
  return apiFetch("/nurse/report-problem", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface NurseThreadItem {
  id: number;
  nurse_a: number;
  nurse_b: number;
  other_nurse_id: number | null;
  other_nurse_name: string | null;
  other_nurse_phone?: string | null;
  cover_request_id: number | null;
  cover_request_status?: string | null;
  cover_request_created_at?: string | null;
  cover_request_expires_at?: string | null;
  server_now?: string | null;
  cover_visit_date?: string | null;
  cover_visit_time?: string | null;
  cover_visit_duration_minutes?: number | null;
  cover_area?: string | null;
  cover_care_type?: string[];
  is_incoming?: boolean;
  can_assign?: boolean;
  current_nurse_id?: number | null;
  current_nurse_name?: string | null;
  main_nurse_id?: number | null;
  is_other_main_nurse?: boolean;
  is_back_with_main?: boolean;
  visit_id: number | null;
  created_at: string;
  closed_at: string | null;
  unread_count: number;
  last_message: {
    id: number;
    sender_id: number;
    text: string;
    created_at: string;
  } | null;
}

export interface NurseMessageItem {
  id: number;
  thread_id: number;
  sender_id: number;
  text: string;
  created_at: string;
  read_at: string | null;
}

export function createOrGetNurseThread(
  token: string,
  payload: { other_nurse_id: number; cover_request_id?: number | null; visit_id?: number | null }
): Promise<{
  id: number;
  nurse_a: number;
  nurse_b: number;
  cover_request_id: number | null;
  cover_request_status?: string | null;
  cover_visit_date?: string | null;
  cover_visit_time?: string | null;
  cover_area?: string | null;
  is_incoming?: boolean;
  visit_id: number | null;
  created_at: string;
  closed_at: string | null;
  reused: boolean;
}> {
  return apiFetch("/nurse/threads", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchNurseThreads(token: string): Promise<NurseThreadItem[]> {
  return apiFetch("/nurse/threads", token);
}

export function deleteNurseThreads(
  token: string,
  threadIds: number[]
): Promise<{ deleted_ids: number[] }> {
  return apiFetch("/nurse/threads/delete", token, {
    method: "POST",
    body: JSON.stringify({ thread_ids: threadIds }),
  });
}

export interface NurseThreadCoverRequest {
  id: number;
  visit_id: number;
  from_nurse: number;
  to_nurse: number;
  status: string;
  created_at: string | null;
  expires_at: string | null;
  decided_at: string | null;
  visit_date: string | null;
  visit_time: string | null;
  duration_minutes: number | null;
  area: string;
  care_type: string[];
  is_incoming: boolean;
  is_transferred_back: boolean;
  current_nurse_name: string | null;
}

export function fetchNurseThreadMessages(
  token: string,
  threadId: number
): Promise<{
  thread: NurseThreadItem;
  cover_requests?: NurseThreadCoverRequest[];
  messages: NurseMessageItem[];
}> {
  return apiFetch(`/nurse/threads/${threadId}/messages`, token);
}

export interface NurseAdminMessageItem {
  id: number;
  nurse_id: number;
  sender_id: number;
  sender_role: "NURSE" | "ADMIN";
  text: string;
  created_at: string;
  read_at: string | null;
}

export function fetchNurseAdminChat(token: string): Promise<{
  nurse_id: number;
  messages: NurseAdminMessageItem[];
}> {
  return apiFetch("/nurse/admin-chat", token);
}

export function sendNurseAdminMessage(
  token: string,
  text: string
): Promise<NurseAdminMessageItem> {
  return apiFetch("/nurse/admin-chat", token, {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export function sendNurseThreadMessage(
  token: string,
  threadId: number,
  text: string
): Promise<NurseMessageItem> {
  return apiFetch(`/nurse/threads/${threadId}/messages`, token, {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export function requestVisitReschedule(
  token: string,
  visitId: number,
  payload: { visit_date: string; visit_time: string; reason: string }
): Promise<Visit> {
  return apiFetch(`/nurse/visits/${visitId}/reschedule-request`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createSupportRequest(
  token: string,
  visitId: number,
  payload: { type?: string; note: string; visit_ids?: number[] }
): Promise<{
  id: number;
  nurse_id: number;
  visit_ids: number[];
  reason: string;
  note: string;
  status: string;
  patient_message: string;
}> {
  return apiFetch(`/nurse/visits/${visitId}/support-request`, token, {
    method: "POST",
    body: JSON.stringify({ type: payload.type || "NO_COVER", note: payload.note, ...(payload.visit_ids ? { visit_ids: payload.visit_ids } : {}) }),
  });
}

export function declineVisitAssignment(
  token: string,
  visitId: number,
  reason: string = "DECLINED"
): Promise<ReassignmentResult> {
  return apiFetch(`/nurse/visits/${visitId}/decline-assignment`, token, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export type NurseUnavailabilityType = "SICK" | "EMERGENCY" | "LEAVE" | "OTHER";

export interface NurseUnavailabilityResponse {
  id: number;
  status: string;
  type: NurseUnavailabilityType | string;
  affected_visits: VisitCoverOptions[];
}

export interface NurseUnavailabilityItem {
  id: number;
  type: NurseUnavailabilityType | string;
  start_at: string | null;
  end_at: string | null;
  reason: string;
  status: string;
  mode: string;
  created_at: string | null;
}

export function fetchNurseUnavailability(
  token: string
): Promise<{ items: NurseUnavailabilityItem[] }> {
  return apiFetch("/nurse/unavailability", token);
}

export function createNurseUnavailability(
  token: string,
  payload: {
    start_at: string;
    end_at: string;
    type: NurseUnavailabilityType;
    reason: string;
  }
): Promise<NurseUnavailabilityResponse> {
  return apiFetch("/nurse/unavailability", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface VisitPatientLocation {
  visit_id: number;
  source: "PIN" | "LIVE" | "HOME_PIN";
  lat: number;
  lng: number;
  navigate_url: string;
}

export function fetchVisitPatientLocation(
  token: string,
  visitId: number
): Promise<VisitPatientLocation> {
  return apiFetch(`/nurse/visits/${visitId}/patient-location`, token);
}

export interface HomeLocationResponse {
  patient_id: number;
  home_lat: number;
  home_lng: number;
  label: string;
}

export function upsertPatientHomeLocation(
  token: string,
  payload: { home_lat: number; home_lng: number; label: string }
): Promise<HomeLocationResponse> {
  return apiFetch("/patient/home-location", token, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function shareVisitPinLocation(
  token: string,
  visitId: number,
  payload: { lat: number; lng: number; accuracy?: number | null }
): Promise<{ visit_id: number; kind: string; expires_at: string }> {
  return apiFetch(`/patient/visits/${visitId}/share-location`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function shareVisitLiveLocation(
  token: string,
  visitId: number,
  payload: { lat: number; lng: number; accuracy?: number | null }
): Promise<{ visit_id: number; kind: string; expires_at: string }> {
  return apiFetch(`/patient/visits/${visitId}/live-location`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function stopVisitLiveLocation(
  token: string,
  visitId: number
): Promise<{ stopped: boolean }> {
  return apiFetch(`/patient/visits/${visitId}/live-location`, token, {
    method: "DELETE",
  });
}

export function arriveVisit(
  token: string,
  visitId: number,
  payload?: {
    client_time?: string;
    offline?: boolean;
    lat?: number;
    lng?: number;
    accuracy_m?: number;
    location_status?: "ok" | "unavailable";
  }
): Promise<{ visit_id: number; arrived_at: string; arrived_offline: boolean }> {
  return apiFetch(`/nurse/visits/${visitId}/arrive`, token, {
    method: "POST",
    body: JSON.stringify(payload || {}),
  });
}

export function finishVisit(
  token: string,
  visitId: number,
  payload?: {
    client_time?: string;
    offline?: boolean;
    lat?: number;
    lng?: number;
    accuracy_m?: number;
    location_status?: "ok" | "unavailable";
  }
): Promise<{ visit_id: number; arrived_at: string; finished_at: string; actual_duration_minutes: number }> {
  return apiFetch(`/nurse/visits/${visitId}/finish`, token, {
    method: "POST",
    body: JSON.stringify(payload || {}),
  });
}

export interface StaffOpenRequest {
  offer_id: number;
  care_request_id: number;
  status: string;
  staff_type: string;
  care_type: string;
  start_date: string;
  start_time: string;
  duration_text: string;
  duration_value: number;
  duration_unit: string;
  gender_preference: string;
  area: string;
  staff_amount_paise: number;
  currency: string;
  notified_at: string | null;
}

export interface StaffCareJob {
  care_request_id: number;
  offer_id?: number | null;
  stage: string;
  status: string;
  staff_type: string;
  care_type: string;
  gender_preference: string;
  start_date: string;
  start_time: string;
  duration_text: string;
  duration_value: number;
  duration_unit: string;
  hours_per_day?: number;
  note?: string;
  admin_message?: string;
  start_photo_data_url?: string | null;
  completion_photo_data_url?: string | null;
  visit_summary?: {
    patient_age?: string;
    patient_gender?: string;
    health_overview?: string;
    disease_details?: string;
    needs_extra_care?: string;
    start_notes?: string;
    start_photo_taken_at?: string;
    start_photo_2_data_url?: string | null;
    start_photo_2_taken_at?: string;
    stay_duration_text?: string;
    final_health_status?: string;
    visit_feedback?: string;
    completion_photo_taken_at?: string;
    completion_photo_2_data_url?: string | null;
    completion_photo_2_taken_at?: string;
  };
  area: string;
  staff_amount_paise: number;
  currency: string;
  assignment_expires_at: string | null;
  notified_at: string | null;
  patient_id?: number | null;
  patient_name: string | null;
  patient_address: string | null;
  patient_phone: string | null;
  patient_lat?: number | null;
  patient_lng?: number | null;
}

export function fetchStaffCareJobs(
  token: string,
  tab: "pending" | "accepted" | "done"
): Promise<StaffCareJob[]> {
  return apiFetch(`/staff/care-requests?tab=${encodeURIComponent(tab)}`, token);
}

export function acceptStaffCareJob(
  token: string,
  careRequestId: number
): Promise<{ ok: boolean; care_request_id: number; status: string }> {
  return apiFetch(`/staff/care-requests/${careRequestId}/accept`, token, { method: "POST" });
}

export function declineStaffCareJob(
  token: string,
  careRequestId: number,
  reason: string
): Promise<{ ok: boolean; care_request_id: number; status: string }> {
  return apiFetch(`/staff/care-requests/${careRequestId}/decline`, token, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function startStaffCareJob(
  token: string,
  careRequestId: number,
  payload?: {
    start_photo_data_url?: string | null;
    start_photo_2_data_url?: string | null;
    start_photo_taken_at?: string;
    start_photo_2_taken_at?: string;
    patient_age?: string;
    patient_gender?: string;
    health_overview?: string;
    disease_details?: string;
    needs_extra_care?: string;
    start_notes?: string;
  }
): Promise<{ ok: boolean; stage: string }> {
  return apiFetch(`/staff/care-requests/${careRequestId}/start`, token, {
    method: "POST",
    body: JSON.stringify(payload || {}),
  });
}

export function completeStaffCareJob(
  token: string,
  careRequestId: number,
  payload?: {
    care_notes?: string;
    completion_photo_data_url?: string | null;
    completion_photo_2_data_url?: string | null;
    completion_photo_taken_at?: string;
    completion_photo_2_taken_at?: string;
    stay_duration_text?: string;
    final_health_status?: string;
    visit_feedback?: string;
  }
): Promise<{ ok: boolean; stage: string }> {
  return apiFetch(`/staff/care-requests/${careRequestId}/complete`, token, {
    method: "POST",
    body: JSON.stringify(payload || {}),
  });
}

export function editStaffCareReport(
  token: string,
  careRequestId: number,
  payload: {
    stay_duration_text?: string;
    final_health_status?: string;
    visit_feedback?: string;
    care_notes?: string;
  }
): Promise<{ ok: boolean; care_request_id: number }> {
  return apiFetch(`/staff/care-requests/${careRequestId}/edit-report`, token, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export interface NurseCompletedSummary {
  home_nursing_count: number;
  extra_care_count: number;
  total_count: number;
  items: Array<{
    kind: "home_nursing" | "extra_care";
    id: number;
    patient_name: string;
    date: string;
    area: string;
    care_type: string;
  }>;
}

export function fetchNurseCompletedSummary(token: string): Promise<NurseCompletedSummary> {
  return apiFetch("/nurse/completed-summary", token);
}

export function fetchColleaguesForTransfer(
  token: string,
  careRequestId: number
): Promise<Array<{ id: number; display_name: string; staff_type: string; city?: string; free_window: string }>> {
  return apiFetch(`/staff/care-requests/${careRequestId}/colleagues`, token);
}

export function transferStaffCareJob(
  token: string,
  careRequestId: number,
  targetStaffId: number,
  reason: string = ""
): Promise<{ ok: boolean; care_request_id: number; assigned_nurse_id: number; assigned_nurse_name: string }> {
  return apiFetch(`/staff/care-requests/${careRequestId}/transfer`, token, {
    method: "POST",
    body: JSON.stringify({ target_staff_id: targetStaffId, reason }),
  });
}

export function contactAdminForCareJob(
  token: string,
  careRequestId: number,
  reason: string = ""
): Promise<{ ok: boolean; care_request_id: number }> {
  return apiFetch(`/staff/care-requests/${careRequestId}/contact-admin`, token, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function fetchOpenStaffRequests(token: string): Promise<StaffOpenRequest[]> {
  return apiFetch("/staff/requests/open", token);
}

export function acceptStaffRequest(
  token: string,
  careRequestId: number
): Promise<{ ok: boolean; offer_id: number; care_request_id: number; status: string; visit_ids: number[] }> {
  return apiFetch(`/staff/requests/${careRequestId}/accept`, token, {
    method: "POST",
  });
}

export function declineStaffRequest(
  token: string,
  careRequestId: number,
  reason: string = ""
): Promise<{ ok: boolean; status: string }> {
  return apiFetch(`/staff/requests/${careRequestId}/decline`, token, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function registerStaffPushToken(
  token: string,
  payload: { token: string; platform: string; device_id?: string }
): Promise<{ ok: boolean }> {
  return apiFetch("/staff/push-token", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function removeStaffPushToken(
  token: string,
  payload?: { token?: string; device_id?: string }
): Promise<{ ok: boolean; deleted: number }> {
  return apiFetch("/staff/push-token", token, {
    method: "DELETE",
    body: JSON.stringify(payload || {}),
  });
}

export function completeNonNursingVisit(
  token: string,
  visitId: number,
  payload: { tasks_done: string[]; notes: string }
): Promise<{ visit_id: number; status: string; completed_at: string }> {
  return apiFetch(`/staff/visits/${visitId}/complete`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function setVisitHandoverNote(
  token: string,
  visitId: number,
  handover_note: string
): Promise<{ visit_id: number; handover_note: string }> {
  return apiFetch(`/nurse/visits/${visitId}/handover-note`, token, {
    method: "PATCH",
    body: JSON.stringify({ handover_note }),
  });
}

export interface ExtraTestCatalogItem {
  id: number;
  name: string;
  unit: string;
  normal_low: number | null;
  normal_high: number | null;
  default_price: number | null;
  is_active: boolean;
  needs_clinical_review: boolean;
}

export function fetchExtraTestCatalog(token: string): Promise<ExtraTestCatalogItem[]> {
  return apiFetch("/extra-test-catalog", token);
}

export interface ExtraTestItem {
  id: number;
  visit_id: number | null;
  patient_id: number;
  nurse_id: number;
  catalog_id: number | null;
  test_name: string;
  result_value: number | null;
  unit: string;
  result_text: string;
  status: "RESULT_READY" | "AWAITING_RESULT";
  source: "DOCTOR_ADVISED" | "FAMILY_REQUESTED" | "NURSE_JUDGEMENT";
  advised_by_name: string;
  source_note: string;
  doctor_confirmation: string;
  flag: string;
  price?: number | null;
  interpretation: string;
  note: string;
  version: number;
  created_at: string;
}

export function addVisitExtraTest(
  token: string,
  visitId: number,
  payload: Record<string, unknown>
): Promise<ExtraTestItem> {
  return apiFetch(`/nurse/visits/${visitId}/extra-tests`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function addPatientExtraTest(
  token: string,
  patientId: number,
  payload: Record<string, unknown>
): Promise<ExtraTestItem> {
  return apiFetch(`/nurse/patients/${patientId}/extra-tests`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateVisitExtraTest(
  token: string,
  visitId: number,
  testId: number,
  payload: Record<string, unknown>
): Promise<ExtraTestItem> {
  return apiFetch(`/nurse/visits/${visitId}/extra-tests/${testId}`, token, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function fetchNurseExtraTests(
  token: string,
  status?: "awaiting"
): Promise<ExtraTestItem[]> {
  const qs = status ? `?status=${status}` : "";
  return apiFetch(`/nurse/extra-tests${qs}`, token);
}

export interface SupplyCatalogItem {
  id: number;
  name: string;
  unit: string;
  price: number;
  is_active: boolean;
}

export function fetchSupplyCatalog(token: string): Promise<SupplyCatalogItem[]> {
  return apiFetch("/supply-catalog", token);
}

export interface VisitExtraItemRecord {
  id: number;
  visit_id: number;
  catalog_id: number | null;
  name: string;
  quantity: number;
  unit_price: number;
  total: number;
  reason: string;
  receipt_photo: string | null;
  status: string;
  patient_ack: boolean;
}

export function addVisitExtraItem(
  token: string,
  visitId: number,
  payload: Record<string, unknown>
): Promise<VisitExtraItemRecord> {
  return apiFetch(`/nurse/visits/${visitId}/extra-items`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface ExtraChargesPaymentLinkResponse {
  ok: boolean;
  visit_id: number;
  amount_paise: number;
  amount_rupees: number;
  payment_link_id: string;
  payment_url: string;
  provider: string;
}

export function createNurseExtraChargesPaymentLink(
  token: string,
  visitId: number,
  amountRupees?: number
): Promise<ExtraChargesPaymentLinkResponse> {
  return apiFetch(`/nurse/visits/${visitId}/extra-charges/payment-link`, token, {
    method: "POST",
    body: amountRupees && amountRupees > 0 ? JSON.stringify({ amount_rupees: amountRupees }) : undefined,
  });
}

export function getNurseExtraChargesPaymentStatus(
  token: string,
  visitId: number,
  linkId?: string | null
): Promise<{ ok: boolean; visit_id: number; settled: boolean; charges_status: string }> {
  const qs = linkId ? `?link_id=${encodeURIComponent(linkId)}` : "";
  return apiFetch(`/nurse/visits/${visitId}/extra-charges/payment-status${qs}`, token);
}

export interface WoundPhotoItem {
  id: number;
  visit_id: number;
  wound_site: string;
  note: string;
  created_at: string;
  signed_url: string;
}

export function fetchWoundPhotos(
  token: string,
  patientId: number,
  limit = 2
): Promise<{ latest: WoundPhotoItem | null; previous: WoundPhotoItem | null; items: WoundPhotoItem[] }> {
  return apiFetch(`/nurse/patients/${patientId}/wound-photos?limit=${limit}`, token);
}

export function fetchPatientWoundPhotos(
  token: string,
  limit = 2
): Promise<{ latest: WoundPhotoItem | null; previous: WoundPhotoItem | null; items: WoundPhotoItem[] }> {
  return apiFetch(`/patient/wound-photos?limit=${limit}`, token);
}

export function fetchNurseWipeLocal(token: string): Promise<{ wipe_local: number[] }> {
  return apiFetch("/nurse/wipe-local", token);
}

// ── Patient Charges & Support Threads ───────────────────────────────────────

export interface PatientChargeExtraItem {
  id: number;
  name: string;
  quantity: number;
  unit_price: number;
  total: number;
  status?: "PENDING" | "APPROVED" | "WITHDRAWN" | "REJECTED" | string;
  updated_by_vivoquest: boolean;
  patient_update_note: string;
}

export interface PatientVisitCharges {
  visit_id: number;
  visit_date: string;
  original_visit_date?: string | null;
  visit_time: string;
  nurse_first_name: string;
  approved_extra_items: PatientChargeExtraItem[];
  extras_subtotal: number;
  fixed_visit_fee?: number;
  subtotal: number;
  status: "OPEN" | "SETTLED";
  settled_at: string | null;
  settled_note: string;
  disclaimer?: string;
}

export interface PatientChargeEpisode {
  episode_id: number;
  started_at: string | null;
  closed_at: string | null;
  episode_subtotal: number;
  visits: PatientVisitCharges[];
}

export interface PatientChargesStatementResponse {
  patient_id: number;
  scope: "current" | "history";
  show_fixed_fee: boolean;
  disclaimer: string;
  episodes: PatientChargeEpisode[];
}

export function fetchPatientCharges(
  token: string,
  scope: "current" | "history" = "current"
): Promise<PatientChargesStatementResponse> {
  return apiFetch(`/patient/charges?scope=${scope}`, token);
}

export function fetchPatientVisitCharges(
  token: string,
  visitId: number
): Promise<PatientVisitCharges> {
  return apiFetch(`/patient/visits/${visitId}/charges`, token);
}

export function askAboutCharge(
  token: string,
  itemId: number,
  text: string
): Promise<{
  thread_id: number;
  topic: string;
  linked_item_id: number | null;
  visit_id: number | null;
  message: { id: number; sender: string; text: string; created_at: string };
}> {
  return apiFetch(`/patient/charges/${itemId}/question`, token, {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export type SupportTopic = "GENERAL" | "CHARGE" | "VISIT" | "OTHER";

export interface SupportThreadSummary {
  id: number;
  topic: SupportTopic;
  linked_item_id: number | null;
  visit_id: number | null;
  status: "OPEN" | "CLOSED";
  created_at: string;
  closed_at: string | null;
  unread_count: number;
  last_message: {
    id: number;
    sender: "PATIENT" | "ADMIN";
    text: string;
    created_at: string;
  } | null;
}

export interface SupportMessageItem {
  id: number;
  sender: "PATIENT" | "ADMIN";
  text: string;
  created_at: string;
  read_at: string | null;
}

export function fetchSupportThreads(token: string): Promise<SupportThreadSummary[]> {
  return apiFetch("/patient/support/threads", token);
}

export function fetchSupportThreadDetail(
  token: string,
  threadId: number
): Promise<{
  thread: {
    id: number;
    topic: SupportTopic;
    linked_item_id: number | null;
    visit_id: number | null;
    status: "OPEN" | "CLOSED";
    created_at: string;
    closed_at: string | null;
  };
  messages: SupportMessageItem[];
}> {
  return apiFetch(`/patient/support/threads/${threadId}`, token);
}

export function sendSupportMessage(
  token: string,
  payload: {
    topic?: SupportTopic;
    linked_item_id?: number | null;
    visit_id?: number | null;
    thread_id?: number | null;
    text: string;
  }
): Promise<{
  thread_id: number;
  topic: SupportTopic;
  status: string;
  message: SupportMessageItem;
}> {
  return apiFetch("/patient/support/messages", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type LocationCatalog = Record<string, Record<string, string[]>>;

export interface DischargePlanSummary {
  id: number;
  patient_id: number;
  status: string;
  visit_count: number;
  visit_pattern: string;
  service_state: string;
  service_city: string;
  service_area: string;
  scheduled_visits_count: number;
  pending_accept_count: number;
  created_at: string | null;
}

export function fetchLocationCatalog(token: string): Promise<LocationCatalog> {
  return apiFetch("/locations/catalog", token);
}

export function fetchPatientDischargePlans(
  token: string,
  patientId?: number
): Promise<DischargePlanSummary[]> {
  const qs = patientId ? `?patient_id=${patientId}` : "";
  return apiFetch(`/patient/discharge-plans${qs}`, token);
}

export async function uploadDischargePlan(
  token: string,
  payload: {
    uri: string;
    fileName: string;
    mimeType: string;
    state: string;
    city: string;
    area: string;
    visitCount: number;
    visitPattern: string;
    consentAccepted: boolean;
    patientId?: number;
  }
): Promise<DischargePlanSummary> {
  const form = new FormData();
  form.append("file", {
    uri: payload.uri,
    name: payload.fileName,
    type: payload.mimeType,
  } as unknown as Blob);
  form.append("state", payload.state);
  form.append("city", payload.city);
  form.append("area", payload.area);
  form.append("visit_count", String(payload.visitCount));
  form.append("visit_pattern", payload.visitPattern);
  form.append("consent_accepted", String(payload.consentAccepted));
  if (payload.patientId) {
    form.append("patient_id", String(payload.patientId));
  }
  const resp = await fetch(`${API_BASE_URL}/patient/discharge-plans`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => null);
    throw new Error(err?.detail || "Upload failed");
  }
  return resp.json();
}

export function acceptAllPlanVisits(
  token: string,
  planId: number
): Promise<{ ok: boolean; plan_id: number; accepted_count: number }> {
  return apiFetch(`/patient/care-plans/${planId}/accept-all-visits`, token, {
    method: "POST",
  });
}

export interface PatientCareCaseState {
  locked: boolean;
  has_care_case: boolean;
  status?: string;
  patient_first_name?: string;
  payment_url?: string | null;
  support_phone?: string;
  case_number?: string;
  care_plan_id?: number | null;
  doctor_hospital?: string;
  first_36_hours?: string;
  daily_routine?: string;
  nutrition?: string;
  visits?: Array<{
    id: number;
    visit_number: number | null;
    visits_in_plan: number | null;
    visit_date: string;
    visit_time: string;
    status: string;
    nurse_name: string;
    nurse_accepted: boolean;
    patient_accepted: boolean;
  }>;
}

export function getPatientCareCase(token: string): Promise<PatientCareCaseState> {
  return apiFetch("/patient/care-case", token);
}

export async function requestPatientActivationOtp(
  identifier: string
): Promise<{ ok: boolean; delivery_channel: string; message: string }> {
  const resp = await fetch(`${API_BASE_URL}/auth/patient-activation/request-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.detail || "Could not send OTP");
  return data;
}

export async function completePatientActivationOtp(payload: {
  identifier: string;
  otp_code: string;
  new_password: string;
}): Promise<{ access_token: string; role: string; user_id: number; full_name: string }> {
  const resp = await fetch(`${API_BASE_URL}/auth/patient-activation/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.detail || "Activation failed");
  return data;
}

// ---------------------------------------------------------------------------
// Insurance Assist APIs (100% Upfront Payment + Reimbursement Model)
// ---------------------------------------------------------------------------

export interface InsuranceDocumentRequestItem {
  id: number;
  patient_id: number;
  policy_id: number | null;
  claim_id: number | null;
  doc_type: string;
  reason: string;
  instructions: string;
  status: string;
  resolved_at: string | null;
  created_at: string | null;
}

export interface InsurancePolicyItem {
  id: number;
  patient_id: number;
  insurer_name: string;
  policy_number_masked: string;
  policyholder_name: string;
  policy_type: "individual" | "family_floater" | string;
  relationship_to_patient: string;
  sum_insured_paise: number;
  start_date: string;
  expiry_date: string;
  verification_status: string;
  verification_notes: string;
  verified_at: string | null;
  consent_given: boolean;
  consent_timestamp: string | null;
  consent_withdrawn_at?: string | null;
  is_active: boolean;
  created_at: string | null;
  documents?: InsuranceDocumentItem[];
  document_requests?: InsuranceDocumentRequestItem[];
}

export interface InsuranceDocumentItem {
  id: number;
  patient_id: number;
  policy_id: number | null;
  claim_id: number | null;
  doc_type: string;
  source_type: string;
  reused_care_case_doc_id: number | null;
  reused_patient_file_id: number | null;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  version_number?: number;
  previous_document_id?: number | null;
  is_current_version?: boolean;
  verification_status: string;
  rejection_reason: string;
  verified_at: string | null;
  created_at: string | null;
}

export interface InsuranceStatusHistoryItem {
  id: number;
  track: "document" | "claim" | "settlement" | "refund" | string;
  from_status: string;
  to_status: string;
  reason: string;
  created_at: string | null;
}

export interface InsuranceSettlementItem {
  id: number;
  receiver_type: "vivoquest" | "patient" | string;
  received_amount_paise: number;
  utr_or_reference: string;
  received_at: string | null;
  notes: string;
}

export interface InsuranceInsurerQueryItem {
  id: number;
  query_reference: string;
  received_date: string;
  requested_info: string;
  requested_doc_type: string;
  response_deadline: string;
  status: string;
  patient_instructions: string;
  created_at: string | null;
}

export interface InsuranceClaimItem {
  id: number;
  claim_number: string;
  patient_id: number;
  policy_id: number;
  insurer_name: string;
  policy_number_masked: string;
  source_payment_type: "care_case" | "extra_care" | string;
  source_payment_id: number;
  service_category?: string;
  coverage_status?: string;
  total_service_fee_paise: number;
  patient_paid_paise: number;
  requested_claim_paise: number;
  approved_amount_paise: number;
  disallowed_amount_paise?: number;
  settlement_received_paise: number;
  eligible_refund_paise: number;
  patient_out_of_pocket_paise: number;
  doc_verification_status: string;
  claim_status: string;
  settlement_status: string;
  refund_status: string;
  settlement_receiver: "none" | "vivoquest" | "patient" | string;
  insurer_reference_no: string;
  tpa_name?: string;
  tpa_reference_no?: string;
  submission_method?: string;
  submitted_at?: string | null;
  rejection_reason: string;
  refund_transaction_ref: string;
  created_at: string | null;
  updated_at: string | null;
  status_history?: InsuranceStatusHistoryItem[];
  documents?: InsuranceDocumentItem[];
  document_requests?: InsuranceDocumentRequestItem[];
  insurer_queries?: InsuranceInsurerQueryItem[];
  settlements?: InsuranceSettlementItem[];
}

export interface InsuranceDashboardResponse {
  patient_id: number;
  upfront_model_notice: string;
  policy_count: number;
  active_claim_count: number;
  completed_refund_paise: number;
  open_document_requests_count?: number;
  open_document_requests?: InsuranceDocumentRequestItem[];
  policies: InsurancePolicyItem[];
  recent_claims: InsuranceClaimItem[];
}

export interface InsuranceReusableDocumentsResponse {
  patient_files: Array<{
    source_type: "reused_patient_file";
    source_doc_id: number;
    file_name: string;
    mime_type: string;
    created_at: string | null;
  }>;
  care_case_documents: Array<{
    source_type: "reused_care_case_doc";
    source_doc_id: number;
    file_name: string;
    mime_type: string;
    created_at: string | null;
  }>;
}

export interface InsuranceEligiblePaymentItem {
  source_payment_type: "care_case" | "extra_care";
  source_payment_id: number;
  label: string;
  original_paid_paise: number;
  cancellation_refunded_paise: number;
  insurance_refunded_paise: number;
  remaining_refundable_paise: number;
  already_claimed: boolean;
  claim_id: number | null;
}

export interface InsurancePaymentRefundRow extends InsuranceClaimItem {
  cancellation_refunded_paise: number;
  remaining_refundable_paise: number;
}

export interface InsurancePaymentsRefundsResponse {
  upfront_model_notice: string;
  items: InsurancePaymentRefundRow[];
}

export async function fetchInsuranceDashboard(token: string): Promise<InsuranceDashboardResponse> {
  return apiFetch("/patient/insurance/dashboard", token);
}

export async function fetchInsurancePolicies(token: string): Promise<InsurancePolicyItem[]> {
  return apiFetch("/patient/insurance/policies", token);
}

export async function createInsurancePolicy(
  token: string,
  payload: {
    insurer_name: string;
    policy_number: string;
    policyholder_name: string;
    policy_type: "individual" | "family_floater";
    relationship_to_patient: string;
    sum_insured_paise: number;
    start_date: string;
    expiry_date: string;
    consent_given: boolean;
    consent_text_version?: string;
  }
): Promise<InsurancePolicyItem> {
  return apiFetch("/patient/insurance/policies", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function fetchInsuranceReusableDocuments(
  token: string
): Promise<InsuranceReusableDocumentsResponse> {
  return apiFetch("/patient/insurance/reusable-documents", token);
}

export async function reuseInsuranceDocument(
  token: string,
  payload: {
    doc_type: string;
    source_type: "reused_care_case_doc" | "reused_patient_file";
    source_doc_id: number;
    policy_id?: number;
    claim_id?: number;
  }
): Promise<InsuranceDocumentItem> {
  return apiFetch("/patient/insurance/documents/reuse", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function uploadInsuranceDocument(
  token: string,
  payload: {
    doc_type: string;
    policy_id?: number;
    claim_id?: number;
    fileUri?: string;
    webFile?: File;
    fileName: string;
    mimeType: string;
  }
): Promise<InsuranceDocumentItem> {
  const form = new FormData();
  form.append("doc_type", payload.doc_type);
  if (payload.policy_id) form.append("policy_id", String(payload.policy_id));
  if (payload.claim_id) form.append("claim_id", String(payload.claim_id));
  if (payload.webFile) {
    form.append("file", payload.webFile, payload.fileName);
  } else if (payload.fileUri) {
    form.append("file", {
      uri: payload.fileUri,
      name: payload.fileName,
      type: payload.mimeType,
    } as unknown as Blob);
  } else {
    throw new Error("No file selected");
  }
  return apiFetch("/patient/insurance/documents", token, {
    method: "POST",
    body: form,
  });
}

export function getInsuranceDocumentDownloadUrl(docId: number): string {
  return `${API_BASE_URL}/patient/insurance/documents/${docId}/download`;
}

export async function fetchInsuranceEligiblePayments(
  token: string
): Promise<InsuranceEligiblePaymentItem[]> {
  return apiFetch("/patient/insurance/eligible-payments", token);
}

export async function fetchInsuranceClaims(token: string): Promise<InsuranceClaimItem[]> {
  return apiFetch("/patient/insurance/claims", token);
}

export async function fetchInsuranceClaimDetail(
  token: string,
  claimId: number
): Promise<InsuranceClaimItem> {
  return apiFetch(`/patient/insurance/claims/${claimId}`, token);
}

export async function createInsuranceClaim(
  token: string,
  payload: {
    policy_id: number;
    source_payment_type: "care_case" | "extra_care";
    source_payment_id: number;
    service_category?: string;
    requested_claim_paise?: number;
    document_ids?: number[];
    submit_now?: boolean;
  }
): Promise<InsuranceClaimItem> {
  return apiFetch("/patient/insurance/claims", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function withdrawInsuranceClaim(
  token: string,
  claimId: number,
  reason: string
): Promise<InsuranceClaimItem> {
  return apiFetch(`/patient/insurance/claims/${claimId}/withdraw`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
}

export async function fetchInsurancePaymentsRefunds(
  token: string
): Promise<InsurancePaymentsRefundsResponse> {
  return apiFetch("/patient/insurance/payments-refunds", token);
}

export async function resubmitInsuranceDocument(
  token: string,
  docId: number,
  payload: {
    fileUri?: string;
    webFile?: File;
    fileName: string;
    mimeType: string;
  }
): Promise<InsuranceDocumentItem> {
  const form = new FormData();
  if (payload.webFile) {
    form.append("file", payload.webFile, payload.fileName);
  } else if (payload.fileUri) {
    form.append("file", {
      uri: payload.fileUri,
      name: payload.fileName,
      type: payload.mimeType,
    } as unknown as Blob);
  } else {
    throw new Error("No file selected");
  }
  return apiFetch(`/patient/insurance/documents/${docId}/resubmit`, token, {
    method: "POST",
    body: form,
  });
}

export async function withdrawInsurancePolicyConsent(
  token: string,
  policyId: number
): Promise<InsurancePolicyItem> {
  return apiFetch(`/patient/insurance/policies/${policyId}/withdraw-consent`, token, {
    method: "POST",
  });
}

