# Drawwell's SERV graphs

Drawwell runs its reasoning through two SERV graphs (Graph Sharding). Each graph is a system prompt that SERV split into typed steps, and Drawwell calls it like a model: `POST /v1/responses` with the graph's `gr_` id as `model` and the input JSON in `instructions`.

| Graph | Runs | Prompt | Input | Output |
|---|---|---|---|---|
| Line review | once per expense line the code checks did not block | [`line-review.prompt.txt`](line-review.prompt.txt) | [schema](line-review.input-schema.json) | [schema](line-review.output-schema.json) |
| Justification | once per payment request, after the administrator's decisions | [`justification.prompt.txt`](justification.prompt.txt) | [schema](justification.input-schema.json) | [schema](justification.output-schema.json) |

Sample inputs built from the demo awards are in [`samples/`](samples/) (`pnpm graph:samples` rebuilds them).

## Creating a graph in the console

The console API takes a browser session, not an API key, so graphs are created by hand in [console.openserv.ai](https://console.openserv.ai) → Graphs:

1. New graph from a system prompt. Paste the prompt file.
2. Paste the input schema and the output schema.
3. Generate, then check the steps against the prompt (names may differ slightly):

   | Line review step | Kind | Model |
   |---|---|---|
   | inventory | script | none |
   | read_document | agent | `gpt-6-luna`, low effort |
   | check_document | script | none |
   | route | decision | Jev |
   | quick_review | agent | `gpt-6-luna`, low effort |
   | rule_review | agent | `gpt-5.4-mini`, medium effort |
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

4. Run it once on a sample input, then copy its `gr_` id into `.env`:

   ```
   SERV_GRAPH_LINE_REVIEW_ID=gr_...
   SERV_GRAPH_JUSTIFY_ID=gr_...
   ```

A `gr_` id only works with the workspace's API key, so it is safe to publish; the key is not.

## What a graph may not do

A graph's answer is a proposal. Drawwell re-checks every line-review answer with the same code that checked the single-call review (`verifyServReview`) and every justification with `verifyJustification`. The checks that block a request (an invoice already drawn, the same invoice twice, costs outside the budget period, unpaid costs on a reimbursement award, early advances, budget overruns) run in Drawwell's code before any graph, and nothing a graph returns can remove them.
