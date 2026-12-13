import { NursePatient, NurseVisit, PatientCheckinItem } from "../api";
import {
  getUpcomingVisitsForPatientShared,
  isVisitWaitingForPatientShared,
  parseVisitTimeMinutesShared,
} from "./visitStatus";

export type NursePatientFilterKey = "all" | "needs_review" | "waiting";
export type NursePatientStatusKey = "needs_review" | "waiting" | "confirmed";

export interface FlaggedVitalDetail {
  name: string;
  value: string;
  unit: string;
  flag: "HIGH" | "LOW" | string | null;
  normal_range: string | null;
}

export interface ClassifiedNursePatient {
  patient: NursePatient;
  status: NursePatientStatusKey;
  isNeedsReview: boolean;
  isWaitingForPatient: boolean;
  upcomingVisits: NurseVisit[];
  waitingVisits: NurseVisit[];
  flaggedVitals: FlaggedVitalDetail[];
  reviewReasons: string[];
  extraReviewCount: number;
  missedDoses7d: number;
  lastVisitDate: string | null;
  nextVisit: NurseVisit | null;
}

export function getLocalIsoDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function getLocalNowMinutes(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

export function parseVisitTimeMinutes(timeStr: string | null | undefined): number {
  const s = String(timeStr || "").trim().toUpperCase();
  const m = s.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/);
  if (!m) return 9999;
  let hr = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ap = m[3];
  if (ap === "PM" && hr < 12) hr += 12;
  if (ap === "AM" && hr === 12) hr = 0;
  return hr * 60 + min;
}

function formatVitalAlertLabel(label: string, value: string, unit?: string): string {
  const low = label.toLowerCase();
  const shortLabel =
    low.includes("blood pressure") || low === "bp"
      ? "BP"
      : low.includes("blood sugar") || low.includes("glucose")
      ? "Sugar"
      : low.includes("spo2") || low.includes("oxygen")
      ? "SpO2"
      : low.includes("temp")
      ? "Temp"
      : low.includes("pulse") || low.includes("heart")
      ? "Pulse"
      : label;

  const trimmedVal = String(value || "").trim();
  const trimmedUnit = String(unit || "").trim();
  if (shortLabel === "BP") return `BP ${trimmedVal}`;
  if (trimmedUnit === "%") return `${shortLabel} ${trimmedVal} %`;
  return `${shortLabel} ${trimmedVal}`;
}

function vitalSeverityScore(label: string, value: string): number {
  const low = label.toLowerCase();
  const val = String(value || "").trim();
  if (low.includes("blood pressure") || low === "bp") {
    const parts = val.split("/").map((x) => parseFloat(x));
    const sys = parts[0] || 0;
    const dia = parts[1] || 0;
    const margin = Math.max(sys - 140, dia - 90, 90 - sys, 60 - dia, 10);
    return 100 + margin; // Prioritize out-of-range BP
  }
  const num = parseFloat(val);
  if (!Number.isFinite(num)) return 50;
  if (low.includes("spo2") || low.includes("oxygen")) {
    return 95 + Math.max(0, 95 - num) * 3;
  }
  if (low.includes("pulse") || low.includes("heart")) {
    return 70 + Math.max(0, num - 100, 60 - num);
  }
  if (low.includes("temp")) {
    return 75 + Math.max(0, num - 99.5, 97 - num) * 5;
  }
  if (low.includes("sugar") || low.includes("glucose")) {
    return 65 + Math.max(0, num - 180, 70 - num) * 0.5;
  }
  return 60;
}

export function isVisitWaitingForPatient(v: NurseVisit, todayIso: string): boolean {
  return isVisitWaitingForPatientShared(v, todayIso);
}

export function getFutureNextVisitForPatient(
  visits: NurseVisit[],
  patientId: number,
  todayIso: string,
  _nowMinutes?: number
): NurseVisit | null {
  const future = getUpcomingVisitsForPatientShared(visits, patientId, todayIso);
  return future[0] || null;
}

const TRIGGER_SYMPTOMS = ["breathless", "dizzy", "pain"] as const;

