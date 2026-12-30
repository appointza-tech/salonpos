import { paletteFromLogoColor, parseLogoTheme } from "@/pages/Settings/logo-theme";

export const SALON_THEMES = [
  {
    id: "krios-plum",
    label: "Krios Plum & Rose Gold",
    description: "Matches the Krios marketing page: plum, rose, and gold.",
  },
  {
    id: "royal-blue",
    label: "Classic Royal Blue",
    description: "Clean royal-blue alternative for the salon workspace.",
  },
] as const;

export type SalonThemeId = (typeof SALON_THEMES)[number]["id"] | string;

const CUSTOM_THEME_VARS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "border",
  "input",
  "ring",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "sidebar",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
] as const;

function clearCustomThemeVars() {
  if (typeof document === "undefined") return;
  for (const name of CUSTOM_THEME_VARS) {
    document.documentElement.style.removeProperty(`--${name}`);
  }
}

export function normalizeSalonTheme(raw: unknown): string {
  const logo = parseLogoTheme(raw);
  if (logo) return logo.accent ? `${logo.variant}:${logo.hex}:${logo.accent}` : `${logo.variant}:${logo.hex}`;
  const value = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (value === "royal-blue" || value === "classic-royal-blue" || value === "blue") return "royal-blue";
  return "krios-plum";
}

export function applySalonTheme(raw: unknown) {
  if (typeof document === "undefined") return;
  const theme = normalizeSalonTheme(raw);
  const logo = parseLogoTheme(theme);
  if (logo) {
    const palette = paletteFromLogoColor(logo.hex, logo.accent, logo.variant);
    document.documentElement.setAttribute("data-theme", "logo");
    for (const name of CUSTOM_THEME_VARS) {
      const value = palette[name];
      if (value) document.documentElement.style.setProperty(`--${name}`, value);
    }
    return;
  }
  clearCustomThemeVars();
  document.documentElement.setAttribute("data-theme", theme);
}
