import AsyncStorage from "@react-native-async-storage/async-storage";
import { Visit } from "../api";
import { AppLang } from "../i18n";

const TERMINAL_STATUSES = new Set(["COMPLETED", "CANCELLED"]);
const PATIENT_CACHE_PREFIXES = ["vq_nurse_draft_", "vq_nurse_patient_"];

export function isVisitActiveForNurse(visit: Pick<Visit, "status">): boolean {
  const status = (visit.status || "").toUpperCase().trim();
  return !TERMINAL_STATUSES.has(status);
}

export function getActiveNursePatientIds(visits: Visit[]): Set<number> {
  const activeIds = new Set<number>();
  for (const v of visits) {
    if (isVisitActiveForNurse(v) && typeof v.patient_id === "number") {
      activeIds.add(v.patient_id);
    }
  }
  return activeIds;
}

export function filterActiveNursePatients<T extends { id?: number; patient_id?: number }>(
  visits: Visit[],
  patients: T[]
): T[] {
  const activeIds = getActiveNursePatientIds(visits);
  return patients.filter((p) => {
    const pid = typeof p.patient_id === "number" ? p.patient_id : p.id;
    return typeof pid === "number" && activeIds.has(pid);
  });
}

export function getNextActiveVisitForPatient<T extends Visit>(
  visits: T[],
  patientId: number
): T | null {
  const active = visits
    .filter((v) => v.patient_id === patientId && isVisitActiveForNurse(v))
    .sort((a, b) => {
      if (a.visit_date !== b.visit_date) return a.visit_date < b.visit_date ? -1 : 1;
      return (a.id || 0) - (b.id || 0);
    });
  return active[0] || null;
}

export function getNurseDisplayFirstName(fullName?: string | null): string {
  const cleaned = (fullName || "").trim().replace(/^nurse\s+/i, "");
  return cleaned.split(/\s+/)[0] || "Nurse";
}

export function getFriendlyNurseVisitStatusLabel(
  status: string,
  lang: AppLang = "en"
): string {
  const upper = (status || "").toUpperCase().trim();
  if (upper === "PROPOSED" || upper === "NURSE_ACCEPTED" || upper === "PENDING") {
    return lang === "mr"
      ? "रुग्णाच्या प्रतीक्षेत"
      : lang === "hi"
      ? "मरीज़ की प्रतीक्षा"
      : "Waiting for patient";
  }
  if (upper === "PATIENT_ACCEPTED" || upper === "CONFIRMED") {
    return lang === "mr" ? "निश्चित" : lang === "hi" ? "पुष्ट" : "Confirmed";
  }
  if (upper === "COMPLETED" || upper === "DONE") {
    return lang === "mr" ? "पूर्ण" : lang === "hi" ? "पूर्ण" : "Done";
  }
  if (upper === "CANCELLED") {
    return lang === "mr" ? "रद्द" : lang === "hi" ? "रद्द" : "Cancelled";
  }
  return status || "Scheduled";
}

export async function wipeInactivePatientCaches(
  activePatientIds: Set<number>,
  explicitWipeIds: number[] = []
): Promise<string[]> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    // Never wipe patients that still have pending uploads (reports or arrive/finish events)
    const protectedPatientIds = new Set<number>();
    const pendingKeys = keys.filter(
      (k) =>
        k.startsWith("vq_nurse_pending_") ||
        k.startsWith("vq_nurse_event_") ||
        k.startsWith("vq_nurse_draft_")
    );
    if (pendingKeys.length > 0) {
      const pairs = await AsyncStorage.multiGet(pendingKeys);
      for (const [k, raw] of pairs) {
        if (k.startsWith("vq_nurse_pending_")) {
          const pid = Number(k.slice("vq_nurse_pending_".length).split("_")[0]);
          if (Number.isFinite(pid)) protectedPatientIds.add(pid);
        } else if (k.startsWith("vq_nurse_draft_")) {
          // Never silently delete an unsubmitted draft unless the 3h warning was already sent
          const rest = k.slice("vq_nurse_draft_".length);
          const pid = Number(rest.split("_")[0]);
          const warned = await AsyncStorage.getItem(`vq_draft_warned_${rest}`);
          if (Number.isFinite(pid) && !warned) {
            protectedPatientIds.add(pid);
          }
        } else if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (typeof parsed?.patientId === "number") protectedPatientIds.add(parsed.patientId);
          } catch {}
        }
      }
    }

    const explicitSet = new Set(explicitWipeIds);
    const toRemove: string[] = [];

    for (const key of keys) {
      const matchedPrefix = PATIENT_CACHE_PREFIXES.find((prefix) => key.startsWith(prefix));
      if (!matchedPrefix) continue;

      const rest = key.slice(matchedPrefix.length);
      const patientIdStr = rest.split("_")[0];
      const patientId = Number(patientIdStr);
      if (Number.isFinite(patientId) && protectedPatientIds.has(patientId)) continue;
      if (!Number.isFinite(patientId) || !activePatientIds.has(patientId) || explicitSet.has(patientId)) {
        toRemove.push(key);
      }
    }

    if (toRemove.length > 0) {
      await AsyncStorage.multiRemove(toRemove);
    }
    return toRemove;
  } catch {
    return [];
  }
}
