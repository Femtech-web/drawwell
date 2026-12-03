// Drives the failure paths against the live SERV API through Drawwell's own code and records what happened: pnpm graph:failures
import { mkdir, writeFile } from "node:fs/promises";
import { justifyGraphId, justifyWithGraph } from "../../src/engine/graph-justify";
import { lineReviewInput } from "../../src/engine/graph-input";
import { lineReviewGraphId, reviewWithGraph } from "../../src/engine/graph-review";
import type { ReviewResult } from "../../src/engine/review";
import { summarizeRequest } from "../../src/engine/totals";
import { servGraph } from "../../src/serv/client";
import { loadRequest } from "../lib/fixtures";

const MISSING = "gr_doesnotexist000000";

function lineSummary(r: ReviewResult) {
  const rows = r.servRowIds.map((id) => ({
    id,
    allowability: r.assessments[id]?.allowability ?? null,
    held: r.findings.filter((f) => f.rowIds[0] === id && f.severity !== "info").map((f) => f.code),
    error: r.explanations?.[id]?.error ?? null,
  }));
  return {
    rows: rows.length,
    allowable: rows.filter((x) => x.allowability === "allowable").length,
    graphFailed: rows.filter((x) => x.held.includes("GRAPH_FAILED")).length,
    unheldWithoutAnswer: rows.filter((x) => !x.allowability && !x.held.length).map((x) => x.id),
    servError: r.servError,
    outcomes: r.calls.map((c) => `${c.rowId}:${c.outcome}${c.error ? ` (${c.error.slice(0, 160)})` : ""}`),
    perRow: rows,
  };
}

async function main() {
  const lineGraph = lineReviewGraphId();
  const justifyGraph = justifyGraphId();
  if (!lineGraph || !justifyGraph) throw new Error("set SERV_GRAPH_LINE_REVIEW_ID and SERV_GRAPH_JUSTIFY_ID");
  const ub = await loadRequest("upward-bound");
  const cases: Record<string, unknown> = {};
  const run = async (name: string, fn: () => Promise<unknown>) => {
    const t0 = Date.now();
    try {
      const out = (await fn()) as object;
      cases[name] = { ms: Date.now() - t0, ...out };
    } catch (e) {
      cases[name] = { ms: Date.now() - t0, threw: (e as Error).message };
    }
    console.log(name, JSON.stringify(cases[name]).slice(0, 400));
  };

  await run("line: graph id that does not exist", async () => lineSummary(await reviewWithGraph(ub, MISSING)));
  await run("line: wrong graph (justification graph gets a line input)", async () => lineSummary(await reviewWithGraph(ub, justifyGraph)));
  await run("line: review time budget runs out (22 s for 10 lines)", async () => lineSummary(await reviewWithGraph(ub, lineGraph, { budgetMs: 22_000 })));
  await run("transport: 3 s timeout on one graph call", async () => {
    const t0 = Date.now();
    try {
      const res = await servGraph(lineGraph, lineReviewInput(ub, ub.ledger[0]).input, 3_000);
      return { unexpected: res.status };
    } catch (e) {
      return { error: (e as Error).message, status: (e as { status?: number }).status ?? null, afterMs: Date.now() - t0 };
    }
  });

  const summary = summarizeRequest(ub.ledger.filter((r) => ["L-1101", "L-1102", "L-1103", "L-1107", "L-1109"].includes(r.id)), new Set(), []);
  const ctx = { programName: ub.award.programName, awardNumber: ub.award.awardNumber, basis: ub.award.paymentBasis, totals: summary.totals, startIso: summary.startIso, endIso: summary.endIso, personalNames: [] };
  const purposes = summary.totals.map((t) => ({ category: t.category, examples: [] }));
  const justify = async (graphId: string) => {
    const r = await justifyWithGraph(graphId, ctx, purposes);
    return { source: r.source, graphSource: r.graphSource ?? null, servError: r.servError, text: r.text, outcomes: r.calls.map((c) => `${c.outcome}${c.error ? ` (${c.error.slice(0, 160)})` : ""}`), failedChecks: r.checks.filter((c) => !c.pass && c.required).map((c) => c.id) };
  };
  await run("justify: graph id that does not exist", () => justify(MISSING));
  await run("justify: wrong graph (line-review graph gets a justification input)", () => justify(lineGraph));
  await run("justify: the real graph", () => justify(justifyGraph));

  const at = new Date().toISOString();
  await mkdir("docs/results/graphs", { recursive: true });
  const file = `docs/results/graphs/${at.replace(/[:.]/g, "-")}-failure-paths.json`;
  await writeFile(file, JSON.stringify({ at, lineGraph, justifyGraph, cases }, null, 2) + "\n");
  console.log(`wrote ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
