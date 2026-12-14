import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { registerStaffPushToken, ReminderItem, removeStaffPushToken } from "./api";

const STAFF_PUSH_TOKEN_KEY = "vq_staff_expo_push_token";

const SLOT_HOURS: Record<string, { hour: number; minute: number; label: string; timeText: string }> = {
  morning: { hour: 8, minute: 0, label: "Morning", timeText: "8:00 AM" },
  afternoon: { hour: 13, minute: 0, label: "Afternoon", timeText: "1:00 PM" },
  evening: { hour: 18, minute: 0, label: "Evening", timeText: "6:00 PM" },
  night: { hour: 21, minute: 0, label: "Night", timeText: "9:00 PM" },
};

export function getSlotScheduleInfo(
  timeOfDay: string | undefined,
  timing: string | undefined,
  doneToday: boolean
): {
  slotKey: string;
  slotLabel: string;
  timeText: string;
  doseState: "COMPLETED" | "MISSED" | "PENDING";
  sortHour: number;
} {
  const key = (timeOfDay || "daily").toLowerCase().trim();
  const cfg = SLOT_HOURS[key];
  const slotLabel = cfg ? cfg.label : key === "when needed" ? "When Needed" : "Daily";
  const timeText = cfg ? cfg.timeText : key === "when needed" ? "As needed" : timing || "Daily";

  if (doneToday) {
    return { slotKey: key, slotLabel, timeText, doseState: "COMPLETED", sortHour: cfg?.hour ?? 24 };
  }

  if (cfg) {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const slotMinutes = cfg.hour * 60 + cfg.minute;
    if (currentMinutes > slotMinutes) {
      return { slotKey: key, slotLabel, timeText, doseState: "MISSED", sortHour: cfg.hour };
    }
    return { slotKey: key, slotLabel, timeText, doseState: "PENDING", sortHour: cfg.hour };
  }

  return { slotKey: key, slotLabel, timeText, doseState: "PENDING", sortHour: 24 };
}

export async function syncMedicineNotifications(reminders: ReminderItem[]): Promise<boolean> {
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("vivoquest-medicines", {
        name: "Medicine Reminders",
        importance: Notifications.AndroidImportance.HIGH,
      });
    }

    const perm = await Notifications.getPermissionsAsync();
    let granted = perm.granted;
    if (!granted) {
      const req = await Notifications.requestPermissionsAsync();
      granted = req.granted;
    }
    if (!granted) return false;

    const existing = await Notifications.getAllScheduledNotificationsAsync();
    for (const item of existing) {
      if (item.identifier.startsWith("vq-med-")) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }

    // Group active reminders by slot so we don't duplicate notifications
    const todayIso = new Date().toISOString().slice(0, 10);
    const bySlot: Record<string, ReminderItem[]> = {};
    for (const r of reminders) {
      if (r.end_date && r.end_date < todayIso) continue;
      const slot = (r.time_of_day || "").toLowerCase().trim();
      if (SLOT_HOURS[slot]) {
        if (!bySlot[slot]) bySlot[slot] = [];
        bySlot[slot].push(r);
      }
    }

    for (const [slot, items] of Object.entries(bySlot)) {
      const cfg = SLOT_HOURS[slot];
      const names = items.map((i) => i.title).slice(0, 3).join(", ");
      const extra = items.length > 3 ? ` +${items.length - 3} more` : "";
      await Notifications.scheduleNotificationAsync({
        identifier: `vq-med-${slot}`,
        content: {
          title: `${cfg.label} Care & Medicine Reminder (${cfg.timeText})`,
          body: `Scheduled: ${names}${extra}`,
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: cfg.hour,
          minute: cfg.minute,
          channelId: Platform.OS === "android" ? "vivoquest-medicines" : undefined,
        },
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function cancelAllScheduledReminders(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    // ignore in Expo Go / unsupported platforms
  }
}

export async function registerForStaffPushToken(apiToken: string): Promise<string | null> {
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("vivoquest-staff-offers", {
        name: "Staff Care Requests",
        importance: Notifications.AndroidImportance.MAX,
      });
    }
    const perm = await Notifications.getPermissionsAsync();
    let granted = perm.granted;
    if (!granted) {
      const req = await Notifications.requestPermissionsAsync();
      granted = req.granted;
    }
    if (!granted) return null;

    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ||
      (Constants as unknown as { easConfig?: { projectId?: string } })?.easConfig?.projectId;
    const tokenRes = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    const expoToken = tokenRes?.data;
    if (!expoToken) return null;

    await AsyncStorage.setItem(STAFF_PUSH_TOKEN_KEY, expoToken);
    await registerStaffPushToken(apiToken, {
      token: expoToken,
      platform: Platform.OS,
    });
    return expoToken;
  } catch {
    return null;
  }
}

export async function unregisterStaffPushToken(apiToken: string): Promise<void> {
  try {
    const saved = await AsyncStorage.getItem(STAFF_PUSH_TOKEN_KEY);
    await removeStaffPushToken(apiToken, saved ? { token: saved } : undefined);
    await AsyncStorage.removeItem(STAFF_PUSH_TOKEN_KEY);
  } catch {
    // non-fatal on logout
  }
}

export function subscribeToStaffPushNotifications(
  onData: (data: Record<string, unknown>) => void
): () => void {
  const sub1 = Notifications.addNotificationReceivedListener((notif) => {
    const data = (notif?.request?.content?.data || {}) as Record<string, unknown>;
    onData(data);
  });
  const sub2 = Notifications.addNotificationResponseReceivedListener((resp) => {
    const data = (resp?.notification?.request?.content?.data || {}) as Record<string, unknown>;
    onData(data);
  });
  return () => {
    sub1.remove();
    sub2.remove();
  };
}
