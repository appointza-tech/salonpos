import { useEffect, useMemo, useState } from "react";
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
import { formatApplySummary, namesMatch, type ApplyToOutletsRes } from "@/lib/outlet-apply";

export { namesMatch };

export function rowsForOutlet(rows: Row[], locationId: string | number) {
  return rows.filter((row) => String(row["locationId"] ?? "") === String(locationId));
}

export function importableRows(source: Row[], target: Row[]) {
  return source.filter((row) => !target.some((hit) => namesMatch(hit["name"], row["name"])));
}

export type OutletOption = { locationId: string; name: string };

function isAllLocations(locationId: string) {
  return !locationId || locationId === "all" || locationId === "0";
}

export function ImportOutletDialog({
  open,
  onOpenChange,
  title,
  noun,
  outlets,
  targetLocationId,
  targetOutletName,
  rows,
  presetItemIds,
  sourceLocked,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  noun: string;
  outlets: OutletOption[];
  targetLocationId: string;
  targetOutletName: string;
  rows: Row[];
  presetItemIds?: string[];
  sourceLocked?: boolean;
  onApply: (itemIds: number[], targetLocationIds: number[]) => Promise<ApplyToOutletsRes>;
}) {
  const applyMode = Boolean(presetItemIds?.length) || Boolean(sourceLocked);
  const defaultSource = isAllLocations(targetLocationId)
    ? (outlets[0]?.locationId ?? "")
    : targetLocationId;
  const [sourceId, setSourceId] = useState(defaultSource);
  const sourceRows = useMemo(() => {
    if (presetItemIds?.length) {
      const wanted = new Set(presetItemIds.map(String));
      return rows.filter((row) => wanted.has(String(row.id)));
    }
    return rowsForOutlet(rows, sourceId);
  }, [rows, sourceId, presetItemIds]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [targets, setTargets] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<ApplyToOutletsRes | null>(null);

  const picked = sourceRows.filter((row) => selected[String(row.id)] !== false);
  const targetChoices = outlets.filter((o) => applyMode || o.locationId !== sourceId);
  const pickedTargets = targetChoices.filter((o) => targets[o.locationId]);
  const allTargetsChecked = targetChoices.length > 0 && pickedTargets.length === targetChoices.length;

  const outletKey = outlets.map((o) => o.locationId).join(",");
  const presetKey = (presetItemIds ?? []).join(",");
  useEffect(() => {
    if (!open) return;
    const nextSource = isAllLocations(targetLocationId) ? (outlets[0]?.locationId ?? "") : targetLocationId;
    setSourceId(nextSource);
    const nextSelected: Record<string, boolean> = {};
    const items = presetItemIds?.length
      ? rows.filter((row) => presetItemIds.includes(String(row.id)))
      : rowsForOutlet(rows, nextSource);
    for (const row of items) nextSelected[String(row.id)] = true;
    setSelected(nextSelected);
    const nextTargets: Record<string, boolean> = {};
    if (!applyMode && !isAllLocations(targetLocationId)) nextTargets[targetLocationId] = true;
    setTargets(nextTargets);
    setSummary(null);
    // outletKey / presetKey stand in for list identity so a new array does not reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, targetLocationId, outletKey, presetKey, applyMode]);

  async function run() {
    if (!sourceId && !presetItemIds?.length) {
      toast.error("Pick a source outlet");
      return;
    }
    if (!picked.length) {
      toast.message(`No ${noun} selected`);
      return;
    }
    if (!pickedTargets.length) {
      toast.error("Pick at least one target outlet");
      return;
    }
    setBusy(true);
    try {
      const result = await onApply(
        picked.map((row) => Number(row.id)).filter((id) => id > 0),
        pickedTargets.map((o) => Number(o.locationId)).filter((id) => id > 0),
      );
      setSummary(result);
      toast.success(formatApplySummary(result, noun));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not apply ${noun}`);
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
            Choose {noun} and one or more outlets, then apply in one action. Items with the same name
            on a target outlet are skipped so you can run this more than once.
            {targetOutletName && !isAllLocations(targetLocationId) && !applyMode
              ? ` Current outlet: ${targetOutletName}.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {!applyMode ? (
            <div>
              <Label className="mb-1.5">Source outlet</Label>
              <Select
                value={sourceId}
                onValueChange={(v) => {
                  setSourceId(v);
                  const next: Record<string, boolean> = {};
                  for (const row of rowsForOutlet(rows, v)) next[String(row.id)] = true;
                  setSelected(next);
                  setTargets((prev) => {
                    const copy = { ...prev };
                    delete copy[v];
                    return copy;
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pick an outlet" />
                </SelectTrigger>
                <SelectContent>
                  {outlets.map((o) => (
                    <SelectItem key={o.locationId} value={o.locationId}>
                      {o.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="flex items-center justify-between text-sm">
            <span>{sourceRows.length} available</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                const next: Record<string, boolean> = {};
                for (const row of sourceRows) next[String(row.id)] = true;
                setSelected(next);
              }}
            >
              Select all
            </Button>
          </div>
          <ul className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
            {sourceRows.length === 0 ? (
              <li className="text-sm text-muted-foreground">Nothing to apply from this outlet.</li>
            ) : (
              sourceRows.map((row) => {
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
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <Label>Target outlets</Label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={allTargetsChecked}
                  onCheckedChange={(v) => {
                    const next: Record<string, boolean> = {};
                    if (v) {
                      for (const o of targetChoices) next[o.locationId] = true;
                    }
                    setTargets(next);
                  }}
                />
                All outlets
              </label>
            </div>
            <ul className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
              {targetChoices.length === 0 ? (
                <li className="text-sm text-muted-foreground">No other outlets available.</li>
              ) : (
                targetChoices.map((o) => (
                  <li key={o.locationId} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={Boolean(targets[o.locationId])}
                      onCheckedChange={(v) =>
                        setTargets((prev) => ({ ...prev, [o.locationId]: Boolean(v) }))
                      }
                    />
                    <span>{o.name}</span>
                  </li>
                ))
              )}
            </ul>
          </div>
          {summary ? (
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
              <p className="font-medium">
                {summary.created} created · {summary.skipped} skipped
              </p>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {summary.outlets.map((outlet) => (
                  <li key={outlet.locationId}>
                    {outlet.name}: {outlet.created} created, {outlet.skipped} skipped
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {summary ? "Close" : "Cancel"}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void run()}>
            Apply to selected outlets
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
