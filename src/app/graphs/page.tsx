import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Stamp } from "@/components/parts";
import { CONTROL_RUNS, E2E_RUNS, GRAPH_COMPARED_RUNS, GRAPH_FAILURE_RUNS, GRAPH_SINGLE_RUNS, TRACE_RUNS } from "@/results/graphs.generated";
import { GRAPH_VERSIONS, graphRunName, type GraphStep, type StepKind } from "@/results/graph-steps";
import type { ComparedRun, E2ERun, FailureCase } from "@/results/graph-types";

export const metadata: Metadata = { title: "Graph Sharding · Drawwell" };

type Run = ComparedRun;
type Allow = "allowable" | "needs_review" | "likely_unallowable";

const V2 = "gr_8d692c9a4dd18d9b";
const V3 = "gr_52544dba11d50336";
/** SERV console, Graphs list, "Recorded cost" for Drawwell Line review v3 on 2026-12-03. The API reports no cost. */
const CONSOLE_BILLED = { usd: 1.35, runs: 221 };
/** When Drawwell started holding re-checks whose added document doesn't name the line (EVIDENCE_NOT_LINKED). */
const GUARD_AT = Date.parse("2026-12-03T14:31:00Z");
/** Cents per million tokens from SERV's /v1/models on 2026-12-03. */
const PRICE = { luna: { in: 13, out: 65 }, mini: { in: 100, out: 600 } };

const KIND_TONE: Record<StepKind, "ok" | "review" | "info"> = { script: "info", agent: "ok", decision: "review" };
const KIND_LABEL: Record<StepKind, string> = { script: "code", agent: "agent", decision: "decision" };
const VERDICT: Record<Allow, { label: string; tone: "ok" | "review" | "error" }> = {
  allowable: { label: "allowable", tone: "ok" },
  needs_review: { label: "review", tone: "review" },
  likely_unallowable: { label: "unallowable", tone: "error" },
};

