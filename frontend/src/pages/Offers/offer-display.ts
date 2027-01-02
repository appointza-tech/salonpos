import type { Row } from "@/store";
import { formatServiceSpec } from "@/pages/Memberships/membership";

import { salonToday } from "@/pages/Book/salon-time";
export const OFFER_TYPES = ["% off", "Flat off", "Free item", "Free service", "Buy X get free"] as const;

export function ordinal(n: number) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

/** Human headline for cards — e.g. "Buy 4 services → 5th service FREE" */
export function getOfferHeadline(offer: Row, services: Row[] = []) {
  const type = String(offer["offerType"] ?? "");
  const paid = Number(offer["buyQty"] ?? 0);
  const free = Number(offer["freeQty"] ?? 1) || 1;
  const service = formatServiceSpec(String(offer["serviceName"] ?? ""), services).trim() || "service";
  const serviceLabel = paid > 1 ? `${service}s` : service;

  if (type === "Buy X get free" && paid > 0) {
    const freePosition = paid + free;
    return `Buy ${paid} ${serviceLabel} → ${ordinal(freePosition)} ${service} FREE`;
  }

  const title = String(offer["title"] ?? "").trim();
  if (title) return title;

  return String(offer["description"] ?? "Special offer");
}

export function getOfferSubtext(offer: Row) {
  const desc = String(offer["description"] ?? "").trim();
  const type = String(offer["offerType"] ?? "");
  const headline = getOfferHeadline(offer);

  if (desc && desc !== headline) return desc;

  if (type === "% off") return "Percentage discount on eligible services.";
  if (type === "Flat off") return "Fixed amount off your bill.";
  if (type === "Free item") return "Complimentary retail item with qualifying visit.";
  if (type === "Free service") return "Complimentary service with qualifying visit.";
  if (type === "Buy X get free") return "Bundle deal — free service unlocks after paid visits.";
  return "Show at checkout or after QR check-in.";
}

export function getOfferBadgeLabel(offer: Row) {
  const type = String(offer["offerType"] ?? "");
  if (type === "Buy X get free") return "Bundle";
  if (type === "% off") return "% Off";
  if (type === "Flat off") return "Flat off";
  if (type === "Free service") return "Free service";
  if (type === "Free item") return "Free item";
  return type || "Offer";
}

export function calendarDaysUntil(end: string, from = salonToday()): number | null {
  const stop = String(end ?? "").slice(0, 10);
  const start = String(from ?? "").slice(0, 10);
  if (!stop) return null;
  const a = Date.parse(`${start}T00:00:00`);
  const b = Date.parse(`${stop}T00:00:00`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

export function calendarDaysSpan(start: string, end: string): number | null {
  const from = String(start ?? "").slice(0, 10);
  const to = String(end ?? "").slice(0, 10);
  if (!from || !to) return null;
  const a = Date.parse(`${from}T00:00:00`);
  const b = Date.parse(`${to}T00:00:00`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(1, Math.round((b - a) / 86_400_000));
}

/** Customer-facing coupon/offer validity, in days. */
export function formatOfferValidityLabel(input: {
  validityStart?: string;
  validityEnd?: string;
  expiresAt?: string;
  fallbackDays: number;
}): { windowDays: number; daysLeft: number | null; label: string } {
  const end = String(input.expiresAt || input.validityEnd || "").slice(0, 10);
  const start = String(input.validityStart ?? "").slice(0, 10);
  const windowDays = calendarDaysSpan(start, end) ?? input.fallbackDays;
  const daysLeft = calendarDaysUntil(end);
  if (end && daysLeft !== null) {
    const left = daysLeft === 0 ? "Expires today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`;
    return { windowDays, daysLeft, label: `Valid ${windowDays} days · ${left} (until ${end})` };
  }
  return {
    windowDays,
    daysLeft: null,
    label: `Valid ${windowDays} days after you get the coupon`,
  };
}

export function getOfferHighlight(offer: Row) {
  const type = String(offer["offerType"] ?? "");
  const hay = `${String(offer["title"] ?? "")} ${String(offer["description"] ?? "")}`.toLowerCase();

  if (type === "Buy X get free") {
    const paid = Number(offer["buyQty"] ?? 0);
    const free = Number(offer["freeQty"] ?? 1) || 1;
    if (paid > 0) return `${paid}+${free}`;
  }

  const pct = hay.match(/(\d+)\s*%/);
  if (pct) return `${pct[1]}%`;

  const flat = hay.match(/₹\s*(\d+)/);
  if (flat) return `₹${flat[1]}`;

  if (type === "Free service" || type === "Free item") return "FREE";

  return "DEAL";
}

export function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "Active":
      return "default";
    case "Draft":
      return "secondary";
    case "Paused":
      return "outline";
    case "Expired":
      return "destructive";
    default:
      return "secondary";
  }
}
