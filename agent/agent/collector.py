from __future__ import annotations

import os
import socket
import time
from pathlib import Path

import psutil

from agent.config import settings


def _read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="ignore")


def _proc_path(*parts: str) -> Path:
    return Path(settings.proc_root).joinpath(*parts)


def collect_uptime_seconds() -> int:
    try:
        uptime_line = _read_text(_proc_path("uptime")).split()
        return int(float(uptime_line[0]))
    except Exception:
        try:
            return int(time.time() - psutil.boot_time())
        except Exception:
            return 0


def collect_load() -> tuple[float, float, float]:
    try:
        loadavg = _read_text(_proc_path("loadavg")).split()
        return float(loadavg[0]), float(loadavg[1]), float(loadavg[2])
    except Exception:
        getloadavg = getattr(os, "getloadavg", None)
        if callable(getloadavg):
            load = getloadavg()
            return float(load[0]), float(load[1]), float(load[2])
        # Windows / environments without loadavg
        return 0.0, 0.0, 0.0


def collect_mem() -> tuple[int, int]:
    # Prefer host /proc/meminfo when mounted
    meminfo = _proc_path("meminfo")
    if meminfo.exists():
        total = available = 0
        for line in _read_text(meminfo).splitlines():
            if line.startswith("MemTotal:"):
                total = int(line.split()[1]) * 1024
            elif line.startswith("MemAvailable:"):
                available = int(line.split()[1]) * 1024
        if total > 0:
            used = max(0, total - available)
            return used, total
    mem = psutil.virtual_memory()
    return int(mem.used), int(mem.total)


def collect_net() -> tuple[int, int]:
    rx = tx = 0
    net_dev = _proc_path("net", "dev")
    if net_dev.exists():
        for line in _read_text(net_dev).splitlines()[2:]:
            if ":" not in line:
                continue
            name, rest = line.split(":", 1)
            iface = name.strip()
            if iface == "lo":
                continue
            parts = rest.split()
            if len(parts) >= 9:
                rx += int(parts[0])
                tx += int(parts[8])
        return rx, tx
    counters = psutil.net_io_counters()
    return int(counters.bytes_recv), int(counters.bytes_sent)


def collect_disks() -> tuple[list[dict], int, int]:
    disks: list[dict] = []
    root = settings.root_fs.rstrip("/") or "/"
    # Primary root filesystem (host mount when ROOT_FS=/host)
    try:
        usage = psutil.disk_usage(root if root != "/" else "/")
        mount = "/"
        disks.append(
            {
                "mount": mount,
                "used_bytes": int(usage.used),
                "total_bytes": int(usage.total),
            }
        )
        return disks, int(usage.used), int(usage.total)
    except Exception:
        usage = psutil.disk_usage("/")
        disks.append(
            {
                "mount": "/",
                "used_bytes": int(usage.used),
                "total_bytes": int(usage.total),
            }
        )
        return disks, int(usage.used), int(usage.total)


def collect_cpu_percent() -> float:
    # Short sample for approximate current usage
    return float(psutil.cpu_percent(interval=1.0))


def collect_metrics() -> dict:
    hostname = socket.gethostname()
    cpu = collect_cpu_percent()
    ram_used, ram_total = collect_mem()
    disks, disk_used, disk_total = collect_disks()
    load_1, load_5, load_15 = collect_load()
    uptime = collect_uptime_seconds()
    net_rx, net_tx = collect_net()
    payload = {
        "server_id": settings.server_id,
        "hostname": hostname,
        "cpu_percent": round(cpu, 2),
        "ram_used_bytes": ram_used,
        "ram_total_bytes": ram_total,
        "disk_used_bytes": disk_used,
        "disk_total_bytes": disk_total,
        "load_1": load_1,
        "load_5": load_5,
        "load_15": load_15,
        "uptime_seconds": uptime,
        "net_rx_bytes": net_rx,
        "net_tx_bytes": net_tx,
        "disks": disks,
    }
    if settings.display_name.strip():
        payload["display_name"] = settings.display_name.strip()
    return payload
