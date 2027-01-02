import { useEffect } from "react";
import { CrudPage, type ModuleDef } from "@/components/CrudPage";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCollection, type Row } from "@/store";
import { useTenant } from "@/tenant";
import {
  INVOICE_PREFIX_MAX,
  nextInvoiceNumbers,
  normalizeOutletInvoicePrefix,
  outletInvoicePrefixError,
} from "@/pages/Invoices/invoice-number";

import { salonToday } from "@/pages/Book/salon-time";
const title = "Outlets";
const description = "Manage outlets with address, ownership, GSTIN, GST % and royalty terms.";

const today = () => salonToday();

const GST_PRICE_OPTIONS = [
  { value: "0", label: "Exclude GST" },
  { value: "1", label: "Include GST" },
] as const;

const module: ModuleDef = {
  key: "franchises",
  title: "Outlets",
  subtitle:
    "Outlet network, street address, ownership, GSTIN and royalty. GST is charged only when GSTIN is set: 5% included in the price.",
  idPrefix: "FR-",
  fields: [
    { name: "name", label: "Outlet name", table: true },
    { name: "type", label: "Type", type: "select", options: ["Company Owned", "Licensed outlet"], table: true, badge: true },
    { name: "address", label: "Address", type: "textarea", table: true },
    { name: "city", label: "City", table: true },
    { name: "state", label: "State", table: true },
    { name: "pincode", label: "Pincode", table: true },
    { name: "owner", label: "Owner / manager", table: true },
    { name: "phone", label: "Phone" },
    { name: "gstin", label: "GSTIN", table: true },
    { name: "gstRate", label: "GST %", type: "select", options: ["0", "5"], table: true },
    {
      name: "pricesIncludeGst",
      label: "Service prices",
      type: "select",
      options: ["0", "1"],
      table: true,
    },
    { name: "royalty", label: "Royalty %", type: "number", table: true },
    { name: "goLive", label: "Go-live date", type: "date", table: true },
    { name: "status", label: "Status", type: "select", options: ["Active", "Onboarding", "Suspended"], table: true, badge: true },
    { name: "invoicePrefix", label: "Last invoice number used", table: true },
    { name: "googlePlaceId", label: "Google Place ID" },
    { name: "googleReviewLink", label: "Google review link" },
  ],
};

function asIncludeFlag(value: unknown): "0" | "1" {
  return value === true || value === 1 || value === "1" || value === "true" ? "1" : "0";
}

