import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, MapPin, RefreshCw, Star } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useData, type Row } from "@/store";
import { useTenant } from "@/tenant";
import { googleReviewService, type GooglePlaceDetailsRes } from "@/services/googleReview.service";
import { locationPlaceId, mapsListingUrl } from "@/pages/Franchises/google-places";

function Stars({ value }: { value: number }) {
  const full = Math.round(value);
  return (
    <span className="inline-flex items-center gap-0.5 text-amber-500" aria-label={`${value} stars`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} className={`size-3.5 ${i < full ? "fill-current" : "text-muted-foreground"}`} />
      ))}
    </span>
  );
}

export function GoogleReviewsPanel() {
  const { locationId, scopeLabel, orgId } = useTenant();
  const { db } = useData();
  const locations = db["locations"] ?? [];
  const franchises = db["franchises"] ?? [];
  const [busyId, setBusyId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, GooglePlaceDetailsRes>>({});

  const scopedLocations = useMemo(
    () => locations.filter((l) => locationId === "all" || String(l["locationId"] ?? l.id) === locationId),
    [locations, locationId],
  );

  const loadOutlet = useCallback(
    async (loc: Row, refresh: boolean) => {
      const locId = String(loc["locationId"] ?? loc.id);
      setBusyId(locId);
      try {
        const result = await googleReviewService.placeDetails({
          orgId: Number(orgId) || 0,
          locationId: Number(locId) || 0,
          refresh,
        });
        setDetails((prev) => ({ ...prev, [locId]: result }));
        if (refresh) {
          if (result.setupMessage) toast.message(result.setupMessage);
          else toast.success(`Loaded Google reviews for ${String(loc["name"] ?? "outlet")}`);
        }
      } catch (err) {
        setDetails((prev) => ({
          ...prev,
          [locId]: {
            configured: false,
            setupMessage: err instanceof Error ? err.message : "Could not load Google reviews",
            placeId: "",
            rating: 0,
            reviewCount: 0,
            mapsUrl: "",
            reviewUrl: "",
            reviews: [],
            syncedAt: "",
            cached: false,
          },
        }));
        if (refresh) toast.error(err instanceof Error ? err.message : "Could not load Google reviews");
      } finally {
        setBusyId(null);
      }
    },
    [orgId],
  );

  useEffect(() => {
    for (const loc of scopedLocations) {
      const id = String(loc["locationId"] ?? loc.id);
      if (!details[id]) void loadOutlet(loc, false);
    }
  }, [scopedLocations, details, loadOutlet]);

  if (scopedLocations.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        No outlets in this organisation yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Google reviews for {scopeLabel} are loaded on the server with the salon Places API key. Results
        are cached for several hours. Google returns at most 5 reviews.
      </p>
      {scopedLocations.map((loc) => {
        const locId = String(loc["locationId"] ?? loc.id);
        const franchise = franchises.find((f) => String(f["locationId"] ?? "") === locId);
        return (
          <PlaceCard
            key={locId}
            location={loc}
            franchise={franchise}
            details={details[locId]}
            busy={busyId === locId}
            onRefresh={() => void loadOutlet(loc, true)}
          />
        );
      })}
    </div>
  );
}

function PlaceCard({
  location,
  franchise,
  details,
  busy,
  onRefresh,
}: {
  location: Row;
  franchise?: Row;
  details?: GooglePlaceDetailsRes;
  busy: boolean;
  onRefresh: () => void;
}) {
  const placeId = locationPlaceId(franchise ?? location) || locationPlaceId(location);
  const mapsUrl = details?.mapsUrl || mapsListingUrl(location);
  const setup = details && (!details.configured || details.setupMessage);
  return (
    <section className="rounded-xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <p className="flex items-center gap-2 font-medium">
            <MapPin className="size-4 text-primary" />
            {String(location["name"] ?? "Outlet")}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Stars value={details?.rating ?? 0} />
            <span className="font-medium text-foreground">{details?.rating || "—"}</span>
            <span>· {details?.reviewCount ?? 0} Google reviews</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {placeId ? placeId : "No Place ID"}
            {details?.cached ? " · cached" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">Google</Badge>
          <Button variant="outline" size="sm" disabled={busy} onClick={onRefresh}>
            <RefreshCw className={busy ? "animate-spin" : ""} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={mapsUrl} target="_blank" rel="noreferrer">
              Open on Maps <ExternalLink className="size-3.5" />
            </a>
          </Button>
        </div>
      </div>
      {setup ? (
        <p className="p-6 text-sm text-muted-foreground">{details?.setupMessage}</p>
      ) : !details ? (
        <p className="p-6 text-sm text-muted-foreground">Loading Google reviews…</p>
      ) : details.reviews.length === 0 ? (
        <p className="p-6 text-sm text-muted-foreground">No Google reviews returned for this listing.</p>
      ) : (
        <ul className="divide-y divide-border">
          {details.reviews.map((review, i) => (
            <li key={`${review.author}-${i}`} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a
                  href={review.authorUri || mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 font-medium hover:underline"
                >
                  {review.photoUri ? (
                    <img src={review.photoUri} alt="" className="size-7 rounded-full object-cover" />
                  ) : null}
                  {review.author}
                </a>
                <Stars value={review.rating} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{review.relativeTime}</p>
              <p className="mt-2 text-sm">{review.text}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
        Reviews from Google. Author names and photos link to the reviewer profile on Google.
      </p>
    </section>
  );
}
