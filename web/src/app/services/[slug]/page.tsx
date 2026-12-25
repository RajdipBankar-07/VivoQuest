"use client";

import { useState } from "react";
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  HeartPulse,
  HelpCircle,
  Home,
  ShieldCheck,
  Sparkles,
  Star,
} from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { ServiceBookingModal } from "@/components/landing/ServiceBookingModal";
import { ACTIVE_HOMECARE_SERVICES, getServiceBySlug } from "@/lib/servicesCatalog";
import { useLanguage } from "@/i18n/LanguageContext";

const BENEFIT_ICONS = [CalendarCheck, HeartPulse, Home];

export default function ServiceSlugDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const service = getServiceBySlug(slug);
  const { lang } = useLanguage();
  const isMr = lang === "mr";

  const [bookingOpen, setBookingOpen] = useState(false);
  const [subOption, setSubOption] = useState<"Nursing" | "Non-nursing">("Nursing");

  if (!service) {
    notFound();
  }

  const title = isMr ? service.titleMr : service.title;
  const heroEyebrow = isMr ? service.heroEyebrowMr : service.heroEyebrow;
  const heroHeadline = isMr ? service.heroHeadlineMr : service.heroHeadline;
  const heroSummary = isMr ? service.heroSummaryMr : service.heroSummary;
  const whatItIs = isMr ? service.whatItIsMr : service.whatItIs;
  const whoItIsFor = isMr ? service.whoItIsForMr : service.whoItIsFor;
  const included = isMr ? service.includedMr : service.included;

  const otherServices = ACTIVE_HOMECARE_SERVICES.filter((s) => s.slug !== service.slug).slice(0, 3);

  return (
    <div
      className="min-h-screen bg-[#FAF9FE] text-[#17143A]"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      <SiteHeader />

      <main>
        {/* HERO SECTION */}
        <section className="border-b border-[#ECE8F8] bg-gradient-to-b from-[#F5F2FF] to-[#FAF9FE]">
          <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
            {/* Breadcrumb */}
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#6B6785]">
              <Link href="/" className="hover:text-[#4520B8]">
                {isMr ? "होम" : "Home"}
              </Link>
              <ChevronRight className="h-3.5 w-3.5" />
              <Link href="/#homecare-services" className="hover:text-[#4520B8]">
                {isMr ? "सेवा" : "Services"}
              </Link>
              <ChevronRight className="h-3.5 w-3.5" />
              <span className="text-[#4520B8]">{title}</span>
            </nav>

            <div className="mt-6 grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
              <div className="lg:col-span-6">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAE4FF] px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#4520B8]">
                  <Sparkles className="h-3.5 w-3.5" />
                  {heroEyebrow}
                </span>

                <h1
                  className="mt-4 text-3xl font-bold tracking-tight text-[#17143A] sm:text-4xl lg:text-[2.6rem] lg:leading-[1.15]"
                  style={{ fontFamily: "var(--font-poppins), sans-serif" }}
                >
                  {heroHeadline}
                </h1>

                <p className="mt-4 text-base leading-relaxed text-[#4A4766]">{heroSummary}</p>

                {service.hasSubOption && (
                  <div className="mt-5 flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-bold text-[#17143A]">
                      {isMr ? "प्रकार निवडा:" : "Choose care tier:"}
                    </span>
                    {(["Nursing", "Non-nursing"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setSubOption(opt)}
                        className={`rounded-full px-4 py-1.5 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#4520B8] ${
                          subOption === opt
                            ? "bg-[#4520B8] text-white shadow-xs"
                            : "border border-[#D9D2EE] bg-white text-[#3A1A9C] hover:bg-[#F3EFFE]"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setBookingOpen(true)}
                    className="inline-flex items-center gap-2 rounded-full bg-[#4520B8] px-7 py-3.5 text-sm font-bold text-white shadow-md shadow-[#4520B8]/25 transition hover:bg-[#3A1A9C] focus:outline-none focus:ring-2 focus:ring-[#4520B8]"
                  >
                    <CalendarCheck className="h-4 w-4" />
                    {isMr ? "अपॉइंटमेंट बुक करा" : "Book Appointment"}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <Link
                    href="/safety"
                    className="inline-flex items-center gap-2 rounded-full border border-[#D9D2EE] bg-white px-5 py-3.5 text-sm font-semibold text-[#3A1A9C] transition hover:bg-[#F3EFFE]"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {isMr ? "सुरक्षा आणि विश्वास" : "Safety & trust"}
                  </Link>
                </div>
              </div>

              {/* Hero Image + Floating Trust Pills */}
              <div className="lg:col-span-6">
                <div className="relative overflow-hidden rounded-3xl border border-[#E8E3F7] bg-white shadow-xl shadow-[#1B0A5C]/10">
                  <img
                    src={service.image}
                    alt={heroHeadline}
                    className="h-[280px] w-full object-cover object-top sm:h-[380px]"
                  />
                  <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-2.5 bg-gradient-to-t from-[#17143A]/70 via-[#17143A]/25 to-transparent p-4 sm:p-5">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-bold text-[#17143A] shadow-sm backdrop-blur-xs">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      <span>{isMr ? "४.८ कुटुंब रेटिंग" : "4.8 Family Rating"}</span>
                    </div>
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-bold text-[#17143A] shadow-sm backdrop-blur-xs">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#18845B]" />
                      <span>{isMr ? "पडताळलेले तज्ज्ञ" : "Background-verified professionals"}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3 KEY BENEFIT CARDS */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid gap-5 md:grid-cols-3">
            {service.keyBenefits.map((benefit, idx) => {
              const Icon = BENEFIT_ICONS[idx % BENEFIT_ICONS.length];
              return (
                <div
                  key={benefit.title}
                  className="rounded-3xl border border-[#ECE8F8] bg-white p-6 text-center shadow-sm shadow-[#4520B8]/5 transition hover:-translate-y-0.5 hover:border-[#C9B8FF] hover:shadow-md"
                >
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3EFFE] text-[#4520B8]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 text-base font-extrabold text-[#17143A]">
                    {isMr ? benefit.titleMr : benefit.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#4A4766]">
                    {isMr ? benefit.descMr : benefit.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* WHAT IT IS + REAL-LIFE CARE SCENARIOS */}
        <section className="mx-auto max-w-6xl px-4 pb-12 sm:px-6 lg:px-8">
          <div className="rounded-3xl border border-[#ECE8F8] bg-white p-6 shadow-sm sm:p-10">
            <div className="max-w-3xl">
              <div className="text-xs font-extrabold uppercase tracking-widest text-[#4520B8]">
                {isMr ? "सविस्तर माहिती" : "ABOUT THIS SERVICE"}
              </div>
              <h2
                className="mt-1.5 text-2xl font-bold text-[#17143A] sm:text-3xl"
                style={{ fontFamily: "var(--font-poppins), sans-serif" }}
              >
                {isMr ? `${title} म्हणजे काय आणि कशी मिळते?` : `What is ${service.title} & how we provide it`}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#4A4766] sm:text-base">{whatItIs}</p>
            </div>

            <div className="mt-8">
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#4520B8]">
                {isMr ? "कुटुंबे ही सेवा केव्हा निवडतात (Scenarios)" : "Common Care Scenarios"}
              </h3>
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                {service.scenarios.map((sc) => (
                  <div
                    key={sc.title}
                    className="flex flex-col justify-between rounded-2xl border border-[#ECE8F8] bg-[#FAF9FE] p-5"
                  >
                    <div>
                      <span className="inline-flex rounded-full bg-[#EAE4FF] px-3 py-1 text-[11px] font-bold text-[#4520B8]">
                        {isMr ? sc.tagMr : sc.tag}
                      </span>
                      <h4 className="mt-3 text-sm font-extrabold text-[#17143A]">
                        {isMr ? sc.titleMr : sc.title}
                      </h4>
                      <p className="mt-2 text-xs leading-relaxed text-[#4A4766]">
                        {isMr ? sc.descMr : sc.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS — CARE DELIVERY FLOW */}
        <section className="mx-auto max-w-6xl px-4 pb-12 sm:px-6 lg:px-8">
          <div className="text-center">
            <div className="text-xs font-extrabold uppercase tracking-widest text-[#4520B8]">
              {isMr ? "कार्यपद्धती" : "CARE DELIVERY FLOW"}
            </div>
            <h2
              className="mt-1.5 text-2xl font-bold text-[#17143A] sm:text-3xl"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              {isMr ? "तुमच्या घरी सेवा कशी सुरू होते" : "How VivoQuest delivers care in 4 steps"}
            </h2>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {service.careFlow.map((item) => (
              <div
                key={item.step}
                className="relative rounded-3xl border border-[#ECE8F8] bg-white p-6 shadow-sm shadow-[#4520B8]/5"
              >
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#4520B8] text-sm font-extrabold text-white">
                  {item.step}
                </div>
                <h3 className="mt-4 text-base font-extrabold text-[#17143A]">
                  {isMr ? item.titleMr : item.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#4A4766]">
                  {isMr ? item.descMr : item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* WHO IT IS FOR + WHAT IS INCLUDED */}
        <section className="mx-auto max-w-6xl px-4 pb-12 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-3xl border border-[#ECE8F8] bg-white p-6 shadow-sm sm:p-8">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-[#4520B8]">
                {isMr ? "कोणासाठी उपयुक्त" : "Who it is for"}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#344054] sm:text-base">{whoItIsFor}</p>
              <div className="mt-6 rounded-2xl bg-[#F5F2FF] p-4 text-xs leading-relaxed text-[#3A1A9C]">
                {isMr
                  ? "मुंबई, ठाणे आणि नवी मुंबईमध्ये घरी सेवा उपलब्ध. आमची टीम तुमच्या सोयीनुसार वेळ ठरवते."
                  : "Available across Mumbai, Thane & Navi Mumbai with flexible morning, afternoon, evening, or full-shift scheduling."}
              </div>
            </div>

            <div className="rounded-3xl border border-[#ECE8F8] bg-white p-6 shadow-sm sm:p-8">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-[#4520B8]">
                {isMr ? "सेवेत काय समाविष्ट आहे" : "What is included"}
              </h2>
              <ul className="mt-4 space-y-3">
                {included.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-[#17143A]">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#18845B]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* FAQS */}
        <section className="mx-auto max-w-6xl px-4 pb-12 sm:px-6 lg:px-8">
          <div className="rounded-3xl border border-[#ECE8F8] bg-white p-6 shadow-sm sm:p-8">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-[#4520B8]">
              <HelpCircle className="h-4 w-4" />
              {isMr ? "नेहमी विचारले जाणारे प्रश्न" : "FREQUENTLY ASKED QUESTIONS"}
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-3">
              {service.faqs.map((faq) => (
                <div key={faq.q} className="rounded-2xl bg-[#FAF9FE] p-5">
                  <h3 className="text-sm font-extrabold text-[#17143A]">
                    {isMr ? faq.qMr : faq.q}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#4A4766]">
                    {isMr ? faq.aMr : faq.a}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* BOTTOM CTA BANNER + OTHER SERVICES */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl bg-gradient-to-br from-[#3A1A9C] to-[#5B2FD8] p-8 text-white shadow-lg shadow-[#4520B8]/20 md:flex-row md:items-center">
            <div>
              <h2
                className="text-2xl font-bold sm:text-3xl"
                style={{ fontFamily: "var(--font-poppins), sans-serif" }}
              >
                {isMr ? `${title} आजच बुक करा` : `Ready to book ${service.title}?`}
              </h2>
              <p className="mt-2 max-w-xl text-sm text-[#E7DFFF]">
                {isMr
                  ? "तुमची माहिती द्या—आमची केअर टीम तुम्हाला कॉल करून योग्य तज्ज्ञ आणि वेळ निश्चित करेल."
                  : "Share your preferred date and time—our care coordinator will call you back to confirm everything."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setBookingOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-extrabold text-[#3A1A9C] shadow-sm transition hover:bg-[#F3EFFE]"
              >
                {isMr ? "आता बुक करा" : "Book now"}
                <ArrowRight className="h-4 w-4" />
              </button>
              <Link
                href="/#homecare-services"
                className="inline-flex items-center gap-2 rounded-full border border-white/40 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                <ArrowLeft className="h-4 w-4" />
                {isMr ? "सर्व सेवा पहा" : "All services"}
              </Link>
            </div>
          </div>

          {/* Explore other services */}
          <div className="mt-10">
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#6B6785]">
              {isMr ? "इतर होमकेअर सेवा पहा" : "Explore other home care services"}
            </h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {otherServices.map((other) => (
                <Link
                  key={other.slug}
                  href={`/services/${other.slug}`}
                  className="group flex items-center gap-3.5 rounded-2xl border border-[#ECE8F8] bg-white p-3.5 transition hover:border-[#C9B8FF] hover:shadow-md"
                >
                  <img
                    src={other.image}
                    alt={isMr ? other.titleMr : other.title}
                    className="h-14 w-14 shrink-0 rounded-xl object-cover object-top"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold text-[#17143A] group-hover:text-[#4520B8]">
                      {isMr ? other.titleMr : other.title}
                    </div>
                    <div className="truncate text-xs text-[#6B6785]">
                      {isMr ? other.shortDescMr : other.shortDesc}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>

      <ServiceBookingModal
        open={bookingOpen}
        initialServiceSlug={service.slug}
        initialSubOption={subOption}
        sourcePage={`/services/${service.slug}`}
        onClose={() => setBookingOpen(false)}
      />

      <SiteFooter />
    </div>
  );
}
