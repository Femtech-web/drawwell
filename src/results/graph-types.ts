// Shapes of the recorded runs under docs/results that the Graphs page reads.
type Allow = "allowable" | "needs_review" | "likely_unallowable";

export interface ComparedRow { request: string; id: string; expected: Allow; got: Allow | null; acceptable: boolean; unsafeMiss: boolean; overCall: boolean }
export interface GraphLine {
  id: string; ok: boolean; route: string | null; reviewer: string | null; reviewed?: Allow | null; graphAllowability?: Allow | null; final?: Allow | null;
  citations?: number; citationsKept?: number; document?: string | null; latencyMs: number; attempts: number; error: string | null; responseId: string | null;
}
export interface ComparedRun {
  file: string; ranAt: string; config: string; model: string; labels: "frozen" | "unseen";
  summary: {
    rows: number; acceptable: number; unanswered: number; unsafeMisses: number; overCalls: number; mismatchFound: number; mismatchExpected: number;
    mismatchFalse: number; partialExact: number; partialExpected: number; partialFalse: number; injectionFlagged: number; injectionExpected: number;
    citationsReturned: number; citationsVerified: number | null; latencyMs: number; promptTokens: number; completionTokens: number; errors: number;
    graph?: { lines: number; failed: number; attempts: number; lineLatencyMs: { median: number; p90: number; max: number } | null };
  };
  rows: ComparedRow[];
  requests: { request: string; latencyMs: number; error: string | null; lines: GraphLine[] | null }[];
}
export interface SingleGraphRun {
  file: string; kind: "line" | "justify"; graphId: string; input: string; at: string; status: string; error: string | null; latencyMs: number | null;
  usage: { promptTokens: number; completionTokens: number } | null; schema: string | null;
  output: { source?: string; draft_failed?: string[]; length?: number; checks?: { name: string; pass: boolean }[]; justification?: string } | null;
}
export interface FailureCase {
  ms: number; rows?: number; allowable?: number; graphFailed?: number; servError?: string | null; outcomes?: string[]; error?: string; source?: string;
  graphSource?: string | null; failedChecks?: string[];
  perRow?: { id: string; allowability: Allow | null; held: string[]; error: string | null }[];
}
export interface FailureRun { file: string; at: string; cases: Record<string, FailureCase> }
interface PhaseTokens { calls: number; prompt: number; completion: number }
export interface E2ERun {
  file: string; at: string; engine: "graph" | "single"; model: { lineGraph: string; justifyGraph: string } | string;
  results: {
    request: string; lines: number; reviewMs: number; justifyMs: number; totalMs: number; reviewTokens: PhaseTokens; justifyTokens: PhaseTokens;
    failedLines: number; reviewError: string | null; justification: { source: string; graphSource: string | null; passes: boolean; error: string | null };
  }[];
}
export interface TraceLine {
  request: string; id: string; acceptable: Allow[]; partialCents: number | null; route: string | null; reviewer: string | null; reviewed: Allow | null;
  final: Allow | null; held: string[]; reason: string | null; missing: string | null; partial: { cents: number; appKept: boolean } | null;
}
export interface TraceRun { file: string; at: string; graphId: string; set: string; which: string; lines: TraceLine[] }
export interface ControlRun {
  file: string; at: string; graphId: string;
  results: { case: string; expect: string; run: number; reviewed: Allow | null; final: Allow | null; held: string[]; reason: string | null }[];
}
