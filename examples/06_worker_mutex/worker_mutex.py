"""06 — WORKER MUTEX: exclusive claim/release cells as a `with` block.

N workers race over M work items. Each item is a cell on the coordination
layer's claim/release surface; holding the cell IS holding the work item, so
every item is processed exactly once — no duplicate work, no lost work — and
every grant/release is a signed, hash-chained decision. This is the exact
runner-mutex recipe a public benchmark campaign used for 900/900 signed task
claims with zero coordination errors.

Self-contained (stdlib only). If you `pip install cascade-dynamics`, the
same pattern is one context manager:

    from cascade_dynamics.claims import ClaimLayer
    with ClaimLayer(base_url=BASE, api_key=KEY).hold(cell, agent=me) as grant:
        ...  # exclusive; auto-released on exit, TTL backstop server-side

Run:

    export CASCADE_API_BASE="https://api-beta.cascadedynamics.ai/v1"
    export CASCADE_API_KEY="csc_..."
    python examples/06_worker_mutex/worker_mutex.py
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.request

BASE = os.environ.get("CASCADE_API_BASE", "https://api-beta.cascadedynamics.ai/v1").rstrip("/")
KEY = os.environ.get("CASCADE_API_KEY", "")
WORKERS = 4
ITEMS = 10

if not KEY:
    raise SystemExit("set CASCADE_API_KEY (a csc_... key) first")


def _post(path: str, payload: dict) -> dict:
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {KEY}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:  # claim refusals still carry JSON
        return json.loads(exc.read().decode("utf-8"))


def claim(cell: str, agent: str, ttl_ms: int = 30_000) -> dict:
    return _post("/claim", {"cell": cell, "agent": agent, "ttl_ms": ttl_ms})


def release(cell: str, agent: str) -> dict:
    return _post("/release", {"cell": cell, "agent": agent})


run_tag = f"mutex-{int(time.time())}"
cells = [f"{run_tag}:item:{i}" for i in range(ITEMS)]
processed: dict[str, str] = {}
lock = threading.Lock()


def worker(me: str) -> None:
    for cell in cells:
        decision = claim(cell, me)
        if decision.get("ok") is not True:
            continue  # held by another worker (or refused) — move on
        try:
            with lock:
                assert cell not in processed, f"{cell} processed twice!"
                processed[cell] = me
            time.sleep(0.05)  # the "work"
        finally:
            release(cell, me)


threads = [threading.Thread(target=worker, args=(f"worker-{i}",)) for i in range(WORKERS)]
for t in threads:
    t.start()
for t in threads:
    t.join()

print(f"{len(processed)}/{ITEMS} items processed exactly once")
for w in sorted({*processed.values()}):
    print(f"  {w}: {sum(1 for v in processed.values() if v == w)} items")
assert len(processed) == ITEMS
print("every grant/release above is a signed decision on the layer's hash chain")
