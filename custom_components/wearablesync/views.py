"""HTTP Views multi-account per WearableSync (Unofficial)."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from aiohttp import web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .decoder import (
    build_gpx,
    compute_slope_distribution,
    compute_stride_series,
    decode_dt_value_series,
    decode_gait_cadence,
    decode_heart_range,
    decode_heart_rate,
    decode_interval_laps,
    decode_kilo_pace,
    decode_pace_series,
    decode_strength_data,
)


def _account_id(coord: Any) -> str:
    return f"{coord.provider_id}_{coord.uid}"


def _with_alias(name: str, coord: Any) -> str:
    alias = getattr(coord, "alias", "") or ""
    return f"{name} ({alias})" if alias else name


def _get_coordinator(hass: HomeAssistant, account: str | None = None) -> Any | None:
    entries = hass.data.get(DOMAIN, {})
    if not entries:
        return None
    acc = str(account or "").strip()
    if not acc or acc == "auto":
        return next(iter(entries.values()))
    for coord in entries.values():
        if acc in (_account_id(coord), coord.entry.entry_id, coord.uid):
            return coord
    return None

def _missing_account_resp(view: HomeAssistantView, account: str | None) -> web.Response:
    acc = str(account or "").strip()
    if acc and acc != "auto":
        return view.json_message(f"Account '{acc}' not found", status_code=404)
    return view.json_message("Integration not ready", status_code=503)


def _pos_float(val: Any, min_valid: float = 0.0001) -> float | None:
    try:
        v = float(val)
        return v if v >= min_valid else None
    except (TypeError, ValueError):
        return None


def _alt_val(val: Any) -> float | None:
    try:
        v = float(val)
        return round(v, 1) if v > -10000 else None
    except (TypeError, ValueError):
        return None


def _downsample(items: list[tuple[int, Any]], max_pts: int = 200) -> list[dict[str, Any]]:
    if not items:
        return []
    step = max(1, len(items) // max_pts)
    return [{"t": t, "v": v} for t, v in items[::step]]


def _decode_fitness_status(fs_str: str) -> list[dict[str, Any]]:
    if not fs_str:
        return []
    dts, vals = [], []
    for part in str(fs_str).split(";"):
        if not part or "," not in part:
            continue
        cols = part.split(",")
        try:
            dts.append(int(float(cols[0])))
            vals.append(float(cols[1]))
        except (ValueError, IndexError):
            continue
    if not dts:
        return []
    out: list[dict[str, Any]] = []
    t = dts[0]
    for i in range(len(dts)):
        v = vals[i]
        t_next = t + (dts[i + 1] if i + 1 < len(dts) else 0)
        out.append({"t": t, "v": v})
        if t_next > t:
            out.append({"t": t_next, "v": v})
        t = t_next
    return out


class WearableSyncAccountsView(HomeAssistantView):
    """Espone la lista di tutti gli account/brand configurati per i selettori delle card."""

    url = "/api/wearablesync/accounts"
    name = "api:wearablesync:accounts"
    requires_auth = True

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        entries = hass.data.get(DOMAIN, {})
        accounts = []
        for coord in entries.values():
            devs = coord.devices_info or {}
            accounts.append({
                "id": _account_id(coord),
                "entry_id": coord.entry.entry_id,
                "provider": coord.provider_id,
                "brand": coord.provider.brand_name,
                "uid": coord.uid,
                "alias": getattr(coord, "alias", "") or "",
                "title": coord.entry.title,
                "wearable_name": devs.get("wearable_name") or coord.provider.brand_name,
                "scale_name": devs.get("scale_name") or "Smart Scale",
            })
        return self.json({"accounts": accounts})


class WearableSyncCapabilitiesView(HomeAssistantView):
    """Espone capacità rilevate, brand e dispositivi dell'account selezionato."""

    url = "/api/wearablesync/capabilities"
    name = "api:wearablesync:capabilities"
    requires_auth = True

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        devs = dict(coord.devices_info or {})
        devs["wearable_name"] = _with_alias(devs.get("wearable_name") or coord.provider.brand_name, coord)
        devs["scale_name"] = _with_alias(devs.get("scale_name") or "Smart Scale", coord)
        return self.json({
            "account_id": _account_id(coord),
            "provider": coord.provider_id,
            "brand": coord.provider.brand_name,
            "alias": getattr(coord, "alias", "") or "",
            "capabilities": sorted(coord.capabilities),
            "supports_templates": getattr(coord.provider, "supports_templates", False),
            "devices": devs,
            "backfill_days": coord.backfill_days,
            "gears": list(((coord.data or {}).get("gears") or {}).values()),
        })


