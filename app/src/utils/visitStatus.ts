import type { Visit } from "../api";

/**
 * Single source-of-truth visit status enum shared by backend, Patient app, and Nurse app.
 */
export type CanonicalVisitStatus =
  | "nurse_pending"
  | "patient_pending"
  | "confirmed"
  | "patient_proposed"
  | "completed"
  | "cancelled";

export function getCanonicalVisitStatus(v: Pick<
  Visit,
  "status" | "canonical_status" | "nurse_accepted" | "patient_accepted"
>): CanonicalVisitStatus {
  if (v.canonical_status) {
    return v.canonical_status;
  }
  const st = (v.status || "").toUpperCase().trim();
  if (st === "COMPLETED") return "completed";
  if (st === "CANCELLED") return "cancelled";
  if (st === "CONFIRMED" || (Boolean(v.nurse_accepted) && Boolean(v.patient_accepted))) {
    return "confirmed";
  }
  if (Boolean(v.nurse_accepted) && !Boolean(v.patient_accepted)) {
    return "patient_pending";
  }
  if (Boolean(v.patient_accepted) && !Boolean(v.nurse_accepted)) {
    return "patient_proposed";
  }
  return "nurse_pending";
}

export function isVisitNeedingNurseArrangement(cs: CanonicalVisitStatus): boolean {
  return cs === "nurse_pending" || cs === "patient_proposed";
}

export function getPatientStatusLabel(cs: CanonicalVisitStatus): "Confirmed" | "Pending" | "Completed" | "Cancelled" {
  if (cs === "confirmed") return "Confirmed";
  if (cs === "completed") return "Completed";
  if (cs === "cancelled") return "Cancelled";
  return "Pending";
}

export function getRescheduleStatusText(
  v: Pick<Visit, "status" | "canonical_status" | "nurse_accepted" | "patient_accepted" | "proposed_by_role">,
  viewerRole: "patient" | "nurse"
): string {
  const st = (v.status || "").toUpperCase().trim();
  if (st === "COMPLETED") return "Completed";
  if (st === "CANCELLED") return "Cancelled";
  if (st === "CONFIRMED" || (Boolean(v.nurse_accepted) && Boolean(v.patient_accepted))) {
    return "Confirmed";
  }
  const by = (v.proposed_by_role || "").toLowerCase().trim();
  if (by === "nurse" || (Boolean(v.nurse_accepted) && !Boolean(v.patient_accepted))) {
    return viewerRole === "patient" ? "Waiting for your reply" : "Waiting for patient";
  }
  if (by === "patient" || (Boolean(v.patient_accepted) && !Boolean(v.nurse_accepted))) {
    return viewerRole === "patient" ? "Waiting for nurse" : "Waiting for your reply";
  }
  return viewerRole === "patient" ? "Waiting for nurse" : "Waiting for your reply";
}

export function parseVisitTimeMinutesShared(timeStr: string | null | undefined): number {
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

export function isVisitConfirmedForNurse(
  v: Pick<Visit, "status" | "nurse_accepted" | "patient_accepted">
): boolean {
  const st = (v.status || "").toUpperCase().trim();
  if (st === "COMPLETED" || st === "CANCELLED") return false;
  if (st === "CONFIRMED" || st === "PATIENT_ACCEPTED" || st === "IN_PROGRESS") return true;
  return Boolean(v.nurse_accepted && v.patient_accepted);
}

export function isVisitWaitingForPatientShared(
  v: Pick<Visit, "status" | "visit_date" | "nurse_accepted" | "patient_accepted">,
  todayIso: string
): boolean {
  const st = (v.status || "").toUpperCase().trim();
  if (st === "COMPLETED" || st === "CANCELLED") return false;
  const vDate = (v.visit_date || "").slice(0, 10);
  if (!vDate || vDate < todayIso) return false;
  return !isVisitConfirmedForNurse(v);
}

export function getUpcomingVisitsForPatientShared<T extends Visit>(
  visits: T[],
  patientId: number,
  todayIso: string
): T[] {
  return visits
    .filter((v) => {
      if (v.patient_id !== patientId) return false;
      const st = (v.status || "").toUpperCase().trim();
      if (st === "COMPLETED" || st === "CANCELLED") return false;
      const vDate = (v.visit_date || "").slice(0, 10);
      return Boolean(vDate && vDate >= todayIso);
    })
    .sort((a, b) => {
      const ad = (a.visit_date || "").slice(0, 10);
      const bd = (b.visit_date || "").slice(0, 10);
      if (ad !== bd) return ad < bd ? -1 : 1;
      return parseVisitTimeMinutesShared(a.visit_time) - parseVisitTimeMinutesShared(b.visit_time);
    });
}
