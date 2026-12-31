import json
import time
import unittest
from collections import deque
from unittest.mock import patch
from uuid import uuid4

import httpx
from pydantic import ValidationError

from agent import operations as ops
from agent.config import settings


def frame(data, stream=1):
    return bytes([stream, 0, 0, 0]) + len(data).to_bytes(4, "big") + data


class OperationTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.multiple(
            settings, hub_url="https://office.example", server_id="host-a", agent_api_key="test-key",
            collect_docker=True, officelab_log_containers="web, portal", officelab_restart_containers="web",
        ))
        self.cid = "abc12345" * 8
        self.job = {
            "id": str(uuid4()), "action": "restart", "lines": 100, "target": self.cid[:12],
            "name": "web", "expires_at": time.time() + 15,
        }
        self.inspect = {
            "Name": "/web", "Id": self.cid, "Config": {"Image": "test:web", "Tty": False},
            "State": {"Status": "running"},
        }
        self.calls, self.results, self.seen = [], [], deque()
        self.logs = b""
        self.hub = self.enterContext(httpx.Client(
            transport=httpx.MockTransport(self.hub_request), base_url="https://office.example/api/operations/",
        ))
        self.docker = self.enterContext(httpx.Client(
            transport=httpx.MockTransport(self.docker_request), base_url="http://docker",
        ))

    def hub_request(self, request):
        data = json.loads(request.content)
        if request.url.path == "/api/operations/poll":
            self.assertEqual(data, {"server_id": "host-a"})
            return httpx.Response(200, json={"job": self.job})
        self.assertEqual(request.url.path, "/api/operations/result")
        self.results.append(data)
        return httpx.Response(204)

    def docker_request(self, request):
        self.calls.append((request.method, request.url.path, dict(request.url.params)))
        if request.url.path.endswith("/json"):
            return httpx.Response(200, json=self.inspect)
        if request.url.path.endswith("/logs"):
            return httpx.Response(200, content=self.logs)
        return httpx.Response(204)

    def poll(self):
        ops.poll(self.hub, self.docker, self.seen)

    def test_requires_exact_opt_in_and_https(self):
        for values in ({"collect_docker": False}, {"hub_url": "http://office.example"},
                       {"officelab_log_containers": "*, web-*"}, {"officelab_log_containers": ""}):
            with patch.multiple(settings, **values):
                self.assertFalse(ops.enabled())
                self.assertFalse(any(ops.capabilities("web", "app", None, "running").values()))
        self.assertEqual(ops.capabilities("portal", "app", None, "running"),
                         {"can_logs": True, "can_restart": False})
        self.assertFalse(any(ops.capabilities("web-1", "app", None, "running").values()))
        for protected in ("twingate", "auth-1", "officelab-agent", "watchtower", "vault"):
            self.assertFalse(any(ops.capabilities("web", f"ghcr.io/a/{protected}:1", None, "running").values()))
        for infra in ("postgres", "redis", "proxy", "broker", "db", "traefik"):
            self.assertFalse(ops.capabilities("web", infra, None, "running")["can_restart"])

    def test_project_prefix_does_not_hide_compose_app(self):
        name = "postgres-lab-portal-1"
        labels = {"com.docker.compose.project": "postgres-lab", "com.docker.compose.service": "portal"}
        with patch.multiple(settings, officelab_log_containers=name, officelab_restart_containers=name):
            self.assertTrue(ops.capabilities(name, "postgres-lab-portal:1", labels, "running")["can_restart"])
            self.assertFalse(ops.capabilities(name, "postgres:16", labels, "running")["can_restart"])

    def test_only_one_restart_by_full_id(self):
        self.poll()
        self.poll()
        self.assertEqual(self.calls, [
            ("GET", f"/containers/{self.cid[:12]}/json", {}),
            ("POST", f"/containers/{self.cid}/restart", {"t": "10"}),
            ("GET", f"/containers/{self.cid}/json", {}),
        ])
        self.assertEqual(self.results, [
            {"server_id": "host-a", "id": self.job["id"], "ok": True, "error": None, "output": ""},
        ])

    def test_recheck_live_identity_image_permissions_and_state(self):
        original = self.inspect
        for changed in ({"Id": "c" * 64}, {"Name": "/replaced"}, {"State": {"Status": "exited"}},
                        {"Config": {"Image": "postgres:16"}}, {"Config": {"Image": "auth"}}):
            self.inspect = original | changed
            self.job["id"] = str(uuid4())
            self.poll()
            self.assertEqual(self.results[-1]["error"], "denied")
        self.inspect = original | {"Name": "/portal"}
        self.job.update(id=str(uuid4()), name="portal")
        self.poll()
        self.assertEqual(self.results[-1]["error"], "denied")
        self.assertTrue(all(call[0] == "GET" for call in self.calls))

    def test_malformed_and_expired_calls_never_reach_docker(self):
        original = self.job
        for bad in ({"id": "bad"}, {"action": "exec"}, {"name": "*"}, {"command": "ignored"},
                    {"target": "../other"}, {"lines": 500}, {"expires_at": "never"}):
            self.job = original | bad
            with self.assertRaises(ValidationError):
                self.poll()
        self.job = original | {"expires_at": time.time() - 1}
        self.poll()
        self.assertEqual(self.results[-1]["error"], "timeout")
        self.assertFalse(self.calls)

    def test_logs_are_demultiplexed_and_filtered_before_upload(self):
        self.job.update(action="logs", lines=50)
        self.logs = (frame(b"\x1b[32mhello\x1b[0m\npassword=a-secret\n") +
                     frame(b'{"token": "b-secret"}\nBearer c-secret\ntest-key\n', 2) +
                     frame(b"postgres://db:d-secret@host/db\n"))
        self.poll()
        self.assertEqual(self.calls[-1][2]["tail"], "50")
        self.assertEqual(self.calls[-1][2]["follow"], "0")
        out = self.results[0]["output"]
        self.assertTrue(out.startswith("hello\n"))
        self.assertNotIn("secret", out)
        self.assertNotIn("test-key", out)

    def test_bounded_utf8_tty_tail_and_invalid_frames(self):
        self.job["action"] = "logs"
        self.inspect["Config"]["Tty"] = True
        self.logs = ("ø" * 20000 + "end").encode()
        self.poll()
        self.assertTrue(self.results[-1]["output"].endswith("end"))
        self.assertLessEqual(len(self.results[-1]["output"].encode()), 32768)
        self.inspect["Config"]["Tty"] = False
        for invalid in (frame(b"sensitive")[:-1], b"x" * (1024 * 1024 + 1)):
            self.job["id"] = str(uuid4())
            self.logs = invalid
            self.poll()
            self.assertEqual(self.results[-1]["error"], "failed")
            self.assertEqual(self.results[-1]["output"], "")
