import type { AddedEvidence } from "@/engine/graph-review";

/** Synthetic evidence for the demo, keyed by sample and line, so a re-check can be tried without writing a document. */
export const SAMPLE_EVIDENCE: Record<string, AddedEvidence> = {
  "upward-bound:L-1108": {
    kind: "extra-document",
    title: "Travel exception memo",
    text: "RIVERBEND COMMUNITY LEARNING CENTER - Travel policy exception\nDate: 10/30/2026\nTraveler: Project Director, Upward Bound\nTrip: CMH - CHI - CMH, 11/09/2026 to 11/11/2026, regional TRIO conference\n\nThe traveler's physician has documented a medical need for a seat with extended legroom on flights over one hour, following knee surgery. No coach seat with that legroom was available on these flights at booking. Under section 4.2 of the Riverbend travel policy, which allows a higher fare class when the traveler documents a medical need, the business-class fare is approved.\n\nApproved: Executive Director, 10/30/2026",
  },
  "upward-bound:L-1110": {
    kind: "term",
    title: "Program officer's prior written approval, email of 10/21/2026",
    text: "Prior written approval is granted for the purchase of one interactive display panel for the Upward Bound tutoring room, at a cost not to exceed $6,000, to be charged to the Equipment budget category. This approval amends the approved budget for the 2026-27 budget period.",
  },
};
