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


def collect_cpu_info() -> dict:
    model = ""
    physical = 0
    logical = 0
    freq_mhz = 0.0

    cpuinfo = _proc_path("cpuinfo")
    if cpuinfo.exists():
        text = _read_text(cpuinfo)
        for line in text.splitlines():
            lower = line.lower()
            if lower.startswith("model name") and ":" in line and not model:
                model = line.split(":", 1)[1].strip()
            elif lower.startswith("cpu cores") and ":" in line and physical == 0:
                try:
                    physical = int(line.split(":", 1)[1].strip())
                except ValueError:
                    pass
            elif lower.startswith("processor") and ":" in line:
                logical += 1
        # Some ARM boards use "Hardware" / "Model"
        if not model:
            for line in text.splitlines():
                if line.lower().startswith("hardware") and ":" in line:
                    model = line.split(":", 1)[1].strip()
                    break
            if not model:
                for line in text.splitlines():
                    if line.lower().startswith("model") and ":" in line:
                        model = line.split(":", 1)[1].strip()
                        break

    if not model:
        try:
            # Windows / fallback
            import platform

            model = platform.processor() or ""
        except Exception:
            model = ""

    if physical <= 0:
        try:
            physical = int(psutil.cpu_count(logical=False) or 0)
        except Exception:
            physical = 0
    if logical <= 0:
        try:
            logical = int(psutil.cpu_count(logical=True) or 0)
        except Exception:
            logical = 0

    try:
        freq = psutil.cpu_freq()
        if freq and freq.current:
            freq_mhz = float(freq.current)
        elif freq and freq.max:
            freq_mhz = float(freq.max)
    except Exception:
        # /sys may be unavailable in container; try cpuinfo
        if cpuinfo.exists():
            for line in _read_text(cpuinfo).splitlines():
                if line.lower().startswith("cpu mhz") and ":" in line:
                    try:
                        freq_mhz = float(line.split(":", 1)[1].strip())
                    except ValueError:
                        pass
                    break

    os_name = ""
    try:
        import platform

        os_name = f"{platform.system()} {platform.release()}".strip()
    except Exception:
        os_name = ""

    return {
        "cpu_model": model or None,
        "cpu_cores_physical": physical or None,
        "cpu_cores_logical": logical or None,
        "cpu_freq_mhz": round(freq_mhz, 1) if freq_mhz else None,
        "os_name": os_name or None,
    }


def collect_metrics() -> dict:
    hostname = socket.gethostname()
    cpu = collect_cpu_percent()
    ram_used, ram_total = collect_mem()
    disks, disk_used, disk_total = collect_disks()
    load_1, load_5, load_15 = collect_load()
    uptime = collect_uptime_seconds()
    net_rx, net_tx = collect_net()
    hardware = collect_cpu_info()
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
        **{k: v for k, v in hardware.items() if v is not None},
    }
    if settings.display_name.strip():
        payload["display_name"] = settings.display_name.strip()
    return payload
