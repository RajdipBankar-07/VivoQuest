"use client";

export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export function getAdminSession(): { token: string; name: string; role: string } | null {
  if (typeof window === "undefined") return null;
  const token = localStorage.getItem("vq_token");
  if (!token) return null;
  try {
    const raw = localStorage.getItem("vq_user");
    const u = raw ? JSON.parse(raw) : {};
    return {
      token,
      name: u.full_name || "VivoQuest Admin",
      role: u.role || "admin",
    };
  } catch {
    return { token, name: "VivoQuest Admin", role: "admin" };
  }
}

export function clearSessionAndRedirect(router: { replace: (p: string) => void }) {
  localStorage.removeItem("vq_token");
  localStorage.removeItem("vq_user");
  router.replace("/login");
}
