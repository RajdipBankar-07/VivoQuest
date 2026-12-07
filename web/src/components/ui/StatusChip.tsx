"use client";

import React from "react";

type BadgeTone = "success" | "warning" | "danger" | "info" | "neutral";

const TONE_CLASSES: Record<BadgeTone, string> = {
  success: "bg-emerald-50 text-emerald-800 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  danger: "bg-red-50 text-red-800 border-red-200",
  info: "bg-blue-50 text-blue-800 border-blue-200",
  neutral: "bg-slate-100 text-slate-700 border-slate-200",
};

export function Badge({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-semibold ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

const STATUS_MAP: Record<string, { label: string; tone: BadgeTone }> = {
  COMPLETED: { label: "Completed", tone: "success" },
  APPROVED: { label: "Approved", tone: "success" },
  CONFIRMED: { label: "Confirmed", tone: "success" },
  ADJUSTED: { label: "Adjusted", tone: "info" },
  SETTLED: { label: "Settled", tone: "success" },
  WITHDRAWN: { label: "Withdrawn", tone: "neutral" },
  PENDING_REVIEW: { label: "Pending Confirmation", tone: "warning" },
  PENDING: { label: "Pending", tone: "warning" },
  OPEN: { label: "Open", tone: "warning" },
  PROPOSED: { label: "Proposed", tone: "warning" },
  NURSE_ACCEPTED: { label: "Nurse Accepted", tone: "info" },
  PATIENT_ACCEPTED: { label: "Patient Accepted", tone: "info" },
  RESCHEDULE_REQUESTED: { label: "Reschedule Requested", tone: "warning" },
  DRAFT: { label: "Draft", tone: "warning" },
  REJECTED: { label: "Rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "danger" },
  UNASSIGNED: { label: "Unassigned", tone: "neutral" },
};

export function StatusChip({ status }: { status: string }) {
  const key = (status || "").toUpperCase();
  const cfg = STATUS_MAP[key] || { label: status || "Unknown", tone: "neutral" as BadgeTone };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}
