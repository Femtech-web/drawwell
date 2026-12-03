import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseBudgetCsv, parseLedgerCsv } from "../../src/engine/csv";
import type { ReviewInput } from "../../src/engine/types";

export async function loadRequest(id: string): Promise<ReviewInput> {
  for (const d of ["fixtures/awards", "fixtures/benchmark"].map((dir) => join(dir, id))) {
    try {
      const meta = JSON.parse(await readFile(join(d, "award.json"), "utf8"));
      const docs = (await readdir(join(d, "docs"))).filter((f) => f.endsWith(".txt"));
      const documents = await Promise.all(docs.map(async (f) => ({ id: f.replace(/\.txt$/, ""), text: (await readFile(join(d, "docs", f), "utf8")).trimEnd() })));
      const ledger = parseLedgerCsv(await readFile(join(d, "ledger.csv"), "utf8")).rows;
      return {
        award: meta.award, terms: meta.terms, documents, ledger,
        budget: parseBudgetCsv(await readFile(join(d, "budget.csv"), "utf8")).rows,
        selectedRowIds: ledger.filter((r) => !r.drawnIn).map((r) => r.id),
      };
    } catch {}
  }
  throw new Error(`request ${id} not found`);
}
