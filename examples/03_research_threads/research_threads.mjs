// 03 — "Too many threads to pull, not enough time."
//
// A research/investigation harness spawns LLM agents against open questions.
// Each answer raises follow-ups; threads branch faster than agents can pull
// them. Which thread should each agent pull NEXT? That is frontier
// allocation, and it is a compute decision, not an inference one.
//
// Cells = questions. Adjacency = "this follow-up came from that question".
// Visiting a cell = an agent has investigated it (that's where YOUR real LLM
// call goes — marked below). The coordinator spreads agents across distinct
// unexplored branches and never assigns two agents the same question.
//
//   node examples/03_research_threads/research_threads.mjs

import { coordinate } from "../../client/node/coordination.mjs";

// The investigation tree as it is DISCOVERED — the harness only learns a
// question's follow-ups by investigating it, exactly like exploration.
const followUps = {
  "q:incident-root-cause": ["q:deploy-diff", "q:error-spike", "q:infra-change"],
  "q:deploy-diff": ["q:incident-root-cause", "q:suspect-commit", "q:rollback-safety"],
  "q:error-spike": ["q:incident-root-cause", "q:error-cluster", "q:first-bad-request"],
  "q:infra-change": ["q:incident-root-cause", "q:dns-ttl", "q:lb-config"],
  "q:suspect-commit": ["q:deploy-diff"],
  "q:rollback-safety": ["q:deploy-diff"],
  "q:error-cluster": ["q:error-spike"],
  "q:first-bad-request": ["q:error-spike"],
  "q:dns-ttl": ["q:infra-change"],
  "q:lb-config": ["q:infra-change", "q:lb-timeout-cliff"],
  "q:lb-timeout-cliff": ["q:lb-config"],
};

const agents = { "investigator-1": "q:incident-root-cause", "investigator-2": "q:incident-root-cause", "investigator-3": "q:incident-root-cause" };
const investigated = new Set();
let state = null;

for (let tick = 1; tick <= 12; tick++) {
  for (const q of Object.values(agents)) investigated.add(q);
  if (investigated.size >= Object.keys(followUps).length) break;

  const observations = Object.entries(agents).map(([agent_id, q]) => ({
    agent_id,
    at: q,
    neighbors: followUps[q],
  }));
  const res = await coordinate(observations, state);
  state = res.state;

  const line = [];
  for (const d of res.decisions) {
    if (!d.next) continue;
    agents[d.agent_id] = d.next;
    // Moving through an already-answered question is routing, not re-work.
    line.push(investigated.has(d.next)
      ? `${d.agent_id} backtracks via ${d.next}`
      : `${d.agent_id} pulls ${d.next}`);
    // >>> YOUR HARNESS HERE: this is the moment you spawn the LLM call to
    // >>> actually investigate `d.next`. Its follow-ups become the neighbors
    // >>> you report next tick. Generation is the LLM's job; choosing which
    // >>> thread to pull was just decided for 0 tokens.
  }
  console.log(`tick ${tick}: ${line.join("; ") || "holding"}`);
}

console.log(`\nthreads investigated: ${investigated.size}/${Object.keys(followUps).length}, coordination cost: 0 tokens`);
