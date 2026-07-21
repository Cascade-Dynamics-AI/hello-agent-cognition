// Naive baseline arm — the FLOOR, not a serious attempt.
//
// Each agent walks to its own nearest unexplored cell with no awareness of
// the others: it will duplicate work and it will collide. It exists so the
// scorecard always shows what coordination is being compared against.
// Replace this file (or add a sibling) with YOUR coordinator to run the
// tournament that matters.

export function coordinate(observations, state) {
  const s = state ?? { adjacency: {}, visited: [] };
  const adjacency = new Map(Object.entries(s.adjacency).map(([k, v]) => [k, new Set(v)]));
  const visited = new Set(s.visited);

  for (const o of observations) {
    visited.add(o.at);
    if (!adjacency.has(o.at)) adjacency.set(o.at, new Set());
    for (const n of o.neighbors || []) {
      adjacency.get(o.at).add(n);
      if (!adjacency.has(n)) adjacency.set(n, new Set());
      adjacency.get(n).add(o.at);
    }
  }

  const decisions = [];
  for (const o of observations) {
    // BFS to this agent's nearest unvisited cell — no coordination at all.
    const prev = new Map([[o.at, null]]);
    const queue = [o.at];
    let goal = null;
    while (queue.length && goal === null) {
      const cur = queue.shift();
      for (const nb of adjacency.get(cur) || []) {
        if (prev.has(nb)) continue;
        prev.set(nb, cur);
        if (!visited.has(nb)) { goal = nb; break; }
        queue.push(nb);
      }
    }
    if (goal === null) {
      decisions.push({ agent_id: o.agent_id, next: null, reason: "nothing_unexplored" });
      continue;
    }
    let step = goal;
    while (prev.get(step) !== o.at) step = prev.get(step);
    decisions.push({ agent_id: o.agent_id, next: step, reason: "greedy_nearest", target: goal });
  }

  return {
    decisions,
    state: {
      adjacency: Object.fromEntries([...adjacency].map(([k, v]) => [k, [...v]])),
      visited: [...visited],
    },
    _tokens: 0,
  };
}

export const meta = { name: "baseline", label: "greedy nearest-frontier (no coordination)", cost: "0 tokens" };
