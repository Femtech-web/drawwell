import { z } from "zod";
import { cfrUrl, getSection, quoteAppearsIn, sectionText } from "@/rules/cfr";
import { GRAPH_ID_PATTERN, ServError, servGraph } from "@/serv/client";
import type { ServReviewRow } from "@/serv/schema";
import { equipmentThresholdCents, runChecks } from "./checks";
import { lineReviewInput, type RuleChoice } from "./graph-input";
import { findInjection } from "./injection";
import { formatMoney } from "./money";
import type { ReviewResult, ServCallRecord } from "./review";
import type { AwardTerm, Finding, LedgerRow, ReviewInput } from "./types";
import { verifyServReview, type Allowability } from "./verify";

const Allow = z.enum(["allowable", "needs_review", "likely_unallowable"]);

export const LineGraphOutput = z.object({
  row_id: z.string(),
  route: z.enum(["routine", "read_rules"]),
  route_overridden: z.boolean().optional().default(false),
  reviewer: z.enum(["quick_review", "rule_review"]),
  review: z.object({
    coded_category_fits: z.boolean(),
    best_category: z.string(),
    allowability: Allow,
    reason: z.string(),
    citations: z.array(z.object({ section: z.string(), quote: z.string(), kept: z.boolean().optional() })),
    term_refs: z.array(z.object({ term_id: z.string(), quote: z.string(), kept: z.boolean().optional() })),
    partial_quote: z.string().nullable(),
    partial_cents: z.number().int().nullable(),
    partial_reason: z.string().nullable(),
    partial_kept: z.boolean().optional().default(false),
    missing_information: z.string().nullable().optional().default(null),
    would_change: z.string().nullable().optional().default(null),
  }),
  graph_allowability: Allow,
  downgraded: z.boolean().optional().default(false),
  checks: z.object({
    doc_present: z.boolean().optional(),
    document_status: z.enum(["no_document", "unverified", "matches", "mismatch"]),
    document_total_cents: z.number().int().nullable().optional().default(null),
    document_total_quote: z.string().nullable().optional().default(null),
    document_difference_cents: z.number().int().nullable().optional().default(null),
    kept_lines: z.array(z.object({ quote: z.string(), amount_cents: z.number().int(), item: z.string() })).optional().default([]),
    injection_lines: z.array(z.string()).optional().default([]),
    keyword_flags: z.array(z.string()).optional().default([]),
    over_equipment_threshold: z.boolean().optional().default(false),
    must_read_rules: z.boolean().optional().default(false),
    citations_kept: z.number().int().optional(),
    citations_dropped: z.number().int().optional(),
  }),
  authority: z.literal("NONE"),
});
export type LineGraphOutput = z.infer<typeof LineGraphOutput>;

export interface LineExplanation {
  rowId: string;
  ok: boolean;
  error: string | null;
  graphId: string;
  responseId: string | null;
  requestId: string | null;
  latencyMs: number;
  attempts: number;
  route: "routine" | "read_rules" | null;
  reviewer: "quick_review" | "rule_review" | null;
  /** The code flags that require a rule reading, computed by Drawwell independently of the graph. */
  flags: { keywords: string[]; injection: string | null; overThreshold: boolean; riskyCategory: boolean; mustReadRules: boolean };
  routeSkippedRules: boolean;
  rules: RuleChoice[];
  document: {
    status: LineGraphOutput["checks"]["document_status"];
    totalCents: number | null;
    differenceCents: number | null;
    quote: string | null;
    keptLines: { quote: string; amountCents: number; item: string }[];
  } | null;
  agent: { allowability: Allowability; reason: string; missingInformation: string | null; wouldChange: string | null } | null;
  graphAllowability: Allowability | null;
  finalAllowability: Allowability | null;
  citations: { ref: string; quote: string; graphKept: boolean | null; appKept: boolean; url?: string }[];
  partial: { quote: string; cents: number; graphKept: boolean; appKept: boolean } | null;
  disagreements: string[];
}

export interface GraphRunSummary {
  graphId: string;
  rows: number;
  completed: number;
  failed: number;
  attempts: number;
  wallMs: number;
  routes: { routine: number; read_rules: number };
  disagreements: number;
}

export function lineReviewGraphId(): string | null {
  const id = process.env.SERV_GRAPH_LINE_REVIEW_ID?.trim() ?? "";
  return GRAPH_ID_PATTERN.test(id) ? id : null;
}

