from __future__ import annotations

import csv
import io
import logging
import math
import os
import platform
import re
import shutil
import socket
import subprocess
import time
from pathlib import Path

import httpx
import psutil

from agent.cgroups import CgroupStats, network_usage
from agent.config import settings
from agent.operations import capabilities

logger = logging.getLogger(__name__)
_cpu_primed = False


def _read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="ignore")


def _proc_path(*parts: str) -> Path:
    return Path(settings.proc_root).joinpath(*parts)


def _sys_path(*parts: str) -> Path:
    return Path(settings.sys_root).joinpath(*parts)


def _host_path(*parts: str) -> Path:
    return Path(settings.root_fs).joinpath(*parts)


def collect_hostname() -> str:
    try:
        return _read_text(_host_path("etc", "hostname")).strip() or socket.gethostname()
    except OSError:
        return socket.gethostname()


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
    # /proc/net points at self/net, which would report the agent's network namespace.
    net_dev = _proc_path("1", "net", "dev")
    if not net_dev.exists():
        net_dev = _proc_path("net", "dev")
    if net_dev.exists():
        for line in _read_text(net_dev).splitlines()[2:]:
            if ":" not in line:
                continue
            name, rest = line.split(":", 1)
            iface = name.strip()
            if iface == "lo" or iface.startswith(("veth", "docker", "br-")):
                continue
            parts = rest.split()
            if len(parts) < 9:
                continue
            rx, tx = int(parts[0]), int(parts[8])
            interfaces.append({"name": iface, "rx_bytes": rx, "tx_bytes": tx})
        # Count each packet once, even when bridges or tunnels are present.
        nics = [i for i in interfaces if _sys_path("class", "net", i["name"], "device").exists()]
        links = nics or interfaces
        return interfaces, sum(i["rx_bytes"] for i in links), sum(i["tx_bytes"] for i in links)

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
    # statvfs on a single bind-mounted file from the host root filesystem is
    # sufficient; there is no need to grant the agent access to the whole disk.
    probe = _host_path("etc", "hostname")
    usage = psutil.disk_usage(str(probe) if settings.root_fs != "/" and probe.is_file() else settings.root_fs)
    disk = {"mount": "/", "used_bytes": usage.used, "total_bytes": usage.total, "available_bytes": usage.free}
    return [disk], usage.used, usage.total


def collect_cpu_percent() -> float:
    # Use the interval between samples. Prime psutil once at startup.
    global _cpu_primed
    usage = psutil.cpu_percent(interval=None if _cpu_primed else 0.3)
    _cpu_primed = True
    return float(usage)


def collect_cpu_info() -> dict:
    model = ""
    physical = 0
    logical = 0
    freq_mhz = 0.0

    cpuinfo = _proc_path("cpuinfo")
    if cpuinfo.exists():
        text = _read_text(cpuinfo)
        core_ids = set()
        for stanza in text.split("\n\n"):
            fields = {k.strip(): v.strip() for k, v in (line.split(":", 1) for line in stanza.splitlines() if ":" in line)}
            if "core id" in fields and "physical id" in fields:
                core_ids.add((fields["physical id"], fields["core id"]))
        physical = len(core_ids)
        for line in text.splitlines():
            lower = line.lower()
            if lower.startswith("model name") and ":" in line and not model:
                model = line.split(":", 1)[1].strip()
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

    os_name = platform.system()
    try:
        for line in _read_text(_host_path("etc", "os-release")).splitlines():
            if line.startswith("PRETTY_NAME="):
                os_name = line.split("=", 1)[1].strip().strip('"')
                break
    except OSError:
        pass
    os_name = f"{os_name} · {platform.release()}"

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
                if entry.current is None or not math.isfinite(entry.current) or not -40 <= entry.current <= 150:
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
                if -40 <= celsius <= 150 and not any(t["label"] == key for t in temps):
                    temps.append({"label": key, "celsius": round(celsius, 1)})
            except Exception:
                continue
    return temps


def _drm_gpus() -> list[dict]:
    # Nouveau, Intel, AMD and virtual adapters usually have no nvidia-smi.
    gpus = []
    for card in _sys_path("class", "drm").glob("card[0-9]*"):
        if not card.name[4:].isdigit():
            continue
        dev = card / "device"
        try:
            fields = dict(line.split("=", 1) for line in _read_text(dev / "uevent").splitlines() if "=" in line)
        except OSError:
            continue
        name = " · ".join(filter(None, (fields.get("DRIVER"), fields.get("PCI_ID"))))
        if not name:
            continue
        gpu: dict = {"name": name}
        for field, attr, scale in (("util_percent", "gpu_busy_percent", 1), ("mem_used_mb", "mem_info_vram_used", 1048576),
                                   ("mem_total_mb", "mem_info_vram_total", 1048576)):
            try:
                gpu[field] = round(int(_read_text(dev / attr)) / scale, 1)
            except (OSError, ValueError):
                pass
        gpus.append(gpu)
    return gpus


