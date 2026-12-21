"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, ShieldCheck, UserCheck } from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { useLanguage } from "@/i18n/LanguageContext";
import { API_URL } from "@/lib/adminAuth";

export default function SafetyPage() {
  const { t } = useLanguage();
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState(t.safety.form.categories[0]);
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/public/concerns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reporter_name: name,
          contact,
          city,
          category,
          description,
          website,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Could not submit your report. Please try again.");
        return;
      }
      setReferenceNumber(data.reference_number || "VQ-CON-RECEIVED");
    } catch {
      setError("Could not connect to server. Please try again later.");
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setName("");
    setContact("");
    setCity("");
    setDescription("");
    setWebsite("");
    setReferenceNumber("");
    setError("");
  }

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

        <div className="mt-6 max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F3EFFE] px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[#5B2FD6]">
            <ShieldCheck className="h-4 w-4" />
            {t.safety.eyebrow}
          </span>
          <h1
            className="mt-4 text-3xl font-bold tracking-tight text-[#1B0A5C] sm:text-4xl"
            style={{ fontFamily: "var(--font-poppins), sans-serif" }}
          >
            {t.safety.title}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#4A4766]">{t.safety.subtitle}</p>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {t.safety.pillars.map((pillar) => (
            <div
              key={pillar.title}
              className="rounded-2xl border border-[#E8E3F7] bg-white p-6 shadow-sm"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F3EFFE] text-[#5B2FD6]">
                <UserCheck className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-bold text-[#1B0A5C]">{pillar.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-[#4A4766]">{pillar.desc}</p>
            </div>
          ))}
        </div>

        {/* Report a concern form */}
        <section
          id="report-concern"
          className="mt-14 scroll-mt-24 rounded-3xl border border-[#E2DAF8] bg-white p-6 shadow-lg shadow-[#1B0A5C]/5 sm:p-10"
        >
          <div className="max-w-2xl">
            <h2
              className="text-2xl font-bold text-[#1B0A5C]"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              {t.safety.form.title}
            </h2>
            <p className="mt-2 text-sm text-[#4A4766]">{t.safety.form.subtitle}</p>
          </div>

          {referenceNumber ? (
            <div className="mt-8 rounded-2xl border border-[#B7EBCD] bg-[#F2FBF6] p-6">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#13694A]" />
                <div>
                  <h3 className="text-lg font-bold text-[#13694A]">{t.safety.form.successTitle}</h3>
                  <p className="mt-1 text-sm text-[#17143A]">{t.safety.form.successBody}</p>
                  <div className="mt-3 inline-block rounded-xl border border-[#B7EBCD] bg-white px-4 py-2 font-mono text-lg font-bold text-[#1B0A5C]">
                    {referenceNumber}
                  </div>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={resetForm}
                      className="rounded-full bg-[#5B2FD6] px-5 py-2 text-sm font-semibold text-white hover:bg-[#4520B8]"
                    >
                      {t.safety.form.another}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 grid gap-5 sm:grid-cols-2">
              {error && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:col-span-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Honeypot field — hidden from humans */}
              <div className="hidden" aria-hidden="true">
                <label>
                  Website
                  <input
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                </label>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#1B0A5C]">{t.safety.form.name}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] px-4 py-2.5 text-sm focus:border-[#5B2FD6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B2FD6]/15"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#1B0A5C]">{t.safety.form.contact}</label>
                <input
                  type="text"
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] px-4 py-2.5 text-sm focus:border-[#5B2FD6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B2FD6]/15"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#1B0A5C]">{t.safety.form.city}</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] px-4 py-2.5 text-sm focus:border-[#5B2FD6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B2FD6]/15"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#1B0A5C]">{t.safety.form.category}</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] px-4 py-2.5 text-sm focus:border-[#5B2FD6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B2FD6]/15"
                >
                  {t.safety.form.categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-semibold text-[#1B0A5C]">{t.safety.form.description}</label>
                <textarea
                  required
                  minLength={5}
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t.safety.form.descriptionPlaceholder}
                  className="mt-1.5 w-full rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] px-4 py-2.5 text-sm focus:border-[#5B2FD6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B2FD6]/15"
                />
              </div>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-full bg-[#5B2FD6] px-7 py-3 text-sm font-bold text-white shadow-md shadow-[#5B2FD6]/25 transition hover:bg-[#4520B8] disabled:opacity-60"
                >
                  {submitting ? t.safety.form.submitting : t.safety.form.submit}
                </button>
              </div>
            </form>
          )}
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
