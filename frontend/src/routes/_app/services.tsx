import { createFileRoute } from "@tanstack/react-router";
import { Page } from "@/pages/Services/Services";

const title = "Service Catalogue";
const description = "Maintain the salon service catalogue with pricing, GST slabs, commissions and combo packages.";

export const Route = createFileRoute("/_app/services")({
  validateSearch: (search: Record<string, unknown>): { import?: "1" } => {
    const flag = search["import"];
    if (flag === "1" || flag === 1 || flag === true) return { import: "1" };
    return {};
  },
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
    ],
  }),
  component: Page,
});
