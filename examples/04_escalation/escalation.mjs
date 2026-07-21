// 04 — the escalation pattern: deterministic loop, LLM judgment only when stuck.
//
// The tick loop is Tier 1 (0 tokens). When coordination reports there is
// nothing left to allocate but the mission is NOT done — a wall, attrition,
// a partition — that is a judgment call, so we escalate ONCE to Tier 2
// (`POST /v1/planner/analyze`, METERED) and get a risk score + recommended
// actions instead of burning a model call every tick "just in case".
//
//   node examples/04_escalation/escalation.mjs
//
// NOTE: the analyze call is LLM-backed — expect seconds, and a token debit.

import { coordinate, analyze } from "../../client/node/coordination.mjs";

// A corridor with a locked door: cells past "door" exist but are unreachable,
// so exploration stalls with the objective unmet. (blocked edges simulated by
// simply not reporting them as neighbors once discovered locked.)
const world = { entry: ["hall"], hall: ["entry", "door"], door: ["hall"] /* vault beyond, locked */ };
const objective = ["entry", "hall", "door", "vault"]; // what "done" means
let at = { scout1: "entry", scout2: "hall" };
const visited = new Set();
let state = null;

for (let tick = 1; tick <= 6; tick++) {
  Object.values(at).forEach((c) => visited.add(c));
  const obs = Object.entries(at).map(([agent_id, cell]) => ({ agent_id, at: cell, neighbors: world[cell] }));
  const res = await coordinate(obs, state);
  state = res.state;
  const moved = res.decisions.filter((d) => d.next);
  console.log(`tick ${tick} (0 tokens): ${moved.map((d) => `${d.agent_id}->${d.next}`).join(", ") || "nothing to allocate"}`);
  for (const d of moved) at[d.agent_id] = d.next;

  const done = objective.every((c) => visited.has(c));
  if (!moved.length && !done) {
    console.log("\nStuck with the objective unmet — escalating ONE call to Tier 2 (metered)...");
    try {
      const t0 = Date.now();
      const out = await analyze({
        mission_id: "hello-agent-cognition-04",
        state: {
          agents: Object.entries(at).map(([id, cell]) => ({ id, at: cell })),
          visited: [...visited],
          blocked: ["vault"],
        },
        intent: { goal: "reach the vault and confirm contents" },
        success_criteria: ["all objective cells visited"],
        mission_context: { phase: "midrun", note: "exploration stalled at a locked door" },
      });
      const so = out.structured_output ?? out;
      console.log(`analyze returned in ${((Date.now() - t0) / 1000).toFixed(1)}s:`);
      console.log(`  risk: ${so.risk_score} (${so.risk_level})`);
      console.log(`  findings: ${(so.top_findings || []).join(" | ")}`);
      console.log(`  recommended: ${(so.recommended_actions || []).join(" | ")}`);
    } catch (e) {
      console.log(`analyze failed (${e.message}) — in production you'd retry with backoff or page a human.`);
    }
    break;
  }
  if (done) { console.log("objective complete — no escalation needed."); break; }
}
