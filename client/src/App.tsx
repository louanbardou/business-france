import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import { mountMap, mapsSearchUrl } from "./map_helpers.mjs";

type Listing = ApiResponse<typeof api, "getListings">["listings"][number];
type Stats = ApiResponse<typeof api, "getStats">;

const SECTORS = [
  "Restaurants & Food",
  "Retail",
  "Services",
  "Santé & Médical",
  "Beauté & Bien-être",
  "Automobile",
  "Construction & BTP",
  "Industrie & Manufacturing",
  "E-commerce & Tech",
  "Immobilier & Location",
  "Loisirs & Hôtellerie",
  "Autre",
];

const CENTERS: { name: string; lat: number; lng: number }[] = [
  { name: "Paris", lat: 48.8566, lng: 2.3522 },
  { name: "Lyon", lat: 45.764, lng: 4.8357 },
  { name: "Marseille", lat: 43.2965, lng: 5.3698 },
  { name: "Toulouse", lat: 43.6047, lng: 1.4442 },
  { name: "Nantes", lat: 47.2184, lng: -1.5536 },
  { name: "Bordeaux", lat: 44.8378, lng: -0.5792 },
  { name: "Lille", lat: 50.6292, lng: 3.0573 },
  { name: "Strasbourg", lat: 48.5734, lng: 7.7521 },
  { name: "Nice", lat: 43.7102, lng: 7.262 },
  { name: "Montpellier", lat: 43.6108, lng: 3.8767 },
  { name: "Rennes", lat: 48.1173, lng: -1.6778 },
  { name: "Grenoble", lat: 45.1885, lng: 5.7245 },
  { name: "Lorient", lat: 47.7483, lng: -3.3716 },
];

const RADII = [10, 25, 50, 100, 200];

const PLATFORMS: { name: string; role: string }[] = [
  { name: "Bpifrance", role: "Bourse de la Transmission — agrège les offres des réseaux partenaires (CCI/CMA, CRA, Fusacq…), base normalisée" },
  { name: "CessionPME", role: "Le plus gros volume d'annonces de cession d'entreprises et de fonds de commerce" },
  { name: "Fusacq", role: "Place de marché TPE-PME — dossiers financiers détaillés (CA sur 3 ans, EBE, prix)" },
  { name: "Transentreprise", role: "Réseau des CCI et des CMA — offres de reprise validées par les chambres" },
  { name: "Michel Simond", role: "Cabinet national — commerces et entreprises, CA, EBE et prix structurés" },
  { name: "Place des Commerces", role: "Fonds de commerce et locaux commerciaux (groupe Fusacq)" },
  { name: "BusinessesForSale France", role: "Plateforme internationale — prix, CA et cash flow au format anglo-saxon" },
  { name: "Leboncoin", role: "Immobilier pro > Fonds de commerce — prix et surface seulement, remplissage lent (protection anti-bot)" },
];

function fmtMoney(n: number | null, text?: string | null): string {
  if (n != null) return `${n.toLocaleString("fr-FR")} €`;
  if (text) return text;
  return "Non divulgué";
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function isNew(l: Listing): boolean {
  return Date.now() - new Date(l.first_seen_at).getTime() < 7 * 24 * 3600 * 1000;
}

function locationLine(l: Listing): string {
  return [l.city, l.department, l.region].filter(Boolean).join(", ");
}

function circlePolygon(lat: number, lng: number, km: number) {
  const pts: [number, number][] = [];
  const latR = km / 111.32;
  const lngR = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= 72; i++) {
    const t = (i / 72) * 2 * Math.PI;
    pts.push([lng + lngR * Math.cos(t), lat + latR * Math.sin(t)]);
  }
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: { type: "Polygon" as const, coordinates: [pts] },
      },
    ],
  };
}

