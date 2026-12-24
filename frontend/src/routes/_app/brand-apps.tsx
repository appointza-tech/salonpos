import { createFileRoute, redirect } from "@tanstack/react-router";
import { getStoredSession } from "@/context/AuthContext";
import { workspaceHomePath } from "@/session";

export const Route = createFileRoute("/_app/brand-apps")({
  beforeLoad: () => {
    const user = getStoredSession();
    throw redirect({ to: workspaceHomePath(user?.role, user?.viewPaths) as "/dashboard" });
  },
});
