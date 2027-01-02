import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@tanstack/react-router", () => ({
  useSearch: () => ({}),
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { role: "ADMIN" } }),
}));

vi.mock("@/tenant", () => ({
  useTenant: () => ({
    org: {
      orgId: 1,
      locations: [
        { locationId: 1, name: "Main" },
        { locationId: 2, name: "Annex" },
      ],
    },
    location: null,
    locationId: "all",
  }),
}));

vi.mock("@/store", () => ({
  useData: () => ({
    allRows: { services: [], serviceProducts: [] },
    create: async () => undefined,
    remove: () => undefined,
    reloadCollections: async () => true,
    orgId: 1,
  }),
  useCollection: () => ({ rows: [] }),
}));

vi.mock("@/components/ImportOutletDialog", () => ({
  ImportOutletDialog: () => null,
}));

vi.mock("@/components/CrudPage", () => ({
  CrudPage: ({
    extraToolbar,
  }: {
    extraToolbar?: (ctx: { openNew: (overrides?: Record<string, unknown>) => void }) => unknown;
  }) => extraToolbar?.({ openNew: () => undefined }) ?? null,
}));

vi.mock("@/pages/Inventory/stock", () => ({
  useStockService: () => ({
    services: [],
    recipes: [],
    skus: [],
    remaining: () => 0,
  }),
}));

describe("Services import action", () => {
  it("renders the Apply across outlets button when All locations is selected", async () => {
    const { Page } = await import("@/pages/Services/Services");
    const html = renderToStaticMarkup(<Page />);
    expect(html).toContain("Apply across outlets");
    expect(html).toContain("New combo");
  });
});
