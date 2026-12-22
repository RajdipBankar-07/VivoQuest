export const MAX_INR_AMOUNT = 1_000_000;

export function formatInr(rupees: number | null | undefined): string {
  const n = Number(rupees || 0);
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatInrFromPaise(paise: number | null | undefined): string {
  const n = Number(paise || 0) / 100;
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function validateRupeeAmount(
  raw: string,
  { min = 1, max = MAX_INR_AMOUNT }: { min?: number; max?: number } = {}
): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "Amount is required.";
  const num = Number(trimmed);
  if (Number.isNaN(num) || !Number.isFinite(num)) return "Enter a valid number.";
  if (num < min) return `Amount must be at least ₹${min}.`;
  if (num > max) return `Amount cannot exceed ₹${max.toLocaleString("en-IN")}.`;
  return null;
}

export function validatePercent(raw: string): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "Percentage is required.";
  const num = Number(trimmed);
  if (Number.isNaN(num) || !Number.isFinite(num)) return "Enter a valid percentage.";
  if (num < 0 || num > 100) return "Percentage must be between 0 and 100.";
  return null;
}

export function csvSafeCell(val: string | number | null | undefined): string {
  const s = String(val ?? "");
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export function maskSensitiveId(raw: string | null | undefined): string {
  const s = (raw || "").trim();
  if (!s) return "—";
  if (s.includes("@")) {
    const [local, domain] = s.split("@");
    const head = local.slice(0, 2);
    return `${head}***@${domain}`;
  }
  if (s.length <= 4) return "****";
  return `****${s.slice(-4)}`;
}
