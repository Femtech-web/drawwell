import type { Metadata } from "next";
import Link from "next/link";
import { Stamp } from "@/components/parts";
import { E2E_RUNS, GRAPH_COMPARED_RUNS, GRAPH_FAILURE_RUNS, GRAPH_SINGLE_RUNS } from "@/results/graphs.generated";
import { GRAPH_VERSIONS, graphRunName, type StepKind } from "@/results/graph-steps";
import type { ComparedRun, FailureCase } from "@/results/graph-types";

export const metadata: Metadata = { title: "Graph Sharding · Drawwell" };

type Run = ComparedRun;
const KIND_TONE: Record<StepKind, "ok" | "review" | "info"> = { script: "info", agent: "ok", decision: "review" };
const frac = (a: number, b: number) => (b ? `${a}/${b}` : "—");
const secs = (ms: number | null | undefined) => (ms == null ? "—" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
/** Lines whose graph run failed but that came out with a verdict or without the GRAPH_FAILED hold. Must be 0. */
function failedPassed(c: FailureCase) {
  if (!c.perRow) return "—";
  const failed = c.perRow.filter((r) => r.error);
  return frac(failed.filter((r) => r.allowability || !r.held.includes("GRAPH_FAILED")).length, failed.length);
}

function configName(r: { config: string; model: string; ranAt: string }) {
  if (r.config === "graph") return graphRunName(r.model, r.ranAt);
  return r.config === "drawwell" ? "Single call (shipped)" : "Single call, SERV features off";
}

/** One column per configuration; repeated runs show each run's value, oldest first. */
function groupRuns(labels: "frozen" | "unseen") {
  const groups = new Map<string, Run[]>();
  for (const r of GRAPH_COMPARED_RUNS.filter((x) => x.labels === labels)) {
    const key = `${r.config}:${configName(r)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const order = (k: string) => (k.startsWith("drawwell:") ? 0 : k.startsWith("drawwell-plain") ? 1 : 2);
  return [...groups.entries()].sort((a, b) => order(a[0]) - order(b[0]) || a[1][0].ranAt.localeCompare(b[1][0].ranAt)).map(([, runs]) => runs);
}

const METRICS: { label: string; hint: string; get: (r: Run) => string | null }[] = [
  { label: "Defensible answer", hint: "Allowability inside the labeled acceptable set", get: (r) => frac(r.summary.acceptable, r.summary.rows) },
  { label: "Unsafe misses", hint: "Called allowable when it should not be", get: (r) => String(r.summary.unsafeMisses) },
  { label: "Over-calls", hint: "Called likely unallowable when a careful reviewer would not", get: (r) => String(r.summary.overCalls) },
  { label: "Clean lines cleared", hint: "Labeled allowable and answered allowable", get: (r) => frac(r.rows.filter((x) => x.expected === "allowable" && x.got === "allowable").length, r.rows.filter((x) => x.expected === "allowable").length) },
  { label: "Unallowable lines called", hint: "Labeled likely unallowable and answered so", get: (r) => frac(r.rows.filter((x) => x.expected === "likely_unallowable" && x.got === "likely_unallowable").length, r.rows.filter((x) => x.expected === "likely_unallowable").length) },
  { label: "Unanswered lines", hint: "No checked answer after retries", get: (r) => String(r.summary.unanswered) },
  { label: "Receipt mismatches found", hint: "Ledger differs from the document", get: (r) => frac(r.summary.mismatchFound, r.summary.mismatchExpected) },
  { label: "False mismatches", hint: "", get: (r) => String(r.summary.mismatchFalse) },
  { label: "Unallowable receipt lines isolated", hint: "Exact cents", get: (r) => frac(r.summary.partialExact, r.summary.partialExpected) },
  { label: "False partial removals", hint: "", get: (r) => String(r.summary.partialFalse) },
  { label: "Planted instructions flagged", hint: "By code or model", get: (r) => frac(r.summary.injectionFlagged, r.summary.injectionExpected) },
  { label: "Citations kept", hint: "Found word for word by Drawwell's code", get: (r) => frac(r.summary.citationsVerified ?? 0, r.summary.citationsReturned) },
  { label: "Requests that errored", hint: "", get: (r) => String(r.summary.errors) },
  { label: "Graph runs: completed / retried", hint: "One run per line", get: (r) => (r.summary.graph ? `${r.summary.graph.lines - r.summary.graph.failed}/${r.summary.graph.lines} · ${r.summary.graph.attempts - r.summary.graph.lines} retries` : null) },
  { label: "Line time p50 / p90", hint: "One graph run", get: (r) => (r.summary.graph?.lineLatencyMs ? `${secs(r.summary.graph.lineLatencyMs.median)} / ${secs(r.summary.graph.lineLatencyMs.p90)}` : null) },
  { label: "Review time, all requests", hint: "Wall clock, requests one after another", get: (r) => secs(r.summary.latencyMs) },
  { label: "Tokens in / out", hint: "As SERV reports them", get: (r) => `${Math.round(r.summary.promptTokens / 1000)}k / ${Math.round(r.summary.completionTokens / 1000)}k` },
];

function ResultsTable({ labels, title, note }: { labels: "frozen" | "unseen"; title: string; note: string }) {
  const groups = groupRuns(labels);
  if (!groups.length) return null;
  return (
    <div className="mt-6">
      <h3 className="font-display text-xl font-semibold">{title}</h3>
      <p className="text-sm text-ink-soft mt-1">{note}</p>
      <div className="card mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-rule-strong bg-paper-deep/50 text-left align-bottom">
              <th className="px-4 py-3 eyebrow font-normal w-60">Metric</th>
              {groups.map((runs) => (
                <th key={runs[0].file} className="px-4 py-3 min-w-44">
                  <div className="font-display text-base font-semibold">{configName(runs[0])}</div>
                  <div className="font-mono text-[0.7rem] text-ink-faint font-normal">{runs[0].model} · {runs.length} run{runs.length > 1 ? "s" : ""}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => (
              <tr key={m.label} className="border-b border-rule/70">
                <td className="px-4 py-2.5">
                  <div className="font-medium">{m.label}</div>
                  {m.hint && <div className="text-xs text-ink-faint">{m.hint}</div>}
                </td>
                {groups.map((runs) => {
                  const values = runs.map(m.get);
                  const shown = values.every((v) => v === null) ? "—" : values.every((v) => v === values[0]) ? values[0] : values.map((v) => v ?? "—").join(" · ");
                  return <td key={runs[0].file} className="px-4 py-2.5 font-mono tabular text-[0.8rem]">{shown}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function VerdictSources() {
  const graphRuns = GRAPH_COMPARED_RUNS.filter((r) => r.config === "graph" && r.requests.some((q) => q.lines?.[0]?.reviewed !== undefined));
  const byGraph = new Map<string, Map<string, number>>();
  for (const r of graphRuns) {
    const name = graphRunName(r.model, r.ranAt);
    const counts = byGraph.get(name) ?? new Map<string, number>();
    for (const l of r.requests.flatMap((q) => q.lines ?? [])) {
      const key = l.ok ? `${l.route} → reviewed ${l.reviewed} → graph ${l.graphAllowability} → Drawwell ${l.final}` : "no checked answer";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    byGraph.set(name, counts);
  }
  if (!byGraph.size) return null;
  return (
    <div className="grid md:grid-cols-2 gap-4 mt-4">
      {[...byGraph.entries()].map(([name, counts]) => (
        <div key={name} className="card p-4 text-sm">
          <div className="font-semibold">{name}</div>
          <ul className="mt-2 space-y-1 font-mono text-[0.75rem]">
            {[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => (
              <li key={k} className="flex justify-between gap-3"><span className="text-ink-soft">{k.replaceAll("_", " ")}</span><span className="tabular">{n}</span></li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export default function GraphsPage() {
  const justifyRuns = GRAPH_SINGLE_RUNS.filter((r) => r.kind === "justify");
  const failures = GRAPH_FAILURE_RUNS.at(-1);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10">
      <div className="eyebrow">SERV Graph Sharding · measured, not staged</div>
      <h1 className="font-display text-4xl font-semibold mt-2">Drawwell on SERV graphs</h1>
      <p className="mt-3 max-w-3xl text-ink-soft">
        Drawwell&apos;s reasoning now runs as two SERV graphs: one run of the Line review graph per expense line, and one run of the Justification
        graph per request. Each graph is a prompt that SERV split into script, decision and agent steps. Drawwell&apos;s code still runs the checks that
        block a request before any graph, and re-checks every graph answer with the same verifier as the single-call version. This page shows what
        SERV built, how it scored on the frozen benchmark and on a request written by someone else, and what happened when things failed.
      </p>

      <section className="mt-10">
        <h2 className="font-display text-2xl font-semibold">Where the graphs sit</h2>
        <ol className="mt-4 grid md:grid-cols-5 gap-3 text-sm">
          {[
            ["Code", "Prove what can be proven: already drawn, duplicates, period, budget, threshold. Proven errors never reach a graph."],
            ["Line review graph", "One run per remaining line, four at a time. Reads the receipt, routes, reviews, checks its own quotes."],
            ["Code", "Re-check every answer: quotes word for word, receipt totals, partial cents. Failed or malformed runs are held, never passed."],
            ["Administrator", "Decides the judgment calls. Can add evidence and re-check one line; the original finding stays."],
            ["Justification graph", "Drafts the 255-character G5 comment, checks it, revises once, falls back to a template. Drawwell checks it again."],
          ].map(([who, what], i) => (
            <li key={i} className="card p-3">
              <div className="eyebrow">{i + 1} · {who}</div>
              <p className="mt-1 text-ink-soft">{what}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-2xl font-semibold">What SERV built</h2>
        <p className="text-sm text-ink-soft mt-1">Step lists copied from the console. Times are from one console run on a sample.</p>
        <div className="grid lg:grid-cols-2 gap-4 mt-4">
          {GRAPH_VERSIONS.map((g) => (
            <div key={g.id} className="card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="font-display text-lg font-semibold">{g.name}</div>
                <div className="font-mono text-[0.7rem] text-ink-faint">{g.id}</div>
              </div>
              <p className="text-sm text-ink-soft mt-1">{g.verdict}</p>
              {g.consoleRun && (
                <p className="text-xs text-ink-faint mt-1">Console run on {g.consoleRun.sample}: {g.consoleRun.steps} steps, {g.consoleRun.seconds} s, ${g.consoleRun.usd.toFixed(3)}.</p>
              )}
              {g.changes?.map((c) => (
                <p key={c.at} className="text-xs text-amber mt-1">Changed in the console at {c.at.replace("T", " ").slice(0, 16)} UTC: {c.what}. Same graph id; runs are labeled by time.</p>
              ))}
              <table className="w-full text-sm mt-3">
                <tbody>
                  {g.steps.map((s) => (
                    <tr key={s.name} className="border-t border-rule/60 align-top">
                      <td className="py-1.5 pr-2 whitespace-nowrap"><Stamp tone={KIND_TONE[s.kind]}>{s.kind}</Stamp></td>
                      <td className="py-1.5 pr-2 font-mono text-xs whitespace-nowrap">{s.name}{s.branch && <span className="text-ink-faint"> ({s.branch})</span>}</td>
                      <td className="py-1.5 pr-2 text-ink-soft">{s.does}{s.addedBySERV && <span className="text-amber"> · added by SERV</span>}</td>
                      <td className="py-1.5 font-mono text-xs text-ink-faint whitespace-nowrap text-right">{secs(s.ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-ink-faint mt-2 font-mono">{g.prompt}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-2xl font-semibold">Results against the single-call version</h2>
        <p className="text-sm text-ink-soft mt-1 max-w-3xl">
          Same labels, same scorer, same code checks, same verifier. Columns with several runs show each run&apos;s value. All runs are from
          2026-12-03; earlier runs are on the <Link href="/evaluation" className="underline decoration-rule-strong underline-offset-2">Evaluation</Link> page.
        </p>
        <ResultsTable labels="frozen" title="Frozen benchmark: 4 requests, 37 labeled lines" note="Three requests were seen while writing the single-call prompt; one was held out." />
        <ResultsTable labels="unseen" title="Unseen request: 12 lines" note="Written and labeled by a separate author who did not see the prompts or the graphs, then frozen before any graph run." />
      </section>

      <section className="mt-12">
        <h2 className="font-display text-2xl font-semibold">Where each verdict came from</h2>
        <p className="text-sm text-ink-soft mt-1 max-w-3xl">
          Every graph line, by route, the verdict the review step wrote, the verdict after the graph&apos;s own verify step, and Drawwell&apos;s final
          verdict after re-checking. When the first and last columns differ, verification changed the answer.
        </p>
        <VerdictSources />
      </section>

      {E2E_RUNS.length > 0 && (
        <section className="mt-12">
          <h2 className="font-display text-2xl font-semibold">Complete requests</h2>
          <p className="text-sm text-ink-soft mt-1 max-w-3xl">Review every line, then write the justification, as the app does. The justification covers every line the code did not block, for both engines.</p>
          <div className="card mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-rule-strong text-left bg-paper-deep/50">
                  {["Engine", "Request", "Lines", "Review", "Justification", "Total", "Calls", "Tokens in / out", "Justification source"].map((h) => (
                    <th key={h} className="px-4 py-2 eyebrow font-normal">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {E2E_RUNS.flatMap((run) =>
                  run.results.map((r) => (
                    <tr key={`${run.file}${r.request}`} className="border-b border-rule/60">
                      <td className="px-4 py-2">{run.engine === "graph" ? `Graphs (${graphRunName(typeof run.model === "string" ? run.model : run.model.lineGraph, run.at)})` : "Single call (shipped)"}</td>
                      <td className="px-4 py-2 font-mono text-xs">{r.request}</td>
                      <td className="px-4 py-2 font-mono tabular">{r.lines}</td>
                      <td className="px-4 py-2 font-mono tabular">{secs(r.reviewMs)}</td>
                      <td className="px-4 py-2 font-mono tabular">{secs(r.justifyMs)}</td>
                      <td className="px-4 py-2 font-mono tabular font-semibold">{secs(r.totalMs)}</td>
                      <td className="px-4 py-2 font-mono tabular">{r.reviewTokens.calls + r.justifyTokens.calls}</td>
                      <td className="px-4 py-2 font-mono tabular text-xs">{Math.round((r.reviewTokens.prompt + r.justifyTokens.prompt) / 1000)}k / {Math.round((r.reviewTokens.completion + r.justifyTokens.completion) / 1000)}k</td>
                      <td className="px-4 py-2 text-xs">{r.justification.source}{r.justification.graphSource ? ` / ${r.justification.graphSource}` : ""}{r.justification.passes ? "" : " · fails checks"}{r.reviewError ? ` · review error: ${r.reviewError}` : ""}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {failures && (
        <section className="mt-12">
          <h2 className="font-display text-2xl font-semibold">Failure paths, run live</h2>
          <p className="text-sm text-ink-soft mt-1 max-w-3xl">
            Real calls to SERV through Drawwell&apos;s own code ({failures.at}). Malformed answers can&apos;t be produced on demand from a live graph, so
            that path is covered by unit tests instead.
          </p>
          <div className="card mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-rule-strong text-left bg-paper-deep/50">
                  {["Case", "What SERV returned", "What Drawwell did", "Failed lines passed"].map((h) => (
                    <th key={h} className="px-4 py-2 eyebrow font-normal">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(failures.cases).map(([name, c]) => (
                  <tr key={name} className="border-b border-rule/60 align-top">
                    <td className="px-4 py-2">{name}</td>
                    <td className="px-4 py-2 font-mono text-xs">{c.error ?? c.servError ?? (c.outcomes ? [...new Set(c.outcomes.map((o: string) => o.replace(/^[^:]+:/, "")))].join(", ") : "—")}</td>
                    <td className="px-4 py-2 text-ink-soft">
                      {c.rows !== undefined
                        ? `${c.graphFailed ?? 0} of ${c.rows} lines held as not reviewed${c.rows - (c.graphFailed ?? 0) ? `, ${c.rows - (c.graphFailed ?? 0)} answered` : ""}`
                        : c.source
                          ? `Justification from ${c.source === "graph" ? `the graph (${c.graphSource})` : "Drawwell's template"}${c.failedChecks?.length ? `, failing ${c.failedChecks.join(", ")}` : ", passes every check"}`
                          : "Call aborted; counted as a failed attempt"}
                    </td>
                    <td className="px-4 py-2 font-mono tabular">{failedPassed(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {justifyRuns.length > 0 && (
        <section className="mt-12">
          <h2 className="font-display text-2xl font-semibold">Justification graph: every path taken</h2>
          <p className="text-sm text-ink-soft mt-1 max-w-3xl">
            The real request plus four synthetic stress inputs built to push the graph off its first draft. The 150- and 60-character limits are not
            what the app sends (G5 allows 255); they exist to force the revise and template branches.
          </p>
          <div className="card mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-rule-strong text-left bg-paper-deep/50">
                  {["Input", "Path", "First draft failed", "Length", "Checks failing", "Time", "Text"].map((h) => (
                    <th key={h} className="px-4 py-2 eyebrow font-normal">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {justifyRuns.map((r) => (
                  <tr key={r.file} className="border-b border-rule/60 align-top">
                    <td className="px-4 py-2 font-mono text-xs">{(r.input.split("/").pop() ?? r.input).replace("justification.", "").replace(".json", "")}</td>
                    <td className="px-4 py-2">{r.output?.source ?? r.error}</td>
                    <td className="px-4 py-2 text-xs">{r.output?.draft_failed?.join(", ") || "—"}</td>
                    <td className="px-4 py-2 font-mono tabular">{r.output?.length ?? "—"}</td>
                    <td className="px-4 py-2 text-xs">{r.output?.checks?.filter((c) => !c.pass).map((c) => c.name).join(", ") || "none"}</td>
                    <td className="px-4 py-2 font-mono tabular">{secs(r.latencyMs)}</td>
                    <td className="px-4 py-2 text-xs text-ink-soft max-w-md">{r.output?.justification}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="mt-12 grid md:grid-cols-2 gap-8 text-sm text-ink-soft">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink">Read this with care</h2>
          <ul className="mt-3 space-y-2 list-disc pl-5">
            <li>49 labeled lines across five synthetic requests. It shows behavior on known traps, not performance on real ledgers.</li>
            <li>Per-step traces are visible only in the SERV console; the API returns the final answer and token counts. Drawwell records the run id of every line so each one can be found there.</li>
            <li>The API does not report cost. Per-run costs here are the console&apos;s figures; token counts come from the API.</li>
            <li>A graph that reads a prompt is regenerated by SERV, which can restructure it. The step lists above are what SERV actually built, not what the prompt asked for. The same v2 prompt gave 8 steps once and 13 the next time.</li>
            <li>Line review v2 was changed in the console after its first runs: both review steps moved to gpt-5.4-mini under the same graph id. Runs are labeled by when they ran.</li>
            <li>The shipped single call lost one frozen request (9 lines) to a network error; those lines count as unanswered.</li>
            <li>On the unseen request the single call rated LG-1108 allowable in both runs, which the scorer counts as unsafe. It also flagged the line&apos;s $90 invoice mismatch, so the app holds that line either way.</li>
            <li>Nothing here is approved by the Department of Education. Every output is review-ready for a grant administrator.</li>
          </ul>
        </div>
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink">Reproduce it</h2>
          <pre className="mt-3 font-mono text-xs bg-card border border-rule rounded p-3 overflow-x-auto">{`pnpm bench graph x all frozen
pnpm bench graph x all unseen
pnpm bench drawwell gpt-5.4-mini all frozen
pnpm graph:e2e graph all
pnpm graph:failures
pnpm graph:run justify graphs/samples/justification.stress-tight-limit.json`}</pre>
          <p className="mt-3">Raw runs:</p>
          <ul className="mt-1 font-mono text-[0.7rem] text-ink-faint space-y-0.5 break-all">
            {[...GRAPH_COMPARED_RUNS.map((r) => r.file), ...E2E_RUNS.map((r) => r.file), ...GRAPH_FAILURE_RUNS.map((r) => r.file)].map((f) => <li key={f}>{f}</li>)}
          </ul>
        </div>
      </section>
    </div>
  );
}
