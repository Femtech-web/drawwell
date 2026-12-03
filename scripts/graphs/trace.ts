// Records everything the line-review graph said about selected benchmark lines, to trace each answer to the step that gave it:
// pnpm graph:trace <frozen|unseen|all> <clean|partials|ROW,ROW...> [tag]
// "clean" is every line labeled allowable; "partials" every line with a labeled partial or a partial proposed in a recorded run.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { lineReviewGraphId, reviewWithGraph } from "../../src/engine/graph-review";
import { loadRequest } from "../lib/fixtures";

type Allow = "allowable" | "needs_review" | "likely_unallowable";
interface RowLabel { expected: Allow; acceptable: Allow[]; partialCents?: number; injection?: boolean; why?: string }
interface RequestLabel { id: string; rows: Record<string, RowLabel> }

const PARTIAL_ROWS = new Set(["LG-1107", "LG-1111", "LG-1112"]);

async function labelSets(set: string) {
  const read = async (file: string) => (JSON.parse(await readFile(file, "utf8")) as { requests: RequestLabel[] }).requests;
  if (set === "frozen") return read("fixtures/benchmark/labels.json");
  if (set === "unseen") return read("fixtures/benchmark/labels-unseen.json");
  return [...(await read("fixtures/benchmark/labels.json")), ...(await read("fixtures/benchmark/labels-unseen.json"))];
}

function pick(which: string, rows: Record<string, RowLabel>) {
  const ids = Object.keys(rows);
  if (which === "clean") return ids.filter((id) => rows[id].expected === "allowable");
  if (which === "partials") return ids.filter((id) => rows[id].partialCents || PARTIAL_ROWS.has(id));
  const wanted = new Set(which.split(","));
  return ids.filter((id) => wanted.has(id));
}

async function main() {
  const set = process.argv[2] ?? "frozen";
  const which = process.argv[3] ?? "clean";
  const tag = process.argv[4] ?? "";
  const graphId = lineReviewGraphId();
  if (!graphId) throw new Error("SERV_GRAPH_LINE_REVIEW_ID is not set");
  const lines = [];
  for (const label of await labelSets(set)) {
    const selected = pick(which, label.rows);
    if (!selected.length) continue;
    const input = await loadRequest(label.id);
    const r = await reviewWithGraph({ ...input, selectedRowIds: selected }, graphId);
    for (const id of selected) {
      const e = r.explanations?.[id];
      const row = input.ledger.find((x) => x.id === id);
      const doc = row?.documentId ? input.documents.find((d) => d.id === row.documentId) : undefined;
      const calls = r.calls.filter((c) => c.rowId === id);
      lines.push({
        request: label.id, id, label: label.rows[id], description: row?.description ?? null, amountCents: row?.amountCents ?? null,
        held: r.findings.filter((f) => f.rowIds[0] === id && f.severity !== "info").map((f) => f.code),
        route: e?.route ?? null, reviewer: e?.reviewer ?? null, flags: e?.flags ?? null, rules: e?.rules.map((c) => c.section) ?? [],
        documentText: doc?.text ?? null, document: e?.document ?? null,
        agent: e?.agent ?? null, graphAllowability: e?.graphAllowability ?? null, finalAllowability: e?.finalAllowability ?? null,
        citations: e?.citations ?? [], partial: e?.partial ?? null, disagreements: e?.disagreements ?? [], error: e?.error ?? null,
        tokens: { prompt: calls.reduce((s, c) => s + (c.promptTokens ?? 0), 0), completion: calls.reduce((s, c) => s + (c.completionTokens ?? 0), 0) },
        responseId: e?.responseId ?? null,
      });
      console.log(`${id.padEnd(8)} ${String(e?.route).padEnd(10)} reviewed ${String(e?.agent?.allowability).padEnd(18)} final ${String(e?.finalAllowability).padEnd(18)} expected ${label.rows[id].expected}`);
    }
  }
  const at = new Date().toISOString();
  await mkdir("docs/results/diagnosis", { recursive: true });
  const file = `docs/results/diagnosis/${at.replace(/[:.]/g, "-")}-trace-${set}-${which.includes(",") ? "rows" : which}${tag ? `-${tag}` : ""}.json`;
  await writeFile(file, JSON.stringify({ at, graphId, set, which, lines }, null, 2) + "\n");
  console.log(`wrote ${file}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
