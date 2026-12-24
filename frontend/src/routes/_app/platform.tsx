import { createFileRoute, redirect } from "@tanstack/react-router";
import { getStoredSession } from "@/context/AuthContext";
import { PlatformPage } from "@/pages/Platform/Platform";
import { workspaceHomePath } from "@/session";

const title = "Platform console";
const description = "SUPER_ADMIN console: all organizations, admins, subscription plans, payments and platform analytics.";

export const Route = createFileRoute("/_app/platform")({
  beforeLoad: () => {
    const user = getStoredSession();
    if (!user) throw redirect({ to: "/login" });
    if (user.role !== "SUPER_ADMIN") throw redirect({ to: workspaceHomePath(user.role, user.viewPaths) as "/dashboard" });
  },
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
    ],
  }),
  component: PlatformPage,
});
