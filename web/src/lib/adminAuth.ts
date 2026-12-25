"use client";

export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
export const APP_DOWNLOAD_URL =
  process.env.NEXT_PUBLIC_APP_DOWNLOAD_URL || "https://vivoquest.com/download";
export const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const LAST_ACTIVITY_KEY = "vq_last_activity";

export function getRoleHomePath(role?: string | null): string {
  switch ((role || "").toLowerCase()) {
    case "admin":
      return "/admin";
    case "doctor":
      return "/doctor";
    case "care_coordinator":
      return "/admin/service-leads";
    case "nurse":
      return "/nurse";
    case "patient":
      return "/patient";
    case "family":
      return "/family";
    default:
      return "/login";
  }
}

export function isTokenExpired(token: string): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (!payload?.exp) return false;
    return Date.now() >= Number(payload.exp) * 1000;
  } catch {
    return false;
  }
}

export function touchSessionActivity(): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
}

export function isSessionTimedOut(): boolean {
  if (typeof window === "undefined") return false;
  const raw = localStorage.getItem(LAST_ACTIVITY_KEY);
  if (!raw) return false;
  const last = Number(raw);
  if (Number.isNaN(last)) return false;
  return Date.now() - last > SESSION_IDLE_TIMEOUT_MS;
}

export function getAdminSession(): { token: string; name: string; role: string } | null {
  if (typeof window === "undefined") return null;
  const token = localStorage.getItem("vq_token");
  if (!token) return null;
  if (isTokenExpired(token) || isSessionTimedOut()) {
    localStorage.removeItem("vq_token");
    localStorage.removeItem("vq_user");
    localStorage.removeItem(LAST_ACTIVITY_KEY);
    return null;
  }
  try {
    const raw = localStorage.getItem("vq_user");
    const u = raw ? JSON.parse(raw) : {};
    return {
      token,
      name: u.full_name || "VivoQuest User",
      role: u.role || "admin",
    };
  } catch {
    return { token, name: "VivoQuest User", role: "admin" };
  }
}

export function clearSessionAndRedirect(router: { replace: (p: string) => void }) {
  localStorage.removeItem("vq_token");
  localStorage.removeItem("vq_user");
  localStorage.removeItem(LAST_ACTIVITY_KEY);
  router.replace("/login");
}
