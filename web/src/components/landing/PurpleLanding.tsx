"use client";

import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Check,
  ChevronRight,
  ClipboardCheck,
  HeartPulse,
  Home,
  Lock,
  Microscope,
  Package,
  ShieldCheck,
  Stethoscope,
  Syringe,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { SiteHeader } from "./SiteHeader";
import { SiteFooter } from "./SiteFooter";
import { LockedHero } from "./LockedHero";
import { StoreMarketplaceSection } from "./StoreMarketplaceSection";

const ROLE_ICONS = [HeartPulse, Users, Activity, Stethoscope, ClipboardCheck];

const HOMECARE_SERVICES = [
  { label: "Lab Tests", icon: Microscope, href: "/coming-soon?page=lab-tests" },
  { label: "Full Body Packages", icon: Package, href: "/coming-soon?page=full-body-packages" },
  { label: "Physiotherapy", icon: Activity, href: "/coming-soon?page=physiotherapy" },
  { label: "Critical Care & ICU Services", icon: HeartPulse, href: "/services/long-term-care" },
  { label: "Nursing Care", icon: UserPlus, href: "/services/home-visit" },
  { label: "Healthcare Attendants", icon: Users, href: "/services/long-term-care" },
  { label: "Nursing Procedure", icon: Syringe, href: "/services/home-visit" },
  { label: "Doctor Visit", icon: Home, href: "/services/hospital-discharge" },
];

