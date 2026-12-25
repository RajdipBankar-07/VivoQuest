"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  FlaskConical,
  Globe,
  Headphones,
  MapPin,
  Menu,
  Phone,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { API_URL, getAdminSession, getRoleHomePath } from "@/lib/adminAuth";
import { ACTIVE_HOMECARE_SERVICES } from "@/lib/servicesCatalog";
import { SITE_CONFIG } from "@/lib/siteConfig";
import {
  clearCart,
  getCartEntries,
  LandingCartEntry,
  PublicStoreProduct,
  removeFromCart,
} from "@/lib/landingCart";

type MenuKey = "city" | "help" | "lang" | "services" | "cart" | null;

function extractFirstName(fullName: string): string {
  const cleaned = (fullName || "").trim();
  if (!cleaned || cleaned.includes("@")) return "User";
  return cleaned.split(/\s+/)[0];
}

export function SiteHeader() {
  const { lang, setLang, t } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const headerRef = useRef<HTMLElement>(null);

  const [city, setCity] = useState("Select city");
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cartEntries, setCartEntries] = useState<LandingCartEntry[]>([]);
  const [catalogMap, setCatalogMap] = useState<Record<number, PublicStoreProduct>>({});
  const [session, setSession] = useState<{ firstName: string; role: string } | null>(null);

  const isMr = lang === "mr";

  useEffect(() => {
    const sess = getAdminSession();
    if (sess) {
      setSession({ firstName: extractFirstName(sess.name), role: sess.role });
    } else {
      setSession(null);
    }
  }, [pathname]);

  useEffect(() => {
    setCartEntries(getCartEntries());
    const syncCart = () => setCartEntries(getCartEntries());
    window.addEventListener("vq-cart-updated", syncCart);
    return () => window.removeEventListener("vq-cart-updated", syncCart);
  }, []);

  useEffect(() => {
    if (openMenu !== "cart" || cartEntries.length === 0) return;
    let cancelled = false;
    fetch(`${API_URL}/public/store/products?limit=50`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.items) return;
        const next: Record<number, PublicStoreProduct> = {};
        for (const p of data.items as PublicStoreProduct[]) {
          next[p.id] = p;
        }
        setCatalogMap(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [openMenu, cartEntries.length]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenMenu(null);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, []);

  const cartCount = cartEntries.reduce((sum, item) => sum + item.qty, 0);
  const cartTotal = cartEntries.reduce((sum, entry) => {
    const p = catalogMap[entry.id];
    return sum + (p ? p.price * entry.qty : 0);
  }, 0);

  function toggleMenu(key: MenuKey) {
    setOpenMenu((prev) => (prev === key ? null : key));
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    const low = q.toLowerCase();
    const matchedSvc = ACTIVE_HOMECARE_SERVICES.find(
      (s) => low.includes(s.title.toLowerCase().split(" ")[0]) || low.includes(s.slug.replace("-", " "))
    );
    if (matchedSvc) {
      router.push(`/services/${matchedSvc.slug}`);
    } else if (low.includes("long") || low.includes("ltc") || low.includes("दीर्घ")) {
      router.push("/services/long-term-care");
    } else if (low.includes("visit") || low.includes("home") || low.includes("होम")) {
      router.push("/services/home-visit");
    } else if (low.includes("discharge") || low.includes("hospital") || low.includes("डिस्चार्ज")) {
      router.push("/services/hospital-discharge");
    } else if (low.includes("safe") || low.includes("trust") || low.includes("सुरक्षा")) {
      router.push("/safety");
    } else {
      router.push(`/store?q=${encodeURIComponent(q.slice(0, 100))}`);
    }
    setMobileOpen(false);
    setOpenMenu(null);
  }

  const navLabels = {
    ourServices: isMr ? "आमच्या सेवा" : "Our Services",
    longTermCare: isMr ? "दीर्घकालीन काळजी" : "Long Term Care",
    homeVisit: isMr ? "होम व्हिजिट" : "Home Visit",
    store: isMr ? "स्टोअर" : "Store",
    about: isMr ? "आमच्याबद्दल" : "About",
    safety: isMr ? "सुरक्षा आणि विश्वास" : "Safety and trust",
    uploadRx: isMr ? "प्रिस्क्रिप्शन अपलोड" : "Upload Prescription",
    labReport: isMr ? "लॅब रिपोर्ट" : "Lab Report",
    cart: isMr ? "कार्ट" : "Cart",
    login: isMr ? "लॉगिन" : "Login",
    dashboard: isMr ? "डॅशबोर्डवर जा" : "Go to dashboard",
    needHelp: isMr ? "मदत हवी?" : "Need help?",
    searchPlaceholder: isMr ? "सेवा, केअर प्लॅन किंवा स्टोअर शोधा" : "Search services, care plans, store items",
    selectCity: city === "Select city" && isMr ? "शहर निवडा" : city,
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-50 bg-white shadow-sm"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      {/* Top white utility bar */}
      <div className="mx-auto flex h-[62px] max-w-none items-center justify-between gap-4 px-4 sm:px-6 lg:px-[28px]">
        <div className="flex items-center gap-5">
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
              onClick={() => toggleMenu("city")}
              className="flex items-center gap-1.5 text-sm font-medium text-[#17143A] transition hover:text-[#5B2FD6]"
            >
              <MapPin className="h-4 w-4 text-[#4A4766]" />
              <span>{navLabels.selectCity}</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>
            {openMenu === "city" && (
              <div className="absolute left-0 top-full z-50 mt-2 w-44 rounded-xl border border-[#E8E3F7] bg-white py-1 text-[#17143A] shadow-xl">
                {t.header.cities.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setCity(c);
                      setOpenMenu(null);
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
        <form onSubmit={handleSearch} className="hidden max-w-md flex-1 lg:flex">
          <div className="relative w-full">
            <input
              type="search"
              maxLength={100}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={navLabels.searchPlaceholder}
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

        {/* Right: Emergency, Phone, Need help?, Language */}
        <div className="hidden items-center gap-3.5 text-sm md:flex">
          <a
            href={`tel:${SITE_CONFIG.EMERGENCY_PHONE}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#FECDCA] bg-[#FEF3F2] px-3 py-1 text-xs font-extrabold text-[#B42318] transition hover:bg-[#FEE4E2]"
          >
            <Phone className="h-3.5 w-3.5 shrink-0" />
            <span>{isMr ? "इमर्जन्सी:" : "Emergency:"} {SITE_CONFIG.EMERGENCY_PHONE}</span>
          </a>

          <a
            href={`tel:${SITE_CONFIG.HELP_PHONE}`}
            className="flex items-center gap-1.5 font-medium text-[#17143A] hover:text-[#5B2FD6]"
          >
            <Phone className="h-4 w-4 text-[#4A4766]" />
            <span>{SITE_CONFIG.HELP_PHONE}</span>
          </a>

          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("help")}
              className="flex items-center gap-1.5 font-medium text-[#17143A] hover:text-[#5B2FD6]"
            >
              <Headphones className="h-4 w-4 text-[#4A4766]" />
              <span>{navLabels.needHelp}</span>
            </button>
            {openMenu === "help" && (
              <div className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-[#E8E3F7] bg-white p-2 text-[#17143A] shadow-xl">
                <a
                  href={`tel:${SITE_CONFIG.EMERGENCY_PHONE}`}
                  onClick={() => setOpenMenu(null)}
                  className="block rounded-xl bg-[#FEF3F2] px-3.5 py-2 hover:bg-[#FEE4E2]"
                >
                  <div className="text-xs font-extrabold text-[#B42318]">
                    Emergency: {SITE_CONFIG.EMERGENCY_PHONE}
                  </div>
                  <div className="text-[11px] text-[#912018]">Urgent care helpline</div>
                </a>
                <a
                  href={`tel:${SITE_CONFIG.HELP_PHONE}`}
                  onClick={() => setOpenMenu(null)}
                  className="mt-1 block rounded-xl px-3.5 py-2 hover:bg-[#F5F2FF]"
                >
                  <div className="text-xs font-bold text-[#1B0A5C]">Call {SITE_CONFIG.HELP_PHONE}</div>
                  <div className="text-[11px] text-[#6B6785]">Care helpline</div>
                </a>
                {SITE_CONFIG.HELP_WHATSAPP_URL && (
                  <a
                    href={SITE_CONFIG.HELP_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setOpenMenu(null)}
                    className="block rounded-xl px-3.5 py-2 hover:bg-[#F5F2FF]"
                  >
                    <div className="text-xs font-bold text-[#15803D]">WhatsApp Support</div>
                  </a>
                )}
                <Link
                  href="/safety#report-concern"
                  onClick={() => setOpenMenu(null)}
                  className="block rounded-xl px-3.5 py-2 hover:bg-[#F5F2FF]"
                >
                  <div className="text-xs font-bold text-[#1B0A5C]">Report a Concern</div>
                  <div className="text-[11px] text-[#6B6785]">Safety &amp; trust desk</div>
                </Link>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("lang")}
              className="flex items-center gap-1.5 rounded-full border border-[#DDD6F3] bg-white px-3 py-1 text-xs font-semibold text-[#17143A] transition hover:border-[#A78BFF]"
              aria-label="Switch language"
            >
              <Globe className="h-3.5 w-3.5 text-[#4A4766]" />
              <span>{lang === "mr" ? "MR" : "EN"}</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>
            {openMenu === "lang" && (
              <div className="absolute right-0 top-full z-50 mt-1.5 w-28 rounded-xl border border-[#E8E3F7] bg-white py-1 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setLang("en");
                    setOpenMenu(null);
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
                    setOpenMenu(null);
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

      {/* Bottom purple navigation bar */}
      <div className="hidden bg-gradient-to-r from-[#3A1A9C] via-[#4520B8] to-[#3A1A9C] text-white md:block">
        <div className="mx-auto flex h-[56px] max-w-none items-center justify-between gap-4 px-4 text-[13.5px] font-semibold tracking-[-0.01em] sm:px-6 lg:px-[28px] xl:text-[14.5px]">
          <nav className="flex items-center gap-4 lg:gap-5 xl:gap-6">
            {/* Our Services */}
            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu("services")}
                className="flex items-center gap-1 whitespace-nowrap text-white/95 transition hover:text-white"
              >
                <span>{navLabels.ourServices}</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-80" />
              </button>
              {openMenu === "services" && (
                <div className="absolute left-0 top-full z-50 mt-3 w-[440px] rounded-2xl border border-[#E8E3F7] bg-white p-3 text-[#17143A] shadow-xl">
                  <div className="mb-2 flex items-center justify-between px-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4520B8]">
                      {isMr ? "घरीच आरोग्य सेवा" : "Care at Home"}
                    </span>
                    <Link
                      href="/#homecare-services"
                      onClick={() => setOpenMenu(null)}
                      className="text-[11px] font-bold text-[#4520B8] hover:underline"
                    >
                      {isMr ? "सर्व सेवा पहा →" : "View all →"}
                    </Link>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ACTIVE_HOMECARE_SERVICES.map((svc) => (
                      <Link
                        key={svc.slug}
                        href={`/services/${svc.slug}`}
                        onClick={() => setOpenMenu(null)}
                        className="flex items-center gap-2.5 rounded-xl p-2 transition hover:bg-[#F5F2FF]"
                      >
                        <img
                          src={svc.image}
                          alt={isMr ? svc.titleMr : svc.title}
                          className="h-9 w-9 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-[#1B0A5C]">
                            {isMr ? svc.titleMr : svc.title}
                          </div>
                          <div className="truncate text-[10px] text-[#6B6785]">
                            {isMr ? svc.cardTagMr : svc.cardTag}
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <Link href="/services/long-term-care" className="whitespace-nowrap text-white/90 transition hover:text-white">
              {navLabels.longTermCare}
            </Link>
            <Link href="/services/home-visit" className="whitespace-nowrap text-white/90 transition hover:text-white">
              {navLabels.homeVisit}
            </Link>
            <Link
              href="/store"
              className={`whitespace-nowrap rounded-lg px-2.5 py-1 transition ${
                pathname?.startsWith("/store")
                  ? "bg-white/20 text-white"
                  : "text-white/90 hover:bg-white/10 hover:text-white"
              }`}
            >
              {navLabels.store}
            </Link>
            <Link
              href="/about"
              className={`whitespace-nowrap rounded-lg px-2.5 py-1 transition ${
                pathname === "/about"
                  ? "bg-white/20 text-white"
                  : "text-white/90 hover:bg-white/10 hover:text-white"
              }`}
            >
              {navLabels.about}
            </Link>
            <Link href="/safety" className="whitespace-nowrap text-white/90 transition hover:text-white">
              {navLabels.safety}
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-4 xl:gap-5">
            <Link
              href="/upload-prescription"
              className="hidden items-center gap-1.5 whitespace-nowrap text-white/90 transition hover:text-white xl:flex"
            >
              <Upload className="h-4 w-4" />
              <span>{navLabels.uploadRx}</span>
            </Link>
            <Link
              href="/coming-soon?page=lab-report"
              className="hidden items-center gap-1.5 whitespace-nowrap text-white/90 transition hover:text-white lg:flex"
            >
              <FlaskConical className="h-4 w-4" />
              <span>{navLabels.labReport}</span>
            </Link>

            {/* Cart */}
            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu("cart")}
                className="relative flex items-center gap-1.5 whitespace-nowrap text-white/95 transition hover:text-white"
                aria-label="Cart"
              >
                <span className="relative inline-flex items-center">
                  <ShoppingCart className="h-4 w-4" />
                  <span className="absolute -right-2 -top-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-[#3A1A9C] shadow-xs">
                    {cartCount}
                  </span>
                </span>
                <span className="hidden pl-1 lg:inline">{navLabels.cart}</span>
              </button>
              {openMenu === "cart" && (
                <div className="absolute right-0 top-full z-50 mt-3 w-80 rounded-2xl border border-[#E8E3F7] bg-white p-4 text-[#17143A] shadow-2xl">
                  <div className="flex items-center justify-between border-b border-[#F1EEFA] pb-2.5">
                    <span className="text-sm font-bold text-[#1B0A5C]">
                      {navLabels.cart} ({cartCount})
                    </span>
                    {cartEntries.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCartEntries(clearCart())}
                        className="text-[11px] font-semibold text-[#6B6785] hover:text-red-600"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {cartEntries.length === 0 ? (
                    <div className="py-6 text-center">
                      <ShoppingBag className="mx-auto h-7 w-7 text-[#A78BFF]" />
                      <p className="mt-2 text-xs font-medium text-[#6B6785]">
                        {isMr ? "तुमचे कार्ट रिकामे आहे." : "Your cart is empty."}
                      </p>
                      <Link
                        href="/store"
                        onClick={() => setOpenMenu(null)}
                        className="mt-3 inline-block rounded-full bg-[#4520B8] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#3A1A9C]"
                      >
                        {isMr ? "स्टोअर पहा" : "Browse Store"}
                      </Link>
                    </div>
                  ) : (
                    <>
                      <div className="mt-3 max-h-56 space-y-2.5 overflow-y-auto">
                        {cartEntries.map((entry) => {
                          const p = catalogMap[entry.id];
                          return (
                            <div
                              key={entry.id}
                              className="flex items-center justify-between gap-2 rounded-xl bg-[#FAF9FE] px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-bold text-[#17143A]">
                                  {p ? p.name : `Product #${entry.id}`}
                                </div>
                                <div className="text-[11px] text-[#6B6785]">
                                  {p ? `₹${p.price.toLocaleString("en-IN")}` : "Live price at checkout"} × {entry.qty}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setCartEntries(removeFromCart(entry.id))}
                                className="rounded-lg p-1 text-[#6B6785] hover:bg-white hover:text-red-600"
                                aria-label="Remove item"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      {cartTotal > 0 && (
                        <div className="mt-3 flex items-center justify-between border-t border-[#F1EEFA] pt-3">
                          <span className="text-xs font-semibold text-[#6B6785]">Estimated Total</span>
                          <span className="text-sm font-extrabold text-[#1B0A5C]">
                            ₹{cartTotal.toLocaleString("en-IN")}
                          </span>
                        </div>
                      )}
                      <Link
                        href="/store?checkout=1"
                        onClick={() => setOpenMenu(null)}
                        className="mt-3 block w-full rounded-xl bg-[#4520B8] px-3 py-2 text-center text-xs font-bold text-white hover:bg-[#3A1A9C]"
                      >
                        {isMr ? "चेकआउटसाठी स्टोअरवर जा" : "Review Cart & Checkout"}
                      </Link>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Login OR First name + Go to dashboard */}
            {session ? (
              <div className="flex items-center gap-2">
                <span className="hidden items-center gap-1 text-xs font-semibold text-white/95 lg:inline-flex">
                  <User className="h-3.5 w-3.5" />
                  {session.firstName}
                </span>
                <Link
                  href={getRoleHomePath(session.role)}
                  className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-bold text-[#3A1A9C] shadow-xs transition hover:bg-[#F3EFFE]"
                >
                  {navLabels.dashboard}
                </Link>
              </div>
            ) : (
              <Link
                href="/login"
                className="rounded-lg bg-white px-4 py-1.5 text-xs font-bold text-[#3A1A9C] shadow-xs transition hover:bg-[#F3EFFE]"
              >
                {navLabels.login}
              </Link>
            )}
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
                maxLength={100}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={navLabels.searchPlaceholder}
                className="w-full rounded-lg border border-[#DDD6F3] bg-[#F8F6FE] py-2 pl-9 pr-4 text-sm text-[#17143A]"
              />
            </div>
          </form>

          <div className="space-y-1">
            {ACTIVE_HOMECARE_SERVICES.map((svc) => (
              <Link
                key={svc.slug}
                href={`/services/${svc.slug}`}
                onClick={() => setMobileOpen(false)}
                className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
              >
                {isMr ? svc.titleMr : svc.title}
              </Link>
            ))}
            <Link
              href="/store"
              onClick={() => setMobileOpen(false)}
              className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
            >
              {navLabels.store} ({cartCount})
            </Link>
            <Link
              href="/about"
              onClick={() => setMobileOpen(false)}
              className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
            >
              {navLabels.about}
            </Link>
            <Link
              href="/safety"
              onClick={() => setMobileOpen(false)}
              className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
            >
              {navLabels.safety}
            </Link>
            <Link
              href="/upload-prescription"
              onClick={() => setMobileOpen(false)}
              className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
            >
              {navLabels.uploadRx}
            </Link>
            <Link
              href="/coming-soon?page=lab-report"
              onClick={() => setMobileOpen(false)}
              className="block rounded-xl px-3 py-2 text-sm font-semibold text-[#1B0A5C] hover:bg-[#F5F2FF]"
            >
              {navLabels.labReport}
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
            {session ? (
              <Link
                href={getRoleHomePath(session.role)}
                onClick={() => setMobileOpen(false)}
                className="flex-1 rounded-full bg-[#5B2FD6] px-4 py-2 text-center text-sm font-semibold text-white"
              >
                {session.firstName} · {navLabels.dashboard}
              </Link>
            ) : (
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="flex-1 rounded-full bg-[#5B2FD6] px-4 py-2 text-center text-sm font-semibold text-white"
              >
                {navLabels.login}
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
