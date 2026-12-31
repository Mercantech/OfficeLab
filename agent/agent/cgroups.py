"""Low-cost per-container measurements for Docker hosts with cgroup v2."""

import time
from pathlib import Path

from agent.config import settings


def _pairs(path: Path) -> dict[str, int]:
    return {k: int(v) for k, v in (line.split() for line in path.read_text().splitlines())}


def network_usage(container_id: str, pid: int) -> dict:
    # cgroup.procs inside a private PID namespace only sees the agent itself.
    # Check Docker's cached host PID against its cgroup before reading counters.
    proc = Path(settings.proc_root)
    path = proc / str(pid)
    try:
        if container_id not in (path / "cgroup").read_text() and (proc / "self").readlink().name != str(pid):
            return {}
        lines = (path / "net/dev").read_text().splitlines()[2:]
        rx = tx = 0
        for line in lines:
            name, _, data = line.partition(":")
            if name.strip() != "lo":
                parts = data.split()
                rx += int(parts[0])
                tx += int(parts[8])
        return {"net_rx_bytes": rx, "net_tx_bytes": tx}
    except (OSError, ValueError, IndexError):
        return {}


def _io(path: Path) -> dict:
    try:
        read = written = 0
        rows = (path / "io.stat").read_text().splitlines()
        for row in rows:
            fields = dict(part.split("=", 1) for part in row.split()[1:] if "=" in part)
            read += int(fields.get("rbytes", 0))
            written += int(fields.get("wbytes", 0))
        return {"block_read_bytes": read, "block_write_bytes": written}
    except (OSError, ValueError):
        return {}


class CgroupStats:
    def __init__(self) -> None:
        self.samples: dict[str, tuple[float, int]] = {}

    def collect(self, container_id: str, host_memory: int) -> dict:
        root = Path(settings.sys_root) / "fs/cgroup"
        path = root / "system.slice" / f"docker-{container_id}.scope"
        if not path.is_dir():
            path = root / "docker" / container_id
        try:
            cpu_us = _pairs(path / "cpu.stat")["usage_usec"]
            used = int((path / "memory.current").read_text())
            limit = (path / "memory.max").read_text().strip()
            used = max(0, used - _pairs(path / "memory.stat").get("inactive_file", 0))
            cap = host_memory if limit == "max" else min(int(limit), host_memory)
            pids = int((path / "pids.current").read_text())
        except (OSError, KeyError, ValueError):
            return {}

        data = {"mem_used_bytes": used, "mem_limit_bytes": cap, "pids": pids}
        if cap:
            data["mem_percent"] = round(100 * used / cap, 2)
        now = time.monotonic()
        previous = self.samples.get(container_id)
        self.samples[container_id] = (now, cpu_us)
        if previous and now > previous[0] and cpu_us >= previous[1]:
            # Docker reports 100% per fully utilized logical CPU.
            data["cpu_percent"] = round((cpu_us - previous[1]) / ((now - previous[0]) * 10_000), 2)
        data.update(_io(path))
        return data
