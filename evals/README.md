# Intent evaluation protocol
- `intent-v1.json`: initial reported failure and three counterexamples.
- `intent-v2.json`: 20 test cases with a fixed reference date; 10 Intent Understanding and 10 Context & Assumptions.
- `run-intent.mjs`: executes the current harness and live model, using controlled unavailable weather/routing tools (do not interpret them as real evidence). A structured LLM judge grades observable behavior per expected criterion; separate deterministic checks compare available date/transfer tool arguments. V2 scores the normalized intent fields deterministically, and retains behavioral grading separately. V1 behavior is recorded in baseline-v1.md.
- `run-intent.test.mjs`: mock-only tests for runner and scoring. Run `node --test evals/*.test.mjs`.
- GitHub Actions: choose **Adventure Planner intent baseline → Run workflow**. Uses the existing `ADVENTURE_PLANNER` GitHub secret as `OPENAI_API_KEY`. Relevant pull requests targeting main run the regression suite and (for same-repository branches only) the live intent eval. Other runs can be launched manually. Merging no longer triggers a duplicate paid run. Limit 1–20 cases; sequential runs; max 1 intent extraction + 7 agent decisions + one judge per case. OpenAI API costs apply. The workflow has a 25-minute cap.
- Results: GitHub Actions job summary and downloadable JSON artifact with per-case outputs, judgments, deterministic checks, duration and token counts. Compare judged pass rate *and* coverage; never count missing checks as passes. The LLM judge is provisional and needs human calibration. No full agent traces or prompts are transmitted to Langfuse by this CLI runner.
- Run locally only with a securely configured API key: `node --env-file-if-exists=.env evals/run-intent.mjs`. The results directory is generated; don't commit secrets.
- V2 injects the fixed reference clock into the harness and uses a stricter behavioral judge. Raw behavioral scores are not directly comparable to V1. The production site bundle is separate; validate V2 before rebuilding/deploying it.

## Tool-selection baseline
- `tool-selection-v1.json` and `run-tool-selection.mjs`: 15 scenarios against controlled fixture-era tools. The 88.3% baseline is historical, not a measurement of live discovery. See `tool-selection-baseline-v1.md`.
- `run-activity-discovery-live.mjs`: original prompts plus the Tahoe hard-transfer acceptance case against the hosted Worker logic and native web search. Smoke verifies candidate/source presence, not content quality.

## Recommendation quality V1
- `recommendation-quality-v1.json`: ten scenarios covering all seven sports, date/skill normalization, out-of-scope rejection, multi-sport transfer constraints. References are independently checked examples, not exhaustive answer keys.
- `run-recommendation-quality.mjs`: live model + actual search/weather/routing adapters; deterministic structural checks separate from a web-research LLM judge. The judge receives actual final message, cards, sources, evidence and trace, and searches independently. It evaluates geography, activity, season, source quality, conditions, ranking and skill fit. A factual grade without a retrieved source becomes unknown.
- `recommendation-quality.test.mjs`: deterministic scorer tests, including attempts to award pass without evidence.
- Grade each dimension as pass, partial, fail, unknown or not applicable. Quality score weights partial at 0.5 and excludes unknown/N/A from denominator; always report coverage and unknown count alongside it. Full pass requires all applicable evidence to support the result. A successful smoke is not a quality pass.
- GitHub Actions → **Adventure Planner recommendation quality** → Run workflow. Existing ADVENTURE_PLANNER secret; bounded runs, costs apply. Reference time is frozen for intent, while web/conditions are current at evaluation time; historical-date forecasts may not be available on later runs. Do not treat the independent LLM judge as a substitute for human review. The original baseline did not acceptance-test map/geocoding; subsequent checks cover geocoding but live outcomes remain mixed.
- Job summary and JSON artifact record each case, criteria, evidence, source URLs and reasons. No production deploy is triggered by eval-only changes.

## Global V2 and continuous regression
- [Global coverage acceptance cases](global-coverage-v1.json) are proposed live test prompts with expected behaviors; not yet graded, not a baseline.
- [Failure-driven regression loop](regression/README.md) documents how confirmed Langfuse or integration failures become reproducible regression tests. Keep raw private traces out of public Git.
- `tests/global-coverage.test.mjs` and `tests/regression-geocoding.test.mjs` exercise deterministic global adapters and known failures. They are not live-model evals.

### Run the worldwide pilot
```bash
EVAL_LIMIT=6 node --env-file-if-exists=.env evals/run-global-coverage.mjs
# Or run a targeted case:
EVAL_LIMIT=1 EVAL_CASE_IDS=GLOBAL-017 node --env-file-if-exists=.env evals/run-global-coverage.mjs
```
Requires configured OpenAI key; optional Mapbox token for real routing. Use GitHub Actions → **Adventure Planner global coverage** → Run workflow when present on the default branch. Default six cases cover six continents; full evaluation requires 47 cases and can incur materially more cost. No paid runs automatically on this workflow. Results are generated in ignored `evals/results/global-coverage-v1.json`, with a CI summary/artifact. Unit tests cover scorer behavior and are free of model calls. Structural failures, unknown judgments and missing route evidence are never counted as full successes; release gate requires complete dataset and sufficient quality/coverage. Human calibration and deployed UI acceptance remain separate.

Homepage guided prompts are GLOBAL-045 through GLOBAL-047; run these three cases after changes to the examples.
The dedicated guided-examples workflow runs at most three live cases on same-repository PRs when the homepage prompts change; otherwise it skips the paid stage. Manual dispatch also runs the three examples. Third-party fork PRs do not receive secrets.
