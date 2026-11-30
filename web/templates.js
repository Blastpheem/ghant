/* Ghant built-in templates.
 *
 * Each task: [id, name, working days (0 = milestone), function, predecessors, options]
 *   predecessors: "a b" (after they finish) or "a:SS+10" (start together, +10 working days)
 *   options: { phase: true } marks a phase (group); tasks below a phase belong to it until the next phase.
 * Ghant lays the tasks out on the working-day calendar, then moves the whole plan so the
 * launch lands on the date the person picks (or so it starts on their start date).
 */
(() => {
"use strict";

const LAUNCH = [
  ["p0", "R0 · Concept", 0, "PMO", "", { phase: true, gate: "R0" }],
  ["r0a", "Market & consumer research", 10, "Product Marketing", ""],
  ["r0b", "Concept brief & target cost", 5, "Product Marketing", "r0a"],
  ["r0m", "R0 gate review", 0, "PMO", "r0b"],

  ["p1", "R1 · Feasibility", 0, "PMO", "", { phase: true, gate: "R1" }],
  ["r1a", "Business case & pricing", 10, "Finance", "r0m"],
  ["r1b", "Technical feasibility", 15, "Engineering", "r0m"],
  ["r1c", "Supplier & factory shortlist", 10, "Sourcing", "r0m"],
  ["r1m", "R1 gate review", 0, "PMO", "r1a r1b r1c"],

  ["p2", "R2 · Planning", 0, "PMO", "", { phase: true, gate: "R2" }],
  ["r2a", "Product requirements spec", 10, "Product Management", "r1m"],
  ["r2b", "Channel & retailer plan", 10, "Sales", "r1m"],
  ["r2c", "Regulatory & certification plan", 5, "Quality", "r1m"],
  ["r2m", "R2 gate review", 0, "PMO", "r2a r2b r2c"],

  ["p3", "R3 · Approval", 0, "PMO", "", { phase: true, gate: "R3" }],
  ["r3a", "Final business case & budget", 5, "Finance", "r2m"],
  ["r3b", "Launch plan", 5, "Marketing", "r2m"],
  ["r3m", "R3 project approval", 0, "PMO", "r3a r3b"],

  ["p4", "D1 · Design", 0, "Engineering", "", { phase: true, gate: "D1" }],
  ["d1a", "Industrial design", 20, "Design", "r3m"],
  ["d1b", "Engineering design & prototypes", 25, "Engineering", "d1a:SS+10"],
  ["d1c", "Packaging concept", 10, "Creative", "d1a"],
  ["d1m", "D1 design freeze", 0, "Engineering", "d1b d1c"],

  ["p5", "D2 · Validation", 0, "Quality", "", { phase: true, gate: "D2" }],
  ["d2a", "EVT / DVT testing", 20, "Quality", "d1m"],
  ["d2b", "Safety certification (UL / ETL)", 25, "Quality", "d2a:SS+5"],
  ["d2c", "Production tooling", 30, "Sourcing", "d1m"],
  ["d2d", "Packaging artwork & copy", 15, "Creative", "d1m"],
  ["d2e", "Retailer line review", 5, "Sales", "d2d"],
  ["d2m", "D2 gate review", 0, "PMO", "d2a d2b d2e"],

  ["p6", "D3 · Production", 0, "Operations", "", { phase: true, gate: "D3" }],
  ["d3a", "Pilot run (PVT)", 10, "Operations", "d2m d2c"],
  ["d3m", "D3 production release", 0, "Operations", "d3a"],
  ["d3b", "Mass production", 20, "Operations", "d3m"],
  ["d3c", "Ship to distribution centers", 15, "Supply Chain", "d3b"],
  ["d3d", "Marketing assets & retailer listings", 15, "Marketing", "d2m"],

  ["launch", "Launch · on shelf", 0, "PMO", "d3c d3d", { gate: "Post-Launch", top: true, launch: true }],

  ["p7", "Post-Launch", 0, "Sales", "", { phase: true, gate: "Post-Launch" }],
  ["pl1", "Sell-through & reviews monitoring", 20, "Sales", "launch"],
  ["pl2", "Launch retrospective", 3, "PMO", "launch:FS+15"],
];

const SIMPLE = [
  ["p0", "Plan", 0, "", "", { phase: true }],
  ["k0", "Kick-off", 0, "", ""],
  ["k1", "Agree scope & goals", 5, "", "k0"],
  ["k2", "Detailed plan", 5, "", "k1"],
  ["p1", "Deliver", 0, "", "", { phase: true }],
  ["w1", "Work package A", 10, "", "k2"],
  ["w2", "Work package B", 10, "", "k2:SS+3"],
  ["w3", "Review & sign-off", 3, "", "w1 w2"],
  ["p2", "Close", 0, "", "", { phase: true }],
  ["c1", "Hand-over", 3, "", "w3"],
  ["c2", "Project complete", 0, "", "c1", { launch: true }],
];

const COLORS = { "PMO": "#64748b", "Product Marketing": "#db2777", "Finance": "#92400e", "Engineering": "#4f7cff", "Sourcing": "#0ea5b7",
  "Product Management": "#8b5cf6", "Sales": "#16a37f", "Quality": "#d9485f", "Marketing": "#f97316", "Design": "#4f46e5",
  "Creative": "#e0a100", "Operations": "#65a30d", "Supply Chain": "#0ea5b7", "": "#4f7cff" };

window.GhantTemplates = [
  { id: "stage-gate-launch", name: "Stage-gate product launch", anchor: "launch", rows: LAUNCH, colors: COLORS,
    description: "R0 concept → R3 approval → D1 design → D2 validation → D3 production → launch → post-launch. 32 tasks across 11 functions, with gate reviews, linked dates and typical durations (about 8 months).",
    header: { description: "New product launch, built from the stage-gate template. Adjust durations, owners and channels to fit." } },
  { id: "simple", name: "Simple project", anchor: "start", rows: SIMPLE, colors: COLORS,
    description: "Plan → deliver → close, with a kick-off and finish milestone. A light starting point for any project (about 6 weeks)." },
  { id: "example", name: "Example: website launch", anchor: "launch", example: true,
    description: "A small filled-in example with owners, statuses and a risk, so you can see how Ghant works." },
];
})();
