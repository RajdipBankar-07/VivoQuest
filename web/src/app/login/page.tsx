"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, HeartPulse, ShieldCheck, Stethoscope } from "lucide-react";
import { VivoQuestLogo } from "@/components/AppShell";
import { Button, Input } from "@/components/ui";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("admin@vivoquest.com");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Login failed");
        return;
      }
      localStorage.setItem("vq_token", data.access_token);
      localStorage.setItem("vq_user", JSON.stringify(data.user));
      const role = data.user?.role;
      const dest =
        role === "doctor"
          ? "/doctor"
          : role === "nurse"
            ? "/nurse"
            : role === "patient"
              ? "/patient"
              : role === "family"
                ? "/family"
                : "/admin";
      router.push(dest);
    } catch {
      setError("Could not connect to backend");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#F4F7FA]">
      {/* Left calm healthcare panel */}
      <div className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-teal-800 via-teal-700 to-cyan-800 p-12 text-white">
        <VivoQuestLogo light />

        <div className="max-w-md space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-sm font-medium">
            <HeartPulse className="h-4 w-4" />
            Post-Discharge Home Care
          </div>
          <h1 className="text-3xl font-bold leading-tight">
            Coordinated home recovery for patients, families, nurses, and doctors.
          </h1>
          <p className="text-base text-teal-100">
            Track scheduled nurse visits, review doctor-approved care plans, and monitor recovery vitals in one secure place.
          </p>

          <div className="grid grid-cols-2 gap-4 pt-4">
            <div className="rounded-xl bg-white/10 p-4 backdrop-blur-xs">
              <Stethoscope className="h-5 w-5 text-teal-200" />
              <div className="mt-2 text-sm font-semibold">Doctor Oversight</div>
              <div className="mt-0.5 text-sm text-teal-100/90">Approved plans &amp; trend alerts</div>
            </div>
            <div className="rounded-xl bg-white/10 p-4 backdrop-blur-xs">
              <ShieldCheck className="h-5 w-5 text-teal-200" />
              <div className="mt-2 text-sm font-semibold">Privacy First</div>
              <div className="mt-0.5 text-sm text-teal-100/90">Role-based access &amp; audit logs</div>
            </div>
          </div>
        </div>

        <div className="text-sm text-teal-100/80">
          VivoQuest Care Platform • Secure Clinical Portal
        </div>
      </div>

      {/* Right clean login form */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="mb-6 lg:hidden">
            <VivoQuestLogo />
          </div>

          <h2 className="text-2xl font-bold text-slate-900">Sign in to VivoQuest</h2>
          <p className="mt-1 text-[15px] text-slate-600">
            Enter your email and password to access your portal.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <Input
              id="email"
              label="Email address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@vivoquest.com"
              required
            />

            <Input
              id="password"
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={loading}
              loadingText="Please wait..."
              className="w-full mt-2"
            >
              Sign in
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
