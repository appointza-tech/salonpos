import { expect, test } from "../src/fixtures";
import { qaPrefix, uniquePhone } from "../src/prefix";
import {
  addCatalogueItem,
  chooseStylist,
  createCustomer,
  createService,
  createStaff,
  ensureTwoOutlets,
  findCustomerOnPos,
  selectHeaderOutlet,
  waitForQuote,
} from "../src/ui";

test.describe("coupons", () => {
  test("a reference code is unique and discounts the POS bill", async ({ page }) => {
    const prefix = qaPrefix();
    const code = `E2E${String(Date.now()).slice(-6)}`;
    const { a: outlet } = await ensureTwoOutlets(page, prefix);
    const first = `${prefix} Scheme`;
    const second = `${prefix} Scheme 2`;

    await page.goto("/coupons");
    await page.getByRole("button", { name: "Create coupon scheme" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#coupon-title").fill(first);
    await dialog.locator("#coupon-code").fill(code);
    await dialog.locator("#coupon-discount-value").fill("10");
    await labeledInput(dialog, "Coupon quantity").fill("1");
    await labeledInput(dialog, "End date").fill(`${new Date().getFullYear() + 1}-12-31`);
    await dialog.getByText("Status", { exact: true }).locator("xpath=..").getByRole("combobox").click();
    await page.getByRole("option", { name: "Active", exact: true }).click();
    await dialog.getByRole("button", { name: "Create coupon" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(code).first()).toBeVisible();

    await page.getByRole("button", { name: "Create coupon scheme" }).click();
    const again = page.getByRole("dialog");
    await again.locator("#coupon-title").fill(second);
    await again.locator("#coupon-code").fill(code);
    await again.getByRole("button", { name: "Create coupon" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: /already used/i })).toBeVisible();
    await expect(again).toBeVisible();
    await again.getByRole("button", { name: "Cancel" }).click();

    const customer = `${prefix} Coupon`;
    const phone = uniquePhone();
    const stylist = `${prefix} Stylist`;
    const service = `${prefix} Service`;
    await createStaff(page, { name: stylist, phone: uniquePhone(), outlet });
    await createService(page, { name: service, price: 600, gst: "5", outlet });
    await createCustomer(page, { name: customer, phone, outlet });

    await page.goto("/pos");
    await selectHeaderOutlet(page, outlet);
    await findCustomerOnPos(page, phone, customer);
    await chooseStylist(page, stylist);
    await addCatalogueItem(page, "services", service);
    await page.getByPlaceholder("Enter coupon code").fill(code);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await waitForQuote(page);
    await expect(page.getByText(code).first()).toBeVisible();
    await expect(page.getByText(/₹60/).first()).toBeVisible();
    await page.getByTestId("pos-generate-bill").click();
    await expect(page.getByText(/generated/i)).toBeVisible();
  });
});

function labeledInput(scope: import("@playwright/test").Locator, label: string) {
  return scope.getByText(label, { exact: true }).locator("xpath=..").locator("input");
}
