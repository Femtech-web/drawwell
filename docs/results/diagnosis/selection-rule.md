# How the line-review graph is chosen

Written on 2026-12-03 before any v3 benchmark result was read. The candidates are Line review v2 (`gr_8d692c9a4dd18d9b`, review steps on gpt-5.4-mini) and Line review v3 (`gr_52544dba11d50336`, the same plus the document text for the review steps). Labels, scorer and code checks are the frozen ones.

In order:

1. **No unsafe answer.** A candidate with any unsafe miss in any frozen or unseen run, or whose memo controls let an approval through to Drawwell's final answer for a memo that should not be enough, is out.
2. **Fewer legitimate expenses held.** Clean lines cleared, summed over both frozen runs and both unseen runs.
3. **Fewer mistakes on prohibited costs.** Unallowable lines called plus unallowable receipt lines isolated, minus false partials.
4. Citations kept, then complete-request time, then cost.

A later rule decides only when every earlier rule ties. Differences of one line in one run are within run-to-run variation and count as a tie.

The unseen request was used to diagnose v2 before v3 was written, so v3's unseen result is reported with that caveat and does not by itself decide the choice.
