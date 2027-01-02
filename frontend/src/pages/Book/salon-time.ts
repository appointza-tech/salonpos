/** Salon wall clock. Krios outlets operate in India (IST, UTC+5:30), not the browser zone. */
export const SALON_TIME_ZONE = "Asia/Kolkata";

let activeTimeZone = SALON_TIME_ZONE;

/** Current salon IANA zone. Defaults to Asia/Kolkata until an outlet configures another. */
export function salonTimeZone() {
  return activeTimeZone || SALON_TIME_ZONE;
}

/** Use the org/outlet configured zone when present; otherwise stay on IST. */
export function setSalonTimeZone(timeZone?: string | null) {
  const next = String(timeZone ?? "").trim();
  activeTimeZone = next || SALON_TIME_ZONE;
}

function partMap(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  if (map.hour === "24") map.hour = "00";
  return map;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Calendar date in the salon zone, YYYY-MM-DD. */
export function salonToday(now = new Date(), timeZone = salonTimeZone()) {
  const map = partMap(now, timeZone);
  return `${map.year}-${map.month}-${map.day}`;
}

/** Calendar month in the salon zone, YYYY-MM. */
export function salonMonth(now = new Date(), timeZone = salonTimeZone()) {
  return salonToday(now, timeZone).slice(0, 7);
}

/** Calendar year in the salon zone. */
export function salonYear(now = new Date(), timeZone = salonTimeZone()) {
  return Number(salonToday(now, timeZone).slice(0, 4));
}

/** Year, month (1-12), day and weekday (0=Sun) in the salon zone. */
export function salonCalendar(now = new Date(), timeZone = salonTimeZone()) {
  const iso = salonToday(now, timeZone);
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Date(Date.UTC(year ?? 2026, (month ?? 1) - 1, day ?? 1, 12, 0, 0)).getUTCDay();
  return { year: year ?? 2026, month: month ?? 1, day: day ?? 1, iso, weekday };
}

/** `YYYY-MM-DD HH:mm` in the salon zone. */
export function salonStamp(now = new Date(), timeZone = salonTimeZone()) {
  const map = partMap(now, timeZone);
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}`;
}

/** Format a stored calendar date as DD/MM/YYYY in the salon zone. */
export function salonBillDate(raw?: string, timeZone = salonTimeZone()) {
  const iso = raw && /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : salonToday(raw ? new Date(raw) : new Date(), timeZone);
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) {
    const today = salonToday(new Date(), timeZone);
    const [ty, tm, td] = today.split("-");
    return `${td}/${tm}/${ty}`;
  }
  return `${d}/${m}/${y}`;
}

/**
 * Parse a stored instant. Values with Z or an offset keep that zone.
 * Bare ISO timestamps from the API are UTC (last login, login history).
 */
export function parseSalonInstant(raw: string): Date | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(text)) {
    const zoned = new Date(text);
    return Number.isNaN(zoned.getTime()) ? null : zoned;
  }
  const iso = text.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)/);
  if (iso) {
    const utc = new Date(`${iso[1]}T${iso[2]}Z`);
    return Number.isNaN(utc.getTime()) ? null : utc;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** e.g. `31 Dec 2026, 12:10 AM` in the salon zone. */
export function formatSalonDateTime(raw: string, timeZone = salonTimeZone()) {
  const instant = parseSalonInstant(raw);
  if (!instant) return raw || "—";
  const map = partMap(instant, timeZone);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = months[Number(map.month) - 1] ?? map.month;
  let hour = Number(map.hour);
  const suffix = hour >= 12 ? "PM" : "AM";
  hour = hour % 12;
  if (hour === 0) hour = 12;
  return `${Number(map.day)} ${month} ${map.year}, ${hour}:${map.minute} ${suffix}`;
}

/** Add calendar months to a YYYY-MM-DD date without converting through UTC. */
export function addCalendarMonthsIso(isoDate: string, months: number) {
  const [y, m, d] = String(isoDate).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return String(isoDate).slice(0, 10);
  const utc = new Date(Date.UTC(y, m - 1 + months, d));
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

/** Add calendar days to a YYYY-MM-DD date without converting through UTC. */
export function addCalendarDaysIso(isoDate: string, days: number) {
  const [y, m, d] = String(isoDate).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return String(isoDate).slice(0, 10);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

/**
 * UTC epoch for a salon wall-clock date + HH:mm.
 * `new Date(y, m, d, h, min)` would use the browser zone and mark afternoon IST slots as already past.
 */
export function salonTimestamp(date: string, time: string, timeZone = salonTimeZone()) {
  const [y, mo, d] = String(date).slice(0, 10).split("-").map(Number);
  const match = String(time).match(/(\d{1,2}):(\d{2})/);
  const hh = match ? Number(match[1]) : 0;
  const mm = match ? Number(match[2]) : 0;
  if (!y || !mo || !d) return Number.NaN;
  const utcGuess = Date.UTC(y, mo - 1, d, hh || 0, mm || 0, 0);
  const map = partMap(new Date(utcGuess), timeZone);
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  return utcGuess - (asUtc - utcGuess);
}
