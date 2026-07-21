// Zero-dependency Cascade client (Node 18+): auth + the two tiers.
//
//   coordinate(observations, state, opts) -> { decisions, state, _tokens: 0 }
//   analyze(payload)                      -> structured risk/advisory (METERED)
//
// Auth: CASCADE_TOKEN if set; otherwise CASCADE_EMAIL/CASCADE_PASSWORD mint a
// bearer token (refreshed once on 401). Reads .env from the repo root so the
// quickstart is `node examples/01_hello_tick/hello.mjs` with no tooling.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
try {
  for (const line of readFileSync(join(ROOT, ".env"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch { /* no .env — rely on the environment */ }

const API = process.env.API_BASE || "https://api.cascadedynamics.ai";
const UA = "hello-agent-cognition/1.0";
let cached = process.env.CASCADE_TOKEN || "";

export async function mintToken() {
  const email = process.env.CASCADE_EMAIL, password = process.env.CASCADE_PASSWORD;
  if (!email || !password) {
    throw new Error("Set CASCADE_EMAIL / CASCADE_PASSWORD (or CASCADE_TOKEN) — see .env.example");
  }
  const tr = await fetch(`${API}/v1/auth/resolve-tenant?email=${encodeURIComponent(email)}`, {
    headers: { "User-Agent": UA },
  });
  const tenant_id = (await tr.json())?.data?.tenant_id;
  if (!tenant_id) throw new Error("resolve-tenant returned no tenant_id — is the account created?");
  const ar = await fetch(`${API}/v1/auth/access-check`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify({ email, password, tenant_id }),
  });
  const tok = (await ar.json())?.data?.access_token;
  if (!tok) throw new Error("access-check returned no access_token — check your password");
  cached = tok;
  return tok;
}

export async function authedFetch(url, init = {}) {
  if (!cached) await mintToken();
  const send = (t) => fetch(url, {
    ...init,
    headers: { ...(init.headers || {}), "User-Agent": UA, Authorization: `Bearer ${t}` },
  });
  let r = await send(cached);
  if (r.status === 401 && !process.env.CASCADE_TOKEN) r = await send(await mintToken());
  return r;
}

// --- Tier 1: deterministic coordination — 0 tokens, call every tick ---------
export async function coordinate(observations, state = null, opts = {}) {
  const r = await authedFetch(`${API}/v1/planner/swarm/coordinate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      observations,
      state,
      share_map: opts.share_map ?? true,
      deconflict: opts.deconflict ?? true,
      reserve: opts.reserve ?? true,
      ...(opts.frame_anchors ? { frame_anchors: opts.frame_anchors } : {}),
      ...(opts.cell_anchors ? { cell_anchors: opts.cell_anchors } : {}),
      ...(opts.stigmergy ? { stigmergy: true } : {}),
    }),
  });
  if (!r.ok) throw new Error(`coordinate ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const d = (await r.json()).data;
  return { decisions: d.decisions || [], state: d.state, _tokens: 0 };
}

// --- Tier 2: LLM judgment — METERED, call on escalation only ----------------
export async function analyze(payload) {
  const r = await authedFetch(`${API}/v1/planner/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!r.ok) throw new Error(`analyze ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).data;
}

export { API };
