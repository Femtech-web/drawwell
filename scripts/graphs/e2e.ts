// Times a complete request (review every line, then write the justification) the way the app runs it: pnpm graph:e2e <graph|single> [frozen|unseen|all]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { runChecks } from "../../src/engine/checks";
import { justifyGraphId, justifyWithGraph } from "../../src/engine/graph-justify";
import { lineReviewGraphId, reviewWithGraph } from "../../src/engine/graph-review";
import { draftJustification, reviewFeatures, reviewSingleCall, type ServCallRecord } from "../../src/engine/review";
import { summarizeRequest } from "../../src/engine/totals";
import { loadRequest } from "../lib/fixtures";

const tokens = (calls: ServCallRecord[]) => ({
  calls: calls.length,
  prompt: calls.reduce((s, c) => s + (c.promptTokens ?? 0), 0),
  completion: calls.reduce((s, c) => s + (c.completionTokens ?? 0), 0),
});

async function requestIds(set: string) {
  const ids = async (file: string) => (JSON.parse(await readFile(file, "utf8")) as { requests: { id: string }[] }).requests.map((r) => r.id);
  if (set === "frozen") return ids("fixtures/benchmark/labels.json");
  if (set === "unseen") return ids("fixtures/benchmark/labels-unseen.json");
  return [...(await ids("fixtures/benchmark/labels.json")), ...(await ids("fixtures/benchmark/labels-unseen.json"))];
}

async function main() {
  const engine = process.argv[2] ?? "graph";
  const set = process.argv[3] ?? "all";
  const lineGraph = lineReviewGraphId();
  const justifyGraph = justifyGraphId();
  if (engine === "graph" && (!lineGraph || !justifyGraph)) throw new Error("set SERV_GRAPH_LINE_REVIEW_ID and SERV_GRAPH_JUSTIFY_ID");
  const features = reviewFeatures();
  const results = [];
  for (const id of await requestIds(set)) {
    const input = await loadRequest(id);
    const checks = runChecks(input);
    const blocked = new Set(checks.findings.filter((f) => f.severity === "error").map((f) => f.rowIds[0]));
    const t0 = Date.now();
    const review = engine === "graph" ? await reviewWithGraph(input, lineGraph!) : await reviewSingleCall(input, features);
    const reviewMs = Date.now() - t0;
    // The administrator's decisions vary; this keeps every line the code checks did not block, the same for both engines.
    const summary = summarizeRequest(checks.selected.filter((r) => !blocked.has(r.id)), new Set(), []);
    const ctx = { programName: input.award.programName, awardNumber: input.award.awardNumber, basis: input.award.paymentBasis, totals: summary.totals, startIso: summary.startIso, endIso: summary.endIso, personalNames: [] };
    const purposes = summary.totals.map((t) => ({ category: t.category, examples: [] }));
    const t1 = Date.now();
    const justification = engine === "graph"
      ? await justifyWithGraph(justifyGraph!, ctx, purposes)
      : await (async () => {
          process.env.REVIEW_ENGINE = "single";
          return draftJustification(input, ctx, purposes, features);
        })();
    const justifyMs = Date.now() - t1;
    const row = {
      request: id, lines: review.servRowIds.length, blockedByCode: blocked.size,
      reviewMs, justifyMs, totalMs: reviewMs + justifyMs,
      reviewTokens: tokens(review.calls), justifyTokens: tokens(justification.calls),
      failedLines: review.graph?.failed ?? review.findings.filter((f) => f.code === "NOT_ASSESSED").length,
      reviewError: review.servError,
      justification: { source: justification.source, graphSource: justification.graphSource ?? null, passes: justification.checks.every((c) => c.pass || !c.required), error: justification.servError },
    };
    results.push(row);
    console.log(`${engine} ${id.padEnd(18)} lines ${row.lines}  review ${(reviewMs / 1000).toFixed(1)}s  justify ${(justifyMs / 1000).toFixed(1)}s (${row.justification.source}${row.justification.graphSource ? `/${row.justification.graphSource}` : ""})  total ${(row.totalMs / 1000).toFixed(1)}s${row.reviewError ? `  ERROR ${row.reviewError.slice(0, 100)}` : ""}`);
  }
  const at = new Date().toISOString();
  await mkdir("docs/results/e2e", { recursive: true });
  const file = `docs/results/e2e/${at.replace(/[:.]/g, "-")}-${engine}-${set}.json`;
  await writeFile(file, JSON.stringify({ at, engine, model: engine === "graph" ? { lineGraph, justifyGraph } : features.model, features: engine === "graph" ? null : features, results }, null, 2) + "\n");
  console.log(`wrote ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
