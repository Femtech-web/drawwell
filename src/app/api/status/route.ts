import { connection } from "next/server";
import { justifyGraphId } from "@/engine/graph-justify";
import { lineReviewGraphId } from "@/engine/graph-review";
import { DEFAULT_MODEL, reviewFeatures } from "@/engine/review";
import { servConfigured } from "@/serv/client";

export async function GET() {
  await connection();
  const f = reviewFeatures(DEFAULT_MODEL);
  const lineGraph = process.env.REVIEW_ENGINE === "single" ? null : lineReviewGraphId();
  return Response.json({
    servConfigured: servConfigured(),
    model: DEFAULT_MODEL,
    features: { multipath: f.multipath, promptGuard: f.promptGuard, shadowAgent: !!f.shadow },
    engine: lineGraph ? "graph" : "single",
    graphs: lineGraph ? { lineReview: lineGraph, justify: justifyGraphId() } : null,
  });
}
