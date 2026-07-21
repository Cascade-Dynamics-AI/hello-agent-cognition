// Cascade production API as a tournament arm.
//
// Stateless by design: the harness carries the world model between ticks; the
// SERVER does the merging, allocation and reservation. 0 tokens per tick —
// the tick is deterministic graph work, not an inference call.
import { coordinate as apiCoordinate } from "../../client/node/coordination.mjs";

export async function coordinate(observations, state) {
  // Declare per-agent frames ONLY if the caller says frames diverge (each
  // agent running its own SLAM/origin). On an aligned fleet, isolating frames
  // partitions the shared map and measurably slows everyone down — so pooled
  // is the default and isolation is opt-in via observation.frame.
  const framesDiverge = observations.some((o) => o.frame);
  const framed = framesDiverge
    ? observations.map((o) => (o.frame ? o : { ...o, frame: o.agent_id }))
    : observations;
  return apiCoordinate(framed, state);
}

export const meta = { name: "cascade", label: "Cascade production API", cost: "0 tokens/tick" };