def collect_gpus() -> list[dict]:
    smi = shutil.which("nvidia-smi")
    if not smi:
        return _drm_gpus()
    try:
        result = subprocess.run(
            [
                smi,
                "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=2,
            check=False,
        )
        if result.returncode != 0:
            return _drm_gpus()
        gpus: list[dict] = []
        reader = csv.reader(io.StringIO(result.stdout.strip()))
        for row in reader:
            if len(row) < 5:
                continue
            name, util, mem_used, mem_total, temp = [c.strip() for c in row[:5]]

            def _num(v: str) -> float | None:
                try:
                    n = float(v)
                    return n if math.isfinite(n) else None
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
        return gpus or _drm_gpus()
    except Exception:
        logger.debug("nvidia-smi failed", exc_info=True)
        return _drm_gpus()


_cgroups = CgroupStats()
_inspections: dict[str, tuple[float, dict]] = {}
_fallback_stats: dict[str, tuple[float, dict]] = {}


def _update_details(client: httpx.Client, entries: dict[str, dict], fallback: set[str]) -> None:
    # Container state comes from one list request, resource use from cgroups.
    # Rotate expensive inspect / Docker stats requests, with a hard work budget
    # even on hosts where cgroups are unavailable.
    now = time.monotonic()
    active = {cid for cid, c in entries.items() if c["state"] in {"running", "restarting"}}
    for cache in (_inspections, _fallback_stats, _cgroups.samples):
        for cid in cache.keys() - active:
            del cache[cid]
    for ids, cache, interval, fetch in (
        (fallback, _fallback_stats, 0, _fetch_container_stats),
        (active, _inspections, 150, _fetch_container_inspect),
    ):
        def priority(cid: str) -> float:
            last = cache[cid][0] if cid in cache else now - 3600
            return last - (60 if entries[cid]["state"] == "restarting" else 0)

        budget = 12
        for cid in sorted(ids, key=lambda cid: (priority(cid), cid)):
            if budget and now - priority(cid) >= interval and time.monotonic() - now < 2:
                cache[cid] = (now, fetch(client, cid))
                budget -= 1
            if cid in cache and now - cache[cid][0] <= (300 if cache is _fallback_stats else 600):
                entries[cid].update(cache[cid][1])


def collect_containers(host_memory: int) -> list[dict]:
    if not settings.collect_docker:
        return []
    sock = Path(settings.docker_sock)
    if not sock.exists():
        return []
    try:
        transport = httpx.HTTPTransport(uds=str(sock))
        with httpx.Client(transport=transport, base_url="http://docker", timeout=3.0) as client:
            response = client.get("/containers/json", params={"all": "true"})
            response.raise_for_status()
            raw = response.json()
            entries: dict[str, dict] = {}
            fallback: set[str] = set()
            dedicated_networks: set[str] = set()
            for item in raw:
                full_id = item.get("Id") or ""
                if not re.fullmatch(r"[a-f0-9]{64}", full_id):
                    continue
                short_id = full_id[:12]
                names = item.get("Names") or []
                name = names[0].lstrip("/") if names else short_id
                ports = _format_ports(item.get("Ports") or [])
                entry: dict = {
                    "id": short_id,
                    "name": name,
                    "image": item.get("Image") or "",
                    "state": item.get("State") or "",
                    "status": item.get("Status") or "",
                    "created": item.get("Created"),
                    "ports": ports,
                    "started_at": None,
                    "restart_count": None,
                }
                entry.update(capabilities(name, entry["image"], item.get("Labels"), entry["state"]))
                if entry["state"] == "running":
                    mode = (item.get("HostConfig") or {}).get("NetworkMode") or ""
                    if not mode.startswith(("host", "container:")):
                        dedicated_networks.add(full_id)
                    stats = _cgroups.collect(full_id, host_memory)
                    if stats:
                        entry.update(stats)
                    else:
                        fallback.add(full_id)
                entries[full_id] = entry
            _update_details(client, entries, fallback)
            for cid, entry in entries.items():
                pid = entry.pop("_pid", None)
                if cid not in dedicated_networks:
                    entry.pop("net_rx_bytes", None)
                    entry.pop("net_tx_bytes", None)
                elif pid and cid not in fallback:
                    entry.update(network_usage(cid, pid))
            containers = list(entries.values())
            # Heaviest first for UI defaults
            containers.sort(
                key=lambda c: (
                    0 if (c.get("state") or "").lower() == "running" else 1,
                    -(c.get("cpu_percent") or 0),
                    -(c.get("mem_used_bytes") or 0),
                )
            )
            return containers
    except Exception:
        logger.warning("Docker inventory unavailable", exc_info=True)
        return []


def _format_ports(ports: list) -> list[str]:
    out: list[str] = []
    for p in ports:
        if not isinstance(p, dict):
            continue
        private = p.get("PrivatePort")
        public = p.get("PublicPort")
        typ = p.get("Type") or "tcp"
        ip = p.get("IP") or ""
        if private and public:
            host = f"{ip}:" if ip and ip not in ("0.0.0.0", "::") else ""
            out.append(f"{host}{public}->{private}/{typ}")
        elif private:
            out.append(f"{private}/{typ}")
    return out[:12]


def _fetch_container_inspect(client: httpx.Client, full_id: str) -> dict:
    try:
        response = client.get(f"/containers/{full_id}/json", timeout=0.8)
        response.raise_for_status()
        data = response.json()
        state = data.get("State") or {}
        return {
            "_pid": state.get("Pid"),
            "started_at": state.get("StartedAt"),
            "restart_count": data.get("RestartCount"),
        }
    except Exception:
        return {}


def _fetch_container_stats(client: httpx.Client, full_id: str) -> dict:
    try:
        response = client.get(
            f"/containers/{full_id}/stats",
            params={"stream": "false", "one-shot": "true"},
            timeout=0.8,
        )
        response.raise_for_status()
        stats = response.json()
        return _parse_docker_stats(stats)
    except Exception:
        logger.debug("Docker stats failed for %s", full_id[:12], exc_info=True)
        return {}


def _parse_docker_stats(stats: dict) -> dict:
    cpu_percent = _cpu_percent_from_stats(stats)
    mem_used, mem_limit, mem_percent = _mem_from_stats(stats)
    net_rx, net_tx = _net_from_stats(stats)
    blk_read, blk_write = _blkio_from_stats(stats)
    pids = None
    try:
        pids = int((stats.get("pids_stats") or {}).get("current") or 0) or None
    except Exception:
        pids = None
    out: dict = {}
    if cpu_percent is not None:
        out["cpu_percent"] = round(cpu_percent, 2)
    if mem_used is not None:
        out["mem_used_bytes"] = mem_used
    if mem_limit is not None:
        out["mem_limit_bytes"] = mem_limit
    if mem_percent is not None:
        out["mem_percent"] = round(mem_percent, 2)
    if net_rx is not None:
        out["net_rx_bytes"] = net_rx
    if net_tx is not None:
        out["net_tx_bytes"] = net_tx
    if blk_read is not None:
        out["block_read_bytes"] = blk_read
    if blk_write is not None:
        out["block_write_bytes"] = blk_write
    if pids is not None:
        out["pids"] = pids
    return out


def _cpu_percent_from_stats(stats: dict) -> float | None:
    try:
        cpu = stats.get("cpu_stats") or {}
        precpu = stats.get("precpu_stats") or {}
        usage = (cpu.get("cpu_usage") or {}).get("total_usage")
        pre_usage = (precpu.get("cpu_usage") or {}).get("total_usage")
        system = cpu.get("system_cpu_usage")
        pre_system = precpu.get("system_cpu_usage")
        if usage is None or pre_usage is None or system is None or pre_system is None:
            return None
        cpu_delta = float(usage) - float(pre_usage)
        system_delta = float(system) - float(pre_system)
        if not pre_system or system_delta <= 0 or cpu_delta < 0:
            return None
        online = cpu.get("online_cpus")
        if not online:
            percpu = (cpu.get("cpu_usage") or {}).get("percpu_usage") or []
            online = len(percpu) or 1
        return (cpu_delta / system_delta) * float(online) * 100.0
    except Exception:
        return None


def _mem_from_stats(stats: dict) -> tuple[int | None, int | None, float | None]:
    try:
        mem = stats.get("memory_stats") or {}
        usage = mem.get("usage")
        limit = mem.get("limit")
        stats_detail = mem.get("stats") or {}
        # Prefer working set without cache when available
        if usage is not None and "cache" in stats_detail:
            usage = max(0, int(usage) - int(stats_detail.get("cache") or 0))
        elif usage is not None and "inactive_file" in stats_detail:
            usage = max(0, int(usage) - int(stats_detail.get("inactive_file") or 0))
        used = int(usage) if usage is not None else None
        lim = int(limit) if limit is not None else None
        pct = None
        if used is not None and lim and lim > 0:
            pct = (used / lim) * 100.0
        return used, lim, pct
    except Exception:
        return None, None, None


def _net_from_stats(stats: dict) -> tuple[int | None, int | None]:
    try:
        networks = stats.get("networks") or {}
        if not networks:
            return None, None
        rx = tx = 0
        for data in networks.values():
            rx += int(data.get("rx_bytes") or 0)
            tx += int(data.get("tx_bytes") or 0)
        return rx, tx
    except Exception:
        return None, None


def _blkio_from_stats(stats: dict) -> tuple[int | None, int | None]:
    try:
        blkio = stats.get("blkio_stats") or {}
        entries = blkio.get("io_service_bytes_recursive") or []
        if not entries:
            return None, None
        read = write = 0
        for entry in entries:
            op = (entry.get("op") or "").lower()
            value = int(entry.get("value") or 0)
            if op == "read":
                read += value
            elif op == "write":
                write += value
        return read, write
    except Exception:
        return None, None


def collect_metrics() -> dict:
    hostname = collect_hostname()
    cpu = collect_cpu_percent()
    ram_used, ram_total = collect_mem()
    disks, disk_used, disk_total = collect_disks()
    load_1, load_5, load_15 = collect_load()
    uptime = collect_uptime_seconds()
    net_interfaces, net_rx, net_tx = collect_net_interfaces()
    hardware = collect_cpu_info()
    temperatures = collect_temperatures()
    gpus = collect_gpus()
    containers = collect_containers(ram_total)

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
