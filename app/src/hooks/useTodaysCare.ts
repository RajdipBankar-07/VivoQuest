import { useMemo } from "react";
import { ReminderItem } from "../api";
import { getSlotScheduleInfo } from "../notifications";

export interface CareChecklistItem extends ReminderItem {
  duplicateIds: number[];
}

const SLOT_ORDER = ["morning", "afternoon", "evening", "night", "when needed", "daily"];

/**
 * Single shared selector for Today's Care & My Plan so both screens
 * deduplicate repeated Nutrition Advice / reminders and compute identical progress.
 */
export function useTodaysCare(reminders: ReminderItem[]) {
  return useMemo(() => {
    const byKey = new Map<string, CareChecklistItem>();

    for (const r of reminders) {
      const rtype = (r.reminder_type || "medicine").toLowerCase().trim();
      const titleNorm = (r.title || "").toLowerCase().trim();
      const slotNorm = (r.time_of_day || "daily").toLowerCase().trim();
      const adviceNorm = (r.advice_text || "").toLowerCase().trim();
      // Merge identical nutrition advice entries across slots/duplicates,
      // and identical medicines in the same time slot.
      const key =
        rtype === "nutrition"
          ? `nutrition:${titleNorm}:${adviceNorm}`
          : `${rtype}:${titleNorm}:${slotNorm}`;

      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, { ...r, duplicateIds: [r.id] });
      } else {
        existing.duplicateIds.push(r.id);
        if (r.done_today) existing.done_today = true;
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

    return {
      items,
      grouped,
      orderedSlots,
      doneCount,
      totalCount,
      pct,
      allCompleted: totalCount > 0 && doneCount === totalCount,
    };
  }, [reminders]);
}
