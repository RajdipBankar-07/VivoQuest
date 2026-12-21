"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  FlaskConical,
  Globe,
  Headphones,
  MapPin,
  Menu,
  Phone,
  Search,
  ShoppingCart,
  Upload,
  User,
  X,
} from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";

export function SiteHeader() {
  const { lang, setLang, t } = useLanguage();
  const router = useRouter();
  const [city, setCity] = useState("Select city");
  const [cityOpen, setCityOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState("");

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim().toLowerCase();
    if (!q) return;
    if (q.includes("long") || q.includes("ltc") || q.includes("दीर्घ")) {
      router.push("/services/long-term-care");
    } else if (q.includes("visit") || q.includes("home") || q.includes("होम")) {
      router.push("/services/home-visit");
    } else if (q.includes("discharge") || q.includes("hospital") || q.includes("डिस्चार्ज")) {
      router.push("/services/hospital-discharge");
    } else if (q.includes("safe") || q.includes("trust") || q.includes("report") || q.includes("सुरक्षा")) {
      router.push("/safety");
    } else if (q.includes("role") || q.includes("workspace") || q.includes("nurse") || q.includes("doctor")) {
      router.push("/#workspaces");
    } else {
      router.push(`/coming-soon?page=${encodeURIComponent(query.trim())}`);
    }
    setMobileOpen(false);
  }

  return (
    <header
      className="sticky top-0 z-50 bg-white shadow-sm"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      {/* Top white utility bar — matches design .hd-in (height: 62px) */}
      <div className="mx-auto flex h-[62px] max-w-none items-center justify-between gap-5 px-4 sm:px-6 lg:px-[28px]">
        {/* Left: Brand + Select city */}
        <div className="flex items-center gap-6">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#6D42E8] to-[#4520B8] text-white shadow-sm">
              <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2">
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
              className="text-lg font-bold tracking-tight text-[#3A1A9C]"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              VivoQuest
            </span>
          </Link>

          {/* City picker */}
          <div className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => setCityOpen((v) => !v)}
              className="flex items-center gap-1.5 text-sm font-medium text-[#17143A] transition hover:text-[#5B2FD6]"
            >
              <MapPin className="h-4 w-4 text-[#4A4766]" />
              <span>{city}</span>
            </button>
            {cityOpen && (
              <div className="absolute left-0 top-full z-50 mt-2 w-44 rounded-xl border border-[#E8E3F7] bg-white py-1 text-[#17143A] shadow-xl">
                {t.header.cities.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setCity(c);
                      setCityOpen(false);
                    }}
                    className="flex w-full items-center px-3.5 py-2 text-left text-xs font-medium hover:bg-[#F5F2FF] hover:text-[#5B2FD6]"
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Center: Search bar */}
        <form onSubmit={handleSearch} className="hidden flex-1 max-w-md lg:flex">
          <div className="relative w-full">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search for services, care plans"
              className="w-full rounded-lg border border-[#E2DAF8] bg-[#FAF9FE] py-2 pl-4 pr-10 text-sm text-[#17143A] placeholder:text-[#7D7896] focus:border-[#5B2FD6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B2FD6]/15"
            />
            <button
              type="submit"
              aria-label="Search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4A4766] hover:text-[#5B2FD6]"
            >
              <Search className="h-4 w-4" />
            </button>
          </div>
        </form>

        {/* Right: Phone, Need Help, EN switch */}
        <div className="hidden items-center gap-5 text-sm md:flex">
          <a
            href="tel:9240299624"
            className="flex items-center gap-1.5 font-medium text-[#17143A] hover:text-[#5B2FD6]"
          >
            <Phone className="h-4 w-4 text-[#4A4766]" />
            <span>9240299624</span>
          </a>

          <Link
            href="/safety#report-concern"
            className="flex items-center gap-1.5 font-medium text-[#17143A] hover:text-[#5B2FD6]"
          >
            <Headphones className="h-4 w-4 text-[#4A4766]" />
            <span>Need Help?</span>
          </Link>

          <div className="relative">
            <button
              type="button"
              onClick={() => setLangOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-full border border-[#DDD6F3] bg-white px-3 py-1 text-xs font-semibold text-[#17143A] transition hover:border-[#A78BFF]"
              aria-label="Switch language"
            >
              <Globe className="h-3.5 w-3.5 text-[#4A4766]" />
              <span>{lang === "mr" ? "MR" : "EN"}</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>
            {langOpen && (
              <div className="absolute right-0 top-full z-50 mt-1.5 w-28 rounded-xl border border-[#E8E3F7] bg-white py-1 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setLang("en");
                    setLangOpen(false);
                  }}
                  className={`block w-full px-3.5 py-1.5 text-left text-xs ${
                    lang === "en" ? "font-bold text-[#3A1A9C]" : "text-[#4A4766]"
                  } hover:bg-[#F5F2FF]`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLang("mr");
                    setLangOpen(false);
                  }}
                  className={`block w-full px-3.5 py-1.5 text-left text-xs ${
                    lang === "mr" ? "font-bold text-[#3A1A9C]" : "text-[#4A4766]"
                  } hover:bg-[#F5F2FF]`}
                >
                  मराठी
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E3F7] text-[#1B0A5C] md:hidden"
          aria-label="Toggle menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Bottom purple navigation bar — matches design .nb-in (height: 60px, font 15px bold) */}
      <div className="hidden bg-gradient-to-r from-[#3A1A9C] via-[#4520B8] to-[#3A1A9C] text-white md:block">
        <div className="mx-auto flex h-[60px] max-w-none items-center justify-between gap-6 px-[19px] pr-[40px] text-[15px] font-bold">
          <nav className="flex items-center gap-5">
            <div
              className="relative"
              onMouseEnter={() => setServicesOpen(true)}
              onMouseLeave={() => setServicesOpen(false)}
            >
              <button
                type="button"
                onClick={() => setServicesOpen((v) => !v)}
                className="flex items-center gap-1 py-0.5 font-semibold text-white/95 hover:text-white"
              >
                Our Services
                <ChevronDown className="h-3.5 w-3.5 opacity-80" />
              </button>
              {servicesOpen && (
                <div className="absolute left-0 top-full z-50 w-72 pt-2">
                  <div className="rounded-2xl border border-[#E8E3F7] bg-white p-2 text-[#17143A] shadow-xl">
                    {t.header.servicesMenu.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setServicesOpen(false)}
                        className="block rounded-xl px-3.5 py-2.5 transition hover:bg-[#F5F2FF]"
                      >
                        <div className="text-sm font-semibold text-[#1B0A5C]">{item.title}</div>
                        <div className="mt-0.5 text-xs text-[#6B6785]">{item.desc}</div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <Link
              href="/services/long-term-care"
              className="flex items-center gap-1 text-white/90 hover:text-white"
            >
              Long Term Care <ChevronDown className="h-3 w-3 opacity-70" />
            </Link>
            <Link
              href="/services/home-visit"
              className="flex items-center gap-1 text-white/90 hover:text-white"
            >
              Home Visit <ChevronDown className="h-3 w-3 opacity-70" />
            </Link>
            <Link
              href="/coming-soon?page=marketplace"
              className="flex items-center gap-1 text-white/90 hover:text-white"
            >
              Marketplace <ChevronDown className="h-3 w-3 opacity-70" />
            </Link>
            <Link
              href="/coming-soon?page=diagnostics"
              className="hidden items-center gap-1 text-white/90 hover:text-white lg:flex"
            >
              Diagnostics <ChevronDown className="h-3 w-3 opacity-70" />
            </Link>
            <Link
              href="/coming-soon?page=vaccination"
              className="hidden items-center gap-1 text-white/90 hover:text-white xl:flex"
            >
              Adult Vaccination <ChevronDown className="h-3 w-3 opacity-70" />
            </Link>
            <Link href="/safety" className="text-white/90 hover:text-white">
              Safety and trust
            </Link>
          </nav>

          <div className="flex items-center gap-4">
            <Link
              href="/coming-soon?page=upload-prescription"
              className="hidden items-center gap-1.5 text-white/90 hover:text-white xl:flex"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Prescription</span>
            </Link>
            <Link
              href="/coming-soon?page=lab-report"
              className="hidden items-center gap-1.5 text-white/90 hover:text-white lg:flex"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>Lab Report</span>
            </Link>
            <Link
              href="/login"
              className="flex items-center gap-1.5 font-semibold text-white hover:text-[#E0D7FF]"
            >
              <User className="h-3.5 w-3.5" />
              <span>My Account</span>
            </Link>
            <Link
              href="/coming-soon?page=cart"
              className="relative flex items-center text-white hover:text-[#E0D7FF]"
              aria-label="Cart"
            >
              <ShoppingCart className="h-4 w-4" />
              <span className="absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[10px] font-bold text-[#3A1A9C]">
                0
              </span>
            </Link>
          </div>
        </div>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="border-t border-[#E8E3F7] bg-white px-4 pb-5 pt-3 md:hidden">
          <form onSubmit={handleSearch} className="mb-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6785]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search for services, care plans"
                className="w-full rounded-lg border border-[#DDD6F3] bg-[#F8F6FE] py-2 pl-9 pr-4 text-sm text-[#17143A]"
              />
            </div>
          </form>

          <div className="space-y-1">
            {t.header.servicesMenu.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
              >
                {item.title}
              </Link>
            ))}
            <Link
              href="/#workspaces"
              onClick={() => setMobileOpen(false)}
              className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
            >
              Role workspaces
            </Link>
            <Link
              href="/safety"
              onClick={() => setMobileOpen(false)}
              className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
            >
              Safety and trust
            </Link>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2.5 border-t border-[#F1EEFA] pt-4">
            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "mr" : "en")}
              className="rounded-full border border-[#DDD6F3] px-4 py-2 text-xs font-semibold text-[#3A1A9C]"
            >
              {lang === "en" ? "मराठी" : "English"}
            </button>
            <Link
              href="/login"
              className="flex-1 rounded-full bg-[#5B2FD6] px-4 py-2 text-center text-sm font-semibold text-white"
            >
              My Account
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