function gstRateOf(row: Row | undefined): number {
  const n = Number(row?.["gstRate"]);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function InvoicePrefixField({
  editing,
  setEditing,
}: {
  editing: Row;
  setEditing: (row: Row) => void;
}) {
  const prefix = normalizeOutletInvoicePrefix(editing["invoicePrefix"]);
  const error = outletInvoicePrefixError(prefix);
  const example = prefix && !error ? nextInvoiceNumbers(prefix, 1)[0] : "";
  return (
    <div>
      <Label htmlFor="invoicePrefix">Last invoice number used</Label>
      <Input
        id="invoicePrefix"
        className="mt-1.5 uppercase"
        maxLength={INVOICE_PREFIX_MAX}
        placeholder="e.g. ABC123"
        value={String(editing["invoicePrefix"] ?? "")}
        onChange={(e) => setEditing({ ...editing, invoicePrefix: e.target.value.toUpperCase() })}
      />
      <p className="mt-1.5 text-xs text-muted-foreground">
        Optional. Enter the last invoice number used, for example ABC123.
        {" "}<span className="font-medium text-foreground">
          Next bill: <span className="font-mono">{example || "ABC124"}</span>
        </span>.
        {" "}Each bill counts up by one and never resets. Without a trailing number, bills start at 0001.
        The counter never goes backwards. Up to 16 characters: capital letters, digits, - and /.
        Leave blank to keep INV-55 style numbers. Existing invoices are not changed.
      </p>
      {error ? <p className="mt-1 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function GstPriceModeField({
  editing,
  setEditing,
}: {
  editing: Row;
  setEditing: (row: Row) => void;
}) {
  const rate = gstRateOf(editing);
  if (rate <= 0) return null;
  const mode = asIncludeFlag(editing["pricesIncludeGst"]);
  const price = 100;
  const exclTax = Math.round((price * rate) / 100);
  const exclTotal = price + exclTax;
  const inclTaxable = Math.round((price / (1 + rate / 100)) * 100) / 100;
  const inclTax = Math.round((price - inclTaxable) * 100) / 100;

  return (
    <div className="sm:col-span-2 space-y-3 rounded-lg border border-border bg-muted/20 p-4">
      <div>
        <Label htmlFor="pricesIncludeGst" className="mb-1.5">
          Service prices
        </Label>
        <Select
          value={mode}
          onValueChange={(v) => setEditing({ ...editing, pricesIncludeGst: v === "1" ? "1" : "0" })}
        >
          <SelectTrigger id="pricesIncludeGst" className="w-full max-w-md">
            <SelectValue placeholder="Exclude or Include GST" />
          </SelectTrigger>
          <SelectContent>
            {GST_PRICE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="mt-1.5 text-xs text-muted-foreground">
          How service/product prices are entered for this outlet. POS bills use the same mode. GST % = {rate}%.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div
          className={`rounded-md border p-3 text-sm ${mode === "0" ? "border-primary bg-primary/5" : "border-border bg-background"}`}
        >
          <p className="font-medium">Exclude GST</p>
          <p className="mt-1 text-xs text-muted-foreground">Catalog price is before tax; POS adds GST.</p>
          <p className="mt-2 tabular-nums text-xs">
            Example: service ₹{price}
            <br />
            Taxable ₹{price} · GST {rate}% = ₹{exclTax}
            <br />
            <span className="font-medium">Bill total ₹{exclTotal}</span>
          </p>
        </div>
        <div
          className={`rounded-md border p-3 text-sm ${mode === "1" ? "border-primary bg-primary/5" : "border-border bg-background"}`}
        >
          <p className="font-medium">Include GST</p>
          <p className="mt-1 text-xs text-muted-foreground">Catalog price is tax-in; POS extracts GST.</p>
          <p className="mt-2 tabular-nums text-xs">
            Example: service ₹{price}
            <br />
            Taxable ₹{inclTaxable} · GST {rate}% = ₹{inclTax}
            <br />
            <span className="font-medium">Bill total ₹{price}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

export function Page() {
  const { reloadTenants } = useTenant();
  const { rows } = useCollection("franchises", { refetchOnMount: true });

  useEffect(() => {
    void reloadTenants();
  }, [rows.length, reloadTenants]);

  return (
    <CrudPage
      module={module}
      inlineSaveMode="manual"
      selectOptions={(field) => {
        if (field.name === "pricesIncludeGst") return [...GST_PRICE_OPTIONS];
        return undefined;
      }}
      displayValue={(field, row) => {
        if (field.name !== "pricesIncludeGst") return undefined;
        if (gstRateOf(row) <= 0) return "—";
        return asIncludeFlag(row["pricesIncludeGst"]) === "1" ? "Include GST" : "Exclude GST";
      }}
      renderFormField={(field, editing, setEditing) => {
        if (field.name === "invoicePrefix") return <InvoicePrefixField editing={editing} setEditing={setEditing} />;
        if (field.name === "googlePlaceId") {
          return (
            <div>
              <Label htmlFor="googlePlaceId" className="mb-1.5">
                Google Place ID
              </Label>
              <Input
                id="googlePlaceId"
                placeholder="ChIJ…"
                value={String(editing["googlePlaceId"] ?? "")}
                onChange={(e) => setEditing({ ...editing, googlePlaceId: e.target.value })}
              />
              <p className="mt-1.5 text-xs text-muted-foreground">
                Find the Place ID with Google&apos;s Place ID finder. Used to show Google reviews and to
                invite happy guests to leave a review.
              </p>
            </div>
          );
        }
        if (field.name === "googleReviewLink") {
          return (
            <div>
              <Label htmlFor="googleReviewLink" className="mb-1.5">
                Google review link (optional)
              </Label>
              <Input
                id="googleReviewLink"
                placeholder="https://search.google.com/local/writereview?placeid=…"
                value={String(editing["googleReviewLink"] ?? "")}
                onChange={(e) => setEditing({ ...editing, googleReviewLink: e.target.value })}
              />
              <p className="mt-1.5 text-xs text-muted-foreground">
                Leave blank to use the standard write-review URL for the Place ID.
              </p>
            </div>
          );
        }
        if (field.name !== "pricesIncludeGst") return undefined;
        if (gstRateOf(editing) <= 0) return null;
        return <GstPriceModeField editing={editing} setEditing={setEditing} />;
      }}
      validate={(row) => outletInvoicePrefixError(row["invoicePrefix"])}
      prepareNew={(row) => ({
        ...row,
        locationId: 0,
        type: "Company Owned",
        status: "Active",
        gstRate: 0,
        pricesIncludeGst: 0,
        goLive: today(),
      })}
      prepareEdit={(row) => ({
        ...row,
        pricesIncludeGst: asIncludeFlag(row["pricesIncludeGst"]),
      })}
      prepareSave={(row) => {
        const gstin = String(row["gstin"] ?? "").trim();
        return {
          ...row,
          gstin,
          gstRate: gstin ? 5 : 0,
          pricesIncludeGst: gstin ? 1 : 0,
          invoicePrefix: normalizeOutletInvoicePrefix(row["invoicePrefix"]),
        };
      }}
      onSaved={() => {
        void reloadTenants();
      }}
    />
  );
}
