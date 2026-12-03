"use client";

import { useState } from "react";
import type { AddedEvidence, LineExplanation } from "@/engine/graph-review";
import { formatMoney } from "@/engine/money";
import type { ReviewResult } from "@/engine/review";
import type { Finding, LedgerRow } from "@/engine/types";
import type { Allowability } from "@/engine/verify";
import { Stamp } from "../parts";

export interface RecheckEntry {
  at: string;
  evidence: AddedEvidence;
  result: ReviewResult | null;
  error: string | null;
}

const VERDICT: Record<Allowability, { label: string; tone: "ok" | "review" | "error" }> = {
  allowable: { label: "Allowable", tone: "ok" },
  needs_review: { label: "Needs your judgment", tone: "review" },
  likely_unallowable: { label: "Likely unallowable", tone: "error" },
};

function Verdict({ a }: { a: Allowability | null }) {
  if (!a) return <Stamp tone="muted">Not reviewed</Stamp>;
  return <Stamp tone={VERDICT[a].tone}>{VERDICT[a].label}</Stamp>;
}

const DOC_STATUS: Record<string, string> = {
  matches: "matches the ledger",
  mismatch: "does not match the ledger",
  unverified: "total could not be confirmed in the text",
  no_document: "no supporting document",
};

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_1fr] gap-x-3 py-2.5">
      <span className="font-mono text-xs text-ink-faint pt-0.5">{n}</span>
      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{title}</div>
        <div className="mt-1 text-sm space-y-1">{children}</div>
      </div>
    </li>
  );
}