function MapView({
  listings,
  center,
  radiusKm,
  onSelect,
}: {
  listings: Listing[];
  center: { lat: number; lng: number } | null;
  radiusKm: number | null;
  onSelect: (l: Listing) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const withCoords = useMemo(
    () => listings.filter((l) => l.lat != null && l.lng != null).slice(0, 500),
    [listings],
  );
  const key = useMemo(
    () =>
      withCoords.map((l) => l.id).join(",") +
      `|${center?.lat ?? ""},${center?.lng ?? ""}|${radiusKm ?? ""}|${attempt}`,
    [withCoords, center, radiusKm, attempt],
  );

  useEffect(() => {
    if (!ref.current || withCoords.length === 0) return;
    const el = ref.current;
    el.innerHTML = "";
    const places = withCoords.map((l) => ({
      label: l.title,
      locality: l.city ?? undefined,
      region: "FR",
      lat: l.lat!,
      lng: l.lng!,
    }));
    const overlays =
      center && radiusKm
        ? [
            {
              id: "radius",
              data: circlePolygon(center.lat, center.lng, radiusKm),
              layers: [
                {
                  id: "radius-fill",
                  type: "fill",
                  source: "radius",
                  paint: { "fill-color": "#1e4f8f", "fill-opacity": 0.12 },
                },
                {
                  id: "radius-line",
                  type: "line",
                  source: "radius",
                  paint: { "line-color": "#1e4f8f", "line-width": 2 },
                },
              ],
            },
          ]
        : undefined;
    const handle = mountMap(
      el,
      {
        places,
        baseStyle: "light",
        overlays,
        marker: (_p: unknown, index: number, selected: boolean) =>
          `<div class="pin${selected ? " pin--on" : ""}">${index + 1}</div>`,
        onSelectPlace: (index: number | null) => {
          if (index != null && withCoords[index]) onSelect(withCoords[index]);
        },
      },
      () => {
        // Un échec de chargement des tuiles ne doit pas condamner la carte :
        // un nouvel essai après un court délai, puis seulement le repli.
        if (attempt === 0) {
          window.setTimeout(() => setAttempt(1), 1500);
        } else {
          setUnavailable(true);
        }
      },
    );
    return () => {
      const h = handle as unknown as { remove?: () => void } | null;
      try {
        h?.remove?.();
      } catch {
        /* noop */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (withCoords.length === 0) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface2)] px-6 text-center text-sm text-[var(--dim)]">
        Aucune annonce géolocalisée pour ces filtres. La liste ci-dessous reste complète.
      </div>
    );
  }
  if (unavailable) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface2)] px-6 text-center text-sm text-[var(--dim)]">
        Carte indisponible sur cet appareil — la liste et le filtre par périmètre fonctionnent toujours.
      </div>
    );
  }
  return (
    <div
      ref={ref}
      className="h-[320px] w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border)] md:h-[420px]"
      role="img"
      aria-label="Carte des business en vente en France"
    />
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[var(--border)] py-2">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">{label}</dt>
      <dd className="tnum mt-0.5 text-sm font-medium text-[var(--text)]">{children}</dd>
    </div>
  );
}