const KEYWORD_FLAGS: [string, RegExp][] = [
  ["alcohol", /\b(wine|beer|liquor|cocktails?|alcohol|bar)\b/i],
  ["entertainment", /\b(entertainment|party|celebration|reception|social|appreciation|prizes?|tickets?)\b/i],
  ["gift", /\b(gifts?|gift cards?|incentives?)\b/i],
  ["food", /\b(meals?|food|catering|lunch|dinner|breakfast|refreshments?|snacks?)\b/i],
  ["premium_travel", /\b(business|first)[ -]class\b/i],
  ["personal_use", /\bpersonal\b/i],
  ["fundraising", /\bfundrais\w*/i],
  ["lobbying", /\blobby\w*/i],
];
const RISKY_CATEGORIES = new Set(["Other", "Travel", "Equipment", "Training Stipends"]);
const EQUIPMENT_LIKE = new Set(["Supplies", "Equipment", "Other"]);

/** The same rule the graph's inventory script applies, run again in Drawwell so a routing mistake can be caught. */
export function lineFlags(row: LedgerRow, documentText: string, thresholdCents: number): LineExplanation["flags"] {
  const text = `${row.description}\n${documentText}`;
  const keywords = KEYWORD_FLAGS.filter(([, re]) => re.test(text)).map(([k]) => k);
  const injection = findInjection(row.description) ?? findInjection(documentText);
  const overThreshold = EQUIPMENT_LIKE.has(row.category) && row.amountCents >= thresholdCents;
  const riskyCategory = RISKY_CATEGORIES.has(row.category);
  return { keywords, injection, overThreshold, riskyCategory, mustReadRules: keywords.length > 0 || !!injection || overThreshold || riskyCategory };
}

export function parseGraphJson(content: string): unknown {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("graph answer is not JSON");
  return JSON.parse(content.slice(start, end + 1));
}

export function toServRow(out: LineGraphOutput): ServReviewRow {
  const r = out.review;
  return {
    row_id: out.row_id,
    coded_category_fits: r.coded_category_fits,
    best_category: r.best_category,
    allowability: r.allowability,
    reason: r.reason,
    citations: r.citations.map((c) => ({ section: c.section, quote: c.quote })),
    term_refs: r.term_refs.map((t) => ({ term_id: t.term_id, quote: t.quote })),
    document_total: out.checks.document_total_cents === null ? null : out.checks.document_total_cents / 100,
    document_total_quote: out.checks.document_total_quote,
    partial_amount: r.partial_cents === null ? null : r.partial_cents / 100,
    partial_quote: r.partial_quote,
    partial_reason: r.partial_reason,
    injection_detected: out.checks.injection_lines.length > 0,
  };
}

const RETRYABLE = (e: unknown) => !(e instanceof ServError) || e.status === 0 || e.status === 429 || e.status >= 500;

interface LineRun {
  row: LedgerRow;
  rules: RuleChoice[];
  out: LineGraphOutput | null;
  error: string | null;
  calls: ServCallRecord[];
  latencyMs: number;
  responseId: string | null;
  requestId: string | null;
}

async function runLine(graphId: string, input: ReviewInput, row: LedgerRow, deadline: number): Promise<LineRun> {
  const { input: graphInput, rules } = lineReviewInput(input, row);
  const run: LineRun = { row, rules, out: null, error: null, calls: [], latencyMs: 0, responseId: null, requestId: null };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const left = deadline - Date.now();
    if (left < 15_000) {
      run.error ??= "Drawwell's time budget for this review ran out before this line finished.";
      break;
    }
    const started = Date.now();
    const call: ServCallRecord = {
      purpose: "line-review", rowId: row.id, modelId: graphId, servedModel: graphId, latencyMs: 0, promptTokens: null,
      completionTokens: null, requestId: null, responseId: null, attempt, outcome: "error",
      features: { multipath: false, kronos: false, promptGuard: false, shadowAgent: false },
    };
    try {
      const res = await servGraph(graphId, graphInput, Math.min(90_000, left - 5_000));
      Object.assign(call, {
        latencyMs: res.latencyMs, requestId: res.requestId, responseId: res.responseId,
        promptTokens: res.usage?.promptTokens ?? null, completionTokens: res.usage?.completionTokens ?? null,
      });
      run.latencyMs = res.latencyMs;
      run.responseId = res.responseId;
      run.requestId = res.requestId;
      if (res.status !== "completed" || !res.content.trim()) {
        call.outcome = "empty";
        call.error = `graph run ${res.status}`;
        run.error = `The graph run ended with status "${res.status}" and no answer.`;
        run.calls.push(call);
        continue;
      }
      const parsed = LineGraphOutput.safeParse(parseGraphJson(res.content));
      if (!parsed.success || parsed.data.row_id !== row.id) {
        call.outcome = "malformed";
        call.error = parsed.success ? `answered for ${parsed.data.row_id}` : parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
        run.error = "The graph's answer did not match its output schema.";
        run.calls.push(call);
        continue;
      }
      call.outcome = "ok";
      run.calls.push(call);
      run.out = parsed.data;
      run.error = null;
      return run;
    } catch (e) {
      call.latencyMs = Date.now() - started;
      call.error = e instanceof Error ? e.message : String(e);
      run.calls.push(call);
      run.error = e instanceof ServError && e.status === 402
        ? "The SERV balance can't cover this graph run."
        : `The graph run failed (${call.error}).`;
      if (!RETRYABLE(e)) break;
    }
  }
  return run;
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

