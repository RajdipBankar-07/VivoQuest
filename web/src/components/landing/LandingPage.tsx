"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Building2,
  Heart,
  Leaf,
  Shield,
  Sparkles,
  Users,
} from "lucide-react";
import { LandingNavbar } from "./LandingNavbar";
import { API_URL, APP_DOWNLOAD_URL, getAdminSession, getRoleHomePath } from "@/lib/adminAuth";

export function LandingPage() {
  const [dashboardHref, setDashboardHref] = useState<string | null>(null);
  const [leadName, setLeadName] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadMsg, setLeadMsg] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [leadBusy, setLeadBusy] = useState(false);
  const [leadDone, setLeadDone] = useState("");
  const [leadError, setLeadError] = useState("");

  async function handleEarlyAccessSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (leadBusy) return;
    setLeadError("");
    setLeadDone("");
    setLeadBusy(true);
    try {
      const res = await fetch(`${API_URL}/public/early-access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: leadName,
          email: leadEmail,
          phone: leadPhone,
          message: leadMsg,
          website: honeypot,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLeadError(data.detail || "Could not submit request");
        return;
      }
      setLeadDone(data.message || "Thank you! We will be in touch soon.");
      setLeadName("");
      setLeadEmail("");
      setLeadPhone("");
      setLeadMsg("");
    } catch {
      setLeadError("Could not connect to server. Please try again.");
    } finally {
      setLeadBusy(false);
    }
  }

  useEffect(() => {
    const s = getAdminSession();
    if (s) setDashboardHref(getRoleHomePath(s.role));
  }, []);

  const features = [
    {
      icon: Activity,
      title: "Connected Home Vitals",
      desc: "Track blood pressure, pulse, SpO2, sugar, and temperature with doctor-configured alerts.",
    },
    {
      icon: Users,
      title: "Care Circle Sync",
      desc: "Patients, assigned nurses, doctors, and permitted family stay aligned in one secure circle.",
    },
    {
      icon: Shield,
      title: "Privacy & Role Control",
      desc: "Patients control what family members can see. Every action is audited and protected.",
    },
    {
      icon: Heart,
      title: "Post-Discharge Recovery",
      desc: "Structured home visits, nurse reports, medicine reminders, and approved care plans.",
    },
  ];

  return (
    <div className="min-h-screen bg-[#0B261B] text-white">
      <LandingNavbar />

      {/* HERO */}
      <section className="relative pt-32 pb-24 px-6 lg:px-8 overflow-hidden bg-gradient-to-b from-[#0F3424] via-[#0B261B] to-[#0B261B]">
        <div className="max-w-5xl mx-auto text-center space-y-6">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 border border-white/15 text-sm text-amber-300">
            <Sparkles className="w-4 h-4" />
            <span>Care, Closer to Home</span>
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-tight">
            Coordinated Home Care{" "}
            <em className="block italic font-semibold" style={{ color: "#D97706" }}>
              Built for Families &amp; Clinicians
            </em>
          </h1>

          <p className="max-w-2xl mx-auto text-base sm:text-lg text-white/75 leading-relaxed">
            VivoQuest connects patients, visiting nurses, doctors, and family members in a single
            secure platform for post-discharge recovery and ongoing home care.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
            <Link
              href={dashboardHref || "/login"}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full text-sm font-semibold text-white transition-all hover:brightness-110"
              style={{ backgroundColor: "#D97706" }}
            >
              {dashboardHref ? "Go to my dashboard" : "Login to VivoQuest"}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href={APP_DOWNLOAD_URL}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full text-sm font-semibold text-white/90 border border-white/25 hover:bg-white/10 transition-colors"
            >
              Download Mobile App
            </a>
          </div>
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="py-20 px-6 lg:px-8 bg-[#0E3122]">
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-3xl font-bold">One Platform. Every Care Role.</h2>
            <p className="mt-3 text-white/70">
              Role-based access tailored for patients, family caregivers, field nurses, doctors, and
              operations teams.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="rounded-2xl bg-white/5 border border-white/10 p-6 space-y-3"
                >
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center"
                    style={{ backgroundColor: "rgba(217, 119, 6, 0.18)" }}
                  >
                    <Icon className="w-5 h-5" style={{ color: "#F59E0B" }} />
                  </div>
                  <h3 className="text-lg font-semibold">{f.title}</h3>
                  <p className="text-sm text-white/70 leading-relaxed">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ABOUT */}
      <section id="about" className="py-20 px-6 lg:px-8 bg-[#0B261B]">
        <div className="max-w-4xl mx-auto text-center space-y-5">
          <h2 className="text-3xl font-bold">Why VivoQuest</h2>
          <p className="text-white/75 text-base sm:text-lg leading-relaxed">
            Recovery does not end at hospital discharge. VivoQuest brings structured nurse visits,
            live vital tracking, approved care plans, and transparent family updates together—so
            loved ones feel confident and clinicians stay informed.
          </p>
        </div>
      </section>

      {/* PARTNERS */}
      <section id="partners" className="py-16 px-6 lg:px-8 bg-[#0E3122] border-t border-white/10">
        <div className="max-w-4xl mx-auto text-center space-y-4">
          <div className="inline-flex items-center gap-2 text-amber-300 text-sm font-medium">
            <Building2 className="w-4 h-4" />
            <span>Hospitals &amp; Care Partners</span>
          </div>
          <h2 className="text-2xl font-bold">Partner with VivoQuest</h2>
          <p className="text-white/70 text-sm sm:text-base">
            Coordinate post-discharge home visits and remote follow-ups with your clinical teams.
          </p>
        </div>
      </section>

      {/* EARLY ACCESS FORM (DB-backed, no Firebase, honeypot + rate limit) */}
      <section id="early-access" className="py-20 px-6 lg:px-8 bg-[#0B261B] border-t border-white/10">
        <div className="max-w-xl mx-auto">
          <div className="text-center space-y-2 mb-8">
            <h2 className="text-3xl font-bold">Request Early Access</h2>
            <p className="text-white/70 text-sm sm:text-base">
              Leave your details and our care team will reach out.
            </p>
          </div>
          <form
            onSubmit={handleEarlyAccessSubmit}
            className="rounded-2xl bg-white/5 border border-white/10 p-6 sm:p-8 space-y-4"
          >
            {/* Hidden honeypot field for spam bots */}
            <input
              type="text"
              name="website"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              className="hidden"
              aria-hidden="true"
            />
            {leadDone && (
              <div className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-4 py-3 text-sm text-emerald-200">
                {leadDone}
              </div>
            )}
            {leadError && (
              <div className="rounded-lg bg-red-500/20 border border-red-400/40 px-4 py-3 text-sm text-red-200">
                {leadError}
              </div>
            )}
            <input
              type="text"
              required
              placeholder="Full name"
              value={leadName}
              onChange={(e) => setLeadName(e.target.value)}
              className="w-full rounded-xl bg-white/10 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-amber-400"
            />
            <input
              type="email"
              required
              placeholder="Email address"
              value={leadEmail}
              onChange={(e) => setLeadEmail(e.target.value)}
              className="w-full rounded-xl bg-white/10 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-amber-400"
            />
            <input
              type="tel"
              placeholder="Phone number (optional)"
              value={leadPhone}
              onChange={(e) => setLeadPhone(e.target.value)}
              className="w-full rounded-xl bg-white/10 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-amber-400"
            />
            <textarea
              rows={3}
              placeholder="How can we help? (optional)"
              value={leadMsg}
              onChange={(e) => setLeadMsg(e.target.value)}
              className="w-full rounded-xl bg-white/10 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={leadBusy}
              className="w-full py-3.5 rounded-full text-sm font-semibold text-white transition-all hover:brightness-110 disabled:opacity-60"
              style={{ backgroundColor: "#D97706" }}
            >
              {leadBusy ? "Submitting..." : "Request Early Access"}
            </button>
          </form>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="py-10 px-6 lg:px-8 bg-[#071A12] border-t border-white/10">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-white/60">
          <div className="flex items-center gap-2">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center"
              style={{ backgroundColor: "#D97706" }}
            >
              <Leaf className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />
            </div>
            <span className="text-white font-semibold">
              Vivo<span style={{ color: "#D97706" }}>Quest</span>
            </span>
          </div>
          <div>© {new Date().getFullYear()} VivoQuest. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
}
