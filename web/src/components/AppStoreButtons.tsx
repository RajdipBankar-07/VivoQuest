"use client";

import { useEffect, useState } from "react";
import { Play, Smartphone } from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { SITE_CONFIG } from "@/lib/siteConfig";

interface AppStoreButtonsProps {
  compact?: boolean;
}

export function AppStoreButtons({ compact = false }: AppStoreButtonsProps) {
  const { lang } = useLanguage();
  const isMr = lang === "mr";
  const [preferIosFirst, setPreferIosFirst] = useState(false);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      const ua = navigator.userAgent || "";
      if (/iPhone|iPad|iPod/i.test(ua) && !/Android/i.test(ua)) {
        setPreferIosFirst(true);
      }
    }
  }, []);

  const comingSoonLabel = isMr ? "लवकरच" : "Coming soon";

  const androidBtn = SITE_CONFIG.USE_OFFICIAL_STORE_BADGES && SITE_CONFIG.ANDROID_APP_URL ? (
    <a
      key="android"
      href={SITE_CONFIG.ANDROID_APP_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center rounded-[12px] p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8]"
      aria-label="Get it on Google Play"
    >
      <img
        src="/store-badges/google-play-badge.svg"
        alt="Get it on Google Play"
        className="h-[56px] w-auto"
      />
    </a>
  ) : SITE_CONFIG.ANDROID_APP_URL ? (
    <a
      key="android"
      href={SITE_CONFIG.ANDROID_APP_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="flex h-[56px] items-center gap-3 rounded-[12px] bg-[#17143A] px-4 text-white shadow-xs transition hover:-translate-y-0.5 hover:bg-[#26205C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8]"
    >
      <Play className="h-5 w-5 shrink-0 fill-current text-[#34D399]" />
      <span className="leading-tight">
        <span className="block text-[9.5px] font-semibold uppercase tracking-wider text-white/75">
          GET IT ON
        </span>
        <span className="block whitespace-nowrap text-[14px] font-bold">Google Play</span>
      </span>
    </a>
  ) : (
    <button
      key="android"
      type="button"
      disabled
      aria-disabled="true"
      className="relative flex h-[56px] cursor-not-allowed items-center gap-3 rounded-[12px] bg-[#17143A]/65 px-4 text-left text-white/95"
    >
      <Play className="h-5 w-5 shrink-0 fill-current text-[#6EE7B7]" />
      <span className="leading-tight">
        <span className="block text-[9.5px] font-semibold uppercase tracking-wider text-white/75">
          GET IT ON
        </span>
        <span className="block whitespace-nowrap text-[14px] font-bold">Google Play</span>
      </span>
      <span className="absolute -top-2 right-2.5 rounded-full bg-[#3A1A9C] px-2 py-0.5 text-[9px] font-bold text-white shadow-xs">
        {comingSoonLabel}
      </span>
    </button>
  );

  const iosBtn = SITE_CONFIG.USE_OFFICIAL_STORE_BADGES && SITE_CONFIG.IOS_APP_URL ? (
    <a
      key="ios"
      href={SITE_CONFIG.IOS_APP_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center rounded-[12px] p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8]"
      aria-label="Download on the App Store"
    >
      <img
        src="/store-badges/app-store-badge.svg"
        alt="Download on the App Store"
        className="h-[56px] w-auto"
      />
    </a>
  ) : SITE_CONFIG.IOS_APP_URL ? (
    <a
      key="ios"
      href={SITE_CONFIG.IOS_APP_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="flex h-[56px] items-center gap-3 rounded-[12px] bg-[#17143A] px-4 text-white shadow-xs transition hover:-translate-y-0.5 hover:bg-[#26205C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8]"
    >
      <Smartphone className="h-5 w-5 shrink-0 text-[#CBB8FF]" />
      <span className="leading-tight">
        <span className="block text-[9.5px] font-semibold uppercase tracking-wider text-white/75">
          DOWNLOAD ON THE
        </span>
        <span className="block whitespace-nowrap text-[14px] font-bold">App Store</span>
      </span>
    </a>
  ) : (
    <button
      key="ios"
      type="button"
      disabled
      aria-disabled="true"
      className="relative flex h-[56px] cursor-not-allowed items-center gap-3 rounded-[12px] bg-[#17143A]/65 px-4 text-left text-white/95"
    >
      <Smartphone className="h-5 w-5 shrink-0 text-[#CBB8FF]" />
      <span className="leading-tight">
        <span className="block text-[9.5px] font-semibold uppercase tracking-wider text-white/75">
          DOWNLOAD ON THE
        </span>
        <span className="block whitespace-nowrap text-[14px] font-bold">App Store</span>
      </span>
      <span className="absolute -top-2 right-2.5 rounded-full bg-[#3A1A9C] px-2 py-0.5 text-[9px] font-bold text-white shadow-xs">
        {comingSoonLabel}
      </span>
    </button>
  );

  return (
    <div className={`grid gap-3 pt-1 ${compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"}`}>
      {preferIosFirst ? (
        <>
          {iosBtn}
          {androidBtn}
        </>
      ) : (
        <>
          {androidBtn}
          {iosBtn}
        </>
      )}
    </div>
  );
}
