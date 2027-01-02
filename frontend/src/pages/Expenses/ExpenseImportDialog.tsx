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
import {
  EXPENSE_IMPORT_HEADERS,
  expenseImportTemplateRows,
  parseExpenseImportTable,
  type ExpenseImportOutlet,
  type ExpenseImportRow,
} from "@/pages/Expenses/expense-import";
import { expenseService } from "@/services/expense.service";
import { downloadXlsx } from "@/utils/export-xlsx";
import { readSpreadsheetFile } from "@/utils/read-xlsx";
import type { ExpenseRes } from "@/model/expenses";

export function ExpenseImportDialog({
  open,
  onOpenChange,
  orgId,
  outlets,
  defaultOutlet,
  lockOutlet,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: number;
  outlets: ExpenseImportOutlet[];
  defaultOutlet: ExpenseImportOutlet | null;
  lockOutlet: boolean;
  onImported: () => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [rows, setRows] = useState<ExpenseImportRow[]>([]);
  const [table, setTable] = useState<string[][]>([]);
  const [outletName, setOutletName] = useState(defaultOutlet?.name ?? "");
  const [busy, setBusy] = useState(false);

  const selectedOutlet = useMemo(() => {
    if (lockOutlet) return defaultOutlet;
    return outlets.find((outlet) => outlet.name === outletName) ?? defaultOutlet;
  }, [defaultOutlet, lockOutlet, outletName, outlets]);

  const ready = rows.filter((row) => row.status === "ready");
  const invalid = rows.filter((row) => row.status === "invalid").length;
  const preview = rows.slice(0, 12);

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
    if (fileRef.current) fileRef.current.value = "";
  }

  function parseTable(nextTable: string[][], outlet: ExpenseImportOutlet | null) {
    const result = parseExpenseImportTable(nextTable, {
      orgId,
      outlets,
      defaultOutlet: outlet,
      lockOutlet,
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
    const payloads = ready
      .map((row) => row.payload)
      .filter((row): row is ExpenseRes => Boolean(row));
    if (!payloads.length) {
      toast.message("No valid expenses to import");
      return;
    }
    setBusy(true);
    try {
      const result = await expenseService.importRows({
        orgId,
        rows: payloads.map((row) => ({
          ...row,
          id: 0,
          date: row.date,
        })),
      });
      toast.success(`Imported ${result.created} expense${result.created === 1 ? "" : "s"}`);
      await onImported();
      reset();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not import expenses");
    } finally {
      setBusy(false);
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
          <DialogTitle>Import expenses</DialogTitle>
          <DialogDescription>
            Date, category and amount are required. Outlet Manager and Receptionist imports stay
            Pending until approved.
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
                  "expense-import-template.xlsx",
                  [...EXPENSE_IMPORT_HEADERS],
                  expenseImportTemplateRows(),
                )
              }
            >
              <Download /> Template
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload /> Choose file
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="hidden"
              data-testid="expense-import-file"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </div>
          {fileName ? <p className="text-sm text-muted-foreground">{fileName}</p> : null}
          {!lockOutlet && outlets.length > 0 ? (
            <div>
              <Label className="mb-1.5">Default outlet</Label>
              <Select value={selectedOutlet?.name ?? ""} onValueChange={changeOutlet}>
                <SelectTrigger className="w-full">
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
                {ready.length} ready · {invalid} invalid
              </p>
              <div className="max-h-56 overflow-auto rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Row</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Outlet</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.map((row) => (
                      <TableRow key={row.rowNumber}>
                        <TableCell>{row.rowNumber}</TableCell>
                        <TableCell>{row.date || "—"}</TableCell>
                        <TableCell>{row.category || "—"}</TableCell>
                        <TableCell>{row.amount || "—"}</TableCell>
                        <TableCell>{row.outlet || "—"}</TableCell>
                        <TableCell className={row.status === "invalid" ? "text-destructive" : ""}>
                          {row.status === "ready" ? "Ready" : row.reason}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void runImport()} disabled={busy || ready.length === 0}>
            Import {ready.length || ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
