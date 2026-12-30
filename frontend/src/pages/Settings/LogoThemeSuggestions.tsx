import { useEffect, useState } from "react";
import { salonLogoUrl } from "@/brand";
import { useT } from "@/i18n/LanguageContext";
import {
  extractLogoColorsFromUrl,
  suggestThemesFromLogoColors,
  type LogoColor,
  type SuggestedSalonTheme,
} from "@/pages/Settings/logo-theme";
import { normalizeSalonTheme } from "@/pages/Settings/salon-theme";

type LogoThemeSuggestionsProps = {
  logo: string;
  activeTheme: string;
  disabled?: boolean;
  onApply: (theme: SuggestedSalonTheme) => void;
};

export function LogoThemeSuggestions({
  logo,
  activeTheme,
  disabled,
  onApply,
}: LogoThemeSuggestionsProps) {
  const t = useT();
  const [colors, setColors] = useState<LogoColor[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestedSalonTheme[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const src = salonLogoUrl(logo);
  const current = normalizeSalonTheme(activeTheme);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    void extractLogoColorsFromUrl(src)
      .then((next) => {
        if (cancelled) return;
        setColors(next);
        setSuggestions(suggestThemesFromLogoColors(next));
        setStatus(next.length > 0 ? "ready" : "error");
      })
      .catch(() => {
        if (cancelled) return;
        setColors([]);
        setSuggestions([]);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [src]);

  return (
    <div className="mt-4 space-y-3" data-testid="logo-theme-suggestions">
      <div>
        <h4 className="text-sm font-semibold">{t("Suggested from logo")}</h4>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Theme colours are taken from the current salon logo. Pick a suggestion to apply it.")}
        </p>
      </div>
      {status === "loading" ? (
        <p className="text-sm text-muted-foreground">{t("Reading logo colours…")}</p>
      ) : null}
      {status === "error" ? (
        <p className="text-sm text-muted-foreground">
          {t("Could not read colours from this logo. Choose a preset theme below.")}
        </p>
      ) : null}
      {colors.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{t("Logo colours")}</span>
          {colors.map((color) => (
            <span
              key={color.hex}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-1 text-xs"
              title={color.hex}
            >
              <span
                className="size-3.5 rounded-full border border-border"
                style={{ backgroundColor: color.hex }}
              />
              {color.hex}
            </span>
          ))}
        </div>
      ) : null}
      {suggestions.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {suggestions.map((theme) => {
            const active = current === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                disabled={Boolean(disabled)}
                data-testid={`logo-theme-${theme.variant}`}
                className={`rounded-xl border p-4 text-left ${active ? "border-primary bg-primary/5" : "border-border"}`}
                onClick={() => onApply(theme)}
              >
                <div className="mb-3 flex overflow-hidden rounded-lg border border-border">
                  <span className="h-8 flex-1" style={{ backgroundColor: theme.background }} />
                  <span className="h-8 flex-1" style={{ backgroundColor: theme.primary }} />
                  <span className="h-8 flex-1" style={{ backgroundColor: theme.accent }} />
                  <span className="h-8 flex-1" style={{ backgroundColor: theme.sidebar }} />
                </div>
                <p className="text-sm font-semibold">{theme.label}</p>
                <p className="mt-1 text-xs text-muted-foreground">{theme.description}</p>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
