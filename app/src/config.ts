import { NativeModules, Platform } from "react-native";

// Auto-detects the laptop's IP from Expo/Metro (or web hostname), with fallback.
function detectHost(): string | null {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined" && window.location?.hostname) {
      return window.location.hostname;
    }
    const scriptUrl: string | undefined = NativeModules?.SourceCode?.scriptURL;
    if (scriptUrl) {
      const m = scriptUrl.match(/^https?:\/\/([^/:]+)/i);
      if (m?.[1] && m[1] !== "localhost" && m[1] !== "127.0.0.1") {
        return m[1];
      }
    }
  } catch {
    // ignore
  }
  return null;
}

const FALLBACK_HOST = "10.191.11.41";
const HOST = detectHost() || FALLBACK_HOST;

export const API_BASE_URL = `http://${HOST}:8000`;
export const WEB_BASE_URL = `http://${HOST}:3000`;
