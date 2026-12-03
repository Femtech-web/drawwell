import { z } from "zod";
import { GRAPH_ID_PATTERN, ServError, servGraph } from "@/serv/client";
import { justifyGraphInput } from "./graph-input";
import { parseGraphJson } from "./graph-review";
import { justificationPasses, templateJustification, verifyJustification, type JustificationContext } from "./justification";
import type { JustifyResult, ServCallRecord } from "./review";

export const JustifyGraphOutput = z.object({
  justification: z.string(),
  source: z.enum(["draft", "revision", "template"]),
  length: z.number().int().optional(),
  total_cents: z.number().int(),
  checks: z.array(z.object({ name: z.string(), pass: z.boolean() })).optional().default([]),
  draft_failed: z.array(z.string()).optional().default([]),
  status: z.literal("review_ready"),
  note: z.string().optional(),
});

export function justifyGraphId(): string | null {
  const id = process.env.SERV_GRAPH_JUSTIFY_ID?.trim() ?? "";
  return GRAPH_ID_PATTERN.test(id) ? id : null;
}

/** The graph drafts and checks; Drawwell checks again and falls back to its own template if the two disagree. */
export async function justifyWithGraph(
  graphId: string,
  ctx: JustificationContext,
  purposes: { category: string; examples: string[] }[],
): Promise<JustifyResult> {
  const calls: ServCallRecord[] = [];
  const total = ctx.totals.reduce((s, t) => s + t.cents, 0);
  let error: string | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const call: ServCallRecord = {
      purpose: "justify", modelId: graphId, servedModel: graphId, latencyMs: 0, promptTokens: null, completionTokens: null,
      requestId: null, responseId: null, attempt, outcome: "error",
      features: { multipath: false, kronos: false, promptGuard: false, shadowAgent: false },
    };
    const started = Date.now();
    try {
      const res = await servGraph(graphId, justifyGraphInput(ctx, purposes), 60_000);
      Object.assign(call, {
        latencyMs: res.latencyMs, requestId: res.requestId, responseId: res.responseId,
        promptTokens: res.usage?.promptTokens ?? null, completionTokens: res.usage?.completionTokens ?? null,
      });
      const parsed = res.content.trim() ? JustifyGraphOutput.safeParse(parseGraphJson(res.content)) : null;
      if (!parsed?.success) {
        call.outcome = parsed ? "malformed" : "empty";
        error = parsed ? "The justification graph's answer did not match its output schema." : "The justification graph returned no answer.";
        calls.push(call);
        continue;
      }
      call.outcome = "ok";
      calls.push(call);
      const out = parsed.data;
      const text = out.justification.trim();
      const checks = verifyJustification(text, ctx);
      if (justificationPasses(checks) && out.total_cents === total) {
        return { text, checks, source: "graph", graphSource: out.source, draftFailed: out.draft_failed, attempts: attempt, calls, servError: null };
      }
      error = out.total_cents !== total
        ? `The graph's total (${out.total_cents}) differs from Drawwell's (${total}).`
        : `The graph's justification failed Drawwell's checks: ${checks.filter((c) => !c.pass && c.required).map((c) => c.label).join(", ")}.`;
      break;
    } catch (e) {
      call.latencyMs = Date.now() - started;
      call.error = e instanceof Error ? e.message : String(e);
      calls.push(call);
      error = `The justification graph failed (${call.error}).`;
      if (e instanceof ServError && e.status !== 0 && e.status !== 429 && e.status < 500) break;
    }
  }
  const text = templateJustification(ctx);
  return { text, checks: verifyJustification(text, ctx), source: "template", attempts: calls.length, calls, servError: error };
}
