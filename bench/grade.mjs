// Tournament grader: run arms on identical seeded worlds; score quality + cost.
// Latency is reported, never scored (see ARM_CONTRACT.md).
//
//   node bench/grade.mjs                                # baseline vs cascade
//   node bench/grade.mjs path/to/your_arm.mjs [...]     # add your own arms
//
// World: braided mazes (the hard exploration case: long corridors, dead ends).
// Each agent sees only its cell + reachable neighbors; the environment is the
// sole judge — a decision to a non-neighbor cell is an illegal move and is
// NOT applied.

import { pathToFileURL } from "node:url";

const SEEDS = [11, 23, 37, 51, 73];
const COLS = 9, ROWS = 9, AGENTS = 4, MAX_TICKS = 120;

// --- deterministic maze (mulberry32) ----------------------------------------
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function maze(cols, rows, braid, seed) {
  const rand = rng(seed);
  const idx = (x, y) => `${y * cols + x}`;
  const adj = new Map();
  const link = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b); adj.get(b).add(a);
  };
  for (let i = 0; i < cols * rows; i++) adj.set(`${i}`, new Set());
  const seen = new Set([idx(0, 0)]); const stack = [[0, 0]];
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const nb = [[0, -1], [1, 0], [0, 1], [-1, 0]]
      .map(([dx, dy]) => [x + dx, y + dy])
      .filter(([nx, ny]) => nx >= 0 && nx < cols && ny >= 0 && ny < rows && !seen.has(idx(nx, ny)));
    if (!nb.length) { stack.pop(); continue; }
    const [nx, ny] = nb[(rand() * nb.length) | 0];
    link(idx(x, y), idx(nx, ny)); seen.add(idx(nx, ny)); stack.push([nx, ny]);
  }
  for (let i = 0; i < braid; i++) {
    const x = (rand() * cols) | 0, y = (rand() * rows) | 0;
    const opts = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([dx, dy]) => [x + dx, y + dy])
      .filter(([nx, ny]) => nx >= 0 && nx < cols && ny >= 0 && ny < rows && !adj.get(idx(x, y)).has(idx(nx, ny)));
    if (opts.length) { const [nx, ny] = opts[(rand() * opts.length) | 0]; link(idx(x, y), idx(nx, ny)); }
  }
  return adj;
}

// --- one episode -------------------------------------------------------------
async function episode(arm, seed) {
  const adj = maze(COLS, ROWS, 10, seed);
  const cells = [...adj.keys()];
  const at = Object.fromEntries(
    Array.from({ length: AGENTS }, (_, i) => [`agent-${i}`, cells[(i * 17) % cells.length]]),
  );
  const visitCount = new Map();
  let state = null, tokens = 0, latencyMs = 0, collisions = 0, illegal = 0, ticks = 0;

  for (ticks = 1; ticks <= MAX_TICKS; ticks++) {
    for (const c of Object.values(at)) visitCount.set(c, (visitCount.get(c) || 0) + 1);
    if (visitCount.size >= cells.length) return { done: true, ticks, visitCount, tokens, latencyMs, collisions, illegal };

    const obs = Object.entries(at).map(([agent_id, cell]) => ({ agent_id, at: cell, neighbors: [...adj.get(cell)] }));
    const t0 = Date.now();
    const res = await arm.coordinate(obs, state);
    latencyMs += Date.now() - t0;
    state = res.state; tokens += res._tokens || 0;

    const claimed = new Map();
    for (const d of res.decisions || []) {
      if (!d.next) continue;
      if (!adj.get(at[d.agent_id])?.has(d.next)) { illegal++; continue; } // env is the judge
      if (claimed.has(d.next)) { collisions++; continue; }                // two agents, one cell, same tick
      claimed.set(d.next, d.agent_id);
      at[d.agent_id] = d.next;
    }
  }
  return { done: false, ticks: MAX_TICKS, visitCount, tokens, latencyMs, collisions, illegal };
}

// --- load arms + run ----------------------------------------------------------
const armPaths = process.argv.slice(2);
const defaults = ["../adapters/tournament/baseline_arm.mjs", "../adapters/tournament/cascade_arm.mjs"];
const toLoad = armPaths.length
  ? armPaths.map((p) => pathToFileURL(p).href)
  : defaults.map((p) => new URL(p, import.meta.url).href);

const rows = [];
for (const href of toLoad) {
  const arm = await import(href);
  const name = arm.meta?.name || href.split("/").pop();
  let ticksSum = 0, doneCount = 0, dupSum = 0, tokSum = 0, latSum = 0, latTicks = 0, colSum = 0, illSum = 0;
  for (const seed of SEEDS) {
    const r = await episode(arm, seed);
    ticksSum += r.ticks; doneCount += r.done ? 1 : 0;
    dupSum += [...r.visitCount.values()].reduce((a, v) => a + Math.max(0, v - 1), 0);
    tokSum += r.tokens; latSum += r.latencyMs; latTicks += r.ticks;
    colSum += r.collisions; illSum += r.illegal;
    process.stdout.write(`  ${name} seed=${seed}: ${r.done ? "done" : "TIMEOUT"} in ${r.ticks} ticks\n`);
  }
  rows.push({
    arm: name,
    "done": `${doneCount}/${SEEDS.length}`,
    "avg ticks": (ticksSum / SEEDS.length).toFixed(1),
    "dup visits": dupSum,
    "collisions": colSum,
    "illegal": illSum,
    "tokens": tokSum,
    "ms/tick*": (latSum / latTicks).toFixed(1),
  });
}

console.log(`\n${COLS}x${ROWS} braided maze, ${AGENTS} agents, ${SEEDS.length} seeds, cap ${MAX_TICKS} ticks`);
console.table(rows);
console.log("* latency is reported, not scored — see adapters/tournament/ARM_CONTRACT.md");
