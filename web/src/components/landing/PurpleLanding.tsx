"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Box,
  Check,
  ChevronRight,
  ClipboardCheck,
  Droplets,
  Heart,
  HeartPulse,
  Home,
  Lock,
  MessageCircle,
  PlusCircle,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  Users,
} from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { SiteHeader } from "./SiteHeader";
import { SiteFooter } from "./SiteFooter";
import { LockedHero } from "./LockedHero";
import { ServiceBookingModal } from "./ServiceBookingModal";
import { ACTIVE_HOMECARE_SERVICES } from "@/lib/servicesCatalog";

const ROLE_ICONS = [HeartPulse, Users, Activity, Stethoscope, ClipboardCheck];

const SERVICE_ICONS: Record<string, typeof Heart> = {
  "elder-care": Heart,
  "nursing-care": PlusCircle,
  physiotherapy: Activity,
  "diabetes-care": Droplets,
  "trained-attendants": Users,
  "medical-equipment": Box,
  counselling: MessageCircle,
};

export function PurpleLanding() {
  const { lang, t } = useLanguage();
  const isMr = lang === "mr";
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingSlug, setBookingSlug] = useState("elder-care");
  const [nursingChoice, setNursingChoice] = useState<"Nursing" | "Non-nursing">("Nursing");

  const openBooking = (slug: string) => {
    setBookingSlug(slug);
    setBookingOpen(true);
  };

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
              href: "/upload-prescription",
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

      {/* CARE AT HOME SERVICES (7 active services + Talk to us) */}
      <section id="homecare-services" className="scroll-mt-32 mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="text-center">
          <div className="text-xs font-extrabold uppercase tracking-widest text-[#4520B8]">
            {isMr ? "घरीच आरोग्य सेवा · विश्वासार्ह मदत" : "CARE AT HOME · TRUSTED CLINICAL SUPPORT"}
          </div>
          <h2
            className="mt-1.5 text-2xl font-bold tracking-tight text-[#17143A] sm:text-3xl"
            style={{ fontFamily: "var(--font-poppins), sans-serif" }}
          >
            {isMr ? "तज्ज्ञ आरोग्य सेवा, आता तुमच्या घरी" : "Trusted Clinical Care, Delivered at Home"}
          </h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-[#4A4766]">
            {isMr
              ? "पडताळलेले नर्स, फिजिओथेरपिस्ट आणि प्रशिक्षित सेवक तुमच्या घरी सेवा देतात—प्रत्येक भेटीच्या डिजिटल अपडेटसह."
              : "Background-verified nurses, physiotherapists, and trained attendants visit your home—with clear digital updates for your family."}
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {ACTIVE_HOMECARE_SERVICES.map((svc) => {
            const Icon = SERVICE_ICONS[svc.slug] || Heart;
            const highlights = (isMr ? svc.includedMr : svc.included).slice(0, 2);
            return (
              <div
                key={svc.slug}
                className="group flex flex-col justify-between overflow-hidden rounded-3xl border border-[#ECE8F8] bg-white shadow-sm shadow-[#4520B8]/5 motion-safe:transition motion-safe:hover:-translate-y-1 hover:border-[#C9B8FF] hover:shadow-xl hover:shadow-[#4520B8]/10"
              >
                <div>
                  {/* Full 4:3 image container so faces & scene are never awkwardly cropped */}
                  <Link
                    href={`/services/${svc.slug}`}
                    className="relative block aspect-[4/3] w-full overflow-hidden bg-[#F3EFFE]"
                  >
                    <img
                      src={svc.image}
                      alt={isMr ? svc.titleMr : svc.title}
                      className="h-full w-full object-cover object-center transition duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#17143A]/55 via-[#17143A]/10 to-transparent" />

                    {/* Frosted glass category pill */}
                    <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-[#17143A] shadow-sm backdrop-blur-md">
                      <Icon className="h-3.5 w-3.5 text-[#4520B8]" />
                      <span>{isMr ? svc.cardTagMr : svc.cardTag}</span>
                    </div>
                  </Link>

                  <div className="p-5 pb-0">
                    <h3
                      className="text-lg font-semibold tracking-tight text-[#17143A]"
                      style={{ fontFamily: "var(--font-poppins), sans-serif" }}
                    >
                      {isMr ? svc.titleMr : svc.title}
                    </h3>
                    <p className="mt-1.5 text-[13px] font-normal leading-relaxed text-[#524E6E]">
                      {isMr ? svc.shortDescMr : svc.shortDesc}
                    </p>

                    {/* 2 concise value highlights so every card feels rich & complete */}
                    <ul className="mt-3.5 space-y-1.5 border-t border-[#F3EFFE] pt-3">
                      {highlights.map((pt) => (
                        <li key={pt} className="flex items-start gap-2 text-xs text-[#344054]">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#18845B]" />
                          <span className="line-clamp-1">{pt}</span>
                        </li>
                      ))}
                    </ul>

                    {svc.hasSubOption && (
                      <div className="mt-3.5 flex items-center gap-2">
                        {(["Nursing", "Non-nursing"] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setNursingChoice(opt)}
                            className={`rounded-full px-3.5 py-1 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#4520B8] ${
                              nursingChoice === opt
                                ? "bg-[#4520B8] text-white shadow-xs"
                                : "bg-[#F3EFFE] text-[#3A1A9C] hover:bg-[#EAE4FF]"
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {svc.slug === "medical-equipment" ? (
                  <div className="mt-5 p-5 pt-0">
                    <Link
                      href="/store"
                      className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#4520B8] text-xs font-semibold text-white shadow-xs shadow-[#4520B8]/20 transition hover:bg-[#3A1A9C] focus:outline-none focus:ring-2 focus:ring-[#4520B8]"
                    >
                      {isMr ? "मेडिकल स्टोअर पहा" : "Go to Store"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                ) : (
                  <div className="mt-5 grid grid-cols-2 gap-2.5 p-5 pt-0">
                    <Link
                      href={`/services/${svc.slug}`}
                      className="flex h-10 items-center justify-center rounded-xl bg-[#F3EFFE] text-xs font-semibold text-[#3A1A9C] transition hover:bg-[#EAE4FF] focus:outline-none focus:ring-2 focus:ring-[#4520B8]"
                    >
                      {isMr ? "अधिक माहिती" : "Learn more"}
                    </Link>
                    <button
                      type="button"
                      onClick={() => openBooking(svc.slug)}
                      className="flex h-10 items-center justify-center rounded-xl bg-[#4520B8] text-xs font-semibold text-white shadow-xs shadow-[#4520B8]/20 transition hover:bg-[#3A1A9C] focus:outline-none focus:ring-2 focus:ring-[#4520B8]"
                    >
                      {isMr ? "बुक करा" : "Book now"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {/* Talk to us card spanning 2 columns on desktop */}
          <div className="relative flex flex-col justify-between overflow-hidden rounded-3xl bg-gradient-to-br from-[#3A1A9C] via-[#4520B8] to-[#5B2FD8] p-7 text-white shadow-lg shadow-[#4520B8]/20 md:col-span-2">
            <div>
              <span className="inline-flex rounded-full bg-white/15 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white backdrop-blur-xs">
                {isMr ? "वैयक्तिक सल्ला" : "Personalized Care Guidance"}
              </span>
              <h3
                className="mt-4 text-2xl font-semibold tracking-tight"
                style={{ fontFamily: "var(--font-poppins), sans-serif" }}
              >
                {isMr ? "कोणती सेवा निवडावी हे समजत नाही का?" : "Not sure which care plan fits your family?"}
              </h3>
              <p className="mt-2.5 max-w-xl text-sm font-normal leading-relaxed text-[#E7DFFF]">
                {isMr
                  ? "रुग्णाची स्थिती आम्हाला सांगा—आमची क्लिनिकल केअर टीम तुम्हाला कॉल करून योग्य सेवा, कालावधी आणि वेळापत्रक सुचवेल."
                  : "Tell us what your loved one needs and our clinical care team will call you back to recommend the right support, duration, and schedule."}
              </p>

              <div className="mt-5 grid gap-2.5 sm:grid-cols-2 max-w-xl">
                {[
                  isMr ? "तज्ज्ञ केअर कोऑर्डिनेटरचा मोफत कॉल" : "Free clinical care coordinator callback",
                  isMr ? "मराठी, हिंदी आणि इंग्रजीमध्ये सेवा" : "Caregivers matched to your language",
                  isMr ? "गरजेनुसार ४, १२ किंवा २४ तास पर्याय" : "Flexible single-visit, 12-hr & 24-hr shifts",
                  isMr ? "प्रत्येक भेटीचे डिजिटल अपडेट्स" : "Digital visit updates for family peace of mind",
                ].map((pt) => (
                  <div key={pt} className="flex items-center gap-2 text-xs text-[#F3EFFE]">
                    <Check className="h-4 w-4 shrink-0 text-[#86EFAC]" />
                    <span>{pt}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-6">
              <button
                type="button"
                onClick={() => openBooking("elder-care")}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white px-6 text-xs font-bold text-[#3A1A9C] shadow-sm transition hover:bg-[#F3EFFE] focus:outline-none focus:ring-2 focus:ring-white"
              >
                {isMr ? "आमच्याशी बोला" : "Talk to our care team"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <ServiceBookingModal
        open={bookingOpen}
        initialServiceSlug={bookingSlug}
        initialSubOption={nursingChoice}
        sourcePage="/"
        onClose={() => setBookingOpen(false)}
      />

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
          {/* Counselling Banner */}
          <Link
            href="/services/counselling"
            className="group relative flex min-h-[168px] overflow-hidden rounded-2xl bg-gradient-to-r from-[#0A1F7A] via-[#172B8A] to-[#2B3E9E] text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg"
          >
            <div className="relative z-10 flex w-full flex-col items-center justify-center px-6 py-7 text-center sm:w-[62%]">
              <div className="text-2xl font-extrabold tracking-tight">15% OFF</div>
              <div className="mt-0.5 text-xs font-medium text-white/85">on</div>
              <div className="mt-1 text-base font-bold leading-snug">Counselling at Home</div>
              <span className="mt-3 inline-flex rounded-lg border border-white/50 px-4 py-1.5 text-xs font-semibold text-white transition group-hover:bg-white group-hover:text-[#0A1F7A]">
                Know More
              </span>
            </div>
            <img
              src="/images/services/counselling.jpg"
              alt="Counselling at Home"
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