class WearableSyncWorkoutsListView(HomeAssistantView):
    url = "/api/wearablesync/workouts"
    name = "api:wearablesync:workouts"
    requires_auth = True

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        try:
            limit = min(2000, max(1, int(request.query.get("limit", "1000"))))
        except ValueError:
            limit = 1000
        rows = await hass.async_add_executor_job(coord.db.list_workouts, limit)
        for r in rows:
            ts = int(r.get("end_time") or 0)
            if ts > 0:
                dt_loc = datetime.fromtimestamp(ts, tz=timezone.utc).astimezone(dt_util.DEFAULT_TIME_ZONE)
                r["date_str"] = dt_loc.strftime("%d/%m/%Y %H:%M")
                r["short_date"] = dt_loc.strftime("%d/%m")
                r["time_str"] = dt_loc.strftime("%H:%M")
                r["iso_date"] = dt_loc.strftime("%Y-%m-%d")
                r["year"], r["month"], r["day"] = dt_loc.year, dt_loc.month, dt_loc.day
            else:
                r["date_str"] = r["short_date"] = r["time_str"] = r["iso_date"] = ""
                r["year"] = r["month"] = r["day"] = 0
            r["distance_km"] = round(float(r.get("distance_m") or 0) / 1000, 2)
        return self.json({"workouts": rows})


