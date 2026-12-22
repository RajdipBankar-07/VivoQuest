"use client";

import React from "react";
import { Loader2 } from "lucide-react";

type Variant = "primary" | "secondary" | "danger" | "ghost";
type Size = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  loadingText?: string;
}

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    "bg-[#4520B8] text-white hover:bg-[#3A1A9C] border border-transparent shadow-xs focus-visible:ring-[#4520B8]",
  secondary:
    "bg-white text-[#17143A] hover:bg-[#F7F5FF] border border-[#DDD6F3] shadow-xs focus-visible:ring-[#4520B8]",
  danger:
    "bg-[#B42318] text-white hover:bg-[#912018] border border-transparent shadow-xs focus-visible:ring-[#B42318]",
  ghost:
    "bg-transparent text-[#4A4766] hover:bg-[#F3EFFE] hover:text-[#3A1A9C] border border-transparent focus-visible:ring-[#4520B8]",
};

const SIZE_CLASSES: Record<Size, string> = {
  sm: "px-3 py-1.5 text-xs sm:text-sm",
  md: "px-4 py-2 text-sm",
  lg: "px-5 py-2.5 text-[15px]",
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  loadingText,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      <span>{loading && loadingText ? loadingText : children}</span>
    </button>
  );
}
