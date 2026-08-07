from __future__ import annotations

import csv
import io
import logging
import os
import shutil
import socket
import subprocess
import time
from pathlib import Path

import httpx
import psutil

from agent.config import settings

logger = logging.getLogger(__name__)


def _read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="ignore")


def _proc_path(*parts: str) -> Path:
    return Path(settings.proc_root).joinpath(*parts)


def _sys_path(*parts: str) -> Path:
    return Path(settings.sys_root).joinpath(*parts)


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
        return 0.0, 0.0, 0.0


def collect_mem() -> tuple[int, int]:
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


def collect_net_interfaces() -> tuple[list[dict], int, int]:
    interfaces: list[dict] = []
    total_rx = total_tx = 0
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
            if len(parts) < 9:
                continue
            rx, tx = int(parts[0]), int(parts[8])
            interfaces.append({"name": iface, "rx_bytes": rx, "tx_bytes": tx})
            total_rx += rx
            total_tx += tx
        return interfaces, total_rx, total_tx

    try:
        pernic = psutil.net_io_counters(pernic=True)
        for name, counters in pernic.items():
            if name == "lo":
                continue
            interfaces.append(
                {
                    "name": name,
                    "rx_bytes": int(counters.bytes_recv),
                    "tx_bytes": int(counters.bytes_sent),
                }
            )
            total_rx += int(counters.bytes_recv)
            total_tx += int(counters.bytes_sent)
    except Exception:
        counters = psutil.net_io_counters()
        total_rx, total_tx = int(counters.bytes_recv), int(counters.bytes_sent)
    return interfaces, total_rx, total_tx


def collect_disks() -> tuple[list[dict], int, int]:
    disks: list[dict] = []
    root = settings.root_fs.rstrip("/") or "/"
    try:
        usage = psutil.disk_usage(root if root != "/" else "/")
        disks.append(
            {
                "mount": "/",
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


def collect_temperatures() -> list[dict]:
    temps: list[dict] = []
    try:
        sensors = psutil.sensors_temperatures(fahrenheit=False)
        for chip, entries in (sensors or {}).items():
            for entry in entries:
                if entry.current is None:
                    continue
                label = entry.label or chip
                temps.append({"label": f"{chip}/{label}" if entry.label else chip, "celsius": round(float(entry.current), 1)})
    except Exception:
        pass

    thermal = _sys_path("class", "thermal")
    if thermal.exists():
        for zone in sorted(thermal.glob("thermal_zone*")):
            try:
                raw = (zone / "temp").read_text().strip()
                typ = (zone / "type").read_text().strip() if (zone / "type").exists() else zone.name
                value = float(raw)
                # usually millidegrees
                celsius = value / 1000.0 if value > 200 else value
                key = f"thermal/{typ}"
                if not any(t["label"] == key for t in temps):
                    temps.append({"label": key, "celsius": round(celsius, 1)})
            except Exception:
                continue
    return temps


def collect_gpus() -> list[dict]:
    smi = shutil.which("nvidia-smi")
    if not smi:
        return []
    try:
        result = subprocess.run(
            [
                smi,
                "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if result.returncode != 0:
            return []
        gpus: list[dict] = []
        reader = csv.reader(io.StringIO(result.stdout.strip()))
        for row in reader:
            if len(row) < 5:
                continue
            name, util, mem_used, mem_total, temp = [c.strip() for c in row[:5]]

            def _num(v: str) -> float | None:
                try:
                    return float(v)
                except ValueError:
                    return None

            gpus.append(
                {
                    "name": name,
                    "util_percent": _num(util),
                    "mem_used_mb": _num(mem_used),
                    "mem_total_mb": _num(mem_total),
                    "temp_c": _num(temp),
                }
            )
        return gpus
    except Exception:
        logger.debug("nvidia-smi failed", exc_info=True)
        return []


def collect_containers() -> list[dict]:
    if not settings.collect_docker:
        return []
    sock = Path(settings.docker_sock)
    if not sock.exists():
        return []
    try:
        transport = httpx.HTTPTransport(uds=str(sock))
        with httpx.Client(transport=transport, base_url="http://docker", timeout=5.0) as client:
            response = client.get("/containers/json", params={"all": "true"})
            response.raise_for_status()
            raw = response.json()
    except Exception:
        logger.debug("Docker collect failed", exc_info=True)
        return []

    containers: list[dict] = []
    for item in raw:
        names = item.get("Names") or []
        name = names[0].lstrip("/") if names else (item.get("Id") or "")[:12]
        containers.append(
            {
                "id": (item.get("Id") or "")[:12],
                "name": name,
                "image": item.get("Image") or "",
                "state": item.get("State") or "",
                "status": item.get("Status") or "",
                "started_at": None,
            }
        )
    return containers


def collect_metrics() -> dict:
    hostname = socket.gethostname()
    cpu = collect_cpu_percent()
    ram_used, ram_total = collect_mem()
    disks, disk_used, disk_total = collect_disks()
    load_1, load_5, load_15 = collect_load()
    uptime = collect_uptime_seconds()
    net_interfaces, net_rx, net_tx = collect_net_interfaces()
    hardware = collect_cpu_info()
    temperatures = collect_temperatures()
    gpus = collect_gpus()
    containers = collect_containers()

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
        "net_interfaces": net_interfaces,
        "temperatures": temperatures,
        "gpus": gpus,
        "containers": containers,
        **{k: v for k, v in hardware.items() if v is not None},
    }
    if settings.display_name.strip():
        payload["display_name"] = settings.display_name.strip()
    return payload
