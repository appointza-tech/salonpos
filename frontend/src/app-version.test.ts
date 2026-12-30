import { describe, expect, it } from "vitest";
import { APP_BUILD, APP_VERSION, appVersionLabel } from "@/app-version";

describe("maintained app version", () => {
  it("exposes a stable version label for web, Android, and iOS", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(APP_BUILD).toBeGreaterThan(0);
    expect(appVersionLabel()).toBe(`${APP_VERSION} (${APP_BUILD})`);
  });
});
