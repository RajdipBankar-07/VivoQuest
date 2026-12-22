"use client";

import React from "react";
import { Search } from "lucide-react";

const FIELD_BASE =
  "w-full rounded-xl border border-[#D9D2EE] bg-white px-3.5 py-2.5 text-sm text-[#17143A] placeholder:text-[#667085] transition-colors focus:border-[#4520B8] focus:outline-none focus:ring-2 focus:ring-[#4520B8]/15 disabled:bg-[#F7F5FF] disabled:text-[#667085]";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Input({ label, error, hint, id, className = "", ...rest }: InputProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-xs font-bold uppercase tracking-wide text-[#4A4766]">
          {label}
        </label>
      )}
      <input
        id={id}
        className={`${FIELD_BASE} ${error ? "border-[#B42318] focus:border-[#B42318] focus:ring-[#B42318]/15" : ""} ${className}`}
        {...rest}
      />
      {error && <p className="text-xs font-semibold text-[#B42318]">{error}</p>}
      {!error && hint && <p className="text-xs text-[#667085]">{hint}</p>}
    </div>
  );
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  options: { value: string; label: string }[];
}

export function Select({ label, error, options, id, className = "", ...rest }: SelectProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-xs font-bold uppercase tracking-wide text-[#4A4766]">
          {label}
        </label>
      )}
      <select
        id={id}
        className={`${FIELD_BASE} ${error ? "border-[#B42318]" : ""} ${className}`}
        {...rest}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <p className="text-xs font-semibold text-[#B42318]">{error}</p>}
    </div>
  );
}

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export function Textarea({ label, error, id, className = "", rows = 3, ...rest }: TextareaProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-xs font-bold uppercase tracking-wide text-[#4A4766]">
          {label}
        </label>
      )}
      <textarea
        id={id}
        rows={rows}
        className={`${FIELD_BASE} ${error ? "border-[#B42318]" : ""} ${className}`}
        {...rest}
      />
      {error && <p className="text-xs font-semibold text-[#B42318]">{error}</p>}
    </div>
  );
}

export interface SearchBoxProps extends React.InputHTMLAttributes<HTMLInputElement> {
  onClear?: () => void;
}

export function SearchBox({ className = "", placeholder = "Search...", ...rest }: SearchBoxProps) {
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
      <input
        type="search"
        placeholder={placeholder}
        className={`${FIELD_BASE} pl-10`}
        {...rest}
      />
    </div>
  );
}
