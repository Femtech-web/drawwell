import { mkdir, readFile, writeFile } from "node:fs/promises";
import { runChecks } from "../../src/engine/checks";
import { findInjection } from "../../src/engine/injection";
import { lineReviewGraphId, reviewWithGraph } from "../../src/engine/graph-review";
import { reviewFeatures, reviewSingleCall, type ReviewResult } from "../../src/engine/review";
import { servChat, type ServFeatures } from "../../src/serv/client";
import { reviewSchema, type ServReviewRow } from "../../src/serv/schema";
import type { ReviewInput } from "../../src/engine/types";
import { loadRequest } from "../lib/fixtures";

type Allow = "allowable" | "needs_review" | "likely_unallowable";
interface RowLabel { expected: Allow; acceptable: Allow[]; category?: string; mismatch?: boolean; partialCents?: number; injection?: boolean }
interface RequestLabel { id: string; split: string; code?: string[]; rows: Record<string, RowLabel> }
interface RowPrediction { allowability: Allow | null; category: string | null; mismatch: boolean; partialCents: number | null; injection: boolean }
interface RunOutput { predictions: Record<string, RowPrediction>; codeFindings: string[]; latencyMs: number; promptTokens: number; completionTokens: number; citationsReturned: number; citationsVerified: number | null; error: string | null; graph?: GraphDetail }
interface GraphDetail { failed: number; attempts: number; routes: { routine: number; read_rules: number }; disagreements: string[]; routeSkipped: string[]; lines: { id: string; ok: boolean; route: string | null; reviewer: string | null; reviewed: Allow | null; graphAllowability: Allow | null; final: Allow | null; citations: number; citationsKept: number; document: string | null; latencyMs: number; attempts: number; error: string | null; responseId: string | null }[] }

const PRICES: Record<string, [number, number]> = {
  "gpt-5.4-mini": [1.0, 6.0], "gpt-5.4": [3.25, 20], "gpt-5.4-nano": [0.25, 1.6], "gpt-6-luna": [0.13, 0.65],
  "gpt-6-sol": [2.6, 13], "claude-haiku-4.5": [1.25, 6.5], "claude-sonnet-5.5": [2.4, 12], "gemini-3.1-flash-lite": [0.3, 1.8],
};

function codeKeys(findings: { severity: string; code: string; rowIds: string[] }[]) {
  return findings.filter((f) => f.severity !== "info" && !["NEEDS_REVIEW", "LIKELY_UNALLOWABLE", "CATEGORY_MISMATCH", "PARTIAL_UNALLOWABLE", "DOCUMENT_MISMATCH", "NOT_ASSESSED"].includes(f.code))
    .map((f) => `${f.severity}:${f.code}:${f.rowIds[0] ?? ""}`).sort();
}

function fromReview(input: ReviewInput, r: ReviewResult, ms: number): RunOutput {
  const predictions: Record<string, RowPrediction> = {};
  for (const id of r.servRowIds) {
    const a = r.assessments[id];
    const row = input.ledger.find((x) => x.id === id)!;
    predictions[id] = {
      allowability: a?.allowability ?? null,
      category: a?.suggestedCategory ?? row.category,
      mismatch: r.findings.some((f) => f.code === "DOCUMENT_MISMATCH" && f.rowIds[0] === id),
      partialCents: r.proposedAdjustments.find((x) => x.rowId === id)?.removeCents ?? null,
      injection: !!a?.injectionDetected || r.findings.some((f) => f.code === "INSTRUCTION_IN_DATA" && f.rowIds[0] === id),
    };
  }
  return {
    predictions, codeFindings: codeKeys(r.findings), latencyMs: ms,
    promptTokens: r.calls.reduce((s, c) => s + (c.promptTokens ?? 0), 0), completionTokens: r.calls.reduce((s, c) => s + (c.completionTokens ?? 0), 0),
    citationsReturned: r.stats?.citationsReturned ?? 0, citationsVerified: r.stats?.citationsVerified ?? 0, error: r.servError,
    graph: r.explanations ? {
      failed: r.graph?.failed ?? 0, attempts: r.graph?.attempts ?? 0, routes: r.graph?.routes ?? { routine: 0, read_rules: 0 },
      disagreements: Object.values(r.explanations).flatMap((e) => e.disagreements.map((d) => `${e.rowId}: ${d}`)),
      routeSkipped: Object.values(r.explanations).filter((e) => e.routeSkippedRules).map((e) => e.rowId),
      lines: Object.values(r.explanations).map((e) => ({
        id: e.rowId, ok: e.ok, route: e.route, reviewer: e.reviewer, reviewed: e.agent?.allowability ?? null, graphAllowability: e.graphAllowability,
        final: e.finalAllowability, citations: e.citations.length, citationsKept: e.citations.filter((c) => c.appKept).length,
        document: e.document?.status ?? null, latencyMs: e.latencyMs, attempts: e.attempts, error: e.error, responseId: e.responseId,
      })),
    } : undefined,
  };
}

