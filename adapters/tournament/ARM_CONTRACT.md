# The arm contract

An **arm** is one coordinator competing in a tournament. Any harness that can
call this signature can grade Cascade against its own stack — or against
anything else.

```js
// One round of coordination. Pure in/out; the arm holds no hidden state.
async function coordinate(observations, state) -> { decisions, state, _tokens }

observations : [{ agent_id, at, neighbors: [cell, ...], frame?, platform?, blocked? }, ...]
decisions    : [{ agent_id, next: cell | null, reason?, target? }, ...]
state        : opaque — whatever the arm returned last tick; null on tick 1.
_tokens      : integer — inference tokens this decision cost (0 for
               deterministic arms). This is how cost gets graded.

export const meta = { name, label, cost }   // for scorecards
```

Rules that keep the grading honest:

1. **Cells are opaque.** An arm may not parse cell ids for coordinates or
   semantics. Topology comes only from reported `neighbors`.
2. **State is the only memory.** The harness may serialize `state` to JSON
   between ticks (this also makes crash/resume testable — see example 05).
3. **`_tokens` must be truthful.** LLM-backed arms report real usage.
4. **Latency is reported, never scored.** A remote API loses a latency race
   with in-process code by construction; the question worth asking is whether
   its decisions are better and cheaper. Wall-clock per tick appears in the
   scorecard as information.

## Arms in this repo

| Arm | File | Cost |
|---|---|---|
| Cascade production API | [cascade_arm.mjs](cascade_arm.mjs) | 0 tokens/tick |
| Naive baseline (greedy nearest-frontier, no coordination) | [baseline_arm.mjs](baseline_arm.mjs) | 0 tokens |

Add your own arm as a `.mjs` file exporting the contract, then run:

```bash
node bench/grade.mjs adapters/tournament/cascade_arm.mjs path/to/your_arm.mjs
```

## Scoring (what `bench/grade.mjs` computes)

- **Quality** — ticks to full coverage (capped), duplicated visits, agents
  sent to the same cell in the same tick ("collisions").
- **Cost** — total `_tokens` across the run.
- **Latency** — mean ms/tick, *reported only*.

Escalation-tier calls (`analyze`, `plan`, `replan`) are out of scope for the
arm contract on purpose: the tournament grades the per-tick coordination
decision, not the judgment layer.
