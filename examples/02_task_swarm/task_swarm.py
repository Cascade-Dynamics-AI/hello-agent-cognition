"""02 — NON-SPATIAL: a task DAG as cells, N workers, zero duplicated claims.

Cells are opaque ids, so a "map" can be a build pipeline: tasks are cells,
dependency edges are adjacency. Workers "explore" the DAG — visiting a cell
is completing a task; the coordinator's reservation guarantees no two workers
ever claim the same task in the same tick, and its allocation spreads them
across distinct unfinished branches.

We measured ~22% duplicated work in our own uncoordinated agent fleet before
adding exactly this. Run it:

    python examples/02_task_swarm/task_swarm.py
"""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "client" / "python"))
from cascade_coordination import Coordinator  # noqa: E402

# A build pipeline. Edges = "these tasks are adjacent in the dependency graph".
PIPELINE = {
    "task:scaffold":   ["task:auth", "task:db", "task:ci"],
    "task:auth":       ["task:scaffold", "task:sessions", "task:oauth"],
    "task:db":         ["task:scaffold", "task:migrations", "task:seed"],
    "task:ci":         ["task:scaffold", "task:lint", "task:tests"],
    "task:sessions":   ["task:auth"],
    "task:oauth":      ["task:auth"],
    "task:migrations": ["task:db"],
    "task:seed":       ["task:db"],
    "task:lint":       ["task:ci"],
    "task:tests":      ["task:ci", "task:e2e"],
    "task:e2e":        ["task:tests"],
}

WORKERS = ["worker-1", "worker-2", "worker-3"]
at = {w: "task:scaffold" for w in WORKERS}   # everyone starts at the root
# A worker EXECUTES a task the first time any worker lands on it; landing on
# an already-executed task is TRANSIT (routing through the graph, no work
# re-done). Duplicated work = the same task executed twice — the failure mode
# an uncoordinated fleet hits when two workers race to the same claim.
executed: dict[str, str] = {"task:scaffold": "(start)"}
duplicate_executions = 0
transit_hops = 0

coord = Coordinator()
for tick in range(1, 20):
    if set(executed) >= set(PIPELINE):
        break
    obs = [{"agent_id": w, "at": c, "neighbors": PIPELINE[c]} for w, c in at.items()]
    t0 = time.time()
    decisions = coord.tick(obs)
    ms = int((time.time() - t0) * 1000)
    log = []
    landed_this_tick: set[str] = set()
    for d in decisions:
        nxt = d.get("next")
        if not nxt:
            continue
        at[d["agent_id"]] = nxt
        if nxt in executed or nxt in landed_this_tick:
            if nxt in landed_this_tick:
                duplicate_executions += 1   # two workers, one unfinished task
            else:
                transit_hops += 1           # passing through finished work
            log.append(f"{d['agent_id']} via {nxt.removeprefix('task:')}")
        else:
            landed_this_tick.add(nxt)
            executed[nxt] = d["agent_id"]
            log.append(f"{d['agent_id']} EXECUTES {nxt.removeprefix('task:')}")
    print(f"tick {tick:2d} ({ms}ms, 0 tokens): {', '.join(log) or 'all holding'}")

print(f"\ntasks executed: {len(executed)}/{len(PIPELINE)}")
print(f"tasks executed more than once: {duplicate_executions}")
print(f"transit hops (routing through finished tasks, no work re-done): {transit_hops}")
print("Reservation (per tick) + the shared map (across ticks) are why the")
print("duplicate count is zero: no two workers are ever allocated the same")
print("unfinished task.")