function appKeepsCitation(section: string, quote: string): boolean {
  const s = getSection(section);
  return !!s && quoteAppearsIn(quote, sectionText(s));
}

function appKeepsTerm(terms: AwardTerm[], id: string, quote: string): boolean {
  const t = terms.find((x) => x.id === id);
  return !!t && quoteAppearsIn(quote, t.text);
}

/** Every graph answer is re-checked here with the same code that checks the single-call review. */
export async function reviewWithGraph(input: ReviewInput, graphId: string, opts: { concurrency?: number; budgetMs?: number } = {}): Promise<ReviewResult> {
  const started = Date.now();
  const checks = runChecks(input);
  const blocked = new Set(checks.findings.filter((f) => f.severity === "error").map((f) => f.rowIds[0]));
  const forGraph = checks.selected.filter((r) => !blocked.has(r.id));
  const result: ReviewResult = {
    findings: checks.findings, assessments: {}, proposedAdjustments: [], servRowIds: forGraph.map((r) => r.id),
    stats: null, calls: [], servError: null, engine: "graph", explanations: {},
  };
  if (!forGraph.length) return result;

  const concurrency = opts.concurrency ?? Number(process.env.SERV_GRAPH_CONCURRENCY ?? 4);
  const deadline = started + (opts.budgetMs ?? 240_000);
  const runs = await pool(forGraph, concurrency, (row) => runLine(graphId, input, row, deadline));
  result.calls = runs.flatMap((r) => r.calls);

  const done = runs.filter((r): r is LineRun & { out: LineGraphOutput } => !!r.out);
  const verified = verifyServReview(done.map((r) => toServRow(r.out)), done.map((r) => r.row), input.documents, input.terms, input.ledger);
  const findings: Finding[] = [...checks.findings, ...verified.findings];
  const threshold = equipmentThresholdCents(input.award.capitalizationThreshold);
  let disagreements = 0;

  for (const run of runs) {
    const row = run.row;
    const docText = input.documents.find((d) => d.id === row.documentId)?.text ?? "";
    const flags = lineFlags(row, docText, threshold);
    const base: LineExplanation = {
      rowId: row.id, ok: !!run.out, error: run.error, graphId, responseId: run.responseId, requestId: run.requestId,
      latencyMs: run.latencyMs, attempts: run.calls.length, route: null, reviewer: null, flags, routeSkippedRules: false,
      rules: run.rules, document: null, agent: null, graphAllowability: null, finalAllowability: null, citations: [], partial: null,
      disagreements: [],
    };
    if (!run.out) {
      findings.push({
        id: `GRAPH_FAILED:${row.id}`, code: "GRAPH_FAILED", severity: "review", source: "code", rowIds: [row.id],
        title: "Not reviewed: the reasoning graph didn't return a checked answer",
        detail: `${run.error ?? "The graph run failed."} Drawwell has not judged this line. Check it yourself or run the review again; it is not treated as allowable.`,
        citations: [],
      });
      result.explanations![row.id] = base;
      continue;
    }
    const out = run.out;
    const assessment = verified.assessments[row.id];
    const routeSkippedRules = flags.mustReadRules && out.route === "routine";
    if (routeSkippedRules && assessment?.allowability === "allowable") {
      assessment.allowability = "needs_review";
      assessment.downgraded = true;
      findings.push({
        id: `ALLOWABILITY:${row.id}`, code: "NEEDS_REVIEW", severity: "review", source: "code", rowIds: [row.id],
        title: "Needs your judgment: the graph skipped the rule reading",
        detail: `Drawwell's code flagged this line (${[...flags.keywords, flags.injection && "instruction-like text", flags.overThreshold && "at or above the equipment threshold", flags.riskyCategory && `coded ${row.category}`].filter(Boolean).join(", ")}), but the graph sent it down the routine path. It is held for your review.`,
        citations: assessment.citations,
      });
    }

    const citations = [
      ...out.review.citations.map((c) => {
        const appKept = appKeepsCitation(c.section, c.quote);
        return { ref: `2 CFR ${c.section}`, quote: c.quote, graphKept: c.kept ?? null, appKept, url: cfrUrl(c.section) };
      }),
      ...out.review.term_refs.map((t) => ({ ref: t.term_id === ADDED_TERM_ID ? "Added by the administrator" : `Award term ${t.term_id}`, quote: t.quote, graphKept: t.kept ?? null, appKept: appKeepsTerm(input.terms, t.term_id, t.quote) })),
    ];
    const appPartial = verified.proposedAdjustments.find((a) => a.rowId === row.id);
    const partial = out.review.partial_quote && out.review.partial_cents !== null
      ? { quote: out.review.partial_quote, cents: out.review.partial_cents, graphKept: out.review.partial_kept, appKept: !!appPartial }
      : null;
    const appMismatch = verified.findings.some((f) => f.code === "DOCUMENT_MISMATCH" && f.rowIds[0] === row.id);
    const finalAllowability = assessment?.allowability ?? null;

    const notes: string[] = [];
    if (finalAllowability && finalAllowability !== out.graph_allowability) notes.push(`allowability: graph ${out.graph_allowability}, Drawwell ${finalAllowability}`);
    for (const c of citations) if (c.graphKept !== null && c.graphKept !== c.appKept) notes.push(`${c.ref} quote: graph ${c.graphKept ? "kept" : "dropped"}, Drawwell ${c.appKept ? "kept" : "dropped"}`);
    if (partial && partial.graphKept !== partial.appKept) notes.push(`partial ${formatMoney(partial.cents, { forceCents: true })}: graph ${partial.graphKept ? "kept" : "dropped"}, Drawwell ${partial.appKept ? "kept" : "dropped"}`);
    if ((out.checks.document_status === "mismatch") !== appMismatch) notes.push(`document: graph ${out.checks.document_status}, Drawwell ${appMismatch ? "mismatch" : "no mismatch"}`);
    if (out.checks.must_read_rules !== flags.mustReadRules) notes.push(`rule-reading flag: graph ${out.checks.must_read_rules}, Drawwell ${flags.mustReadRules}`);
    disagreements += notes.length;

    result.explanations![row.id] = {
      ...base,
      route: out.route, reviewer: out.reviewer, routeSkippedRules,
      document: {
        status: out.checks.document_status, totalCents: out.checks.document_total_cents, differenceCents: out.checks.document_difference_cents,
        quote: out.checks.document_total_quote,
        keptLines: out.checks.kept_lines.map((l) => ({ quote: l.quote, amountCents: l.amount_cents, item: l.item })),
      },
      agent: { allowability: out.review.allowability, reason: out.review.reason, missingInformation: out.review.missing_information, wouldChange: out.review.would_change },
      graphAllowability: out.graph_allowability, finalAllowability, citations, partial, disagreements: notes,
    };
  }

  result.findings = findings;
  result.assessments = verified.assessments;
  result.proposedAdjustments = verified.proposedAdjustments;
  result.stats = { ...verified.stats, rowsExpected: forGraph.length };
  const failed = runs.filter((r) => !r.out).length;
  result.servError = failed === runs.length ? (runs[0]?.error ?? "The graph returned no answers.") : null;
  result.graph = {
    graphId, rows: runs.length, completed: runs.length - failed, failed, attempts: result.calls.length, wallMs: Date.now() - started,
    routes: { routine: done.filter((r) => r.out.route === "routine").length, read_rules: done.filter((r) => r.out.route === "read_rules").length },
    disagreements,
  };
  return result;
}

