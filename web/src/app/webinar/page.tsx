"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, Calendar, Clock, Video } from "lucide-react";
import { LandingNavbar } from "@/components/landing/LandingNavbar";

const WEBINARS = [
  {
    title: "Post-Discharge Care at Home: Best Practices for Families",
    date: "Upcoming • Saturday",
    time: "11:00 AM IST",
    desc: "Learn how to track vitals, manage medicine schedules, and spot warning signs early after hospital discharge.",
  },
  {
    title: "Coordinating Nurses, Doctors & Family Care Circles",
    date: "Upcoming • Wednesday",
    time: "6:00 PM IST",
    desc: "A practical walkthrough of structured home care plans, visit reports, and privacy-first family updates.",
  },
];

export default function WebinarPage() {
  return (
    <div className="min-h-screen bg-[#0B261B] text-white">
      <LandingNavbar />

      <main className="max-w-5xl mx-auto px-6 lg:px-8 pt-28 pb-20">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-amber-300 hover:text-amber-200 mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to home
        </Link>

        <div className="space-y-3 mb-12">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white/10 text-amber-300 text-sm">
            <Video className="w-4 h-4" />
            VivoQuest Webinars
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold">
            Live Learning for Families &amp; Care Teams
          </h1>
          <p className="text-white/75 max-w-2xl">
            Join clinicians and care coordinators for practical sessions on safe home recovery.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {WEBINARS.map((w) => (
            <div
              key={w.title}
              className="rounded-2xl bg-white/5 border border-white/10 p-6 space-y-4"
            >
              <h2 className="text-xl font-semibold">{w.title}</h2>
              <div className="flex flex-wrap gap-4 text-sm text-amber-300">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" /> {w.date}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4" /> {w.time}
                </span>
              </div>
              <p className="text-sm text-white/75 leading-relaxed">{w.desc}</p>
              <Link
                href="/#early-access"
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-full text-sm font-semibold text-white"
                style={{ backgroundColor: "#D97706" }}
              >
                Register via Early Access
              </Link>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
