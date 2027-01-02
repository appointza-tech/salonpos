export type ApplyOutletSummary = {
  locationId: number;
  name: string;
  created: number;
  skipped: number;
  createdNames?: string[];
  skippedNames?: string[];
};

export type ApplyToOutletsRes = {
  outlets: ApplyOutletSummary[];
  created: number;
  skipped: number;
};

export function namesMatch(a: unknown, b: unknown) {
  return (
    String(a ?? "")
      .trim()
      .toLowerCase() ===
    String(b ?? "")
      .trim()
      .toLowerCase()
  );
}

export function formatApplySummary(result: ApplyToOutletsRes, noun: string) {
  const lines = (result.outlets ?? []).map(
    (outlet) => `${outlet.name || "Outlet"}: ${outlet.created} created, ${outlet.skipped} skipped`,
  );
  const head = `Applied ${noun}: ${result.created} created, ${result.skipped} skipped.`;
  return lines.length ? `${head} ${lines.join(" · ")}` : head;
}
