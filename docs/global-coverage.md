# Global coverage V2 — private beta candidate
2026-11-28

The existing California MVP is retained as the default and regression baseline. The hosted Worker enables worldwide exploration only when the server's `GLOBAL_COVERAGE=true` configuration is set. The offline CLI remains the California fixture demo, not a worldwide live demo.

## Design
- Global intent schema: exact requested geography, optional ISO country code, browser time zone (UTC fallback), hemisphere-aware seasonal instructions.
- Discovery: native web search with country and region metadata, actual search-source URLs, no model-generated coordinates.
- Photon: country/region/name validation and ambiguity rejection; separate cache per geography. Latin-script names request English labels, other scripts retain provider default. False negatives are safer than incorrect pins; local aliases and administrative hierarchies still need work.
- Open-Meteo: point forecast, standardized daily wind, precipitation, snow and temperature data; dates verified in the returned location time zone. Up to 16 days subject to data availability; no long-range forecast or safety assertion.
- Mapbox Directions: server-side optional `MAPBOX_ACCESS_TOKEN`; missing token returns unavailable and hard transfer constraints remain unverified. No new billing account created. Representative locations are not precise activity entrances.
- Global schematic map: auto-fit candidate pins on Natural Earth 1:110m land polygons ([source](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson), [public-domain terms](https://www.naturalearthdata.com/about/terms-of-use/)). This is not a street map or routing navigation product.
- Auth remains mandatory. Do not enable public traffic before persistent per-user and global quota enforcement, budget shutdown, abuse controls and provider terms are reviewed.

## Live provider feasibility probe (2026-11-28)
Three public city coordinates, one forecast day each, without OpenAI calls: Chamonix, Queenstown, Niseko, all 3/3 returned forecast_available. Photon resolved Chamonix and Queenstown; Niseko initially returned no_match because provider default labels were Japanese. Explicit English labels returned Latin-script name and region. REG-GEO-001 reproduced the error and passed after the fix; subsequent live Photon probe resolved Niseko (3/3 city lookups after correction). These are smoke checks of city-level provider behavior, not sports recommendations or local conditions.

## Release gates still pending
1. Run live LLM recommendation acceptance across continents, including multilingual and location ambiguity cases. Historical California baselines do not measure global quality.
2. Configure and verify a dedicated routing provider; no Mapbox credential was created or used.
3. Extend sports-specific evidence (marine, climatology, official opening/closures and actual trailheads); use sources for exact availability.
4. Verify global UI visually and on the deployed private site. Do not publish worldwide access to users yet.
5. Human-calibrate quality rubric and track cost/latency. Global geographic accuracy is not measured by the three provider probes.

## Global evaluation and adapter refinement
- The 43 acceptance prompts now have machine-readable expected sports, country codes, task modes, temporal cases and continent labels. Default pilot selects six continents, rather than the first six rows.
- [Global runner](../evals/run-global-coverage.mjs) checks deterministic structure and calls an independent web-backed LLM judge; reports per-case errors, evidence coverage, usage counts, p95 latency, and a separate strict release gate. A six-case pilot is not full certification.
- Destination-first discovery now allows sports exploration without requiring all seven sports; ambiguous place and missing activity cases clarify before a web search.
- Coastal weather adds Open-Meteo Marine wave/swell aggregates for Surf/Kitesurf only. The live marine endpoint returned forecast_available for one-day public coordinate probes near Tarifa and Ericeira. No beach-level tide or safety claims are made.
- Mapbox: set `MAPBOX_ACCESS_TOKEN` server-side in hosting and as a GitHub Actions secret for route-enabled evals. A missing token deliberately returns unavailable. Route coverage is reported as unknown even when cautious abstention correctly preserves hard constraints.
