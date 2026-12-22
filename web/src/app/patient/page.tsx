"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function PatientRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/get-app");
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F5FF] text-sm font-semibold text-[#3A1A9C]">
      Redirecting to the VivoQuest App...
    </div>
  );
}
