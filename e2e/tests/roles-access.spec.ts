import { expect, test } from "../src/fixtures";
import { login } from "../src/auth";
import { baseURL } from "../src/env";
import { installMessageGuard } from "../src/messaging";
import { qaPrefix, uniquePhone } from "../src/prefix";
import {
  createCustomer,
  createService,
  createStaff,
  ensureTwoOutlets,
  istDate,
  openCreate,
  pickOption,
  readScope,
  selectHeaderOutlet,
  submitDialog,
} from "../src/ui";

const denied = [
  "/reports",
  "/settings",
  "/users",
  "/payroll",
  "/roles",
];

test.describe.configure({ mode: "serial" });

test.describe("roles and access", () => {
  test("visiting /roles does not insert another set of roles", async ({ page }) => {
    await page.goto("/staff");
    const { orgId } = await readScope(page);
    const before = await roleCount(page, orgId);
    await page.goto("/roles");
    await expect(page.getByRole("heading", { name: "Roles & permissions" })).toBeVisible();
    await page.reload();
    await page.goto("/roles");
    await expect(page.getByText("Owner").first()).toBeVisible();
    const after = await roleCount(page, orgId);
    expect(after).toBe(before);
  });

  test("the user role dropdown is populated without opening /roles", async ({ page }) => {
    await page.goto("/users");
    const dialog = await openCreate(page, "Create User");
    await dialog.locator("#role").click();
    await expect(page.getByRole("option", { name: /^Receptionist\b/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /^Stylist\b/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /^Owner\b/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  test("a receptionist is limited to one outlet and blocked from admin screens and APIs", async ({ page, browser }) => {
    const prefix = qaPrefix();
    const { a: outletA, b: outletB } = await ensureTwoOutlets(page, prefix);
    const phoneA = uniquePhone();
    const phoneB = uniquePhone();
    const guestA = `${prefix} Here`;
    const guestB = `${prefix} Elsewhere`;
    await createCustomer(page, { name: guestA, phone: phoneA, outlet: outletA });
    await createCustomer(page, { name: guestB, phone: phoneB, outlet: outletB });

    await page.goto("/staff");
    await selectHeaderOutlet(page, outletB);
    const other = await readScope(page);
    const userPhone = uniquePhone();
    const userName = `${prefix} Desk`;
    await page.goto("/users");
    const dialog = await openCreate(page, "Create User");
    await dialog.getByLabel("Name", { exact: true }).fill(userName);
    await dialog.getByLabel("Email").fill(`qa.${Date.now()}@example.com`);
    await dialog.getByLabel("Phone").fill(userPhone);
    await dialog.locator("#password").fill("E2ePass1");
    await pickOption(page, dialog.locator("#role"), /^Receptionist\b/);
    if (await dialog.locator("#outlet").count()) {
      await pickOption(page, dialog.locator("#outlet"), new RegExp(outletA));
    }
    if (await dialog.getByTestId("crud-location").count()) {
      await pickOption(page, dialog.getByTestId("crud-location"), new RegExp(outletA));
    }
    await pickOption(page, dialog.locator("#status"), "Active");
    await submitDialog(dialog, "Create User");

    const context = await browser.newContext({
      baseURL: baseURL(),
      storageState: { cookies: [], origins: [] },
      ignoreHTTPSErrors: true,
    });
    const desk = await context.newPage();
    const hits = await installMessageGuard(desk);
    try {
      await login(desk, { mobile: userPhone, password: "E2ePass1", allowPasswordChange: true });
      await expect(desk.getByLabel("Location (assigned)")).toHaveValue(new RegExp(outletA));
      await expect(desk.getByLabel("Select location")).toHaveCount(0);
      await expect(desk.getByText("All outlets")).toHaveCount(0);
      await expect(desk.getByLabel("Location (assigned)")).not.toHaveValue(/all outlets/i);

      await desk.goto("/customers");
      await desk.getByPlaceholder("Search customers…").fill(guestB);
      await expect(desk.getByRole("link", { name: guestB })).toHaveCount(0);
      await desk.getByPlaceholder("Search customers…").fill(guestA);
      await expect(desk.getByRole("link", { name: guestA })).toBeVisible();

      for (const path of denied) {
        await desk.goto(path);
        await expect(desk.getByTestId("access-denied")).toBeVisible();
      }

      const token = await desk.evaluate(() => {
        const raw = localStorage.getItem("salon-crm-tokens-v1");
        return raw ? (JSON.parse(raw) as { access_token?: string }).access_token || "" : "";
      });
      const otherId = Number(process.env.E2E_OUTLET_B_ID || other.locationId);
      const customerRes = await desk.request.post("/api/Customer/Select", {
        data: { item: { orgId: other.orgId, locationId: otherId } },
        headers: { Authorization: `Bearer ${token}` },
      });
      expect([401, 403]).toContain(customerRes.status());
      const userRes = await desk.request.post("/api/User/Select", {
        data: { item: { orgId: other.orgId } },
        headers: { Authorization: `Bearer ${token}` },
      });
      expect([401, 403]).toContain(userRes.status());
      expect(hits, `Receptionist login called a messaging endpoint: ${hits.join(", ")}`).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("a stylist sees only their own clients and cannot open admin URLs", async ({ page, browser }) => {
    const prefix = qaPrefix();
    const { a: outlet } = await ensureTwoOutlets(page, prefix);
    const stylistName = `${prefix} Stylist`;
    const email = `qa.stylist.${Date.now()}@example.com`;
    const phone = uniquePhone();
    const mine = `${prefix} Mine`;
    const otherGuest = `${prefix} Other`;
    const service = `${prefix} Cut`;
    await createService(page, { name: service, price: 400, gst: "18", outlet });
    await createStaff(page, { name: stylistName, phone: uniquePhone(), outlet, email, role: "Senior Stylist" });
    await createCustomer(page, { name: mine, phone: uniquePhone(), outlet });
    await createCustomer(page, { name: otherGuest, phone: uniquePhone(), outlet });

    await page.goto("/appointments");
    await selectHeaderOutlet(page, outlet);
    const dialog = await openCreate(page, "Create Appointment");
    await pickOption(page, dialog.locator("#customer"), new RegExp(mine));
    await dialog.locator("#appointment-service").click();
    await page.getByPlaceholder("Type to search services…").fill(service);
    await page.getByRole("option", { name: new RegExp(service) }).click();
    await pickOption(page, dialog.locator("#staff"), new RegExp(stylistName));
    await dialog.getByLabel("Date").fill(istDate(1));
    await dialog.locator('input[type="time"]').fill("12:00");
    await submitDialog(dialog, "Create Appointment");

    await page.goto("/users");
    const userDialog = await openCreate(page, "Create User");
    await userDialog.getByLabel("Name", { exact: true }).fill(stylistName);
    await userDialog.getByLabel("Email").fill(email);
    await userDialog.getByLabel("Phone").fill(phone);
    await userDialog.locator("#password").fill("E2ePass1");
    await pickOption(page, userDialog.locator("#role"), /^Stylist\b/);
    if (await userDialog.locator("#outlet").count()) {
      await pickOption(page, userDialog.locator("#outlet"), new RegExp(outlet));
    }
    if (await userDialog.getByTestId("crud-location").count()) {
      await pickOption(page, userDialog.getByTestId("crud-location"), new RegExp(outlet));
    }
    await pickOption(page, userDialog.locator("#status"), "Active");
    await submitDialog(userDialog, "Create User");

    const context = await browser.newContext({
      baseURL: baseURL(),
      storageState: { cookies: [], origins: [] },
      ignoreHTTPSErrors: true,
    });
    const stylist = await context.newPage();
    const hits = await installMessageGuard(stylist);
    try {
      await login(stylist, { mobile: phone, password: "E2ePass1", allowPasswordChange: true });
      await stylist.goto("/customers");
      await stylist.getByPlaceholder("Search customers…").fill(prefix);
      await expect(stylist.getByRole("link", { name: mine })).toBeVisible();
      await expect(stylist.getByRole("link", { name: otherGuest })).toHaveCount(0);
      for (const path of [...denied, "/pos"]) {
        await stylist.goto(path);
        await expect(stylist.getByTestId("access-denied")).toBeVisible();
      }
      expect(hits, `Stylist login called a messaging endpoint: ${hits.join(", ")}`).toEqual([]);
    } finally {
      await context.close();
    }
  });
});

async function roleCount(page: import("@playwright/test").Page, orgId: number) {
  const token = await page.evaluate(() => {
    const raw = localStorage.getItem("salon-crm-tokens-v1");
    return raw ? (JSON.parse(raw) as { access_token?: string }).access_token || "" : "";
  });
  const res = await page.request.post("/api/Role/Select", {
    data: { item: { orgId } },
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.ok()).toBeTruthy();
  const body = (await res.json()) as { item?: unknown[]; Item?: unknown[] };
  const rows = body.item ?? body.Item ?? [];
  return rows.length;
}
