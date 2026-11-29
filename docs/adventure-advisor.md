# Adventure Advisor — recommendation cards and booking handoff

Product hypothesis: help adventurous multi-sport travelers imagine a distinctive trip, compare choices and take a next step, instead of merely returning coordinates.

- Why it fits: personalized match with requested sport, skill and travel window.
- Adventure highlights: source-backed specific experiences; optional complementary experiences are separate from requested sports and never satisfy a hard transfer constraint.
- Good to know: supported seasonal, access, equipment, guide or planning factors; no implied safety, current opening, price or availability.
- Where to stay: source-backed base area, not a selected/accommodation recommendation.
- Explore stays: destination-prefilled searches on Booking.com and Expedia use the sourced stay base, nearby locality or candidate, with country and region where available. The browser constructs only fixed-provider search URLs; no dates, raw user query, identities, affiliate IDs or inventory are passed. Source-backed destination pages remain separately recorded as research evidence. Rates and availability are not checked.

Examples of verified public destination page patterns:
- https://www.booking.com/city/jp/hakuba-mura.html
- https://www.expedia.com/All-Hakuba-Hotels.d602177.Travel-Guide-City-All-Hotels

No partner account is needed for ordinary external navigation. If moving to live inventory or monetization, review and apply for partner access: https://developers.booking.com/demand/docs/getting-started/overview and https://developers.expediagroup.com/travel-redirect-api/api/start-guide/getting-started. Keep ranking editorially independent, disclose commercial relationships, and validate terms, actual availability and freshness before displaying prices. No booking or payment functionality in this release.

QA: deterministic advisor parsing, source allowlisting, escaping, separate extras, clear fallback and coverage checks. Global eval reports advisor actionability, stay-base coverage, local booking coverage, item provenance and link safety independently; the live independent judge checks specificity, fit, factual correctness, relevance and ranking. The rubric changed, so historical aggregate quality scores are not directly comparable. Run GLOBAL-043 first (expert ski in Japan), then multi-sport and southern hemisphere cases. Do not treat passing synthetic tests as proof of live quality. Inspect missing sections or mismatched links in Langfuse and turn sanitized failures into regression cases.
