// Calls one SERV graph on a sample input and records the exchange: pnpm graph:run <line|justify> <input.json> [label]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { justifyGraphId } from "../../src/engine/graph-justify";
import { LineGraphOutput, lineReviewGraphId, parseGraphJson } from "../../src/engine/graph-review";
import { JustifyGraphOutput } from "../../src/engine/graph-justify";
import { servGraph } from "../../src/serv/client";

async function main() {
  const [kind, file, label = file.split("/").pop()!.replace(/\.json$/, "")] = process.argv.slice(2);
  const graphId = kind === "line" ? lineReviewGraphId() : kind === "justify" ? justifyGraphId() : null;
  if (!graphId || !file) throw new Error("usage: graph:run <line|justify> <input.json> [label]; set SERV_GRAPH_LINE_REVIEW_ID / SERV_GRAPH_JUSTIFY_ID");
  const input = JSON.parse(await readFile(file, "utf8"));
  const record: Record<string, unknown> = { graphId, kind, input: file, at: new Date().toISOString() };
  try {
    const res = await servGraph(graphId, input, 180_000);
    let parsed: unknown = null;
    let schema: string = "not checked";
    try {
      parsed = parseGraphJson(res.content);
      const check = (kind === "line" ? LineGraphOutput : JustifyGraphOutput).safeParse(parsed);
      schema = check.success ? "valid" : check.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      schema = `not JSON: ${(e as Error).message}`;
    }
    Object.assign(record, { status: res.status, responseId: res.responseId, requestId: res.requestId, latencyMs: res.latencyMs, usage: res.usage, schema, output: parsed ?? res.content });
    console.log(`${label}: ${res.status} in ${res.latencyMs} ms, tokens ${res.usage?.promptTokens}/${res.usage?.completionTokens}, schema ${schema}`);
    console.log(JSON.stringify(parsed ?? res.content, null, 2).slice(0, 4000));
  } catch (e) {
    Object.assign(record, { error: (e as Error).message, body: (e as { body?: string }).body });
    console.error(`${label}: FAILED ${(e as Error).message} ${(e as { body?: string }).body ?? ""}`);
    process.exitCode = 1;
  }
  const dir = "docs/results/graphs";
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${kind}-${label}.json`), JSON.stringify(record, null, 2) + "\n");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
