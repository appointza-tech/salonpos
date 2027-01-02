import { Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CrudPage, type ModuleDef } from "@/components/CrudPage";
import { ServiceThumb } from "@/components/ServiceThumb";
import { useAuth } from "@/hooks/useAuth";
import { useCollection, useData, type Row } from "@/store";
import {
  franchiseGst,
  outletGstPriceHint,
  outletServicePriceLabel,
} from "@/pages/Settings/bill-settings";
import { parseProductNeeds, serializeProductNeeds, recipesForService, SERVICE_PRODUCTS } from "@/pages/Services/service-recipe";
import { useStockService } from "@/pages/Inventory/stock";
import { ImportOutletDialog } from "@/components/ImportOutletDialog";
import { useTenant } from "@/tenant";
import { canSwitchOutlets } from "@/outlet-scope";
import { serviceService } from "@/services/service.service";
import { useEffect, useState } from "react";
import { useSearch } from "@tanstack/react-router";

const title = "Service Catalogue";
const description =
  "Create services per outlet. Enter price as include or exclude GST based on that outlet’s Outlets setting; GST % also comes from Outlets.";

const servicesModule: ModuleDef = {
  key: "services",
  title: "Service Catalogue",
  subtitle:
    "Each service belongs to one outlet. Set price to match that outlet’s Include GST / Exclude GST under Outlets — POS bills use the same mode.",
  idPrefix: "S-",
  fields: [
    { name: "type", label: "Type", type: "select", options: ["Single", "Combo"], table: true, badge: true },
    { name: "name", label: "Service name", table: true },
    { name: "imageId", label: "Image", table: true },
    { name: "category", label: "Category", type: "select", options: ["Hair", "Skin", "Grooming", "Bridal", "Spa"], table: true },
    { name: "duration", label: "Duration (min)", type: "number", table: true },
    { name: "price", label: "Price", type: "number", money: true, table: true },
    { name: "commission", label: "Commission %", type: "number", table: true },
    { name: "outlet", label: "Outlet", type: "select", options: [], table: true },
    { name: "active", label: "Active", type: "select", options: ["Yes", "No"], table: true, badge: true },
  ],
};