export function PurpleLanding() {
  const { lang, t } = useLanguage();
  const isMr = lang === "mr";

  const scrollToWorkspaces = () => {
    const el = document.getElementById("workspaces");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div
      className="min-h-screen bg-[#FAF9FE] text-[#17143A]"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      <SiteHeader />

      <LockedHero onExploreWorkspaces={scrollToWorkspaces} />

      {/* QUICK ACTION 4-CARD STRIP (below hero) */}
      <section className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 lg:px-8">
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: isMr ? "होम व्हिजिट बुक करा" : "Book a home visit",
              sub: isMr ? "नर्स तुमच्या घरी" : "Nurse at your door",
              href: "/services/home-visit",
            },
            {
              title: isMr ? "स्टोअरमधून ऑर्डर करा" : "Order from the store",
              sub: isMr ? "ब्राउझ करण्यासाठी लॉगिन नको" : "No login to browse",
              href: "/store",
            },
            {
              title: isMr ? "प्रिस्क्रिप्शन अपलोड" : "Upload prescription",
              sub: isMr ? "बाकी सर्व आम्ही पाहतो" : "We arrange the rest",
              href: "/coming-soon?page=upload-prescription",
            },
            {
              title: isMr ? "घरबसल्या लॅब टेस्ट" : "Lab tests at home",
              sub: isMr ? "अ‍ॅपमध्ये रिपोर्ट पहा" : "Report in the app",
              href: "/coming-soon?page=lab-report",
            },
          ].map((card) => (
            <Link
              key={card.href}
              href={card.href}
              className="group flex items-center justify-between rounded-2xl border border-[#ECE8F8] bg-white px-5 py-4 shadow-xs transition hover:-translate-y-0.5 hover:border-[#C9B8FF] hover:shadow-md hover:shadow-[#5B2FD6]/10"
            >
              <div>
                <div className="text-sm font-bold text-[#17143A] group-hover:text-[#3A1A9C]">
                  {card.title}
                </div>
                <div className="mt-0.5 text-xs text-[#6B6785]">{card.sub}</div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#6B6785] transition group-hover:translate-x-0.5 group-hover:text-[#3A1A9C]" />
            </Link>
          ))}
        </div>
      </section>

      {/* VIVOQUEST HOMECARE SERVICES 8-ICON STRIP */}
      <section id="homecare-services" className="scroll-mt-32 mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8">
        <h2
          className="text-center text-2xl font-bold tracking-tight text-[#17143A] sm:text-3xl"
          style={{ fontFamily: "var(--font-poppins), sans-serif" }}
        >
          VivoQuest Homecare Services
        </h2>

        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-8">
          {HOMECARE_SERVICES.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                className="group flex flex-col items-center justify-center rounded-2xl border border-[#ECE8F8] bg-white px-3 py-5 text-center shadow-xs transition hover:-translate-y-0.5 hover:border-[#C9B8FF] hover:shadow-md hover:shadow-[#5B2FD6]/10"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F8F5FF] text-[#5B2FD6] transition group-hover:bg-[#5B2FD6] group-hover:text-white">
                  <Icon className="h-6 w-6 stroke-[1.6]" />
                </div>
                <span className="mt-3 text-xs font-medium leading-snug text-[#4A4766] group-hover:text-[#1B0A5C]">
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* PROMO BANNERS (below Homecare Services icon strip) */}
      <section id="promo-banners" className="scroll-mt-32 mx-auto max-w-5xl px-4 pb-16 sm:px-6 lg:px-8">
        {/* Carousel indicator dots */}
        <div className="mb-5 flex items-center justify-center gap-1.5" aria-hidden="true">
          <span className="h-1 w-6 rounded-full bg-[#3A1A9C]" />
          <span className="h-1 w-3 rounded-full bg-[#DDD6F3]" />
          <span className="h-1 w-3 rounded-full bg-[#DDD6F3]" />
          <span className="h-1 w-3 rounded-full bg-[#DDD6F3]" />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {/* Sleep Study Banner */}
          <Link
            href="/coming-soon?page=sleep-study"
            className="group relative flex min-h-[168px] overflow-hidden rounded-2xl bg-gradient-to-r from-[#0A1F7A] via-[#172B8A] to-[#2B3E9E] text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg"
          >
            <div className="relative z-10 flex w-full flex-col items-center justify-center px-6 py-7 text-center sm:w-[62%]">
              <div className="text-2xl font-extrabold tracking-tight">15% OFF</div>
              <div className="mt-0.5 text-xs font-medium text-white/85">on</div>
              <div className="mt-1 text-base font-bold leading-snug">Sleep Study at Home</div>
              <span className="mt-3 inline-flex rounded-lg border border-white/50 px-4 py-1.5 text-xs font-semibold text-white transition group-hover:bg-white group-hover:text-[#0A1F7A]">
                Know More
              </span>
            </div>
            <img
              src="/landing/photo-2.png"
              alt="Sleep Study at Home"
              className="hidden h-full w-[38%] object-cover object-top opacity-90 sm:block"
            />
          </Link>

          {/* Physiotherapy Banner */}
          <Link
            href="/coming-soon?page=physiotherapy"
            className="group relative flex min-h-[168px] overflow-hidden rounded-2xl border border-[#E5E2DC] bg-[#EAE7E2] text-[#17143A] shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg"
          >
            <div className="relative z-10 flex w-full flex-col items-center justify-center px-6 py-7 text-center sm:w-[62%]">
              <div className="text-2xl font-extrabold tracking-tight text-[#17143A]">20% OFF</div>
              <div className="mt-0.5 text-xs font-medium text-[#4A4766]">on</div>
              <div className="mt-1 text-base font-bold leading-snug text-[#17143A]">
                Physiotherapy Sessions at Home
              </div>
              <span className="mt-3 inline-flex rounded-lg border border-[#17143A]/40 px-4 py-1.5 text-xs font-semibold text-[#17143A] transition group-hover:bg-[#17143A] group-hover:text-white">
                Know More
              </span>
            </div>
            <img
              src="/landing/photo-1.png"
              alt="Physiotherapy Sessions at Home"
              className="hidden h-full w-[38%] object-cover object-top opacity-90 sm:block"
            />
          </Link>
        </div>
      </section>

      {/* VIVOQUEST MEDICAL STORE & MARKETPLACE */}
      <StoreMarketplaceSection />

      {/* THE PLATFORM — Everyone stays in the loop */}
      <section id="platform" className="scroll-mt-32 border-t border-[#ECE8F8] bg-[#F8F6FF] py-16 lg:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#5B2FD6]">THE PLATFORM</span>
          <h2
            className="mt-2 text-2xl font-bold tracking-tight text-[#17143A] sm:text-3xl"
            style={{ fontFamily: "var(--font-poppins), sans-serif" }}
          >
            Everyone stays in the loop
          </h2>
          <p className="mt-2 text-sm text-[#4A4766]">Three principles that shape every screen of VivoQuest.</p>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {[
              {
                num: "01",
                title: "Care that comes to your door",
                desc: "Nurses and caregivers visit at home, so recovery happens where you feel most comfortable.",
                icon: Home,
              },
              {
                num: "02",
                title: "Everyone stays in the loop",
                desc: "Family members see visits, medicines and updates. Only what the patient has agreed to share.",
                icon: Users,
              },
              {
                num: "03",
                title: "Safe, clinician-led care",
                desc: "Your care plan is set by qualified clinicians. VivoQuest helps you follow it and never diagnoses.",
                icon: ShieldCheck,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.num}
                  className="relative rounded-2xl border border-[#ECE8F8] bg-white p-6 shadow-sm"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#6D42E8] to-[#4520B8] text-white shadow-sm">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="text-3xl font-extrabold text-[#ECE8F8]">{item.num}</span>
                  </div>
                  <h3 className="mt-5 text-base font-bold text-[#17143A]">{item.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#4A4766]">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* WORKSPACES — Built for the whole care circle (dark purple band) */}
      <section id="workspaces" className="scroll-mt-24 bg-[#180E3E] py-16 text-white lg:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#A78BFF]">WORKSPACES</span>
          <h2
            className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl"
            style={{ fontFamily: "var(--font-poppins), sans-serif" }}
          >
            Built for the whole care circle
          </h2>
          <p className="mt-2 text-sm text-[#C9BEEB]">
            Choose your role to see the workspace made for your part in the care.
          </p>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              {
                role: "Patient or Family",
                desc: "See visits, medicines and care updates",
                icon: HeartPulse,
                href: "/get-app",
              },
              {
                role: "Nurse",
                desc: "Manage visits and document care in the field",
                icon: Activity,
                href: "/get-app",
              },
              {
                role: "Caregiver",
                desc: "Follow daily tasks and share concerns",
                icon: Users,
                href: "/get-app",
              },
              {
                role: "Clinician",
                desc: "Review care plans and manage escalations",
                icon: ShieldCheck,
                href: "/login",
              },
              {
                role: "Administrator",
                desc: "Oversee users, operations and platform settings",
                icon: ClipboardCheck,
                href: "/login",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.role}
                  href={item.href}
                  className="group flex flex-col rounded-2xl border border-white/10 bg-[#231754]/90 p-5 transition hover:-translate-y-1 hover:border-[#8B6BFF] hover:bg-[#2C1D69] hover:shadow-xl hover:shadow-[#5B2FD6]/25"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#7B4DFF] to-[#5B2FD6] text-white shadow-sm">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-sm font-bold text-white">{item.role}</h3>
                  <p className="mt-1.5 flex-1 text-xs leading-relaxed text-[#C9BEEB]">{item.desc}</p>
                  <span className="mt-5 inline-flex items-center gap-1 text-xs font-semibold text-white group-hover:text-[#C9B8FF]">
                    Open workspace
                    <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* BOTTOM CTA BANNER */}
      <section className="bg-[#FAF9FE] px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl rounded-3xl bg-gradient-to-r from-[#2A1578] via-[#4520B8] to-[#3A1A9C] px-6 py-10 text-center shadow-xl sm:px-12">
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/get-app"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-7 py-3 text-sm font-bold text-[#3A1A9C] shadow-md transition hover:bg-[#F5F2FF]"
            >
              Get started
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/get-app"
              className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-7 py-3 text-sm font-semibold text-white transition hover:bg-white/20"
            >
              I already have an account
            </Link>
          </div>
        </div>
      </section>

      {/* SAFETY & TRUST */}
      <section id="safety-trust" className="scroll-mt-32 mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="rounded-3xl bg-gradient-to-br from-[#2A1578] to-[#1B0A5C] p-8 text-white shadow-xl sm:p-12">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-5">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-[#C9B8FF]">
                <ShieldCheck className="h-4 w-4 text-[#58E0A6]" />
                {t.safety.eyebrow}
              </span>
              <h2
                className="mt-3 text-2xl font-bold leading-snug text-white sm:text-3xl"
                style={{ fontFamily: "var(--font-poppins), sans-serif" }}
              >
                {t.safety.title}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#DDD5FF] sm:text-base">{t.safety.subtitle}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/safety"
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-[#1B0A5C] transition hover:bg-[#F3EFFE]"
                >
                  {t.safety.cta}
                </Link>
                <Link
                  href="/safety#report-concern"
                  className="inline-flex items-center gap-2 rounded-full border border-white/30 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  {t.safety.reportCta}
                </Link>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 lg:col-span-7">
              {t.safety.pillars.map((pillar) => (
                <div
                  key={pillar.title}
                  className="rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur-sm"
                >
                  <UserCheck className="h-5 w-5 text-[#58E0A6]" />
                  <h3 className="mt-3 text-sm font-bold text-white">{pillar.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#E0D7FF]">{pillar.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
