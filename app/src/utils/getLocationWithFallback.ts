import * as Location from "expo-location";
import { Platform } from "react-native";
import { logWarn } from "./logger";

export type LocationErrorKind = "permission_denied" | "services_off" | "unavailable";

export type LocationReadResult =
  | { ok: true; lat: number; lng: number }
  | { ok: false; kind: LocationErrorKind; message: string; canOpenSettings: boolean; debugDetail?: string };

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms (${label})`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export async function getLocationWithFallback(): Promise<LocationReadResult> {
  try {
    // 1. Check location services enabled (on native)
    if (Platform.OS !== "web") {
      const enabled = await Location.hasServicesEnabledAsync().catch(() => true);
      if (!enabled) {
        return {
          ok: false,
          kind: "services_off",
          message: "Turn on location on your phone",
          canOpenSettings: true,
        };
      }
    }

    // 2. Request runtime foreground permission explicitly
    const existing = await Location.getForegroundPermissionsAsync();
    let status = existing.status;
    if (status !== "granted") {
      const req = await Location.requestForegroundPermissionsAsync();
      status = req.status;
    }
    if (status !== "granted") {
      return {
        ok: false,
        kind: "permission_denied",
        message: "Allow location for VivoQuest",
        canOpenSettings: true,
      };
    }

    // 3. Fallback chain:
    // (1) High accuracy, 15s timeout
    let lastErr: unknown = null;
    try {
      const high = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        15000,
        "high_accuracy"
      );
      return { ok: true, lat: high.coords.latitude, lng: high.coords.longitude };
    } catch (e) {
      lastErr = e;
      logWarn("LocationShare", "High accuracy failed:", e);
    }

    // (2) Lower accuracy (network/Wi-Fi), 10s timeout
    try {
      const low = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
        10000,
        "low_accuracy"
      );
      return { ok: true, lat: low.coords.latitude, lng: low.coords.longitude };
    } catch (e) {
      lastErr = e;
      logWarn("LocationShare", "Low accuracy failed:", e);
    }

    // (3) Last known position < 5 minutes old
    try {
      const last = await Location.getLastKnownPositionAsync({
        maxAge: 5 * 60 * 1000,
        requiredAccuracy: 1000,
      });
      if (last) {
        return { ok: true, lat: last.coords.latitude, lng: last.coords.longitude };
      }
    } catch (e) {
      lastErr = e;
      logWarn("LocationShare", "Last known position failed:", e);
    }

    const detail = lastErr instanceof Error ? lastErr.message : String(lastErr || "unknown");
    return {
      ok: false,
      kind: "unavailable",
      message: "Could not find your position. Move near a window or outdoors and try again.",
      canOpenSettings: false,
      debugDetail: detail,
    };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e || "unknown");
    logWarn("LocationShare", "Unexpected location error:", e);
    return {
      ok: false,
      kind: "unavailable",
      message: "Could not find your position. Move near a window or outdoors and try again.",
      canOpenSettings: false,
      debugDetail: detail,
    };
  }
}

export interface LocationDiagnosticStep {
  step: string;
  ok: boolean;
  detail: string;
}

export interface LocationDiagnosticsReport {
  platform: string;
  servicesEnabled: string;
  foregroundPermission: string;
  preciseLocation: string;
  coords: { lat: number; lng: number } | null;
  steps: LocationDiagnosticStep[];
}

function formatErr(e: unknown): string {
  if (!e) return "unknown";
  const anyErr = e as { code?: string | number; message?: string };
  const codePart = anyErr.code !== undefined ? `[code=${anyErr.code}] ` : "";
  const msgPart = anyErr.message || String(e);
  return `${codePart}${msgPart}`;
}

export async function runLocationDiagnostics(): Promise<LocationDiagnosticsReport> {
  const steps: LocationDiagnosticStep[] = [];
  let servicesEnabled = "unknown";
  let foregroundPermission = "unknown";
  let preciseLocation = "unknown";
  let coords: { lat: number; lng: number } | null = null;

  try {
    const enabled = Platform.OS === "web" ? true : await Location.hasServicesEnabledAsync();
    servicesEnabled = enabled ? "ON" : "OFF";
  } catch (e) {
    servicesEnabled = `error: ${formatErr(e)}`;
  }

  try {
    const curPerm = await Location.getForegroundPermissionsAsync();
    const mapped =
      curPerm.status === "granted"
        ? "granted"
        : curPerm.canAskAgain === false
          ? "blocked"
          : curPerm.status === "denied"
            ? "denied"
            : "not asked";
    foregroundPermission = `${mapped} (raw=${curPerm.status}, canAskAgain=${String(curPerm.canAskAgain)})`;
    const anyPerm = curPerm as unknown as {
      android?: { accuracy?: string };
      ios?: { scope?: string };
    };
    if (anyPerm.android?.accuracy) {
      preciseLocation = `android:${anyPerm.android.accuracy}`;
    } else if (anyPerm.ios?.scope) {
      preciseLocation = `ios:${anyPerm.ios.scope}`;
    } else {
      preciseLocation = curPerm.status === "granted" ? "granted (device default)" : "unknown";
    }
  } catch (e) {
    foregroundPermission = `error: ${formatErr(e)}`;
  }

  // Step 1: Request permission
  try {
    const req = await Location.requestForegroundPermissionsAsync();
    const ok = req.status === "granted";
    steps.push({
      step: "1) Request permission",
      ok,
      detail: `status=${req.status}, canAskAgain=${String(req.canAskAgain)}`,
    });
  } catch (e) {
    steps.push({ step: "1) Request permission", ok: false, detail: formatErr(e) });
  }

  // Step 2: Read position (high accuracy)
  try {
    const high = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      15000,
      "high_accuracy"
    );
    coords = { lat: high.coords.latitude, lng: high.coords.longitude };
    steps.push({
      step: "2) Read position (high accuracy)",
      ok: true,
      detail: `lat=${high.coords.latitude.toFixed(6)}, lng=${high.coords.longitude.toFixed(6)}, acc=${Math.round(high.coords.accuracy || 0)}m`,
    });
  } catch (e) {
    steps.push({ step: "2) Read position (high accuracy)", ok: false, detail: formatErr(e) });
  }

  // Step 3: Read position (low accuracy)
  try {
    const low = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
      10000,
      "low_accuracy"
    );
    if (!coords) coords = { lat: low.coords.latitude, lng: low.coords.longitude };
    steps.push({
      step: "3) Read position (low accuracy)",
      ok: true,
      detail: `lat=${low.coords.latitude.toFixed(6)}, lng=${low.coords.longitude.toFixed(6)}, acc=${Math.round(low.coords.accuracy || 0)}m`,
    });
  } catch (e) {
    steps.push({ step: "3) Read position (low accuracy)", ok: false, detail: formatErr(e) });
  }

  // Step 4: Last known position
  try {
    const last = await Location.getLastKnownPositionAsync({
      maxAge: 5 * 60 * 1000,
      requiredAccuracy: 1000,
    });
    if (last) {
      if (!coords) coords = { lat: last.coords.latitude, lng: last.coords.longitude };
      steps.push({
        step: "4) Last known position (<5m)",
        ok: true,
        detail: `lat=${last.coords.latitude.toFixed(6)}, lng=${last.coords.longitude.toFixed(6)}`,
      });
    } else {
      steps.push({
        step: "4) Last known position (<5m)",
        ok: false,
        detail: "null (no recent cached fix within 5 min)",
      });
    }
  } catch (e) {
    steps.push({ step: "4) Last known position (<5m)", ok: false, detail: formatErr(e) });
  }

  return {
    platform: Platform.OS,
    servicesEnabled,
    foregroundPermission,
    preciseLocation,
    coords,
    steps,
  };
}
