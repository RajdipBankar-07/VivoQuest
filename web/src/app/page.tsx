"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    try {
      const user = JSON.parse(localStorage.getItem("vq_user") || "{}");
      const role = user.role;
      const dest =
        role === "doctor"
          ? "/doctor"
          : role === "nurse"
            ? "/nurse"
            : role === "patient"
              ? "/patient"
              : role === "family"
                ? "/family"
                : "/admin";
      router.replace(dest);
    } catch {
      router.replace("/login");
    }
  }, [router]);

  return <div className="container">Redirecting...</div>;
}
