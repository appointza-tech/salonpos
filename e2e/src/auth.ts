import { expect, type Page } from "@playwright/test";
import { installMessageGuard } from "./messaging";

export type LoginInput = {
  mobile: string;
  password: string;
  /** Created users may be forced to replace the admin-set password. The shared admin is not. */
  allowPasswordChange?: boolean;
};

/**
 * Two-step workspace login: /login identifier (POST /api/Auth/Identify), then password.
 * Returns the password that will work on the next login.
 */
export async function login(page: Page, input: LoginInput) {
  await page.goto("/login");
  await page.getByLabel("Mobile number or business email").fill(input.mobile);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Enter password" })).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(input.password);
  await page.getByRole("button", { name: "Sign in to workspace" }).click();

  const changeHeading = page.getByRole("heading", { name: "Choose your password" });
  const which = await new Promise<"in" | "change" | "neither">((resolve) => {
    const timer = setTimeout(() => resolve("neither"), 25_000);
    const finish = (value: "in" | "change") => {
      clearTimeout(timer);
      resolve(value);
    };
    page
      .waitForURL(/\/(dashboard|platform|front-desk)/, { timeout: 25_000 })
      .then(() => finish("in"))
      .catch(() => undefined);
    changeHeading
      .waitFor({ state: "visible", timeout: 25_000 })
      .then(() => finish("change"))
      .catch(() => undefined);
  });
  if (which === "in") {
    await forceEnglish(page);
    return input.password;
  }
  if (which !== "change") {
    const toast = await page.locator("[data-sonner-toast]").allTextContents();
    throw new Error(`Login did not finish. ${toast.join(" ") || page.url()}`);
  }
  if (!input.allowPasswordChange) {
    throw new Error(
      "This account must choose a new password. Set a permanent password for the admin, or pass allowPasswordChange for a user this suite created.",
    );
  }
  const next = input.password.endsWith("!") ? `${input.password}2` : `${input.password}!`;
  await page.getByLabel("New password").fill(next);
  await page.getByRole("button", { name: "Save password & continue" }).click();
  await expect(page).toHaveURL(/\/(dashboard|platform|front-desk)/);
  await forceEnglish(page);
  return next;
}

/** Keep selectors in English without writing the account language back to the API. */
async function forceEnglish(page: Page) {
  await page.evaluate(() => {
    localStorage.setItem("krios-ui-lang", "en");
    const raw = localStorage.getItem("salon-crm-session-v1");
    if (!raw) return;
    const session = JSON.parse(raw) as { language?: string };
    session.language = "en";
    localStorage.setItem("salon-crm-session-v1", JSON.stringify(session));
  });
  await page.reload();
  await expect(page).toHaveURL(/\/(dashboard|platform|front-desk)/);
}

export async function signOut(page: Page) {
  const signOutButton = page.getByRole("button", { name: "Sign out" });
  if (!(await signOutButton.isVisible())) {
    const openNav = page.getByRole("button", { name: "Open navigation" });
    if (await openNav.isVisible()) await openNav.click();
  }
  await expect(signOutButton).toBeVisible();
  await signOutButton.click();
  await expect(page).toHaveURL(/\/$/);
}

export async function loginWithGuard(page: Page, input: LoginInput) {
  const hits = await installMessageGuard(page);
  const password = await login(page, input);
  if (hits.length) throw new Error(`Login called a messaging endpoint: ${hits.join(", ")}`);
  return password;
}
