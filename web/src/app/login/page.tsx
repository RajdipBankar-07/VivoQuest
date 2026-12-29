"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, Globe, HeartPulse, ShieldCheck, Stethoscope } from "lucide-react";
import { AppStoreButtons } from "@/components/AppStoreButtons";
import { useLanguage } from "@/i18n/LanguageContext";
import { API_URL, getAdminSession, getRoleHomePath, touchSessionActivity } from "@/lib/adminAuth";
import styles from "./LoginPage.module.css";

export default function LoginPage() {
  const router = useRouter();
  const { lang, setLang } = useLanguage();
  const isMr = lang === "mr";

  const [mode, setMode] = useState<"login" | "forgot" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [error, setError] = useState("");
  const [appOnlyNotice, setAppOnlyNotice] = useState(false);
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  function getSafeNextPath(): string | null {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("next") || "";
    if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
    return null;
  }

  useEffect(() => {
    const s = getAdminSession();
    if (s) {
      const r = s.role.toLowerCase();
      if (r === "doctor" || r === "admin" || r === "care_coordinator") {
        router.replace(getSafeNextPath() || getRoleHomePath(r));
      }
    }
  }, [router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setAppOnlyNotice(false);
    setInfo("");
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/web-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (res.status === 403) {
        setAppOnlyNotice(true);
        setError(
          isMr
            ? "हे पोर्टल फक्त डॉक्टर, अ‍ॅडमिन आणि केअर कोऑर्डिनेटरसाठी आहे. कृपया VivoQuest अ‍ॅप डाउनलोड करा."
            : "This portal is for doctors, administrators, and care coordinators. Please download the VivoQuest app."
        );
        return;
      }
      if (!res.ok) {
        setError(data.detail || (isMr ? "लॉगिन अयशस्वी झाले" : "Invalid email or password"));
        return;
      }
      localStorage.setItem("vq_token", data.access_token);
      localStorage.setItem("vq_user", JSON.stringify(data.user));
      touchSessionActivity();
      const role = String(data.user?.role || "").toLowerCase();
      router.push(getSafeNextPath() || getRoleHomePath(role));
    } catch {
      setError(isMr ? "सर्व्हरशी संपर्क होऊ शकला नाही" : "Could not connect to server");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgot(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Could not request reset");
        return;
      }
      setInfo(data.message || "If the account exists, an OTP has been sent.");
      setMode("reset");
    } catch {
      setError("Could not connect to server");
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setInfo("");
    if (newPassword !== confirmNewPassword) {
      setError(isMr ? "दोन्ही पासवर्ड एकसारखे नाहीत" : "Both passwords must match");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp_code: otpCode, new_password: newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Password reset failed");
        return;
      }
      setInfo("Password updated. Sign in with your new password.");
      setPassword("");
      setOtpCode("");
      setNewPassword("");
      setConfirmNewPassword("");
      setMode("login");
    } catch {
      setError("Could not connect to server");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="grid min-h-screen w-full grid-cols-1 bg-[#F7F5FF] lg:grid-cols-2"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      {/* LEFT HALF — Animated healthcare background + gradient + clinical portal branding */}
      <section className="relative flex flex-col justify-center overflow-hidden bg-gradient-to-br from-[#3A1A9C] to-[#5B2FD8] px-8 py-10 text-white sm:px-12 lg:min-w-[520px] lg:px-14 lg:py-12">
        {/* Drifting healthcare background image */}
        <img
          src="/landing/login-bg.jpg"
          alt=""
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-50 ${styles.bgDrift}`}
        />
        {/* Subtle animated ECG pulse wave */}
        <svg
          viewBox="0 0 600 120"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute bottom-10 left-0 w-full opacity-30"
        >
          <path
            d="M0 65 H160 L185 65 L200 25 L220 100 L240 40 L255 65 H410 L435 65 L450 32 L468 92 L485 48 L500 65 H600"
            stroke="#E7DFFF"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={styles.ecgPath}
          />
        </svg>
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#A78BFF]/25 blur-3xl ${styles.orbFloat}`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-[#7B4DFF]/25 blur-3xl ${styles.orbFloatSlow}`}
        />

        <div className="relative z-10 mx-auto flex w-full max-w-[500px] flex-col gap-6">
          {/* Logo */}
          <Link
            href="/"
            className="inline-flex w-fit items-center gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <div className="flex h-[44px] w-[44px] items-center justify-center rounded-[12px] bg-white text-[#4520B8] shadow-md">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2">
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
              className="text-[24px] font-extrabold tracking-tight text-white"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              VivoQuest
            </span>
          </Link>

          {/* Portal Pill */}
          <div>
            <span className="inline-flex items-center gap-2 rounded-[20px] bg-white/16 px-4 py-1.5 text-[12px] font-extrabold uppercase tracking-[0.08em] text-white backdrop-blur-xs">
              <HeartPulse className="h-3.5 w-3.5 text-[#58E0A6]" />
              {isMr ? "डॉक्टर आणि अ‍ॅडमिन पोर्टल" : "DOCTOR AND ADMIN PORTAL"}
            </span>
          </div>

          {/* Headline */}
          <h1
            className="text-[40px] font-extrabold leading-[1.08] tracking-tight sm:text-[52px]"
            style={{ fontFamily: "var(--font-poppins), sans-serif" }}
          >
            {isMr ? "काळजी," : "Care,"}
            <span className="block text-[#CBB8FF]">
              {isMr ? "घराच्या अधिक जवळ" : "Closer to Home"}
            </span>
          </h1>

          {/* Subtitle */}
          <p className="max-w-[460px] text-[17px] leading-[28px] text-[#E7DFFF]">
            {isMr
              ? "डॉक्टरांनी मंजूर केलेले केअर प्लॅन तपासा, भेटी मंजूर करा आणि रिकव्हरी नोंदी एकाच सुरक्षित ठिकाणी पहा."
              : "Review doctor-approved care plans, approve visits and watch recovery readings in one secure place."}
          </p>

          {/* Two info cards */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="rounded-[18px] border border-white/15 bg-white/12 p-[18px] backdrop-blur-xs transition duration-300 hover:-translate-y-0.5 hover:bg-white/16">
              <Stethoscope className="h-5 w-5 text-white" aria-hidden="true" />
              <div className="mt-2.5 text-[15px] font-bold text-white">
                {isMr ? "डॉक्टरांचे निरीक्षण" : "Doctor oversight"}
              </div>
              <p className="mt-1 text-[13px] leading-snug text-[#E7DFFF]">
                {isMr ? "मंजूर प्लॅन आणि ट्रेंड अलर्ट्स" : "Approved plans and trend alerts"}
              </p>
            </div>
            <div className="rounded-[18px] border border-white/15 bg-white/12 p-[18px] backdrop-blur-xs transition duration-300 hover:-translate-y-0.5 hover:bg-white/16">
              <ShieldCheck className="h-5 w-5 text-white" aria-hidden="true" />
              <div className="mt-2.5 text-[15px] font-bold text-white">
                {isMr ? "गोपनीयतेला प्राधान्य" : "Privacy first"}
              </div>
              <p className="mt-1 text-[13px] leading-snug text-[#E7DFFF]">
                {isMr ? "रोल-आधारित अ‍ॅक्सेस आणि ऑडिट लॉग" : "Role-based access and audit logs"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* RIGHT HALF — Subtle dotted pattern + floating orbs + centered form */}
      <section className={`relative flex flex-col items-center justify-center overflow-hidden px-5 py-8 sm:px-8 lg:min-w-[440px] ${styles.rightPattern}`}>
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -right-16 top-10 h-72 w-72 rounded-full bg-[#D8CEFA]/55 blur-3xl ${styles.orbFloat}`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -left-16 bottom-10 h-72 w-72 rounded-full bg-[#E5DEFF]/75 blur-3xl ${styles.orbFloatSlow}`}
        />

        <div className={`relative z-10 w-full max-w-[440px] space-y-4 ${styles.cardEnter}`}>
          {/* White Sign-in Card */}
          <div className="rounded-[24px] border border-[#ECE8F8] bg-white p-7 shadow-[0_20px_50px_rgba(58,26,156,0.08)] transition duration-300 sm:p-8">
            <div className="flex items-center justify-between gap-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[#4520B8] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{isMr ? "मुख्यपृष्ठावर जा" : "Back to home"}</span>
              </Link>

              <button
                type="button"
                onClick={() => setLang(isMr ? "en" : "mr")}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D9D2EE] px-3 py-1 text-xs font-bold text-[#3A1A9C] transition hover:bg-[#F7F5FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8]"
                aria-label="Switch language"
              >
                <Globe className="h-3.5 w-3.5" />
                <span>{isMr ? "EN" : "मराठी"}</span>
              </button>
            </div>

            <h2
              className="mt-4 text-[28px] font-extrabold leading-tight tracking-tight text-[#17143A]"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              {mode === "login"
                ? isMr
                  ? "VivoQuest मध्ये साइन इन करा"
                  : "Sign in to VivoQuest"
                : mode === "forgot"
                ? isMr
                  ? "पासवर्ड रीसेट करा"
                  : "Reset password"
                : isMr
                ? "OTP आणि नवीन पासवर्ड टाका"
                : "Enter OTP & new password"}
            </h2>
            <p className="mt-1 text-[14.5px] text-[#4B5565]">
              {isMr ? "फक्त डॉक्टर आणि अ‍ॅडमिनिस्ट्रेटरसाठी." : "For doctors and administrators."}
            </p>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-[12px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800"
              >
                <p>{error}</p>
                {appOnlyNotice && (
                  <div className="mt-3">
                    <AppStoreButtons compact />
                  </div>
                )}
              </div>
            )}

            {info && (
              <div className="mt-4 rounded-[12px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
                {info}
              </div>
            )}

            {mode === "login" && (
              <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
                <div>
                  <label htmlFor="login-email" className="block text-[13.5px] font-bold text-[#17143A]">
                    {isMr ? "ईमेल पत्ता" : "Email address"}
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@vivoquest.com"
                    className="mt-1.5 h-[48px] w-full rounded-[12px] border border-[#D9D2EE] bg-white px-4 text-[15px] text-[#17143A] placeholder:text-[#667085] transition focus:border-[#4520B8] focus:outline-none focus:ring-2 focus:ring-[#4520B8]/25"
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-[13.5px] font-bold text-[#17143A]">
                    {isMr ? "पासवर्ड" : "Password"}
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isMr ? "तुमचा पासवर्ड टाका" : "Enter your password"}
                      className="h-[48px] w-full rounded-[12px] border border-[#D9D2EE] bg-white pl-4 pr-12 text-[15px] text-[#17143A] placeholder:text-[#667085] transition focus:border-[#4520B8] focus:outline-none focus:ring-2 focus:ring-[#4520B8]/25"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-1.5 top-1/2 flex h-[40px] w-[40px] -translate-y-1/2 items-center justify-center rounded-lg text-[#4B5565] transition hover:bg-[#F7F5FF] hover:text-[#17143A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8]"
                    >
                      {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setInfo("");
                      setAppOnlyNotice(false);
                      setMode("forgot");
                    }}
                    className="text-[13.5px] font-bold text-[#4520B8] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8]"
                  >
                    {isMr ? "पासवर्ड विसरलात?" : "Forgot password?"}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="h-[50px] w-full rounded-[14px] bg-[#4520B8] text-[16px] font-extrabold text-white shadow-md shadow-[#4520B8]/20 transition hover:-translate-y-0.5 hover:bg-[#3A1A9C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4520B8] focus-visible:ring-offset-2 disabled:opacity-60"
                >
                  {loading ? (isMr ? "साइन इन होत आहे..." : "Signing in...") : isMr ? "साइन इन करा" : "Sign in"}
                </button>
              </form>
            )}

            {mode === "forgot" && (
              <form onSubmit={handleForgot} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="forgot-email" className="block text-[13.5px] font-bold text-[#17143A]">
                    {isMr ? "ईमेल पत्ता" : "Email address"}
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@vivoquest.com"
                    className="mt-1.5 h-[48px] w-full rounded-[12px] border border-[#D9D2EE] bg-white px-4 text-[15px] text-[#17143A]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="h-[50px] w-full rounded-[14px] bg-[#4520B8] text-[16px] font-extrabold text-white transition hover:bg-[#3A1A9C] disabled:opacity-60"
                >
                  {loading ? "Sending..." : isMr ? "OTP पाठवा" : "Send reset OTP"}
                </button>
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  className="w-full text-center text-[13.5px] font-bold text-[#4520B8] hover:underline"
                >
                  {isMr ? "साइन इनवर परत जा" : "Back to Sign in"}
                </button>
              </form>
            )}

            {mode === "reset" && (
              <form onSubmit={handleReset} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="reset-otp" className="block text-[13.5px] font-bold text-[#17143A]">
                    OTP Code
                  </label>
                  <input
                    id="reset-otp"
                    type="text"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="mt-1.5 h-[48px] w-full rounded-[12px] border border-[#D9D2EE] bg-white px-4 text-[15px] text-[#17143A]"
                  />
                </div>
                <div>
                  <label htmlFor="reset-pass" className="block text-[13.5px] font-bold text-[#17143A]">
                    {isMr ? "नवीन पासवर्ड" : "New password"}
                  </label>
                  <input
                    id="reset-pass"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1.5 h-[48px] w-full rounded-[12px] border border-[#D9D2EE] bg-white px-4 text-[15px] text-[#17143A]"
                  />
                </div>
                <div>
                  <label htmlFor="reset-pass-confirm" className="block text-[13.5px] font-bold text-[#17143A]">
                    {isMr ? "नवीन पासवर्ड पुन्हा टाका" : "Confirm new password"}
                  </label>
                  <input
                    id="reset-pass-confirm"
                    type="password"
                    required
                    minLength={8}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="mt-1.5 h-[48px] w-full rounded-[12px] border border-[#D9D2EE] bg-white px-4 text-[15px] text-[#17143A]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="h-[50px] w-full rounded-[14px] bg-[#4520B8] text-[16px] font-extrabold text-white transition hover:bg-[#3A1A9C] disabled:opacity-60"
                >
                  {loading ? "Updating..." : isMr ? "पासवर्ड बदला" : "Update password"}
                </button>
              </form>
            )}
          </div>

          {/* Lilac App Box */}
          <div className="rounded-[20px] border border-[#DDD6F3] bg-[#EAE4FF] px-5 py-4">
            <h3 className="text-[15px] font-bold text-[#17143A]">
              {isMr
                ? "नर्सिंग स्टाफ, इतर कर्मचारी, रुग्ण किंवा कुटुंब?"
                : "Nursing staff, non-nursing staff, patient or family?"}
            </h3>
            <p className="mt-1 text-[13.5px] leading-snug text-[#3A1A9C]">
              {isMr
                ? "कृपया VivoQuest अ‍ॅप डाउनलोड करा आणि तिथे साइन इन करा. तुम्हाला या वेबसाइटवर साइन इन करण्याची गरज नाही."
                : "Please download the VivoQuest app and sign in there. You do not need to sign in on this website."}
            </p>
            <div className="mt-3">
              <AppStoreButtons />
            </div>
          </div>

          {/* Footer line */}
          <p className="text-center text-[12.5px] text-[#4B5565]">
            {isMr
              ? "VivoQuest केअर प्लॅटफॉर्म · सुरक्षित क्लिनिकल पोर्टल"
              : "VivoQuest Care Platform - Secure Clinical Portal"}
          </p>
        </div>
      </section>
    </div>
  );
}
