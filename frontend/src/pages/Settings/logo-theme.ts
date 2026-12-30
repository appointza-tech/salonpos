export type Rgb = { r: number; g: number; b: number };
export type Hsl = { h: number; s: number; l: number };
export type LogoColor = { hex: string; share: number; rgb: Rgb };

export type LogoThemeVariant = "logo" | "logo-deep" | "logo-soft";

export type SuggestedSalonTheme = {
  id: string;
  variant: LogoThemeVariant;
  label: string;
  description: string;
  primary: string;
  accent: string;
  sidebar: string;
  background: string;
};

const HEX = /^#([0-9a-f]{6})$/i;
const LOGO_THEME = /^(logo|logo-deep|logo-soft):(#[0-9a-f]{6})(?::(#[0-9a-f]{6}))?$/i;

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function roundByte(n: number) {
  return clamp(Math.round(n), 0, 255);
}

export function rgbToHex(rgb: Rgb) {
  return `#${[rgb.r, rgb.g, rgb.b].map((v) => roundByte(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

export function hexToRgb(hex: string): Rgb | null {
  const match = String(hex ?? "")
    .trim()
    .match(HEX);
  if (!match?.[1]) return null;
  const n = Number.parseInt(match[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHsl(rgb: Rgb): Hsl {
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { h: h * 360, s, l };
}

function hueToRgb(p: number, q: number, t: number) {
  let tone = t;
  if (tone < 0) tone += 1;
  if (tone > 1) tone -= 1;
  if (tone < 1 / 6) return p + (q - p) * 6 * tone;
  if (tone < 1 / 2) return q;
  if (tone < 2 / 3) return p + (q - p) * (2 / 3 - tone) * 6;
  return p;
}

export function hslToRgb(hsl: Hsl): Rgb {
  const h = ((hsl.h % 360) + 360) % 360 / 360;
  const s = clamp(hsl.s, 0, 1);
  const l = clamp(hsl.l, 0, 1);
  if (s === 0) {
    const v = roundByte(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: roundByte(hueToRgb(p, q, h + 1 / 3) * 255),
    g: roundByte(hueToRgb(p, q, h) * 255),
    b: roundByte(hueToRgb(p, q, h - 1 / 3) * 255),
  };
}

export function relativeLuminance(rgb: Rgb) {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

export function contrastRatio(a: Rgb, b: Rgb) {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

const LIGHT_INK: Rgb = { r: 251, g: 247, b: 242 };
const DARK_INK: Rgb = { r: 36, g: 23, b: 43 };

export function readableForeground(bg: Rgb) {
  return contrastRatio(bg, LIGHT_INK) >= contrastRatio(bg, DARK_INK) ? rgbToHex(LIGHT_INK) : rgbToHex(DARK_INK);
}

function colorDistance(a: Rgb, b: Rgb) {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function isNearWhite(rgb: Rgb) {
  const hsl = rgbToHsl(rgb);
  return relativeLuminance(rgb) >= 0.86 || (hsl.l >= 0.88 && hsl.s <= 0.28);
}

function isBackgroundLike(rgb: Rgb) {
  const hsl = rgbToHsl(rgb);
  return isNearWhite(rgb) || (hsl.l >= 0.82 && hsl.s <= 0.2);
}

function isTransparent(alpha: number) {
  return alpha < 128;
}

export function colorName(hex: string) {
  const rgb = hexToRgb(hex);
  if (!rgb) return "Logo";
  const { h, s, l } = rgbToHsl(rgb);
  if (s < 0.12) {
    if (l > 0.82) return "Light grey";
    if (l < 0.22) return "Charcoal";
    return "Grey";
  }
  if (h < 16 || h >= 345) return "Red";
  if (h < 40) return "Coral";
  if (h < 58) return "Gold";
  if (h < 85) return "Lime";
  if (h < 155) return "Green";
  if (h < 185) return "Teal";
  if (h < 210) return "Cyan";
  if (h < 250) return "Blue";
  if (h < 285) return "Indigo";
  if (h < 325) return "Purple";
  return "Rose";
}

export function logoThemeId(variant: LogoThemeVariant, hex: string, accent?: string) {
  const rgb = hexToRgb(hex);
  const primary = rgb ? rgbToHex(rgb) : "#6B3A7D";
  const accentRgb = accent ? hexToRgb(accent) : null;
  return accentRgb ? `${variant}:${primary}:${rgbToHex(accentRgb)}` : `${variant}:${primary}`;
}

export function parseLogoTheme(
  raw: unknown,
): { variant: LogoThemeVariant; hex: string; accent?: string } | null {
  const match = String(raw ?? "")
    .trim()
    .match(LOGO_THEME);
  if (!match?.[1] || !match[2]) return null;
  const rgb = hexToRgb(match[2]);
  if (!rgb) return null;
  const accentRgb = match[3] ? hexToRgb(match[3]) : null;
  return {
    variant: match[1].toLowerCase() as LogoThemeVariant,
    hex: rgbToHex(rgb),
    ...(accentRgb ? { accent: rgbToHex(accentRgb) } : {}),
  };
}

export function extractLogoColorsFromPixels(
  data: ArrayLike<number>,
  maxColors = 5,
): LogoColor[] {
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  let used = 0;
  let chromatic = 0;

  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = Number(data[i] ?? 0);
    const g = Number(data[i + 1] ?? 0);
    const b = Number(data[i + 2] ?? 0);
    const a = Number(data[i + 3] ?? 0);
    if (isTransparent(a)) continue;
    const rgb = { r, g, b };
    if (isNearWhite(rgb)) continue;
    used += 1;
    if (rgbToHsl(rgb).s >= 0.18) chromatic += 1;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }

  if (used === 0) {
    for (let i = 0; i + 3 < data.length; i += 4) {
      const a = Number(data[i + 3] ?? 0);
      if (isTransparent(a)) continue;
      const r = Number(data[i] ?? 0);
      const g = Number(data[i + 1] ?? 0);
      const b = Number(data[i + 2] ?? 0);
      used += 1;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.count += 1;
        bucket.r += r;
        bucket.g += g;
        bucket.b += b;
      } else {
        buckets.set(key, { count: 1, r, g, b });
      }
    }
  }

  const ranked = [...buckets.values()]
    .map((bucket) => ({
      count: bucket.count,
      rgb: {
        r: roundByte(bucket.r / bucket.count),
        g: roundByte(bucket.g / bucket.count),
        b: roundByte(bucket.b / bucket.count),
      },
    }))
    .sort((a, b) => b.count - a.count);

  const preferChromatic = chromatic >= Math.max(8, used * 0.08);
  const merged: { count: number; rgb: Rgb }[] = [];
  for (const item of ranked) {
    if (isBackgroundLike(item.rgb)) continue;
    if (preferChromatic && rgbToHsl(item.rgb).s < 0.16 && rgbToHsl(item.rgb).l > 0.18) continue;
    const close = merged.find((entry) => colorDistance(entry.rgb, item.rgb) < 42);
    if (close) {
      const total = close.count + item.count;
      close.rgb = {
        r: roundByte((close.rgb.r * close.count + item.rgb.r * item.count) / total),
        g: roundByte((close.rgb.g * close.count + item.rgb.g * item.count) / total),
        b: roundByte((close.rgb.b * close.count + item.rgb.b * item.count) / total),
      };
      close.count = total;
    } else {
      merged.push({ count: item.count, rgb: item.rgb });
    }
  }

  const source = (merged.length > 0 ? merged : ranked)
    .filter((item) => !isBackgroundLike(item.rgb))
    .sort((a, b) => b.count - a.count);
  const usable = source.length > 0 ? source : ranked.sort((a, b) => b.count - a.count);
  const total = usable.reduce((sum, item) => sum + item.count, 0) || 1;
  return usable.slice(0, maxColors).map((item) => ({
    hex: rgbToHex(item.rgb),
    share: item.count / total,
    rgb: item.rgb,
  }));
}

function darkenForButtons(rgb: Rgb) {
  const hsl = rgbToHsl(rgb);
  let l = hsl.l;
  let next = hslToRgb({ ...hsl, l });
  while (contrastRatio(next, LIGHT_INK) < 4.5 && l > 0.22) {
    l = Math.max(0.22, l - 0.04);
    next = hslToRgb({ h: hsl.h, s: hsl.s < 0.18 ? hsl.s : Math.max(hsl.s, 0.28), l });
  }
  return next;
}

function mixToward(rgb: Rgb, target: Rgb, amount: number): Rgb {
  return {
    r: roundByte(rgb.r + (target.r - rgb.r) * amount),
    g: roundByte(rgb.g + (target.g - rgb.g) * amount),
    b: roundByte(rgb.b + (target.b - rgb.b) * amount),
  };
}

function hueDistance(a: number, b: number) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function secondLogoColor(colors: LogoColor[], primary: LogoColor) {
  const primaryHsl = rgbToHsl(primary.rgb);
  return (
    colors.find((color) => {
      if (color.hex === primary.hex) return false;
      const hsl = rgbToHsl(color.rgb);
      return hsl.s >= 0.16 && hueDistance(hsl.h, primaryHsl.h) >= 22 && !isBackgroundLike(color.rgb);
    }) ??
    colors.find((color) => color.hex !== primary.hex && !isBackgroundLike(color.rgb))
  );
}

export function paletteFromLogoColor(
  primaryHex: string,
  accentHex: string | undefined,
  variant: LogoThemeVariant,
): Record<string, string> {
  const source = hexToRgb(primaryHex) ?? { r: 107, g: 58, b: 125 };
  const accentSource = (accentHex && hexToRgb(accentHex)) || source;
  const primaryRgb = variant === "logo-deep" ? mixToward(darkenForButtons(source), DARK_INK, 0.18) : darkenForButtons(source);
  const hsl = rgbToHsl(primaryRgb);
  const accentRgb =
    variant === "logo-soft"
      ? mixToward(accentSource, LIGHT_INK, 0.35)
      : darkenForButtons(accentSource);
  const bgLight = variant === "logo-soft" ? 0.985 : 0.972;
  const background = hslToRgb({ h: hsl.h, s: Math.min(0.22, Math.max(hsl.s * 0.28, 0.06)), l: bgLight });
  const surface = hslToRgb({ h: hsl.h, s: Math.min(0.18, Math.max(hsl.s * 0.22, 0.05)), l: 0.94 });
  const border = hslToRgb({ h: hsl.h, s: Math.min(0.16, Math.max(hsl.s * 0.18, 0.04)), l: 0.88 });
  const mutedFg = hslToRgb({ h: hsl.h, s: Math.min(0.18, hsl.s * 0.35), l: 0.38 });
  const sidebar =
    variant === "logo-soft"
      ? hslToRgb({ h: hsl.h, s: Math.min(0.28, Math.max(hsl.s, 0.16)), l: 0.22 })
      : hslToRgb({ h: hsl.h, s: Math.min(0.42, Math.max(hsl.s, 0.22)), l: variant === "logo-deep" ? 0.12 : 0.16 });
  const sidebarAccent = mixToward(sidebar, primaryRgb, 0.35);
  const chart2 = accentRgb;
  const chart3 = hslToRgb({ h: (hsl.h + 38) % 360, s: 0.55, l: 0.58 });
  const chart4 = hslToRgb({ h: (hsl.h + 150) % 360, s: 0.42, l: 0.46 });
  const chart5 = mixToward(primaryRgb, DARK_INK, 0.35);

  return {
    background: rgbToHex(background),
    foreground: rgbToHex(DARK_INK),
    card: "#FFFFFF",
    "card-foreground": rgbToHex(DARK_INK),
    popover: "#FFFFFF",
    "popover-foreground": rgbToHex(DARK_INK),
    primary: rgbToHex(primaryRgb),
    "primary-foreground": readableForeground(primaryRgb),
    secondary: rgbToHex(surface),
    "secondary-foreground": rgbToHex(mixToward(primaryRgb, DARK_INK, 0.25)),
    muted: rgbToHex(surface),
    "muted-foreground": rgbToHex(mutedFg),
    accent: rgbToHex(hslToRgb({ h: rgbToHsl(accentRgb).h, s: 0.42, l: 0.93 })),
    "accent-foreground": rgbToHex(primaryRgb),
    border: rgbToHex(border),
    input: rgbToHex(border),
    ring: rgbToHex(primaryRgb),
    "chart-1": rgbToHex(primaryRgb),
    "chart-2": rgbToHex(chart2),
    "chart-3": rgbToHex(chart3),
    "chart-4": rgbToHex(chart4),
    "chart-5": rgbToHex(chart5),
    sidebar: rgbToHex(sidebar),
    "sidebar-foreground": rgbToHex(LIGHT_INK),
    "sidebar-primary": rgbToHex(variant === "logo-soft" ? mixToward(accentRgb, LIGHT_INK, 0.2) : accentRgb),
    "sidebar-primary-foreground": readableForeground(
      variant === "logo-soft" ? mixToward(accentRgb, LIGHT_INK, 0.2) : accentRgb,
    ),
    "sidebar-accent": rgbToHex(sidebarAccent),
    "sidebar-accent-foreground": rgbToHex(LIGHT_INK),
    "sidebar-border": rgbToHex(sidebarAccent),
    "sidebar-ring": rgbToHex(accentRgb),
  };
}

export function suggestThemesFromLogoColors(colors: LogoColor[]): SuggestedSalonTheme[] {
  if (colors.length === 0) return [];
  const primary = colors[0]!;
  const second = secondLogoColor(colors, primary);
  const matchPrimary = rgbToHex(darkenForButtons(primary.rgb));
  const deepSource = second && rgbToHsl(second.rgb).s >= 0.16 ? second : primary;
  const deepPrimary = rgbToHex(mixToward(darkenForButtons(deepSource.rgb), DARK_INK, 0.18));
  const softPrimary = rgbToHex(darkenForButtons(primary.rgb));
  const accent = second?.hex ?? rgbToHex(hslToRgb({ ...rgbToHsl(primary.rgb), h: (rgbToHsl(primary.rgb).h + 32) % 360 }));

  const matchPalette = paletteFromLogoColor(primary.hex, accent, "logo");
  const deepPalette = paletteFromLogoColor(deepSource.hex, primary.hex, "logo-deep");
  const softPalette = paletteFromLogoColor(primary.hex, accent, "logo-soft");

  return [
    {
      id: logoThemeId("logo", matchPrimary, accent),
      variant: "logo",
      label: `Logo ${colorName(primary.hex)}`,
      description: `Matches the main colour in this logo (${primary.hex}).`,
      primary: matchPalette["primary"] ?? matchPrimary,
      accent: matchPalette["sidebar-primary"] ?? accent,
      sidebar: matchPalette["sidebar"] ?? matchPrimary,
      background: matchPalette["background"] ?? "#FBF7F2",
    },
    {
      id: logoThemeId("logo-deep", deepPrimary, primary.hex),
      variant: "logo-deep",
      label: second ? `Logo ${colorName(second.hex)}` : `Deep ${colorName(primary.hex)}`,
      description: second
        ? `Uses the second logo colour (${second.hex}) with a richer sidebar.`
        : `A deeper take on the logo colour for a stronger salon workspace.`,
      primary: deepPalette["primary"] ?? deepPrimary,
      accent: deepPalette["sidebar-primary"] ?? primary.hex,
      sidebar: deepPalette["sidebar"] ?? deepPrimary,
      background: deepPalette["background"] ?? "#FBF7F2",
    },
    {
      id: logoThemeId("logo-soft", softPrimary, accent),
      variant: "logo-soft",
      label: `Soft ${colorName(primary.hex)}`,
      description: `Keeps the logo hue with lighter surfaces and a softer accent.`,
      primary: softPalette["primary"] ?? softPrimary,
      accent: softPalette["sidebar-primary"] ?? accent,
      sidebar: softPalette["sidebar"] ?? matchPrimary,
      background: softPalette["background"] ?? "#FBF7F2",
    },
  ];
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read logo colours."));
    img.src = src;
  });
}

export async function extractLogoColorsFromUrl(url: string): Promise<LogoColor[]> {
  if (typeof document === "undefined" || !url) return [];
  let objectUrl = "";
  let src = url;
  try {
    const res = await fetch(url, { mode: "cors", credentials: "omit" });
    if (res.ok) {
      const blob = await res.blob();
      objectUrl = URL.createObjectURL(blob);
      src = objectUrl;
    }
  } catch {
    src = url;
  }

  try {
    const img = await loadImage(src);
    const canvas = document.createElement("canvas");
    const size = 72;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return [];
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    return extractLogoColorsFromPixels(ctx.getImageData(0, 0, size, size).data);
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
