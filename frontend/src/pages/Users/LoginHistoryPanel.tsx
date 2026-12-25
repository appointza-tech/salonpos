import { useEffect, useState } from "react";
import { Shield } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { loginHistoryService } from "@/services/login-history.service";
import type { LoginHistoryRes } from "@/model/login-history";

function whenLabel(raw: string) {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw || "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function LoginHistoryPanel({
  orgWide,
  title = "Login history",
}: {
  orgWide: boolean;
  title?: string;
}) {
  const [rows, setRows] = useState<LoginHistoryRes[]>([]);
  const [filter, setFilter] = useState<"" | "Yes" | "No">("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void loginHistoryService
      .list({ id: 0, orgId: 0, userId: 0, success: filter })
      .then((items) => {
        if (!cancelled) setRows(items ?? []);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load login history");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filter]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shield className="size-5 text-primary" />
          <h2 className="font-display text-lg">{title}</h2>
        </div>
        <div className="flex gap-1">
          {(
            [
              ["", "All"],
              ["Yes", "Successful"],
              ["No", "Failed"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={label}
              type="button"
              size="sm"
              variant={filter === value ? "default" : "outline"}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {orgWide
          ? "Every workspace sign-in is stored with IP address, location, device, and outlet. Failed attempts are kept for security review."
          : "Your recent sign-ins, with IP address, location, and device. Contact the salon owner if you do not recognise a row."}
      </p>
      {loading ? <p className="text-sm text-muted-foreground">Loading login history…</p> : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!loading && !error && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No login history yet.</p>
      ) : null}
      {rows.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">When</th>
                {orgWide ? <th className="px-3 py-2 font-medium">User</th> : null}
                <th className="px-3 py-2 font-medium">Result</th>
                <th className="px-3 py-2 font-medium">IP address</th>
                <th className="px-3 py-2 font-medium">Location</th>
                <th className="px-3 py-2 font-medium">Device</th>
                <th className="px-3 py-2 font-medium">Outlet</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="px-3 py-2 whitespace-nowrap">{whenLabel(row.createdon)}</td>
                  {orgWide ? (
                    <td className="px-3 py-2">
                      <div className="font-medium">{row.userName || row.identifier || "Unknown"}</div>
                      <div className="text-xs text-muted-foreground">{row.role || row.identifier}</div>
                    </td>
                  ) : null}
                  <td className="px-3 py-2">
                    <Badge variant={row.success ? "secondary" : "destructive"}>
                      {row.success ? "Success" : "Failed"}
                    </Badge>
                    <div className="mt-1 text-xs text-muted-foreground">{row.reason || row.eventName}</div>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{row.ipAddress || "—"}</td>
                  <td className="px-3 py-2">{row.location || "Unknown"}</td>
                  <td className="px-3 py-2">{row.device || "Unknown"}</td>
                  <td className="px-3 py-2">{row.outlet || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