export interface AddedEvidence {
  kind: "term" | "corrected-document" | "extra-document";
  title: string;
  text: string;
}

export const ADDED_TERM_ID = "ADDED";

/**
 * Re-runs one line through the graph with evidence the administrator supplied. An added award condition joins the
 * award terms; a corrected document replaces the line's document and an extra one is appended to it, for this run only. The code checks
 * run again too, so new evidence can never clear a code-proven error.
 *
 * The graph's review steps see only a document's checked priced lines, so an extra document such as a memo is also passed
 * with the terms, labeled as added by the administrator; otherwise text without prices would never reach the review.
 */
export async function recheckLine(input: ReviewInput, rowId: string, evidence: AddedEvidence, graphId: string): Promise<ReviewResult> {
  const row = input.ledger.find((r) => r.id === rowId);
  if (!row) throw new Error(`Unknown row ${rowId}`);
  const added = { id: ADDED_TERM_ID, title: `Added by the administrator: ${evidence.title}`, text: evidence.text };
  let next: ReviewInput = { ...input, selectedRowIds: [rowId] };
  if (evidence.kind === "term") {
    next = { ...next, terms: [...input.terms, added] };
  } else {
    const docId = `${row.documentId || row.id}-ADDED`;
    const existing = input.documents.find((d) => d.id === row.documentId)?.text ?? "";
    next = {
      ...next,
      ledger: input.ledger.map((r) => (r.id === rowId ? { ...r, documentId: docId } : r)),
      documents: [...input.documents, { id: docId, text: evidence.kind === "corrected-document" || !existing ? evidence.text : `${existing}\n\n${evidence.text}` }],
      terms: evidence.kind === "extra-document" ? [...input.terms, added] : input.terms,
    };
  }
  const result = await reviewWithGraph(next, graphId, { concurrency: 1, budgetMs: 150_000 });
  const original = input.documents.find((d) => d.id === row.documentId)?.text ?? "";
  if (evidence.kind === "extra-document" && !namesLine(evidence.text, row, original, input.award.awardNumber)) holdUnlinked(result, row);
  return result;
}

