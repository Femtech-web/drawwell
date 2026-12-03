import { CFR_SNAPSHOT_DATE, cfrUrl, promptExcerpts } from "@/rules/cfr";
import { JUSTIFICATION_LIMIT } from "@/rules/guidance";
import { equipmentThresholdCents } from "./checks";
import { formatShortDate } from "./dates";
import type { JustificationContext } from "./justification";
import type { Category, LedgerRow, ReviewInput } from "./types";

/** Shapes of graphs/line-review.input-schema.json and graphs/justification.input-schema.json. */
export interface LineReviewInput {
  row: {
    row_id: string;
    incurred: string;
    payee_type: LedgerRow["payeeType"];
    payee: string;
    description: string;
    account: string;
    coded_category: Category;
    amount_cents: number;
    document_id: string | null;
    shared_document_total_cents: number | null;
  };
  award: { program: string; payment_basis: "advance" | "reimbursement"; budget_period: string; equipment_threshold_cents: number };
  document_text: string;
  award_terms: { id: string; title: string; text: string }[];
  rules: { section: string; heading: string; text: string }[];
}

export interface JustifyGraphInput {
  program_name: string;
  award_number: string;
  payment_basis: "advance" | "reimbursement";
  categories: { category: Category; amount_cents: number }[];
  expense_start: string;
  expense_end: string;
  purposes: { category: string; examples: string[] }[];
  personal_names: string[];
  limit: number;
}

export interface RuleChoice {
  section: string;
  url: string;
  why: string[];
}

const CORE = ["200.403", "200.404"];

const BY_CATEGORY: Record<Category, string[]> = {
  Personnel: ["200.430"],
  "Fringe Benefits": ["200.431"],
  Travel: ["200.475", "200.474"],
  Equipment: ["200.1", "200.439", "200.453"],
  Supplies: ["200.453", "200.1", "200.439"],
  Contractual: ["200.405"],
  Construction: ["200.439"],
  Other: ["200.420", "200.432", "200.438", "200.423", "200.445", "200.421"],
  "Training Stipends": ["200.456", "200.1"],
  "Indirect Costs": [],
};

const BY_KEYWORD: [RegExp, string[]][] = [
  [/\b(wine|beer|liquor|cocktails?|alcohol|bar)\b/i, ["200.423"]],
  [/\b(entertainment|party|celebration|reception|social|appreciation|prizes?|tickets?)\b/i, ["200.438", "200.445"]],
  [/\b(gifts?|gift cards?|incentives?)\b/i, ["200.438", "200.445", "200.456"]],
  [/\b(meals?|food|catering|lunch|dinner|breakfast|refreshments?|snacks?)\b/i, ["200.432", "200.438"]],
  [/\b(conference|workshop|registration|summit|convening)\b/i, ["200.432"]],
  [/\b(airfare|flights?|hotel|lodging|mileage|per diem|business class|first class|coach|taxi|rideshare|bus|charter)\b/i, ["200.475", "200.474"]],
  [/\b(rent|lease|rental)\b/i, ["200.465"]],
  [/\bfundrais\w*/i, ["200.442"]],
  [/\b(lobby\w*|legislat\w*)\b/i, ["200.450"]],
  [/\b(advertis\w*|marketing|promotional|billboard)\b/i, ["200.421"]],
  [/\b(fines?|penalt\w*|late fees?)\b/i, ["200.441"]],
  [/\b(computers?|laptops?|tablets?|chromebooks?|monitors?|display|projectors?|panels?|printers?|cameras?|devices?)\b/i, ["200.1", "200.439", "200.453"]],
  [/\b(stipends?|participants?)\b/i, ["200.456", "200.1"]],
  [/\b(salary|salaries|payroll|wages?|overtime)\b/i, ["200.430"]],
  [/\b(fica|retirement|health insurance|benefits?)\b/i, ["200.431"]],
  [/\bpersonal\b/i, ["200.445"]],
];

/** Picks the 2 CFR 200 excerpts one row needs, outside the graph, and records why each was chosen. */
export function selectRules(row: LedgerRow, documentText: string): RuleChoice[] {
  const why = new Map<string, string[]>();
  const add = (section: string, reason: string) => why.set(section, [...(why.get(section) ?? []), reason]);
  for (const s of CORE) add(s, "applies to every cost");
  for (const s of BY_CATEGORY[row.category]) add(s, `coded ${row.category}`);
  const text = `${row.description}\n${documentText}`;
  for (const [re, sections] of BY_KEYWORD) {
    const m = text.match(re);
    if (m) for (const s of sections) add(s, `mentions "${m[0].toLowerCase()}"`);
  }
  return [...why].map(([section, reasons]) => ({ section, url: cfrUrl(section), why: reasons }));
}

export const RULES_SNAPSHOT = { source: "eCFR, 2 CFR part 200", upToDateAsOf: CFR_SNAPSHOT_DATE };

export function lineReviewInput(input: ReviewInput, row: LedgerRow): { input: LineReviewInput; rules: RuleChoice[] } {
  const doc = row.documentId ? input.documents.find((d) => d.id === row.documentId) : undefined;
  const documentText = doc?.text ?? "";
  const sharing = row.documentId ? input.ledger.filter((r) => r.documentId === row.documentId) : [];
  const choices = selectRules(row, documentText);
  const excerpts = new Map(promptExcerpts().map((e) => [e.section, e]));
  return {
    rules: choices,
    input: {
      row: {
        row_id: row.id,
        incurred: row.incurredDate,
        payee_type: row.payeeType,
        payee: row.payee,
        description: row.description,
        account: row.account,
        coded_category: row.category,
        amount_cents: row.amountCents,
        document_id: row.documentId || null,
        shared_document_total_cents: sharing.length > 1 ? sharing.reduce((s, r) => s + r.amountCents, 0) : null,
      },
      award: {
        program: input.award.programName,
        payment_basis: input.award.paymentBasis,
        budget_period: `${input.award.budgetPeriodStart} to ${input.award.budgetPeriodEnd}`,
        equipment_threshold_cents: equipmentThresholdCents(input.award.capitalizationThreshold),
      },
      document_text: documentText,
      award_terms: input.terms.map((t) => ({ id: t.id, title: t.title, text: t.text })),
      rules: choices.flatMap((c) => {
        const e = excerpts.get(c.section);
        return e ? [{ section: e.section, heading: e.heading, text: e.text }] : [];
      }),
    },
  };
}

export function justifyGraphInput(
  ctx: JustificationContext,
  purposes: { category: string; examples: string[] }[],
): JustifyGraphInput {
  return {
    program_name: ctx.programName,
    award_number: ctx.awardNumber,
    payment_basis: ctx.basis,
    categories: ctx.totals.map((t) => ({ category: t.category, amount_cents: t.cents })),
    expense_start: formatShortDate(ctx.startIso),
    expense_end: formatShortDate(ctx.endIso),
    purposes,
    personal_names: ctx.personalNames,
    limit: JUSTIFICATION_LIMIT,
  };
}
