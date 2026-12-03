import { afterEach, describe, expect, it, vi } from "vitest";
import { justifyWithGraph } from "@/engine/graph-justify";
import type { JustificationContext } from "@/engine/justification";

const GRAPH = "gr_test1234567";
const ctx: JustificationContext = {
  programName: "Upward Bound",
  awardNumber: "P047A26DEMO",
  basis: "advance",
  totals: [
    { category: "Personnel", cents: 646154 },
    { category: "Supplies", cents: 418800 },
  ],
  startIso: "2026-10-25",
  endIso: "2026-11-13",
  personalNames: ["Kendra Ortiz"],
};
const GOOD = "Upward Bound: Personnel $6,461.54; Supplies $4,188. Staff wages and workbooks; planned immediate disbursements 10/25/26-11/13/26.";

const answer = (over: Record<string, unknown> = {}) => ({
  justification: GOOD, source: "draft", length: GOOD.length, total_cents: 1064954, checks: [], draft_failed: [],
  status: "review_ready", note: "Review-ready. Not approved by the Department of Education.", ...over,
});
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify({ id: "resp_1", status: "completed", output_text: JSON.stringify(body) }), { status });

function mockGraph(handler: (call: number) => Response) {
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async () => handler(++calls)));
  return () => calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("justification graph", () => {
  it("uses the graph's text when Drawwell's own checks pass", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    mockGraph(() => respond(answer({ source: "revision", draft_failed: ["length"] })));
    const r = await justifyWithGraph(GRAPH, ctx, []);
    expect(r).toMatchObject({ source: "graph", graphSource: "revision", draftFailed: ["length"], text: GOOD });
  });

  it("ignores the graph's review_ready label when the text fails Drawwell's checks", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const calls = mockGraph(() => respond(answer({ justification: GOOD.replace("Kendra", "").replace("Staff wages", "Kendra Ortiz wages") })));
    const r = await justifyWithGraph(GRAPH, ctx, []);
    expect(calls()).toBe(1);
    expect(r.source).toBe("template");
    expect(r.servError).toMatch(/failed Drawwell's checks/);
    expect(r.text).not.toMatch(/Kendra/);
  });

  it("falls back to the template when the graph's total differs from Drawwell's", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    mockGraph(() => respond(answer({ total_cents: 1064955 })));
    const r = await justifyWithGraph(GRAPH, ctx, []);
    expect(r.source).toBe("template");
    expect(r.servError).toMatch(/total/);
  });

  it("retries a malformed answer once, then falls back to the template", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const calls = mockGraph(() => respond({ text: GOOD }));
    const r = await justifyWithGraph(GRAPH, ctx, []);
    expect(calls()).toBe(2);
    expect(r.source).toBe("template");
    expect(r.calls.map((c) => c.outcome)).toEqual(["malformed", "malformed"]);
  });

  it("does not retry a graph the API rejects", async () => {
    vi.stubEnv("SERV_API_KEY", "test-key");
    const calls = mockGraph(() => new Response(JSON.stringify({ error: "not found" }), { status: 404 }));
    const r = await justifyWithGraph(GRAPH, ctx, []);
    expect(calls()).toBe(1);
    expect(r.source).toBe("template");
  });
});
