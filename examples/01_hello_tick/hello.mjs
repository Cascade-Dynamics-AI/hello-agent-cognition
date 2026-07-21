// 01 — the whole interface in ~40 lines.
//
// Three agents on a toy graph. Each reports only what it can see (its cell +
// reachable neighbors). The server merges those views into one world model,
// gives each agent a DISTINCT frontier, and reserves next cells so no two
// agents ever step into the same one. 0 tokens per tick.
//
//   node examples/01_hello_tick/hello.mjs

import { coordinate } from "../../client/node/coordination.mjs";

//        A ─ B ─ C
//        │       │
//        D       E        (agents start at A, B, C)
const world = { A: ["B", "D"], B: ["A", "C"], C: ["B", "E"], D: ["A"], E: ["C"] };
let at = { alpha: "A", beta: "B", gamma: "C" };

const observe = () =>
  Object.entries(at).map(([agent_id, cell]) => ({ agent_id, at: cell, neighbors: world[cell] }));

let state = null; // the world model — WE carry it, the server computes with it
for (let tick = 1; tick <= 3; tick++) {
  const t0 = Date.now();
  const res = await coordinate(observe(), state);
  state = res.state;
  console.log(`tick ${tick} (${Date.now() - t0}ms, 0 tokens)`);
  for (const d of res.decisions) {
    console.log(`  ${d.agent_id}: ${at[d.agent_id]} -> ${d.next ?? "hold"}  (target ${d.target ?? "-"}, ${d.reason})`);
    if (d.next) at[d.agent_id] = d.next;
  }
}
console.log("\nNote: no two agents ever get the same next cell (reservation), and frontier");
console.log("targets spread as far as the map allows (allocation).");