class WearableSyncWorkoutDetailView(HomeAssistantView):
    url = "/api/wearablesync/workout/{trackid}"
    name = "api:wearablesync:workout_detail"
    requires_auth = True

    async def get(self, request: web.Request, trackid: str) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        data = await hass.async_add_executor_job(coord.db.get_workout_full, trackid)
        if data and not data.get("points") and data.get("has_gps") is None:
            await coord.async_fetch_single_detail(trackid)
            data = await hass.async_add_executor_job(coord.db.get_workout_full, trackid)
        if not data:
            return self.json_message("Workout not found", status_code=404)

        w_raw = data.pop("w_raw", {}) or {}
        d_raw = data.pop("d_raw", {}) or {}
        ts = int(data.get("end_time") or 0)
        dur_s = int(data.get("duration_s") or 0)
        data["date_str"] = datetime.fromtimestamp(ts, tz=timezone.utc).astimezone(dt_util.DEFAULT_TIME_ZONE).strftime("%d/%m/%Y %H:%M") if ts > 0 else ""
        data["distance_km"] = round(float(data.get("distance_m") or 0) / 1000, 2)

        best_pace = _pos_float(w_raw.get("max_pace"))
        avg_freq = _pos_float(w_raw.get("avg_frequency")) or _pos_float(w_raw.get("avg_cadence"))
        max_freq = _pos_float(w_raw.get("max_frequency")) or _pos_float(w_raw.get("max_cadence"))
        stride_cm = _pos_float(w_raw.get("avg_stride_length"))
        avg_pwr, max_pwr = _pos_float(w_raw.get("average_power")), _pos_float(w_raw.get("max_power"))

        pts = data.get("points") or []
        hr_raw = decode_heart_rate(d_raw.get("heart_rate") or "")
        if not hr_raw and pts:
            hr_raw = [(p["t"], p["hr"]) for p in pts if p.get("hr") is not None]
        pace_raw = decode_pace_series(d_raw.get("pace") or "")
        if not pace_raw and pts:
            pace_raw = [(p["t"], round(p["pace"] * 60.0, 1)) for p in pts if p.get("pace") is not None and 120 <= p["pace"] * 60.0 <= 1500]
        speed_raw = decode_dt_value_series(d_raw.get("speed") or "")
        power_raw = decode_dt_value_series(d_raw.get("power_meter") or "")
        cad_raw = decode_gait_cadence(d_raw.get("gait") or "")
        stride_raw = compute_stride_series(speed_raw, cad_raw)
        if not stride_raw and isinstance(d_raw.get("xiaomi_stride"), list):
            stride_raw = [(int(p[0]), int(p[1])) for p in d_raw["xiaomi_stride"] if len(p) >= 2]
        alt_raw = [(p["t"], p["alt"]) for p in pts if p.get("alt") is not None]

        data["metrics"] = {
            "distance_km": data["distance_km"], "duration_s": dur_s,
            "avg_pace": _pos_float(data.get("avg_pace")), "best_pace": best_pace,
            "avg_cadence": round(avg_freq) if avg_freq else None, "max_cadence": round(max_freq) if max_freq else None,
            "stride_cm": round(stride_cm) if stride_cm else None,
            "max_stride_cm": max((v for _, v in stride_raw), default=None),
            "steps": int(w_raw.get("total_step") or 0) or None,
            "max_alt": _alt_val(w_raw.get("max_altitude")), "min_alt": _alt_val(w_raw.get("min_altitude")), "avg_alt": _alt_val(w_raw.get("avg_altitude")),
            "ascend_m": int(w_raw["altitude_ascend"]) if int(w_raw.get("altitude_ascend") or -1) >= 0 else None,
            "descend_m": int(w_raw["altitude_descend"]) if int(w_raw.get("altitude_descend") or -1) >= 0 else None,
            "calories": round(float(data.get("calories") or 0)) or None,
            "avg_hr": round(float(data.get("avg_hr") or 0)) or None, "max_hr": int(data.get("max_hr") or 0) or None,
            "te_aerobic": data.get("te_aerobic"), "te_anaerobic": data.get("te_anaerobic"),
            "exercise_load": data.get("exercise_load") or None, "vo2_max": data.get("vo2_max"),
            "avg_power": round(avg_pwr) if avg_pwr else None, "max_power": round(max_pwr) if max_pwr else None,
        }
        data["charts"] = {
            "hr": _downsample(hr_raw, 200), "pace": _downsample(pace_raw, 200),
            "power": _downsample(power_raw, 200), "alt": _downsample(alt_raw, 200),
            "cadence": _downsample(cad_raw, 160), "stride": _downsample(stride_raw, 160),
            "performance": _decode_fitness_status(d_raw.get("fitnessStatus") or ""),
        }
        data["slope_dist"] = compute_slope_distribution(pts)
        if w_raw.get("heart_range"):
            data["zones"] = decode_heart_range(w_raw["heart_range"], dur_s)
        if d_raw.get("kilo_pace"):
            data["laps"] = decode_kilo_pace(d_raw["kilo_pace"])

        # Abbinamento Intervalli con il Modello di allenamento (se associato)
        tpl = None
        c_title = w_raw.get("course_title") or data.get("course_title") or data.get("sport_name") or ""
        if c_title:
            tpl = await hass.async_add_executor_job(coord.db.get_template_by_title, c_title)
        if d_raw.get("lap"):
            data["intervals"] = decode_interval_laps(d_raw["lap"], tpl)
        else:
            data["intervals"] = []

        if (
            data.get("type_id") in (16, 24, 38, 40, 49, 50, 52, 111, 130, 214, 222, 226)
            or w_raw.get("strengthScores")
            or w_raw.get("strength_training_group")
            or d_raw.get("strengthAssess")
            or d_raw.get("strengthAssess")
        ):
            data["strength"] = await hass.async_add_executor_job(
                decode_strength_data, w_raw, d_raw, dur_s
            )
        else:
            data["strength"] = None
        return self.json(data)


class WearableSyncWorkoutGpxView(HomeAssistantView):
    url = "/api/wearablesync/workout/{trackid}/gpx"
    name = "api:wearablesync:workout_gpx"
    requires_auth = True

    async def get(self, request: web.Request, trackid: str) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        data = await hass.async_add_executor_job(coord.db.get_workout_full, trackid)
        if not data or not data.get("points"):
            return self.json_message("No GPS track", status_code=404)
        return web.Response(
            text=build_gpx(data, data["points"]), content_type="application/gpx+xml",
            headers={"Content-Disposition": f'attachment; filename="wearablesync_{trackid}.gpx"'},
        )


class WearableSyncBiometricsView(HomeAssistantView):
    url = "/api/wearablesync/biometrics"
    name = "api:wearablesync:biometrics"
    requires_auth = True

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        try:
            days = min(730, max(1, int(request.query.get("days", "365"))))
        except ValueError:
            days = 365
        rows = await hass.async_add_executor_job(coord.db.get_biometrics_history, days)
        done = await hass.async_add_executor_job(
            coord.db.get_meta, f"bio_backfill_{coord.provider_id}_{coord.backfill_days}"
        )
        latest: dict[str, Any] = {}
        if rows:
            latest = dict(rows[-1])
            for r in reversed(rows):
                for k, v in r.items():
                    if latest.get(k) is None and v is not None:
                        latest[k] = v
        return self.json({
            "account_id": _account_id(coord),
            "provider": coord.provider_id,
            "brand": coord.provider.brand_name,
            "device_name": _with_alias((coord.devices_info or {}).get("wearable_name") or coord.provider.brand_name, coord),
            "days": rows,
            "latest": latest,
            "total_days": len(rows),
            "backfill_done": done == "1",
        })