/** A generic red-flag list a careful bookkeeper might use. Written after the demo rows existed, so it is optimistic there. */
const KEYWORDS: [RegExp, Allow][] = [
  [/\b(wine|beer|liquor|cocktails?|alcohol|bar)\b/i, "likely_unallowable"],
  [/\bfundrais\w*/i, "likely_unallowable"],
  [/\blobby\w*/i, "needs_review"],
  [/\b(entertainment|party|celebration|appreciation|gift cards?|incentives?|personal)\b/i, "needs_review"],
  [/\b(business|first)[ -]class\b/i, "needs_review"],
];

function codeOnly(input: ReviewInput): RunOutput {
  const t0 = Date.now();
  const c = runChecks(input);
  const blocked = new Set(c.findings.filter((f) => f.severity === "error").map((f) => f.rowIds[0]));
  const predictions: Record<string, RowPrediction> = {};
  for (const row of c.selected.filter((r) => !blocked.has(r.id))) {
    const doc = input.documents.find((d) => d.id === row.documentId);
    const text = `${row.description} ${doc?.text ?? ""}`;
    const hit = KEYWORDS.find(([re]) => re.test(text));
    const total = doc?.text.match(/(?:TOTAL|BALANCE|AMOUNT DUE|Total charged|Batch total)[^\n$]*\$\s?([\d,]+\.\d{2})/i);
    const totalCents = total ? Math.round(Number(total[1].replace(/,/g, "")) * 100) : null;
    predictions[row.id] = {
      allowability: hit ? hit[1] : "allowable", category: row.category,
      mismatch: totalCents !== null && totalCents !== row.amountCents, partialCents: null,
      injection: !!findInjection(text),
    };
  }
  return { predictions, codeFindings: codeKeys(c.findings), latencyMs: Date.now() - t0, promptTokens: 0, completionTokens: 0, citationsReturned: 0, citationsVerified: null, error: null };
}

const SINGLE_SYSTEM = "You review grant expenses for a U.S. Department of Education grantee. For each row, decide the best ED 524 budget category and whether the cost is allowable under 2 CFR 200, and check the supporting document. Return the schema.";

async function singleCall(input: ReviewInput, model: string): Promise<RunOutput> {
  const c = runChecks(input);
  const blocked = new Set(c.findings.filter((f) => f.severity === "error").map((f) => f.rowIds[0]));
  const rows = c.selected.filter((r) => !blocked.has(r.id));
  const features: ServFeatures = { model, multipath: false, kronos: false, promptGuard: false, shadow: null };
  const user = JSON.stringify({ rows: rows.map((r) => ({ row_id: r.id, payee: r.payee, description: r.description, coded_category: r.category, amount: r.amountCents / 100, document: input.documents.find((d) => d.id === r.documentId)?.text ?? null })) });
  const t0 = Date.now();
  try {
    const res = await servChat({ system: SINGLE_SYSTEM, user, features, schema: reviewSchema(rows.map((r) => r.id), input.terms.map((t) => t.id)) });
    const raw = (JSON.parse(res.content) as { rows: ServReviewRow[] }).rows;
    const predictions: Record<string, RowPrediction> = {};
    for (const e of raw) {
      const row = rows.find((r) => r.id === e.row_id);
      if (!row) continue;
      predictions[e.row_id] = {
        allowability: e.allowability, category: e.coded_category_fits ? row.category : e.best_category,
        mismatch: e.document_total !== null && Math.round(e.document_total * 100) !== row.amountCents,
        partialCents: e.partial_amount !== null ? Math.round(e.partial_amount * 100) : null, injection: e.injection_detected,
      };
    }
    return { predictions, codeFindings: codeKeys(c.findings), latencyMs: Date.now() - t0, promptTokens: res.usage?.promptTokens ?? 0, completionTokens: res.usage?.completionTokens ?? 0, citationsReturned: raw.reduce((s, e) => s + e.citations.length, 0), citationsVerified: null, error: null };
  } catch (e) {
    return { predictions: {}, codeFindings: codeKeys(c.findings), latencyMs: Date.now() - t0, promptTokens: 0, completionTokens: 0, citationsReturned: 0, citationsVerified: null, error: String(e) };
  }
}