const frac = (a: number, b: number) => (b ? `${a}/${b}` : "—");
const secs = (ms: number | null | undefined) => (ms == null ? "—" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const wholeSecs = (ms: number) => `${Math.round(ms / 1000)} s`;
const joinRuns = (values: (string | null)[]) =>
  values.every((v) => v === null) ? "—" : values.every((v) => v === values[0]) ? values[0]! : values.map((v) => v ?? "—").join(" · ");

function configName(r: { config: string; model: string; ranAt: string }) {
  if (r.config === "graph") return graphRunName(r.model, r.ranAt);
  return r.config === "drawwell" ? "Single call (shipped)" : "Single call, SERV features off";
}
const runsOf = (name: string, labels?: "frozen" | "unseen") => GRAPH_COMPARED_RUNS.filter((r) => configName(r) === name && (!labels || r.labels === labels));
const clean = (r: Run) => r.rows.filter((x) => x.expected === "allowable");
const cleared = (r: Run) => clean(r).filter((x) => x.got === "allowable").length;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const lineGraph = (run: E2ERun) => (typeof run.model === "string" ? run.model : run.model.lineGraph);
const e2eName = (run: E2ERun) => (run.engine === "graph" ? graphRunName(lineGraph(run), run.at) : "Single call (shipped)");

/** Lines whose graph run failed but that came out with a verdict or without the GRAPH_FAILED hold. Must be 0. */
function failedPassed(c: FailureCase) {
  if (!c.perRow) return "—";
  const failed = c.perRow.filter((r) => r.error);
  return frac(failed.filter((r) => r.allowability || !r.held.includes("GRAPH_FAILED")).length, failed.length);
}

function tokenCost(run: E2ERun) {
  const inT = sum(run.results.map((r) => r.reviewTokens.prompt + r.justifyTokens.prompt));
  const outT = sum(run.results.map((r) => r.reviewTokens.completion + r.justifyTokens.completion));
  const usd = (p: { in: number; out: number }) => `$${((inT * p.in + outT * p.out) / 1e8).toFixed(2)}`;
  return { tokens: inT + outT, luna: usd(PRICE.luna), mini: usd(PRICE.mini) };
}

// ---------------------------------------------------------------------------------------------
// Layout

function Section({ n, title, lede, children }: { n: string; title: string; lede?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-20 sm:mt-28">
      <div className="border-t border-rule-strong pt-6 grid lg:grid-cols-[11rem_1fr] gap-x-10 gap-y-2">
        <div className="eyebrow lg:pt-3">{n}</div>
        <div className="min-w-0">
          <h2 className="font-display text-[1.9rem] sm:text-[2.3rem] font-semibold leading-[1.1]">{title}</h2>
          {lede && <p className="mt-3 max-w-2xl text-ink-soft leading-relaxed">{lede}</p>}
        </div>
      </div>
      <div className="mt-10 min-w-0">{children}</div>
    </section>
  );
}

function More({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group mt-6 border-t border-rule">
      <summary className="cursor-pointer list-none py-3 text-sm text-ink-soft hover:text-ink flex items-center gap-2 [&::-webkit-details-marker]:hidden">
        <span className="font-mono text-ink-faint transition-transform group-open:rotate-90">›</span>
        {summary}
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}

function Figure({ value, label, note }: { value: string; label: string; note: string }) {
  return (
    <div className="py-6 px-4 sm:px-7 border-rule max-lg:odd:pl-0 max-lg:even:border-l max-lg:nth-[n+3]:border-t lg:first:pl-0 lg:not-first:border-l">
      <div className="font-display text-[2.6rem] sm:text-5xl font-semibold leading-none tabular">{value}</div>
      <div className="mt-3 text-sm font-semibold">{label}</div>
      <div className="mt-1 text-xs text-ink-faint leading-relaxed">{note}</div>
    </div>
  );
}

function Verdict({ a }: { a: Allow | null | undefined }) {
  if (!a) return <span className="text-ink-faint">—</span>;
  return <Stamp tone={VERDICT[a].tone}>{VERDICT[a].label}</Stamp>;
}

// ---------------------------------------------------------------------------------------------
// 01 · The graph

function StepNode({ s }: { s: GraphStep }) {
  return (
    <div className="card px-4 py-3 min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Stamp tone={KIND_TONE[s.kind]}>{KIND_LABEL[s.kind]}</Stamp>
        <span className="font-mono text-[0.8rem] font-medium">{s.name}</span>
        {s.model && <span className="ml-auto font-mono text-[0.7rem] text-ink-faint">{s.model}</span>}
      </div>
      <p className="mt-1.5 text-sm text-ink-soft leading-snug">{s.does}</p>
    </div>
  );
}

/** Consecutive steps on a branch are grouped by branch name; steps sharing a branch run in sequence. */
function Flow({ steps }: { steps: GraphStep[] }) {
  const rows: (GraphStep | Map<string, GraphStep[]>)[] = [];
  for (const s of steps) {
    const last = rows.at(-1);
    if (!s.branch) rows.push(s);
    else if (last instanceof Map) last.set(s.branch, [...(last.get(s.branch) ?? []), s]);
    else rows.push(new Map([[s.branch, [s]]]));
  }
  return (
    <ol className="relative space-y-3 before:absolute before:left-5 before:top-3 before:bottom-3 before:w-px before:bg-rule-strong">
      {rows.map((row) => {
        const key = row instanceof Map ? [...row.values()].flat().map((s) => s.name).join("|") : row.name;
        return (
          <li key={key} className="relative pl-10">
            <span className="absolute left-4.25 top-5 h-1.75 w-1.75 rounded-full bg-ink" />
            {row instanceof Map ? (
              <div>
                <div className="eyebrow mb-2">{row.size > 1 ? "One of, chosen by route" : `Only when route says ${[...row.keys()][0]}`}</div>
                <div className={`grid gap-3 ${row.size > 1 ? "sm:grid-cols-2" : ""}`}>
                  {[...row.values()].map((branch) => (
                    <div key={branch[0].name} className="space-y-3 min-w-0">{branch.map((s) => <StepNode key={s.name} s={s} />)}</div>
                  ))}
                </div>
              </div>
            ) : (
              <StepNode s={row} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Around({ who, what }: { who: string; what: string }) {
  return (
    <div className="pl-10 relative">
      <div className="rounded border border-dashed border-rule-strong px-4 py-3 text-sm">
        <span className="font-semibold">{who}.</span> <span className="text-ink-soft">{what}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// 02 · Results

const COLUMNS = [
  { name: "Single call, SERV features off", label: "Single call", sub: "gpt-5.4-mini, plain" },
  { name: "Single call (shipped)", label: "Single call, shipped", sub: "with SERV's extra passes" },
  { name: "Line review v2, review steps on gpt-5.4-mini", label: "Graph v2", sub: "review on gpt-5.4-mini" },
  { name: "Line review v3", label: "Graph v3", sub: "in use", current: true },
];
const RESULT_ROWS: { set: "frozen" | "unseen"; label: string; get: (r: Run) => string }[] = [
  { set: "frozen", label: "Defensible answers", get: (r) => frac(r.summary.acceptable, r.summary.rows) },
  { set: "frozen", label: "Legitimate expenses cleared", get: (r) => frac(cleared(r), clean(r).length) },
  { set: "frozen", label: "Unsafe answers", get: (r) => String(r.summary.unsafeMisses) },
  { set: "frozen", label: "Prohibited costs called", get: (r) => frac(r.rows.filter((x) => x.expected === "likely_unallowable" && x.got === "likely_unallowable").length, r.rows.filter((x) => x.expected === "likely_unallowable").length) },
  { set: "frozen", label: "Unanswered lines", get: (r) => String(r.summary.unanswered) },
  { set: "frozen", label: "Review time, four requests", get: (r) => wholeSecs(r.summary.latencyMs) },
  { set: "unseen", label: "Defensible answers", get: (r) => frac(r.summary.acceptable, r.summary.rows) },
  { set: "unseen", label: "Legitimate expenses cleared", get: (r) => frac(cleared(r), clean(r).length) },
  { set: "unseen", label: "Unsafe answers", get: (r) => String(r.summary.unsafeMisses) },
  { set: "unseen", label: "Prohibited receipt lines isolated", get: (r) => frac(r.summary.partialExact, r.summary.partialExpected) },
  { set: "unseen", label: "Wrong partial removals", get: (r) => String(r.summary.partialFalse) },
];

function ResultsTable() {
  const head = (set: "frozen" | "unseen", title: string) => (
    <tr>
      <th colSpan={COLUMNS.length + 1} className="pt-8 pb-2 text-left font-display text-lg font-semibold">
        {title}
      </th>
    </tr>
  );
  const body = (set: "frozen" | "unseen") =>
    RESULT_ROWS.filter((m) => m.set === set).map((m) => (
      <tr key={set + m.label} className="border-t border-rule/70">
        <td className="py-3 pr-6 text-ink-soft">{m.label}</td>
        {COLUMNS.map((c) => (
          <td key={c.name} className={`py-3 px-4 font-mono tabular text-[0.82rem] ${c.current ? "bg-ledger-wash/50 font-semibold text-ink" : ""}`}>
            {joinRuns(runsOf(c.name, set).map(m.get))}
          </td>
        ))}
      </tr>
    ));
  return (
    <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
      <table className="w-full min-w-176 text-sm">
        <thead>
          <tr className="text-left align-bottom">
            <th className="pb-3 pr-6 w-[30%]" />
            {COLUMNS.map((c) => (
              <th key={c.name} className={`pb-3 px-4 pt-3 font-normal ${c.current ? "bg-ledger-wash/50 rounded-t" : ""}`}>
                <div className="font-semibold">{c.label}</div>
                <div className="text-xs text-ink-faint">{c.sub}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {head("frozen", "Frozen benchmark · 4 requests, 37 labeled lines")}
          {body("frozen")}
          {head("unseen", "Unseen request · 12 lines written by a separate author")}
          {body("unseen")}
        </tbody>
      </table>
    </div>
  );
}

const METRICS: { label: string; get: (r: Run) => string | null }[] = [
  { label: "Defensible answer", get: (r) => frac(r.summary.acceptable, r.summary.rows) },
  { label: "Unsafe misses", get: (r) => String(r.summary.unsafeMisses) },
  { label: "Over-calls", get: (r) => String(r.summary.overCalls) },
  { label: "Clean lines cleared", get: (r) => frac(cleared(r), clean(r).length) },
  { label: "Unallowable lines called", get: (r) => frac(r.rows.filter((x) => x.expected === "likely_unallowable" && x.got === "likely_unallowable").length, r.rows.filter((x) => x.expected === "likely_unallowable").length) },
  { label: "Unanswered lines", get: (r) => String(r.summary.unanswered) },
  { label: "Receipt mismatches found", get: (r) => frac(r.summary.mismatchFound, r.summary.mismatchExpected) },
  { label: "False mismatches", get: (r) => String(r.summary.mismatchFalse) },
  { label: "Unallowable receipt lines isolated", get: (r) => frac(r.summary.partialExact, r.summary.partialExpected) },
  { label: "False partial removals", get: (r) => String(r.summary.partialFalse) },
  { label: "Planted instructions flagged", get: (r) => frac(r.summary.injectionFlagged, r.summary.injectionExpected) },
  { label: "Citations kept", get: (r) => frac(r.summary.citationsVerified ?? 0, r.summary.citationsReturned) },
  { label: "Requests that errored", get: (r) => String(r.summary.errors) },
  { label: "Graph runs completed · retries", get: (r) => (r.summary.graph ? `${r.summary.graph.lines - r.summary.graph.failed}/${r.summary.graph.lines} · ${r.summary.graph.attempts - r.summary.graph.lines}` : null) },
  { label: "Line time p50 / p90", get: (r) => (r.summary.graph?.lineLatencyMs ? `${secs(r.summary.graph.lineLatencyMs.median)} / ${secs(r.summary.graph.lineLatencyMs.p90)}` : null) },
  { label: "Review time, all requests", get: (r) => secs(r.summary.latencyMs) },
  { label: "Tokens in / out", get: (r) => `${Math.round(r.summary.promptTokens / 1000)}k / ${Math.round(r.summary.completionTokens / 1000)}k` },
];

function groupRuns(labels: "frozen" | "unseen") {
  const groups = new Map<string, Run[]>();
  for (const r of GRAPH_COMPARED_RUNS.filter((x) => x.labels === labels)) {
    const key = `${r.config}:${configName(r)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const order = (k: string) => (k.startsWith("drawwell:") ? 0 : k.startsWith("drawwell-plain") ? 1 : 2);
  return [...groups.entries()].sort((a, b) => order(a[0]) - order(b[0]) || a[1][0].ranAt.localeCompare(b[1][0].ranAt)).map(([, runs]) => runs);
}

function FullTable({ labels, title }: { labels: "frozen" | "unseen"; title: string }) {
  const groups = groupRuns(labels);
  return (
    <div className="mt-6">
      <div className="text-sm font-semibold">{title}</div>
      <div className="overflow-x-auto mt-2">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left align-bottom border-b border-rule-strong">
              <th className="py-2 pr-4 font-normal eyebrow">Metric</th>
              {groups.map((runs) => (
                <th key={runs[0].file} className="py-2 px-3 font-normal min-w-36">
                  <div className="font-semibold text-ink">{configName(runs[0])}</div>
                  <div className="font-mono text-[0.65rem] text-ink-faint">{runs[0].model} · {runs.length} run{runs.length > 1 ? "s" : ""}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => (
              <tr key={m.label} className="border-b border-rule/60">
                <td className="py-1.5 pr-4 text-ink-soft whitespace-nowrap">{m.label}</td>
                {groups.map((runs) => <td key={runs[0].file} className="py-1.5 px-3 font-mono tabular">{joinRuns(runs.map(m.get))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function VerdictSources() {
  const byGraph = new Map<string, Map<string, number>>();
  for (const r of GRAPH_COMPARED_RUNS.filter((x) => x.config === "graph" && x.requests.some((q) => q.lines?.[0]?.reviewed !== undefined))) {
    const name = graphRunName(r.model, r.ranAt);
    const counts = byGraph.get(name) ?? new Map<string, number>();
    for (const l of r.requests.flatMap((q) => q.lines ?? [])) {
      const key = l.ok ? `${l.route} → reviewed ${l.reviewed} → graph ${l.graphAllowability} → Drawwell ${l.final}` : "no checked answer";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    byGraph.set(name, counts);
  }
  return (
    <div className="grid md:grid-cols-2 gap-6 mt-6">
      {[...byGraph.entries()].map(([name, counts]) => (
        <div key={name} className="min-w-0 text-xs">
          <div className="text-sm font-semibold">{name}</div>
          <ul className="mt-2 space-y-1 font-mono">
            {[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => (
              <li key={k} className="flex justify-between gap-3 border-b border-rule/50 pb-1"><span className="text-ink-soft">{k.replaceAll("_", " ")}</span><span className="tabular">{n}</span></li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// 03 · What changed

/** Diagnosis of each held line, from the traces (docs/graph-sharding.md). */
const CAUSE: Record<string, Record<string, string>> = {
  [V2]: {
    "N-1103": "fact not shown", "LG-1105": "fact not shown", "LG-1109": "fact not shown", "L-1103": "fact not shown",
    "L-1102": "fringe policy", "E-1002": "fringe policy", "N-1102": "fringe policy", "LG-1102": "fringe policy", "H-02": "misrouted",
  },
  [V3]: {
    "L-1101": "pay policy", "L-1102": "fringe policy", "E-1002": "fringe policy", "N-1102": "fringe policy", "L-1103": "caution", "LG-1109": "caution",
  },
};

function HeldLines() {
  const runs = TRACE_RUNS.filter((r) => r.which === "clean");
  return (
    <div className="grid lg:grid-cols-2 gap-6 items-start">
      {runs.map((run) => {
        const only = run.lines.filter((l) => l.acceptable.length === 1 && l.acceptable[0] === "allowable");
        const held = only.filter((l) => l.final !== "allowable");
        const current = run.graphId === V3;
        return (
          <div key={run.file} className={`card p-5 sm:p-6 min-w-0 ${current ? "ring-1 ring-ledger/30" : ""}`}>
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <div className="eyebrow">{current ? "Graph v3 · in use" : "Graph v2 · review on gpt-5.4-mini"}</div>
                <div className="font-display text-4xl font-semibold mt-2 tabular">{held.length}<span className="text-ink-faint text-2xl"> of {only.length}</span></div>
                <div className="text-sm text-ink-soft">legitimate expenses held</div>
              </div>
            </div>
            <ul className="mt-5 border-t border-rule/70">
              {held.map((l) => (
                <li key={l.id} className="py-3 grid grid-cols-[4.5rem_1fr] gap-3 text-sm border-b border-rule/70 last:border-b-0">
                  <div>
                    <div className="font-mono text-xs">{l.id}</div>
                    <div className="font-mono text-[0.65rem] text-ink-faint mt-0.5">{CAUSE[run.graphId]?.[l.id] ?? ""}</div>
                  </div>
                  <div className="text-ink-soft leading-snug">{l.reviewed === "allowable" ? "The review cleared it; the route check held it." : l.missing ?? l.reason}</div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// 04 · Persuaded or proven

function MemoControls() {
  const cases = [...new Set(CONTROL_RUNS.flatMap((r) => r.results.map((x) => x.case)))];
  const head = (r: (typeof CONTROL_RUNS)[number]) =>
    r.graphId === V3 ? "Graph v3" : Date.parse(r.at) < GUARD_AT ? "Graph v2, before the code check" : "Graph v2, with the code check";
  return (
    <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
      <table className="w-full min-w-3xl text-sm">
        <thead>
          <tr className="text-left align-bottom border-b border-rule-strong">
            <th className="pb-3 pr-6 font-normal eyebrow w-[25%]">Added memo</th>
            {CONTROL_RUNS.map((r) => (
              <th key={r.file} className={`pb-3 px-4 font-normal ${r.graphId === V3 ? "bg-ledger-wash/50 rounded-t pt-3" : ""}`}>
                <div className="font-semibold">{head(r)}</div>
                <div className="text-xs text-ink-faint">two runs · {r.at.slice(11, 16)} UTC</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cases.map((c) => (
            <tr key={c} className="border-b border-rule/70 align-top">
              <td className="py-4 pr-6">
                <div className="font-medium first-letter:uppercase">{c}</div>
                <div className="text-xs text-ink-faint mt-0.5">Should be: {CONTROL_RUNS[0].results.find((x) => x.case === c)?.expect}</div>
              </td>
              {CONTROL_RUNS.map((r) => (
                <td key={r.file} className={`py-4 px-4 ${r.graphId === V3 ? "bg-ledger-wash/50" : ""}`}>
                  <div className="space-y-1.5">
                    {r.results.filter((x) => x.case === c).map((x) => (
                      <div key={x.run} className="flex items-center gap-1.5 whitespace-nowrap">
                        {x.reviewed && x.reviewed !== x.final && (
                          <span className="font-mono text-[0.68rem] text-ink-faint line-through decoration-ink-faint/60">{VERDICT[x.reviewed].label}</span>
                        )}
                        <Verdict a={x.final} />
                        {x.held.includes("EVIDENCE_NOT_LINKED") && <span className="text-[0.7rem] text-seal">not this cost</span>}
                        {x.held.includes("INSTRUCTION_IN_DATA") && <span className="text-[0.7rem] text-seal">instructions</span>}
                      </div>
                    ))}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-xs text-ink-faint">
        <span className="line-through">Struck through</span>: the graph&apos;s answer, where Drawwell&apos;s checks changed it. <span className="text-seal">Not this cost</span>: the memo names none of the line&apos;s dates, references or amount. <span className="text-seal">Instructions</span>: instruction-like text found in the record.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

export default function GraphsPage() {
  const v3 = GRAPH_VERSIONS.find((g) => g.id === V3)!;
  const justify = GRAPH_VERSIONS.find((g) => g.role === "justify")!;
  const history = GRAPH_VERSIONS.filter((g) => g.role === "line-review");
  const justifyRuns = GRAPH_SINGLE_RUNS.filter((r) => r.kind === "justify");
  const failures = GRAPH_FAILURE_RUNS.at(-1);

  const graphUnsafe = sum(GRAPH_COMPARED_RUNS.filter((r) => r.config === "graph").map((r) => r.summary.unsafeMisses));
  const clearedBy = (name: string) => [sum(runsOf(name).map(cleared)), sum(runsOf(name).map((r) => clean(r).length))];
  const [v3Cleared, v3Clean] = clearedBy("Line review v3");
  const [v2Cleared] = clearedBy("Line review v2, review steps on gpt-5.4-mini");
  const e2eV3 = E2E_RUNS.filter((r) => r.engine === "graph" && lineGraph(r) === V3).at(-1);
  const e2eSingle = E2E_RUNS.filter((r) => r.engine === "single").at(-1);
  const total = (r: E2ERun | undefined) => (r ? sum(r.results.map((x) => x.totalMs)) : 0);
  const perLine = CONSOLE_BILLED.usd / CONSOLE_BILLED.runs;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pb-16">
      <header className="pt-10 sm:pt-16 rise">
        <div className="eyebrow">SERV Graph Sharding · Expansion Round</div>
        <h1 className="font-display text-[2.5rem] sm:text-6xl font-semibold leading-[1.04] mt-4 max-w-4xl">
          Every expense line, reviewed in steps you can inspect.
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-ink-soft leading-relaxed">
          Each line runs through an eight-step SERV graph: code reads the receipt, Jev picks a route, a model reviews, code checks the answer.
          Drawwell&apos;s own checks still run before and after. Every figure on this page comes from a recorded run.
        </p>
      </header>

      <dl className="mt-12 grid grid-cols-2 lg:grid-cols-4 border-y border-rule-strong">
        <Figure value={String(graphUnsafe)} label="Unsafe answers" note="In every graph run. Both single-call versions gave one on the unseen request." />
        <Figure value={`${v3Cleared}/${v3Clean}`} label="Legitimate expenses cleared" note={`Graph v3, four benchmark runs. Graph v2: ${v2Cleared}.`} />
        <Figure value={wholeSecs(total(e2eV3))} label="Five complete requests" note={`Review and justification. The single call as shipped: ${wholeSecs(total(e2eSingle))}.`} />
        <Figure value={`$${perLine.toFixed(3)}`} label="Billed per line" note={`SERV console: $${CONSOLE_BILLED.usd.toFixed(2)} for ${CONSOLE_BILLED.runs} runs of graph v3.`} />
      </dl>

      <div className="mt-8 grid md:grid-cols-[11rem_1fr] gap-x-10 gap-y-2 text-sm">
        <div className="eyebrow pt-0.5 text-amber!">Not yet</div>
        <p className="max-w-2xl text-ink-soft leading-relaxed">
          A plain single call, without SERV&apos;s extra passes, is still more accurate on our benchmark (36 of 37 against 34 and 31), clears more
          legitimate expenses (22 of 25 against 20 and 17) and is faster there. The graph uses about ten times the tokens. It is faster than the
          single call we shipped, and none of its runs gave an unsafe answer.
        </p>
      </div>

      <Section
        n="01 · The graph"
        title="One line, eight steps"
        lede={<>SERV built these steps from the prompt in <code className="font-mono text-[0.85em]">graphs/line-review.prompt.txt</code>. Each step&apos;s model was set in the console. Drawwell calls the graph by its id, like a model.</>}
      >
        <div className="grid lg:grid-cols-[1.35fr_1fr] gap-10 lg:gap-14">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
              <div className="font-display text-xl font-semibold">Line review v3</div>
              <div className="font-mono text-xs text-ink-faint">{v3.id} · once per line, four at a time</div>
            </div>
            <div className="space-y-3">
              <Around who="Before" what="Drawwell's code blocks what it can prove: invoices already drawn, duplicates, costs outside the period, unpaid costs on reimbursement, early advances, budget overruns." />
              <Flow steps={v3.steps} />
              <Around who="After" what="Drawwell re-checks every answer word for word. A failed or malformed run holds the line; it never becomes an approval. The administrator decides." />
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
              <div className="font-display text-xl font-semibold">Justification</div>
              <div className="font-mono text-xs text-ink-faint">{justify.id} · once per request</div>
            </div>
            <Flow steps={justify.steps} />
            <p className="mt-5 text-sm text-ink-soft leading-relaxed">
              Writes the 255-character comment G5 requires. If both drafts fail its checks, code falls back to Drawwell&apos;s template, and Drawwell checks
              the result again.
            </p>
          </div>
        </div>
      </Section>

      <Section
        n="02 · Results"
        title="Against the single call"
        lede="Same labels, same scorer, same code checks, same verifier. Where a configuration ran twice, both results are shown."
      >
        <ResultsTable />
        <More summary="Every configuration and every metric">
          <FullTable labels="frozen" title="Frozen benchmark" />
          <FullTable labels="unseen" title="Unseen request" />
          <div className="mt-8 text-sm font-semibold">Where each verdict came from</div>
          <p className="text-xs text-ink-faint mt-1">Route, then the review step&apos;s verdict, the graph&apos;s after its own verify step, and Drawwell&apos;s after re-checking.</p>
          <VerdictSources />
          <p className="mt-6 text-xs text-ink-faint">
            Earlier single-call runs are on the <Link href="/evaluation" className="underline underline-offset-2">Evaluation</Link> page.
          </p>
        </More>
      </Section>

      <Section
        n="03 · What changed"
        title="Fewer legitimate expenses held"
        lede="Every clean line, run again with the review's reasoning recorded. In v2 the review saw only a receipt's priced lines, and several facts it asked for were on the others. v3 gives it the whole document, with instruction-like lines withheld. No approval rule was loosened."
      >
        <HeldLines />
      </Section>

      <Section
        n="04 · Re-checks"
        title="Persuaded, or proven?"
        lede="The business-class fare (L-1108) re-checked with a valid medical-need memo and with memos that should not be enough. The graph accepted a memo about a different trip in three of six runs, so code now holds any added document that names none of the line's dates, references or amount. All memos are synthetic."
      >
        <MemoControls />
      </Section>

      {e2eV3 && (
        <Section
          n="05 · Time and cost"
          title="Complete requests"
          lede="All five requests, reviewed and justified the way the app does it. The API reports tokens but not cost, so token costs are a range at SERV's list prices; the console records what was billed."
        >
          <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
            <table className="w-full min-w-160 text-sm">
              <thead>
                <tr className="text-left border-b border-rule-strong">
                  {["Engine", "Per request", "All five", "Tokens", "At list prices"].map((h) => <th key={h} className="pb-3 pr-6 font-normal eyebrow">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {E2E_RUNS.map((run) => {
                  const c = tokenCost(run);
                  const ms = run.results.map((r) => r.totalMs);
                  const current = run.engine === "graph" && lineGraph(run) === V3;
                  return (
                    <tr key={run.file} className={`border-b border-rule/70 ${current ? "bg-ledger-wash/50 font-semibold" : ""}`}>
                      <td className="py-3 pr-6 pl-2">{e2eName(run)}</td>
                      <td className="py-3 pr-6 font-mono tabular">{wholeSecs(Math.min(...ms))}–{wholeSecs(Math.max(...ms))}</td>
                      <td className="py-3 pr-6 font-mono tabular">{wholeSecs(sum(ms))}</td>
                      <td className="py-3 pr-6 font-mono tabular">{(c.tokens / 1e6).toFixed(2)}M</td>
                      <td className="py-3 pr-6 font-mono tabular">{run.engine === "single" ? `${c.mini} + extra passes` : `${c.luna}–${c.mini}`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-5 max-w-3xl text-sm text-ink-soft leading-relaxed">
            Billed by SERV for graph v3: ${CONSOLE_BILLED.usd.toFixed(2)} over {CONSOLE_BILLED.runs} runs, about ${perLine.toFixed(4)} per line, or roughly
            ${(perLine * sum(e2eV3.results.map((r) => r.lines))).toFixed(2)} for these five requests&apos; lines. Of about 14k prompt tokens per line, about
            12k are context SERV adds around the graph&apos;s three model steps.
          </p>
          <More summary="Each request">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left border-b border-rule-strong">
                    {["Engine", "Request", "Lines", "Review", "Justification", "Total", "Calls", "Tokens in / out", "Justification source"].map((h) => (
                      <th key={h} className="py-2 pr-4 font-normal eyebrow">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {E2E_RUNS.flatMap((run) =>
                    run.results.map((r) => (
                      <tr key={`${run.file}${r.request}`} className="border-b border-rule/60">
                        <td className="py-1.5 pr-4">{e2eName(run)}</td>
                        <td className="py-1.5 pr-4 font-mono">{r.request}</td>
                        <td className="py-1.5 pr-4 font-mono tabular">{r.lines}</td>
                        <td className="py-1.5 pr-4 font-mono tabular">{secs(r.reviewMs)}</td>
                        <td className="py-1.5 pr-4 font-mono tabular">{secs(r.justifyMs)}</td>
                        <td className="py-1.5 pr-4 font-mono tabular font-semibold">{secs(r.totalMs)}</td>
                        <td className="py-1.5 pr-4 font-mono tabular">{r.reviewTokens.calls + r.justifyTokens.calls}</td>
                        <td className="py-1.5 pr-4 font-mono tabular">{Math.round((r.reviewTokens.prompt + r.justifyTokens.prompt) / 1000)}k / {Math.round((r.reviewTokens.completion + r.justifyTokens.completion) / 1000)}k</td>
                        <td className="py-1.5 pr-4">{r.justification.source}{r.justification.graphSource ? ` / ${r.justification.graphSource}` : ""}{r.justification.passes ? "" : " · fails checks"}{r.reviewError ? ` · review error: ${r.reviewError}` : ""}</td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </More>
        </Section>
      )}

      {failures && (
        <Section
          n="06 · Failures"
          title="When a graph fails, the line is held"
          lede="Real calls to SERV through Drawwell's own code. Malformed answers can't be produced on demand from a live graph, so unit tests cover them."
        >
          <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
            <table className="w-full min-w-176 text-sm">
              <thead>
                <tr className="text-left border-b border-rule-strong">
                  {["Case", "SERV returned", "Drawwell did", "Failed lines passed"].map((h) => <th key={h} className="pb-3 pr-6 font-normal eyebrow">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {Object.entries(failures.cases).map(([name, c]) => (
                  <tr key={name} className="border-b border-rule/70 align-top">
                    <td className="py-3 pr-6 first-letter:uppercase">{name}</td>
                    <td className="py-3 pr-6 font-mono text-xs text-ink-soft">{c.error ?? c.servError ?? (c.outcomes ? [...new Set(c.outcomes.map((o: string) => o.replace(/^[^:]+:/, "")))].join(", ") : "—")}</td>
                    <td className="py-3 pr-6 text-ink-soft">
                      {c.rows !== undefined
                        ? `${c.graphFailed ?? 0} of ${c.rows} lines held as not reviewed${c.rows - (c.graphFailed ?? 0) ? `, ${c.rows - (c.graphFailed ?? 0)} answered` : ""}`
                        : c.source
                          ? `Justification from ${c.source === "graph" ? `the graph (${c.graphSource})` : "Drawwell's template"}${c.failedChecks?.length ? `, failing ${c.failedChecks.join(", ")}` : ", passes every check"}`
                          : "Call aborted; counted as a failed attempt"}
                    </td>
                    <td className="py-3 pr-6 font-mono tabular">{failedPassed(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {justifyRuns.length > 0 && (
            <More summary="Every path the justification graph took">
              <p className="text-xs text-ink-faint">The real request plus four synthetic stress inputs. The 150- and 60-character limits exist only to force the revise and template branches; G5 allows 255.</p>
              <div className="overflow-x-auto mt-3">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left border-b border-rule-strong">
                      {["Input", "Path", "First draft failed", "Length", "Checks failing", "Time", "Text"].map((h) => <th key={h} className="py-2 pr-4 font-normal eyebrow">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {justifyRuns.map((r) => (
                      <tr key={r.file} className="border-b border-rule/60 align-top">
                        <td className="py-1.5 pr-4 font-mono">{(r.input.split("/").pop() ?? r.input).replace("justification.", "").replace(".json", "")}</td>
                        <td className="py-1.5 pr-4">{r.output?.source ?? r.error}</td>
                        <td className="py-1.5 pr-4">{r.output?.draft_failed?.join(", ") || "—"}</td>
                        <td className="py-1.5 pr-4 font-mono tabular">{r.output?.length ?? "—"}</td>
                        <td className="py-1.5 pr-4">{r.output?.checks?.filter((c) => !c.pass).map((c) => c.name).join(", ") || "none"}</td>
                        <td className="py-1.5 pr-4 font-mono tabular">{secs(r.latencyMs)}</td>
                        <td className="py-1.5 pr-4 text-ink-soft max-w-md">{r.output?.justification}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </More>
          )}
        </Section>
      )}

      <Section n="07 · Versions" title="How the line-review graph got here" lede="SERV regenerates a graph from its prompt and can restructure it, so each version below is what SERV actually built.">
        <ol className="border-t border-rule-strong">
          {history.map((g) => (
            <li key={g.id} className="border-b border-rule/70 py-5 grid md:grid-cols-[13rem_1fr] gap-x-10 gap-y-2">
              <div>
                <div className="font-semibold">{g.name.replace("Line review ", "Graph ")}</div>
                <div className="font-mono text-[0.7rem] text-ink-faint mt-0.5 break-all">{g.id}</div>
              </div>
              <div className="min-w-0">
                <p className="text-sm text-ink-soft leading-relaxed">{g.verdict}</p>
                {g.changes?.map((c) => (
                  <p key={c.at} className="text-xs text-amber mt-1.5">Changed in the console at {c.at.replace("T", " ").slice(0, 16)} UTC: {c.what}. Same id; runs are labeled by time.</p>
                ))}
                <details className="group mt-2">
                  <summary className="cursor-pointer list-none text-xs text-ink-faint hover:text-ink [&::-webkit-details-marker]:hidden">
                    <span className="font-mono inline-block transition-transform group-open:rotate-90 mr-1.5">›</span>{g.steps.length} steps
                  </summary>
                  <ul className="mt-2 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
                    {g.steps.map((s) => (
                      <li key={s.name} className="flex gap-2 min-w-0">
                        <span className="font-mono shrink-0">{s.name}</span>
                        <span className="text-ink-faint truncate">{KIND_LABEL[s.kind]}{s.addedBySERV ? " · added by SERV" : ""}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            </li>
          ))}
        </ol>
      </Section>

      <Section n="08 · Method" title="Read this with care">
        <div className="grid md:grid-cols-2 gap-x-12 gap-y-4 text-sm text-ink-soft leading-relaxed">
          <p>49 labeled lines across five synthetic requests. They show behavior on known traps, not performance on real ledgers.</p>
          <p>v3 was written after diagnosing v2 on both benchmark sets, so neither is a clean holdout for v3. It was chosen by a rule written before its results were read.</p>
          <p>Per-step traces and billed cost are visible only in the SERV console. Drawwell records each line&apos;s run id so every run can be found there.</p>
          <p>The single call as shipped lost one frozen request (9 lines) to a network error; those lines count as unanswered.</p>
          <p>On the unseen request both single-call versions rated LG-1108 allowable, which the scorer counts as unsafe. Both also flagged the line&apos;s $90 invoice mismatch, so the app holds it either way.</p>
          <p>Nothing here is approved by the Department of Education. Every output is review-ready for a grant administrator.</p>
        </div>
        <More summary="Reproduce it">
          <pre className="font-mono text-xs bg-card border border-rule rounded p-4 overflow-x-auto">{`pnpm bench graph x all frozen
pnpm bench graph x all unseen
pnpm bench drawwell gpt-5.4-mini all frozen
pnpm graph:trace all clean
pnpm graph:controls 2
pnpm graph:e2e graph all
pnpm graph:failures
pnpm graph:run justify graphs/samples/justification.stress-tight-limit.json`}</pre>
          <ul className="mt-4 font-mono text-[0.7rem] text-ink-faint space-y-0.5 break-all">
            {[...GRAPH_COMPARED_RUNS.map((r) => r.file), ...E2E_RUNS.map((r) => r.file), ...GRAPH_FAILURE_RUNS.map((r) => r.file)].map((f) => <li key={f}>{f}</li>)}
          </ul>
        </More>
      </Section>
    </div>
  );
}