function parseComboIds(value: string | number | undefined) {
  return String(value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

function applyComboTotals(editing: Row, selected: Row[]): Row {
  const duration = selected.reduce((sum, s) => sum + Number(s["duration"] ?? 0), 0);
  const listPrice = selected.reduce((sum, s) => sum + Number(s["price"] ?? 0), 0);
  const price = Math.round(listPrice * 0.9);
  return {
    ...editing,
    comboItems: selected.map((s) => String(s.id)).join(","),
    duration,
    price,
  };
}

function ComboPicker({
  editing,
  setEditing,
  rows,
}: {
  editing: Row;
  setEditing: (row: Row) => void;
  rows: Row[];
}) {
  if (String(editing["type"] ?? "Single") !== "Combo") return null;

  const selectedIds = parseComboIds(editing["comboItems"]);
  const options = rows.filter(
    (s) => String(s.id) !== String(editing.id) && String(s["type"] ?? "Single") !== "Combo",
  );
  const selected = options.filter((s) => selectedIds.includes(String(s.id)));
  const listPrice = selected.reduce((sum, s) => sum + Number(s["price"] ?? 0), 0);

  function toggle(id: string, checked: boolean) {
    const nextIds = checked ? [...selectedIds, id] : selectedIds.filter((x) => x !== id);
    const nextSelected = options.filter((s) => nextIds.includes(String(s.id)));
    setEditing(applyComboTotals({ ...editing, comboItems: nextIds.join(",") }, nextSelected));
  }

  return (
    <div className="sm:col-span-2 space-y-3 rounded-lg border border-border p-4">
      <div>
        <Label className="mb-1.5">Services in this combo</Label>
        <p className="text-xs text-muted-foreground">
          Pick at least two services. Duration is the sum; price starts at 10% off the combined list price — you can
          still edit both above.
        </p>
      </div>
      {options.length === 0 ? (
        <p className="text-sm text-muted-foreground">Add single services first, then bundle them into a combo.</p>
      ) : (
        <ul className="max-h-56 space-y-2 overflow-y-auto">
          {options.map((s) => {
            const id = String(s.id);
            const checked = selectedIds.includes(id);
            return (
              <li key={id} className="flex items-center gap-3 rounded-md border border-border px-3 py-2">
                <Checkbox
                  id={`combo-${id}`}
                  checked={checked}
                  onCheckedChange={(value) => toggle(id, value === true)}
                />
                <label htmlFor={`combo-${id}`} className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    <ServiceThumb imageId={s["imageId"]} name={String(s["name"])} size={28} />
                    {String(s["name"])}{" "}
                    <span className="text-muted-foreground">· {String(s["category"])}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {Number(s["duration"] ?? 0)} min · ₹{Number(s["price"] ?? 0).toLocaleString("en-IN")}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {selected.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {selected.length} services · list ₹{listPrice.toLocaleString("en-IN")} · combo ₹
          {Number(editing["price"] ?? 0).toLocaleString("en-IN")} · {Number(editing["duration"] ?? 0)} min
        </p>
      )}
    </div>
  );
}

function ProductNeedsPicker({
  editing,
  setEditing,
}: {
  editing: Row;
  setEditing: (row: Row) => void;
}) {
  const stock = useStockService({ prefetchRemaining: true });
  const needs = parseProductNeeds(editing["productNeeds"]);
  const qtyOf = (skuId: string) => needs.find((n) => n.skuId === skuId)?.quantity ?? 0;
  const inherited =
    String(editing["type"]) === "Combo"
      ? recipesForService(String(editing.id), stock.services, stock.recipes).filter(
          (n) => !needs.some((own) => own.skuId === n.skuId),
        )
      : [];

  function setQty(skuId: string, quantity: number) {
    const next = needs.filter((n) => n.skuId !== skuId);
    if (quantity > 0) next.push({ skuId, quantity });
    setEditing({ ...editing, productNeeds: serializeProductNeeds(next) });
  }

  return (
    <div className="sm:col-span-2 space-y-3 rounded-lg border border-border p-4">
      <div>
        <Label className="mb-1.5">Products needed for this service</Label>
        <p className="text-xs text-muted-foreground">
          POS checks remaining stock and posts <strong>Used</strong> on checkout. If a product is short, the bill shows
          it as missing.
        </p>
      </div>
      {inherited.length > 0 && (
        <p className="text-xs text-muted-foreground">
          From combo services:{" "}
          {inherited.map((n) => `${stock.skus.find((s) => String(s.id) === n.skuId)?.["name"] ?? n.skuId} ×${n.quantity}`).join(", ")}
        </p>
      )}
      <ul className="max-h-64 space-y-2 overflow-y-auto">
        {stock.skus.map((sku) => {
          const id = String(sku.id);
          const qty = qtyOf(id);
          const have = stock.remaining(id);
          return (
            <li key={id} className="flex items-center gap-3 rounded-md border border-border px-3 py-2">
              <Checkbox
                id={`need-${id}`}
                checked={qty > 0}
                onCheckedChange={(value) => setQty(id, value === true ? Math.max(qty, 1) : 0)}
              />
              <label htmlFor={`need-${id}`} className="min-w-0 flex-1 cursor-pointer text-sm">
                <span className="truncate">{String(sku["name"])}</span>
                <span className="ml-2 font-mono text-[11px] text-muted-foreground">{id}</span>
                <span className={`ml-2 text-xs ${have <= 0 ? "text-destructive" : "text-muted-foreground"}`}>
                  {have} remaining
                </span>
              </label>
              {qty > 0 && (
                <Input
                  className="w-16"
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(id, Math.max(1, Number(e.target.value) || 1))}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const NONE = "__none__";

export function Page() {
  const { user } = useAuth();
  const { allRows, create, remove, orgId, reloadCollections } = useData();
  const { rows: assets } = useCollection("assets");
  const { rows: franchises } = useCollection("franchises");
  const { org, location, locationId } = useTenant();
  const isStylist = user?.role === "STYLIST";
  const orgAssets = assets.filter((a) => String(a["orgId"]) === String(orgId));
  const search = useSearch({ strict: false }) as { import?: string };
  const wantsImport = search["import"] === "1";
  const [importOpen, setImportOpen] = useState(wantsImport);
  const [applyIds, setApplyIds] = useState<string[]>([]);
  const canApplyAcross = canSwitchOutlets(user) && !isStylist;
  useEffect(() => {
    if (wantsImport) setImportOpen(true);
  }, [wantsImport]);
  const targetLocationId = String(locationId);
  const targetOutletName =
    locationId === "all"
      ? "the selected outlet"
      : (location?.name ?? org.locations.find((l) => String(l.locationId) === targetLocationId)?.name ?? "this outlet");

  function syncRecipes(row: Row) {
    const serviceId = String(row.id);
    for (const existing of allRows[SERVICE_PRODUCTS] ?? []) {
      if (String(existing["orgId"]) === orgId && String(existing["serviceId"]) === serviceId) {
        remove(SERVICE_PRODUCTS, String(existing.id));
      }
    }
    for (const need of parseProductNeeds(row["productNeeds"])) {
      create(SERVICE_PRODUCTS, {
        id: `SP-${serviceId}-${need.skuId}`,
        serviceId,
        sku: need.skuId,
        skuId: need.skuId,
        quantity: need.quantity,
      });
    }
  }

  return (
    <>
    <ImportOutletDialog
      open={importOpen}
      onOpenChange={(open) => {
        setImportOpen(open);
        if (!open) setApplyIds([]);
      }}
      title={applyIds.length ? "Apply services to other outlets" : "Apply services across outlets"}
      noun="services"
      outlets={org.locations.map((l) => ({ locationId: String(l.locationId), name: l.name }))}
      targetLocationId={targetLocationId}
      targetOutletName={targetOutletName}
      rows={(allRows["services"] ?? []).filter((s) => String(s["orgId"]) === String(orgId))}
      presetItemIds={applyIds.length ? applyIds : undefined}
      sourceLocked={applyIds.length > 0}
      onApply={async (itemIds, targetLocationIds) => {
        const result = await serviceService.applyToOutlets({
          orgId: Number(orgId) || 0,
          itemIds,
          targetLocationIds,
        });
        await reloadCollections(["services"]);
        return result;
      }}
    />
    <CrudPage
      module={{
        ...servicesModule,
        subtitle: isStylist ? "Services you can book and deliver. Catalogue edits are for managers." : servicesModule.subtitle,
      }}
      newButtonLabel="Create service"
      readOnly={isStylist}
      canCreate={!isStylist}
      canDelete={!isStylist}
      canEdit={!isStylist}
      prepareNew={(row) => {
        const gst = franchiseGst(franchises, row["locationId"]);
        return {
          ...row,
          type: row["type"] || "Single",
          commission: row["commission"] ?? 0,
          comboItems: row["comboItems"] ?? "",
          productNeeds: row["productNeeds"] ?? "",
          active: row["active"] || "Yes",
          gstRate: gst.gstRate,
        };
      }}
      prepareSave={(row) => {
        const gst = franchiseGst(franchises, row["locationId"]);
        return {
          ...row,
          gstRate: gst.gstRate,
        };
      }}
      extraToolbar={({ openNew }) =>
        isStylist ? null : (
          <>
            {canApplyAcross ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                Apply across outlets
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => openNew({ type: "Combo", category: "Hair", comboItems: "", productNeeds: "" })}
            >
              <Layers /> New combo
            </Button>
          </>
        )
      }
      rowActions={
        canApplyAcross
          ? (row) => (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setApplyIds([String(row.id)]);
                  setImportOpen(true);
                }}
              >
                Apply to other outlets
              </Button>
            )
          : undefined
      }
      extraFields={({ editing, setEditing, rows }) => (
        <>
          <ComboPicker editing={editing} setEditing={setEditing} rows={rows} />
          <ProductNeedsPicker editing={editing} setEditing={setEditing} />
        </>
      )}
      displayValue={(field, row) => {
        if (field.name !== "price") return undefined;
        const amount = Number(row["price"] ?? 0).toLocaleString("en-IN");
        const hint = outletGstPriceHint(franchises, row["locationId"]);
        return `₹${amount} · ${hint}`;
      }}
      renderFormField={(field, editing, setEditing) => {
        if (field.name === "price") {
          const locId = editing["locationId"];
          const gst = franchiseGst(franchises, locId);
          const label = outletServicePriceLabel(franchises, locId);
          return (
            <div>
              <Label htmlFor="price" className="mb-1.5">
                {label}
              </Label>
              <Input
                id="price"
                type="number"
                min={0}
                value={editing["price"] ?? ""}
                onChange={(e) => setEditing({ ...editing, price: e.target.value === "" ? "" : Number(e.target.value) })}
              />
              <p className="mt-1.5 text-xs text-muted-foreground">
                {gst.gstRate <= 0
                  ? "This outlet has GST % = 0 — enter the final price."
                  : gst.pricesIncludeGst
                    ? `Outlet is Include GST (${gst.gstRate}%). Enter the tax-in price customers pay; POS will extract GST on the bill.`
                    : `Outlet is Exclude GST (${gst.gstRate}%). Enter the price before tax; POS will add GST on the bill.`}{" "}
                Change Include/Exclude under Outlets.
              </p>
            </div>
          );
        }
        if (field.name !== "imageId") return undefined;
        const current = String(editing["imageId"] ?? "");
        return (
          <div>
            <Label className="mb-1.5">Image</Label>
            <div className="flex items-center gap-3">
              <ServiceThumb imageId={current} name={String(editing["name"] ?? "")} size={48} />
              <Select
                value={current || NONE}
                onValueChange={(v) => setEditing({ ...editing, imageId: v === NONE ? "" : v })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select asset id…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No image</SelectItem>
                  {orgAssets.map((a) => (
                    <SelectItem key={String(a.id)} value={String(a.id)}>
                      Asset {String(a.id)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {orgAssets.length === 0 ? (
              <p className="mt-1.5 text-xs text-muted-foreground">Upload images under Settings → Assets first.</p>
            ) : null}
          </div>
        );
      }}
      renderCell={(field, row) => {
        if (field.name !== "imageId") return undefined;
        return <ServiceThumb imageId={row["imageId"]} name={String(row["name"] ?? "")} size={36} />;
      }}
      validate={(row) => {
        const loc = Number(row["locationId"]);
        if (!Number.isFinite(loc) || loc <= 0) {
          return "Pick an outlet — every service must belong to a location.";
        }
        if (!String(row["name"] ?? "").trim()) return "Service name is required.";
        if (String(row["type"]) !== "Combo") return null;
        const count = String(row["comboItems"] ?? "")
          .split(",")
          .filter(Boolean).length;
        if (count < 2) return "A combo needs at least two services.";
        return null;
      }}
      onSaved={(row) => syncRecipes(row)}
    />
    </>
  );
}
