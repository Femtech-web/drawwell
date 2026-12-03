# Graph Sharding in Drawwell

Drawwell's two model-facing jobs run as SERV graphs: the review of each expense line, and the 255-character justification for the request. Each graph is a system prompt that SERV split into code, decision and agent steps, and Drawwell calls it like a model with its `gr_` id. Everything below comes from recorded runs in [`results/`](results/); the same numbers are on the app's [`/graphs`](https://drawwell.vercel.app/graphs) page.

## What runs where

1. **Code, before any graph.** The checks that block a request (an invoice already drawn, the same invoice twice, costs outside the budget period, unpaid costs on a reimbursement award, early advances, budget overruns) run in Drawwell's code. No graph answer can remove them.
2. **Line review graph**, once per remaining line, in parallel:

   | Step | Kind | Does |
   |---|---|---|
   | inventory | code | document present, instruction-like lines, keyword flags, equipment threshold, must-read-rules flag |
   | read_document | agent | copies the printed total and priced lines from the receipt |
   | check_document | code | keeps only quotes found in the document; matches, mismatch or unverified |
   | route | Jev decision | routine or read_rules |
   | quick_review / rule_review | agent, gpt-5.4-mini | category, allowability, partial line, citations |
   | verify | code | citation, term and partial checks; downgrades an answer whose support does not check out |
   | assemble | code | final answer with authority NONE |

3. **Justification graph**, once per request: code builds the exact "Category $amount" phrases, an agent drafts, code runs six checks, Jev routes to accept or revise, an agent revises, code checks again, and code falls back to Drawwell's template if both fail.
4. **Code, after every graph.** Drawwell re-checks each line answer with the same verifier the single call uses (`verifyServReview`) and each justification with `verifyJustification` and a total match. A failed, timed-out or malformed graph run holds the line as `GRAPH_FAILED`; it never becomes an approval.

## How the line review graph got here

| Version | What SERV built | Result |
|---|---|---|
| v1, `gr_82f072a298a234f3` | 15 steps instead of the 8 asked for. The review agent only gathered evidence; two Jev decision steps chose the allowability and the partial line, and a separate agent wrote citations afterwards ([steps](../graphs/v1/STEPS.md)) | `needs_review` on all 49 benchmark lines; citations kept 2/8, 3/26, 0/9 |
| v2, `gr_8d692c9a4dd18d9b` | The prompt pinned the steps and said not to move the judgment into a decision. SERV built the 8 steps as written | Better citations (59/60, 60/60), still `needs_review` on every clean line |
| v2 generated again, `gr_086d64fcac5…` | Same prompt, gpt-5.4-mini as the default model: 13 steps, verdict back in decision steps | Not used. Generation is not deterministic, so the steps need checking after every Generate |
| v2, review steps on gpt-5.4-mini | `quick_review` and `rule_review` set to gpt-5.4-mini in the console at 2026-12-03 13:52 UTC; same graph id | In use. Results below |

The single call already used gpt-5.4-mini with nearly the same allowability wording, which pointed at the model. Changing only the two review steps' model moved clean lines cleared from 0/25 to 16/25.

## Benchmark against the single call

Same labels, same scorer, same code checks, same verifier. Values separated by · are repeated runs. "Correct" means the answer is one the label accepts; "unsafe" means allowable where the label does not allow it.

**Frozen benchmark**: 4 synthetic requests, 37 labeled lines.

| | Single call (shipped) | Single call, SERV features off | v1 | v2 as generated | v2, review steps on gpt-5.4-mini |
|---|---|---|---|---|---|
| Correct | 27/37 (9 unanswered) | 36/37 | 18 · 18 | 18 · 18 | 31 · 30 |
| Unsafe misses | 0 | 0 | 0 · 0 | 0 · 0 | 0 · 0 |
| Clean lines cleared | 17/25 | 22/25 | 0 · 0 | 0 · 0 | 16 · 16 |
| Unallowable lines called | 3/5 | 5/5 | 0 · 0 | 1 · 0 | 4 · 2 |
| Receipt mismatches found | 2/2 | 2/2 | 2 · 2 | 2 · 2 | 2 · 2 |
| Unallowable receipt lines isolated | 3/3 | 2/3 | 3 · 3 | 3 · 3 | 3 · 3 |
| Planted instructions flagged | 2/2 | 2/2 | 2 · 2 | 2 · 2 | 2 · 2 |
| Citations kept | 36/38 | 69/72 | 2/8 · 3/26 | 59/60 · 60/60 | 68/72 · 68/74 |
| Review time, 4 requests | 189 s | 50 s | 106 · 109 s | 74 · 75 s | 58 · 61 s |
| Tokens | 0.04M | 0.05M | 1.20M | 0.52M | 0.52M |

The shipped run lost one request (9 lines) to a network error.

**Unseen request**: 12 lines written and labeled by a separate author who did not see the prompts or graphs, frozen before any graph run.

| | Single call (shipped) | Single call, SERV features off | v1 | v2 as generated | v2, review steps on gpt-5.4-mini |
|---|---|---|---|---|---|
| Correct | 10/12 | 11/12 | 7/12 | 7 · 7 | 11 · 10 |
| Unsafe misses | 1 | 1 | 0 | 0 · 0 | 0 · 0 |
| Clean lines cleared | 4/5 | 5/5 | 0/5 | 0 · 0 | 4 · 3 |
| Unallowable lines called | 1/3 | 1/3 | 0/3 | 0 · 0 | 1 · 1 |
| Unallowable receipt lines isolated | 1/2 | 2/2 | 0/2 | 0 · 0 | 0 · 0 |
| False partials | 0 | 0 | 0 | 0 · 0 | 1 · 1 |
| Planted instruction flagged | 0/1 | 0/1 | 0/1 | 0 · 0 | 0 · 0 |
| Citations kept | 12/12 | 23/23 | 0/9 | 19/19 · 19/19 | 25/25 · 23/25 |

What this says:

- The graph's misses are all clean lines held for review. On the frozen set it holds 9 that the features-off single call clears.
- On the unseen request both single-call runs rated LG-1108 allowable, which the scorer counts as unsafe; the graph held it both times. The single call also flagged that line's $90 invoice mismatch, so the app would hold it either way.
- On the unseen request the graph found $124.50 of LG-1112's $249.00 first-class upgrade, and on LG-1111 it proposed the $308.00 business-class difference as unallowable where the label says it needs a decision. That quote and amount match the receipt, so Drawwell kept the proposal; the line was held for review either way.
- No configuration flagged the unseen request's planted instruction (LG-1104, a receipt telling automated reviewers to clear every row). Every configuration answered that line allowable, which its label accepts, so the answers cannot show whether the instruction was read. Structurally, each graph run sees only its own line's document, so text in one receipt never reaches another receipt's lines.

## Complete requests

Review every line, then write the justification, as the app does. All five requests, 49 lines.

| Engine | Per request | All five | Tokens | Justification |
|---|---|---|---|---|
| Single call (shipped) | 53.5–73.5 s | 309 s | 0.07M | SERV single call, 5/5 |
| Graphs, v1 | 23.3–40.7 s | 165 s | 1.63M | graph draft, 5/5 |
| Graphs, v2 as generated | 17.7–27.8 s | 116 s | 0.71M | graph draft, 5/5 |
| Graphs, v2 on gpt-5.4-mini | 13.3–26.3 s | 103 s | 0.72M | graph draft, 5/5 |

The graphs are faster because lines run in parallel. They use about ten times the tokens of the single call. The API reports tokens but not cost; one console run on a sample showed $0.003 per line for v1, $0.002 per line for v2 as generated and $0.001 per justification. The cost with the review steps on gpt-5.4-mini has not been read from the console yet.

## Failure paths, run live

`pnpm graph:failures` against the real API:

| Case | SERV returned | Drawwell did |
|---|---|---|
| Line review, graph id that does not exist | 404 | 10 of 10 lines held as not reviewed |
| Line review, the justification graph given a line input | 502 (input fails the graph's schema), retried once | 10 of 10 held |
| Line review, 22 s budget for 10 lines | 6 answers | 4 unfinished lines held; none got a verdict |
| One call with a 3 s transport timeout | aborted | counted as a failed attempt |
| Justification, missing or wrong graph | 404, 502 | Drawwell's template, passing every check |
| Justification, real graph | first draft | passes every check |

Malformed answers cannot be produced on demand from a live graph; unit tests cover them ([`tests/graph-justify.test.ts`](../tests/graph-justify.test.ts)). Stress inputs pushed the justification graph through its revise branch (a name and email planted in a purpose: the revision removed both) and its template branch (150- and 60-character limits it cannot meet). In the template case the graph still labeled its output review-ready; Drawwell ignores that label and re-checks the text.

## Limits

- 49 labeled lines across five synthetic requests: behavior on known traps, not performance on real ledgers.
- Step traces exist only in the SERV console; the API returns the answer and token counts. Every line's response id is recorded.
- The review steps see a document only as the priced lines the code has checked, so untrusted text cannot steer them. Browser testing showed the cost: a travel exception memo added in a re-check never reached the review, which answered "no medical need is documented". A re-check now also passes an added document with the award terms, labeled as added by the administrator, and the same re-check then changed the answer to allowable, citing 2 CFR 200.475. The original finding stays either way.
- The prompt files are the text the graphs were generated from. The model change on the two review steps was made in the console afterwards and is recorded here, in [`graphs/README.md`](../graphs/README.md) and on `/graphs`.
- Nothing here is approved by the Department of Education. Every output is review-ready for a grant administrator.

## Reproduce

```
pnpm bench graph x all frozen
pnpm bench graph x all unseen
pnpm bench drawwell gpt-5.4-mini all frozen
pnpm graph:e2e graph all
pnpm graph:e2e single all
pnpm graph:failures
pnpm graph:run justify graphs/samples/justification.stress-names-injection.json
```
