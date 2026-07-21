# Two tiers: deterministic coordination vs LLM judgment

The single most important design rule in this repo — and the reason
"coordination as an API" is affordable at all — is that the two tiers never
blur.

## Tier 1 — coordination (deterministic)

`POST /v1/planner/swarm/coordinate`

Graph search plus conflict resolution: merge every agent's report into one
world model, allocate distinct frontiers, reserve next cells. Microseconds of
server compute, **0 tokens**, same answer every time for the same input.
Call it every tick, forever. An LLM call per agent per step would be slower
than the agents, cost more than the mission, and be non-reproducible.

Properties you can build on:
- **Deterministic** — replayable; a tick is a pure function of
  (observations, state, policy flags).
- **Stateless server** — you carry `state`; any replica serves any tick;
  your spine can die and resume (example 05).
- **Policy-ablatable** — `share_map` / `deconflict` / `reserve` flags let you
  run your own mission with a primitive switched off and measure exactly what
  it was worth to you.

## Tier 2 — judgment (LLM, metered)

`POST /v1/planner/analyze` · `plan` · `replan`

Calibrated risk scoring, advisory next objectives, delta replanning —
LLM-backed, seconds not milliseconds, metered against your token balance,
and every response carries `confidence` and `requires_human_approval` so you
can gate autonomy however your safety model demands.

Call these on **events**, not ticks:
- coordination reports nothing left to allocate but the objective is unmet
  (stuck/walled — example 04),
- risk conditions you can't score deterministically (unknown contact,
  attrition spike),
- a human asks "should we really do this?" before a costly commit,
- conditions changed enough that the current plan needs a delta (`replan`).

## The boundary in one line

**Intent is an LLM job and happens once; coordination is a compute job and
happens always.**

Classifying what "map this room" or "drain this build queue" *means* is
inference. Deciding who goes where *right now*, five hundred times in a row,
is not. Route each question to the tier that's built for it and the cost
model stays sane: your per-tick spend is zero, and your token spend tracks
the number of *judgment calls* your mission actually needed.

| | Tier 1: coordinate | Tier 2: analyze / plan / replan |
|---|---|---|
| Nature | deterministic graph work | LLM reasoning |
| Latency | ~ms server-side (+ round trip) | seconds |
| Cost | 0 tokens | metered |
| Cadence | every tick | on escalation |
| Reproducible | yes, exactly | no (reasoning) |
| Output | one `next` per agent | risk, advisory, plan deltas, rationale |
