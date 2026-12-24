import { expect, test } from "../src/fixtures";
import { qaPrefix, uniquePhone } from "../src/prefix";
import {
  addCatalogueItem,
  chooseStylist,
  createCustomer,
  createStaff,
  ensureTwoOutlets,
  findCustomerOnPos,
  openCreate,
  pickOption,
  selectHeaderOutlet,
  submitDialog,
  tableView,
  waitForQuote,
} from "../src/ui";

test.describe("inventory", () => {
  test("stock in shows on movements, a sale reduces it, and overselling is blocked", async ({ page }) => {
    const prefix = qaPrefix();
    const { a: outlet } = await ensureTwoOutlets(page, prefix);
    const product = `${prefix} Serum`;
    const customer = `${prefix} Buyer`;
    const phone = uniquePhone();
    const stylist = `${prefix} Stylist`;

    await createStaff(page, { name: stylist, phone: uniquePhone(), outlet });
    await createCustomer(page, { name: customer, phone, outlet });

    await page.goto("/inventory");
    await selectHeaderOutlet(page, outlet);
    const dialog = await openCreate(page, "Create Product");
    await dialog.getByLabel("Item name").fill(product);
    await pickOption(page, dialog.locator("#category"), "Retail");
    await dialog.getByLabel("Retail price").fill("100");
    await dialog.getByLabel("Reorder level").fill("1");
    if (await dialog.getByTestId("crud-location").count()) {
      await pickOption(page, dialog.getByTestId("crud-location"), new RegExp(outlet));
    }
    await submitDialog(dialog, "Create Product");

    await tableView(page);
    await page.getByPlaceholder(/Search/i).fill(product);
    await page.getByRole("row", { name: new RegExp(product) }).getByRole("button", { name: /^Edit / }).click();
    const edit = page.getByRole("dialog");
    await expect(edit.getByPlaceholder("e.g. 10")).toBeVisible();
    await edit.getByPlaceholder("e.g. 10").fill("2");
    await edit.getByRole("button", { name: "Post stock in" }).click();
    await expect(page.locator("[data-sonner-toast]")).toContainText(/Added 2/i);
    await edit.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: "Stock movements" }).click();
    await expect(page.getByText("No stock movements yet.")).toHaveCount(0);
    await expect(page.getByText(product).first()).toBeVisible();
    await expect(page.getByText("Adjustment").first()).toBeVisible();

    await selectHeaderOutlet(page, "All locations");
    await expect(page.getByText(product).first()).toBeVisible();
    await selectHeaderOutlet(page, outlet);
    await expect(page.getByText(product).first()).toBeVisible();

    await page.goto("/pos");
    await selectHeaderOutlet(page, outlet);
    await findCustomerOnPos(page, phone, customer);
    await chooseStylist(page, stylist);
    await addCatalogueItem(page, "products", product);
    await waitForQuote(page);
    await page.getByTestId("pos-generate-bill").click();
    await expect(page.getByText(/generated/i)).toBeVisible();

    await page.goto("/inventory");
    await selectHeaderOutlet(page, outlet);
    await page.getByRole("button", { name: "Stock movements" }).click();
    await expect(page.getByText("No stock movements yet.")).toHaveCount(0);
    await expect(page.getByText(product).first()).toBeVisible();
    await expect(page.getByText("Sale").first()).toBeVisible();
    await selectHeaderOutlet(page, "All locations");
    await expect(page.getByText("Sale").first()).toBeVisible();

    await page.getByRole("button", { name: "Products & balance" }).click();
    await tableView(page);
    await page.getByPlaceholder(/Search/i).fill(product);
    await expect(page.getByRole("row", { name: new RegExp(product) })).toContainText(/\b1\b/);

    await page.goto("/pos");
    await selectHeaderOutlet(page, outlet);
    await findCustomerOnPos(page, phone, customer);
    await page.getByTestId(`pos-tab-products`).click();
    await page.getByPlaceholder(/Search products/i).fill(product);
    const item = page.locator(`[data-testid="pos-catalogue-item"][data-item-name="${product}"]`);
    await item.click();
    await page.getByRole("button", { name: `Increase ${product}` }).click();
    await page.getByRole("button", { name: `Increase ${product}` }).click();
    await expect(page.locator("[data-sonner-toast]")).toContainText(/Only \d+ units|Out of stock/i);
  });
});
