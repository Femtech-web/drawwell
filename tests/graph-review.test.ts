import { afterEach, describe, expect, it, vi } from "vitest";
import { namesLine, recheckLine, reviewWithGraph } from "@/engine/graph-review";
import { SAMPLE_EVIDENCE } from "@/samples/evidence";
import { sampleInput } from "@/samples";

const GRAPH = "gr_test1234567";
const SALARY_QUOTE = "Compensation for personal services includes all remuneration, paid currently or accrued";

function answer(rowId: string, over: Record<string, unknown> = {}, review: Record<string, unknown> = {}) {
  return {
    row_id: rowId, route: "routine", route_overridden: false, reviewer: "quick_review",
    review: {
      coded_category_fits: true, best_category: "Personnel", allowability: "allowable", reason: "Ordinary cost.",
      citations: [{ section: "200.430", quote: SALARY_QUOTE, kept: true }], term_refs: [],
      partial_quote: null, partial_cents: null, partial_reason: null, partial_kept: false,
      missing_information: null, would_change: null, ...review,
    },
    graph_allowability: "allowable", downgraded: false,
    checks: {
      doc_present: true, document_status: "matches", document_total_cents: null, document_total_quote: null,
      document_difference_cents: null, kept_lines: [], injection_lines: [], keyword_flags: [],
      over_equipment_threshold: false, must_read_rules: false, citations_kept: 1, citations_dropped: 0,
    },
    authority: "NONE", ...over,
  };
}

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify({ id: "resp_1", status: "completed", output_text: JSON.stringify(body), usage: { input_tokens: 100, output_tokens: 20 } }), { status });

function mockGraph(handler: (rowId: string, call: number) => Response) {
  const counts = new Map<string, number>();
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(GRAPH);
    const rowId = JSON.parse(body.instructions).row.row_id as string;
    counts.set(rowId, (counts.get(rowId) ?? 0) + 1);
    return handler(rowId, counts.get(rowId)!);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, counts };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("line-review graph", () => {
  it("runs one graph per line and re-checks every answer in code", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const input = sampleInput("talent-search");
    mockGraph((rowId) => respond(answer(rowId)));
    const r = await reviewWithGraph(input, GRAPH);
    expect(r.engine).toBe("graph");
    expect(r.graph?.completed).toBe(r.servRowIds.length);
    expect(r.assessments["N-1101"].allowability).toBe("allowable");
    expect(r.explanations?.["N-1101"].citations[0]).toMatchObject({ graphKept: true, appKept: true });
  });

  it("holds a line in an explicit not-reviewed state when the graph answer is malformed, after one retry", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const input = sampleInput("talent-search");
    const { counts } = mockGraph((rowId) => (rowId === "N-1106" ? respond({ nonsense: true }) : respond(answer(rowId))));
    const r = await reviewWithGraph(input, GRAPH);
    expect(counts.get("N-1106")).toBe(2);
    expect(r.assessments["N-1106"]).toBeUndefined();
    const failed = r.findings.find((f) => f.code === "GRAPH_FAILED");
    expect(failed).toMatchObject({ severity: "review", rowIds: ["N-1106"] });
    expect(r.calls.filter((c) => c.rowId === "N-1106").map((c) => c.outcome)).toEqual(["malformed", "malformed"]);
  });

  it("drops a citation the graph kept but Drawwell can't find, and records the disagreement", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const input = sampleInput("talent-search");
    mockGraph((rowId) =>
      respond(answer(rowId, {}, rowId === "N-1106" ? { citations: [{ section: "200.430", quote: "Software licenses are always allowable under every Federal award.", kept: true }] } : {})),
    );
    const r = await reviewWithGraph(input, GRAPH);
    expect(r.assessments["N-1106"].allowability).toBe("needs_review");
    expect(r.explanations?.["N-1106"].citations[0]).toMatchObject({ graphKept: true, appKept: false });
    expect(r.explanations?.["N-1106"].disagreements.join(" ")).toMatch(/kept/);
  });

  it("does not let a routine route clear a line the code flagged for rule reading", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const input = sampleInput("talent-search");
    mockGraph((rowId) => respond(answer(rowId)));
    const r = await reviewWithGraph(input, GRAPH);
    const beer = r.explanations?.["N-1105"];
    expect(beer?.flags.mustReadRules).toBe(true);
    expect(beer?.routeSkippedRules).toBe(true);
    expect(r.assessments["N-1105"].allowability).toBe("needs_review");
  });

  it("does not retry when the SERV balance is too low", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const input = sampleInput("talent-search");
    const { counts } = mockGraph(() => new Response(JSON.stringify({ error: "Insufficient credits" }), { status: 402 }));
    const r = await reviewWithGraph(input, GRAPH);
    expect([...counts.values()].every((n) => n === 1)).toBe(true);
    expect(r.servError).toMatch(/balance/);
    expect(r.findings.filter((f) => f.code === "GRAPH_FAILED")).toHaveLength(r.servRowIds.length);
  });
});

