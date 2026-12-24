import { expect, test } from "../src/fixtures";
import { istDate, qaPrefix, uniquePhone } from "../src/prefix";
import { createService, createStaff, ensureTwoOutlets, orgSlug, selectHeaderOutlet } from "../src/ui";

test.describe("walk-in and public booking", () => {
  test("public booking lists outlets, services and future IST slots", async ({ page }) => {
    const prefix = qaPrefix();
    const { a: outlet } = await ensureTwoOutlets(page, prefix);
    const service = `${prefix} Book`;
    await createService(page, { name: service, price: 500, gst: "18", outlet, duration: 30 });
    await createStaff(page, { name: `${prefix} Booker`, phone: uniquePhone(), outlet });
    const slug = await orgSlug(page);

    await page.goto(`/${slug}`);
    await expect(page.getByRole("heading", { name: "Book your next appointment" })).toBeVisible();
    await expect(page.getByTestId("public-outlet").first()).toBeVisible();
    const outletButton = page.locator(`[data-testid="public-outlet"][data-outlet-name="${outlet}"]`);
    if (await outletButton.count()) await outletButton.first().click();
    await expect(page.getByRole("heading", { name: new RegExp(`Services at`) })).toBeVisible();
    await expect(page.getByTestId("public-service").first()).toBeVisible();

    const date = page.locator("#bk-date");
    for (let day = 1; day <= 6; day++) {
      await date.fill(istDate(day));
      const slots = page.locator("[data-testid^='booking-slot-']");
      if (await slots.count()) {
        await expect(slots.first()).toBeVisible();
        const past = await page.locator("[data-testid^='booking-slot-'][data-slot-state='past']").count();
        expect(past, "A future IST day must not mark slots as already past").toBe(0);
        const fourteen = page.getByTestId("booking-slot-14:30");
        if (await fourteen.count()) {
          await expect(fourteen).toHaveAttribute("data-slot-state", /free|taken/);
          await expect(fourteen).not.toHaveClass(/line-through/);
        }
        return;
      }
    }
    const closed = page.getByText(/Online booking is turned off|No services published|No times fit/i);
    test.skip(await closed.count() > 0, "This salon has no bookable future slot (online booking off or closed).");
    expect(await page.locator("[data-testid^='booking-slot-']").count()).toBeGreaterThan(0);
  });

  test("a public booking shows up on admin appointments", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Admin appointment check runs on desktop chromium.");
    const prefix = qaPrefix();
    const { a: outlet } = await ensureTwoOutlets(page, prefix);
    const service = `${prefix} Slot`;
    const guest = `${prefix} Guest`;
    const phone = uniquePhone();
    await createService(page, { name: service, price: 450, gst: "18", outlet, duration: 30 });
    await createStaff(page, { name: `${prefix} Stylist`, phone: uniquePhone(), outlet });
    const slug = await orgSlug(page);

    await page.goto(`/${slug}`);
    const outletButton = page.locator(`[data-testid="public-outlet"][data-outlet-name="${outlet}"]`);
    if (await outletButton.count()) await outletButton.first().click();
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByLabel("Your name").fill(guest);
    await page.locator(`[data-testid="public-service"][data-item-name="${service}"]`).click();
    const date = page.locator("#bk-date");
    let bookedTime = "";
    for (let day = 1; day <= 6 && !bookedTime; day++) {
      await date.fill(istDate(day));
      const free = page.locator("[data-slot-state='free']");
      if (await free.count()) {
        bookedTime = (await free.first().innerText()).trim();
        await free.first().click();
      }
    }
    expect(bookedTime, "Need a free future slot").not.toBe("");
    await page.getByRole("button", { name: /Confirm/ }).click();
    await expect(page.getByText(/Booked/)).toBeVisible();

    await page.goto("/appointments");
    await selectHeaderOutlet(page, outlet);
    await page.getByPlaceholder(/Search/i).fill(guest);
    const row = page.getByRole("row", { name: new RegExp(guest) }).or(page.getByText(guest).first());
    await expect(row).toBeVisible();
    await expect(page.getByText(bookedTime).first()).toBeVisible();
    await expect(page.getByText(outlet).first()).toBeVisible();
  });

  test("walk-in check-in is recorded and the wheel matches the form", async ({ page }, testInfo) => {
    const prefix = qaPrefix();
    const { a: outlet } = await ensureTwoOutlets(page, prefix);
    const guest = `${prefix} Walk`;
    const phone = uniquePhone();
    const slug = await orgSlug(page);

    await page.goto(`/${slug}/walk-in`);
    const outletSelect = page.getByTestId("walk-in-outlet");
    if (await outletSelect.count()) {
      await outletSelect.click();
      await page.getByRole("option", { name: new RegExp(outlet) }).click();
    }
    await page.getByTestId("walk-in-phone").fill(phone);
    await page.getByTestId("walk-in-name").fill(guest);
    const status = page.getByTestId("walk-in-game-status");
    await expect(status).toBeVisible();
    const statusText = await status.innerText();
    const wheelEnabled = /prize wheel/i.test(statusText) && !/no reward game/i.test(statusText);
    await page.getByRole("button", { name: /Check in & continue|See today's reward/ }).click();
    if (wheelEnabled) {
      await expect(page.getByTestId("walk-in-prize-wheel")).toBeVisible();
    } else {
      await expect(page.getByTestId("walk-in-prize-wheel")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Prize wheel" })).toHaveCount(0);
    }

    if (testInfo.project.name === "mobile") return;
    await page.goto("/customers");
    await selectHeaderOutlet(page, outlet);
    await page.getByPlaceholder("Search customers…").fill(guest);
    await expect(page.getByRole("link", { name: guest })).toBeVisible();
    await page.getByRole("link", { name: guest }).click();
    await expect(page.getByText("QR check-ins")).toBeVisible();

    await page.goto("/dashboard");
    await selectHeaderOutlet(page, outlet);
    const checkins = Number(await page.getByTestId("dash-today-checkins").innerText());
    expect(checkins).toBeGreaterThan(0);
  });
});
