/* Match design file (VivoQuest Web App.html) — do not edit casually. */
"use client";

import Link from "next/link";
import { ArrowRight, Check, ChevronRight, Lock, ShieldCheck } from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import styles from "./LockedHero.module.css";

interface LockedHeroProps {
  onExploreWorkspaces: () => void;
}

export function LockedHero({ onExploreWorkspaces }: LockedHeroProps) {
  const { t } = useLanguage();

  return (
    <section className={styles.hero}>
      <div className={styles.heroIn}>
        <div className={styles.heroCopy}>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#DDD6F3] bg-white px-4 py-1.5 text-[12px] font-bold uppercase tracking-wider text-[#3A1A9C] shadow-xs">
            <span className="h-2 w-2 rounded-full bg-[#18845B]" />
            HOME CARE, COORDINATED
          </span>

          <h1
            className="text-[44px] font-bold leading-[1.06] tracking-tight text-[#17143A] sm:text-[56px] lg:text-[64px]"
            style={{ fontFamily: "var(--font-poppins), sans-serif" }}
          >
            Care,
            <span className="block bg-gradient-to-r from-[#3A1A9C] via-[#5B2FD6] to-[#7B4DFF] bg-clip-text text-transparent">
              Closer to Home
            </span>
          </h1>

          <p className="max-w-[500px] text-[17px] leading-[1.6] text-[#4A4766] lg:text-[18px]">
            Nurses and caregivers visit at home, so recovery happens where you feel most comfortable. Families,
            nurses, caregivers and clinicians stay in one loop.
          </p>

          <div className="flex flex-wrap items-center gap-3.5">
            <Link
              href="/get-app"
              className="inline-flex items-center gap-2 rounded-xl bg-[#5B2FD6] px-7 py-3.5 text-[15px] font-bold text-white shadow-md shadow-[#5B2FD6]/25 transition hover:bg-[#4520B8]"
            >
              {t.hero.ctaPrimary}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={onExploreWorkspaces}
              className="inline-flex items-center gap-2 rounded-xl border border-[#DDD6F3] bg-white px-7 py-3.5 text-[15px] font-bold text-[#17143A] shadow-xs transition hover:border-[#A78BFF] hover:text-[#3A1A9C]"
            >
              {t.hero.ctaExplore}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] font-medium text-[#4A4766]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#6B6785]" />
              Clinician-led care
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-[#6B6785]" />
              Consent-based sharing
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4 text-[#6B6785]" />
              Works offline in the field
            </span>
          </div>

          <Link
            href="/get-app"
            className="inline-flex items-center gap-1 text-[14px] font-bold text-[#5B2FD6] hover:text-[#3A1A9C]"
          >
            {t.hero.ctaSecondary}
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      <div className={styles.heroEdgeImg}>
        <img src="/landing/photo-4.png" alt="VivoQuest Healthcare at Home" draggable={false} />
      </div>
    </section>
  );
}
