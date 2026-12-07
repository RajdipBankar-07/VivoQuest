import { AppLang } from "../i18n";

export function formatFriendlyDate(isoOrDate: string | Date | undefined | null, lang: AppLang = "en"): string {
  if (!isoOrDate) return "—";
  let d: Date;
  if (isoOrDate instanceof Date) {
    d = isoOrDate;
  } else {
    const clean = String(isoOrDate).trim().slice(0, 10);
    const parts = clean.split("-");
    if (parts.length === 3 && /^\d{4}$/.test(parts[0])) {
      d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    } else {
      d = new Date(isoOrDate);
    }
  }
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
  const locale = lang === "mr" ? "mr-IN" : lang === "hi" ? "hi-IN" : "en-GB";
  return d.toLocaleDateString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function formatFriendlyDateTime(
  isoOrDate: string | Date | undefined | null,
  timeStr?: string | null,
  lang: AppLang = "en"
): string {
  const datePart = formatFriendlyDate(isoOrDate, lang);
  const rawTime = (timeStr || "").trim();
  if (!rawTime) return datePart;

  // Format HH:mm or HH:mm:ss into 12-hour AM/PM if not already formatted
  const match = rawTime.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return `${datePart} · ${rawTime}`;

  const hours24 = Number(match[1]);
  const minutes = match[2];
  if (Number.isNaN(hours24) || hours24 < 0 || hours24 > 23) {
    return `${datePart} · ${rawTime}`;
  }
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  return `${datePart} · ${hours12}:${minutes} ${period}`;
}
