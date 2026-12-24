import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCollection } from "@/store";

import { useTenant } from "@/tenant";
import {
  LOGO_SIZE_MAX,
  LOGO_SIZE_MIN,
  LOGO_SIZE_OPTIONS,
  clampLogoSize,
  franchiseGst,
  invoiceDisplayId,
  mergeFranchiseGstin,
  useBillSettings,
  type BillSettings,
} from "@/pages/Settings/bill-settings";
import { BillPreview, sampleBillLines } from "@/pages/Bill/BillPreview";
import { formatBillDate, printSalonBill } from "@/pages/Bill/print-bill";
import { withOutletContactFallback } from "@/pages/Settings/bill-contact";

export function BillEditor() {
  const { org, location, locationId } = useTenant();
  const { settings, save, locationId: billLocationId, headerLocationId } = useBillSettings();
  const { rows: franchises } = useCollection("franchises");
  const { rows: locations } = useCollection("locations");
  const [form, setForm] = useState<BillSettings>(settings);
  const outletLabel =
    location?.name ??
    org.locations.find((l) => String(l.locationId) === String(billLocationId))?.name ??
    "Main outlet";
  const outletGst = useMemo(
    () => franchiseGst(franchises, billLocationId),
    [franchises, billLocationId],
  );
  const previewSettings = useMemo(
    () =>
      withOutletContactFallback(mergeFranchiseGstin(form, franchises, billLocationId), {
        franchises,
        locations,
        locationId: billLocationId,
      }),
    [form, franchises, locations, billLocationId],
  );

  useEffect(() => setForm(settings), [settings]);

  function setLogoSize(px: number) {
    const logoSize = clampLogoSize(px);
    setForm((p) => ({ ...p, logoSize }));
  }

  async function persist() {
    if (headerLocationId === "all" && org.locations.length > 1) {
      toast.message("Select an outlet in the header first", {
        description: "Bill layout (address, logo) is saved per outlet. GSTIN and GST % are set on Outlets.",
      });
    }
    try {
      // GST lives on Outlets only — never persist GST fields from Bill settings.
      await save({
        ...form,
        logoSize: clampLogoSize(form.logoSize),
        gstin: "",
        defaultGstRate: 5,
        pricesIncludeGst: false,
      });
      toast.success(`Bill saved for ${outletLabel}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save bill settings");
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground print:hidden">
        Editing bill for outlet <span className="font-medium text-foreground">{outletLabel}</span>
        {headerLocationId === "all" ? " (using first outlet — pick one in the header to edit another)." : ""}.
        GSTIN, GST %, and include/exclude come from{" "}
        <span className="font-medium text-foreground">Outlets</span>
        {outletGst.gstin || outletGst.gstRate != null
          ? ` (${outletGst.gstin || "no GSTIN"} · ${outletGst.gstRate}% · ${
              outletGst.pricesIncludeGst ? "Include GST" : "Exclude GST"
            })`
          : ""}
        .
      </p>
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            const ok = printSalonBill({
              settings: previewSettings,
              salonName: org.name,
              logo: org.logo,
              billNo: invoiceDisplayId("1024", form.invoicePrefix),
              date: formatBillDate(),
              lines: sampleBillLines(previewSettings.defaultGstRate),
              payment: "Cash",
            });
            if (!ok) toast.error("Could not open the print dialog");
          }}
        >
          <Printer /> Print
        </Button>
        <Button type="button" onClick={persist}>
          <CheckCircle2 /> Save bill
        </Button>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
        <div className="rounded-xl border border-border bg-muted/40 p-3 print:border-0 print:bg-transparent print:p-0">
          <BillPreview
            settings={previewSettings}
            salonName={org.name}
            logo={org.logo}
            billNo={invoiceDisplayId("1024", form.invoicePrefix)}
          />
        </div>

        <div className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 print:hidden">
          <div className="sm:col-span-2">
            <Label htmlFor="bill-legal" className="mb-1.5">
              Salon name on bill
            </Label>
            <Input
              id="bill-legal"
              value={form.legalName}
              placeholder="Leave blank to hide"
              onChange={(e) => setForm((p) => ({ ...p, legalName: e.target.value }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="bill-tagline" className="mb-1.5">
              Tagline
            </Label>
            <Input
              id="bill-tagline"
              value={form.tagline}
              placeholder="UNISEX BEAUTY SALON"
              onChange={(e) => setForm((p) => ({ ...p, tagline: e.target.value }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="bill-address" className="mb-1.5">
              Address
            </Label>
            <Textarea
              id="bill-address"
              rows={2}
              value={form.address}
              placeholder="296, Bharathiyar Road"
              onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="bill-landmark" className="mb-1.5">
              Landmark
            </Label>
            <Input
              id="bill-landmark"
              value={form.landmark}
              placeholder="Near temple / landmark"
              onChange={(e) => setForm((p) => ({ ...p, landmark: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="bill-city" className="mb-1.5">
              City
            </Label>
            <Input id="bill-city" value={form.city} onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))} />
          </div>
          <div>
            <Label htmlFor="bill-state" className="mb-1.5">
              State
            </Label>
            <Input id="bill-state" value={form.state} onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))} />
          </div>
          <div>
            <Label htmlFor="bill-pin" className="mb-1.5">
              Pincode
            </Label>
            <Input
              id="bill-pin"
              value={form.pincode}
              onChange={(e) => setForm((p) => ({ ...p, pincode: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="bill-pan" className="mb-1.5">
              PAN
            </Label>
            <Input
              id="bill-pan"
              value={form.pan}
              maxLength={10}
              onChange={(e) => setForm((p) => ({ ...p, pan: e.target.value.toUpperCase() }))}
            />
          </div>
          <div>
            <Label htmlFor="bill-phone" className="mb-1.5">
              Phone
            </Label>
            <Input id="bill-phone" value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} />
          </div>
          <div>
            <Label htmlFor="bill-email" className="mb-1.5">
              Email
            </Label>
            <Input
              id="bill-email"
              type="email"
              value={form.email}
              onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="bill-prefix" className="mb-1.5">
              Bill number prefix
            </Label>
            <Input
              id="bill-prefix"
              value={form.invoicePrefix}
              maxLength={8}
              onChange={(e) => setForm((p) => ({ ...p, invoicePrefix: e.target.value.toUpperCase() }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="bill-footer" className="mb-1.5">
              Footer
            </Label>
            <Textarea
              id="bill-footer"
              rows={2}
              value={form.footer}
              onChange={(e) => setForm((p) => ({ ...p, footer: e.target.value }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="bill-credit" className="mb-1.5">
              Small print (optional)
            </Label>
            <Input
              id="bill-credit"
              value={form.softwareBy}
              placeholder="Software By: …"
              onChange={(e) => setForm((p) => ({ ...p, softwareBy: e.target.value }))}
            />
          </div>
          <div className="flex items-center gap-3 sm:col-span-2">
            <Switch checked={form.showLogo} onCheckedChange={(checked) => setForm((p) => ({ ...p, showLogo: checked }))} />
            <span className="text-sm">Show salon logo</span>
          </div>
          {form.showLogo ? (
            <div className="sm:col-span-2 space-y-2">
              <Label className="mb-1.5">Logo size</Label>
              <div className="flex flex-wrap gap-2">
                {LOGO_SIZE_OPTIONS.map((opt) => {
                  const active = clampLogoSize(form.logoSize) === opt.px;
                  return (
                    <Button
                      key={opt.id}
                      type="button"
                      size="sm"
                      variant={active ? "default" : "outline"}
                      onClick={() => setLogoSize(opt.px)}
                    >
                      {opt.label}
                    </Button>
                  );
                })}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground w-12">Small</span>
                <input
                  type="range"
                  min={LOGO_SIZE_MIN}
                  max={LOGO_SIZE_MAX}
                  value={clampLogoSize(form.logoSize)}
                  className="w-full accent-primary"
                  aria-label="Logo size"
                  onChange={(e) => setLogoSize(Number(e.target.value))}
                />
                <span className="text-xs text-muted-foreground w-10 text-right">Big</span>
              </div>
            </div>
          ) : null}
          <div className="flex items-center gap-3 sm:col-span-2">
            <Switch
              checked={form.compactHeader}
              onCheckedChange={(checked) => setForm((p) => ({ ...p, compactHeader: checked }))}
            />
            <span className="text-sm">Smaller name, address and phone under the logo</span>
          </div>
          <div className="flex items-center gap-3 sm:col-span-2">
            <Switch
              checked={form.showGstSplit}
              onCheckedChange={(checked) => setForm((p) => ({ ...p, showGstSplit: checked }))}
            />
            <span className="text-sm">Show CGST / SGST table</span>
          </div>
        </div>
      </div>
    </div>
  );
}