class WearableSyncBodyView(HomeAssistantView):
    url = "/api/wearablesync/body"
    name = "api:wearablesync:body"
    requires_auth = True

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        rows = await hass.async_add_executor_job(coord.db.get_weight_history, 2000)
        for r in rows:
            gt = int(r.get("generated_time") or 0)
            if gt > 10_000_000_000:
                gt //= 1000
            if gt > 0:
                dt_loc = datetime.fromtimestamp(gt, tz=timezone.utc).astimezone(dt_util.DEFAULT_TIME_ZONE)
                r["date_str"], r["short_date"], r["iso_date"] = dt_loc.strftime("%d/%m/%Y %H:%M"), dt_loc.strftime("%d/%m"), dt_loc.strftime("%Y-%m-%d")
            else:
                r["date_str"] = r["short_date"] = r["iso_date"] = ""
        return self.json({
            "account_id": _account_id(coord),
            "provider": coord.provider_id,
            "brand": coord.provider.brand_name,
            "scale_name": _with_alias((coord.devices_info or {}).get("scale_name") or "Smart Scale", coord),
            "records": rows,
            "latest": rows[-1] if rows else {},
            "previous": rows[-2] if len(rows) >= 2 else {},
        })


class WearableSyncRefreshView(HomeAssistantView):
    """Forza una sincronizzazione immediata dal cloud per l'account selezionato."""

    url = "/api/wearablesync/refresh"
    name = "api:wearablesync:refresh"
    requires_auth = True

    async def post(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        await coord.async_refresh()
        return self.json({"ok": True, "last_update_success": coord.last_update_success})


class WearableSyncSleepDetailView(HomeAssistantView):
    """Restituisce ipnogramma, battito e frequenza respiratoria di una singola notte."""

    url = "/api/wearablesync/sleep/{date_str}"
    name = "api:wearablesync:sleep_detail"
    requires_auth = True

    async def get(self, request: web.Request, date_str: str) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        detail = await hass.async_add_executor_job(coord.db.get_sleep_detail, date_str)
        if not detail:
            return self.json_message("Sleep detail not found", status_code=404)
        return self.json(detail)


class WearableSyncTemplatesView(HomeAssistantView):
    """Lista e creazione di modelli di allenamento."""

    url = "/api/wearablesync/templates"
    name = "api:wearablesync:templates"
    requires_auth = True

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        rows = await hass.async_add_executor_job(coord.db.list_training_templates)
        return self.json({"templates": rows, "count": len(rows)})

    async def post(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        body = await request.json()
        try:
            created = await coord.provider.async_save_training_template(body)
            await hass.async_add_executor_job(coord.db.upsert_training_templates, [created])
            return self.json({"ok": True, "template": created})
        except Exception as err:  # noqa: BLE001
            return self.json_message(f"Error creating template: {err}", status_code=400)


class WearableSyncTemplateDetailView(HomeAssistantView):
    """Modifica ed eliminazione di un singolo modello di allenamento."""

    url = "/api/wearablesync/template/{template_id}"
    name = "api:wearablesync:template_detail"
    requires_auth = True

    async def post(self, request: web.Request, template_id: str) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        body = await request.json()
        try:
            updated = await coord.provider.async_save_training_template(body, template_id)
            await hass.async_add_executor_job(coord.db.upsert_training_templates, [updated])
            return self.json({"ok": True, "template": updated})
        except Exception as err:  # noqa: BLE001
            return self.json_message(f"Error updating template: {err}", status_code=400)

    async def delete(self, request: web.Request, template_id: str) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        coord = _get_coordinator(hass, request.query.get("account"))
        if not coord:
            return _missing_account_resp(self, request.query.get("account"))
        try:
            ok = await coord.provider.async_delete_training_template(template_id)
            if ok:
                await hass.async_add_executor_job(coord.db.delete_training_template, template_id)
            return self.json({"ok": ok})
        except Exception as err:  # noqa: BLE001
            return self.json_message(f"Error deleting template: {err}", status_code=400)