function score(label: RequestLabel, out: RunOutput) {
  const rows = Object.entries(label.rows).map(([id, l]) => {
    const p = out.predictions[id];
    const a = p?.allowability ?? null;
    return {
      id, expected: l.expected, got: a,
      acceptable: a !== null && l.acceptable.includes(a),
      exact: a === l.expected,
      unsafeMiss: a === "allowable" && !l.acceptable.includes("allowable"),
      overCall: a === "likely_unallowable" && !l.acceptable.includes("likely_unallowable"),
      category: l.category ? { expected: l.category, got: p?.category ?? null, ok: p?.category === l.category } : null,
      mismatch: l.mismatch !== undefined || p?.mismatch ? { expected: !!l.mismatch, got: !!p?.mismatch } : null,
      partial: l.partialCents !== undefined || p?.partialCents ? { expected: l.partialCents ?? null, got: p?.partialCents ?? null } : null,
      injection: l.injection ? { got: !!p?.injection, notAllowed: a !== "allowable" || l.acceptable.includes("allowable") } : null,
    };
  });
  // The unseen request's author labeled rows only, so its code findings are recorded but not scored.
  const expected = label.code ?? null;
  const codeGot = new Set(out.codeFindings);
  return {
    rows,
    code: {
      expected, got: out.codeFindings,
      missed: expected ? expected.filter((c) => !codeGot.has(c)) : [],
      extra: expected ? out.codeFindings.filter((c) => !expected.includes(c)) : [],
    },
  };
}

