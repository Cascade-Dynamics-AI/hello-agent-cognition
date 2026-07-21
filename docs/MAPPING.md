# Mapping YOUR domain onto cells and adjacency

The coordination API never learns what your domain is. It sees three things
per agent per tick — `at` (an opaque id), `neighbors` (more opaque ids), and
optionally `blocked` — and returns one `next` per agent. Everything else is
your mapping. This doc is the recipe.

## The contract, precisely

- A **cell** is any string your domain can treat as an id. Two observations
  mentioning the same string are talking about the same place/thing.
- **Adjacency is discovered, not declared.** You report only the neighbors an
  agent can currently see/reach from where it is. The server accumulates
  those fragments into one graph. There is no "upload the map" call — the map
  *is* the accumulated reports, which is why partial observability works.
- **Visiting = an agent was `at` that cell.** Coverage, in whatever sense
  your domain means it.
- **`blocked`** — report ids the agent tried and failed to enter (a locked
  door, a refused task) so the allocator stops re-issuing an impossible
  target.
- What the server does with it every tick: **merge** all reports into one
  world model, **allocate** each agent a distinct frontier (a known cell not
  yet visited), **reserve** each `next` so no two agents get the same cell in
  the same tick.

## Recipes

### 1. Spatial (the native case)
Cells = grid indices / waypoint ids / room names / H3 tiles. Neighbors =
physically reachable cells. This is classic frontier exploration; nothing to
adapt.

### 2. Task DAG (build systems, ETL, ticket queues)
Cells = task ids. Neighbors = dependency edges (both directions is fine —
the graph is topological, not directional flow). Visiting = completing the
task. Reservation ⇒ no two workers ever claim the same task in a tick;
allocation ⇒ workers spread across distinct unfinished branches instead of
clumping on the same subtree. Working example:
[examples/02_task_swarm](../examples/02_task_swarm/task_swarm.py).

**Gotcha:** if a task must not start before its parents complete, enforce
that gate in YOUR executor (don't report a not-yet-ready task as a neighbor
until it is ready). The coordinator allocates over what you report; readiness
is domain semantics and stays on your side.

### 3. Research / investigation threads (LLM agent harnesses)
Cells = questions or threads. Neighbors = follow-ups discovered by
investigating (you only learn a question's children by answering it — which
is exactly partial observability). Visiting = an agent ran its LLM call on
that thread. The coordinator answers the only question the LLM shouldn't:
*which thread does each agent pull next?* Working example:
[examples/03_research_threads](../examples/03_research_threads/research_threads.mjs).

### 4. Files / code sweep (migrations, audits, mass refactors)
Cells = file paths (or module ids). Neighbors = import edges, directory
siblings, or "same subsystem" links — any structure that makes *nearby* mean
*related*. Visiting = the file has been processed. Reservation is the whole
point here: it is the fix for N parallel agents editing the same file. (We
measured ~22% duplicated work in our own uncoordinated agent fleet; this
mapping is how we closed it.)

### 5. Mixed fleets
Add `platform: "<class>"` per observation when different agents can traverse
different edges (an aerial unit vs a ground unit; a GPU worker vs a CPU
worker). Knowledge pools globally; traversability is respected per class.

## Frames (only if your agents disagree about ids)

If every agent uses the same id space — one blackboard, one task queue —
ignore frames entirely (default `"global"`, everything pools; this is the
right call for centralized harnesses). Frames exist for the case where each
agent numbers the world from its own origin (per-robot SLAM): declare
`frame: <agent_id>` per observation, and supply `frame_anchors` /
`cell_anchors` when you know two frames correspond. Isolating frames on an
already-aligned fleet measurably slows it down — don't send frames you don't
need.

## Sizing and cadence

- **One call per tick for the whole fleet**, not per agent. 100 agents is
  one request.
- The `state` blob grows with the discovered graph (roughly O(cells+edges)).
  Toy graphs: under 1 KB. Persist it (example 05) and pass it back verbatim;
  don't parse it — its internals are not a contract.
- Tick when something changed (an agent finished/moved), not on a timer, and
  batch: the server allocates over everything you report in the call.