describe("re-check with added evidence", () => {
  const sentInput = (fetchMock: ReturnType<typeof mockGraph>["fetchMock"]) => JSON.parse(JSON.parse(String(fetchMock.mock.calls[0][1].body)).instructions);

  it("gives an added document to the review with the terms, labeled as added by the administrator", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const memo = { kind: "extra-document" as const, title: "Travel exception memo", text: "The traveler's physician has documented a medical need." };
    const { fetchMock } = mockGraph((rowId) => respond(answer(rowId)));
    await recheckLine(sampleInput("upward-bound"), "L-1108", memo, GRAPH);
    const sent = sentInput(fetchMock);
    expect(sent.document_text).toContain(memo.text);
    expect(sent.award_terms.at(-1)).toEqual({ id: "ADDED", title: "Added by the administrator: Travel exception memo", text: memo.text });
  });

  it("replaces the document with a corrected one and adds nothing to the terms", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const corrected = { kind: "corrected-document" as const, title: "Corrected receipt", text: "TOTAL $1,236.00" };
    const { fetchMock } = mockGraph((rowId) => respond(answer(rowId)));
    await recheckLine(sampleInput("upward-bound"), "L-1104", corrected, GRAPH);
    const sent = sentInput(fetchMock);
    expect(sent.document_text).toBe(corrected.text);
    expect(sent.award_terms.some((t: { id: string }) => t.id === "ADDED")).toBe(false);
  });
});

describe("added evidence must name the cost", () => {
  const input = sampleInput("upward-bound");
  const row = input.ledger.find((r) => r.id === "L-1108")!;
  const itinerary = input.documents.find((d) => d.id === row.documentId)!.text;
  const memo = SAMPLE_EVIDENCE["upward-bound:L-1108"];
  const otherTrip = memo.text.replaceAll("10/30/2026", "02/20/2026").replace("11/09/2026 to 11/11/2026", "03/02/2026 to 03/04/2026");

  it("accepts a memo that names the trip's dates and rejects one about another trip", () => {
    expect(namesLine(memo.text, row, itinerary, input.award.awardNumber)).toBe(true);
    expect(namesLine(otherTrip, row, itinerary, input.award.awardNumber)).toBe(false);
    expect(namesLine(`${otherTrip}\nConfirmation 7731QX`, row, itinerary, input.award.awardNumber)).toBe(true);
    expect(namesLine(`${otherTrip}\nAward ${input.award.awardNumber}`, row, itinerary, input.award.awardNumber)).toBe(false);
  });

  it("holds the line when the graph clears it on a memo that does not name it", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const airfare = "Airfare costs in excess of the basic least expensive unrestricted accommodations class offered by commercial airlines are unallowable except when such accommodations would:";
    mockGraph((rowId) => respond(answer(rowId, { route: "read_rules", reviewer: "rule_review" }, { best_category: "Travel", citations: [{ section: "200.475", quote: airfare, kept: true }] })));
    const linked = await recheckLine(input, "L-1108", memo, GRAPH);
    expect(linked.explanations?.["L-1108"].finalAllowability).toBe("allowable");
    const r = await recheckLine(input, "L-1108", { ...memo, text: otherTrip }, GRAPH);
    expect(r.explanations?.["L-1108"].finalAllowability).toBe("needs_review");
    expect(r.assessments["L-1108"].allowability).toBe("needs_review");
    expect(r.findings.some((f) => f.code === "EVIDENCE_NOT_LINKED")).toBe(true);
  });
});