export function classifyNursePatient(
  patient: NursePatient,
  visits: NurseVisit[],
  checkins: PatientCheckinItem[],
  todayIso: string,
  yesterdayIso: string,
  nowMinutes = getLocalNowMinutes()
): ClassifiedNursePatient {
  const scoredReasons: { text: string; score: number }[] = [];

  // 1. Out-of-range readings in latest visit report (vitals + care plan answers)
  const rawFlaggedVitals = (patient.latest_report?.vitals || []).filter((v) => v.highlight === true);
  const rawFlaggedAnswers = (patient.latest_report?.answers || []).filter((a) => a.highlight === true);
  const flaggedVitals: FlaggedVitalDetail[] = [
    ...rawFlaggedVitals.map((fv) => ({
      name: fv.name,
      value: fv.value,
      unit: fv.unit || "",
      flag: fv.flag ?? null,
      normal_range: fv.normal_range ?? null,
    })),
    ...rawFlaggedAnswers.map((fa) => ({
      name: fa.label || fa.key,
      value: fa.value,
      unit: "",
      flag: null,
      normal_range: null,
    })),
  ];
  for (const fv of flaggedVitals) {
    scoredReasons.push({
      text: formatVitalAlertLabel(fv.name, fv.value, fv.unit),
      score: vitalSeverityScore(fv.name, fv.value),
    });
  }

  // 2. Daily check-in in the last 2 days (today or yesterday): Not well or Breathless / Dizzy / Pain
  const recentCheckins = checkins.filter((c) => c.checkin_date >= yesterdayIso);
  const flaggedCheckin = recentCheckins.find((c) => {
    if (c.mood === "NOT_WELL" || c.alert_level === "ADVISE_DOCTOR") return true;
    const sympText = (c.symptoms || []).join(" ").toLowerCase();
    return TRIGGER_SYMPTOMS.some((kw) => sympText.includes(kw));
  });
  if (flaggedCheckin) {
    if (flaggedCheckin.mood === "NOT_WELL") {
      scoredReasons.push({ text: "Check-in: Not well", score: 90 });
    } else {
      const matched = TRIGGER_SYMPTOMS.find((kw) =>
        (flaggedCheckin.symptoms || []).join(" ").toLowerCase().includes(kw)
      );
      const label = matched ? matched.charAt(0).toUpperCase() + matched.slice(1) : "Alert";
      scoredReasons.push({ text: `Check-in: ${label}`, score: 85 });
    }
  }

  // 3. 3 or more missed doses this week
  const missedDoses7d = patient.missed_doses_7d ?? 0;
  if (missedDoses7d >= 3) {
    scoredReasons.push({
      text: `${missedDoses7d} doses missed this week`,
      score: 55 + missedDoses7d,
    });
  }

  scoredReasons.sort((a, b) => b.score - a.score);
  const reviewReasons = scoredReasons.slice(0, 3).map((r) => r.text);
  const extraReviewCount = Math.max(0, scoredReasons.length - 3);
  const isNeedsReview = scoredReasons.length > 0;

  const patientVisits = visits.filter((v) => v.patient_id === patient.id);
  const upcomingVisits = getUpcomingVisitsForPatientShared(visits, patient.id, todayIso);
  const waitingVisits = upcomingVisits.filter((v) => isVisitWaitingForPatientShared(v, todayIso));
  const isWaitingForPatient = waitingVisits.length > 0;

  const status: NursePatientStatusKey = isNeedsReview
    ? "needs_review"
    : isWaitingForPatient
    ? "waiting"
    : "confirmed";

  const completedDates = patientVisits
    .filter((v) => v.status === "COMPLETED")
    .map((v) => v.visit_date)
    .sort();
  const lastVisitDate =
    patient.last_visit_date ||
    patient.latest_report?.visit_date ||
    (completedDates.length > 0 ? completedDates[completedDates.length - 1] : null);

  const nextVisit = upcomingVisits[0] || null;

  return {
    patient,
    status,
    isNeedsReview,
    isWaitingForPatient,
    upcomingVisits,
    waitingVisits,
    flaggedVitals,
    reviewReasons,
    extraReviewCount,
    missedDoses7d,
    lastVisitDate,
    nextVisit,
  };
}

const STATUS_RANK: Record<NursePatientStatusKey, number> = {
  needs_review: 0,
  waiting: 1,
  confirmed: 2,
};

export function sortClassifiedPatients(list: ClassifiedNursePatient[]): ClassifiedNursePatient[] {
  return [...list].sort((a, b) => {
    const rankDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (rankDiff !== 0) return rankDiff;

    const aDate = a.nextVisit?.visit_date || "9999-99-99";
    const bDate = b.nextVisit?.visit_date || "9999-99-99";
    if (aDate !== bDate) return aDate < bDate ? -1 : 1;

    const aMin = parseVisitTimeMinutes(a.nextVisit?.visit_time);
    const bMin = parseVisitTimeMinutes(b.nextVisit?.visit_time);
    if (aMin !== bMin) return aMin - bMin;

    return a.patient.id - b.patient.id;
  });
}
