import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import httpx

from agent import collector
from agent.cgroups import CgroupStats, network_usage
from agent.config import settings


class CollectionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.enterContext(patch.multiple(settings, root_fs=tmp.name, proc_root=str(self.root / "proc"),
                                         sys_root=str(self.root / "sys"), collect_docker=True,
                                         docker_sock=str(self.root / "docker.sock")))
        self.enterContext(patch.multiple(collector, _inspections={}, _fallback_stats={}, _cgroups=CgroupStats()))

    def write(self, name, text=""):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def test_host_metrics_and_reserved_blocks(self):
        hostname = self.write("etc/hostname", "test-host\n")
        self.write("etc/os-release", 'PRETTY_NAME="Ubuntu 24.04 LTS"')
        self.write("proc/cpuinfo", "\n\n".join(
            f"processor : {n}\nphysical id : {n//6}\ncore id : {n%6}\ncpu cores : 6" for n in range(12)
        ))
        self.write("proc/meminfo", "MemTotal: 1024 kB\nMemAvailable: 600 kB")
        self.write("proc/1/net/dev", "header\nheader\neth0: 42 0 0 0 0 0 0 0 21\nveth1: 98 0 0 0 0 0 0 0 99")
        self.write("proc/net/dev", "header\nheader\neth0: 5 0 0 0 0 0 0 0 2")
        self.assertEqual(collector.collect_hostname(), "test-host")
        cpu = collector.collect_cpu_info()
        self.assertIn("Ubuntu 24.04 LTS", cpu["os_name"])
        self.assertEqual(cpu["cpu_cores_physical"], 12)
        self.assertEqual(collector.collect_mem(), (424 * 1024, 1024 * 1024))
        self.assertEqual(collector.collect_net_interfaces()[1:], (42, 21))
        with patch.object(collector.psutil, "disk_usage", return_value=SimpleNamespace(
            total=200, used=12, free=178,
        )) as usage:
            disks, used, total = collector.collect_disks()
            usage.assert_called_once_with(str(hostname))
            self.assertEqual((used, total, disks[0]["available_bytes"]), (12, 200, 178))

    def test_cpu_uses_monotonic_delta_and_memory_excludes_inactive_cache(self):
        cgroup = "sys/fs/cgroup/system.slice/docker-test.scope/"
        self.write(cgroup + "cpu.stat", "usage_usec 2000000")
        self.write(cgroup + "memory.current", "1500")
        self.write(cgroup + "memory.max", "max")
        self.write(cgroup + "memory.stat", "inactive_file 500")
        self.write(cgroup + "pids.current", "3")
        self.write(cgroup + "io.stat", "8:1 rbytes=50 wbytes=200\n8:2 rbytes=25 wbytes=90")
        stats = CgroupStats()
        with patch("agent.cgroups.time.monotonic", side_effect=[100, 102, 103]):
            self.assertNotIn("cpu_percent", stats.collect("test", 2000))
            self.write(cgroup + "cpu.stat", "usage_usec 5000000")
            sample = stats.collect("test", 2000)
            self.assertEqual(sample["cpu_percent"], 150)
            self.assertEqual(sample["mem_percent"], 50)
            self.assertEqual(sample["block_write_bytes"], 290)
            self.write(cgroup + "cpu.stat", "usage_usec 0")
            self.assertNotIn("cpu_percent", stats.collect("test", 2000))

    def test_large_fleet_requests_are_bounded_and_details_rotate(self):
        self.write("docker.sock")
        containers = [
            {"Id": f"{n:064x}", "Names": [f"/app-{n}"], "State": "running", "Status": "Up 3 days"}
            for n in range(241)
        ]
        containers[-1].update(State="restarting", Status="Restarting (139)")
        calls = []

        def respond(request):
            calls.append(request.url.path)
            if request.url.path == "/containers/json":
                return httpx.Response(200, json=containers)
            if request.url.path.endswith("/stats"):
                return httpx.Response(200, json={"memory_stats": {"usage": 123}})
            return httpx.Response(200, json={"RestartCount": 2, "State": {"Pid": 555}})

        with patch.object(httpx, "HTTPTransport", side_effect=lambda **kw: httpx.MockTransport(respond)):
            with patch.object(collector._cgroups, "collect", return_value={"mem_used_bytes": 123}):
                samples = collector.collect_containers(1000)
                self.assertEqual(len(samples), 241)
                self.assertEqual(sum(bool(c.get("mem_used_bytes")) for c in samples), 240)
                self.assertEqual(samples[-1]["state"], "restarting")
                self.assertEqual(samples[-1]["restart_count"], 2)
                self.assertFalse(any("_pid" in c for c in samples))
                self.assertEqual(len(calls), 13)
                self.assertFalse(any(path.endswith("/stats") for path in calls))
                samples = collector.collect_containers(1000)
                self.assertEqual(sum(c["restart_count"] == 2 for c in samples), 24)
            calls.clear()
            samples = collector.collect_containers(1000)
            self.assertEqual(len(samples), 241)
            self.assertLessEqual(len(calls), 25)

    def test_network_ignores_reused_host_pids(self):
        self.write("proc/4321/cgroup", "0::/../docker-test.scope")
        self.write("proc/4321/net/dev", "header\nheader\neth0: 42 0 0 0 0 0 0 0 21")
        self.assertEqual(network_usage("test", 4321), {"net_rx_bytes": 42, "net_tx_bytes": 21})
        self.write("proc/4321/cgroup", "0::/../docker-other.scope")
        self.assertEqual(network_usage("test", 4321), {})


if __name__ == "__main__":
    unittest.main()
