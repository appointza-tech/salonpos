import { expect, type Locator, type Page } from "@playwright/test";
import { istDate, qaPrefix } from "./prefix";

export async function gotoApp(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("body")).not.toHaveText(/^\s*$/);
}

export async function tableView(page: Page) {
  const button = page.getByRole("button", { name: "Table view" });
  if (await button.count()) await button.first().click();
}

export async function openCreate(page: Page, name: string | RegExp) {
  await page.getByRole("button", { name }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function pickOption(page: Page, trigger: Locator, option: string | RegExp) {
  await trigger.click();
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  await list.getByRole("option", { name: option }).first().click();
}

export function byLabel(scope: Locator, label: string) {
  return scope.locator("label").filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }).locator("xpath=..").locator("input, textarea").first();
}

export async function submitDialog(dialog: Locator, name: string | RegExp) {
  await dialog.getByRole("button", { name }).click();
  await expect(dialog).toBeHidden();
}

export async function readScope(page: Page) {
  const text = (await page.getByTestId("tenant-scope").innerText()).trim();
  const [org, loc] = text.split("/").map((s) => s.trim());
  return { orgId: Number(org), locationId: loc || "" };
}

export async function outletNames(page: Page) {
  const locked = page.getByLabel("Location (assigned)");
  if (await locked.count()) {
    const value = await locked.inputValue();
    return value ? [value] : [];
  }
  await page.getByLabel("Select location").click();
  const labels = await page.getByRole("option").allTextContents();
  await page.keyboard.press("Escape");
  return labels
    .map((label) => label.split("·")[0]!.trim())
    .filter((name) => name && !/^all locations$/i.test(name));
}

export async function selectHeaderOutlet(page: Page, name: string) {
  const locked = page.getByLabel("Location (assigned)");
  const switcher = page.getByLabel("Select location");
  await expect(locked.or(switcher).first()).toBeVisible();
  if (await locked.count()) {
    await expect(locked).toHaveValue(new RegExp(escapeRegExp(name)));
    return;
  }
  await pickOption(page, switcher, new RegExp(escapeRegExp(name)));
}

export async function ensureTwoOutlets(page: Page, prefix: string) {
  await gotoApp(page, "/dashboard");
  await expect(page.getByLabel(/Organisation|Select organisation/)).toBeVisible();
  const wantedA = (process.env.E2E_OUTLET_A_NAME || "").trim();
  const wantedB = (process.env.E2E_OUTLET_B_NAME || "").trim();
  let names = await outletNames(page);
  if (wantedA && !names.some((n) => n === wantedA)) {
    throw new Error(`E2E_OUTLET_A_NAME "${wantedA}" is not in the outlet switcher (${names.join(", ")})`);
  }
  if (wantedB && !names.some((n) => n === wantedB)) {
    throw new Error(`E2E_OUTLET_B_NAME "${wantedB}" is not in the outlet switcher (${names.join(", ")})`);
  }
  const a = wantedA || names[0];
  if (!a) throw new Error("This organisation has no outlets.");
  let b = wantedB || names.find((n) => n !== a);
  if (!b) {
    b = `${prefix} Outlet`;
    await createOutlet(page, b);
    await page.goto("/dashboard");
    names = await outletNames(page);
    if (!names.some((n) => n === b)) throw new Error(`Created outlet "${b}" did not appear in the switcher.`);
  }
  return { a, b };
}

async function createOutlet(page: Page, name: string) {
  await gotoApp(page, "/franchises");
  const dialog = await openCreate(page, "Create Outlet");
  await dialog.getByLabel("Outlet name").fill(name);
  await byLabel(dialog, "Address").fill("QA lane");
  await dialog.getByLabel("City").fill("QA City");
  await submitDialog(dialog, "Create Outlet");
  await expect(page.getByText(name).first()).toBeVisible();
}

export async function createCustomer(page: Page, input: { name: string; phone: string; outlet: string }) {
  await gotoApp(page, "/customers");
  const dialog = await openCreate(page, "Create customer");
  await dialog.getByLabel("Full name").fill(input.name);
  await dialog.locator("#customer-phone").fill(input.phone);
  await pickOption(page, dialog.getByTestId("customer-outlet"), input.outlet);
  const whatsapp = dialog.getByRole("checkbox", { name: "This is a WhatsApp number" });
  if (await whatsapp.isChecked()) await whatsapp.uncheck();
  await submitDialog(dialog, "Create customer");
  await selectHeaderOutlet(page, input.outlet);
  await page.getByPlaceholder("Search customers…").fill(input.name);
  await expect(page.getByRole("link", { name: input.name }).first()).toBeVisible();
}

