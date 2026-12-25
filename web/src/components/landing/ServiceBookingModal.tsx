"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Loader2, X } from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { ACTIVE_HOMECARE_SERVICES } from "@/lib/servicesCatalog";
import { SITE_CONFIG } from "@/lib/siteConfig";
import { API_URL } from "@/lib/adminAuth";

export interface ServiceBookingModalProps {
  open: boolean;
  initialServiceSlug?: string;
  initialSubOption?: string;
  sourcePage?: string;
  onClose: () => void;
}

function getTodayIstDate(): string {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export function ServiceBookingModal({
  open,
  initialServiceSlug = "elder-care",
  initialSubOption = "Nursing",
  sourcePage = "/",
  onClose,
}: ServiceBookingModalProps) {
  const { lang } = useLanguage();
  const isMr = lang === "mr";

  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [serviceSlug, setServiceSlug] = useState(initialServiceSlug);
  const [subOption, setSubOption] = useState<"Nursing" | "Non-nursing">(
    initialSubOption === "Non-nursing" ? "Non-nursing" : "Nursing"
  );
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState<string>(SITE_CONFIG.SERVICE_CITIES[0]);
  const [consentAgreed, setConsentAgreed] = useState(false);
  const [website, setWebsite] = useState(""); // honeypot

  const [preferredDate, setPreferredDate] = useState(getTodayIstDate);
  const [timeWindow, setTimeWindow] = useState<"Morning" | "Afternoon" | "Evening">("Morning");
  const [contactMode, setContactMode] = useState<"Phone call" | "WhatsApp" | "Video call">("Phone call");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [resultData, setResultData] = useState<{ request_number: string; promise_text: string } | null>(null);

  useEffect(() => {
    if (open) {
      openerRef.current = document.activeElement as HTMLElement | null;
      setStep(1);
      setServiceSlug(initialServiceSlug || "elder-care");
      setSubOption(initialSubOption === "Non-nursing" ? "Non-nursing" : "Nursing");
      setPreferredDate(getTodayIstDate());
      setErrorMsg("");
      setResultData(null);
      setTimeout(() => {
        const firstInput = dialogRef.current?.querySelector<HTMLElement>(
          "input:not([tabindex='-1']), select, button"
        );
        firstInput?.focus();
      }, 20);
    } else if (openerRef.current) {
      openerRef.current.focus();
      openerRef.current = null;
    }
  }, [open, initialServiceSlug, initialSubOption]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedService =
    ACTIVE_HOMECARE_SERVICES.find((s) => s.slug === serviceSlug) || ACTIVE_HOMECARE_SERVICES[0];

  const handleStep1Next = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    if (name.trim().length < 2) {
      setErrorMsg(isMr ? "कृपया तुमचे नाव लिहा." : "Please enter your name.");
      return;
    }
    const digits = phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "").replace(/^0(?=\d{10}$)/, "");
    if (!/^[6-9]\d{9}$/.test(digits)) {
      setErrorMsg(
        isMr ? "कृपया १० अंकी भारतीय मोबाईल नंबर टाका." : "Please enter a valid 10-digit Indian mobile number."
      );
      return;
    }
    if (!consentAgreed) {
      setErrorMsg(
        isMr ? "पुढे जाण्यासाठी कृपया संमती चेकबॉक्स निवडा." : "Please agree to the contact consent checkbox."
      );
      return;
    }
    setPhone(digits);
    setStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/public/service-leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service_slug: selectedService.slug,
          sub_option: selectedService.hasSubOption ? subOption : "",
          name: name.trim(),
          phone: phone.trim(),
          city,
          preferred_date: preferredDate,
          time_window: timeWindow,
          contact_mode: contactMode,
          consent_agreed: consentAgreed,
          consent_text_version: "v1-2026-12",
          source_page: sourcePage,
          website,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || (isMr ? "विनंती पाठवता आली नाही." : "Could not submit your request."));
      }
      setResultData({
        request_number: data.request_number || "VQ-SL",
        promise_text:
          data.promise_text ||
          (isMr ? "आम्ही २ तासांत (सकाळी ८ ते रात्री ८) कॉल करू." : "We will call you within 2 hours (8 am to 8 pm)."),
      });
      setStep(3);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  };

  const stepLabels = isMr
    ? ["तुमची माहिती", "तारीख व वेळ", "पूर्ण"]
    : ["Your details", "Date and time", "Done"];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#17143A]/60 p-4 backdrop-blur-xs motion-safe:animate-[fadeIn_180ms_ease-out]"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-modal-title"
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl shadow-[#1B0A5C]/25 motion-safe:transition-transform"
        style={{ fontFamily: "var(--font-manrope), sans-serif" }}
      >
        {/* Lilac header matching design */}
        <div className="relative bg-[#F3EFFE] px-6 py-5 text-center">
          <button
            type="button"
            onClick={onClose}
            aria-label={isMr ? "मोडल बंद करा" : "Close booking modal"}
            className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-white/80 text-[#3A1A9C] hover:bg-white focus:outline-none focus:ring-2 focus:ring-[#4520B8]"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="text-sm font-extrabold text-[#4520B8]">VivoQuest</div>
          <h2 id="booking-modal-title" className="mt-0.5 text-xl font-extrabold text-[#17143A]">
            {step === 1 &&
              (isMr
                ? `${selectedService.titleMr} बुक करा`
                : `Book ${selectedService.title}`)}
            {step === 2 && (isMr ? "वेळ निवडा" : "Choose a time")}
            {step === 3 && (isMr ? `धन्यवाद, ${name.trim()}` : `Thank you, ${name.trim()}`)}
          </h2>
          <p className="mt-1 text-xs font-medium text-[#4A4766]">
            {isMr
              ? "आमची केअर टीम तुम्हाला कॉल करेल. आता कोणतेही पेमेंट नाही."
              : "Our care team will call you. No payment now."}
          </p>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-3 border-b border-[#ECE8F8] bg-white px-6 py-3 text-center">
          {stepLabels.map((lbl, idx) => {
            const num = idx + 1;
            const done = step > num;
            const active = step === num;
            return (
              <div key={lbl} className="flex flex-col items-center gap-1">
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                    done
                      ? "bg-[#18845B] text-white"
                      : active
                      ? "bg-[#4520B8] text-white"
                      : "bg-[#EFEBF9] text-[#4A4766]"
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" /> : num}
                </span>
                <span className={`text-[11px] font-semibold ${active ? "text-[#17143A]" : "text-[#667085]"}`}>
                  {lbl}
                </span>
              </div>
            );
          })}
        </div>

        <div className="px-6 py-5">
          {errorMsg && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-xs font-semibold text-[#B42318]"
            >
              {errorMsg}
            </div>
          )}

          {step === 1 && (
            <form onSubmit={handleStep1Next} className="space-y-3.5" noValidate>
              {/* Offscreen honeypot */}
              <input
                type="text"
                name="website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="pointer-events-none fixed -left-[9999px] h-0 w-0 opacity-0"
              />

              <div>
                <label htmlFor="bk-service" className="block text-xs font-bold text-[#17143A]">
                  {isMr ? "सेवा" : "Service"}
                </label>
                <select
                  id="bk-service"
                  value={serviceSlug}
                  onChange={(e) => setServiceSlug(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-[#D9D2EE] bg-[#FAF9FE] px-3 text-sm font-medium text-[#17143A] focus:border-[#4520B8] focus:outline-none focus:ring-2 focus:ring-[#4520B8]/25"
                >
                  {ACTIVE_HOMECARE_SERVICES.map((svc) => (
                    <option key={svc.slug} value={svc.slug}>
                      {isMr ? svc.titleMr : svc.title}
                    </option>
                  ))}
                </select>
              </div>

              {selectedService.hasSubOption && (
                <div>
                  <span className="block text-xs font-bold text-[#17143A]">
                    {isMr ? "प्रकार निवडा" : "Care type"}
                  </span>
                  <div className="mt-1.5 flex gap-2">
                    {(["Nursing", "Non-nursing"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setSubOption(opt)}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#4520B8] ${
                          subOption === opt
                            ? "bg-[#4520B8] text-white"
                            : "bg-[#F3EFFE] text-[#3A1A9C] hover:bg-[#EAE4FF]"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="bk-name" className="block text-xs font-bold text-[#17143A]">
                  {isMr ? "तुमचे नाव *" : "Name *"}
                </label>
                <input
                  id="bk-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isMr ? "तुमचे पूर्ण नाव" : "Your name"}
                  className="mt-1 h-11 w-full rounded-xl border border-[#D9D2EE] px-3 text-sm text-[#17143A] focus:border-[#4520B8] focus:outline-none focus:ring-2 focus:ring-[#4520B8]/25"
                />
              </div>

              <div>
                <label htmlFor="bk-phone" className="block text-xs font-bold text-[#17143A]">
                  {isMr ? "मोबाईल नंबर *" : "Mobile number *"}
                </label>
                <input
                  id="bk-phone"
                  type="tel"
                  inputMode="numeric"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={isMr ? "१० अंकी मोबाईल नंबर" : "10-digit number"}
                  className="mt-1 h-11 w-full rounded-xl border border-[#D9D2EE] px-3 text-sm text-[#17143A] focus:border-[#4520B8] focus:outline-none focus:ring-2 focus:ring-[#4520B8]/25"
                />
              </div>

              <div>
                <label htmlFor="bk-city" className="block text-xs font-bold text-[#17143A]">
                  {isMr ? "शहर *" : "City *"}
                </label>
                <select
                  id="bk-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-[#D9D2EE] bg-white px-3 text-sm text-[#17143A] focus:border-[#4520B8] focus:outline-none focus:ring-2 focus:ring-[#4520B8]/25"
                >
                  {SITE_CONFIG.SERVICE_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl bg-[#FAF9FE] p-3">
                <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#344054]">
                  <input
                    type="checkbox"
                    checked={consentAgreed}
                    onChange={(e) => setConsentAgreed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#D9D2EE] text-[#4520B8] focus:ring-[#4520B8]"
                  />
                  <span>
                    {isMr ? (
                      <>
                        या विनंतीबद्दल VivoQuest मला कॉल किंवा WhatsApp द्वारे संपर्क साधू शकते यास माझी संमती आहे.{" "}
                        <Link href="/safety" className="font-bold text-[#4520B8] underline">
                          गोपनीयता माहिती
                        </Link>
                      </>
                    ) : (
                      <>
                        I agree that VivoQuest may contact me by call or WhatsApp about this request.{" "}
                        <Link href="/safety" className="font-bold text-[#4520B8] underline">
                          Privacy notice
                        </Link>
                      </>
                    )}
                  </span>
                </label>
                <p className="mt-1.5 pl-6 text-[11px] font-semibold text-[#667085]">
                  {isMr ? "कृपया येथे कोणतीही वैद्यकीय माहिती लिहू नका." : "Please do not enter medical details here."}
                </p>
              </div>

              <button
                type="submit"
                className="h-12 w-full rounded-xl bg-[#4520B8] text-sm font-bold text-white shadow-md shadow-[#4520B8]/20 transition hover:bg-[#3A1A9C] focus:outline-none focus:ring-2 focus:ring-[#4520B8] focus:ring-offset-2"
              >
                {isMr ? "पुढे जा" : "Next"}
              </button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="bk-date" className="block text-xs font-bold text-[#17143A]">
                  {isMr ? "पसंतीची तारीख *" : "Preferred date *"}
                </label>
                <input
                  id="bk-date"
                  type="date"
                  min={getTodayIstDate()}
                  required
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-[#D9D2EE] px-3 text-sm text-[#17143A] focus:border-[#4520B8] focus:outline-none focus:ring-2 focus:ring-[#4520B8]/25"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-[#17143A]">
                  {isMr ? "वेळ *" : "Time *"}
                </span>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(
                    [
                      ["Morning", "सकाळ"],
                      ["Afternoon", "दुपार"],
                      ["Evening", "संध्याकाळ"],
                    ] as const
                  ).map(([val, mrLabel]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTimeWindow(val)}
                      className={`h-10 rounded-full text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#4520B8] ${
                        timeWindow === val
                          ? "bg-[#4520B8] text-white"
                          : "bg-[#F3EFFE] text-[#3A1A9C] hover:bg-[#EAE4FF]"
                      }`}
                    >
                      {isMr ? mrLabel : val}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold text-[#17143A]">
                  {isMr ? "आम्ही तुमच्याशी कसा संपर्क साधावा?" : "How should we reach you?"}
                </span>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(
                    [
                      ["Phone call", "फोन कॉल"],
                      ["WhatsApp", "WhatsApp"],
                      ["Video call", "व्हिडिओ कॉल"],
                    ] as const
                  ).map(([val, mrLabel]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setContactMode(val)}
                      className={`h-10 rounded-full text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#4520B8] ${
                        contactMode === val
                          ? "bg-[#4520B8] text-white"
                          : "bg-[#F3EFFE] text-[#3A1A9C] hover:bg-[#EAE4FF]"
                      }`}
                    >
                      {isMr ? mrLabel : val}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="h-12 w-24 rounded-xl border border-[#D9D2EE] bg-white text-sm font-bold text-[#3A1A9C] hover:bg-[#FAF9FE] focus:outline-none focus:ring-2 focus:ring-[#4520B8]"
                >
                  {isMr ? "मागे" : "Back"}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#4520B8] text-sm font-bold text-white shadow-md shadow-[#4520B8]/20 transition hover:bg-[#3A1A9C] disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#4520B8]"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isMr ? "कॉलची विनंती करा" : "Request a call"}
                </button>
              </div>
            </form>
          )}

          {step === 3 && resultData && (
            <div className="py-2 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#E6F7F0] text-[#18845B]">
                <Check className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-bold text-[#17143A]">{resultData.promise_text}</p>
              <div className="mt-3 inline-block rounded-xl bg-[#F3EFFE] px-4 py-2 text-xs font-bold text-[#3A1A9C]">
                {isMr ? "विनंती क्रमांक:" : "Request number:"} {resultData.request_number}
              </div>
              <p className="mt-4 text-xs text-[#667085]">
                {isMr
                  ? "तुम्हाला आमची सेवा आवडल्यास, आम्ही तुम्हाला VivoQuest अ‍ॅप मिळवण्यास मदत करू."
                  : "If you like our service, we will help you get the VivoQuest app."}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 h-12 w-full rounded-xl bg-[#4520B8] text-sm font-bold text-white transition hover:bg-[#3A1A9C] focus:outline-none focus:ring-2 focus:ring-[#4520B8]"
              >
                {isMr ? "बंद करा" : "Close"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
