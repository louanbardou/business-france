# Data Plan

## Context provenance
- `Regarde la map que t'as faite pour la californie` (prior user statement; the existing Business Californie Space at ~/workspace/ts-spaces/business-californie was read in full — actions.ts, schema.ts, App.tsx, map_helpers.mjs, theme.css — and is the structural model: listings table + favorites + sync_runs, getListings/getStats/toggleFavorite/refreshListings/saveListings actions, agent-driven sync via ctx.agent.spawnTask with expectsAction saveListings, Meta map with numbered pins and radius overlay, miss-count retirement after 2 absences)
- `je fais la même chose pour la France : fiches structurées, filtres secteur / source / prix / cash flow, carte avec centre + rayon en km, synchro quotidienne` (assistant proposal in the parent conversation, accepted by the build request `Dans Space`)
- `Bpifrance Bourse de la Transmission — ≈43,000-45,000 listings, cleanest schema (price, revenue/CA, EBE, headcount often "NC", sector, location). It already aggregates Transentreprise, CessionPME, CRA, Fusacq and Place des Commerces, so implement it as the normalised base and deduplicate against the primary sources.` (handed-off verified source research, checked 3 Dec 2026; sets implementation order 1-8 and the exclusions CRA / Intercessio / Actoria / BNOA)
- `Leboncoin (Immobilier pro > Fonds de commerce) — >30,000 FDC offers, price/surface/city/photos but NO structured CA/EBE and strong DataDome-type anti-bot protection: hardest to automate, treat like BizBuySell was for California (slow fill via browser sync runs)` (handed-off verified source research; Leboncoin is a best-effort slow-fill source, never a login/paywall bypass)

## Tested sources
### Bpifrance Bourse de la Transmission (reprise-entreprise.bpifrance.fr)
**Used by**: refreshListings (sync agent) -> saveListings
**Test command**: `browser.search "site:reprise-entreprise.bpifrance.fr annonces reprise entreprise"` then `browser.open` result 0
**Sample output**: Category page lists structured rows: title, date, `Département : 37 Indre-et-Loire`, CA `420 k€`, effectif `NC`, prix `275 k€`, partner link `Consulter sur...` — clean price/CA/headcount/department schema confirmed
**Processing**: Normalised base source. Extract title, department, region (from category path), price, CA (revenue), headcount; EBE when present. Deduplicate against primary sources on (normalised title + department + price) in addition to (source, source_url)

### CessionPME (www.cessionpme.com)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.search "site:cessionpme.com annonces entreprise à vendre France"` then `browser.open` result 0
**Sample output**: Listing feed page (108 592 annonces counter) with per-listing title, `Prix de vente 605 000 €` or `Nous consulter`, full description text containing CA/EBE/surface in free text, sector line `A vendre Fonds de commerce - Entreprise Boulangerie - Pâtisserie`
**Processing**: Biggest volume source. Parse structured price block; mine CA, EBE, surface m², loyer from description text only when explicitly stated; sector from the platform's own category line (sector_raw), normalised into the shared taxonomy

### Fusacq (www.fusacq.com)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.search "site:fusacq.com annonces cession entreprise France"` then `browser.open` result 1
**Sample output**: Detail page V93625: `Secteur : Produits alimentaires et boissons`, `CA : 1 900 k€`, 3-year table CA/Marge/EBE/Résultat net/Nb de personnes, forme juridique SASU, raison de cession, `Prix de cession souhaité` field (here undisclosed)
**Processing**: Best financial depth. Map CA -> revenue, EBE -> cash_flow, prix de cession -> price, Nb de personnes -> employees, raison -> reason_selling; keep undisclosed price null with price_text

