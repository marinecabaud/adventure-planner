# Failure-driven regression loop

Every confirmed, actionable failure from Langfuse, user feedback or integration probes should be triaged. Do not blindly duplicate transient failures or label expected refusals as bugs. Cluster failures by root cause and record representative and boundary cases.

1. Identify a failing trace; capture minimal redacted inputs, model/tool versions, expected vs observed behavior, and the reason it matters. Keep any internal trace reference in a private issue; no raw prompts, identifiers, private URLs or trace exports in this public repository.
2. Assign layer: intent, tool selection, tool execution, evidence/grounding, harness/constraints, or UI.
3. Choose the lowest deterministic reproduction layer when possible (mock recorded tool response; no paid model required). For behavioral model failures, add a dataset case and an evidence-based scorer; do not assert exact wording.
4. Reproduce the failure before changing code. Fix root cause, rerun the targeted regression and full suite. For model changes, run repeated live evals on a representative holdout, not only failures.
5. After deployment, observe recurrence and quality/cost/latency; close the case only when release acceptance is verified.

Track regression pass rate separately from representative task success. A suite of past failures is deliberately biased and cannot alone estimate real-user quality.

## Case register
| ID | Origin | Symptom/root cause | Test | Status |
| --- | --- | --- | --- | --- |
| REG-GEO-001 | Live public-provider smoke, 2026-11-28 | Niseko query Latin script but returned Japanese labels; conservative name/region validation rejected them | [regression-geocoding.test.mjs](../../tests/regression-geocoding.test.mjs) | Red reproduced, fixed and green locally; live provider recheck resolved; deployed in private beta |

| REG-GEO-002 | Global pilot GLOBAL-008 | Chamonix region Haute-Savoie returned as Upper Savoy in English geocoding | [regression-geocoding.test.mjs](../../tests/regression-geocoding.test.mjs) | Red reproduced; bounded French-label retry |
| REG-GEO-003 | Global pilot GLOBAL-025 | Otago Region vs Otago exact administrative-name mismatch | [regression-geocoding.test.mjs](../../tests/regression-geocoding.test.mjs) | Red reproduced; normalize common administrative suffixes |

| REG-ROUTE-001 | Global pilot GLOBAL-001 | Same-sport pair triggered a misleading estimate for a multi-sport mandatory transfer | [global-coverage.test.mjs](../../tests/global-coverage.test.mjs) | Red reproduced; reject invalid pair without calling provider, permit valid retry |

| REG-MAP-001 | Hosted user test, 2026-11-28 | 3 sourced cards, zero resolved coordinates and no useful map | [mapbox-map-fallback.test.mjs](../../tests/mapbox-map-fallback.test.mjs), [global-ui.test.mjs](../../tests/global-ui.test.mjs) | Add temporary Mapbox map-only fallback with country validation and explicit regional precision; never pass these coordinates to route or weather tools. |

| REG-GEO-004 | Hosted Japan discovery: 1 of 3 geocodes resolved | Japanese text and translated resort qualifiers must preserve distinct identity | [regression-geocoding.test.mjs](../../tests/regression-geocoding.test.mjs), GLOBAL-043 | Unicode-safe normalization and same-identity qualifier matching. |
| REG-MAP-002 | Hosted Japan discovery: map fallback did not resolve remaining locations | Prefecture and city may share a name; missing source-backed town | [mapbox-map-fallback.test.mjs](../../tests/mapbox-map-fallback.test.mjs), GLOBAL-043 | Separate region-type lookup and optional independently checked map-only town. |

| REG-DISCOVERY-001 | Hosted guided worldwide spring kitesurf query | Search invoked, no candidates, HTTP 200 but insufficient; precise provider reason unknown | GLOBAL-044; activity-search diagnostic unit test | Reproduction added; bounded diagnostics distinguish provider failure, malformed output, and all candidates rejected. Live retest pending. |

| REG-DISCOVERY-002 | Guided Japan Lake Biwa live eval | Search returned malformed JSON; no cards; model attempted unavailable second action | GLOBAL-046, activity-search.test.mjs | One bounded recovery on malformed JSON/incomplete structured reply; sources remain strict. |

| REG-DISCOVERY-003 | Hosted open-ended France winter discovery, 2026-11-28 | Seasonal intent normalized; bounded recovery attempted; final `invalid_json`, zero candidates | GLOBAL-048, [global-coverage.test.mjs](../global-coverage.test.mjs) | Failure reproduction and scorer test added; structured-output reliability and live retest pending. |

**Pilot follow-up:** GLOBAL-017 exposed resort aliases not resolvable with a strict name comparison; GLOBAL-030 contained an unlocated school; GLOBAL-035 ambiguous district versus town. Keep these results explicitly unlocated until source-backed identity disambiguation is available. GLOBAL-025 omitted trail running; the discovery prompt now explicitly allocates slots across requested sports, but live validation is still required. Prioritize cross-sport selection and geographically unambiguous sourced names in the next pilot.

Run `npm test` for deterministic regression gates. The current telemetry intentionally excludes raw prompts, coordinates, and user identity: if a trace lacks reproduction context, ask for a sanitized reproduction, or create a separate privacy-reviewed feedback flow. Do not expand production telemetry indiscriminately.
