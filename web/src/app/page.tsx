"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const token = localStorage.getItem("vq_token");
    router.replace(token ? "/admin" : "/login");
  }, [router]);

  return <div className="container">Redirecting...</div>;
}
