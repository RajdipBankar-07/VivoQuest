"use client";

import { useState } from "react";
import { Languages } from "lucide-react";

export interface CheckinHistoryItem {
  id: number;
  checkin_date: string;
  mood: "GOOD" | "OKAY" | "NOT_WELL" | string;
  symptoms: string[];
  note: string;
  original_text?: string;
  original_lang?: string;
  translated_en?: string | null;
  translated_text?: string | null;
  alert_level?: string;
}

const LANG_NAMES: Record<string, string> = {
  en: "English",
  mr: "Marathi",
  hi: "Hindi",
  ta: "Tamil",
  bn: "Bengali",
  te: "Telugu",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
};

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function getMoodLabel(mood: string): string {
  if (mood === "GOOD") return "Good";
  if (mood === "OKAY") return "Okay";
  return "Not well";
}

function getDotColor(mood?: string): string {
  if (mood === "GOOD") return "bg-emerald-500";
  if (mood === "OKAY") return "bg-amber-500";
  if (mood === "NOT_WELL") return "bg-red-600";
  return "bg-slate-300";
}

export default function CheckinHistoryStripWeb({ checkins }: { checkins: CheckinHistoryItem[] }) {
  const [showOriginalMap, setShowOriginalMap] = useState<Record<number, boolean>>({});
  const byDate = new Map(checkins.map((c) => [c.checkin_date, c]));

  const stripDays = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - idx));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const iso = `${y}-${m}-${day}`;
    return {
      iso,
      dayLabel: SHORT_DAYS[d.getDay()],
      item: byDate.get(iso),
    };
  });

  return (
    <div className="space-y-3">
      {/* 7-day strip */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Last 7 Days</p>
        <div className="grid grid-cols-7 gap-2 text-center">
          {stripDays.map((d) => (
            <div key={d.iso} className="flex flex-col items-center gap-1">
              <span className="text-xs font-medium text-slate-500">{d.dayLabel}</span>
              <span className={`h-3.5 w-3.5 rounded-full ${getDotColor(d.item?.mood)}`} />
              <span className="text-[11px] font-semibold text-slate-700">
                {d.item ? getMoodLabel(d.item.mood) : "—"}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Check-in list */}
      {checkins.length === 0 ? (
        <p className="text-sm text-slate-500">No daily check-ins recorded yet.</p>
      ) : (
        <div className="space-y-2.5">
          {checkins.map((c) => {
            const orig = (c.original_text || c.note || "").trim();
            const trans = (c.translated_text || c.translated_en || "").trim();
            const origLangCode = (c.original_lang || "en").toLowerCase();
            const isTranslated = Boolean(trans && orig && trans !== orig);
            const showOrig = Boolean(showOriginalMap[c.id]);
            const displayText = isTranslated && !showOrig ? trans : orig;
            const srcLangName = LANG_NAMES[origLangCode] || origLangCode.toUpperCase();

            return (
              <div
                key={c.id}
                className={`rounded-xl border p-3 text-sm ${
                  c.alert_level === "ADVISE_DOCTOR" ? "border-red-200 bg-red-50/50" : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{c.checkin_date}</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span className={`h-2.5 w-2.5 rounded-full ${getDotColor(c.mood)}`} />
                    {getMoodLabel(c.mood)}
                  </span>
                </div>
                {c.symptoms && c.symptoms.length > 0 && (
                  <p className="mt-1 text-xs text-slate-600">Symptoms: {c.symptoms.join(", ")}</p>
                )}
                {displayText && <p className="mt-1.5 text-slate-800">{displayText}</p>}
                {isTranslated && (
                  <div className="mt-2 flex items-center justify-between text-xs text-teal-700">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Languages className="h-3.5 w-3.5" />
                      Translated automatically from {srcLangName}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowOriginalMap((prev) => ({ ...prev, [c.id]: !prev[c.id] }))}
                      className="font-semibold hover:underline"
                    >
                      {showOrig ? "Show translation" : "Show original"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
