import { expect, test } from "../src/fixtures";
import { istDate, qaPrefix, uniquePhone } from "../src/prefix";
import {
  createStaff,
  ensureTwoOutlets,
  openCreate,
  pickOption,
  selectHeaderOutlet,
  submitDialog,
  tableView,
} from "../src/ui";

test.describe("staff", () => {
  test("changing the shift date range stays responsive", async ({ page }) => {
    const prefix = qaPrefix();
    const { a: outlet } = await ensureTwoOutlets(page, prefix);
    await page.goto("/shifts");
    await selectHeaderOutlet(page, outlet);
    const dialog = await openCreate(page, "Create shift");
    const started = Date.now();
    await dialog.getByLabel("From date").fill("0026-01-01");
    await dialog.locator("#dateTo").fill("9999-12-31");
    await dialog.getByRole("button", { name: "Cancel" }).click({ timeout: 8_000 });
    expect(Date.now() - started).toBeLessThan(8_000);
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Create shift" })).toBeEnabled();
  });

  test("leave can be applied and approved, and attendance shows it on today's row", async ({ page }) => {
    const prefix = qaPrefix();
    const { a: outlet } = await ensureTwoOutlets(page, prefix);
    const staff = `${prefix} Leave`;
    const today = istDate(0);
    await createStaff(page, { name: staff, phone: uniquePhone(), outlet, role: "Receptionist" });

    await page.goto("/leaves");
    await selectHeaderOutlet(page, outlet);
    const dialog = await openCreate(page, "Create Leave request");
    await pickOption(page, dialog.locator("#staffId"), new RegExp(staff));
    await dialog.locator("#fromDate").fill(today);
    await dialog.locator("#toDate").fill(today);
    await pickOption(page, dialog.locator("#type"), "Casual Leave");
    await pickOption(page, dialog.locator("#status"), "Pending");
    await dialog.getByLabel("Reason").fill(prefix);
    await submitDialog(dialog, "Create Leave request");

    await tableView(page);
    const row = page.getByRole("row", { name: new RegExp(staff) });
    await expect(row.getByRole("combobox").filter({ hasText: "Pending" })).toBeVisible();
    await row.getByRole("button", { name: /^Edit / }).click();
    const edit = page.getByRole("dialog");
    await pickOption(page, edit.locator("#status"), "Approved");
    await submitDialog(edit, "Save changes");
    await expect(
      page.getByRole("row", { name: new RegExp(staff) }).getByRole("combobox").filter({ hasText: "Approved" }),
    ).toBeVisible();

    await page.goto("/attendance");
    await selectHeaderOutlet(page, outlet);
    await page.locator('input[type="month"]').fill(today.slice(0, 7));
    await tableView(page);
    const todayRow = page.getByRole("row").filter({ hasText: staff }).filter({ hasText: today });
    await expect(todayRow).toBeVisible();
    await expect(todayRow).toContainText("Leave");
  });
});
