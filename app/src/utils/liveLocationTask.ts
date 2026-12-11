import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { Platform } from "react-native";
import { stopChatLiveLocation, updateChatLiveLocation } from "../api";

export const LIVE_SHARE_TASK = "VIVOQUEST_CHAT_LIVE_LOCATION";
const ACTIVE_SHARE_KEY = "vq_active_chat_live_share";

export interface ActiveLiveShareState {
  token: string;
  messageId: number;
  expiresAtIso: string;
}

// Optional TaskManager for background updates when supported (dev builds)
function getTaskManager(): {
  defineTask?: (name: string, fn: (body: { data?: { locations?: Location.LocationObject[] }; error?: unknown }) => void) => void;
  isTaskRegisteredAsync?: (name: string) => Promise<boolean>;
} | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-task-manager");
  } catch {
    return null;
  }
}

const tm = getTaskManager();
if (tm?.defineTask) {
  try {
    tm.defineTask(LIVE_SHARE_TASK, async ({ data, error }) => {
      if (error || !data?.locations?.length) return;
      const raw = await AsyncStorage.getItem(ACTIVE_SHARE_KEY).catch(() => null);
      if (!raw) return;
      try {
        const state: ActiveLiveShareState = JSON.parse(raw);
        if (Date.now() >= new Date(state.expiresAtIso).getTime()) {
          await stopChatLiveLocation(state.token, state.messageId).catch(() => {});
          await stopBackgroundLiveLocationTask();
          return;
        }
        const latest = data.locations[data.locations.length - 1];
        await updateChatLiveLocation(state.token, state.messageId, latest.coords.latitude, latest.coords.longitude);
      } catch {
        // ignore background network errors
      }
    });
  } catch {
    // ignore if already defined
  }
}

export async function startBackgroundLiveLocationTask(state: ActiveLiveShareState): Promise<void> {
  await AsyncStorage.setItem(ACTIVE_SHARE_KEY, JSON.stringify(state)).catch(() => {});
  if (Platform.OS === "web") return;
  try {
    const bgPerm = await Location.getBackgroundPermissionsAsync();
    if (bgPerm.status !== "granted") return;
    await Location.startLocationUpdatesAsync(LIVE_SHARE_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 12000,
      distanceInterval: 10,
      foregroundService: {
        notificationTitle: "VivoQuest",
        notificationBody: "Sharing live location with your nurse",
        notificationColor: "#5B33D6",
      },
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
    });
  } catch {
    // Expo Go or unsupported environment: foreground interval handles updates
  }
}

export async function stopBackgroundLiveLocationTask(): Promise<void> {
  await AsyncStorage.removeItem(ACTIVE_SHARE_KEY).catch(() => {});
  if (Platform.OS === "web") return;
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(LIVE_SHARE_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(LIVE_SHARE_TASK);
    }
  } catch {
    // ignore
  }
}
