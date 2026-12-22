"use client";

import Link from "next/link";
import { MessageCircle, Phone, Smartphone } from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { SITE_CONFIG } from "@/lib/siteConfig";

function IndiaFlag() {
  return (
    <svg viewBox="0 0 24 16" className="h-4 w-6 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
      <rect width="24" height="5.33" y="0" fill="#FF9933" />
      <rect width="24" height="5.34" y="5.33" fill="#FFFFFF" />
      <rect width="24" height="5.33" y="10.67" fill="#138808" />
      <circle cx="12" cy="8" r="1.9" fill="none" stroke="#000080" strokeWidth="0.7" />
      <circle cx="12" cy="8" r="0.45" fill="#000080" />
    </svg>
  );
}

function UsFlag() {
  return (
    <svg viewBox="0 0 24 16" className="h-4 w-6 shrink-0 rounded-[2px] border border-black/10" aria-hidden="true">
      <rect width="24" height="16" fill="#FFFFFF" />
      <rect width="24" height="1.23" y="0" fill="#B22234" />
      <rect width="24" height="1.23" y="2.46" fill="#B22234" />
      <rect width="24" height="1.23" y="4.92" fill="#B22234" />
      <rect width="24" height="1.23" y="7.38" fill="#B22234" />
      <rect width="24" height="1.23" y="9.84" fill="#B22234" />
      <rect width="24" height="1.23" y="12.3" fill="#B22234" />
      <rect width="24" height="1.24" y="14.76" fill="#B22234" />
      <rect width="10.2" height="8.6" fill="#3C3B6E" />
      <circle cx="2" cy="2" r="0.5" fill="#FFFFFF" />
      <circle cx="4.4" cy="2" r="0.5" fill="#FFFFFF" />
      <circle cx="6.8" cy="2" r="0.5" fill="#FFFFFF" />
      <circle cx="9.1" cy="2" r="0.5" fill="#FFFFFF" />
      <circle cx="3.2" cy="4.2" r="0.5" fill="#FFFFFF" />
      <circle cx="5.6" cy="4.2" r="0.5" fill="#FFFFFF" />
      <circle cx="8" cy="4.2" r="0.5" fill="#FFFFFF" />
      <circle cx="2" cy="6.4" r="0.5" fill="#FFFFFF" />
      <circle cx="4.4" cy="6.4" r="0.5" fill="#FFFFFF" />
      <circle cx="6.8" cy="6.4" r="0.5" fill="#FFFFFF" />
      <circle cx="9.1" cy="6.4" r="0.5" fill="#FFFFFF" />
    </svg>
  );
}

export function SiteFooter() {
  const { lang, setLang } = useLanguage();

  return (
    <footer
      className="border-t border-[#ECE8F8] bg-white text-[#17143A]"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-12">
          {/* Brand + Available in */}
          <div className="md:col-span-5">
            <Link href="/" className="inline-flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#6D42E8] to-[#4520B8] text-white shadow-sm">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 10.5L12 3l9 7.5v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8.5Z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 16.2s-3.2-2-3.2-4.1a1.8 1.8 0 0 1 3.2-1.1 1.8 1.8 0 0 1 3.2 1.1c0 2.1-3.2 4.1-3.2 4.1Z"
                  />
                </svg>
              </div>
              <span
                className="text-xl font-bold tracking-tight text-[#17143A]"
                style={{ fontFamily: "var(--font-poppins), sans-serif" }}
              >
                VivoQuest
              </span>
            </Link>

            <p className="mt-3 text-sm text-[#6B6785]">Care, Closer to Home.</p>

            <div className="mt-6">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#3A1A9C]">
                AVAILABLE IN
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-2 rounded-xl border border-[#DDD6F3] bg-white px-3.5 py-2 text-xs font-semibold text-[#17143A] shadow-xs">
                  <IndiaFlag />
                  India
                </span>
                <span className="inline-flex items-center gap-2 rounded-xl border border-[#DDD6F3] bg-white px-3.5 py-2 text-xs font-semibold text-[#17143A] shadow-xs">
                  <UsFlag />
                  United States
                </span>
              </div>
            </div>
          </div>

          {/* Explore */}
          <div className="md:col-span-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#17143A]">
              EXPLORE
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-[#4A4766]">
              <li>
                <Link href="/" className="transition hover:text-[#5B2FD6]">
                  Platform
                </Link>
              </li>
              <li>
                <Link href="/#workspaces" className="transition hover:text-[#5B2FD6]">
                  Role workspaces
                </Link>
              </li>
              <li>
                <Link href="/services/hospital-discharge" className="transition hover:text-[#5B2FD6]">
                  Care workflow
                </Link>
              </li>
              <li>
                <Link href="/safety" className="transition hover:text-[#5B2FD6]">
                  Safety and trust
                </Link>
              </li>
            </ul>
          </div>

          {/* Account */}
          <div className="md:col-span-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#17143A]">
              ACCOUNT
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-[#4A4766]">
              <li>
                <Link href="/login" className="transition hover:text-[#5B2FD6]">
                  Sign in
                </Link>
              </li>
              <li>
                <Link href="/store" className="transition hover:text-[#5B2FD6]">
                  {lang === "mr" ? "स्टोअर" : "Store"}
                </Link>
              </li>
            </ul>

            {/* Help & App Download (from single config; hidden when URL is empty) */}
            <div className="mt-6 space-y-2">
              {SITE_CONFIG.HELP_PHONE && (
                <a
                  href={`tel:${SITE_CONFIG.HELP_PHONE}`}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] px-3 py-2 text-xs font-bold text-[#3A1A9C] transition hover:border-[#5B2FD6]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>{lang === "mr" ? `मदत: ${SITE_CONFIG.HELP_PHONE}` : `Help: ${SITE_CONFIG.HELP_PHONE}`}</span>
                </a>
              )}
              {SITE_CONFIG.HELP_WHATSAPP_URL && (
                <a
                  href={SITE_CONFIG.HELP_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DDD6F3] bg-white px-3 py-2 text-xs font-bold text-[#15803D] transition hover:border-[#15803D]"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>{lang === "mr" ? "WhatsApp मदत" : "WhatsApp Help"}</span>
                </a>
              )}
              {SITE_CONFIG.APP_DOWNLOAD_URL && (
                <a
                  href={SITE_CONFIG.APP_DOWNLOAD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#4520B8] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#3A1A9C]"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>{lang === "mr" ? "अ‍ॅप डाउनलोड करा" : "Download the app"}</span>
                </a>
              )}
            </div>
          </div>

          {/* Language */}
          <div className="md:col-span-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#17143A]">
              LANGUAGE
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => setLang("en")}
                  className={`transition hover:text-[#5B2FD6] ${
                    lang === "en" ? "font-bold text-[#3A1A9C]" : "font-normal text-[#4A4766]"
                  }`}
                >
                  English
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setLang("mr")}
                  className={`transition hover:text-[#5B2FD6] ${
                    lang === "mr" ? "font-bold text-[#3A1A9C]" : "font-normal text-[#4A4766]"
                  }`}
                >
                  मराठी
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-2 border-t border-[#ECE8F8] pt-6 text-xs text-[#6B6785] sm:flex-row sm:items-center">
          <span>© 2026 VivoQuest</span>
          <span>All names, places and records shown here are fictional and for demonstration only.</span>
        </div>
      </div>
    </footer>
  );
}
