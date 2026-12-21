"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Clock } from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";

function ComingSoonContent() {
  const params = useSearchParams();
  const page = params.get("page");
  const label = page ? page.replace(/[-_]+/g, " ") : "This page";

  return (
    <main className="mx-auto flex max-w-2xl flex-col items-center px-4 py-24 text-center sm:px-6">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F3EFFE] text-[#5B2FD6]">
        <Clock className="h-8 w-8" />
      </div>
      <span className="mt-6 rounded-full bg-[#F3EFFE] px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[#5B2FD6]">
        Coming soon
      </span>
      <h1
        className="mt-4 text-3xl font-bold capitalize tracking-tight text-[#1B0A5C]"
        style={{ fontFamily: "var(--font-poppins), sans-serif" }}
      >
        {label}
      </h1>
      <p className="mt-3 text-base text-[#4A4766]">
        We&apos;re rolling out the new VivoQuest web experience in phases. This section is on the way and will be
        available shortly.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full bg-[#5B2FD6] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#4520B8]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>
        <Link
          href="/login"
          className="inline-flex items-center gap-2 rounded-full border border-[#DDD6F3] bg-white px-6 py-2.5 text-sm font-semibold text-[#2A1578] hover:bg-[#F5F2FF]"
        >
          Sign in
        </Link>
      </div>
    </main>
  );
}

export default function ComingSoonPage() {
  return (
    <div
      className="min-h-screen bg-[#FAF9FE] text-[#17143A]"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      <SiteHeader />
      <Suspense fallback={<div className="py-24 text-center text-sm text-[#6B6785]">Loading...</div>}>
        <ComingSoonContent />
      </Suspense>
      <SiteFooter />
    </div>
  );
}
