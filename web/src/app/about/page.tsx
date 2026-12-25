"use client";

import Link from "next/link";
import {
  ArrowRight,
  Building2,
  Compass,
  Eye,
  HeartPulse,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound,
  Users,
} from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { useLanguage } from "@/i18n/LanguageContext";
import { SITE_CONFIG } from "@/lib/siteConfig";

interface TeamSectionConfig {
  id: string;
  title: string;
  titleMr: string;
  subtitle: string;
  subtitleMr: string;
  icon: typeof Users;
  slots: number;
}

const TEAM_SECTIONS: TeamSectionConfig[] = [
  {
    id: "management",
    title: "Management Team",
    titleMr: "मॅनेजमेंट टीम (Management Team)",
    subtitle: "Leadership guiding clinical quality, operations, and family care standards.",
    subtitleMr: "सेवा गुणवत्ता आणि कार्यपद्धतीचे नेतृत्व करणारी टीम.",
    icon: Users,
    slots: 3,
  },
  {
    id: "doctors",
    title: "Medical Team (Doctors)",
    titleMr: "मेडिकल टीम (Doctors)",
    subtitle: "Consulting physicians and clinical heads overseeing home recovery plans.",
    subtitleMr: "घरी दिल्या जाणाऱ्या उपचारांवर देखरेख ठेवणारे तज्ज्ञ डॉक्टर्स.",
    icon: Stethoscope,
    slots: 3,
  },
  {
    id: "advisors",
    title: "Advisory Panel (Advisors)",
    titleMr: "सल्लागार समिती (Advisors)",
    subtitle: "Senior medical and healthcare advisors guiding clinical protocols.",
    subtitleMr: "वैद्यकीय मार्गदर्शक तत्त्वे ठरवणारे वरिष्ठ सल्लागार.",
    icon: ShieldCheck,
    slots: 3,
  },
  {
    id: "counselling",
    title: "Counselling Team",
    titleMr: "समुपदेशन टीम (Counselling Team)",
    subtitle: "Compassionate counsellors supporting patients and family caregivers.",
    subtitleMr: "रुग्ण आणि कुटुंबाला मानसिक आधार देणारे समुपदेशक.",
    icon: MessageCircle,
    slots: 3,
  },
  {
    id: "nursing",
    title: "Nursing & Non-Nursing Team",
    titleMr: "नर्सिंग आणि नॉन-नर्सिंग टीम",
    subtitle: "Registered nurses, physiotherapists, and trained bedside attendants.",
    subtitleMr: "प्रशिक्षित नर्स, फिजिओथेरपिस्ट आणि बेडसाईड अटेंडंट.",
    icon: HeartPulse,
    slots: 3,
  },
  {
    id: "hospitals",
    title: "Partner Hospitals & Clinics",
    titleMr: "सहभागी हॉस्पिटल्स (Types of Hospitals)",
    subtitle: "Multi-specialty, cardiac, orthopedic, and rehabilitation hospital partners.",
    subtitleMr: "मल्टी-स्पेशालिटी, कार्डियाक, ऑर्थोपेडिक आणि रिहॅब हॉस्पिटल्स.",
    icon: Building2,
    slots: 3,
  },
];

