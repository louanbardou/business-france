import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

// Ordre de priorité vérifié le 3 décembre 2026 : Bpifrance d'abord (base
// normalisée, il agrège déjà plusieurs partenaires), puis les sources
// primaires par volume et profondeur financière, Leboncoin en remplissage
// lent (anti-bot fort, pas de CA/EBE structuré).
export const SOURCES = [
  "Bpifrance",
  "CessionPME",
  "Fusacq",
  "Transentreprise",
  "Michel Simond",
  "Place des Commerces",
  "BusinessesForSale France",
  "Leboncoin",
] as const;

export const SECTORS = [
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
] as const;

// Centroïdes de villes françaises (coordonnées publiques, niveau ville
// uniquement) — utilisés seulement quand l'agent de synchro n'a pas fourni
// de coordonnées pour une annonce.
const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  paris: { lat: 48.8566, lng: 2.3522 },
  lyon: { lat: 45.764, lng: 4.8357 },
  marseille: { lat: 43.2965, lng: 5.3698 },
  toulouse: { lat: 43.6047, lng: 1.4442 },
  nantes: { lat: 47.2184, lng: -1.5536 },
  bordeaux: { lat: 44.8378, lng: -0.5792 },
  lille: { lat: 50.6292, lng: 3.0573 },
  strasbourg: { lat: 48.5734, lng: 7.7521 },
  nice: { lat: 43.7102, lng: 7.262 },
  montpellier: { lat: 43.6108, lng: 3.8767 },
  rennes: { lat: 48.1173, lng: -1.6778 },
  grenoble: { lat: 45.1885, lng: 5.7245 },
  dijon: { lat: 47.322, lng: 5.0415 },
  angers: { lat: 47.4784, lng: -0.5632 },
  "le havre": { lat: 49.4944, lng: 0.1079 },
  "saint-etienne": { lat: 45.4397, lng: 4.3872 },
  "saint-étienne": { lat: 45.4397, lng: 4.3872 },
  toulon: { lat: 43.1242, lng: 5.928 },
  "clermont-ferrand": { lat: 45.7772, lng: 3.087 },
  orleans: { lat: 47.9029, lng: 1.9039 },
  "orléans": { lat: 47.9029, lng: 1.9039 },
  rouen: { lat: 49.4432, lng: 1.0993 },
  mulhouse: { lat: 47.7508, lng: 7.3359 },
  caen: { lat: 49.1829, lng: -0.3707 },
  nancy: { lat: 48.6921, lng: 6.1844 },
  perpignan: { lat: 42.6887, lng: 2.8948 },
  amiens: { lat: 49.8941, lng: 2.2958 },
  limoges: { lat: 45.8336, lng: 1.2611 },
  brest: { lat: 48.3904, lng: -4.4861 },
  tours: { lat: 47.3941, lng: 0.6848 },
  reims: { lat: 49.2583, lng: 4.0317 },
  "aix-en-provence": { lat: 43.5297, lng: 5.4474 },
  annecy: { lat: 45.8992, lng: 6.1294 },
  "la rochelle": { lat: 46.1603, lng: -1.1511 },
  metz: { lat: 49.1193, lng: 6.1757 },
  besancon: { lat: 47.2378, lng: 6.0241 },
  "besançon": { lat: 47.2378, lng: 6.0241 },
  poitiers: { lat: 46.5802, lng: 0.3404 },
  pau: { lat: 43.2951, lng: -0.3708 },
  avignon: { lat: 43.9493, lng: 4.8055 },
  lorient: { lat: 47.7483, lng: -3.3716 },
  ajaccio: { lat: 41.9192, lng: 8.7386 },
  "le mans": { lat: 48.0061, lng: 0.1996 },
  nimes: { lat: 43.8367, lng: 4.3601 },
  "nîmes": { lat: 43.8367, lng: 4.3601 },
  villeurbanne: { lat: 45.7719, lng: 4.8902 },
  "saint-denis": { lat: 48.9362, lng: 2.3574 },
  argenteuil: { lat: 48.9472, lng: 2.2467 },
  montreuil: { lat: 48.8638, lng: 2.4485 },
  dunkerque: { lat: 51.0344, lng: 2.3768 },
  "saint-paul": { lat: -21.3419, lng: 55.4778 },
  "fort-de-france": { lat: 14.6037, lng: -61.0667 },
  cayenne: { lat: 4.9226, lng: -52.3269 },
  "saint-pierre": { lat: -21.3393, lng: 55.4781 },
  mamoudzou: { lat: -12.7809, lng: 45.2279 },
};

