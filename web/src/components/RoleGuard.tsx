"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  API_URL,
  clearSessionAndRedirect,
  getAdminSession,
  getRoleHomePath,
  touchSessionActivity,
} from "@/lib/adminAuth";

export function RoleGuard({
  allowedRoles,
  children,
}: {
  allowedRoles: string[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    let active = true;
    const session = getAdminSession();
    if (!session) {
      clearSessionAndRedirect(router);
      return;
    }

    // Track user activity for idle session timeout
    touchSessionActivity();
    const onActivity = () => touchSessionActivity();
    window.addEventListener("click", onActivity);
    window.addEventListener("keydown", onActivity);

    fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          clearSessionAndRedirect(router);
          return;
        }
        const me = await res.json();
        const role = (me?.role || "").toLowerCase();
        localStorage.setItem("vq_user", JSON.stringify(me));
        if (!allowedRoles.includes(role)) {
          router.replace(getRoleHomePath(role));
          return;
        }
        setVerified(true);
      })
      .catch(() => {
        if (!active) return;
        // Fallback to cached role only if backend is momentarily unreachable
        if (!allowedRoles.includes((session.role || "").toLowerCase())) {
          router.replace(getRoleHomePath(session.role));
          return;
        }
        setVerified(true);
      });

    return () => {
      active = false;
      window.removeEventListener("click", onActivity);
      window.removeEventListener("keydown", onActivity);
    };
  }, [router, allowedRoles]);

  if (!verified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F7FA] text-slate-600 text-sm">
        Checking access...
      </div>
    );
  }

  return <>{children}</>;
}
