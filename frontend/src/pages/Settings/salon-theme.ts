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

export type SalonThemeId = (typeof SALON_THEMES)[number]["id"];

export function normalizeSalonTheme(raw: unknown): SalonThemeId {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (value === "royal-blue" || value === "classic-royal-blue" || value === "blue") return "royal-blue";
  return "krios-plum";
}

export function applySalonTheme(raw: unknown) {
  if (typeof document === "undefined") return;
  const theme = normalizeSalonTheme(raw);
  document.documentElement.setAttribute("data-theme", theme);
}
