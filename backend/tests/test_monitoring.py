from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

from app.services import metrics
from app.schemas.metrics import ContainerInfo, IngestPayload
from app.services.alert_eval import _container_issue


def test_new_agent_is_visible_when_no_measurement_has_arrived(monkeypatch):
    monkeypatch.setattr(metrics.settings, "agent_keys_json", {"new-host": Mock()})
    db = Mock()
    db.scalars.return_value.all.return_value = []
    db.scalar.return_value = None
    [server] = metrics.list_servers(db)
    assert server.id == "new-host"
    assert not server.online
    assert server.latest is None


def test_disk_usage_excludes_reserved_space_and_accepts_legacy_samples():
    sample = SimpleNamespace(disk_used_bytes=70, disk_total_bytes=100, disks=[])
    assert metrics._disk_pct(sample) == 70
    sample.disks = [{"mount": "/", "available_bytes": 10}]
    assert metrics._disk_pct(sample) == 87.5


def test_history_does_not_count_downsampling_as_an_outage(monkeypatch):
    monkeypatch.setattr(metrics.settings, "offline_timeout_seconds", 45)
    now = datetime.now(timezone.utc)
    hour_ago = now - timedelta(hours=1)
    samples = [
        SimpleNamespace(collected_at=hour_ago, next_time=hour_ago + timedelta(seconds=15)),
        SimpleNamespace(collected_at=now - timedelta(minutes=2), next_time=None),
    ]
    [outage] = metrics._compute_downtime(samples, now)
    assert outage.start == now - timedelta(seconds=75)
    assert outage.end is None


def test_container_alerts_distinguish_job_completion_from_failure():
    assert _container_issue(ContainerInfo(state="exited", status="Exited (137) 2 hours ago"))
    assert _container_issue(ContainerInfo(state="running", status="Up 4 days (unhealthy)"))
    assert _container_issue(ContainerInfo(state="restarting"))
    assert not _container_issue(ContainerInfo(state="running", status="Up 2 days (healthy)"))
    assert not _container_issue(ContainerInfo(state="exited", status="Exited (0) 10 seconds ago"))


def test_windows_agent_preserves_drive_letters_and_docker_availability():
    db = Mock()
    db.get.return_value = None
    payload = IngestPayload(
        server_id="mags-pc", display_name="MAGS-PC", hostname="MAGS",
        os_name="Windows 11 Pro", docker_available=False,
        disk_used_bytes=40, disk_total_bytes=100,
        disks=[
            {"mount": "/", "label": "C:", "used_bytes": 40, "total_bytes": 100, "available_bytes": 60},
            {"mount": "D:", "label": "D:", "used_bytes": 80, "total_bytes": 100, "available_bytes": 20},
        ],
    )
    server = metrics.ingest_metrics(db, payload)
    sample = db.add.call_args.args[0]
    summary = metrics._to_summary(server, sample)
    assert summary.online and summary.host_extras.docker_available is False
    assert summary.latest.disk_percent == 40
    assert [disk.label for disk in summary.latest.disks] == ["C:", "D:"]
    assert metrics._parse_host_extras({}).docker_available is None
