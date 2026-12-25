import { appVersionLabel } from "@/app-version";
import { cn } from "@/utils/utils";

export function AppVersionLabel({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)} data-testid="app-version">
      Version {appVersionLabel()}
    </p>
  );
}
