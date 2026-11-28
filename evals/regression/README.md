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
| REG-GEO-001 | Live public-provider smoke, 2026-11-28 | Niseko query Latin script but returned Japanese labels; conservative name/region validation rejected them | [regression-geocoding.test.mjs](../../tests/regression-geocoding.test.mjs) | Red reproduced, fixed and green locally; live provider recheck resolved; deployment pending |

Run `npm test` for deterministic regression gates. The current telemetry intentionally excludes raw prompts, coordinates, and user identity: if a trace lacks reproduction context, ask for a sanitized reproduction, or create a separate privacy-reviewed feedback flow. Do not expand production telemetry indiscriminately.