function ListingCard({
  l,
  index,
  onOpen,
  onToggleFav,
}: {
  l: Listing;
  index: number;
  onOpen: () => void;
  onToggleFav: () => void;
}) {
  const multiple =
    l.price != null && l.cash_flow != null && l.cash_flow > 0
      ? (l.price / l.cash_flow).toFixed(1)
      : null;
  return (
    <article className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[0_1px_0_rgba(22,32,46,0.05)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider">
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">
              {l.source}
            </span>
            <span className="text-[var(--dim)]">{l.sector}</span>
            {isNew(l) && (
              <span className="rounded-full bg-[var(--amber)] px-2 py-0.5 text-white">Nouveau</span>
            )}
          </div>
          <h3 className="font-display mt-1.5 text-lg leading-snug font-semibold text-[var(--text)]">
            <span className="mr-1 text-[var(--dim)]">{index + 1}.</span> {l.title}
          </h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">{locationLine(l)}</p>
        </div>
        <button
          type="button"
          onClick={onToggleFav}
          aria-label={l.is_favorite ? `Retirer ${l.title} des favoris` : `Ajouter ${l.title} aux favoris`}
          className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-base leading-none"
        >
          {l.is_favorite ? "★" : "☆"}
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-1">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Prix demandé</div>
          <div className="tnum text-2xl font-bold text-[var(--accent)]">{fmtMoney(l.price, l.price_text)}</div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">EBE</div>
          <div className="tnum text-base font-semibold">{fmtMoney(l.cash_flow, l.cash_flow_text)}</div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Chiffre d'affaires</div>
          <div className="tnum text-base font-semibold">{fmtMoney(l.revenue, l.revenue_text)}</div>
        </div>
        {multiple && (
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Multiple prix / EBE</div>
            <div className="tnum text-base font-semibold">{multiple}×</div>
          </div>
        )}
      </div>

      <dl className="mt-2 grid grid-cols-2 gap-x-4 md:grid-cols-3">
        <Field label="Loyer mensuel">{l.rent_monthly != null ? fmtMoney(l.rent_monthly) : "Non divulgué"}</Field>
        <Field label="Surface">{l.surface_m2 != null ? `${l.surface_m2.toLocaleString("fr-FR")} m²` : "Non divulguée"}</Field>
        <Field label="Salariés">{l.employees != null ? l.employees : "Non divulgué"}</Field>
        <Field label="Année de création">{l.year_established ?? "Non divulguée"}</Field>
        <Field label="Crédit vendeur">{l.seller_financing ? "Oui" : "Non mentionné"}</Field>
        <Field label="Murs inclus">{l.real_estate_included ? "Oui" : "Non"}</Field>
      </dl>

      {l.description && (
        <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-[var(--text)]">{l.description}</p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Voir la fiche complète de ${l.title}`}
          className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
        >
          Fiche complète
        </button>
        <a
          href={l.source_url}
          target="_blank"
          rel="noopener"
          aria-label={`Ouvrir l'annonce originale sur ${l.source}`}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold text-[var(--accent)]"
        >
          Annonce sur {l.source} ↗
        </a>
        <span className="ml-auto text-xs text-[var(--dim)]">
          {l.published_at ? `Annonce du ${fmtDate(l.published_at)} · ` : ""}Vu le {fmtDate(l.last_seen_at)}
        </span>
      </div>
    </article>
  );
}

function DetailModal({
  l,
  onClose,
  onToggleFav,
  onSaveNote,
}: {
  l: Listing;
  onClose: () => void;
  onToggleFav: (fav: boolean, note?: string) => void;
  onSaveNote: (note: string) => void;
}) {
  const [note, setNote] = useState(l.favorite_note ?? "");
  const mapsUrl = mapsSearchUrl({
    label: l.title,
    locality: l.city ?? undefined,
    region: "FR",
    lat: l.lat ?? undefined,
    lng: l.lng ?? undefined,
  });
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" role="dialog" aria-modal="true" aria-label={`Fiche complète : ${l.title}`}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 md:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap gap-2 text-[11px] font-semibold uppercase tracking-wider">
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">{l.source}</span>
              <span className="text-[var(--dim)]">{l.sector}{l.sector_raw ? ` · ${l.sector_raw}` : ""}</span>
            </div>
            <h2 className="font-display mt-1 text-xl font-semibold">{l.title}</h2>
            <p className="text-sm text-[var(--dim)]">
              {locationLine(l)}
              {l.lat != null ? " · position au niveau ville" : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer la fiche" className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-semibold">
            ✕
          </button>
        </div>

        <div className="tnum mt-4 text-3xl font-bold text-[var(--accent)]">{fmtMoney(l.price, l.price_text)}</div>

        <dl className="mt-2 grid grid-cols-2 gap-x-4">
          <Field label="Chiffre d'affaires annuel">{fmtMoney(l.revenue, l.revenue_text)}</Field>
          <Field label="EBE">{fmtMoney(l.cash_flow, l.cash_flow_text)}</Field>
          <Field label="Loyer mensuel">{l.rent_monthly != null ? fmtMoney(l.rent_monthly) : "Non divulgué"}</Field>
          <Field label="Surface">{l.surface_m2 != null ? `${l.surface_m2.toLocaleString("fr-FR")} m²` : "Non divulguée"}</Field>
          <Field label="Salariés">{l.employees ?? "Non divulgué"}</Field>
          <Field label="Année de création">{l.year_established ?? "Non divulguée"}</Field>
          <Field label="Crédit vendeur">{l.seller_financing ? "Oui" : "Non mentionné"}</Field>
          <Field label="Murs inclus">{l.real_estate_included ? "Oui" : "Non"}</Field>
          <Field label="Stock / inventaire">{l.inventory_text ?? "Non divulgué"}</Field>
          <Field label="Bail">{l.lease_text ?? "Non divulgué"}</Field>
          <Field label="Intermédiaire">{l.broker_name ?? "Non divulgué"}</Field>
          <Field label="Cabinet / agence">{l.broker_company ?? "Non divulgué"}</Field>
          <Field label="Annonce publiée / mise à jour">{l.published_at ? fmtDate(l.published_at) : "Non divulguée"}</Field>
          <Field label="Première vue le">{fmtDate(l.first_seen_at)}</Field>
          <Field label="Dernière synchro">{fmtDate(l.last_seen_at)}</Field>
        </dl>

        {l.description && (
          <section className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Description de l'annonce</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{l.description}</p>
          </section>
        )}
        {l.facilities && (
          <section className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Installations & équipements</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{l.facilities}</p>
          </section>
        )}
        {l.support_training && (
          <section className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Formation & accompagnement</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{l.support_training}</p>
          </section>
        )}
        {l.reason_selling && (
          <section className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Raison de la cession</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{l.reason_selling}</p>
          </section>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <a href={l.source_url} target="_blank" rel="noopener" aria-label={`Ouvrir l'annonce originale sur ${l.source}`} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white">
            Voir l'annonce sur {l.source} ↗
          </a>
          {mapsUrl && (
            <a href={mapsUrl} target="_blank" rel="noopener" aria-label="Ouvrir l'emplacement dans Maps" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold text-[var(--accent)]">
              Ouvrir dans Maps ↗
            </a>
          )}
          <button
            type="button"
            onClick={() => onToggleFav(!l.is_favorite, note)}
            aria-label={l.is_favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
            className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold"
          >
            {l.is_favorite ? "★ Dans vos favoris" : "☆ Ajouter aux favoris"}
          </button>
        </div>

        <div className="mt-5">
          <label htmlFor="note-favori" className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">
            Votre note privée
          </label>
          <textarea
            id="note-favori"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Ex. : appeler l'intermédiaire, vérifier le bail, multiple élevé…"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-sm"
          />
          <button
            type="button"
            onClick={() => onSaveNote(note)}
            aria-label="Enregistrer la note"
            className="mt-2 rounded-full bg-[var(--text)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
          >
            Enregistrer la note
          </button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [sector, setSector] = useState<string>("");
  const [source, setSource] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [minCashFlow, setMinCashFlow] = useState<string>("");
  const [sort, setSort] = useState<"recent" | "price_asc" | "price_desc" | "cashflow_desc" | "revenue_desc">("recent");
  const [onlyFav, setOnlyFav] = useState(false);
  const [onlyNew, setOnlyNew] = useState(false);
  const [centerIdx, setCenterIdx] = useState<number>(-1);
  const [radius, setRadius] = useState<number>(50);
  const [perimeterOn, setPerimeterOn] = useState(false);
  const [selected, setSelected] = useState<Listing | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const center = centerIdx >= 0 ? CENTERS[centerIdx]! : null;

  const stats = useQuery({
    queryKey: ["stats"],
    queryFn: () => api.getStats({}),
    refetchInterval: (q) => (q.state.data?.last_sync_status === "running" ? 15000 : false),
  });

  const listingsQ = useQuery({
    queryKey: [
      "listings",
      { sector, source, search, maxPrice, minCashFlow, sort, onlyFav, onlyNew, perimeterOn, centerIdx, radius },
    ],
    queryFn: () =>
      api.getListings({
        sector: sector || undefined,
        source: source || undefined,
        search: search || undefined,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        min_cash_flow: minCashFlow ? Number(minCashFlow) : undefined,
        sort,
        only_favorites: onlyFav,
        only_new: onlyNew,
        center_lat: perimeterOn && center ? center.lat : undefined,
        center_lng: perimeterOn && center ? center.lng : undefined,
        radius_km: perimeterOn && center ? radius : undefined,
        limit: 5000,
      }),
  });

  const listings = listingsQ.data?.listings ?? [];
  // Garder la fiche ouverte à jour après un toggle favori
  const selectedFresh = selected ? (listings.find((l) => l.id === selected.id) ?? selected) : null;

  const favMutation = useMutation({
    mutationFn: (args: { id: number; favorite: boolean; note?: string }) =>
      api.toggleFavorite({ listing_id: args.id, favorite: args.favorite, note: args.note }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["listings"] });
      void queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const refreshMutation = useMutation({
    mutationFn: () => api.refreshListings({}),
    onSuccess: () => {
      setSyncMsg("Synchronisation lancée sur les 8 plateformes — les annonces arrivent dans quelques minutes, la page se mettra à jour.");
      void queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: () => setSyncMsg("La synchronisation n'a pas pu démarrer. Réessayez dans un instant."),
  });

  const s: Stats | undefined = stats.data;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-6xl px-4 pb-10">
        {/* Barre de marché */}
        <section className="border-b-2 border-[var(--text)] pt-5 pb-4" aria-label="État du marché">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="font-display text-2xl font-bold md:text-3xl">
                {s ? `${s.total.toLocaleString("fr-FR")} business en vente` : "Business en vente"} en France
              </p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {s?.median_price != null && <>Prix médian {fmtMoney(s.median_price)} · </>}
                {s && s.new_count > 0 && <>{s.new_count} nouveau(x) cette semaine · </>}
                {s?.last_sync_at
                  ? `Dernière synchro : ${fmtDate(s.last_sync_at)}${s.last_sync_status === "running" ? " · synchro en cours…" : ""}`
                  : "Aucune synchronisation pour le moment"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => refreshMutation.mutate()}
              disabled={refreshMutation.isPending || s?.last_sync_status === "running"}
              aria-label="Synchroniser les annonces des 8 plateformes"
              className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {s?.last_sync_status === "running" ? "Synchro en cours…" : "↻ Synchroniser"}
            </button>
          </div>
          {syncMsg && <p className="mt-2 text-sm text-[var(--accent)]">{syncMsg}</p>}
          {s && (
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Annonces par source">
              {s.by_source.map((bs) => (
                <button
                  key={bs.source}
                  type="button"
                  onClick={() => setSource(source === bs.source ? "" : bs.source)}
                  aria-label={`Filtrer par source ${bs.source} (${bs.count} annonces)`}
                  aria-pressed={source === bs.source}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                    source === bs.source
                      ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  {bs.source} · {bs.count}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Carte + périmètre */}
        <section className="mt-4" aria-label="Carte et périmètre">
          <MapView
            listings={listings}
            center={perimeterOn ? center : null}
            radiusKm={perimeterOn ? radius : null}
            onSelect={(l) => setSelected(l)}
          />
          <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">Périmètre :</span>
              <label className="sr-only" htmlFor="centre-perimetre">Centre du périmètre</label>
              <select
                id="centre-perimetre"
                value={centerIdx}
                onChange={(e) => {
                  setCenterIdx(Number(e.target.value));
                  setPerimeterOn(Number(e.target.value) >= 0);
                }}
                className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              >
                <option value={-1}>Toute la France</option>
                {CENTERS.map((c, i) => (
                  <option key={c.name} value={i}>
                    Autour de {c.name}
                  </option>
                ))}
              </select>
              {perimeterOn && center && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rayon du périmètre en kilomètres">
                  {RADII.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRadius(r)}
                      aria-label={`Rayon de ${r} kilomètres autour de ${center.name}`}
                      aria-pressed={radius === r}
                      className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                        radius === r ? "bg-[var(--accent)] text-white" : "bg-[var(--surface2)] text-[var(--dim)]"
                      }`}
                    >
                      {r} km
                    </button>
                  ))}
                </div>
              )}
            </div>
            {perimeterOn && center && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                {listingsQ.data?.total ?? 0} annonce(s) dans un rayon de {radius} km
                autour de {center.name}. Positions au niveau ville.
              </p>
            )}
          </div>
        </section>

        {/* Filtres */}
        <section className="mt-4" aria-label="Filtres">
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="recherche">Rechercher un business</label>
            <input
              id="recherche"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher : boulangerie, laverie, Nantes…"
              className="min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={() => setFiltersOpen(!filtersOpen)}
              aria-label="Afficher ou masquer les filtres avancés"
              aria-expanded={filtersOpen}
              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold"
            >
              Filtres {filtersOpen ? "▴" : "▾"}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par secteur">
            <button
              type="button"
              onClick={() => setSector("")}
              aria-label="Tous les secteurs"
              aria-pressed={sector === ""}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${sector === "" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] border border-[var(--border)] text-[var(--dim)]"}`}
            >
              Tous secteurs
            </button>
            {SECTORS.map((sec) => {
              const count = s?.by_sector.find((b) => b.sector === sec)?.count ?? 0;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSector(sector === sec ? "" : sec)}
                  aria-label={`Secteur ${sec}${count ? `, ${count} annonces` : ""}`}
                  aria-pressed={sector === sec}
                  className={`rounded-full px-3 py-1.5 text-sm font-semibold ${sector === sec ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] border border-[var(--border)] text-[var(--dim)]"}`}
                >
                  {sec}{count ? ` · ${count}` : ""}
                </button>
              );
            })}
          </div>

          {filtersOpen && (
            <div className="mt-3 grid grid-cols-2 gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 md:grid-cols-4">
              <div>
                <label htmlFor="prix-max" className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Prix max (€)</label>
                <input
                  id="prix-max"
                  type="number"
                  inputMode="numeric"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="500000"
                  className="tnum mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ebe-min" className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">EBE min (€)</label>
                <input
                  id="ebe-min"
                  type="number"
                  inputMode="numeric"
                  value={minCashFlow}
                  onChange={(e) => setMinCashFlow(e.target.value)}
                  placeholder="50000"
                  className="tnum mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="tri" className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">Trier par</label>
                <select
                  id="tri"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as typeof sort)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                >
                  <option value="recent">Plus récents</option>
                  <option value="price_asc">Prix croissant</option>
                  <option value="price_desc">Prix décroissant</option>
                  <option value="cashflow_desc">EBE décroissant</option>
                  <option value="revenue_desc">CA décroissant</option>
                </select>
              </div>
              <div className="flex flex-col gap-2 pt-5">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} aria-label="Nouveautés des 7 derniers jours uniquement" />
                  Nouveautés (7 j)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={onlyFav} onChange={(e) => setOnlyFav(e.target.checked)} aria-label="Favoris uniquement" />
                  Mes favoris uniquement
                </label>
              </div>
            </div>
          )}
        </section>

        {/* Résultats */}
        <section className="mt-5" aria-label="Résultats">
          <h2 className="text-sm font-semibold text-[var(--dim)]">
            {listingsQ.isPending
              ? "Chargement des annonces…"
              : `${listingsQ.data?.total ?? 0} annonce(s) complète(s) — les plus récentes d'abord, toutes les infos divulguées par les plateformes, sans résumé`}
          </h2>
          {listingsQ.isError && (
            <p className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
              Impossible de charger les annonces. Vérifiez la connexion puis réessayez.
            </p>
          )}
          {!listingsQ.isPending && listings.length === 0 && (
            <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
              <p className="font-display text-lg font-semibold">Aucune annonce pour ces critères</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">
                {s && s.total === 0
                  ? "La base est vide : lancez la première synchronisation pour extraire les business français des 8 plateformes."
                  : "Élargissez le périmètre, retirez un filtre ou lancez une nouvelle synchronisation."}
              </p>
              <button
                type="button"
                onClick={() => refreshMutation.mutate()}
                aria-label="Lancer la synchronisation des annonces"
                className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white"
              >
                ↻ Synchroniser maintenant
              </button>
            </div>
          )}
          <div className="mt-3 grid gap-4">
            {listings.map((l, i) => (
              <ListingCard
                key={l.id}
                l={l}
                index={i}
                onOpen={() => setSelected(l)}
                onToggleFav={() => favMutation.mutate({ id: l.id, favorite: !l.is_favorite, note: l.favorite_note ?? undefined })}
              />
            ))}
          </div>
        </section>

        {/* Plateformes */}
        <section className="mt-8" aria-label="Plateformes d'agrégation synchronisées">
          <h2 className="font-display text-lg font-semibold">Les plateformes agrégées</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Huit plateformes françaises de cession sont synchronisées chaque matin. Cliquez sur un nom pour filtrer les annonces de cette source.
          </p>
          <ul className="mt-3 grid gap-2 md:grid-cols-2">
            {PLATFORMS.map((p) => {
              const count = s?.by_source.find((b) => b.source === p.name)?.count ?? 0;
              return (
                <li key={p.name} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                  <button
                    type="button"
                    onClick={() => setSource(source === p.name ? "" : p.name)}
                    aria-label={`Filtrer par source ${p.name} (${count} annonces synchronisées)`}
                    aria-pressed={source === p.name}
                    className="text-left"
                  >
                    <span className="text-sm font-semibold text-[var(--accent)]">
                      {p.name} · {count} annonce(s)
                    </span>
                    <span className="mt-0.5 block text-sm text-[var(--dim)]">{p.role}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
            Recensées mais non synchronisées : le CRA (annonces réservées à ses membres, accès automatisé refusé),
            Intercessio et Actoria (cabinets de conseil, pas de place de marché publique), BNOA (offres
            confidentielles) et entreprises-a-vendre.com (ventes en procédures collectives, niche à part).
          </p>
        </section>

        <footer className="mt-8 border-t border-[var(--border)] pt-3 text-xs leading-relaxed text-[var(--dim)]">
          Sources synchronisées quotidiennement : Bpifrance (Bourse de la Transmission), CessionPME, Fusacq,
          Transentreprise, Michel Simond, Place des Commerces, BusinessesForSale France, Leboncoin. Chaque fiche
          reprend les informations divulguées publiquement par la plateforme d'origine — un champ absent y est
          affiché « Non divulgué » plutôt qu'estimé. Bpifrance agrège déjà plusieurs de ces réseaux : les doublons
          évidents entre l'agrégateur et sa source d'origine sont fusionnés. Vérifiez toujours l'annonce originale
          et les chiffres avec l'intermédiaire avant toute décision.
        </footer>
      </main>

      {selectedFresh && (
        <DetailModal
          l={selectedFresh}
          onClose={() => setSelected(null)}
          onToggleFav={(fav, note) => favMutation.mutate({ id: selectedFresh.id, favorite: fav, note })}
          onSaveNote={(note) => favMutation.mutate({ id: selectedFresh.id, favorite: true, note })}
        />
      )}
    </div>
  );
}