/** A plain-language account of one line's review: what code proved, what the graph's model concluded, and why. */
export function WhyPanel({ e, row, codeFindings }: { e: LineExplanation; row: LedgerRow; codeFindings: Finding[] }) {
  const blocking = codeFindings.filter((f) => f.severity === "error");
  const ledgerNotes = codeFindings.filter((f) => f.severity !== "error");
  const flagText = [
    ...e.flags.keywords.map((k) => k.replace("_", " ")),
    e.flags.injection && "text addressed to an AI",
    e.flags.overThreshold && "at or above the equipment threshold",
    e.flags.riskyCategory && `coded ${row.category}`,
  ].filter(Boolean);

  return (
    <details className="mt-3 group/why">
      <summary className="cursor-pointer text-sm font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">
        Show me why
      </summary>
      <ol className="mt-2 divide-y divide-rule border-y border-rule">
        <Step n={1} title="The record">
          <p>
            <span className="font-mono text-xs">{row.id}</span> · {row.payee} · {row.description} ·{" "}
            <span className="font-mono tabular">{formatMoney(row.amountCents, { forceCents: true })}</span>
            {row.documentId ? <> · document <span className="font-mono text-xs">{row.documentId}</span></> : " · no document"}
          </p>
        </Step>

        <Step n={2} title="Checked by code (exact, no AI)">
          <p>
            Ledger checks:{" "}
            {ledgerNotes.length
              ? ledgerNotes.map((f) => f.title).join("; ")
              : "not drawn before, no duplicate invoice, inside the budget period, payment timing and budget all fine."}
          </p>
          {e.document && (
            <p>
              Receipt: {DOC_STATUS[e.document.status]}
              {e.document.status === "mismatch" && e.document.differenceCents !== null
                ? ` (off by ${formatMoney(Math.abs(e.document.differenceCents), { forceCents: true })})`
                : ""}
              {e.document.keptLines.length ? `; ${e.document.keptLines.length} priced lines found word for word` : ""}.
            </p>
          )}
          <p>Flags that require reading the rules: {flagText.length ? flagText.join(", ") : "none"}.</p>
          <p className="text-ink-soft">
            Rules provided:{" "}
            {e.rules.map((r, i) => (
              <span key={r.section}>
                {i > 0 && ", "}
                <a className="underline decoration-rule" href={r.url} target="_blank" rel="noreferrer">§{r.section}</a>
                <span className="text-ink-faint"> ({r.why[0]})</span>
              </span>
            ))}
          </p>
        </Step>

        <Step n={3} title="How the graph routed it">
          {e.route === "read_rules" ? (
            <p>Sent to <strong>rule review</strong>, which reads the rules and award terms closely.</p>
          ) : e.route === "routine" ? (
            <p>Sent to <strong>quick review</strong>, for ordinary costs.</p>
          ) : (
            <p className="text-seal">The graph did not finish: {e.error}</p>
          )}
          {e.routeSkippedRules && (
            <p className="text-amber">Code had flagged this line, so Drawwell held it for your review instead of accepting the routine path.</p>
          )}
        </Step>

        {e.agent && (
          <Step n={4} title="What the model concluded (a proposal, not a decision)">
            <p className="flex flex-wrap items-center gap-2">
              <Verdict a={e.agent.allowability} />
              {e.finalAllowability && e.finalAllowability !== e.agent.allowability && (
                <>
                  <span className="text-ink-faint">→ after code checks</span>
                  <Verdict a={e.finalAllowability} />
                </>
              )}
            </p>
            <p>{e.agent.reason}</p>
          </Step>
        )}

        {e.agent && (
          <Step n={5} title="Sources behind it">
            {e.citations.length ? (
              <ul className="space-y-1.5">
                {e.citations.map((c, i) => (
                  <li key={i} className={c.appKept ? "" : "text-ink-faint line-through decoration-seal/60"}>
                    <span className={`font-mono text-xs mr-1.5 ${c.appKept ? "text-ledger" : "text-seal"}`}>{c.appKept ? "✓" : "✕"}</span>
                    {c.url ? <a className="underline decoration-rule" href={c.url} target="_blank" rel="noreferrer">{c.ref}</a> : c.ref}: “{c.quote}”
                    {!c.appKept && <span className="no-underline"> (not found word for word, removed)</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No citation given.</p>
            )}
            {e.partial && (
              <p>
                Unallowable line {e.partial.appKept ? "confirmed in the document" : "not confirmed, ignored"}: “{e.partial.quote}”{" "}
                <span className="font-mono tabular">{formatMoney(e.partial.cents, { forceCents: true })}</span>
              </p>
            )}
          </Step>
        )}

        <Step n={6} title="Still missing">
          <p>{e.agent?.missingInformation ?? (e.ok ? "Nothing the record doesn't already show." : "The whole assessment: this line was not reviewed.")}</p>
        </Step>

        <Step n={7} title="Blocked?">
          {blocking.length ? (
            <p className="text-seal">Yes, by code: {blocking.map((f) => f.title).join("; ")}. Fix the record; no explanation can clear it.</p>
          ) : (
            <p>Nothing is blocked. A model can&apos;t block or clear a line on its own; you decide the judgment calls.</p>
          )}
        </Step>

        <Step n={8} title="What would change it">
          <p>{e.agent?.wouldChange ?? "Run the review again, or check the line by hand."}</p>
        </Step>
      </ol>
      <p className="mt-2 text-xs text-ink-faint font-mono break-all">
        graph {e.graphId} · run {e.responseId ?? "none"} · {(e.latencyMs / 1000).toFixed(1)} s · {e.attempts} attempt{e.attempts === 1 ? "" : "s"}
        {e.disagreements.length ? ` · graph and Drawwell disagreed: ${e.disagreements.join("; ")}` : " · graph and Drawwell agreed on every check"}
      </p>
    </details>
  );
}

const KIND_LABEL: Record<AddedEvidence["kind"], string> = {
  term: "An award condition",
  "corrected-document": "A corrected document",
  "extra-document": "An additional document",
};

/** Lets the administrator add evidence and re-run this one line; the original finding stays as it was. */
export function RecheckPanel({
  rowId, before, entries, busy, onRecheck, sample,
}: {
  rowId: string;
  before: LineExplanation;
  entries: RecheckEntry[];
  busy: boolean;
  onRecheck: (rowId: string, evidence: AddedEvidence) => void;
  sample?: AddedEvidence;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<AddedEvidence["kind"]>("term");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  return (
    <div className="mt-3">
      {!open && !entries.length && (
        <button className="text-sm underline decoration-rule underline-offset-4 hover:decoration-ink" onClick={() => setOpen(true)}>
          Add evidence and re-check
        </button>
      )}
      {(open || entries.length > 0) && (
        <div className="rounded border border-rule bg-paper-deep/30 p-3 sm:p-4">
          <div className="eyebrow mb-2">Reconsider with new evidence</div>
          {sample && (
            <p className="mb-2 text-xs text-ink-soft">
              <button
                className="underline decoration-rule underline-offset-2 hover:decoration-ink"
                onClick={() => { setKind(sample.kind); setTitle(sample.title); setText(sample.text); }}
              >
                Fill in sample evidence
              </button>{" "}
              (synthetic, written for this demo: {sample.title.toLowerCase()})
            </p>
          )}
          <div className="flex flex-wrap gap-2 text-sm">
            {(Object.keys(KIND_LABEL) as AddedEvidence["kind"][]).map((k) => (
              <label key={k} className={`px-2.5 py-1 rounded border cursor-pointer ${kind === k ? "border-ink bg-paper" : "border-rule"}`}>
                <input type="radio" className="sr-only" name={`kind-${rowId}`} checked={kind === k} onChange={() => setKind(k)} />
                {KIND_LABEL[k]}
              </label>
            ))}
          </div>
          {kind === "term" && (
            <input
              className="mt-2 w-full rounded border border-rule bg-paper px-2.5 py-1.5 text-sm"
              placeholder="Where it comes from, e.g. Approved budget narrative, p. 4"
              value={title} onChange={(ev) => setTitle(ev.target.value)} maxLength={120}
            />
          )}
          <textarea
            className="mt-2 w-full rounded border border-rule bg-paper px-2.5 py-2 text-sm font-mono min-h-28"
            placeholder={kind === "term" ? "Paste the exact wording of the condition." : "Paste the document's text."}
            value={text} onChange={(ev) => setText(ev.target.value)} maxLength={8000}
          />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button
              className="btn btn-primary text-sm py-1.5"
              disabled={busy || text.trim().length < 10}
              onClick={() => onRecheck(rowId, { kind, title: title.trim() || KIND_LABEL[kind], text: text.trim() })}
            >
              {busy ? "Re-checking…" : "Re-check this line"}
            </button>
            <span className="text-xs text-ink-faint">Runs this line through the graph again. The finding above stays as it was.</span>
          </div>
          {entries.map((entry, i) => (
            <Comparison key={i} rowId={rowId} before={before} entry={entry} />
          ))}
        </div>
      )}
    </div>
  );
}

function Comparison({ rowId, before, entry }: { rowId: string; before: LineExplanation; entry: RecheckEntry }) {
  if (entry.error || !entry.result) {
    return <p className="mt-3 text-sm text-seal">Re-check failed: {entry.error ?? "no result"}. Nothing changed.</p>;
  }
  const after = entry.result.explanations?.[rowId];
  const blocked = entry.result.findings.filter((f) => f.severity === "error" && f.rowIds.includes(rowId));
  const unlinked = entry.result.findings.find((f) => f.code === "EVIDENCE_NOT_LINKED" && f.rowIds.includes(rowId));
  const a = before.finalAllowability;
  const b = after?.finalAllowability ?? null;
  const changed = a !== b;
  const newSources = (after?.citations ?? []).filter((c) => c.appKept && !before.citations.some((x) => x.appKept && x.quote === c.quote));
  return (
    <div className="mt-4 border-t border-rule pt-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-ink-faint">{new Date(entry.at).toLocaleTimeString()} · {KIND_LABEL[entry.evidence.kind]}:</span>
        <Stamp tone={changed ? "info" : "muted"}>{changed ? "Conclusion changed" : "Conclusion unchanged"}</Stamp>
      </div>
      <div className="mt-2 grid sm:grid-cols-2 gap-3 text-sm">
        <div className="card p-3">
          <div className="eyebrow mb-1">Before</div>
          <Verdict a={a} />
          <p className="mt-1.5">{before.agent?.reason ?? before.error}</p>
        </div>
        <div className="card p-3">
          <div className="eyebrow mb-1">After the new evidence</div>
          <Verdict a={b} />
          {after?.agent?.allowability && after.agent.allowability !== b && (
            <p className="mt-1.5 text-xs text-seal">The graph answered {VERDICT[after.agent.allowability].label.toLowerCase()}; Drawwell&apos;s checks did not confirm it.</p>
          )}
          <p className="mt-1.5">{after?.agent?.reason ?? after?.error ?? "No graph run: the line is blocked by code."}</p>
        </div>
      </div>
      {newSources.length > 0 && (
        <p className="mt-2 text-sm">
          What justified it: {newSources.map((c) => `${c.ref}: “${c.quote}”`).join(" · ")}
        </p>
      )}
      {changed && !newSources.length && b && (
        <p className="mt-2 text-sm text-amber">The conclusion moved without a new verified source. Treat it as a judgment call.</p>
      )}
      {blocked.length > 0 && <p className="mt-2 text-sm text-seal">Still blocked by code: {blocked.map((f) => f.title).join("; ")}.</p>}
      {unlinked && <p className="mt-2 text-sm text-seal">{unlinked.title}. {unlinked.detail}</p>}
      {after?.agent?.missingInformation && <p className="mt-2 text-sm">Still missing: {after.agent.missingInformation}</p>}
      <p className="mt-2 text-xs text-ink-faint">The administrator added this evidence; Drawwell verified quotes against it but not where it came from. Your decision above still applies.</p>
    </div>
  );
}
