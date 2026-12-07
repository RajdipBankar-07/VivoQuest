import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppLang } from "../i18n";

const ACK_ALERTS_KEY = "vq_acknowledged_alerts_v1";
const LOCAL_TICKS_PREFIX = "vq_local_ticks_";
const APP_LANG_KEY = "vq_app_lang_v1";
const TEXT_SIZE_KEY = "vq_text_size_v1";
const APP_LOCK_KEY = "vq_app_lock_v1";

export type TextSizeSetting = "default" | "large" | "xlarge";

export async function getStoredLang(): Promise<AppLang | null> {
  try {
    const val = await AsyncStorage.getItem(APP_LANG_KEY);
    if (val === "en" || val === "hi" || val === "mr") return val;
    return null;
  } catch {
    return null;
  }
}

export async function saveStoredLang(lang: AppLang): Promise<void> {
  try {
    await AsyncStorage.setItem(APP_LANG_KEY, lang);
  } catch {
    // ignore
  }
}

export async function getStoredTextSize(): Promise<TextSizeSetting> {
  try {
    const val = await AsyncStorage.getItem(TEXT_SIZE_KEY);
    if (val === "default" || val === "large" || val === "xlarge") return val;
    return "default";
  } catch {
    return "default";
  }
}

export async function saveStoredTextSize(sz: TextSizeSetting): Promise<void> {
  try {
    await AsyncStorage.setItem(TEXT_SIZE_KEY, sz);
  } catch {
    // ignore
  }
}

export async function getStoredAppLock(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(APP_LOCK_KEY)) === "true";
  } catch {
    return false;
  }
}

export async function saveStoredAppLock(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(APP_LOCK_KEY, enabled ? "true" : "false");
  } catch {
    // ignore
  }
}

export async function getAcknowledgedAlertIds(): Promise<Set<number>> {
  try {
    const raw = await AsyncStorage.getItem(ACK_ALERTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x) => typeof x === "number"));
  } catch {
    return new Set();
  }
}

export async function acknowledgeAlertId(alertId: number): Promise<Set<number>> {
  const curr = await getAcknowledgedAlertIds();
  curr.add(alertId);
  try {
    await AsyncStorage.setItem(ACK_ALERTS_KEY, JSON.stringify(Array.from(curr)));
  } catch {
    // Ignore storage write error
  }
  return curr;
}

export async function getLocalTicksForDate(localDate: string): Promise<Set<number>> {
  try {
    const raw = await AsyncStorage.getItem(`${LOCAL_TICKS_PREFIX}${localDate}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x) => typeof x === "number"));
  } catch {
    return new Set();
  }
}

export async function saveLocalTicksForDate(localDate: string, ids: number[]): Promise<Set<number>> {
  const curr = await getLocalTicksForDate(localDate);
  for (const id of ids) curr.add(id);
  try {
    await AsyncStorage.setItem(`${LOCAL_TICKS_PREFIX}${localDate}`, JSON.stringify(Array.from(curr)));
  } catch {
    // Ignore storage write error
  }
  return curr;
}
