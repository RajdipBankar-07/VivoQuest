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
  const locale = lang === "mr" ? "mr-IN" : "en-GB";
  return d.toLocaleDateString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}
