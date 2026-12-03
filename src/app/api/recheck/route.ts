import { z } from "zod";
import { lineReviewGraphId, recheckLine } from "@/engine/graph-review";
import { clientIp, takeToken } from "@/server/limits";
import { ReviewBodySchema, toReviewInput } from "@/server/input";
import { servConfigured } from "@/serv/client";

export const maxDuration = 180;

const RecheckSchema = ReviewBodySchema.extend({
  rowId: z.string().max(40),
  evidence: z.object({
    kind: z.enum(["term", "corrected-document", "extra-document"]),
    title: z.string().trim().max(120),
    text: z.string().trim().min(10).max(8_000),
  }),
});

export async function POST(req: Request) {
  const parsed = RecheckSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request", issues: parsed.error.issues.slice(0, 5) }, { status: 400 });
  const { input, issues } = toReviewInput(parsed.data);
  if (!input) return Response.json({ error: "The CSV files have problems", csvIssues: issues }, { status: 422 });
  const graphId = lineReviewGraphId();
  if (!servConfigured() || !graphId) return Response.json({ error: "Re-checking needs the line-review graph, which is not configured on this server." }, { status: 503 });
  const limited = takeToken(clientIp(req));
  if (limited) return Response.json({ error: limited }, { status: 429 });
  const result = await recheckLine(input, parsed.data.rowId, parsed.data.evidence, graphId);
  const e = result.explanations?.[parsed.data.rowId];
  console.log(`recheck row=${parsed.data.rowId} kind=${parsed.data.evidence.kind} ok=${e?.ok ?? "blocked"} ${e?.latencyMs ?? 0}ms`);
  return Response.json(result);
}
