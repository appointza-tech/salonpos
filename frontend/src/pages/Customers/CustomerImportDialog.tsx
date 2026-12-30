import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CustomerRes } from "@/model/customers";
import type { CustomerSharingMode } from "@/pages/Customers/customer-sharing";
import {
  CUSTOMER_IMPORT_HEADERS,
  customerImportTemplateRows,
  parseCustomerImportTable,
  type CustomerImportExisting,
  type CustomerImportOutlet,
  type CustomerImportRow,
} from "@/pages/Customers/customer-import";
import { CustomerService } from "@/services/customer.service";
import { downloadXlsx } from "@/utils/export-xlsx";
import { readSpreadsheetFile } from "@/utils/read-xlsx";

const customerService = new CustomerService();

function apiDate(value: string | undefined): string | null {
  const s = String(value ?? "").trim();
  if (!s) return null;
  return s.slice(0, 10);
}

async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      await fn(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

export function CustomerImportDialog({
  open,
  onOpenChange,
  orgId,
  sharing,
  outlets,
  defaultOutlet,
  lockOutlet,
  existing,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: number;
  sharing: CustomerSharingMode;
  outlets: CustomerImportOutlet[];
  defaultOutlet: CustomerImportOutlet | null;
  lockOutlet: boolean;
  existing: CustomerImportExisting[];
  onImported: () => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [rows, setRows] = useState<CustomerImportRow[]>([]);
  const [table, setTable] = useState<string[][]>([]);
  const [outletName, setOutletName] = useState(defaultOutlet?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");

  const selectedOutlet = useMemo(() => {
    if (lockOutlet) return defaultOutlet;
    return outlets.find((outlet) => outlet.name === outletName) ?? defaultOutlet;
  }, [defaultOutlet, lockOutlet, outletName, outlets]);

  const ready = rows.filter((row) => row.status === "ready");
  const duplicates = rows.filter((row) => row.status === "duplicate").length;
  const invalid = rows.filter((row) => row.status === "invalid").length;
  const preview = rows.slice(0, 8);

  useEffect(() => {
    if (!open) return;
    setOutletName(defaultOutlet?.name ?? "");
  }, [open, defaultOutlet?.name]);

  function reset() {
    setFileName("");
    setParseError(null);
    setRows([]);
    setTable([]);
    setBusy(false);
    setProgress("");
    if (fileRef.current) fileRef.current.value = "";
  }

  function parseTable(nextTable: string[][], outlet: CustomerImportOutlet | null) {
    const result = parseCustomerImportTable(nextTable, {
      orgId,
      sharing,
      outlets,
      defaultOutlet: outlet,
      lockOutlet,
      existing,
    });
    setParseError(result.error);
    setRows(result.rows);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setParseError(null);
    setRows([]);
    setFileName(file.name);
    try {
      const next = await readSpreadsheetFile(file);
      setTable(next);
      parseTable(next, selectedOutlet);
    } catch (error) {
      setTable([]);
      setParseError(error instanceof Error ? error.message : "Could not read this file.");
    }
  }

  function changeOutlet(name: string) {
    setOutletName(name);
    const nextOutlet = outlets.find((outlet) => outlet.name === name) ?? defaultOutlet;
    if (table.length) parseTable(table, nextOutlet);
  }

  async function runImport() {
    if (!ready.length) {
      toast.message("No new customers to import");
      return;
    }
    const payloads = ready
      .map((row) => row.payload)
      .filter((row): row is CustomerRes => Boolean(row));
    const existingIds = new Set(existing.map((row) => Number(row.id)));
    const results: Array<"created" | "skipped" | "failed"> = [];
    setBusy(true);
    setProgress(`Importing 0 of ${payloads.length}`);
    try {
      let done = 0;
      await mapPool(
        payloads.map((payload, index) => ({ payload, index })),
        4,
        async ({ payload, index }) => {
          try {
            const saved = await customerService.save({
              ...payload,
              id: 0,
              birthday: apiDate(payload.birthday),
              anniversary: apiDate(payload.anniversary),
              lastVisit: apiDate(payload.lastVisit),
              createdon: null,
              updatedon: null,
            } as unknown as CustomerRes);
            if (!saved?.id) results[index] = "failed";
            else if (existingIds.has(Number(saved.id))) results[index] = "skipped";
            else {
              results[index] = "created";
              existingIds.add(Number(saved.id));
            }
          } catch {
            results[index] = "failed";
          } finally {
            done += 1;
            setProgress(`Importing ${done} of ${payloads.length}`);
          }
        },
      );
      const created = results.filter((item) => item === "created").length;
      const skipped = duplicates + results.filter((item) => item === "skipped").length;
      const failed = results.filter((item) => item === "failed").length;
      await onImported();
      if (created) toast.success(`Imported ${created} customer${created === 1 ? "" : "s"}`);
      if (skipped) toast.message(`Skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}`);
      if (failed) toast.error(`${failed} row${failed === 1 ? "" : "s"} could not be saved`);
      if (created && !failed) {
        reset();
        onOpenChange(false);
      }
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import customers</DialogTitle>
          <DialogDescription>
            Name and Phone are required. Existing phones are skipped.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadXlsx(
                  "customer-import-template.xlsx",
                  [...CUSTOMER_IMPORT_HEADERS],
                  customerImportTemplateRows(selectedOutlet?.name ?? ""),
                )
              }
            >
              <Download /> Template
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <Upload /> Choose file
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="hidden"
              data-testid="customer-import-file"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </div>

          {fileName ? <p className="text-sm text-muted-foreground">{fileName}</p> : null}

          {!lockOutlet && outlets.length > 0 ? (
            <div>
              <Label className="mb-1.5">Default outlet</Label>
              <Select value={selectedOutlet?.name ?? ""} onValueChange={changeOutlet}>
                <SelectTrigger className="w-full" data-testid="customer-import-outlet">
                  <SelectValue placeholder="Select outlet…" />
                </SelectTrigger>
                <SelectContent>
                  {outlets.map((outlet) => (
                    <SelectItem key={outlet.locationId + outlet.name} value={outlet.name}>
                      {outlet.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {parseError ? (
            <p className="text-sm text-destructive" role="alert">
              {parseError}
            </p>
          ) : null}

          {rows.length ? (
            <div className="space-y-2">
              <p className="text-sm">
                {ready.length} ready · {duplicates} duplicate · {invalid} invalid
              </p>
              <div className="max-h-56 overflow-auto rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Row</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.map((row) => (
                      <TableRow key={row.rowNumber}>
                        <TableCell>{row.rowNumber}</TableCell>
                        <TableCell>{row.name || "—"}</TableCell>
                        <TableCell>{row.phone || "—"}</TableCell>
                        <TableCell
                          className={row.status === "ready" ? "" : "text-muted-foreground"}
                        >
                          {row.status === "ready" ? "Ready" : row.reason}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {rows.length > preview.length ? (
                <p className="text-xs text-muted-foreground">
                  Showing first {preview.length} of {rows.length} rows.
                </p>
              ) : null}
            </div>
          ) : null}

          {progress ? <p className="text-sm text-muted-foreground">{progress}</p> : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || ready.length === 0}
            onClick={() => void runImport()}
          >
            Import {ready.length || ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
