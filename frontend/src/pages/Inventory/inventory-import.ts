import { InventoryRes } from "@/model/inventory";
import { normalizeHeader, parseImportDate } from "@/pages/Customers/customer-import";

export const INVENTORY_IMPORT_HEADERS = [
  "Name",
  "Category",
  "Brand",
  "Outlet",
  "Opening qty",
  "Reorder level",
  "Unit cost",
  "Retail price",
  "Batch",
  "Expiry",
  "Vendor",
] as const;

export type InventoryImportOutlet = { name: string; locationId: number };

export type InventoryImportVendor = { id: number; name: string };

export type InventoryImportExisting = {
  id: number;
  orgId: number;
  locationId: number;
  name: string;
};

export type InventoryImportStatus = "ready" | "duplicate" | "invalid";

export type InventoryImportPayload = InventoryRes & { openingQty: number };

export type InventoryImportRow = {
  rowNumber: number;
  name: string;
  category: string;
  outlet: string;
  openingQty: string;
  status: InventoryImportStatus;
  reason: string;
  payload: InventoryImportPayload | null;
};

type FieldKey =
  | "name"
  | "category"
  | "brand"
  | "outlet"
  | "openingQty"
  | "reorderLevel"
  | "unitCost"
  | "sellPrice"
  | "batch"
  | "expiry"
  | "vendor";

const HEADER_ALIASES: Record<FieldKey, string[]> = {
  name: ["name", "item name", "product name", "product", "item", "sku name"],
  category: ["category", "type", "product category"],
  brand: ["brand", "make"],
  outlet: ["outlet", "location", "branch"],
  openingQty: [
    "opening qty",
    "opening",
    "opening stock",
    "opening quantity",
    "stock",
    "remaining",
    "qty",
    "quantity",
  ],
  reorderLevel: ["reorder level", "reorder", "min stock", "minimum stock"],
  unitCost: ["unit cost", "cost", "purchase price", "buy price"],
  sellPrice: ["retail price", "sell price", "selling price", "price", "mrp"],
  batch: ["batch", "batch lot", "lot", "batch number"],
  expiry: ["expiry", "expiry date", "expiration", "expiration date"],
  vendor: ["vendor", "preferred vendor", "supplier", "vendor name"],
};

