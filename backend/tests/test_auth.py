import json
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app.api import deps
from app.api.routes import operations, servers
from app.config import Settings, settings
from app.main import app
from app.schemas.metrics import ContainerInfo, ServerDetail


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


@pytest.fixture
def controls(api, monkeypatch):
    a, b = [secrets.token_urlsafe(32) for _ in range(2)]
    monkeypatch.setattr(settings, "agent_keys_json", {"one": SecretStr(a), "two": SecretStr(b)})
    monkeypatch.setattr(settings, "operations_allowed_subs", settings.auth_allowed_subs)
    monkeypatch.setattr(settings, "ssh_targets_json", {"one": "user@machine"})
    for field in ("_last_poll", "_last_restart", "_pending"):
        monkeypatch.setattr(operations, field, {})
    item = ContainerInfo(id="123456abcdef", name="web-1", state="running", can_logs=True, can_restart=True)
    machine = ServerDetail(id="one", hostname="host", display_name=None, online=True,
                           last_seen_at=None, containers=[item])
    monkeypatch.setattr(operations.metrics, "get_server", lambda db, sid: deepcopy(machine))
    return SimpleNamespace(
        path="/api/servers/one/operations", machine=machine,
        request={"target": item.id, "name": item.name, "action": "logs", "lines": 50},
        headers={"X-API-Key": a}, other={"X-API-Key": b},
    )


def test_operations_reject_unauthorized_or_unsafe_requests(api, bearer, controls, monkeypatch):
    c = controls
    owner = bearer()
    def perform(**extra):
        return api.post(c.path, headers=owner, json={**c.request, **extra}).status_code

    for headers in [{}, c.headers]:
        assert api.post(c.path, headers=headers, json=c.request).status_code == 401
    assert api.post(c.path, headers=bearer(sub=str(uuid4())), json=c.request).status_code == 403
    assert api.post("/api/operations/poll", headers=owner, json={"server_id": "one"}).status_code == 401
    assert api.post("/api/operations/poll", headers=c.other, json={"server_id": "one"}).status_code == 403
    assert perform() == 409  # no management heartbeat
    api.post("/api/operations/poll", headers=c.headers, json={"server_id": "one"}).raise_for_status()
    assert perform(action="exec") == perform(target="../container") == perform(lines=1000) == 422
    assert perform(command="test") == perform(confirm="yes") == 422
    assert perform(name="sibling") == perform(action="restart") == 409
    c.machine.containers[0].can_restart = False
    assert perform(action="restart", confirm=True) == 403
    c.machine.containers[0].can_logs = False
    assert perform() == 403
    c.machine.online = False
    assert perform() == 409
    monkeypatch.setattr(settings, "operations_allowed_subs", "")
    assert perform() == 403
    assert not operations._pending


def test_operations_are_scoped_one_shot_and_confirmed(api, bearer, controls, caplog):
    c, owner = controls, bearer()
    def poll(headers=c.headers, sid="one"):
        return api.post("/api/operations/poll", headers=headers, json={"server_id": sid}).json()["job"]
    def finish(headers=c.headers, **overrides):
        return api.post("/api/operations/result", headers=headers, json={**result, **overrides})

    assert poll() is None
    detail = api.get("/api/servers/one", headers=owner).json()
    assert detail["operations_online"] and detail["ssh_target"] == "user@machine"
    caplog.set_level("INFO", logger="uvicorn.error")
    for action in ["logs", "restart"]:
        request = {**c.request, "action": action, "confirm": action == "restart"}
        with ThreadPoolExecutor(1) as pool:
            waiting = pool.submit(api.post, c.path, headers=owner, json=request)
            for _ in range(100):
                if "one" in operations._pending:
                    break
                time.sleep(.01)
            assert poll(c.other, "two") is None
            job = poll()
            assert job["target"] == request["target"] and job["action"] == action
            assert "confirm" not in job and job["expires_at"] > time.time()
            assert poll() is None
            assert api.post(c.path, headers=owner, json=request).status_code == 409
            output = "sensitive sample" if action == "logs" else ""
            result = dict(id=job["id"], server_id="one", ok=True, output=output)
            assert finish(c.other).status_code == 403
            assert finish(c.other, server_id="two").status_code == 409
            assert finish(id=str(uuid4())).status_code == 409
            assert finish(output="ø" * 20000).status_code == 422
            if action == "restart":
                assert finish(output="unexpected").status_code == 422
            finish().raise_for_status()
            response = waiting.result(timeout=3)
            assert response.json() == {"output": output}
            assert "no-store" in response.headers["Cache-Control"]
            assert finish().status_code == 409
            assert not operations._pending
    assert api.post(c.path, headers=owner, json=request).status_code == 429
    assert "action=restart" in caplog.text and "sensitive sample" not in caplog.text


def test_unclaimed_operation_expires(api, bearer, controls, monkeypatch):
    c = controls
    monkeypatch.setattr(operations, "CLAIM_SECONDS", 0.02)
    operations._last_poll["one"] = time.monotonic()
    response = api.post(c.path, headers=bearer(), json={**c.request, "action": "restart", "confirm": True})
    assert response.status_code == 504
    assert not operations._pending
    assert not operations._last_restart