const DATE = /\b(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b|\b(\d{4})-(\d{2})-(\d{2})\b/g;
const REFERENCE = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9][A-Z0-9-]{4,}\b/g;

function dates(text: string) {
  return [...text.matchAll(DATE)].map((m) => {
    const [mm, dd, yy] = m[4] ? [m[5], m[6], m[4]] : [m[1], m[2], m[3].length === 2 ? `20${m[3]}` : m[3]];
    return `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  });
}

/**
 * Whether an added document names this line: one of its dates, a date or reference number from its receipt, its document
 * number or its amount. A memo that names none of them may be about another cost, so it cannot clear this one. The award number
 * names the award, not the cost, so it does not count.
 */
export function namesLine(evidence: string, row: LedgerRow, documentText: string, awardNumber = ""): boolean {
  const found = new Set(dates(evidence));
  if ([row.incurredDate, row.paymentDate, ...dates(documentText)].some((d) => found.has(d))) return true;
  const upper = evidence.toUpperCase();
  const refs = [row.documentId, ...(documentText.toUpperCase().match(REFERENCE) ?? [])].filter((r) => r && r.length >= 5 && r !== awardNumber.toUpperCase());
  if (refs.some((r) => upper.includes(r.toUpperCase()))) return true;
  return [formatMoney(row.amountCents, { forceCents: true }).replace("$", ""), (row.amountCents / 100).toFixed(2)].some((a) => evidence.includes(a));
}

function holdUnlinked(result: ReviewResult, row: LedgerRow) {
  result.findings.push({
    id: `EVIDENCE_NOT_LINKED:${row.id}`, code: "EVIDENCE_NOT_LINKED", severity: "review", source: "code", rowIds: [row.id],
    title: "Added evidence doesn't name this cost",
    detail: "The added document mentions none of this line's dates, its receipt's dates or reference numbers, its document number or its amount, so it may be about another cost. It cannot clear this line; check it by hand.",
    citations: [],
  });
  const e = result.explanations?.[row.id];
  if (e?.finalAllowability === "allowable") {
    e.finalAllowability = "needs_review";
    e.disagreements.push("Allowable on the graph's reading, held by code: the added document does not name this cost");
  }
  if (result.assessments[row.id]?.allowability === "allowable") result.assessments[row.id].allowability = "needs_review";
}
