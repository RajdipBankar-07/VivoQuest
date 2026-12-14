import { useCallback, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { arriveVisit, finishVisit, submitVisitReport } from "../api";

export interface PendingVisitEvent {
  visitId: number;
  patientId: number;
  kind: "arrive" | "finish";
  clientTime: string;
  lat?: number;
  lng?: number;
  accuracy_m?: number;
  location_status?: "ok" | "unavailable";
}

function eventPendingKey(visitId: number, kind: "arrive" | "finish"): string {
  return `vq_nurse_event_${visitId}_${kind}`;
}

export async function enqueuePendingVisitEvent(ev: PendingVisitEvent): Promise<void> {
  await AsyncStorage.setItem(eventPendingKey(ev.visitId, ev.kind), JSON.stringify(ev));
}

export async function listPendingVisitEvents(): Promise<PendingVisitEvent[]> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const eKeys = keys.filter((k) => k.startsWith("vq_nurse_event_"));
    if (eKeys.length === 0) return [];
    const pairs = await AsyncStorage.multiGet(eKeys);
    const out: PendingVisitEvent[] = [];
    for (const [, raw] of pairs) {
      if (!raw) continue;
      try {
        out.push(JSON.parse(raw) as PendingVisitEvent);
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

export interface VisitDraftData {
  visitId: number;
  patientId: number;
  step: number;
  values: Record<string, string | string[]>;
  suppliesChecked: string[];
  tempUnit: "F" | "C";
  notes: string;
  internalNotes: string;
  photos: {
    uri: string;
    file_name: string;
    content_type: string;
    data_base64: string;
  }[];
  updatedAt: string;
}

export interface PendingReportEntry {
  visitId: number;
  patientId: number;
  patientName: string;
  visitDate: string;
  visitTime: string;
  payload: Record<string, unknown>;
  queuedAt: string;
}

function draftKey(patientId: number, visitId: number): string {
  return `vq_nurse_draft_${patientId}_${visitId}`;
}

function pendingKey(patientId: number, visitId: number): string {
  return `vq_nurse_pending_${patientId}_${visitId}`;
}

export async function saveVisitDraft(draft: VisitDraftData): Promise<void> {
  await AsyncStorage.setItem(
    draftKey(draft.patientId, draft.visitId),
    JSON.stringify(draft)
  );
}

export async function loadVisitDraft(
  patientId: number,
  visitId: number
): Promise<VisitDraftData | null> {
  const raw = await AsyncStorage.getItem(draftKey(patientId, visitId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as VisitDraftData;
  } catch {
    return null;
  }
}

export async function clearVisitDraft(patientId: number, visitId: number): Promise<void> {
  await AsyncStorage.removeItem(draftKey(patientId, visitId));
}

export async function listAllVisitDrafts(): Promise<VisitDraftData[]> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const dKeys = keys.filter((k) => k.startsWith("vq_nurse_draft_"));
    if (dKeys.length === 0) return [];
    const pairs = await AsyncStorage.multiGet(dKeys);
    const out: VisitDraftData[] = [];
    for (const [, raw] of pairs) {
      if (!raw) continue;
      try {
        out.push(JSON.parse(raw) as VisitDraftData);
      } catch {
        // ignore corrupt draft
      }
    }
    return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  } catch {
    return [];
  }
}

export async function enqueuePendingReport(entry: PendingReportEntry): Promise<void> {
  await AsyncStorage.setItem(
    pendingKey(entry.patientId, entry.visitId),
    JSON.stringify(entry)
  );
}

export async function listPendingReports(): Promise<PendingReportEntry[]> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const pKeys = keys.filter((k) => k.startsWith("vq_nurse_pending_"));
    if (pKeys.length === 0) return [];
    const pairs = await AsyncStorage.multiGet(pKeys);
    const out: PendingReportEntry[] = [];
    for (const [, raw] of pairs) {
      if (!raw) continue;
      try {
        out.push(JSON.parse(raw) as PendingReportEntry);
      } catch {
        // ignore corrupt entry
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function removePendingReport(patientId: number, visitId: number): Promise<void> {
  await AsyncStorage.removeItem(pendingKey(patientId, visitId));
}

export async function flushPendingReports(token: string): Promise<number> {
  let uploaded = 0;
  const events = await listPendingVisitEvents();
  for (const ev of events) {
    try {
      if (ev.kind === "arrive") {
        await arriveVisit(token, ev.visitId, {
          client_time: ev.clientTime,
          offline: true,
          lat: ev.lat,
          lng: ev.lng,
          accuracy_m: ev.accuracy_m,
          location_status: ev.location_status,
        });
      } else {
        await finishVisit(token, ev.visitId, {
          client_time: ev.clientTime,
          offline: true,
          lat: ev.lat,
          lng: ev.lng,
          accuracy_m: ev.accuracy_m,
          location_status: ev.location_status,
        });
      }
      await AsyncStorage.removeItem(eventPendingKey(ev.visitId, ev.kind));
      uploaded += 1;
    } catch {
      // Keep in queue
    }
  }
  const pending = await listPendingReports();
  for (const item of pending) {
    try {
      await submitVisitReport(token, item.visitId, item.payload as never);
      await removePendingReport(item.patientId, item.visitId);
      await clearVisitDraft(item.patientId, item.visitId);
      uploaded += 1;
    } catch {
      // Keep in queue for next retry
    }
  }
  return uploaded;
}

export async function getTotalPendingUploadCount(): Promise<number> {
  const [reps, evs] = await Promise.all([listPendingReports(), listPendingVisitEvents()]);
  return reps.length + evs.length;
}

export function useNurseConnectivity(token?: string | null) {
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);

  const refreshPending = useCallback(async () => {
    const count = await getTotalPendingUploadCount();
    setPendingCount(count);
    return count;
  }, []);

  useEffect(() => {
    refreshPending();
    NetInfo.fetch().then((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(online);
    });
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(online);
      if (online && token) {
        flushPendingReports(token)
          .then(() => refreshPending())
          .catch(() => {});
      }
    });
    return () => unsub();
  }, [token, refreshPending]);

  return { isOnline, pendingCount, refreshPending };
}
