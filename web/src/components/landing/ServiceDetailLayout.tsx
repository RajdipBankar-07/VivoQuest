"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { useLanguage } from "@/i18n/LanguageContext";

interface ServiceDetailProps {
  image: string;
  badge: string;
  title: string;
  desc: string;
  highlights: string[];
}

export function ServiceDetailLayout({ image, badge, title, desc, highlights }: ServiceDetailProps) {
  const { t } = useLanguage();

  return (
    <div
      className="min-h-screen bg-[#FAF9FE] text-[#17143A]"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      <SiteHeader />

      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#5B2FD6] hover:text-[#3A1A9C]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>

        <div className="mt-6 grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6">
            <span className="inline-flex rounded-full bg-[#F3EFFE] px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[#5B2FD6]">
              {badge}
            </span>
            <h1
              className="mt-4 text-3xl font-bold tracking-tight text-[#1B0A5C] sm:text-4xl"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              {title}
            </h1>
            <p className="mt-4 text-base leading-relaxed text-[#4A4766]">{desc}</p>

            <ul className="mt-6 space-y-3">
              {highlights.map((h) => (
                <li key={h} className="flex items-start gap-2.5 text-sm text-[#17143A]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#18845B]" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-full bg-[#5B2FD6] px-6 py-3 text-sm font-bold text-white shadow-md shadow-[#5B2FD6]/25 transition hover:bg-[#4520B8]"
              >
                {t.hero.ctaPrimary}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/safety"
                className="inline-flex items-center gap-2 rounded-full border border-[#DDD6F3] bg-white px-5 py-3 text-sm font-semibold text-[#2A1578] hover:bg-[#F5F2FF]"
              >
                {t.safety.eyebrow}
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-3xl border border-[#E8E3F7] bg-white shadow-xl shadow-[#1B0A5C]/10">
              <img src={image} alt={title} className="h-[320px] w-full object-cover sm:h-[400px]" />
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
