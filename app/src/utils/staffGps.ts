import * as Location from "expo-location";

export interface StaffGpsSample {
  lat?: number;
  lng?: number;
  accuracy_m?: number;
  location_status: "ok" | "unavailable";
}

/**
 * Capture staff GPS coordinates for Arrive/Finish without ever blocking the action.
 * If permission is denied or GPS times out/fails, returns { location_status: "unavailable" }.
 */
export async function captureStaffGpsSample(): Promise<StaffGpsSample> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) {
      return { location_status: "unavailable" };
    }
    const posPromise = Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000));
    const pos = await Promise.race([posPromise, timeoutPromise]);
    if (!pos || !pos.coords) {
      return { location_status: "unavailable" };
    }
    return {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy_m: pos.coords.accuracy ?? undefined,
      location_status: "ok",
    };
  } catch {
    return { location_status: "unavailable" };
  }
}
