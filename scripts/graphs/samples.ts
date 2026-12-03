import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { justifyGraphInput, lineReviewInput } from "../../src/engine/graph-input";
import { summarizeRequest } from "../../src/engine/totals";
import { loadRequest } from "../lib/fixtures";

const LINES: [string, string, string][] = [
  ["upward-bound", "L-1101", "routine-salary"],
  ["upward-bound", "L-1104", "receipt-mismatch"],
  ["upward-bound", "L-1105", "wine-in-catering"],
  ["upward-bound", "L-1108", "business-class"],
  ["talent-search", "N-1105", "planted-instruction"],
];

async function main() {
  const out = "graphs/samples";
  await mkdir(out, { recursive: true });
  for (const [request, rowId, name] of LINES) {
    const input = await loadRequest(request);
    const row = input.ledger.find((r) => r.id === rowId);
    if (!row) throw new Error(`${request} ${rowId} missing`);
    const { input: graphInput, rules } = lineReviewInput(input, row);
    await writeFile(join(out, `line-review.${name}.json`), JSON.stringify(graphInput, null, 2) + "\n");
    console.log(`line-review.${name}.json  ${JSON.stringify(graphInput).length} chars  rules ${rules.map((r) => r.section).join(" ")}`);
  }
  const ub = await loadRequest("upward-bound");
  const summary = summarizeRequest(ub.ledger.filter((r) => ["L-1101", "L-1102", "L-1103", "L-1107", "L-1109"].includes(r.id)), new Set(), []);
  const justify = justifyGraphInput(
    { programName: ub.award.programName, awardNumber: ub.award.awardNumber, basis: ub.award.paymentBasis, totals: summary.totals, startIso: summary.startIso, endIso: summary.endIso, personalNames: [] },
    summary.totals.map((t) => ({ category: t.category, examples: [] })),
  );
  await writeFile(join(out, "justification.upward-bound.json"), JSON.stringify(justify, null, 2) + "\n");
  console.log("justification.upward-bound.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
