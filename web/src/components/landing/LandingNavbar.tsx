"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Leaf, Menu, X } from "lucide-react";
import { getAdminSession, getRoleHomePath } from "@/lib/adminAuth";

export function LandingNavbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [dashboardHref, setDashboardHref] = useState<string | null>(null);

  useEffect(() => {
    const s = getAdminSession();
    if (s) {
      setDashboardHref(getRoleHomePath(s.role));
    }
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const navLinks = [
    { label: "Platform", href: "/#features" },
    { label: "Webinars", href: "/webinar" },
    { label: "About", href: "/#about" },
    { label: "Early Access", href: "/#early-access" },
  ];

  const ctaHref = dashboardHref || "/login";
  const ctaLabel = dashboardHref ? "Go to my dashboard" : "Login";

  return (
    <header
      className="fixed top-0 left-0 right-0 z-50 transition-all duration-300"
      style={{
        backgroundColor: scrolled ? "rgba(15, 52, 36, 0.97)" : "rgba(15, 52, 36, 0.25)",
        borderBottom: "1px solid rgba(255,255,255,0.08)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
      }}
    >
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="flex items-center justify-between h-[68px]">
          <Link href="/" className="flex items-center gap-2.5 flex-shrink-0">
            <div
              className="w-8 h-8 rounded-[10px] flex items-center justify-center"
              style={{ backgroundColor: "#D97706" }}
            >
              <Leaf className="w-4 h-4 text-white" strokeWidth={2.5} />
            </div>
            <span className="text-white text-lg font-semibold tracking-tight">
              Vivo<span style={{ color: "#D97706" }}>Quest</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7">
            {navLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                className="text-sm text-white/75 hover:text-white transition-colors"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-3">
            <Link
              href={ctaHref}
              className="text-sm font-semibold text-white px-5 py-2.5 rounded-full transition-all hover:brightness-110"
              style={{ backgroundColor: "#D97706" }}
            >
              {ctaLabel}
            </Link>
          </div>

          <button
            className="md:hidden w-9 h-9 flex items-center justify-center rounded-lg text-white/90 hover:bg-white/10"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle menu"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div
          className="md:hidden px-6 pb-5 pt-2 space-y-3 border-t border-white/10"
          style={{ backgroundColor: "rgba(15, 52, 36, 0.98)" }}
        >
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="block py-2 text-sm text-white/85 hover:text-white"
            >
              {link.label}
            </a>
          ))}
          <Link
            href={ctaHref}
            onClick={() => setMobileOpen(false)}
            className="block text-center text-sm font-semibold text-white px-5 py-2.5 rounded-full"
            style={{ backgroundColor: "#D97706" }}
          >
            {ctaLabel}
          </Link>
        </div>
      )}
    </header>
  );
}
