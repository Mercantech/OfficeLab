import json
import secrets
import time
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app.api import deps
from app.api.routes import servers
from app.config import Settings, settings
from app.main import app


@pytest.fixture(scope="module")
def signing_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def api(monkeypatch, signing_key):
    owner = str(uuid4())
    monkeypatch.setattr(settings, "auth_allowed_subs", owner)
    public = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(signing_key.public_key()))
    key = jwt.PyJWK.from_dict({**public, "kid": "office-test", "alg": "RS256", "use": "sig"})
    monkeypatch.setattr(deps.jwks, "get_signing_keys", lambda: [key])
    # Do not enter the app lifespan: these tests need neither the DB nor scheduled jobs.
    return TestClient(app)


@pytest.fixture
def bearer(api, signing_key):
    def issue(*, key=signing_key, kid="office-test", **overrides):
        claims = {
            "iss": settings.auth_issuer,
            "aud": settings.auth_audience,
            "exp": int(time.time()) + 120,
            "sub": settings.auth_allowed_subs,
            **overrides,
        }
        token = jwt.encode(claims, key, algorithm="RS256", headers={"kid": kid} if kid else {})
        return {"Authorization": f"Bearer {token}"}

    return issue


@pytest.mark.parametrize("path", [
    "/api/session", "/api/servers", "/api/servers/one", "/api/servers/one/history",
    "/api/compare?ids=one,two", "/api/alerts", "/api/checks",
])
def test_all_dashboard_routes_require_login(api, path):
    response = api.get(path)
    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"
    assert "no-store" in response.headers["Cache-Control"]


def test_owner_only_and_empty_allowlist_denies_access(api, bearer, monkeypatch):
    auth = bearer()
    assert api.get("/health").status_code == 200
    assert api.get("/api/session", headers=auth).json() == {"authenticated": True}
    assert api.get("/api/servers", headers=bearer(sub=str(uuid4()))).status_code == 403
    monkeypatch.setattr(settings, "auth_allowed_subs", "")
    assert api.get("/api/session", headers=auth).status_code == 403


def test_invalid_access_tokens(api, bearer):
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    for headers in [
        bearer(key=other_key), bearer(kid="unknown"), bearer(kid=None),
        bearer(exp=0), bearer(exp=None), bearer(sub="invalid"), bearer(aud="other"),
        bearer(iss="https://invalid.example"), {"Authorization": "Bearer invalid"},
    ]:
        assert api.get("/api/session", headers=headers).status_code == 401


def test_agent_keys_are_bound_to_single_server(api, bearer, monkeypatch):
    keys = {server: SecretStr(secrets.token_urlsafe(32)) for server in ("one", "two")}
    monkeypatch.setattr(settings, "agent_keys_json", keys)
    monkeypatch.setattr(
        servers.metrics_service, "ingest_metrics", lambda db, payload: SimpleNamespace(id=payload.server_id)
    )
    payload = {"server_id": "one", "hostname": "test"}
    headers = {"X-API-Key": keys["one"].get_secret_value()}
    for invalid in [{}, bearer(), {"X-API-Key": "change_me_agent_key"}]:
        assert api.post("/api/ingest", json=payload, headers=invalid).status_code == 401
    assert api.get("/api/servers", headers=headers).status_code == 401
    assert api.post("/api/ingest", json=payload, headers=headers).status_code == 202
    payload["server_id"] = "two"
    assert api.post("/api/ingest", json=payload, headers=headers).status_code == 403


def test_weak_or_shared_agent_keys_rejected(monkeypatch):
    key = secrets.token_urlsafe(32)
    for keys in [{"one": "change_me_agent_key"}, {"one": key, "two": key}]:
        monkeypatch.setenv("AGENT_KEYS_JSON", json.dumps(keys))
        with pytest.raises(ValidationError):
            Settings(_env_file=None)
