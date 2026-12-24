"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function AdminSupportRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/admin/support-requests");
  }, [router]);
  return null;
}
