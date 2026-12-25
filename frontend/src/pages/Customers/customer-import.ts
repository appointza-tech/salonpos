import { CustomerRes } from "@/model/customers";
import type { CustomerSharingMode } from "@/pages/Customers/customer-sharing";
import { normalizePhone } from "@/pages/Customers/customer-lookup";
import { isValidPhone } from "@/pages/Customers/customer-store";

export const CUSTOMER_IMPORT_HEADERS = [
  "Name",
  "Phone",
  "WhatsApp",
  "Email",
  "Gender",
  "Birthday",
  "Anniversary",
  "Household",
  "Tier",
  "Points",
  "Wallet",
  "Outlet",
  "Notes",
] as const;

export type CustomerImportOutlet = { name: string; locationId: number };

export type CustomerImportExisting = {
  id: number;
  orgId: number;
  locationId: number;
  phone: string;
};

export type CustomerImportStatus = "ready" | "duplicate" | "invalid";

export type CustomerImportRow = {
  rowNumber: number;
  name: string;
  phone: string;
  outlet: string;
  status: CustomerImportStatus;
  reason: string;
  payload: CustomerRes | null;
};

type FieldKey =
  | "name"
  | "phone"
  | "isWhatsapp"
  | "email"
  | "gender"
  | "birthday"
  | "anniversary"
  | "household"
  | "tier"
  | "points"
  | "walletBalance"
  | "outlet"
  | "notes";

const HEADER_ALIASES: Record<FieldKey, string[]> = {
  name: ["name", "customer name", "full name", "customer"],
  phone: ["phone", "mobile", "mobile number", "phone number", "contact", "contact number"],
  isWhatsapp: ["whatsapp", "is whatsapp", "whatsapp number"],
  email: ["email", "email address", "e mail"],
  gender: ["gender", "sex"],
  birthday: ["birthday", "birth date", "date of birth", "dob"],
  anniversary: ["anniversary", "anniversary date"],
  household: ["household", "family", "household family"],
  tier: ["tier", "loyalty tier"],
  points: ["points", "loyalty points"],
  walletBalance: ["wallet", "wallet balance", "balance"],
  outlet: ["outlet", "location", "branch"],
  notes: ["notes", "note", "remarks"],
};

export function normalizeHeader(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[_./-]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ");
}

export function mapImportHeaders(headers: string[]): Partial<Record<FieldKey, number>> {
  const mapped: Partial<Record<FieldKey, number>> = {};
  headers.forEach((header, index) => {
    const key = normalizeHeader(header);
    if (!key) return;
    (Object.keys(HEADER_ALIASES) as FieldKey[]).forEach((field) => {
      if (mapped[field] !== undefined) return;
      if (HEADER_ALIASES[field].includes(key)) mapped[field] = index;
    });
  });
  return mapped;
}

export function findImportHeaderRow(table: string[][]) {
  for (let i = 0; i < table.length; i++) {
    const mapped = mapImportHeaders(table[i] ?? []);
    if (mapped.name !== undefined && mapped.phone !== undefined) return i;
  }
  return -1;
}

function cellAt(row: string[], index: number | undefined) {
  if (index === undefined) return "";
  return String(row[index] ?? "").trim();
}

function expandScientific(value: string) {
  const text = value.trim();
  if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(text)) {
    const n = Number(text);
    if (Number.isFinite(n)) return String(Math.round(n));
  }
  if (/^\d+\.0+$/.test(text)) return text.replace(/\.0+$/, "");
  return text;
}

function excelSerialToIso(serial: number) {
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  return new Date(utc).toISOString().slice(0, 10);
}

export function parseImportDate(value: string) {
  const text = expandScientific(value);
  if (!text) return "";
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = dmy[1]!.padStart(2, "0");
    const month = dmy[2]!.padStart(2, "0");
    return `${dmy[3]}-${month}-${day}`;
  }
  const serial = Number(text);
  if (Number.isFinite(serial) && serial >= 20000 && serial <= 80000)
    return excelSerialToIso(serial);
  return "";
}

