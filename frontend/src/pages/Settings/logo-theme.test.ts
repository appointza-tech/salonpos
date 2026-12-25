import { describe, expect, it } from "vitest";
import {
  colorName,
  extractLogoColorsFromPixels,
  hexToRgb,
  logoThemeId,
  paletteFromLogoColor,
  parseLogoTheme,
  relativeLuminance,
  rgbToHex,
  suggestThemesFromLogoColors,
} from "@/pages/Settings/logo-theme";
import { normalizeSalonTheme } from "@/pages/Settings/salon-theme";

function fillPixels(width: number, height: number, rgba: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return data;
}

describe("logo colour extraction", () => {
  it("picks the logo colour and ignores a white background", () => {
    const data = fillPixels(8, 8, [255, 255, 255, 255]);
    for (let i = 0; i < 20; i++) {
      const offset = i * 4;
      data[offset] = 42;
      data[offset + 1] = 120;
      data[offset + 2] = 214;
      data[offset + 3] = 255;
    }
    const colors = extractLogoColorsFromPixels(data);
    expect(colors.length).toBeGreaterThan(0);
    const rgb = hexToRgb(colors[0]!.hex);
    expect(rgb).toBeTruthy();
    expect(rgb!.b).toBeGreaterThan(rgb!.r);
    expect(colorName(colors[0]!.hex)).toBe("Blue");
  });

  it("ignores an off-white canvas so coral stays the logo colour", () => {
    const data = fillPixels(8, 8, [249, 247, 248, 255]);
    for (let i = 0; i < 24; i++) {
      const offset = i * 4;
      data[offset] = 253;
      data[offset + 1] = 119;
      data[offset + 2] = 96;
      data[offset + 3] = 255;
    }
    const colors = extractLogoColorsFromPixels(data);
    expect(colors[0]?.hex).not.toBe("#F9F7F8");
    expect(colorName(colors[0]!.hex)).toMatch(/Coral|Red/);
    const suggestions = suggestThemesFromLogoColors(colors);
    expect(suggestions[0]?.label).toMatch(/Coral|Red/);
  });

  it("keeps a dark mark when the logo has no chromatic pixels", () => {
    const colors = extractLogoColorsFromPixels(fillPixels(6, 6, [24, 24, 24, 255]));
    expect(colors[0]?.hex).toBe("#181818");
  });

  it("suggests themes from the logo colours", () => {
    const data = fillPixels(10, 10, [255, 255, 255, 255]);
    for (let i = 0; i < 40; i++) {
      const offset = i * 4;
      data[offset] = 226;
      data[offset + 1] = 88;
      data[offset + 2] = 72;
      data[offset + 3] = 255;
    }
    for (let i = 40; i < 70; i++) {
      const offset = i * 4;
      data[offset] = 32;
      data[offset + 1] = 148;
      data[offset + 2] = 168;
      data[offset + 3] = 255;
    }
    const suggestions = suggestThemesFromLogoColors(extractLogoColorsFromPixels(data));
    expect(suggestions).toHaveLength(3);
    expect(suggestions[0]?.id.startsWith("logo:")).toBe(true);
    expect(parseLogoTheme(suggestions[1]?.id)?.variant).toBe("logo-deep");
    expect(parseLogoTheme(suggestions[0]?.id)?.accent).toBeTruthy();
    expect(normalizeSalonTheme(suggestions[0]?.id)).toBe(suggestions[0]?.id);
  });

  it("builds a readable primary from a light logo colour", () => {
    const palette = paletteFromLogoColor("#7ED0FF", "#FF8A65", "logo");
    const primary = hexToRgb(palette["primary"] ?? "");
    expect(primary).toBeTruthy();
    expect(relativeLuminance(primary!)).toBeLessThan(0.45);
    expect(palette["primary-foreground"]).toBe("#FBF7F2");
    expect(logoThemeId("logo", palette["primary"] ?? "", "#FF8A65")).toMatch(
      /^logo:#[0-9A-F]{6}:#[0-9A-F]{6}$/,
    );
    expect(rgbToHex({ r: 107, g: 58, b: 125 })).toBe("#6B3A7D");
  });
});
