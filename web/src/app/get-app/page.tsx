"use client";

import Link from "next/link";
import { ArrowLeft, Smartphone } from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { AppStoreButtons } from "@/components/AppStoreButtons";
import { useLanguage } from "@/i18n/LanguageContext";

export default function GetAppPage() {
  const { lang } = useLanguage();
  const isMr = lang === "mr";

  return (
    <div
      className="min-h-screen bg-[#F7F5FF] text-[#17143A]"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      <SiteHeader />

      <main className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-[#4520B8] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          {isMr ? "मुख्यपृष्ठावर परत जा" : "Back to home"}
        </Link>

        <div className="mt-6 rounded-[24px] border border-[#E8E3F7] bg-white p-8 shadow-lg shadow-[#3A1A9C]/5 sm:p-10">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EAE4FF] text-[#4520B8]">
            <Smartphone className="h-6 w-6" />
          </div>

          <h1
            className="mt-5 text-2xl font-extrabold tracking-tight text-[#17143A] sm:text-3xl"
            style={{ fontFamily: "var(--font-poppins), sans-serif" }}
          >
            {isMr ? "VivoQuest मोबाईल अ‍ॅप डाउनलोड करा" : "Get the VivoQuest Mobile App"}
          </h1>

          <p className="mt-3 text-base leading-relaxed text-[#4B5565]">
            {isMr
              ? "नर्सिंग स्टाफ, केअरगिव्हर, रुग्ण आणि कुटुंबातील सदस्यांसाठी सर्व भेटी, औषधे, ऑर्डर्स आणि काळजी अपडेट्स VivoQuest अ‍ॅपमध्ये उपलब्ध आहेत."
              : "For nursing staff, non-nursing staff, patients, and family members — manage home visits, medicines, store orders, and care updates in the VivoQuest app."}
          </p>

          <div className="mt-7">
            <AppStoreButtons />
          </div>

          <div className="mt-8 rounded-[18px] bg-[#EAE4FF] px-5 py-4 text-sm text-[#3A1A9C]">
            <span className="font-bold">
              {isMr ? "तुम्ही डॉक्टर किंवा अ‍ॅडमिन आहात का?" : "Are you a doctor or administrator?"}
            </span>{" "}
            <Link href="/login" className="font-extrabold underline hover:text-[#1B0A5C]">
              {isMr ? "वेब पोर्टलवर साइन इन करा →" : "Sign in to the Clinical Portal →"}
            </Link>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
