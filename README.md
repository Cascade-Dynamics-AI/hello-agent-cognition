# hello-agent-cognition

**Deterministic coordination for agent swarms — as an API call, not an LLM call.**

Your LLM agents generate. Something still has to decide who does what next,
without duplicated work, without collisions, and without burning a model call
per agent per step. That layer is a compute job, not an inference job:

> **LLMs generate, Cascade decides.**

This repo is the 10-minute path from "I have an agent harness" to "Cascade
coordinates my agents deterministically" — plus a tournament arm so you can
grade it against your own coordinator on quality and cost.

Measured from this repo against production (`api.cascadedynamics.ai`):
one coordination tick ≈ **150–200 ms** round-trip, **0 tokens**, and the
server assigns each agent a **distinct** frontier with reservation (no two
agents ever claim the same cell/task in the same tick).

---

## The one idea

Coordination is a *conversation*, not a plan. Every tick:

```
each agent reports {agent_id, at, neighbors}   ← its own narrow view
        ↓
POST /v1/planner/swarm/coordinate              ← merge, allocate, reserve
        ↓
each agent receives one next move              ← informed by everyone's view
```

Cells are **opaque ids**. A cell can be a grid square, a waypoint, a room —
or a task id, a file path, a research thread. The server learns the topology
purely from the adjacency your agents report. It never needs to know what
your domain *is*. See [docs/MAPPING.md](docs/MAPPING.md) for the recipe.

The endpoint is **stateless**: you carry the returned `state` blob between
ticks. That means your orchestration spine can crash, restart, or hand off
mid-run and coordination resumes from the blob
([example 05](examples/05_intermittent_spine/intermittent_spine.mjs)).

## Two tiers, never blurred

| Tier | Endpoint | Cost | Call it |
|---|---|---|---|
| **Coordination** (deterministic) | `POST /v1/planner/swarm/coordinate` | 0 tokens, ~ms | every tick |
| **Judgment** (LLM) | `POST /v1/planner/analyze`, `plan`, `replan` | metered | on escalation |

Intent ("what does *map this room* mean") is an LLM job and happens once.
Coordination ("who goes where, right now") is a compute job and happens
always. Keeping that boundary is what makes per-step coordination affordable.
Details: [docs/TWO_TIERS.md](docs/TWO_TIERS.md).

## Quickstart

You need Node 18+ (or Python 3.9+) and a free Cascade beta account
([cascadedynamics.ai](https://cascadedynamics.ai)). No packages to install —
the clients are zero-dependency.

```bash
git clone https://github.com/Cascade-Dynamics-AI/hello-agent-cognition
cd hello-agent-cognition
cp .env.example .env        # fill in CASCADE_EMAIL / CASCADE_PASSWORD
node examples/01_hello_tick/hello.mjs
```

Expected output: three agents on a toy graph each get a distinct next move,
twice, with the state blob carried between ticks.

## Examples

| # | Run | Shows |
|---|---|---|
| 01 | `node examples/01_hello_tick/hello.mjs` | The whole interface in ~40 lines |
| 02 | `python examples/02_task_swarm/task_swarm.py` | **Non-spatial**: a task DAG as cells; N workers drain it with zero duplicated claims |
| 03 | `node examples/03_research_threads/research_threads.mjs` | "Too many threads to pull, not enough time" — frontier allocation decides which investigation thread each agent pulls next |
| 04 | `node examples/04_escalation/escalation.mjs` | Deterministic loop that escalates to the metered `analyze` endpoint only when stuck |
| 05 | `node examples/05_intermittent_spine/intermittent_spine.mjs` | Kill the orchestrator mid-run; resume coordination from the persisted state blob |
| 06 | `python examples/06_worker_mutex/worker_mutex.py` | **Runner mutex**: claim/release cells as work-item locks — N workers, every item exactly once, every grant signed (the 900/900 benchmark pattern; one `with layer.hold(...)` in the `cascade-dynamics` SDK) |

## The tournament arm

If you run a tournament/helper/escalation harness and want to grade Cascade
against your own coordinator: [adapters/tournament](adapters/tournament/ARM_CONTRACT.md)
defines a stable arm contract —

```
coordinate(observations, state) -> { decisions, state, _tokens }
```

— with our API as one arm and a naive baseline as another. `bench/grade.mjs`
runs any set of arms on the same seeded worlds and scores **quality**
(completion, duplication, collisions) and **cost** ($/decision, tokens).
Latency is *reported but not scored* — a remote API loses a latency race with
in-process code by construction; the interesting question is whether the
decisions are better and cheaper.

```bash
node bench/grade.mjs                 # baseline vs cascade on 5 seeded mazes
```

## When NOT to use this

Honesty section. You don't need this if **all** of the following hold:

- your orchestrator is centralized, always up, and single-writer,
- your agents never duplicate work (you already dedupe claims), and
- you have no attrition (agents never die mid-task, or you handle it).

Swarm-flavored machinery (stigmergy, gossip, trust decay) exists for
*decentralized coordination under degraded comms*. If you have a perfectly
reliable central blackboard, importing those primitives is cargo-culting —
which is why trails/stigmergy are **off by default** here. What a centralized
harness usually *does* still need is the boring triple this API serves every
tick: **merge** (one shared world model), **allocation** (distinct frontiers
per agent), **reservation** (one agent per cell per tick). We built this
because our own agent fleet measured ~22% duplicated work before we added
reservation to its task graph.

## Latency, stated plainly

Every tick is an HTTPS round trip (~150–200 ms measured from a home
connection). If your agents tick faster than ~2 Hz, batch all agents into one
call per tick (the API is fleet-per-call, not agent-per-call — 100 agents is
still one request). If round-trip latency is disqualifying for your loop,
talk to us — an SDK / on-prem option is on the roadmap; the tournament's
quality+cost framing exists precisely so latency doesn't hide the signal.

## Auth

`POST /v1/auth/resolve-tenant` + `/v1/auth/access-check` with your beta
email/password mints a bearer token; the clients handle this (and 401
refresh) for you. Set `CASCADE_TOKEN` directly to skip password auth.
Coordination requires the `planner.coordinate` scope, which beta accounts
have; `analyze`/`plan`/`replan` are metered against your token balance.

## License

MIT — see [LICENSE](LICENSE).
