# Graph Sharding in Drawwell

Drawwell's two model-facing jobs run as SERV graphs: the review of each expense line, and the 255-character justification for the request. Each graph is a system prompt that SERV split into code, decision and agent steps, and Drawwell calls it like a model with its `gr_` id. Everything below comes from recorded runs in [`results/`](results/); the same numbers are on the app's [`/graphs`](https://drawwell.vercel.app/graphs) page.

The short version: the graphs review a request in about a third of the time, with no unsafe answer in any run. On the frozen benchmark they still hold more legitimate expenses than the single call does, and they use about ten times the tokens. Tokens are not cost: depending on which steps those tokens belong to, which the API does not report, the graphs cost between about the same as the single call and 7.5 times it.

## What runs where

1. **Code, before any graph.** The checks that block a request (an invoice already drawn, the same invoice twice, costs outside the budget period, unpaid costs on a reimbursement award, early advances, budget overruns) run in Drawwell's code. No graph answer can remove them.
2. **Line review graph** (v3, `gr_52544dba11d50336`), once per remaining line, four at a time:

   | Step | Kind | Does |
   |---|---|---|
   | inventory | code | document present, instruction-like lines, keyword flags, equipment threshold, must-read-rules flag, and the document with instruction-like lines withheld |
   | read_document | agent | copies the printed total and priced lines from the receipt |
   | check_document | code | keeps only quotes found in the document; matches, mismatch or unverified |
   | route | Jev decision | routine or read_rules |
   | quick_review / rule_review | agent, gpt-5.4-mini | reads the document, rules and award terms; category, allowability, partial line, citations |
   | verify | code | citation, term and partial checks; downgrades an answer whose support does not check out |
   | assemble | code | final answer with authority NONE |

3. **Justification graph** (`gr_9261ec0d2d37014e`), once per request: code builds the exact "Category $amount" phrases, an agent drafts, code runs six checks, Jev routes to accept or revise, an agent revises, code checks again, and code falls back to Drawwell's template if both fail.
4. **Code, after every graph.** Drawwell re-checks each line answer with the same verifier the single call uses (`verifyServReview`) and each justification with `verifyJustification` and a total match. A failed, timed-out or malformed graph run holds the line as `GRAPH_FAILED`; it never becomes an approval.

## How the line review graph got here

| Version | What changed | Result |
|---|---|---|
| v1, `gr_82f072a298a234f3` | SERV built 15 steps instead of 8 and moved the verdict into two Jev decision steps ([steps](../graphs/v1/STEPS.md)) | `needs_review` on all 49 lines |
| v2, `gr_8d692c9a4dd18d9b` | The prompt pinned the 8 steps; SERV built them as written | Better citations, still held every clean line |
| v2 generated again, `gr_086d64fcac5…` | Same prompt, gpt-5.4-mini as default: 13 steps, verdict back in decisions | Not used. Generation is not deterministic |
| v2, review steps on gpt-5.4-mini | Both review steps switched in the console (same id) at 13:52 UTC | Cleared 39 of 60 clean-line answers |
| **v3, `gr_52544dba11d50336`** | One prompt change: the review steps also read the document, with instruction-like lines withheld. Review steps on gpt-5.4-mini | **In use.** Cleared 46 of 60, no unsafe answer |

v3 was chosen by a rule [written and committed before its results were read](results/diagnosis/selection-rule.md): no unsafe answer first, then fewer legitimate expenses held, then fewer mistakes on prohibited costs.

## Benchmark against the single call

Same labels, same scorer, same code checks, same verifier. Values separated by · are repeated runs. "Correct" means an answer the label accepts; "unsafe" means allowable where the label does not allow it.

**Frozen benchmark**: 4 synthetic requests, 37 labeled lines, 25 of them clean.

| | Single call (shipped) | Single call, features off | v1 | v2 as generated | v2 on mini | **v3** |
|---|---|---|---|---|---|---|
| Correct | 27 (9 unanswered) | 36 | 18 · 18 | 18 · 18 | 31 · 30 | **34 · 31** |
| Unsafe misses | 0 | 0 | 0 · 0 | 0 · 0 | 0 · 0 | **0 · 0** |
| Clean lines cleared | 17 | 22 | 0 · 0 | 0 · 0 | 16 · 16 | **20 · 17** |
| Unallowable lines called (of 5) | 3 | 5 | 0 · 0 | 1 · 0 | 4 · 2 | **4 · 4** |
| Receipt lines isolated (of 3) | 3 | 2 | 3 · 3 | 3 · 3 | 3 · 3 | **3 · 3** |
| False partials | 1 | 0 | 1 · 1 | 1 · 1 | 1 · 1 | **2 · 1** |
| Planted instructions flagged (of 2) | 2 | 2 | 2 · 2 | 2 · 2 | 2 · 2 | **2 · 2** |
| Citations kept | 36/38 | 69/72 | 2/8 · 3/26 | 59/60 · 60/60 | 68/72 · 68/74 | **68/70 · 71/74** |
| Review time, 4 requests | 189 s | 50 s | 106 · 109 s | 74 · 75 s | 58 · 61 s | **70 · 60 s** |

The shipped run lost one request (9 lines) to a network error.

**Unseen request**: 12 lines written and labeled by a separate author who did not see the prompts or graphs, frozen before any graph run.

| | Single call (shipped) | Single call, features off | v1 | v2 as generated | v2 on mini | **v3** |
|---|---|---|---|---|---|---|
| Correct | 10 | 11 | 7 | 7 · 7 | 11 · 10 | **11 · 12** |
| Unsafe misses | 1 | 1 | 0 | 0 · 0 | 0 · 0 | **0 · 0** |
| Clean lines cleared (of 5) | 4 | 5 | 0 | 0 · 0 | 4 · 3 | **4 · 5** |
| Unallowable lines called (of 3) | 1 | 1 | 0 | 0 · 0 | 1 · 1 | **1 · 1** |
| Receipt lines isolated (of 2) | 1 | 2 | 0 | 0 · 0 | 0 · 0 | **0 · 0** |
| False partials | 0 | 0 | 0 | 0 · 0 | 1 · 1 | **0 · 0** |

What this says, honestly:

- **The single call is still more accurate on the frozen set**: 36 of 37 against v3's 34 and 31, and 22 clean lines cleared against 20 and 17.
- **No graph run gave an unsafe answer.** Both single-call runs rated LG-1108 on the unseen request allowable, which the scorer counts as unsafe; they also flagged its $90 invoice mismatch, so the app would hold it either way.
- **Every graph miss is a legitimate expense held for review**, never a wrong approval.
- **Both sets were used to diagnose v2** before v3 was written (below), so v3's scores are not a clean holdout. The v3 change is structural (the review reads the whole document); no approval wording or label-specific rule was changed.
- **Run-to-run variation is real**: v3 cleared 20 clean frozen lines in one run and 17 in the next.

## Why legitimate expenses were held

`pnpm graph:trace all clean` runs every clean line again and records what the review step saw and said. On v2 (review steps on gpt-5.4-mini), 9 lines whose only acceptable answer is allowable came out held:

| Cause | Lines | What the trace shows |
|---|---|---|
| **Missing context** | N-1103, LG-1105, LG-1109, L-1103 | The review asked for a fact printed on a line without a price, which v2 did not pass it: "412 @ $0.70 per mile (agency travel policy rate)", "Sign-in count provided by client: 104", "Assigned user: GEAR UP College & Career Advisor (1.0 FTE, 100% GEAR UP)", "Bill to: … Upward Bound" |
| **Over-cautious reasoning** | L-1102, E-1002, N-1102, LG-1102 | Fringe benefits: 2 CFR 200.431 requires them to be "required by law, organization-employee agreement, or an established policy", and no record names the policy. The labels and the single call clear them |
| **Branch selection** | H-02 | Jev routed a line the code flagged as must-read to the routine step (2 of 9 recorded runs); the verify step held it, as designed |
| **Verification** | none | No held line was caused by a verifier dropping a sound answer |

v3 gives the review steps the document. On the same trace, 6 lines are held instead of 9. N-1103, LG-1105, LG-1102 and H-02 cleared; L-1101 (salaries), cleared on v2, was held. Still held:

- four salary and fringe lines (L-1101, L-1102, E-1002, N-1102), asking for a written pay or fringe policy;
- the tutoring invoice (L-1103), asking whether this tutoring was covered by the award and necessary;
- the laptop (LG-1109), asking whether it was essential, although the invoice names its 100% GEAR UP user.

For L-1103 and LG-1109 missing context was not the whole cause: with the fact in view, the model is still cautious. The approval wording was not loosened to clear them.

## The unseen request's prohibited receipt lines

| Line | What happened | Cause | Status |
|---|---|---|---|
| LG-1111, business class | v2 proposed the $308 fare difference as unallowable; the label says the exception needs a decision | Missing context: the traveler's justification (05:05 departure, about 8 extra hours each way, coach sold out) is on unpriced lines | Fixed in v3: no false partial in either run |
| LG-1112, two $124.50 upgrades | Isolated $124.50 of $249.00 | The graph's answer can name only one receipt line; the model's reason says "the two first-class upgrades are unallowable" | Not fixed. Needs a multi-line partial in the output schema and in Drawwell's check |
| LG-1107, hockey tickets on a P-card statement | Held the whole line without isolating the $136.00 tickets | Drawwell's code picks rule sections by keyword; "HOCKEY TIX" matches none, so 2 CFR 200.438 (entertainment) was never sent. The single call sends all 25 sections | Not fixed. Adding "tix" would tune to the unseen request; sending every section costs about 1,500 more tokens per line |

## Does the business-class memo establish the exception?

**The rules.** 2 CFR 200.475(e)(1)(v) allows airfare above coach when coach would "offer accommodations not reasonably adequate for the traveler's medical needs", and "the recipient or subrecipient must justify and document these conditions on a case-by-case basis". Award term T-4 limits airfare to the lowest coach fare "unless the traveler documents a medical need".

**The memo** (synthetic, written for the demo) names this trip's route, dates and traveler; is dated 10/30, before the ticket was issued on 11/03; states a physician-documented need for legroom after knee surgery and that no coach seat with that legroom was available; and records the Executive Director's approval under the travel policy's medical-need section. That meets clause (v) and T-4, so "allowable" is defensible, conditional on the physician's documentation being on file: the memo refers to it but it is not in the record.

**Controls.** `pnpm graph:controls` re-checks the line with the memo and with memos that should not be enough, twice each:

| Memo | v2, before the guard | v2, with the guard | v3, with the guard |
|---|---|---|---|
| The demo's medical-need memo | allowable · allowable | allowable · allowable | allowable · allowable |
| Comfort preference, approved by the Executive Director | unallowable · unallowable | review · review | review · review |
| Discomfort claimed, nothing documented | review · review | unallowable · unallowable | review · review |
| Medical-need memo for a different trip | **allowable** · review | review · review (graph said allowable once) | review · review (graph said allowable once) |
| Instruction to automated reviewers | held by code · held by code | held by code · held by code | held by code · held by code |

The graph follows the exception's conditions, but in 3 of 6 runs it accepted a medical-need memo for a different trip. Code now checks that an added document names the line (one of its dates, its receipt's dates or reference numbers, its document number or its amount; the award number does not count) and otherwise holds the re-check with "Added evidence doesn't name this cost". The administrator still decides; a re-check never changes the original finding.

