"""DataUpdateCoordinator universale multi-brand e multi-account per WearableSync."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import logging
import os
import sqlite3
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .const import (
    CAP_WORKOUTS,
    CONF_ALIAS,
    CONF_BACKFILL_DAYS,
    CONF_PROVIDER,
    CONF_SCAN_INTERVAL,
    CONF_USER_ID,
    DB_FILENAME,
    DEFAULT_BACKFILL_DAYS,
    DEFAULT_SCAN_INTERVAL,
    DOMAIN,
    PROVIDER_ZEPP,
    SPORT_TYPES,
)
from .db import WearableSyncDB
from .providers import PROVIDERS, ProviderAuthError, WearableProvider, ZeppProvider

_LOGGER = logging.getLogger(__name__)


def _sport_name(sport_type: Any, title: str | None) -> str:
    try:
        st = int(sport_type)
    except (TypeError, ValueError):
        st = -1
    base = SPORT_TYPES.get(st, f"Sport ({st})")
    if title and title.strip():
        return f"{base} - {title.strip()}"
    return base


def _format_duration(seconds: int) -> str:
    h, rem = divmod(max(0, seconds), 3600)
    m, s = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


def _format_pace(avg_pace_s_per_m: float) -> str | None:
    if avg_pace_s_per_m <= 0:
        return None
    sec_per_km = int(round(avg_pace_s_per_m * 1000))
    m, s = divmod(sec_per_km, 60)
    return f"{m}:{s:02d} min/km"


class WearableSyncCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Coordina il provider attivo, il database SQLite isolato per account e le entità HA."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.entry = entry
        self.provider_id: str = entry.data.get(CONF_PROVIDER, PROVIDER_ZEPP)
        self.uid: str = entry.data[CONF_USER_ID].strip()
        self.alias: str = str(entry.data.get(CONF_ALIAS) or "").strip()
        self.backfill_days: int = int(
            entry.data.get(CONF_BACKFILL_DAYS, DEFAULT_BACKFILL_DAYS)
        )
        interval = int(entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL))

        safe_uid = "".join(ch for ch in self.uid if ch.isalnum() or ch in ("-", "_")) or "default"
        self._legacy_db_path = hass.config.path(DB_FILENAME)
        self.db_path = hass.config.path(f"wearablesync_{self.provider_id}_{safe_uid}.db")
        self.db = WearableSyncDB(self.db_path)
        self._db_initialized = False

        provider_cls = PROVIDERS.get(self.provider_id, ZeppProvider)
        self.provider: WearableProvider = provider_cls(hass, entry, self.db)

        self.capabilities: set[str] = set()
        self.devices_info: dict[str, Any] = {
            "wearable_name": "Wearable Device",
            "wearable_fw": None,
            "scale_name": "Smart Scale",
            "scale_fw": None,
            "provider": self.provider_id,
        }
        self._sync_task: asyncio.Task[None] | None = None
        self._bio_task: asyncio.Task[None] | None = None
        self.sync_running = False

        super().__init__(
            hass,
            _LOGGER,
            name=f"{DOMAIN}_{self.provider_id}_{self.uid}",
            update_interval=timedelta(minutes=interval),
        )

    def _init_and_migrate_db(self) -> None:
        """Migra in sicurezza il vecchio DB unico nel nuovo file isolato per il primo account Zepp."""
        if (
            self.provider_id == PROVIDER_ZEPP
            and not os.path.exists(self.db_path)
            and os.path.exists(self._legacy_db_path)
        ):
            try:
                with sqlite3.connect(self._legacy_db_path, timeout=30) as src:
                    with sqlite3.connect(self.db_path, timeout=30) as dst:
                        src.backup(dst)
                _LOGGER.info("WearableSync: archivio migrato in %s", self.db_path)
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("WearableSync: migrazione DB fallita (%s)", err)
        self.db.init_db()

    def _sync_device_registry(self) -> None:
        """Allinea i nomi (con eventuale Alias) e i firmware nel Device Registry di Home Assistant."""
        dev_reg = dr.async_get(self.hass)
        base_w = self.devices_info.get("wearable_name") or "Wearable Device"
        w_fw = self.devices_info.get("wearable_fw")
        base_s = self.devices_info.get("scale_name") or "Smart Scale"
        s_fw = self.devices_info.get("scale_fw")

        w_name = f"{base_w} ({self.alias})" if self.alias else base_w
        wo_name = f"{base_w} — Workouts ({self.alias})" if self.alias else f"{base_w} — Workouts"
        s_name = f"{base_s} ({self.alias})" if self.alias else base_s

        targets = (
            ("wearable", w_name, w_fw),
            ("workouts", wo_name, w_fw),
            ("scale", s_name, s_fw),
        )
        for suffix, target_name, target_fw in targets:
            dev = dev_reg.async_get_device(identifiers={(DOMAIN, f"{self.uid}_{suffix}")})
            if not dev:
                continue
            updates: dict[str, Any] = {}
            if target_name and dev.name != target_name:
                updates["name"] = target_name
            if target_fw and dev.sw_version != target_fw:
                updates["sw_version"] = target_fw
            if updates:
                dev_reg.async_update_device(dev.id, **updates)

    async def _detect_devices_and_capabilities(self, force: bool = False) -> None:
        caps, devs = await self.provider.async_detect_devices_and_capabilities(force=force)
        self.capabilities = set(caps)
        self.devices_info.update(devs)
        self.devices_info["provider"] = self.provider_id
        self._sync_device_registry()

    async def async_fetch_single_detail(
        self, trackid: str, source: str = "", heart_range: str = ""
    ) -> bool:
        if not source:
            full = await self.hass.async_add_executor_job(
                self.db.get_workout_full, trackid
            )
            if full:
                source = full.get("source") or ""
                heart_range = full.get("heart_range") or ""
        res = await self.provider.async_fetch_workout_detail(trackid, source, heart_range)
        if not res:
            return False
        points, laps, zones, ddata = res
        await self.hass.async_add_executor_job(
            self.db.upsert_workout_detail, trackid, points, laps, zones, ddata
        )
        return True

    def start_background_sync(self, force_bio: bool = False) -> None:
        if CAP_WORKOUTS in self.capabilities and not (
            self._sync_task and not self._sync_task.done()
        ):
            self._sync_task = self.hass.async_create_background_task(
                self._async_backfill_details(),
                name=f"wearablesync_workouts_{self.provider_id}_{self.uid}",
            )
        if not (self._bio_task and not self._bio_task.done()):
            self._bio_task = self.hass.async_create_background_task(
                self._async_backfill_biometrics(force_bio),
                name=f"wearablesync_bio_{self.provider_id}_{self.uid}",
            )

    async def _async_backfill_details(self) -> None:
        self.sync_running = True
        try:
            missing = await self.hass.async_add_executor_job(
                self.db.get_missing_detail_tracks, 1000
            )
            for idx, (tid, src, hrange) in enumerate(missing, start=1):
                try:
                    await self.async_fetch_single_detail(tid, src, hrange)
                except ProviderAuthError:
                    break
                except Exception:  # noqa: BLE001
                    pass
                if idx % 15 == 0 and self.data is not None:
                    tot, det = await self.hass.async_add_executor_job(
                        self.db.get_sync_counts
                    )
                    self.data["archive"] = {
                        "total_workouts": tot,
                        "synced_details": det,
                        "syncing": True,
                        "db_path": self.db_path,
                    }
                    self.async_set_updated_data(self.data)
                await asyncio.sleep(0.35)
        finally:
            self.sync_running = False
            if self.data is not None:
                tot, det = await self.hass.async_add_executor_job(
                    self.db.get_sync_counts
                )
                self.data["archive"] = {
                    "total_workouts": tot,
                    "synced_details": det,
                    "syncing": False,
                    "db_path": self.db_path,
                }
                self.async_set_updated_data(self.data)

    async def _async_backfill_biometrics(self, force: bool = False) -> None:
        try:
            target_key = f"bio_backfill_{self.provider_id}_{self.backfill_days}"
            if (
                not force
                and await self.hass.async_add_executor_job(
                    self.db.get_meta, target_key
                )
                == "1"
            ):
                return

            all_w = await self.provider.async_fetch_all_weight_records()
            if all_w:
                await self.hass.async_add_executor_job(
                    self.db.upsert_weight_records, all_w
                )

            max_days = 3650 if self.backfill_days == 0 else self.backfill_days
            now = dt_util.now()
            min_dt = now - timedelta(days=max_days)
            end_dt = now
            empty_streak = 0
            while end_dt > min_dt:
                start_dt = max(min_dt, end_dt - timedelta(days=30))
                try:
                    by_date = await self.provider.async_fetch_biometrics_window(
                        start_dt, end_dt
                    )
                    if by_date:
                        empty_streak = 0
                        await self.hass.async_add_executor_job(
                            self.db.upsert_daily_biometrics_batch, by_date
                        )
                    else:
                        empty_streak += 1
                        if self.backfill_days == 0 and empty_streak >= 3:
                            break
                except ProviderAuthError:
                    return
                except Exception:  # noqa: BLE001
                    pass
                end_dt = start_dt
                await asyncio.sleep(0.5)

            await self.hass.async_add_executor_job(
                self.db.set_meta, target_key, "1"
            )
        except ProviderAuthError:
            pass

    async def async_shutdown(self) -> None:
        for task in (self._sync_task, self._bio_task):
            if task and not task.done():
                task.cancel()

    async def _async_update_data(self) -> dict[str, Any]:
        if not self._db_initialized:
            await self.hass.async_add_executor_job(self._init_and_migrate_db)
            self._db_initialized = True

        try:
            await self._detect_devices_and_capabilities()
            now = dt_util.now()
            today_str = now.strftime("%Y-%m-%d")
            recent = await self.provider.async_fetch_recent(now)
        except ProviderAuthError as err:
            raise ConfigEntryAuthFailed(
                f"{self.provider.brand_name} token expired or invalid"
            ) from err
        except Exception as err:
            raise UpdateFailed(f"WearableSync update error: {err}") from err

        gears_raw = recent.get("gears_raw") or []
        await self.hass.async_add_executor_job(self.db.upsert_gears, gears_raw)
        gears: dict[str, dict[str, Any]] = {}
        for g in gears_raw:
            gid = g.get("gearId")
            if not gid:
                continue
            tot_m = float(g.get("totalDistanceM") or 0)
            target_m = float(g.get("targetDistanceM") or 0)
            gears[gid] = {
                "gear_id": gid,
                "brand_model": g.get("brandModel") or "Gear",
                "status": g.get("status", 1),
                "distance_km": round(tot_m / 1000, 1),
                "total_count": int(g.get("totalCount") or 0),
                "target_km": round(target_m / 1000, 1) if target_m > 0 else None,
                "remaining_km": round(max(0.0, target_m - tot_m) / 1000, 1)
                if target_m > 0
                else None,
                "wear_pct": round(tot_m / target_m * 100, 1)
                if target_m > 0
                else None,
            }

        rows = recent.get("workouts_raw") or []
        rows.sort(key=lambda x: int(x.get("end_time") or 0), reverse=True)
        await self.hass.async_add_executor_job(self.db.upsert_workouts, rows)
        
        if "templates_raw" in recent and isinstance(recent["templates_raw"], list):
            await self.hass.async_add_executor_job(
                self.db.upsert_training_templates, recent["templates_raw"], True
            )

        now_ts = now.timestamp()
        ts_7d, ts_30d = now_ts - 7 * 86400, now_ts - 30 * 86400
        workouts_parsed: list[dict[str, Any]] = []
        last_by_type: dict[int, dict[str, Any]] = {}
        stats = {
            "count_7d": 0,
            "dist_7d_km": 0.0,
            "dur_7d_min": 0.0,
            "cal_7d": 0.0,
            "load_7d": 0,
            "count_30d": 0,
            "dist_30d_km": 0.0,
            "count_total": len(rows),
            "dist_total_km": 0.0,
            "latest_vo2max": None,
        }
        for idx, r in enumerate(rows):
            end_ts = int(r.get("end_time") or 0)
            dur_s = int(float(r.get("run_time") or 0))
            dis_km = round(float(r.get("dis") or 0) / 1000, 2)
            cal = float(r.get("calorie") or 0)
            load = int(r.get("exercise_load") or 0)
            t_id = int(r.get("type") or -1)
            vo2 = r.get("VO2_max")
            if (
                stats["latest_vo2max"] is None
                and isinstance(vo2, (int, float))
                and vo2 > 0
            ):
                stats["latest_vo2max"] = int(vo2)
            stats["dist_total_km"] += dis_km
            if end_ts >= ts_7d:
                stats["count_7d"] += 1
                stats["dist_7d_km"] += dis_km
                stats["dur_7d_min"] += dur_s / 60
                stats["cal_7d"] += cal
                stats["load_7d"] += load
            if end_ts >= ts_30d:
                stats["count_30d"] += 1
                stats["dist_30d_km"] += dis_km
            if idx < 25 or t_id not in last_by_type:
                avg_hr = float(r.get("avg_heart_rate") or 0)
                max_hr = int(r.get("max_heart_rate") or 0)
                avg_pace = float(r.get("avg_pace") or 0)
                te_raw, ana_raw = r.get("te"), r.get("anaerobic_te")
                gid = r.get("gearId") or ""
                dt_end = (
                    datetime.fromtimestamp(end_ts, tz=dt_util.UTC).astimezone(
                        dt_util.DEFAULT_TIME_ZONE
                    )
                    if end_ts > 0
                    else None
                )
                parsed = {
                    "trackid": r.get("trackid"),
                    "sport": _sport_name(
                        t_id, r.get("course_title") or r.get("sport_title")
                    ),
                    "type_id": t_id,
                    "date": dt_end.strftime("%d/%m/%Y %H:%M") if dt_end else None,
                    "end_dt": dt_end,
                    "duration_min": round(dur_s / 60, 1),
                    "duration_str": _format_duration(dur_s),
                    "distance_km": dis_km,
                    "calories": round(cal),
                    "avg_hr": round(avg_hr) if avg_hr > 0 else None,
                    "max_hr": max_hr if max_hr > 0 else None,
                    "pace_str": _format_pace(avg_pace),
                    "load": load if load > 0 else None,
                    "te_aerobic": round(te_raw / 10, 1)
                    if isinstance(te_raw, (int, float)) and te_raw > 0
                    else None,
                    "te_anaerobic": round(ana_raw / 10, 1)
                    if isinstance(ana_raw, (int, float)) and ana_raw > 0
                    else None,
                    "gear": gears[gid]["brand_model"] if gid in gears else None,
                    "total_groups": int(r.get("total_group") or 0) or None,
                }
                if idx < 25:
                    workouts_parsed.append(parsed)
                if t_id not in last_by_type:
                    last_by_type[t_id] = parsed

        stats["dist_7d_km"] = round(stats["dist_7d_km"], 2)
        stats["dur_7d_min"] = round(stats["dur_7d_min"], 1)
        stats["cal_7d"] = round(stats["cal_7d"])
        stats["dist_30d_km"] = round(stats["dist_30d_km"], 2)
        stats["dist_total_km"] = round(stats["dist_total_km"], 1)

        scale: dict[str, Any] = {}
        w_items = recent.get("weight_items") or []
        await self.hass.async_add_executor_job(self.db.upsert_weight_records, w_items)
        if w_items:
            ws = w_items[0].get("summary", {}) or {}
            scale = {
                "weight": ws.get("weight"),
                "bmi": ws.get("bmi"),
                "fat_rate": ws.get("fatRate"),
                "muscle_rate": ws.get("muscleRate"),
                "skeletal_muscle": ws.get("skeletalMuscle"),
                "body_water_rate": ws.get("bodyWaterRate"),
                "visceral_fat": ws.get("visceralFat"),
                "bone_mass": ws.get("boneMass"),
                "metabolism": ws.get("metabolism"),
                "muscle_age": ws.get("muscleAge"),
                "body_score": ws.get("bodyScore"),
                "subcutaneous_fat": ws.get("subcutaneousFat"),
            }

        by_date = recent.get("biometrics_by_date") or {}
        await self.hass.async_add_executor_job(
            self.db.upsert_daily_biometrics_batch, by_date
        )
        biometrics: dict[str, Any] = dict(by_date.get(today_str, {}))
        for dstr in sorted(by_date.keys(), reverse=True):
            day_d = by_date[dstr]
            for k, v in day_d.items():
                if biometrics.get(k) is None and v is not None:
                    biometrics[k] = v

        tot_w, tot_d = await self.hass.async_add_executor_job(
            self.db.get_sync_counts
        )
        bio_done = await self.hass.async_add_executor_job(
            self.db.get_meta, f"bio_backfill_{self.provider_id}_{self.backfill_days}"
        )
        if (CAP_WORKOUTS in self.capabilities and tot_d < tot_w) or bio_done != "1":
            self.start_background_sync(force_bio=(bio_done != "1"))

        return {
            "provider": self.provider_id,
            "capabilities": sorted(self.capabilities),
            "devices": self.devices_info,
            "workouts": workouts_parsed,
            "last_by_type": last_by_type,
            "stats": stats,
            "gears": gears,
            "scale": scale,
            "biometrics": biometrics,
            "archive": {
                "total_workouts": tot_w,
                "synced_details": tot_d,
                "syncing": self.sync_running,
                "db_path": self.db_path,
            },
        }