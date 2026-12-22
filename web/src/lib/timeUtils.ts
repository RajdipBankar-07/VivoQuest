export function isWithinThreeHours(
  visitDate: string,
  visitTime: string,
  nowMs: number = Date.now()
): boolean {
  try {
    const m = visitTime.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!m) return false;
    let hr = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const ampm = (m[3] || "").toUpperCase();
    if (ampm === "PM" && hr < 12) hr += 12;
    if (ampm === "AM" && hr === 12) hr = 0;
    const dt = new Date(
      `${visitDate}T${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")}:00+05:30`
    );
    if (Number.isNaN(dt.getTime())) return false;
    const diffHours = (dt.getTime() - nowMs) / (1000 * 60 * 60);
    return diffHours <= 3;
  } catch {
    return false;
  }
}