function cityCoords(city: string | null | undefined): { lat: number; lng: number } | null {
  if (!city) return null;
  const key = city
    .trim()
    .toLowerCase()
    .replace(/\s+\d{2,5}\s*$/, "")
    .replace(/\s+cedex.*$/i, "")
    .trim();
  return CITY_COORDS[key] ?? null;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function normTitle(t: string): string {
  return t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const listingOut = z.object({
  id: z.number(),
  source: z.string(),
  source_url: z.string(),
  title: z.string(),
  city: z.string().nullable(),
  department: z.string().nullable(),
  region: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  sector: z.string(),
  sector_raw: z.string().nullable(),
  price: z.number().nullable(),
  price_text: z.string().nullable(),
  revenue: z.number().nullable(),
  revenue_text: z.string().nullable(),
  cash_flow: z.number().nullable(),
  cash_flow_text: z.string().nullable(),
  rent_monthly: z.number().nullable(),
  surface_m2: z.number().nullable(),
  employees: z.number().nullable(),
  year_established: z.number().nullable(),
  inventory_text: z.string().nullable(),
  seller_financing: z.boolean(),
  real_estate_included: z.boolean(),
  lease_text: z.string().nullable(),
  broker_name: z.string().nullable(),
  broker_company: z.string().nullable(),
  description: z.string().nullable(),
  facilities: z.string().nullable(),
  support_training: z.string().nullable(),
  reason_selling: z.string().nullable(),
  is_favorite: z.boolean(),
  favorite_note: z.string().nullable(),
  published_at: z.string().nullable(),
  first_seen_at: z.string(),
  last_seen_at: z.string(),
});

type ListingRow = typeof schema.listings.$inferSelect;

function toOut(row: ListingRow, favNote: string | null): z.infer<typeof listingOut> {
  return {
    id: row.id,
    source: row.source,
    source_url: row.sourceUrl,
    title: row.title,
    city: row.city,
    department: row.department,
    region: row.region,
    lat: row.lat,
    lng: row.lng,
    sector: row.sector,
    sector_raw: row.sectorRaw,
    price: row.price,
    price_text: row.priceText,
    revenue: row.revenue,
    revenue_text: row.revenueText,
    cash_flow: row.cashFlow,
    cash_flow_text: row.cashFlowText,
    rent_monthly: row.rentMonthly,
    surface_m2: row.surfaceM2,
    employees: row.employees,
    year_established: row.yearEstablished,
    inventory_text: row.inventoryText,
    seller_financing: row.sellerFinancing === 1,
    real_estate_included: row.realEstateIncluded === 1,
    lease_text: row.leaseText,
    broker_name: row.brokerName,
    broker_company: row.brokerCompany,
    description: row.description,
    facilities: row.facilities,
    support_training: row.supportTraining,
    reason_selling: row.reasonSelling,
    is_favorite: favNote !== null,
    favorite_note: favNote,
    published_at: row.publishedAt ? row.publishedAt.toISOString() : null,
    first_seen_at: row.firstSeenAt.toISOString(),
    last_seen_at: row.lastSeenAt.toISOString(),
  };
}

const saveListingIn = z.object({
  source: z.string().min(1),
  source_url: z.string().url(),
  title: z.string().min(1),
  city: z.string().nullable().optional(),
  department: z.string().nullable().optional(),
  region: z.string().nullable().optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  sector: z.string().optional(),
  sector_raw: z.string().nullable().optional(),
  price: z.number().int().nullable().optional(),
  price_text: z.string().nullable().optional(),
  revenue: z.number().int().nullable().optional(),
  revenue_text: z.string().nullable().optional(),
  cash_flow: z.number().int().nullable().optional(),
  cash_flow_text: z.string().nullable().optional(),
  rent_monthly: z.number().int().nullable().optional(),
  surface_m2: z.number().int().nullable().optional(),
  employees: z.number().int().nullable().optional(),
  year_established: z.number().int().nullable().optional(),
  inventory_text: z.string().nullable().optional(),
  seller_financing: z.boolean().optional(),
  real_estate_included: z.boolean().optional(),
  lease_text: z.string().nullable().optional(),
  broker_name: z.string().nullable().optional(),
  broker_company: z.string().nullable().optional(),
  published_at: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  facilities: z.string().nullable().optional(),
  support_training: z.string().nullable().optional(),
  reason_selling: z.string().nullable().optional(),
});

export const Actions = {
  getListings: defineAction({
    description: "Retourne les business français synchronisés, avec filtres secteur, source, prix, EBE, recherche et périmètre géographique en kilomètres.",
    request: z.object({
      sector: z.string().optional(),
      source: z.string().optional(),
      search: z.string().optional(),
      min_price: z.number().int().optional(),
      max_price: z.number().int().optional(),
      min_cash_flow: z.number().int().optional(),
      only_favorites: z.boolean().default(false),
      only_new: z.boolean().default(false),
      center_lat: z.number().optional(),
      center_lng: z.number().optional(),
      radius_km: z.number().positive().optional(),
      sort: z.enum(["recent", "price_asc", "price_desc", "cashflow_desc", "revenue_desc"]).default("recent"),
      limit: z.number().int().min(1).max(5000).default(500),
    }),
    response: z.object({
      listings: z.array(listingOut),
      total: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.isActive, 1))
        .orderBy(desc(schema.listings.lastSeenAt));
      const favs = await db.select().from(schema.favorites);
      const favMap = new Map(favs.map((f) => [f.listingId, f.note]));
      const sevenDaysAgo = Date.now() - 7 * 24 * 3600 * 1000;
      let out = rows.map((r) => toOut(r, favMap.has(r.id) ? (favMap.get(r.id) ?? "") : null));
      // Règle 2026 à la lecture aussi : une annonce dont la date connue
      // n'est pas en 2026 n'est jamais affichée.
      out = out.filter((l) => !l.published_at || new Date(l.published_at).getFullYear() === 2026);
      if (args.sector) out = out.filter((l) => l.sector === args.sector);
      if (args.source) out = out.filter((l) => l.source === args.source);
      if (args.min_price != null) out = out.filter((l) => l.price != null && l.price >= args.min_price!);
      if (args.max_price != null) out = out.filter((l) => l.price != null && l.price <= args.max_price!);
      if (args.min_cash_flow != null) out = out.filter((l) => l.cash_flow != null && l.cash_flow >= args.min_cash_flow!);
      if (args.only_favorites) out = out.filter((l) => l.is_favorite);
      if (args.only_new) out = out.filter((l) => new Date(l.first_seen_at).getTime() >= sevenDaysAgo);
      if (args.search) {
        const q = args.search.toLowerCase();
        out = out.filter((l) =>
          [l.title, l.city ?? "", l.department ?? "", l.region ?? "", l.description ?? "", l.sector]
            .join(" ")
            .toLowerCase()
            .includes(q),
        );
      }
      if (args.center_lat != null && args.center_lng != null && args.radius_km != null) {
        const clat = args.center_lat;
        const clng = args.center_lng;
        const rad = args.radius_km;
        out = out.filter(
          (l) => l.lat != null && l.lng != null && haversineKm(clat, clng, l.lat, l.lng) <= rad,
        );
      }
      const by = {
        recent: (a: z.infer<typeof listingOut>, b: z.infer<typeof listingOut>) =>
          (b.published_at ?? b.first_seen_at).localeCompare(a.published_at ?? a.first_seen_at) ||
          b.first_seen_at.localeCompare(a.first_seen_at),
        price_asc: (a: z.infer<typeof listingOut>, b: z.infer<typeof listingOut>) =>
          (a.price ?? Infinity) - (b.price ?? Infinity),
        price_desc: (a: z.infer<typeof listingOut>, b: z.infer<typeof listingOut>) =>
          (b.price ?? -1) - (a.price ?? -1),
        cashflow_desc: (a: z.infer<typeof listingOut>, b: z.infer<typeof listingOut>) =>
          (b.cash_flow ?? -1) - (a.cash_flow ?? -1),
        revenue_desc: (a: z.infer<typeof listingOut>, b: z.infer<typeof listingOut>) =>
          (b.revenue ?? -1) - (a.revenue ?? -1),
      } as const;
      out.sort(by[args.sort]);
      const total = out.length;
      return { listings: out.slice(0, args.limit), total };
    },
  }),

  getStats: defineAction({
    description: "Retourne les compteurs par source et par secteur, le prix médian et la dernière synchronisation.",
    request: z.object({}),
    response: z.object({
      total: z.number(),
      new_count: z.number(),
      median_price: z.number().nullable(),
      last_sync_at: z.string().nullable(),
      last_sync_status: z.string().nullable(),
      by_source: z.array(z.object({ source: z.string(), count: z.number() })),
      by_sector: z.array(z.object({ sector: z.string(), count: z.number() })),
      cities: z.array(z.object({ city: z.string(), lat: z.number(), lng: z.number(), count: z.number() })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.listings).where(eq(schema.listings.isActive, 1));
      const runs = await db.select().from(schema.syncRuns).orderBy(desc(schema.syncRuns.id)).limit(1);
      const last = runs[0];
      const prices = rows.map((r) => r.price).filter((p): p is number => p != null).sort((a, b) => a - b);
      const median = prices.length ? (prices[Math.floor(prices.length / 2)] ?? null) : null;
      const sevenDaysAgo = Date.now() - 7 * 24 * 3600 * 1000;
      const sourceMap = new Map<string, number>();
      for (const s of SOURCES) sourceMap.set(s, 0);
      const sectorMap = new Map<string, number>();
      const cityMap = new Map<string, { lat: number; lng: number; count: number }>();
      for (const r of rows) {
        sourceMap.set(r.source, (sourceMap.get(r.source) ?? 0) + 1);
        sectorMap.set(r.sector, (sectorMap.get(r.sector) ?? 0) + 1);
        if (r.city && r.lat != null && r.lng != null) {
          const cur = cityMap.get(r.city) ?? { lat: r.lat, lng: r.lng, count: 0 };
          cur.count += 1;
          cityMap.set(r.city, cur);
        }
      }
      return {
        total: rows.length,
        new_count: rows.filter((r) => r.firstSeenAt.getTime() >= sevenDaysAgo).length,
        median_price: median,
        last_sync_at: last?.finishedAt?.toISOString() ?? last?.startedAt.toISOString() ?? null,
        last_sync_status: last?.status ?? null,
        by_source: [...sourceMap.entries()].map(([source, count]) => ({ source, count })),
        by_sector: [...sectorMap.entries()]
          .map(([sector, count]) => ({ sector, count }))
          .sort((a, b) => b.count - a.count),
        cities: [...cityMap.entries()]
          .map(([city, v]) => ({ city, lat: v.lat, lng: v.lng, count: v.count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 60),
      };
    },
  }),

  toggleFavorite: defineAction({
    description: "Ajoute ou retire un business des favoris, avec une note personnelle optionnelle.",
    request: z.object({
      listing_id: z.number().int(),
      favorite: z.boolean(),
      note: z.string().max(2000).optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      if (!args.favorite) {
        await db.delete(schema.favorites).where(eq(schema.favorites.listingId, args.listing_id));
      } else {
        const existing = await db
          .select()
          .from(schema.favorites)
          .where(eq(schema.favorites.listingId, args.listing_id));
        if (existing.length) {
          await db
            .update(schema.favorites)
            .set({ note: args.note ?? existing[0]!.note })
            .where(eq(schema.favorites.listingId, args.listing_id));
        } else {
          await db.insert(schema.favorites).values({
            listingId: args.listing_id,
            note: args.note ?? "",
            createdAt: new Date(),
          });
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  refreshListings: defineAction({
    description: "Lance une synchronisation : un agent parcourt les pages publiques françaises des 8 plateformes de cession et importe TOUTES les fiches publiées ou mises à jour en 2026, sans plafond, les plus récentes d'abord, via saveListings.",
    request: z.object({}),
    response: z.object({ run_id: z.number(), started: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.syncRuns)
        .values({ startedAt: new Date(), status: "running" })
        .returning({ id: schema.syncRuns.id });
      const runId = inserted[0]!.id;
      const sectorsList = SECTORS.join(" | ");
      // État actuel de la base : l'agent vise TOUTES les annonces, sans
      // plafond de total, en commençant par les plus récentes de chaque
      // plateforme, et priorise les plateformes les moins représentées.
      const current = await db
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.isActive, 1));
      const perSource = new Map<string, number>();
      for (const s of SOURCES) perSource.set(s, 0);
      for (const r of current) perSource.set(r.source, (perSource.get(r.source) ?? 0) + 1);
      const currentTotal = current.length;
      const perSourceText = [...perSource.entries()]
        .map(([s, n]) => `${s}: ${n}`)
        .join(", ");
      await ctx.agent.spawnTask(
        [
          `Tu es l'agent de synchronisation de l'outil "Business France" (run_id=${runId}).`,
          `Mission : extraire les business ACTUELLEMENT en vente en France (métropole et outre-mer) depuis les pages publiques de ces 8 plateformes, dans cet ordre de priorité : 1) Bpifrance (Bourse de la Transmission, reprise-entreprise.bpifrance.fr — base normalisée qui agrège déjà Transentreprise, CessionPME, CRA, Fusacq et Place des Commerces), 2) CessionPME (cessionpme.com — le plus gros volume), 3) Fusacq (fusacq.com — la meilleure profondeur financière : CA sur 3 ans, EBE, prix), 4) Transentreprise (transentreprise.com — réseau CCI/CMA), 5) Michel Simond (msimond.fr — CA, EBE et prix structurés, commerces), 6) Place des Commerces (placedescommerces.com — uniquement les annonces situées en France, le site en affiche aussi en Suisse), 7) BusinessesForSale France (france.businessesforsale.com — schéma Asking Price / Revenue / Cash Flow), 8) Leboncoin (leboncoin.fr, Immobilier pro > Fonds de commerce — remplissage LENT et doux : protection anti-bot forte, pas de CA/EBE structuré, n'extrais que prix, surface, ville et description ; si l'accès est bloqué, documente-le dans ton rapport et passe à autre chose, ne contourne rien).`,
          `Méthode : utilise la recherche web et l'ouverture de pages publiques (jamais de login, jamais de paywall, jamais de création de compte, rythme doux). Pour chaque plateforme, pars des pages de résultats trouvées via la recherche, puis ouvre les pages détail des annonces quand c'est possible.`,
          `État actuel de la base : ${currentTotal} annonces actives (${perSourceText}).`,
          `Objectif : TOUTES les annonces DE 2026, SANS plafond de total — la base doit finir par contenir l'intégralité des annonces publiées ou mises à jour en 2026 sur les 8 plateformes, et elle grandit run après run. RÈGLE 2026 STRICTE : n'importe QUE les annonces dont la date de publication ou de dernière mise à jour est en 2026. Toute annonce datée de 2025 ou d'avant est IGNORÉE, et toute annonce dont la date ne peut pas être établie de façon fiable est IGNORÉE aussi (saveListings rejette de toute façon les fiches sans date 2026). PRIORITÉ ABSOLUE AUX PLUS RÉCENTES : sur chaque plateforme, utilise le tri par date de publication décroissante quand il existe (paramètre de tri de la plateforme ou ordre par défaut « nouveautés »), et commence TOUJOURS par les annonces les plus récentes avant de remonter progressivement vers les plus anciennes de 2026 — arrête la remontée d'une plateforme dès que les dates sortent de 2026. Dans ce run, vise le plus grand nombre possible de NOUVELLES fiches uniques de 2026 (au minimum 300 si les plateformes le permettent), en priorisant d'abord les annonces récentes des plateformes les moins représentées ci-dessus : parcours leurs pages de résultats EN PROFONDEUR (pages 2, 3, 4… par région, département et catégorie), des plus récentes vers les plus anciennes, pas seulement la première page. Si une plateforme est bloquée ou épuisée pour ce run, documente-le dans ton rapport final et compense sur les autres. Évite de ré-extraire des annonces déjà très probablement présentes : varie les régions et catégories par rapport à une collecte générique, mais repasse en priorité sur les nouveautés de chaque plateforme.`,
          `Pour CHAQUE annonce, extrais TOUTES les infos divulguées publiquement, sans rien inventer : la date de publication ou de dernière mise à jour affichée par la plateforme (champ published_at, format ISO AAAA-MM-JJ ; convertis les dates relatives du type « il y a 3 jours » ou « Posté le 12 novembre 2026 » en date absolue ; si la plateforme affiche une date de mise à jour plus récente que la date de publication, prends la plus récente ; si aucune date fiable n'est affichée, N'ENREGISTRE PAS l'annonce), titre exact, URL directe de l'annonce (copiée verbatim depuis le résultat de recherche ou la page ouverte — jamais reconstruite), ville, département, région, prix de cession demandé (nombre entier en EUR, champ price), chiffre d'affaires annuel CA (revenue), EBE — excédent brut d'exploitation (cash_flow ; sur BusinessesForSale, le Cash Flow tient lieu d'EBE), loyer mensuel en EUR (rent_monthly ; si seul un loyer annuel est divulgué, divise par 12), surface en m² (surface_m2 ; si la page donne des sq ft ET des m², prends les m²), nombre de salariés/employés (employees), année de création (year_established), stock/inventaire (inventory_text), crédit vendeur ou financement vendeur mentionné (seller_financing, booléen), murs/immobilier inclus dans la cession (real_estate_included, booléen), infos de bail (lease_text), nom de l'intermédiaire (broker_name) et de son cabinet/agence (broker_company), description complète (description, texte intégral ou au plus fidèle, pas un résumé d'une ligne), installations/équipements (facilities), formation/accompagnement du cédant (support_training), raison de la cession (reason_selling). Quand un champ n'est pas divulgué (souvent "NC", "N.C." ou "nous consulter"), laisse-le null — ne devine JAMAIS un chiffre. Quand le prix/CA/EBE n'existe que sous forme de fourchette ou de texte, mets le texte dans price_text / revenue_text / cash_flow_text et laisse le nombre null. Les montants en "k€" se convertissent en euros entiers (ex. 420 k€ = 420000).`,
          `Secteur : normalise dans cette taxonomie exacte : ${sectorsList}. Mets le secteur d'origine de la plateforme dans sector_raw.`,
          `Coordonnées : fournis lat/lng au niveau VILLE uniquement (centroïde de la ville française de l'annonce, que tu connais ou que tu vérifies par recherche). Ne fournis jamais de coordonnées d'adresse précise inventées. Si la ville est inconnue ou seulement confidentielle, lat/lng null.`,
          `Enregistrement : appelle l'action saveListings par lots de 100 à 150 annonces maximum (chaque appel : { run_id: ${runId}, complete: false, listings: [...] }), au fur et à mesure de ta collecte pour ne rien perdre, en enregistrant les annonces les plus récentes EN PREMIER. Quand tu as tout enregistré pour ce run, fais un DERNIER appel saveListings avec complete: true — soit avec le dernier lot, soit avec listings: [] si tout est déjà enregistré — pour clore le run.`,
          `Ne crée aucun compte, ne te connecte nulle part, ne paie rien.`,
        ].join("\n"),
        { expectsAction: "saveListings" },
      );
      return { run_id: runId, started: true };
    },
  }),

  saveListings: defineAction({
    description: "Enregistre un lot d'annonces extraites des plateformes (upsert par source+URL), déduplique et clôt le run de synchronisation.",
    request: z.object({
      run_id: z.number().int().optional(),
      complete: z.boolean().default(false),
      listings: z.array(saveListingIn).max(300),
    }),
    response: z.object({ saved: z.number(), created: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      // Déduplication intra-lot sur (source, source_url)
      const seen = new Set<string>();
      const batch = args.listings.filter((l) => {
        const k = `${l.source}||${l.source_url}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      const existing = await db.select().from(schema.listings);
      const byKey = new Map(existing.map((r) => [`${r.source}||${r.sourceUrl}`, r]));
      // Déduplication inter-plateformes : Bpifrance agrège déjà les annonces
      // de plusieurs sources primaires. Un titre distinctif identique, dans
      // le même département et au même prix, venant d'une AUTRE source, est
      // le même business : on ne crée pas de doublon.
      const crossKeys = new Map<string, number>();
      for (const r of existing) {
        if (r.price != null && r.department && r.title.length > 25) {
          crossKeys.set(`${normTitle(r.title)}||${r.department.toLowerCase()}||${r.price}`, r.id);
        }
      }
      let created = 0;
      const presentKeys = new Set<string>();
      for (const l of batch) {
        // Règle 2026 : seules les annonces publiées ou mises à jour en 2026
        // sont importées. Une annonce sans date fiable, ou datée d'avant
        // 2026, est écartée — jamais enregistrée.
        const publishedAt = l.published_at ? new Date(l.published_at) : null;
        if (!publishedAt || Number.isNaN(publishedAt.getTime()) || publishedAt.getFullYear() !== 2026) {
          continue;
        }
        const key = `${l.source}||${l.source_url}`;
        presentKeys.add(key);
        let lat = l.lat ?? null;
        let lng = l.lng ?? null;
        if (lat == null || lng == null) {
          const fb = cityCoords(l.city);
          if (fb) {
            lat = fb.lat;
            lng = fb.lng;
          }
        }
        const sector =
          l.sector && (SECTORS as readonly string[]).includes(l.sector) ? l.sector : "Autre";
        const values = {
          source: l.source,
          sourceUrl: l.source_url,
          title: l.title.slice(0, 500),
          city: l.city ?? null,
          department: l.department ?? null,
          region: l.region ?? null,
          lat,
          lng,
          sector,
          sectorRaw: l.sector_raw ?? null,
          price: l.price ?? null,
          priceText: l.price_text ?? null,
          revenue: l.revenue ?? null,
          revenueText: l.revenue_text ?? null,
          cashFlow: l.cash_flow ?? null,
          cashFlowText: l.cash_flow_text ?? null,
          rentMonthly: l.rent_monthly ?? null,
          surfaceM2: l.surface_m2 ?? null,
          employees: l.employees ?? null,
          yearEstablished: l.year_established ?? null,
          inventoryText: l.inventory_text ?? null,
          sellerFinancing: l.seller_financing ? 1 : 0,
          realEstateIncluded: l.real_estate_included ? 1 : 0,
          leaseText: l.lease_text ?? null,
          brokerName: l.broker_name ?? null,
          brokerCompany: l.broker_company ?? null,
          publishedAt,
          description: l.description ?? null,
          facilities: l.facilities ?? null,
          supportTraining: l.support_training ?? null,
          reasonSelling: l.reason_selling ?? null,
        };
        const prev = byKey.get(key);
        if (prev) {
          await db
            .update(schema.listings)
            .set({ ...values, isActive: 1, missCount: 0, lastSeenAt: now })
            .where(eq(schema.listings.id, prev.id));
        } else {
          if (
            values.price != null &&
            values.department &&
            values.title.length > 25 &&
            crossKeys.has(`${normTitle(values.title)}||${values.department.toLowerCase()}||${values.price}`)
          ) {
            // Même business déjà présent via une autre plateforme
            // (typiquement l'agrégateur Bpifrance) : pas de doublon.
            continue;
          }
          await db.insert(schema.listings).values({
            ...values,
            isActive: 1,
            missCount: 0,
            firstSeenAt: now,
            lastSeenAt: now,
          });
          created += 1;
        }
      }
      if (args.complete) {
        // Règle 2026 : toute annonce déjà en base dont la date de
        // publication/mise à jour connue n'est pas en 2026 est retirée.
        const allForPurge = await db.select().from(schema.listings).where(eq(schema.listings.isActive, 1));
        for (const r of allForPurge) {
          if (r.publishedAt && r.publishedAt.getFullYear() !== 2026) {
            await db
              .update(schema.listings)
              .set({ isActive: 0 })
              .where(eq(schema.listings.id, r.id));
          }
        }
        // Les annonces actives absentes de ce run complet vieillissent ;
        // après 2 absences consécutives elles sont retirées de l'affichage.
        // Un run peut enregistrer ses annonces en plusieurs lots : une annonce
        // compte comme présente si elle figure dans ce lot OU si sa dernière
        // vue date d'après le début du run (lots précédents du même run).
        let present = presentKeys;
        if (args.run_id != null) {
          const runRows = await db
            .select()
            .from(schema.syncRuns)
            .where(eq(schema.syncRuns.id, args.run_id));
          const run = runRows[0];
          if (run) {
            const since = run.startedAt.getTime();
            const allRows = await db.select().from(schema.listings);
            present = new Set(
              allRows
                .filter((r) => r.lastSeenAt.getTime() >= since)
                .map((r) => `${r.source}||${r.sourceUrl}`),
            );
            for (const k of presentKeys) present.add(k);
          }
        }
        const all = await db.select().from(schema.listings).where(eq(schema.listings.isActive, 1));
        // La collecte vise désormais TOUTES les annonces, les plus récentes
        // d'abord : un run ne revisite pas les annonces anciennes, donc une
        // absence ne compte que si l'annonce n'a pas été vue depuis plus de
        // 14 jours. Elle n'est retirée qu'après 2 absences comptées.
        const graceMs = 14 * 24 * 3600 * 1000;
        for (const r of all) {
          const key = `${r.source}||${r.sourceUrl}`;
          if (!present.has(key)) {
            if (now.getTime() - r.lastSeenAt.getTime() < graceMs) continue;
            const miss = r.missCount + 1;
            await db
              .update(schema.listings)
              .set({ missCount: miss, isActive: miss >= 2 ? 0 : 1 })
              .where(eq(schema.listings.id, r.id));
          }
        }
        if (args.run_id != null) {
          const total = await db.select().from(schema.listings).where(eq(schema.listings.isActive, 1));
          await db
            .update(schema.syncRuns)
            .set({
              status: "done",
              finishedAt: now,
              listingsFound: total.length,
              listingsNew: created,
            })
            .where(eq(schema.syncRuns.id, args.run_id));
        }
      }
      ctx.invalidateQueries();
      return { saved: batch.length, created };
    },
  }),
} satisfies ActionsModule;
