"""Zero-dependency Cascade client (Python 3.9+, stdlib only).

    coord = Coordinator()
    result = coord.tick(observations)     # carries state between ticks for you

Auth: CASCADE_TOKEN if set; otherwise CASCADE_EMAIL/CASCADE_PASSWORD mint a
bearer token (refreshed once on 401). Reads .env from the repo root.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

_ROOT = Path(__file__).resolve().parents[2]
_env_file = _ROOT / ".env"
if _env_file.exists():
    for _line in _env_file.read_text().splitlines():
        if "=" in _line and not _line.lstrip().startswith("#"):
            _k, _, _v = _line.partition("=")
            os.environ.setdefault(_k.strip(), _v.strip())

API = os.environ.get("API_BASE", "https://api.cascadedynamics.ai")
UA = "hello-agent-cognition/1.0"


def _post(url: str, body: dict, token: Optional[str] = None) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "User-Agent": UA,
                 **({"Authorization": f"Bearer {token}"} if token else {})},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


def mint_token() -> str:
    email = os.environ.get("CASCADE_EMAIL")
    password = os.environ.get("CASCADE_PASSWORD")
    if not email or not password:
        raise RuntimeError("Set CASCADE_EMAIL / CASCADE_PASSWORD (or CASCADE_TOKEN) — see .env.example")
    q = urllib.parse.quote(email)
    with urllib.request.urlopen(
        urllib.request.Request(f"{API}/v1/auth/resolve-tenant?email={q}", headers={"User-Agent": UA}),
        timeout=30,
    ) as r:
        tenant_id = json.load(r).get("data", {}).get("tenant_id")
    if not tenant_id:
        raise RuntimeError("resolve-tenant returned no tenant_id — is the account created?")
    data = _post(f"{API}/v1/auth/access-check",
                 {"email": email, "password": password, "tenant_id": tenant_id})
    token = data.get("data", {}).get("access_token")
    if not token:
        raise RuntimeError("access-check returned no access_token — check your password")
    return token


class Coordinator:
    """Tier 1 — deterministic coordination. 0 tokens; call every tick.

    Holds the bearer token and the state blob between ticks. The SERVER does
    the merging/allocation/reservation; this object just carries the memory —
    persist `self.state` yourself if your process might die (see example 05).
    """

    def __init__(self, *, share_map: bool = True, deconflict: bool = True,
                 reserve: bool = True, stigmergy: bool = False,
                 state: Optional[Dict[str, Any]] = None):
        self._token = os.environ.get("CASCADE_TOKEN") or ""
        self.opts = {"share_map": share_map, "deconflict": deconflict,
                     "reserve": reserve, "stigmergy": stigmergy}
        self.state: Optional[Dict[str, Any]] = state

    def _call(self, path: str, body: dict) -> dict:
        if not self._token:
            self._token = mint_token()
        try:
            return _post(f"{API}{path}", body, self._token)
        except urllib.error.HTTPError as e:
            if e.code == 401 and not os.environ.get("CASCADE_TOKEN"):
                self._token = mint_token()
                return _post(f"{API}{path}", body, self._token)
            raise RuntimeError(f"{path} {e.code}: {e.read()[:200]!r}") from e

    def tick(self, observations: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """One round: observations in, one decision per agent out."""
        out = self._call("/v1/planner/swarm/coordinate",
                         {"observations": observations, "state": self.state, **self.opts})
        data = out.get("data", {})
        self.state = data.get("state")
        return data.get("decisions", [])

    # --- Tier 2: LLM judgment — METERED, call on escalation only -------------
    def analyze(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        return self._call("/v1/planner/analyze", payload).get("data", {})
