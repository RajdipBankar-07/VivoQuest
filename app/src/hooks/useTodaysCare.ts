import { useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import { getLocalIsoDate, ReminderItem } from "../api";
import { getSlotScheduleInfo } from "../notifications";

export interface CareChecklistItem extends ReminderItem {
  duplicateIds: number[];
  canTick: boolean;
  availableFrom: string | null;
}

const SLOT_ORDER = ["morning", "afternoon", "evening", "night", "when needed", "daily"];

function isLocalTimePastSlot(label: string | null | undefined, now: Date): boolean {
  if (!label) return true;
  const m = label.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return true;
  let hr = Number(m[1]);
  const mn = Number(m[2]);
  const ampm = m[3].toUpperCase();
  if (ampm === "PM" && hr < 12) hr += 12;
  if (ampm === "AM" && hr === 12) hr = 0;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return nowMinutes >= hr * 60 + mn;
}

function computeTickAvailability(r: ReminderItem, now: Date): { canTick: boolean; availableFrom: string | null } {
  const rtype = (r.reminder_type || "medicine").toLowerCase().trim();
  const slotNorm = (r.time_of_day || "daily").toLowerCase().trim();
  if (
    rtype !== "medicine" ||
    slotNorm === "" ||
    slotNorm === "daily" ||
    slotNorm === "when needed" ||
    slotNorm === "as needed" ||
    slotNorm === "prn" ||
    slotNorm === "sos"
  ) {
    return { canTick: true, availableFrom: null };
  }
  const sched = getSlotScheduleInfo(r.time_of_day, r.timing, false);
  const availLabel = r.available_from || sched.timeText || null;
  if (sched.doseState === "MISSED") {
    return { canTick: true, availableFrom: availLabel };
  }
  if (r.can_tick === true) {
    return { canTick: true, availableFrom: availLabel };
  }
  if (availLabel && isLocalTimePastSlot(availLabel, now)) {
    return { canTick: true, availableFrom: availLabel };
  }
  return { canTick: false, availableFrom: availLabel };
}

/**
 * Single shared selector for Today's Care, My Plan, and This Week's Medicines:
 * 1. Re-evaluates timed dose availability every minute and on app foreground.
 * 2. Filters out medicines whose end_date has passed (unless duration === "Continue").
 * 3. Resets daily ticks cleanly at local midnight.
 * 4. Merges items by normalized title + slot into one row.
 * 5. Never counts not-yet-available doses as completed.
 */
export function useTodaysCare(reminders: ReminderItem[], localTickIds?: Set<number>) {
  const [minuteTick, setMinuteTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setMinuteTick((n) => n + 1), 60_000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") setMinuteTick((n) => n + 1);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  return useMemo(() => {
    const now = new Date();
    const todayLocal = getLocalIsoDate(now);
    const utcToday = now.toISOString().slice(0, 10);
    const byKey = new Map<string, CareChecklistItem>();

    for (const r of reminders) {
      const durNorm = (r.duration || "").trim().toLowerCase();
      const isContinue = durNorm === "continue" || durNorm === "ongoing";
      if (!isContinue && r.end_date && r.end_date < todayLocal) {
        continue;
      }

      const rtype = (r.reminder_type || "medicine").toLowerCase().trim();
      const titleNorm = (r.title || "").trim().toLowerCase();
      const slotNorm = (r.time_of_day || "daily").trim().toLowerCase();
      const key = `${rtype}:${titleNorm}:${slotNorm}`;

      const { canTick, availableFrom } = computeTickAvailability(r, now);
      const tickedLocally = localTickIds?.has(r.id) ?? false;
      const effectiveDone = canTick && (tickedLocally || (r.done_today && todayLocal === utcToday));

      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          ...r,
          done_today: effectiveDone,
          canTick,
          availableFrom,
          duplicateIds: [r.id],
        });
      } else {
        existing.duplicateIds.push(r.id);
        if (canTick) existing.canTick = true;
        if (effectiveDone) existing.done_today = true;
        if (r.advice_text && existing.advice_text && !existing.advice_text.includes(r.advice_text)) {
          existing.advice_text = `${existing.advice_text} • ${r.advice_text}`;
        } else if (r.advice_text && !existing.advice_text) {
          existing.advice_text = r.advice_text;
        }
      }
    }

    const items = Array.from(byKey.values()).sort((a, b) => {
      if (a.done_today !== b.done_today) return a.done_today ? 1 : -1;
      const sa = getSlotScheduleInfo(a.time_of_day, a.timing, a.done_today);
      const sb = getSlotScheduleInfo(b.time_of_day, b.timing, b.done_today);
      return sa.sortHour - sb.sortHour;
    });

    const grouped: Record<string, CareChecklistItem[]> = {};
    for (const item of items) {
      const slot = (item.time_of_day || "daily").toLowerCase().trim();
      if (!grouped[slot]) grouped[slot] = [];
      grouped[slot].push(item);
    }

    const orderedSlots = [
      ...SLOT_ORDER.filter((s) => grouped[s]?.length),
      ...Object.keys(grouped).filter((s) => !SLOT_ORDER.includes(s)),
    ];

    const doneCount = items.filter((i) => i.done_today).length;
    const totalCount = items.length;
    const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

    const medItems = items.filter((i) => (i.reminder_type || "medicine").toLowerCase() === "medicine");
    const scheduledMedItems = medItems.filter((m) => {
      const sl = (m.time_of_day || "").trim().toLowerCase();
      return sl !== "when needed" && sl !== "as needed" && sl !== "prn" && sl !== "sos";
    });
    const scheduledMedsDoneCount = scheduledMedItems.filter((m) => m.done_today).length;
    const scheduledMedsTotalCount = scheduledMedItems.length;
    let pendingMedsCount = 0;
    let missedMedsCount = 0;
    for (const m of scheduledMedItems) {
      const st = getSlotScheduleInfo(m.time_of_day, m.timing, m.done_today).doseState;
      if (st === "PENDING") pendingMedsCount += 1;
      else if (st === "MISSED") missedMedsCount += 1;
    }

    return {
      items,
      grouped,
      orderedSlots,
      doneCount,
      totalCount,
      pct,
      scheduledMedsDoneCount,
      scheduledMedsTotalCount,
      allCompleted: totalCount > 0 && doneCount === totalCount,
      allMedicinesDoneToday:
        scheduledMedItems.length > 0 && pendingMedsCount === 0 && missedMedsCount === 0,
    };
  }, [reminders, localTickIds, minuteTick]);
}
