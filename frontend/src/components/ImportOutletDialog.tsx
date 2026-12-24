import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Row } from "@/store";

export function namesMatch(a: unknown, b: unknown) {
  return String(a ?? "")
    .trim()
    .toLowerCase() ===
    String(b ?? "")
      .trim()
      .toLowerCase();
}

export function rowsForOutlet(rows: Row[], locationId: string | number) {
  return rows.filter((row) => String(row["locationId"] ?? "") === String(locationId));
}

export function importableRows(source: Row[], target: Row[]) {
  return source.filter((row) => !target.some((hit) => namesMatch(hit["name"], row["name"])));
}

type OutletOption = { locationId: string; name: string };

export function ImportOutletDialog({
  open,
  onOpenChange,
  title,
  noun,
  outlets,
  targetLocationId,
  targetOutletName,
  rows,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  noun: string;
  outlets: OutletOption[];
  targetLocationId: string;
  targetOutletName: string;
  rows: Row[];
  onImport: (picked: Row[]) => Promise<void>;
}) {
  const sources = outlets.filter((o) => o.locationId !== targetLocationId);
  const [sourceId, setSourceId] = useState(sources[0]?.locationId ?? "");
  const sourceRows = useMemo(() => rowsForOutlet(rows, sourceId), [rows, sourceId]);
  const targetRows = useMemo(() => rowsForOutlet(rows, targetLocationId), [rows, targetLocationId]);
  const available = useMemo(() => importableRows(sourceRows, targetRows), [sourceRows, targetRows]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  const picked = available.filter((row) => selected[String(row.id)] !== false);

  async function run() {
    if (!targetLocationId || targetLocationId === "all" || targetLocationId === "0") {
      toast.error("Select an outlet in the header first");
      return;
    }
    if (!sourceId) {
      toast.error("Pick a source outlet");
      return;
    }
    if (!picked.length) {
      toast.message(`No new ${noun} to import`);
      return;
    }
    setBusy(true);
    try {
      await onImport(picked);
      toast.success(`Imported ${picked.length} ${noun} into ${targetOutletName}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not import ${noun}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Copy {noun} from another outlet into {targetOutletName || "this outlet"}. Items with the same name
            are skipped so you can run this more than once.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="mb-1.5">Source outlet</Label>
            <Select
              value={sourceId}
              onValueChange={(v) => {
                setSourceId(v);
                setSelected({});
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Pick an outlet" />
              </SelectTrigger>
              <SelectContent>
                {sources.map((o) => (
                  <SelectItem key={o.locationId} value={o.locationId}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span>{available.length} available</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                const next: Record<string, boolean> = {};
                for (const row of available) next[String(row.id)] = true;
                setSelected(next);
              }}
            >
              Select all
            </Button>
          </div>
          <ul className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
            {available.length === 0 ? (
              <li className="text-sm text-muted-foreground">Nothing new to import from this outlet.</li>
            ) : (
              available.map((row) => {
                const id = String(row.id);
                const checked = selected[id] !== false;
                return (
                  <li key={id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) => setSelected((prev) => ({ ...prev, [id]: Boolean(v) }))}
                    />
                    <span className="truncate">{String(row["name"] ?? id)}</span>
                  </li>
                );
              })
            )}
          </ul>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={busy} onClick={() => void run()}>
            Import selected
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
