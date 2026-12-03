// What SERV generated for each graph, copied from the console (step names, kinds, and times from one console run).
export type StepKind = "script" | "agent" | "decision";
export interface GraphStep { name: string; kind: StepKind; ms: number | null; does: string; addedBySERV?: boolean; branch?: string; model?: string }
export interface GraphVersion {
  id: string;
  name: string;
  role: "line-review" | "justify";
  prompt: string;
  steps: GraphStep[];
  consoleRun: { sample: string; steps: number; seconds: number; usd: number } | null;
  verdict: string;
  /** Steps changed in the console after generation; the graph id stays the same, so runs are told apart by time. */
  changes?: { at: string; label: string; what: string }[];
}

export const GRAPH_VERSIONS: GraphVersion[] = [
  {
    id: "gr_82f072a298a234f3",
    name: "Line review v1",
    role: "line-review",
    prompt: "graphs/v1/line-review.prompt.txt",
    consoleRun: { sample: "business-class airfare (L-1108)", steps: 14, seconds: 12.0, usd: 0.003 },
    verdict: "Retired. SERV moved the allowability verdict into a decision step, and the graph answered needs_review on every line.",
    steps: [
      { name: "inventory", kind: "script", ms: 9, does: "Document presence, instruction-like lines, keyword flags, equipment threshold, must-read-rules flag" },
      { name: "read_document", kind: "agent", ms: 2600, does: "Copy the printed total and priced lines from the receipt" },
      { name: "check_document", kind: "script", ms: 29, does: "Keep only quotes found in the document; matches, mismatch or unverified" },
      { name: "route", kind: "decision", ms: 202, does: "routine or read_rules" },
      { name: "quick_review", kind: "agent", ms: null, does: "Ordinary costs (routine branch)", branch: "routine" },
      { name: "rule_review", kind: "agent", ms: 4200, does: "Gathers evidence only: \"without selecting consequential judgments\"", branch: "read_rules" },
      { name: "review_context", kind: "script", ms: 27, does: "Pick the branch that ran", addedBySERV: true },
      { name: "extract_useful_life", kind: "agent", ms: 1100, does: "Useful-life numbers per item", addedBySERV: true },
      { name: "compare_useful_life", kind: "script", ms: 7, does: "Over one year?", addedBySERV: true },
      { name: "compute_review_comparisons", kind: "script", ms: 8, does: "Item cost against the equipment threshold", addedBySERV: true },
      { name: "select_partial", kind: "decision", ms: 215, does: "Which receipt line is unallowable", addedBySERV: true },
      { name: "judge_review", kind: "decision", ms: 189, does: "Category fit and allowability", addedBySERV: true },
      { name: "write_review", kind: "agent", ms: 2100, does: "Write the answer and citations \"without reconsidering those judgments\"", addedBySERV: true },
      { name: "verify", kind: "script", ms: 23, does: "Citation, term and partial checks; downgrades" },
      { name: "assemble", kind: "script", ms: 34, does: "Final answer, authority NONE" },
    ],
  },
  {
    id: "gr_8d692c9a4dd18d9b",
    name: "Line review v2",
    role: "line-review",
    prompt: "graphs/v2/line-review.prompt.txt",
    consoleRun: { sample: "business-class airfare (L-1108)", steps: 7, seconds: 5.8, usd: 0.002 },
    verdict: "Replaced by v3. Generated as written: eight steps, one routing decision, and the review agent makes the whole judgment. As generated, its review steps held every clean line; on gpt-5.4-mini they cleared 39 of 60 clean-line answers.",
    changes: [
      { at: "2026-12-03T13:52:25Z", label: "review steps on gpt-5.4-mini", what: "quick_review and rule_review set to gpt-5.4-mini" },
    ],
    steps: [
      { name: "inventory", kind: "script", ms: 12, does: "Document presence, instruction-like lines, keyword flags, equipment threshold, must-read-rules flag" },
      { name: "read_document", kind: "agent", ms: 2800, does: "Copy the printed total and priced lines from the receipt" },
      { name: "check_document", kind: "script", ms: 22, does: "Keep only quotes found in the document; matches, mismatch or unverified" },
      { name: "route", kind: "decision", ms: 240, does: "routine or read_rules" },
      { name: "quick_review", kind: "agent", ms: null, does: "Ordinary costs: category, allowability, citations. gpt-5.4-mini since the change", branch: "routine" },
      { name: "rule_review", kind: "agent", ms: 2300, does: "Reads the rules and terms: category, allowability, partial line, citations. gpt-5.4-mini since the change", branch: "read_rules" },
      { name: "verify", kind: "script", ms: 24, does: "Citation, term and partial checks; downgrades; route override" },
      { name: "assemble", kind: "script", ms: 41, does: "Final answer, authority NONE" },
    ],
  },
  {
    id: "gr_52544dba11d50336",
    name: "Line review v3",
    role: "line-review",
    prompt: "graphs/line-review.prompt.txt",
    consoleRun: null,
    verdict: "In use. v2 with one change: the review steps also read the document text, with instruction-like lines withheld. Review steps on gpt-5.4-mini. Cleared 46 of 60 clean-line answers with no unsafe answer, chosen by the rule written before its results were read.",
    steps: [
      { name: "inventory", kind: "script", ms: null, does: "Document present, instruction-like lines, keyword flags, equipment threshold; the document with instruction-like lines withheld" },
      { name: "read_document", kind: "agent", ms: null, does: "Copy the printed total and priced lines from the receipt", model: "graph default" },
      { name: "check_document", kind: "script", ms: null, does: "Keep only quotes found in the document; matches, mismatch or unverified" },
      { name: "route", kind: "decision", ms: null, does: "routine or read_rules", model: "Jev" },
      { name: "quick_review", kind: "agent", ms: null, does: "Ordinary costs: reads the document and the checked receipt lines", branch: "routine", model: "gpt-5.4-mini" },
      { name: "rule_review", kind: "agent", ms: null, does: "Reads the rules, award terms and document; a partial only from a checked line", branch: "read_rules", model: "gpt-5.4-mini" },
      { name: "verify", kind: "script", ms: null, does: "Citation, term and partial checks; downgrades; route override" },
      { name: "assemble", kind: "script", ms: null, does: "Final answer, authority NONE" },
    ],
  },
  {
    id: "gr_086d64fcac5…",
    name: "Line review v2, generated again",
    role: "line-review",
    prompt: "graphs/v2/line-review.prompt.txt",
    consoleRun: null,
    verdict: "Not used. The v2 prompt generated again with gpt-5.4-mini as the default model: SERV built 13 steps and moved the verdict back into decision steps, as in v1.",
    steps: [
      { name: "inventory", kind: "script", ms: null, does: "Document presence, instruction-like lines, keyword flags, equipment threshold, must-read-rules flag" },
      { name: "read_document", kind: "agent", ms: null, does: "Copy the printed total and priced lines from the receipt" },
      { name: "check_document", kind: "script", ms: null, does: "Keep only quotes found in the document; matches, mismatch or unverified" },
      { name: "route", kind: "decision", ms: null, does: "routine or read_rules" },
      { name: "quick_review", kind: "agent", ms: null, does: "Gathers evidence and alternatives \"without choosing consequential judgments\"", branch: "routine" },
      { name: "rule_review", kind: "agent", ms: null, does: "Gathers evidence and alternatives \"without choosing consequential judgments\"", branch: "read_rules" },
      { name: "compute_review_facts", kind: "script", ms: null, does: "Script before the two decisions", addedBySERV: true },
      { name: "classify_cost", kind: "decision", ms: null, does: "Classifies the cost", addedBySERV: true },
      { name: "judge_allowability", kind: "decision", ms: null, does: "Judges allowability", addedBySERV: true },
      { name: "write_review", kind: "agent", ms: null, does: "Write the answer and citations after the decisions", addedBySERV: true },
      { name: "verify", kind: "script", ms: null, does: "Citation, term and partial checks; downgrades" },
      { name: "assemble", kind: "script", ms: null, does: "Final answer, authority NONE" },
      { name: "finalize_route", kind: "script", ms: null, does: "Script after assemble", addedBySERV: true },
    ],
  },
  {
    id: "gr_9261ec0d2d37014e",
    name: "Justification",
    role: "justify",
    prompt: "graphs/justification.prompt.txt",
    consoleRun: { sample: "Upward Bound request", steps: 5, seconds: 8.7, usd: 0.001 },
    verdict: "In use. Generated as written; draft, revision and template paths all ran live.",
    steps: [
      { name: "prepare", kind: "script", ms: 9, does: "Total and the exact \"Category $amount\" phrases" },
      { name: "draft", kind: "agent", ms: 8200, does: "Write up to 255 characters", model: "gpt-6-luna" },
      { name: "check_draft", kind: "script", ms: 16, does: "Length, program, every category and amount, no extra categories, dates, no personal data" },
      { name: "route", kind: "decision", ms: 215, does: "accept or revise", model: "Jev" },
      { name: "revise", kind: "agent", ms: null, does: "Fix exactly the failed checks", branch: "revise", model: "gpt-6-luna" },
      { name: "check_revision", kind: "script", ms: null, does: "The same six checks", branch: "revise" },
      { name: "finalize", kind: "script", ms: 23, does: "Draft, else revision, else template; review-ready, not approved" },
    ],
  },
];

export const graphName = (id: string) => GRAPH_VERSIONS.find((g) => g.id === id)?.name ?? id;

/** The graph's name with the console change in effect when a run happened. */
export function graphRunName(id: string, at: string) {
  const g = GRAPH_VERSIONS.find((x) => x.id === id);
  if (!g?.changes?.length) return graphName(id);
  const change = g.changes.filter((c) => Date.parse(at) >= Date.parse(c.at)).at(-1);
  return `${g.name}, ${change ? change.label : "as generated"}`;
}