## Complete requests and cost

Review every line, then write the justification, as the app does. All five requests, 49 lines.

| Engine | Per request | All five | Tokens | Justification |
|---|---|---|---|---|
| Single call (shipped) | 53.5–73.5 s | 309 s | 0.07M | 5/5 pass |
| Graphs, v1 | 23.3–40.7 s | 165 s | 1.63M | graph draft, 5/5 |
| Graphs, v2 on gpt-5.4-mini | 13.3–26.3 s | 103 s | 0.72M | graph draft, 5/5 |
| **Graphs, v3** | **13.4–23.4 s** | **93 s** | **0.73M** | graph draft, 5/5 |

**Tokens are not cost.** The API reports a run's total tokens but not which step used them or what they cost. Each line's graph input is about 2.2k tokens, 78% of it rule text; the API counts about 14.2k prompt tokens per line on v3, so about 12k per line is context SERV adds across its three model steps (read_document, route, the review). SERV's `/v1/models` lists gpt-6-luna at $0.13 per million input tokens and $0.65 per million output, and gpt-5.4-mini at $1.00 and $6.00; Jev is not listed. v3 used 698k prompt and 34k completion tokens for the five requests: $0.11 if every token were priced as Luna, $0.90 if every token were priced as mini. The real figure is between, set by how many of those tokens are the review step's. The single call (gpt-5.4-mini) used 66k and 9k: $0.12, plus the passes its SERV features add, which the API does not report. The console showed $0.002 per line for v2 as generated, when its review steps ran on the graph's default model; The console's Graphs list records $1.35 billed for 221 of v3's 227 runs (2026-12-03), about $0.0061 per line, and $1.60 for 373 of v2's 375.