function parseNumber(value: string) {
  const text = expandScientific(value).replace(/,/g, "");
  if (!text) return 0;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

function parseWhatsapp(value: string) {
  const v = value.trim().toLowerCase();
  if (!v) return "No";
  if (["yes", "y", "true", "1", "whatsapp"].includes(v)) return "Yes";
  return "No";
}

function parseGender(value: string) {
  const v = value.trim().toLowerCase();
  if (v === "male" || v === "m") return "Male";
  if (v === "other" || v === "o") return "Other";
  if (!v || v === "female" || v === "f") return "Female";
  return "Female";
}

function parseTier(value: string) {
  const v = value.trim().toLowerCase();
  if (v === "bronze") return "Bronze";
  if (v === "gold") return "Gold";
  if (v === "platinum") return "Platinum";
  return "Silver";
}

function duplicateKey(phone: string, locationId: number, sharing: CustomerSharingMode) {
  const digits = normalizePhone(phone);
  return sharing === "separate" ? `${locationId}:${digits}` : digits;
}

function existingDuplicateKeys(
  existing: CustomerImportExisting[],
  orgId: number,
  sharing: CustomerSharingMode,
) {
  const keys = new Set<string>();
  for (const row of existing) {
    if (Number(row.orgId) !== orgId) continue;
    const digits = normalizePhone(row.phone ?? "");
    if (digits.length < 10) continue;
    keys.add(duplicateKey(digits, Number(row.locationId) || 0, sharing));
  }
  return keys;
}

function matchOutlet(name: string, outlets: CustomerImportOutlet[]) {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  return outlets.find((outlet) => outlet.name.trim().toLowerCase() === key) ?? null;
}

export function parseCustomerImportTable(
  table: string[][],
  options: {
    orgId: number;
    sharing: CustomerSharingMode;
    outlets: CustomerImportOutlet[];
    defaultOutlet: CustomerImportOutlet | null;
    lockOutlet: boolean;
    existing: CustomerImportExisting[];
  },
): { rows: CustomerImportRow[]; error: string | null } {
  const headerRow = findImportHeaderRow(table);
  if (headerRow < 0) {
    return { rows: [], error: "The sheet needs Name and Phone columns." };
  }
  const mapped = mapImportHeaders(table[headerRow] ?? []);
  const seen = existingDuplicateKeys(options.existing, options.orgId, options.sharing);
  const rows: CustomerImportRow[] = [];

  for (let i = headerRow + 1; i < table.length; i++) {
    const raw = table[i] ?? [];
    if (!raw.some((cell) => String(cell ?? "").trim())) continue;
    const name = cellAt(raw, mapped.name);
    const phoneRaw = expandScientific(cellAt(raw, mapped.phone));
    const phone = normalizePhone(phoneRaw) || phoneRaw;
    const email = cellAt(raw, mapped.email);
    const outletName = cellAt(raw, mapped.outlet);
    const birthdayRaw = cellAt(raw, mapped.birthday);
    const anniversaryRaw = cellAt(raw, mapped.anniversary);
    const pointsRaw = cellAt(raw, mapped.points);
    const walletRaw = cellAt(raw, mapped.walletBalance);
    const rowNumber = i + 1;

    const fail = (reason: string): CustomerImportRow => ({
      rowNumber,
      name,
      phone,
      outlet: outletName,
      status: "invalid",
      reason,
      payload: null,
    });

    if (!name) {
      rows.push(fail("Enter a name."));
      continue;
    }
    if (!isValidPhone(phone)) {
      rows.push(fail("Enter a valid 10-digit phone number."));
      continue;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      rows.push(fail("Enter a valid email address."));
      continue;
    }
    const birthday = parseImportDate(birthdayRaw);
    if (birthdayRaw && !birthday) {
      rows.push(fail("Enter birthday as YYYY-MM-DD or DD/MM/YYYY."));
      continue;
    }
    const anniversary = parseImportDate(anniversaryRaw);
    if (anniversaryRaw && !anniversary) {
      rows.push(fail("Enter anniversary as YYYY-MM-DD or DD/MM/YYYY."));
      continue;
    }
    const points = parseNumber(pointsRaw);
    if (pointsRaw && (Number.isNaN(points) || points < 0)) {
      rows.push(fail("Points must be a number."));
      continue;
    }
    const walletBalance = parseNumber(walletRaw);
    if (walletRaw && (Number.isNaN(walletBalance) || walletBalance < 0)) {
      rows.push(fail("Wallet must be a number."));
      continue;
    }

    let outlet = options.defaultOutlet;
    if (options.lockOutlet) {
      outlet = options.defaultOutlet;
    } else if (outletName) {
      outlet = matchOutlet(outletName, options.outlets);
      if (!outlet) {
        rows.push(fail(`Outlet “${outletName}” was not found.`));
        continue;
      }
    }
    if (!outlet?.name || !outlet.locationId) {
      rows.push(fail("Select an outlet first."));
      continue;
    }

    const key = duplicateKey(phone, outlet.locationId, options.sharing);
    if (seen.has(key)) {
      rows.push({
        rowNumber,
        name,
        phone,
        outlet: outlet.name,
        status: "duplicate",
        reason:
          options.sharing === "separate"
            ? "This phone already has a customer at this outlet."
            : "This phone already has a customer in this organisation.",
        payload: null,
      });
      continue;
    }
    seen.add(key);

    const payload = new CustomerRes();
    payload.orgId = options.orgId;
    payload.locationId = outlet.locationId;
    payload.outlet = outlet.name;
    payload.name = name;
    payload.phone = phone;
    payload.isWhatsapp = parseWhatsapp(cellAt(raw, mapped.isWhatsapp));
    payload.email = email;
    payload.gender = parseGender(cellAt(raw, mapped.gender));
    payload.birthday = birthday;
    payload.anniversary = anniversary;
    payload.household = cellAt(raw, mapped.household);
    payload.tier = parseTier(cellAt(raw, mapped.tier));
    payload.points = points;
    payload.walletBalance = walletBalance;
    payload.notes = cellAt(raw, mapped.notes);

    rows.push({
      rowNumber,
      name,
      phone,
      outlet: outlet.name,
      status: "ready",
      reason: "",
      payload,
    });
  }

  if (!rows.length) return { rows: [], error: "The sheet has no customer rows." };
  if (rows.length > 2000) return { rows: [], error: "Import up to 2000 customers at a time." };
  return { rows, error: null };
}

export function customerImportTemplateRows(outletName: string): (string | number)[][] {
  return [
    [
      "Priya Sharma",
      "9876543210",
      "Yes",
      "priya@example.com",
      "Female",
      "1995-04-12",
      "",
      "",
      "Silver",
      0,
      0,
      outletName,
      "",
    ],
  ];
}
