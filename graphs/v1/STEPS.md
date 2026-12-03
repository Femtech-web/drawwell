# Line review v1: what SERV generated

Graph `gr_82f072a298a234f3`, generated on 2026-12-03 from [`line-review.prompt.txt`](line-review.prompt.txt) (8 steps asked for). SERV built 15 steps; a run executes 14 (one of the two review branches is skipped). Timings are from the console run on the business-class sample (L-1108): 14 steps, 12.0 s, $0.003.

| # | Step | Kind | Time | What SERV's step description says |
|---|---|---|---|---|
| 1 | inventory | script | 9 ms | document presence, injection lines, keyword labels, equipment threshold, must-read predicate |
| 2 | read_document | agent | 2.6 s | copy printed totals and up to 20 priced lines |
| 3 | check_document | script | 29 ms | validate quotes, document status, difference |
| 4 | route | decision | 202 ms | read_rules or routine |
| 5 | rule_review (or quick_review) | agent | 4.2 s | "Prepare category, rule, term, exception, missing-fact, partial-candidate and individual item-cost evidence **without selecting consequential judgments**" |
| 6 | review_context | script | 27 ms | pick the branch that ran |
| 7 | extract_useful_life | agent | 1.1 s | useful-life numbers per item (added by SERV) |
| 8 | compare_useful_life | script | 7 ms | years > 1 or months > 12 (added by SERV) |
| 9 | compute_review_comparisons | script | 8 ms | item cost vs equipment threshold (added by SERV) |
| 10 | select_partial | decision | 215 ms | pick the unallowable kept line, if any (added by SERV) |
| 11 | judge_review | decision | 189 ms | category fit and **allowability** (added by SERV) |
| 12 | write_review | agent | 2.1 s | "write the review object using fixed judgments … without reconsidering those judgments" |
| 13 | verify | script | 23 ms | citation, term and partial checks; downgrades |
| 14 | assemble | script | 34 ms | final answer |

What changed from the prompt: the review agent was split in three. The agent that reads the rules only gathers evidence, the allowability and partial-line choices moved into two decision steps, and a separate agent writes the citations after the verdict is fixed. Three steps were added to compute the equipment useful-life test in code.

Measured result (frozen benchmark, 37 lines, two runs): every line came back `needs_review`, so the graph never cleared a clean line and never called an unallowable one. See [the evidence page](../../docs/graph-sharding.md).
