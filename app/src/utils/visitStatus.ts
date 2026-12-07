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