export function mapInventoryImportHeaders(headers: string[]): Partial<Record<FieldKey, number>> {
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

export function findInventoryImportHeaderRow(table: string[][]) {
  for (let i = 0; i < table.length; i++) {
    const mapped = mapInventoryImportHeaders(table[i] ?? []);
    if (mapped.name !== undefined) return i;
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

function parseNumber(value: string) {
  const text = expandScientific(value).replace(/,/g, "");
  if (!text) return 0;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

function parseCategory(value: string) {
  const key = normalizeHeader(value);
  if (!key) return "Retail";
  if (key === "retail") return "Retail";
  if (key === "back bar" || key === "backbar" || key === "back") return "Back-bar";
  if (key === "consumable" || key === "consumables" || key === "consume") return "Consumable";
  return "";
}

function matchOutlet(name: string, outlets: InventoryImportOutlet[]) {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  return outlets.find((outlet) => outlet.name.trim().toLowerCase() === key) ?? null;
}

function matchVendor(name: string, vendors: InventoryImportVendor[]) {
  const key = name.trim().toLowerCase();
  if (!key) return { id: 0 };
  const hit = vendors.find((vendor) => vendor.name.trim().toLowerCase() === key);
  return hit ? { id: hit.id } : null;
}

function duplicateKey(name: string, locationId: number) {
  return `${locationId}:${name.trim().toLowerCase()}`;
}

function existingDuplicateKeys(existing: InventoryImportExisting[], orgId: number) {
  const keys = new Set<string>();
  for (const row of existing) {
    if (Number(row.orgId) !== orgId) continue;
    const name = String(row.name ?? "").trim();
    if (!name) continue;
    keys.add(duplicateKey(name, Number(row.locationId) || 0));
  }
  return keys;
}

export function parseInventoryImportTable(
  table: string[][],
  options: {
    orgId: number;
    outlets: InventoryImportOutlet[];
    defaultOutlet: InventoryImportOutlet | null;
    lockOutlet: boolean;
    existing: InventoryImportExisting[];
    vendors: InventoryImportVendor[];
  },
): { rows: InventoryImportRow[]; error: string | null } {
  const headerRow = findInventoryImportHeaderRow(table);
  if (headerRow < 0) {
    return { rows: [], error: "The sheet needs a Name column." };
  }
  const mapped = mapInventoryImportHeaders(table[headerRow] ?? []);
  const seen = existingDuplicateKeys(options.existing, options.orgId);
  const rows: InventoryImportRow[] = [];

  for (let i = headerRow + 1; i < table.length; i++) {
    const raw = table[i] ?? [];
    if (!raw.some((cell) => String(cell ?? "").trim())) continue;
    const name = cellAt(raw, mapped.name);
    const categoryRaw = cellAt(raw, mapped.category);
    const outletName = cellAt(raw, mapped.outlet);
    const openingRaw = cellAt(raw, mapped.openingQty);
    const reorderRaw = cellAt(raw, mapped.reorderLevel);
    const costRaw = cellAt(raw, mapped.unitCost);
    const priceRaw = cellAt(raw, mapped.sellPrice);
    const expiryRaw = cellAt(raw, mapped.expiry);
    const vendorRaw = cellAt(raw, mapped.vendor);
    const rowNumber = i + 1;

    const fail = (reason: string): InventoryImportRow => ({
      rowNumber,
      name,
      category: categoryRaw,
      outlet: outletName,
      openingQty: openingRaw,
      status: "invalid",
      reason,
      payload: null,
    });

    if (!name) {
      rows.push(fail("Enter a product name."));
      continue;
    }
    const category = parseCategory(categoryRaw);
    if (!category) {
      rows.push(fail("Category must be Retail, Back-bar, or Consumable."));
      continue;
    }
    const openingQty = parseNumber(openingRaw);
    if (
      openingRaw &&
      (Number.isNaN(openingQty) || openingQty < 0 || !Number.isInteger(openingQty))
    ) {
      rows.push(fail("Opening qty must be a whole number."));
      continue;
    }
    const reorderLevel = parseNumber(reorderRaw);
    if (
      reorderRaw &&
      (Number.isNaN(reorderLevel) || reorderLevel < 0 || !Number.isInteger(reorderLevel))
    ) {
      rows.push(fail("Reorder level must be a whole number."));
      continue;
    }
    const unitCost = parseNumber(costRaw);
    if (costRaw && (Number.isNaN(unitCost) || unitCost < 0)) {
      rows.push(fail("Unit cost must be a number."));
      continue;
    }
    const sellPrice = parseNumber(priceRaw);
    if (priceRaw && (Number.isNaN(sellPrice) || sellPrice < 0)) {
      rows.push(fail("Retail price must be a number."));
      continue;
    }
    const expiry = parseImportDate(expiryRaw);
    if (expiryRaw && !expiry) {
      rows.push(fail("Enter expiry as YYYY-MM-DD or DD/MM/YYYY."));
      continue;
    }
    const vendor = matchVendor(vendorRaw, options.vendors);
    if (vendorRaw && !vendor) {
      rows.push(fail(`Vendor “${vendorRaw}” was not found.`));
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

    const key = duplicateKey(name, outlet.locationId);
    if (seen.has(key)) {
      rows.push({
        rowNumber,
        name,
        category,
        outlet: outlet.name,
        openingQty: openingRaw || "0",
        status: "duplicate",
        reason: "This product already exists at this outlet.",
        payload: null,
      });
      continue;
    }
    seen.add(key);

    const payload = new InventoryRes() as InventoryImportPayload;
    payload.id = 0;
    payload.orgId = options.orgId;
    payload.locationId = outlet.locationId;
    payload.outlet = outlet.name;
    payload.name = name;
    payload.category = category;
    payload.brand = cellAt(raw, mapped.brand);
    payload.stock = 0;
    payload.reorderLevel = reorderLevel;
    payload.unitCost = unitCost;
    payload.sellPrice = sellPrice;
    payload.batch = cellAt(raw, mapped.batch);
    payload.expiry = expiry;
    payload.vendorId = vendor?.id ?? 0;
    payload.openingQty = openingQty;

    rows.push({
      rowNumber,
      name,
      category,
      outlet: outlet.name,
      openingQty: String(openingQty),
      status: "ready",
      reason: "",
      payload,
    });
  }

  if (!rows.length) return { rows: [], error: "The sheet has no inventory rows." };
  if (rows.length > 2000) return { rows: [], error: "Import up to 2000 products at a time." };
  return { rows, error: null };
}

export function inventoryImportTemplateRows(outletName: string): (string | number)[][] {
  return [
    [
      "Argan Hair Oil",
      "Retail",
      "Moroccanoil",
      outletName,
      12,
      4,
      450,
      890,
      "LOT-1001",
      "2027-12-31",
      "",
    ],
  ];
}
