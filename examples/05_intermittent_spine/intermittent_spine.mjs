// 05 — the intermittent spine: kill the orchestrator mid-run, resume from disk.
//
// The coordinate endpoint is stateless: the caller carries the world model
// between ticks. So if your orchestration spine dies — crash, redeploy,
// handoff to another process — coordination resumes from the last persisted
// state blob with nothing lost. This script proves it by "crashing" its own
// spine halfway through and rebuilding everything from the JSON on disk.
//
//   node examples/05_intermittent_spine/intermittent_spine.mjs

import { writeFileSync, readFileSync, rmSync } from "node:fs";
import { coordinate } from "../../client/node/coordination.mjs";

const CHECKPOINT = new URL("./spine-checkpoint.json", import.meta.url);

// 3x3 grid, two agents.
const grid = {};
for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
  const n = [];
  if (x > 0) n.push(`${x - 1},${y}`);
  if (x < 2) n.push(`${x + 1},${y}`);
  if (y > 0) n.push(`${x},${y - 1}`);
  if (y < 2) n.push(`${x},${y + 1}`);
  grid[`${x},${y}`] = n;
}

async function runSpine(label, spine, ticks) {
  for (let i = 0; i < ticks; i++) {
    spine.tick += 1;
    const obs = Object.entries(spine.at).map(([agent_id, cell]) => ({ agent_id, at: cell, neighbors: grid[cell] }));
    Object.values(spine.at).forEach((c) => spine.visited.push(c));
    const res = await coordinate(obs, spine.state);
    spine.state = res.state;
    const moves = res.decisions.filter((d) => d.next);
    console.log(`[${label}] tick ${spine.tick}: ${moves.map((d) => `${d.agent_id}->${d.next}`).join(", ") || "hold"}`);
    for (const d of moves) spine.at[d.agent_id] = d.next;
    // Persist AFTER every tick — this file IS the spine's entire memory.
    writeFileSync(CHECKPOINT, JSON.stringify(spine));
    if (new Set(spine.visited).size >= Object.keys(grid).length) return true;
  }
  return false;
}

// --- Spine A: starts the mission, then "crashes" ----------------------------
let spineA = { tick: 0, at: { rover1: "0,0", rover2: "2,2" }, visited: [], state: null };
await runSpine("spine-A", spineA, 3);
console.log("\n*** spine-A crashes here — process gone, in-memory state lost ***\n");
spineA = null; // everything it knew is gone...

// --- Spine B: a DIFFERENT orchestrator resumes from the checkpoint ----------
const spineB = JSON.parse(readFileSync(CHECKPOINT, "utf8")); // ...except this.
const finished = await runSpine("spine-B", spineB, 12);

const covered = new Set(spineB.visited).size;
console.log(`\ncoverage: ${covered}/${Object.keys(grid).length} cells, finished=${finished}`);
console.log("spine-B never talked to spine-A. The state blob was the whole handoff.");
rmSync(CHECKPOINT);
