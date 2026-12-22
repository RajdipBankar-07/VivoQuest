"use client";

import React from "react";

type BadgeTone = "success" | "warning" | "danger" | "info" | "neutral";

const TONE_CLASSES: Record<BadgeTone, string> = {
  success: "bg-[#ECFDF3] text-[#18845B] border-[#ABEFC6]",
  warning: "bg-[#FFFAEB] text-[#8A4B00] border-[#FEDF89]",
  danger: "bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]",
  info: "bg-[#F3EFFE] text-[#4520B8] border-[#DDD6F3]",
  neutral: "bg-[#F8F7FC] text-[#4A4766] border-[#E8E3F7]",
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
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

const STATUS_MAP: Record<string, { label: string; tone: BadgeTone }> = {
  COMPLETED: { label: "Completed", tone: "success" },
  APPROVED: { label: "Approved", tone: "success" },
  CONFIRMED: { label: "Confirmed", tone: "success" },
  PAID: { label: "Paid", tone: "success" },
  ADJUSTED: { label: "Adjusted", tone: "info" },
  SETTLED: { label: "Settled", tone: "success" },
  MATCHING: { label: "Matching", tone: "info" },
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
  UNMATCHED: { label: "Unmatched", tone: "danger" },
  REFUNDED: { label: "Refunded", tone: "neutral" },
  UNASSIGNED: { label: "Unassigned", tone: "neutral" },
};

export function StatusChip({ status }: { status: string }) {
  const key = (status || "").toUpperCase();
  const cfg = STATUS_MAP[key] || { label: status || "Unknown", tone: "neutral" as BadgeTone };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}