### Transentreprise (www.transentreprise.com)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.search "site:transentreprise.com offres cession entreprise France"` then `browser.open` result 0
**Sample output**: Detail page HDF267430A (Brasserie de l'Escaut, Aisne): full description, `Chiffre d'affaires : 75 K€ en 2024`, surface 100 m², `Prix : 50 K€ de matériel + 35 K€ de fonds de commerce`, local à la vente 100 000 €, créé en 2017, sans salarié
**Processing**: CCI/CMA-validated offers. Extract price (sum only when the page states a single total; otherwise price_text), CA, effectif, département/région from the reference code and page, year_established

### Michel Simond (www.msimond.fr)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.search "Michel Simond annonces vente fonds de commerce"` then `browser.open` result 0
**Sample output**: City listing page (Toulouse) with per-listing structured block `CA : 211 400 € / EBE : 66 300 € / Prix : 137 500 € / TOULOUSE (31000)` and full descriptions
**Processing**: Retail/commerces focus. Structured CA/EBE/price parsed directly; city + postcode give department; surface and loyer mined from description when stated

### Place des Commerces (placedescommerces.com)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.search "site:placedescommerces.com fonds de commerce à vendre annonces"` then `browser.open` result 0
**Sample output**: 165 résultats page: title, description, `Prix : N.C. CA : 350 000 € Posté le 12 novembre 2026 Réf. : C1378646`, location `Val d'Oise - Ile-de-France - France`
**Processing**: Many prices `N.C.` -> price null + price_text `N.C.`; CA, surface, loyer when stated; filter to France-located listings only (the site also carries Swiss listings, e.g. Nyon — those are skipped)

### BusinessesForSale France (france.businessesforsale.com)
**Used by**: refreshListings -> saveListings
**Test command**: `browser.open https://france.businessesforsale.com/french/restaurant-bar-gites-occitanie-france.aspx` (URL copied verbatim from browser.search full-URL output)
**Sample output**: Detail page: Business Features, Financial Information (`Sale price available on request`), Property Information (Real Estate: Lease, Leasehold Rent 59 000 per annum, Total area 600 m²), Business Operation (Employees: 1, Reasons for selling: probleme santé)
**Processing**: Same Asking Price / Revenue / Cash Flow schema family as BizBuySell in California — the California field mapping is reused; annual rent /12 -> rent_monthly only when the page states an annual figure; sq ft figures converted to m² only when the page itself also states m² (page states both 1,507 sq ft and 600 m² — take the m² figure)

### Leboncoin — Immobilier pro > Fonds de commerce (www.leboncoin.fr)
**Used by**: refreshListings -> saveListings (best-effort slow fill)
**Test command**: handed-off verified research (3 Dec 2026): >30,000 FDC offers, price/surface/city structured, NO structured CA/EBE, strong DataDome-type anti-bot protection
**Sample output**: Per verified research: price, surface, city, photos structured; CA/EBE absent by design
**Processing**: Slow, gentle browser-based fill like BizBuySell in California; only fields the page discloses (price, surface, city, description); CA/EBE stay null -> `Non divulgué`. If a run is blocked, the run report says so and other sources compensate; no account, no login, no bypass tooling

### Platform landscape reference (for the in-app platform directory)
**Used by**: client platform directory section (static, labelled)
**Test command**: `browser.search "plateformes annonces cession entreprise France CessionPME Transentreprise Fusacq Bpifrance"`
**Sample output**: France Num and Bpifrance Création list the national marketplaces: Bourse nationale Bpifrance (agrège Transentreprise, Cession PME, CRA, Fusacq, Transmibat), Transentreprise (CCI/CMA), CessionPME, Fusacq, CRA, Meetpro, Marketplace Infogreffe
**Processing**: Directory lists the 8 synchronised platforms with live counts from getStats, plus the verified exclusions with their reason: CRA (annonces réservées aux membres payants + 403 à l'extraction automatisée), Intercessio et Actoria (cabinets de conseil, pas de place de marché publique), BNOA (trop confidentiel), entreprises-a-vendre.com (niche procédures collectives, optionnel non synchronisé)

## Web-search sources
### French business-for-sale platforms landscape
**Delivered by**: refreshListings sync-agent instructions + client platform directory
**Checked with**: browser_search queries above; results returned real listing pages with structured price/CA/EBE/department fields for all 7 directly-opened platforms

## Agent-task sources
### Daily listing extraction across the 8 platforms
**Delivered by**: refreshListings action -> ctx.agent.spawnTask (expectsAction: saveListings) -> saveListings action
**Checked with**: California artifact's identical, working pattern (refreshListings spawns the agent with per-source state, batch saves of 100-150, complete:true closes the run and ages absent listings). Updated 3 Dec 2026 per the user's « Je les veux toutes mais surtout les plus récentes »: the 500-listing total target is REMOVED — no total cap; the agent collects newest-first on every platform (platform date-descending sort where available) and saves the most recent listings first; getListings limit raised to 5000 and the client fetches up to 5000; the default « recent » sort is now first_seen_at desc (newest additions first)

## Long-term data behavior
- **Refresh policy**: Daily cron `business-france-daily-sync` at ~07:00 Europe/Paris calling refreshListings (space_action, silent), plus the manual Synchroniser button. Each run upserts by (source, source_url), collects ALL accessible listings with NO total cap, newest first on every platform, prioritising least-represented sources, and targets at least 300 new unique listings per run when the platforms allow. Retirement is gentler than California because a run no longer revisits old listings: an absence only counts (miss_count) when the listing has not been seen for over 14 days, and it is retired after 2 counted absences
- **2026-only rule (user precision, 3 Dec 2026)**: Only listings published or updated in 2026 are imported. The sync agent must extract the platform-displayed publication/update date into `published_at` (ISO; relative dates converted to absolute; the most recent of publication/update wins) and skip anything older or undatable. `saveListings` enforces this server-side: a listing with no valid `published_at` in 2026 is rejected. On run completion, any stored listing whose known `published_at` is not in 2026 is deactivated, and `getListings` also filters known non-2026 dates at read time. Legacy rows imported before this rule have `published_at = null`; they are never re-saved (the agent only saves 2026-dated listings) and age out through the 14-day-grace miss mechanism. Default sort is by `published_at` desc (fallback first_seen_at desc)
- **Growth**: Listings accumulate run over run with no cap, newest listings collected first on each run; favorites and their private notes are never touched by sync; cross-source duplicates from the Bpifrance aggregator are merged on (normalised title + department + price) so the same business appearing on Bpifrance and its primary source shows once per source link, not as inflated distinct businesses in stats by_source counts
- **Ordering**: Default sort = newest first (first_seen_at desc, then last_seen_at desc); alternatives price asc/desc, EBE desc, CA desc. `Nouveau` = first_seen_at within 7 days. The map still renders at most 500 pins at a time for readability; the list itself is uncapped (fetch limit 5000)
- **Time semantics**: first_seen_at / last_seen_at are sync instants rendered viewer-local in fr-FR; listing content dates (Posté le…) stay inside the source description text, never converted into record dates

## Rejected approaches
- **Tried**: Treating the first assistant answer's company-registry platforms (Annuaire des Entreprises, API Sirene, Pappers, Societe.com, Kompass) as the source list
  **Why rejected**: The user corrected this (`Nonn`, `Regarde la map que t'as faite pour la californie`): the California map is businesses FOR SALE aggregated from marketplaces, so the French equivalent is cession marketplaces, not company registries
- **Tried**: Including CRA as a synchronised source
  **Why rejected**: Verified research: listings are members-only/paid and the site returns 403 to automated extraction; it is listed in the directory as excluded with that reason instead of being silently dropped or scraped against its access rules
- **Tried**: Direct HTTP scraping of the platforms inside a server action
  **Why rejected**: Several platforms are JS-heavy or anti-bot protected; the California model's agent-driven browsing (search + public page opens, gentle pace, no accounts) is the proven channel and degrades honestly per source
