"""OfficeLab Discord bot — status commands and threshold/offline alerts."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

import discord
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from discord import app_commands
from discord.ext import commands
from sqlalchemy import select

from app.config import settings
from app.db.session import SessionLocal
from app.models import AlertState
from app.services.metrics import list_servers

logger = logging.getLogger(__name__)


def _fmt_bytes(n: int) -> str:
    units = ["B", "KB", "MB", "GB", "TB"]
    value = float(n)
    for unit in units:
        if value < 1024 or unit == units[-1]:
            return f"{value:.1f} {unit}"
        value /= 1024
    return f"{n} B"


def _fmt_uptime(seconds: int) -> str:
    days, rem = divmod(max(0, seconds), 86400)
    hours, rem = divmod(rem, 3600)
    minutes, _ = divmod(rem, 60)
    if days:
        return f"{days}d {hours}h {minutes}m"
    if hours:
        return f"{hours}h {minutes}m"
    return f"{minutes}m"


def _server_label(server) -> str:
    return server.display_name or server.hostname or server.id


def _build_status_embed(servers) -> discord.Embed:
    online = sum(1 for s in servers if s.online)
    embed = discord.Embed(
        title="OfficeLab status",
        description=f"{online}/{len(servers)} online",
        color=0x2E7D32 if online == len(servers) and servers else 0xC62828,
        timestamp=datetime.now(timezone.utc),
    )
    if not servers:
        embed.description = "Ingen servere registreret endnu."
        return embed
    for server in servers:
        latest = server.latest
        status = "🟢 online" if server.online else "🔴 offline"
        if latest:
            hw = server.hardware
            cpu_bits = []
            if hw and hw.cpu_cores_logical:
                cpu_bits.append(f"{hw.cpu_cores_logical} cores")
            if hw and hw.cpu_freq_mhz:
                cpu_bits.append(f"{hw.cpu_freq_mhz / 1000:.2f} GHz" if hw.cpu_freq_mhz >= 1000 else f"{hw.cpu_freq_mhz:.0f} MHz")
            cpu_extra = f" ({', '.join(cpu_bits)})" if cpu_bits else ""
            model_line = f"{hw.cpu_model}\n" if hw and hw.cpu_model else ""
            body = (
                f"{status}\n"
                f"{model_line}"
                f"CPU {latest.cpu_percent:.0f}%{cpu_extra} · "
                f"RAM {latest.ram_percent:.0f}% ({_fmt_bytes(latest.ram_total_bytes)}) · "
                f"Disk {latest.disk_percent:.0f}% ({_fmt_bytes(latest.disk_total_bytes)})\n"
                f"Uptime {_fmt_uptime(latest.uptime_seconds)}"
            )
        else:
            body = status
        embed.add_field(name=_server_label(server), value=body, inline=False)
    return embed


def _build_server_embed(server) -> discord.Embed:
    latest = server.latest
    hw = server.hardware
    color = 0x2E7D32 if server.online else 0xC62828
    embed = discord.Embed(
        title=_server_label(server),
        description=server.id,
        color=color,
        timestamp=datetime.now(timezone.utc),
    )
    embed.add_field(name="Status", value="online" if server.online else "offline", inline=True)
    if hw and hw.cpu_model:
        embed.add_field(name="CPU model", value=hw.cpu_model, inline=False)
    if hw and (hw.cpu_cores_logical or hw.cpu_freq_mhz):
        cores = []
        if hw.cpu_cores_physical and hw.cpu_cores_logical and hw.cpu_cores_physical != hw.cpu_cores_logical:
            cores.append(f"{hw.cpu_cores_physical}c / {hw.cpu_cores_logical}t")
        elif hw.cpu_cores_logical:
            cores.append(f"{hw.cpu_cores_logical} cores")
        if hw.cpu_freq_mhz:
            cores.append(
                f"{hw.cpu_freq_mhz / 1000:.2f} GHz"
                if hw.cpu_freq_mhz >= 1000
                else f"{hw.cpu_freq_mhz:.0f} MHz"
            )
        embed.add_field(name="Kraft", value=" · ".join(cores), inline=True)
    if hw and hw.os_name:
        embed.add_field(name="OS", value=hw.os_name, inline=True)
    if latest:
        embed.add_field(name="CPU", value=f"{latest.cpu_percent:.1f}%", inline=True)
        embed.add_field(
            name="RAM",
            value=f"{latest.ram_percent:.1f}% ({_fmt_bytes(latest.ram_used_bytes)} / {_fmt_bytes(latest.ram_total_bytes)})",
            inline=True,
        )
        embed.add_field(
            name="Disk",
            value=f"{latest.disk_percent:.1f}% ({_fmt_bytes(latest.disk_used_bytes)} / {_fmt_bytes(latest.disk_total_bytes)})",
            inline=False,
        )
        embed.add_field(
            name="Load",
            value=f"{latest.load_1:.2f} / {latest.load_5:.2f} / {latest.load_15:.2f}",
            inline=False,
        )
        embed.add_field(name="Uptime", value=_fmt_uptime(latest.uptime_seconds), inline=True)
    return embed


def _should_alert(db, server_id: str, kind: str, message: str) -> bool:
    now = datetime.now(timezone.utc)
    state = db.scalar(
        select(AlertState).where(AlertState.server_id == server_id, AlertState.kind == kind)
    )
    if state and state.last_alerted_at:
        last = state.last_alerted_at
        if last.tzinfo is None:
            last = last.replace(tzinfo=timezone.utc)
        age = (now - last).total_seconds()
        if age < settings.alert_cooldown_seconds:
            return False
    if state is None:
        state = AlertState(server_id=server_id, kind=kind)
        db.add(state)
    state.last_alerted_at = now
    state.last_message = message
    db.commit()
    return True


async def _send_alert(bot: commands.Bot, message: str) -> None:
    channel_id = settings.discord_alert_channel_id.strip()
    if not channel_id:
        logger.warning("DISCORD_ALERT_CHANNEL_ID not set; skipping alert: %s", message)
        return
    channel = bot.get_channel(int(channel_id))
    if channel is None:
        try:
            channel = await bot.fetch_channel(int(channel_id))
        except Exception:
            logger.exception("Could not fetch alert channel %s", channel_id)
            return
    if isinstance(channel, discord.abc.Messageable):
        await channel.send(message)


def create_bot() -> commands.Bot:
    intents = discord.Intents.default()
    bot = commands.Bot(command_prefix="!", intents=intents)
    tree = bot.tree
    scheduler = AsyncIOScheduler()

    @bot.event
    async def on_ready():
        logger.info("Discord bot logged in as %s", bot.user)
        try:
            if settings.discord_guild_id.strip():
                guild = discord.Object(id=int(settings.discord_guild_id))
                tree.copy_global_to(guild=guild)
                await tree.sync(guild=guild)
            else:
                await tree.sync()
        except Exception:
            logger.exception("Failed to sync slash commands")
        if not scheduler.running:
            scheduler.add_job(check_alerts, "interval", seconds=30, id="alerts", replace_existing=True)
            scheduler.start()

    @tree.command(name="status", description="Vis status for alle OfficeLab-servere")
    async def status_cmd(interaction: discord.Interaction):
        await interaction.response.defer()
        db = SessionLocal()
        try:
            servers = list_servers(db)
        finally:
            db.close()
        await interaction.followup.send(embed=_build_status_embed(servers))

    @tree.command(name="server", description="Vis detaljer for én server")
    @app_commands.describe(name="server_id, hostname eller display_name")
    async def server_cmd(interaction: discord.Interaction, name: str):
        await interaction.response.defer()
        db = SessionLocal()
        try:
            servers = list_servers(db)
        finally:
            db.close()
        needle = name.strip().lower()
        match = next(
            (
                s
                for s in servers
                if needle in {s.id.lower(), s.hostname.lower(), (s.display_name or "").lower()}
            ),
            None,
        )
        if match is None:
            await interaction.followup.send(f"Fandt ikke server: `{name}`")
            return
        await interaction.followup.send(embed=_build_server_embed(match))

    async def check_alerts():
        db = SessionLocal()
        try:
            servers = list_servers(db)
            for server in servers:
                label = _server_label(server)
                if not server.online:
                    msg = f"🔴 **{label}** er offline"
                    if _should_alert(db, server.id, "offline", msg):
                        await _send_alert(bot, msg)
                    continue
                latest = server.latest
                if latest is None:
                    continue
                checks = [
                    ("cpu", latest.cpu_percent, settings.alert_cpu_percent, f"CPU {latest.cpu_percent:.0f}%"),
                    ("ram", latest.ram_percent, settings.alert_ram_percent, f"RAM {latest.ram_percent:.0f}%"),
                    ("disk", latest.disk_percent, settings.alert_disk_percent, f"Disk {latest.disk_percent:.0f}%"),
                ]
                for kind, value, threshold, detail in checks:
                    if value >= threshold:
                        msg = f"⚠️ **{label}** {detail} (threshold {threshold:.0f}%)"
                        if _should_alert(db, server.id, kind, msg):
                            await _send_alert(bot, msg)
        except Exception:
            logger.exception("Alert check failed")
        finally:
            db.close()

    return bot


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    if not settings.discord_enabled:
        logger.warning("DISCORD_ENABLED=false — bot idle (sleeping)")

        async def _idle() -> None:
            while True:
                await asyncio.sleep(3600)

        asyncio.run(_idle())
        return
    if not settings.discord_bot_token.strip():
        raise SystemExit("DISCORD_BOT_TOKEN is required when DISCORD_ENABLED=true")
    bot = create_bot()
    bot.run(settings.discord_bot_token)


if __name__ == "__main__":
    main()