export default function AboutPage() {
  const { lang } = useLanguage();
  const isMr = lang === "mr";

  return (
    <div
      className="min-h-screen bg-[#FAF9FE] text-[#17143A]"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      <SiteHeader />

      <main>
        {/* TOP HERO */}
        <section className="border-b border-[#ECE8F8] bg-gradient-to-b from-[#F5F2FF] to-[#FAF9FE]">
          <div className="mx-auto max-w-6xl px-4 py-12 text-center sm:px-6 lg:px-8">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAE4FF] px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#4520B8]">
              <Sparkles className="h-3.5 w-3.5" />
              {isMr ? "VIVOQUEST बद्दल" : "ABOUT VIVOQUEST"}
            </span>
            <h1
              className="mt-4 text-3xl font-bold tracking-tight text-[#17143A] sm:text-4xl"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              {isMr ? "विश्वासार्ह आरोग्य सेवा, तुमच्या घरी" : "Clinical-Grade Care, Closer to Home"}
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-[#4A4766] sm:text-base">
              {isMr
                ? "आमचे ध्येय, दृष्टिकोन आणि आमच्या मागील संपूर्ण टीमची माहिती येथे लवकरच जोडली जाईल."
                : "Discover our vision, mission, and the clinical, counselling, nursing, and advisory teams behind VivoQuest."}
            </p>
          </div>
        </section>

        {/* OUR VISION & OUR MISSION (2-column cards like Portea) */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-2">
            {/* Our Vision */}
            <div className="rounded-3xl border border-[#ECE8F8] bg-white p-7 shadow-sm shadow-[#4520B8]/5 sm:p-9">
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F3EFFE] text-[#4520B8]">
                  <Eye className="h-5 w-5" />
                </div>
                <span className="rounded-full bg-[#F3EFFE] px-3 py-1 text-[11px] font-bold text-[#4520B8]">
                  {isMr ? "लवकरच येत आहे" : "Coming Soon"}
                </span>
              </div>
              <h2
                className="mt-5 text-2xl font-bold text-[#17143A]"
                style={{ fontFamily: "var(--font-poppins), sans-serif" }}
              >
                {isMr ? "आमची दृष्टी (Our Vision)" : "Our Vision"}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#6B6785]">
                {isMr
                  ? "VivoQuest चा सविस्तर व्हिजन स्टेटमेंट लवकरच येथे प्रसिद्ध केला जाईल."
                  : "Our detailed vision statement is coming soon—focused on making dependable, hospital-grade home healthcare accessible to every family."}
              </p>
            </div>

            {/* Our Mission */}
            <div className="rounded-3xl border border-[#ECE8F8] bg-white p-7 shadow-sm shadow-[#4520B8]/5 sm:p-9">
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F3EFFE] text-[#4520B8]">
                  <Compass className="h-5 w-5" />
                </div>
                <span className="rounded-full bg-[#F3EFFE] px-3 py-1 text-[11px] font-bold text-[#4520B8]">
                  {isMr ? "लवकरच येत आहे" : "Coming Soon"}
                </span>
              </div>
              <h2
                className="mt-5 text-2xl font-bold text-[#17143A]"
                style={{ fontFamily: "var(--font-poppins), sans-serif" }}
              >
                {isMr ? "आमचे ध्येय (Our Mission)" : "Our Mission"}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#6B6785]">
                {isMr
                  ? "VivoQuest चे सविस्तर मिशन स्टेटमेंट लवकरच येथे प्रसिद्ध केले जाईल."
                  : "Our detailed mission statement is coming soon—combining verified nurses, physiotherapists, counsellors, and transparent family updates."}
              </p>
            </div>
          </div>
        </section>

        {/* MEET OUR TEAM HEADER */}
        <section className="mx-auto max-w-6xl px-4 pt-4 text-center sm:px-6 lg:px-8">
          <div className="text-xs font-extrabold uppercase tracking-widest text-[#4520B8]">
            {isMr ? "VIVOQUEST मधील तज्ज्ञ" : "THE PEOPLE BEHIND VIVOQUEST"}
          </div>
          <h2
            className="mt-2 text-3xl font-bold tracking-tight text-[#17143A] sm:text-4xl"
            style={{ fontFamily: "var(--font-poppins), sans-serif" }}
          >
            {isMr ? "आमची टीम (Meet Our Team)" : "Meet Our Team"}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-[#6B6785]">
            {isMr
              ? "सर्व विभागातील सदस्यांचे फोटो आणि माहिती लवकरच येथे जोडली जाईल."
              : "Team member photos, credentials, and bios across every department are coming soon."}
          </p>
        </section>

        {/* BLANK COMING SOON TEAM SECTIONS */}
        <div className="mx-auto max-w-6xl space-y-12 px-4 py-12 sm:px-6 lg:px-8">
          {TEAM_SECTIONS.map((section) => {
            const Icon = section.icon;
            return (
              <section key={section.id}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE8F8] pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3EFFE] text-[#4520B8]">
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <div>
                      <h3
                        className="text-xl font-bold text-[#17143A]"
                        style={{ fontFamily: "var(--font-poppins), sans-serif" }}
                      >
                        {isMr ? section.titleMr : section.title}
                      </h3>
                      <p className="text-xs text-[#6B6785]">
                        {isMr ? section.subtitleMr : section.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-[#F3EFFE] px-3 py-1 text-[11px] font-bold text-[#4520B8]">
                    {isMr ? "लवकरच येत आहे" : "Coming Soon"}
                  </span>
                </div>

                {/* 3 Blank Coming Soon Portrait Cards */}
                <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: section.slots }).map((_, idx) => (
                    <div
                      key={`${section.id}-${idx}`}
                      className="overflow-hidden rounded-3xl border border-dashed border-[#D9D2EE] bg-white p-4 shadow-2xs"
                    >
                      {/* Blank Photo Placeholder */}
                      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-2xl bg-gradient-to-b from-[#FAF9FE] to-[#F3EFFE] text-[#9E95C2]">
                        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white shadow-xs">
                          <UserRound className="h-8 w-8 text-[#B9B0DC]" />
                        </div>
                        <span className="mt-3 text-xs font-bold uppercase tracking-wider text-[#6B6785]">
                          {isMr ? "फोटो लवकरच येईल" : "Photo Coming Soon"}
                        </span>
                      </div>

                      {/* Blank Name / Role / About Placeholder */}
                      <div className="mt-4 space-y-2 px-1">
                        <div className="text-sm font-extrabold text-[#17143A]">
                          {isMr ? "नाव व पद — लवकरच येत आहे" : "Profile Coming Soon"}
                        </div>
                        <div className="text-xs font-semibold uppercase tracking-wide text-[#4520B8]">
                          {isMr ? section.titleMr : section.title}
                        </div>
                        <p className="text-xs leading-relaxed text-[#6B6785]">
                          {isMr
                            ? "सविस्तर माहिती आणि अनुभव लवकरच येथे जोडले जातील."
                            : "About & clinical credentials will be added here soon."}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        {/* EMERGENCY & CARE CTA */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl bg-gradient-to-br from-[#3A1A9C] to-[#5B2FD8] p-8 text-white shadow-lg shadow-[#4520B8]/20 md:flex-row md:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF3F2] px-3 py-1 text-[11px] font-extrabold text-[#B42318]">
                <Phone className="h-3.5 w-3.5" />
                {isMr ? "इमर्जन्सी हेल्पलाइन:" : "Emergency Helpline:"} {SITE_CONFIG.EMERGENCY_PHONE}
              </span>
              <h2
                className="mt-3 text-2xl font-bold sm:text-3xl"
                style={{ fontFamily: "var(--font-poppins), sans-serif" }}
              >
                {isMr ? "घरी केअर सेवेची गरज आहे का?" : "Need trusted home healthcare today?"}
              </h2>
              <p className="mt-2 max-w-xl text-sm text-[#E7DFFF]">
                {isMr
                  ? `तातडीच्या मदतीसाठी ${SITE_CONFIG.EMERGENCY_PHONE} वर कॉल करा किंवा आमच्या ७ होम केअर सेवांमधून निवडा.`
                  : `Call our emergency desk at ${SITE_CONFIG.EMERGENCY_PHONE} or explore our 7 Care at Home services.`}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/#homecare-services"
                className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-extrabold text-[#3A1A9C] shadow-xs transition hover:bg-[#F3EFFE]"
              >
                {isMr ? "सेवा पहा" : "Explore Services"}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/safety"
                className="inline-flex items-center gap-2 rounded-full border border-white/40 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                {isMr ? "सुरक्षा आणि विश्वास" : "Safety & trust"}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