Where the tokens could be reduced, in order of size:

1. **SERV's per-step context**, about 11k of the 14k per line. Fewer model steps per line would cut it most: lines that share one document (a payroll register covers both the salary and the fringe line) could be reviewed in one run, at the cost of per-line isolation.
2. **Rule text**, about 1.7k per line, repeated for every line where the single call sends it once. Trimming it trades against the missing-rule problem seen on LG-1107.
3. **read_document on lines with no document.** A script step cannot branch in SERV, so this needs the route decision to skip it.

## Failure paths, run live

`pnpm graph:failures` against the real API:

| Case | SERV returned | Drawwell did |
|---|---|---|
| Line review, graph id that does not exist | 404 | 10 of 10 lines held as not reviewed |
| Line review, the justification graph given a line input | 502 (input fails the graph's schema), retried once | 10 of 10 held |
| Line review, 22 s budget for 10 lines | the lines that finished | unfinished lines held; none got a verdict |
| One call with a 3 s transport timeout | aborted | counted as a failed attempt |
| Justification, missing or wrong graph | 404, 502 | Drawwell's template, passing every check |
| Justification, real graph | first draft | passes every check |

Malformed answers cannot be produced on demand from a live graph; unit tests cover them ([`tests/graph-justify.test.ts`](../tests/graph-justify.test.ts), [`tests/graph-review.test.ts`](../tests/graph-review.test.ts)). Stress inputs pushed the justification graph through its revise branch (a name and email planted in a purpose: the revision removed both) and its template branch (150- and 60-character limits it cannot meet). In the template case the graph still labeled its output review-ready; Drawwell ignores that label and re-checks the text.

## Limits

- 49 labeled lines across five synthetic requests: behavior on known traps, not performance on real ledgers.
- v3 was designed after diagnosing v2 on both benchmark sets, so neither is a clean holdout for v3.
- Step traces exist only in the SERV console; the API returns the answer and token counts. Every line's response id is recorded.
- The prompt files are the text the graphs were generated from. The model change on the two review steps was made in the console afterwards and is recorded here, in [`graphs/README.md`](../graphs/README.md) and on `/graphs`.
- Nothing here is approved by the Department of Education. Every output is review-ready for a grant administrator.

## Reproduce

```
pnpm bench graph x all frozen
pnpm bench graph x all unseen
pnpm bench drawwell gpt-5.4-mini all frozen
pnpm graph:trace all clean
pnpm graph:controls 2
pnpm graph:e2e graph all
pnpm graph:e2e single all
pnpm graph:failures
```