export async function createService(
  page: Page,
  input: { name: string; price: number; gst: string; outlet: string; duration?: number },
) {
  await gotoApp(page, "/services");
  await selectHeaderOutlet(page, input.outlet);
  const dialog = await openCreate(page, "Create service");
  await pickOption(page, dialog.locator("#type"), "Single");
  await dialog.getByLabel("Service name").fill(input.name);
  await pickOption(page, dialog.locator("#category"), "Hair");
  await dialog.getByLabel("Duration (min)").fill(String(input.duration ?? 30));
  await dialog.getByLabel(/Price/).fill(String(input.price));
  await expect(dialog.locator("#gstRate")).toHaveCount(0);
  await dialog.getByLabel("Commission %").fill("10");
  await pickOption(page, dialog.locator("#active"), "Yes");
  if (await dialog.getByTestId("crud-location").count()) {
    await pickOption(page, dialog.getByTestId("crud-location"), new RegExp(escapeRegExp(input.outlet)));
  }
  await submitDialog(dialog, "Create service");
}

export async function createStaff(page: Page, input: { name: string; phone: string; outlet: string; email?: string; role?: string }) {
  await gotoApp(page, "/staff");
  await selectHeaderOutlet(page, input.outlet);
  const dialog = await openCreate(page, "Create Staff");
  await dialog.getByLabel("Name", { exact: true }).fill(input.name);
  await pickOption(page, dialog.locator("#role"), input.role ?? "Senior Stylist");
  await dialog.getByLabel("Phone").fill(input.phone);
  if (input.email) await dialog.getByLabel("Email").fill(input.email);
  await dialog.getByLabel("Password").fill("E2ePass1");
  await pickOption(page, dialog.locator("#status"), "Active");
  if (await dialog.getByTestId("crud-location").count()) {
    await pickOption(page, dialog.getByTestId("crud-location"), new RegExp(escapeRegExp(input.outlet)));
  }
  await submitDialog(dialog, "Create Staff");
  await expectNamedValue(page, input.name);
}

export async function expectNamedValue(page: Page, name: string) {
  const text = page.getByText(name).first();
  const input = page.locator(`input[value="${cssAttr(name)}"]`).first();
  await expect(text.or(input)).toBeVisible();
}

export async function addCatalogueItem(page: Page, tab: "services" | "products", name: string) {
  await page.getByTestId(`pos-tab-${tab}`).click();
  await page.getByPlaceholder(new RegExp(`Search ${tab}`, "i")).fill(name);
  const item = page.locator(`[data-testid="pos-catalogue-item"][data-item-name="${cssAttr(name)}"]`);
  await expect(item).toBeVisible();
  await item.click();
}

export async function findCustomerOnPos(page: Page, phone: string, name: string) {
  await page.getByTestId("pos-phone").fill(phone);
  await expect(page.getByText(name).first()).toBeVisible();
}

export async function chooseStylist(page: Page, name: string) {
  await pickOption(page, page.getByTestId("pos-stylist"), new RegExp(escapeRegExp(name)));
}

export async function waitForQuote(page: Page) {
  await expect(page.getByTestId("pos-generate-bill")).toHaveText(/Generate bill/);
}

export async function readLoyaltyRule(page: Page) {
  const rule = await page.getByTestId("pos-points-rule").innerText();
  const per = Number(rule.match(/Settings:\s*(\d+)\s*pt/i)?.[1] ?? "1");
  const unit = Number(rule.match(/per ₹\s*(\d+)/)?.[1] ?? "100");
  const min = Number(rule.match(/after ₹\s*(\d+)/)?.[1] ?? "0");
  return { per, unit, min };
}

export function expectedPoints(taxable: number, rule: { per: number; unit: number; min: number }) {
  if (rule.unit <= 0) return 0;
  if (taxable < rule.min) return 0;
  return Math.floor(taxable / rule.unit) * rule.per;
}

export async function orgSlug(page: Page) {
  const fromEnv = (process.env.E2E_ORG_SLUG || "").trim();
  if (fromEnv) return fromEnv;
  await gotoApp(page, "/dashboard");
  const text = (await page.locator("a.font-mono").first().innerText()).trim();
  const slug = text.split("/").filter(Boolean).pop();
  if (!slug) throw new Error("Set E2E_ORG_SLUG. The dashboard booking link had no slug.");
  return slug;
}

export function runStamp() {
  return qaPrefix();
}

export { istDate };

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cssAttr(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