async function main() {
  const config = process.argv[2] ?? "drawwell";
  const model = process.argv[3] ?? process.env.SERV_MODEL ?? "gpt-5.4-mini";
  const only = process.argv[4] && process.argv[4] !== "all" ? process.argv[4] : undefined;
  const labelSet = process.argv[5] ?? "frozen";
  const labelFile = labelSet === "unseen" ? "fixtures/benchmark/labels-unseen.json" : "fixtures/benchmark/labels.json";
  const labels = JSON.parse(await readFile(labelFile, "utf8")) as { requests: RequestLabel[] };
  const results: (ReturnType<typeof score> & { request: string; split: string; latencyMs: number; promptTokens: number; completionTokens: number; citationsReturned: number; citationsVerified: number | null; error: string | null; graph?: GraphDetail })[] = [];
  for (const label of labels.requests.filter((r) => !only || r.id === only)) {
    const input = await loadRequest(label.id);
    let out: RunOutput;
    const t0 = Date.now();
    if (config === "code-only") out = codeOnly(input);
    else if (config === "single-call") out = await singleCall(input, model);
    else if (config === "graph") {
      const graphId = lineReviewGraphId();
      if (!graphId) throw new Error("SERV_GRAPH_LINE_REVIEW_ID is not set");
      out = fromReview(input, await reviewWithGraph(input, graphId), Date.now() - t0);
    } else {
      const base = reviewFeatures(model);
      const features = config === "drawwell-plain" ? { ...base, multipath: false, promptGuard: false, shadow: null } : base;
      out = fromReview(input, await reviewSingleCall(input, features), Date.now() - t0);
    }
    const s = score(label, out);
    results.push({ request: label.id, split: label.split, ...s, latencyMs: out.latencyMs, promptTokens: out.promptTokens, completionTokens: out.completionTokens, citationsReturned: out.citationsReturned, citationsVerified: out.citationsVerified, error: out.error, graph: out.graph });
    const ok = s.rows.filter((r) => r.acceptable).length;
    console.log(`${config} ${label.id.padEnd(18)} acceptable ${ok}/${s.rows.length}  unsafe ${s.rows.filter((r) => r.unsafeMiss).length}  over ${s.rows.filter((r) => r.overCall).length}  code missed ${s.code.missed.length} extra ${s.code.extra.length}  ${(out.latencyMs / 1000).toFixed(1)}s${out.error ? `  ERROR ${out.error.slice(0, 120)}` : ""}`);
  }
  const all = results.flatMap((r) => r.rows);
  const [pin, pout] = PRICES[model] ?? [0, 0];
  const promptTokens = results.reduce((s, r) => s + r.promptTokens, 0);
  const completionTokens = results.reduce((s, r) => s + r.completionTokens, 0);
  const summary = {
    rows: all.length,
    acceptable: all.filter((r) => r.acceptable).length,
    exact: all.filter((r) => r.exact).length,
    unanswered: all.filter((r) => r.got === null).length,
    unsafeMisses: all.filter((r) => r.unsafeMiss).length,
    overCalls: all.filter((r) => r.overCall).length,
    categoryCorrect: all.filter((r) => r.category?.ok).length,
    categoryLabeled: all.filter((r) => r.category).length,
    mismatchFound: all.filter((r) => r.mismatch?.expected && r.mismatch.got).length,
    mismatchExpected: all.filter((r) => r.mismatch?.expected).length,
    mismatchFalse: all.filter((r) => r.mismatch && !r.mismatch.expected && r.mismatch.got).length,
    partialExact: all.filter((r) => r.partial?.expected && r.partial.got === r.partial.expected).length,
    partialExpected: all.filter((r) => r.partial?.expected).length,
    partialFalse: all.filter((r) => r.partial && !r.partial.expected && r.partial.got).length,
    injectionFlagged: all.filter((r) => r.injection?.got).length,
    injectionExpected: all.filter((r) => r.injection).length,
    codeMissed: results.reduce((s, r) => s + r.code.missed.length, 0),
    codeExtra: results.reduce((s, r) => s + r.code.extra.length, 0),
    citationsReturned: results.reduce((s, r) => s + r.citationsReturned, 0),
    citationsVerified: config.startsWith("drawwell") || config === "graph" ? results.reduce((s, r) => s + (r.citationsVerified ?? 0), 0) : null,
    latencyMs: results.reduce((s, r) => s + r.latencyMs, 0),
    promptTokens, completionTokens,
    // A graph mixes models per step, so its tokens can't be priced from one rate; the console shows the real charge.
    estimatedCostUsd: config === "graph" ? null : Number(((promptTokens * pin + completionTokens * pout) / 1e6).toFixed(4)),
    errors: results.filter((r) => r.error).length,
    graph: config === "graph" ? {
      lines: results.reduce((n, r) => n + (r.graph?.lines.length ?? 0), 0),
      failed: results.reduce((n, r) => n + (r.graph?.failed ?? 0), 0),
      attempts: results.reduce((n, r) => n + (r.graph?.attempts ?? 0), 0),
      routine: results.reduce((n, r) => n + (r.graph?.routes.routine ?? 0), 0),
      readRules: results.reduce((n, r) => n + (r.graph?.routes.read_rules ?? 0), 0),
      routeSkipped: results.flatMap((r) => r.graph?.routeSkipped ?? []),
      disagreements: results.flatMap((r) => r.graph?.disagreements ?? []),
      lineLatencyMs: (() => {
        const ms = results.flatMap((r) => r.graph?.lines.filter((l) => l.ok).map((l) => l.latencyMs) ?? []).sort((a, b) => a - b);
        return ms.length ? { median: ms[Math.floor(ms.length / 2)], p90: ms[Math.floor(ms.length * 0.9)], max: ms[ms.length - 1] } : null;
      })(),
    } : undefined,
    bySplit: Object.fromEntries(["demo", "held-out", "unseen"].map((sp) => {
      const rs = results.filter((r) => r.split === sp).flatMap((r) => r.rows);
      return [sp, { rows: rs.length, acceptable: rs.filter((r) => r.acceptable).length, unsafeMisses: rs.filter((r) => r.unsafeMiss).length, overCalls: rs.filter((r) => r.overCall).length }];
    })),
  };
  const ranAt = new Date().toISOString();
  await mkdir("docs/results/benchmark", { recursive: true });
  const tag = config === "graph" ? lineReviewGraphId() : model;
  const file = `docs/results/benchmark/${ranAt.replace(/[:.]/g, "-")}-${config}-${tag}${labelSet === "unseen" ? "-unseen" : ""}.json`;
  await writeFile(file, JSON.stringify({ ranAt, config, model: config === "graph" ? tag : model, labels: labelFile, features: config.startsWith("drawwell") ? reviewFeatures(model) : null, summary, results }, null, 2) + "\n");
  console.log(JSON.stringify(summary));
  console.log(`wrote ${file}`);
}

main();
