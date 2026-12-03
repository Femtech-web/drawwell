# Drawwell's SERV graphs

Drawwell runs its reasoning through two SERV graphs (Graph Sharding). Each graph is a system prompt that SERV split into typed steps, and Drawwell calls it like a model: `POST /v1/responses` with the graph's `gr_` id as `model` and the input JSON in `instructions`.

| Graph | Runs | Prompt | Input | Output |
|---|---|---|---|---|
| Line review (v3) | once per expense line the code checks did not block | [`line-review.prompt.txt`](line-review.prompt.txt) | [schema](line-review.input-schema.json) | [schema](line-review.output-schema.json) |
| Justification | once per payment request, after the administrator's decisions | [`justification.prompt.txt`](justification.prompt.txt) | [schema](justification.input-schema.json) | [schema](justification.output-schema.json) |

Sample inputs built from the demo awards are in [`samples/`](samples/) (`pnpm graph:samples` rebuilds them).

## Creating a graph in the console

The console API takes a browser session, not an API key, so graphs are created by hand in [console.openserv.ai](https://console.openserv.ai) → Graphs:

1. New graph from a system prompt. Paste the prompt file.
2. Paste the input schema and the output schema.
3. Generate, then compare the steps SERV built with the prompt. A step's model can be changed afterwards by clicking the step in the console; the graph keeps its id. SERV can restructure a prompt: from the first line-review prompt it built 15 steps instead of 8 and moved the allowability verdict into a decision step (see [`v1/STEPS.md`](v1/STEPS.md)). The v2 and v3 prompts pin the steps:

   | Line review step | Kind | Model |
   |---|---|---|
   | inventory | script | none |
   | read_document | agent | graph default |
   | check_document | script | none |
   | route | decision | Jev |
   | quick_review | agent | `gpt-5.4-mini`, set in the console after generation |
   | rule_review | agent | `gpt-5.4-mini`, set in the console after generation |
   | verify | script | none |
   | assemble | script | none |

   | Justification step | Kind | Model |
   |---|---|---|
   | prepare | script | none |
   | draft | agent | `gpt-6-luna`, low effort |
   | check_draft | script | none |
   | route | decision | Jev |
   | revise | agent | `gpt-6-luna`, low effort |
   | check_revision | script | none |
   | finalize | script | none |

4. Run it once on a sample input (`pnpm graph:run line graphs/samples/line-review.business-class.json`), then copy its `gr_` id into `.env`:

   ```
   SERV_GRAPH_LINE_REVIEW_ID=gr_...
   SERV_GRAPH_JUSTIFY_ID=gr_...
   ```

## Graphs in use

| Graph | Id | Status |
|---|---|---|
| Line review v1 | `gr_82f072a298a234f3` | Retired: answered needs_review on all 49 benchmark lines |
| Line review v2 | `gr_8d692c9a4dd18d9b` | Replaced by v3 ([prompt](v2/line-review.prompt.txt)): 8 steps as written, one routing decision. As generated, its review steps held every clean benchmark line; at 2026-12-03 13:52 UTC `quick_review` and `rule_review` were set to `gpt-5.4-mini` in the console (same id), and runs after that cleared 39 of 60 clean-line answers |
| Line review v2, generated again | `gr_086d64fcac5…` | Not used: the same prompt generated again with `gpt-5.4-mini` as the default model came back as 13 steps with the verdict in decision steps, as in v1. Generation is not deterministic, so check the steps after every Generate |
| Line review v3 | `gr_52544dba11d50336` | In use ([prompt](line-review.prompt.txt)): v2 plus one change, the review steps also read the document with instruction-like lines withheld. Review steps on `gpt-5.4-mini`. Cleared 46 of 60 clean-line answers with no unsafe answer; chosen by the [rule written before its results were read](../docs/results/diagnosis/selection-rule.md) |
| Justification | `gr_9261ec0d2d37014e` | In use: 7 steps as written; draft, revision and template paths all ran live |

## Measuring

| Command | What it records |
|---|---|
| `pnpm bench graph x all frozen` / `unseen` | Benchmark through the graph, scored like the single-call version, with each line's route and verdicts |
| `pnpm graph:e2e graph all` / `single all` | Complete requests: review every line, then the justification |
| `pnpm graph:failures` | Missing graph, wrong graph, exhausted time budget, transport timeout, justification fallbacks |
| `pnpm graph:trace all clean` / `partials` | Each line again, with what the review step saw and the fact it said was missing |
| `pnpm graph:controls 2` | The business-class re-check with memos that should and should not be enough |
| `pnpm graph:run justify graphs/samples/justification.stress-*.json` | Forces the revise and template branches |

Results land in `docs/results/` and appear on the app's `/graphs` page. The API returns no per-step trace and no cost: step timings and per-run cost come from the console.

A `gr_` id only works with the workspace's API key, so it is safe to publish; the key is not.

## What a graph may not do

A graph's answer is a proposal. Drawwell re-checks every line-review answer with the same code that checked the single-call review (`verifyServReview`) and every justification with `verifyJustification`. The checks that block a request (an invoice already drawn, the same invoice twice, costs outside the budget period, unpaid costs on a reimbursement award, early advances, budget overruns) run in Drawwell's code before any graph, and nothing a graph returns can remove them.
