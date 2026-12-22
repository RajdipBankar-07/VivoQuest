"use client";

import React from "react";
import { TrendingDown, TrendingUp } from "lucide-react";

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && (
          <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#4520B8]">
            {eyebrow}
          </div>
        )}
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#17143A] sm:text-[28px]">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-[#667085]">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Card({
  title,
  subtitle,
  action,
  className = "",
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-[20px] border border-[#E8E3F7] bg-white p-6 shadow-[0_8px_30px_rgba(43,21,135,0.04)] ${className}`}
    >
      {(title || subtitle || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-base font-bold text-[#17143A] sm:text-lg">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-[#667085] sm:text-sm">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

export function ChartCard({
  title,
  subtitle,
  action,
  summaryText,
  className = "",
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  summaryText?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card title={title} subtitle={subtitle} action={action} className={className}>
      {summaryText && <p className="sr-only">{summaryText}</p>}
      {children}
    </Card>
  );
}

export function KpiCard({
  label,
  value,
  changeLabel,
  tone = "neutral",
  sparkline,
  icon,
}: {
  label: string;
  value: string | number;
  changeLabel?: string;
  tone?: "success" | "danger" | "warning" | "neutral";
  sparkline?: number[];
  icon?: React.ReactNode;
}) {
  const chipClasses = {
    success: "bg-[#ECFDF3] text-[#18845B]",
    danger: "bg-[#FEF3F2] text-[#B42318]",
    warning: "bg-[#FFFAEB] text-[#8A4B00]",
    neutral: "bg-[#F3EFFE] text-[#4520B8]",
  }[tone];

  let pathD = "";
  if (sparkline && sparkline.length >= 2) {
    const max = Math.max(...sparkline, 1);
    const min = Math.min(...sparkline, 0);
    const span = max - min || 1;
    pathD = sparkline
      .map((v, i) => {
        const x = (i / (sparkline.length - 1)) * 72;
        const y = 22 - ((v - min) / span) * 18;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }

  return (
    <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-[0_8px_30px_rgba(43,21,135,0.04)] transition hover:border-[#C9B8FF]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#667085]">{label}</span>
        {icon && (
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F3EFFE] text-[#4520B8]">
            {icon}
          </span>
        )}
      </div>

      <div className="mt-2.5 text-[28px] font-extrabold leading-none tracking-tight text-[#17143A]">
        {value}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        {changeLabel ? (
          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${chipClasses}`}>
            {changeLabel}
          </span>
        ) : (
          <span />
        )}
        {pathD && (
          <svg width="72" height="24" viewBox="0 0 72 24" fill="none" aria-hidden="true">
            <path d={pathD} stroke="#6D42E8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
    </div>
  );
}

export function StatCard({
  label,
  value,
  trend,
  trendDirection = "up",
  icon,
}: {
  label: string;
  value: string | number;
  trend?: string;
  trendDirection?: "up" | "down";
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-[20px] border border-[#E8E3F7] bg-white p-5 shadow-[0_8px_30px_rgba(43,21,135,0.04)]">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">{label}</span>
        {icon && (
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3EFFE] text-[#4520B8]">
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-extrabold text-[#17143A]">{value}</span>
        {trend && (
          <span
            className={`inline-flex items-center gap-1 text-xs font-bold ${
              trendDirection === "up" ? "text-[#18845B]" : "text-[#8A4B00]"
            }`}
          >
            {trendDirection === "up" ? (
              <TrendingUp className="h-4 w-4" />
            ) : (
              <TrendingDown className="h-4 w-4" />
            )}
            {trend}
          </span>
        )}
      </div>
    </div>
  );
}
