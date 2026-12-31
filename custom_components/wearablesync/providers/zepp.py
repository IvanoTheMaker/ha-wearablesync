"""Zepp / Amazfit provider adapter for WearableSync."""
from __future__ import annotations

import asyncio
import base64
from datetime import datetime, timedelta, timezone
import json
import logging
import time
from typing import Any
import urllib.parse
import uuid

import aiohttp

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util

from ..const import (
    AUTH_EMAIL,
    CANDIDATE_HOSTS,
    CAP_BIOCHARGE,
    CAP_EMOTION,
    CAP_GEARS,
    CAP_HRV_RMSSD,
    CAP_HRV_SDNN,
    CAP_LACTATE,
    CAP_PAI,
    CAP_READINESS,
    CAP_SCALE,
    CAP_SKIN_TEMP,
    CAP_SLEEP,
    CAP_SPO2,
    CAP_STEPS,
    CAP_STRESS,
    CAP_WORKOUTS,
    CONF_APP_TOKEN,
    CONF_AUTH_METHOD,
    CONF_EMAIL,
    CONF_HOST,
    CONF_PASSWORD,
    CONF_USER_ID,
    HEADERS_BASE,
    PRODUCT_MODELS,
    PROVIDER_ZEPP,
)
from ..decoder import decode_gps_points, decode_heart_range, decode_kilo_pace
from .base import ProviderAuthError, WearableProvider

_LOGGER = logging.getLogger(__name__)


def _ts_ms_to_local_date(ts_ms: Any) -> str | None:
    try:
        ms = int(ts_ms)
        if ms <= 0:
            return None
        return (
            datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc)
            .astimezone(dt_util.DEFAULT_TIME_ZONE)
            .strftime("%Y-%m-%d")
        )
    except (TypeError, ValueError):
        return None


def resolve_product_model(pid: Any, hw_model: str = "") -> str | None:
    """Risolve il nome commerciale da PRODUCT_MODELS usando product_id o sigla hardware."""
    if pid is not None:
        try:
            int_pid = int(pid)
            if int_pid in PRODUCT_MODELS:
                return PRODUCT_MODELS[int_pid]
        except (ValueError, TypeError):
            pass
        if pid in PRODUCT_MODELS:
            return PRODUCT_MODELS[pid]

    if hw_model:
        hw_upper = str(hw_model).strip().upper()
        alt_hw = ""
        if hw_upper.startswith("W"):
            alt_hw = "A" + hw_upper[1:]
        elif hw_upper.startswith("A"):
            alt_hw = "W" + hw_upper[1:]

        for prefix, name in PRODUCT_MODELS.items():
            if isinstance(prefix, str):
                p_upper = prefix.upper()
                if hw_upper.startswith(p_upper) or (alt_hw and alt_hw.startswith(p_upper)):
                    return name
    return None


async def async_login_with_email(
    hass: HomeAssistant, email: str, password: str
) -> tuple[str, str]:
    """Esegue login email/password come webapp (senza disconnettere il telefono)."""
    session = async_get_clientsession(hass)
    url1 = f"https://api-user.huami.com/registrations/{urllib.parse.quote(email)}/tokens"
    payload1 = {
        "state": "REDIRECTION",
        "client_id": "HuaMi",
        "redirect_uri": "https://s3-us-west-2.amazonaws.com/hm-registration/successsignin.html",
        "token": "access",
        "password": password,
    }
    headers1 = {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36",
    }
    async with session.post(
        url1, data=payload1, headers=headers1, allow_redirects=False, timeout=aiohttp.ClientTimeout(total=15)
    ) as r1:
        loc = r1.headers.get("Location", "")
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(loc).query)
        access_code = (qs.get("access") or [""])[0]
        country = (qs.get("country_code") or ["IT"])[0]
        if not access_code:
            raise ValueError("invalid_auth")

    url2 = "https://account.huami.com/v2/client/login"
    payload2 = {
        "allow_registration": "false",
        "app_name": "com.huami.webapp",
        "app_version": "6.5.5",
        "code": access_code,
        "country_code": country,
        "device_id": str(uuid.uuid4()),
        "device_model": "web",
        "dn": "api-user.huami.com,api-mifit.huami.com,app-analytics.huami.com",
        "grant_type": "access_token",
        "lang": "en_US",
        "os_version": "1.5.0",
        "source": "com.huami.webapp",
        "third_name": "email",
    }
    async with session.post(
        url2, data=payload2, headers=headers1, timeout=aiohttp.ClientTimeout(total=15)
    ) as r2:
        if r2.status != 200:
            raise ValueError("invalid_auth")
        j2 = await r2.json(content_type=None)
        tinfo = (j2 or {}).get("token_info") or {}
        uid = str(tinfo.get("user_id") or "")
        app_token = str(tinfo.get("app_token") or "")
        if not uid or not app_token:
            raise ValueError("invalid_auth")
        return uid, app_token


async def async_discover_host(
    hass: HomeAssistant, token: str
) -> tuple[str | None, str | None]:
    """Scansiona in parallelo i server regionali Zepp e ritorna (host_valido, errore)."""
    session = async_get_clientsession(hass)
    headers = {**HEADERS_BASE, "apptoken": token.strip()}

    async def _probe(host: str) -> tuple[str, int]:
        url = f"https://{host}/v1/sport/run/history.json?limit=1"
        try:
            async with session.get(url, headers=headers, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status in (401, 403):
                    return host, 401
                if resp.status == 200:
                    data = await resp.json(content_type=None)
                    if isinstance(data, dict) and data.get("code") == 1:
                        return host, 200
                    return host, 401
                return host, resp.status
        except (aiohttp.ClientError, TimeoutError):
            return host, 0

    results = await asyncio.gather(*(_probe(h) for h in CANDIDATE_HOSTS))
    for host, status in results:
        if status == 200:
            return host, None
    if any(status == 401 for _, status in results):
        return None, "invalid_auth"
    return None, "cannot_connect"


class ZeppProvider(WearableProvider):
    """Connettore cloud Huami/Zepp per orologi Amazfit, Helio e bilance."""

    provider_id = PROVIDER_ZEPP
    brand_name = "Zepp / Amazfit"
    supports_templates = True

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, db: Any) -> None:
        self.hass = hass
        self.entry = entry
        self.db = db
        self.uid: str = entry.data[CONF_USER_ID].strip()
        self.token: str = entry.data[CONF_APP_TOKEN].strip()
        self.host: str = entry.data[CONF_HOST].strip()
        self.auth_method: str = entry.data.get(CONF_AUTH_METHOD, "token")
        self.capabilities: set[str] = set()
        self.devices_info: dict[str, Any] = {
            "wearable_name": "Zepp Wearable",
            "wearable_fw": None,
            "scale_name": "Zepp Smart Scale",
            "scale_fw": None,
        }

    async def _try_auto_relogin(self) -> bool:
        if self.auth_method != AUTH_EMAIL:
            return False
        email = self.entry.data.get(CONF_EMAIL)
        password = self.entry.data.get(CONF_PASSWORD)
        if not email or not password:
            return False
        try:
            uid, new_token = await async_login_with_email(self.hass, email, password)
            self.token = new_token
            self.uid = uid
            self.hass.config_entries.async_update_entry(
                self.entry, data={**self.entry.data, CONF_APP_TOKEN: new_token}
            )
            _LOGGER.info("WearableSync (Zepp): token rinnovato automaticamente via email")
            return True
        except Exception:  # noqa: BLE001
            return False

    async def _get_json(self, path: str, retry_auth: bool = True) -> dict[str, Any] | None:
        session = async_get_clientsession(self.hass)
        headers = {**HEADERS_BASE, "apptoken": self.token}
        url = f"https://{self.host}{path}"
        try:
            async with session.get(
                url, headers=headers, timeout=aiohttp.ClientTimeout(total=20)
            ) as resp:
                if resp.status in (401, 403):
                    if retry_auth and await self._try_auto_relogin():
                        return await self._get_json(path, retry_auth=False)
                    raise ProviderAuthError(f"HTTP {resp.status}")
                if resp.status != 200:
                    return None
                data = await resp.json(content_type=None)
                if isinstance(data, dict) and data.get("code") in (-1, 0, 401):
                    msg = str(data.get("message", "")).lower()
                    if "token" in msg or "login" in msg or "auth" in msg:
                        if retry_auth and await self._try_auto_relogin():
                            return await self._get_json(path, retry_auth=False)
                        raise ProviderAuthError(msg)
                return data if isinstance(data, dict) else None
        except ProviderAuthError:
            raise
        except (aiohttp.ClientError, TimeoutError):
            return None
            
    async def _request_template_api(
        self,
        method: str,
        path: str,
        json_body: dict[str, Any] | None = None,
        retry_auth: bool = True,
    ) -> tuple[dict[str, Any] | None, int]:
        session = async_get_clientsession(self.hass)
        headers = {
            "apptoken": self.token,
            "appname": "com.huami.midong",
            "appplatform": "android_phone",
            "v": "2.0",
            "User-Agent": "Zepp/10.11.4-play (Android)",
        }
        if json_body is not None:
            headers["Content-Type"] = "application/json; charset=utf-8"
        url = f"https://{self.host}{path}"
        try:
            async with session.request(
                method.upper(),
                url,
                headers=headers,
                json=json_body,
                timeout=aiohttp.ClientTimeout(total=20),
            ) as resp:
                if resp.status in (401, 403):
                    if retry_auth and await self._try_auto_relogin():
                        return await self._request_template_api(
                            method, path, json_body=json_body, retry_auth=False
                        )
                    raise ProviderAuthError(f"HTTP {resp.status}")
                if resp.status not in (200, 201, 204):
                    txt = await resp.text()
                    _LOGGER.warning("Zepp template API %s %s -> %s: %s", method, path, resp.status, txt[:200])
                    return None, resp.status
                if resp.status == 204:
                    return {}, 204
                try:
                    data = await resp.json(content_type=None)
                    return (data if isinstance(data, dict) else {}), resp.status
                except Exception:  # noqa: BLE001
                    return {}, resp.status
        except ProviderAuthError:
            raise
        except (aiohttp.ClientError, TimeoutError):
            return None, 0

    async def async_fetch_training_templates(self) -> list[dict[str, Any]]:
        data, status = await self._request_template_api(
            "GET", "/users/training/templates?size=100"
        )
        if status == 200 and isinstance(data, dict):
            return data.get("items") or []
        return []

    async def async_save_training_template(
        self, payload: dict[str, Any], template_id: str | None = None
    ) -> dict[str, Any]:
        body = dict(payload or {})
        if "trainingIntervals" in body and "trainingInterval" not in body:
            body["trainingInterval"] = body.pop("trainingIntervals")
        if not body.get("clientWorkoutId"):
            body["clientWorkoutId"] = int(time.time() * 1_000_000)
        for opt_k in (
            "target",
            "difficulty",
            "officialId",
            "sourceType",
            "blockWorkout",
            "modalities",
            "totalTime",
        ):
            body.setdefault(opt_k, None)
        body.setdefault("description", "")

        # Attenzione: Zepp usa PUT per creare e POST per modificare!
        if template_id:
            res, status = await self._request_template_api(
                "POST", f"/users/training/templates/{urllib.parse.quote(str(template_id))}", json_body=body
            )
        else:
            res, status = await self._request_template_api(
                "PUT", "/users/training/templates", json_body=body
            )
        if status not in (200, 201) or not isinstance(res, dict):
            raise RuntimeError(f"Zepp save template failed (HTTP {status})")
        return res

    async def async_delete_training_template(self, template_id: str) -> bool:
        _, status = await self._request_template_api(
            "DELETE", f"/users/training/templates/{urllib.parse.quote(str(template_id))}"
        )
        return status in (200, 204)

    async def async_detect_devices_and_capabilities(
        self, force: bool = False
    ) -> tuple[set[str], dict[str, Any]]:
        saved_caps = await self.hass.async_add_executor_job(self.db.get_meta, "capabilities")
        last_chk = await self.hass.async_add_executor_job(self.db.get_meta, "cap_checked_at")
        saved_devs = await self.hass.async_add_executor_job(self.db.get_meta, "devices_info")

        if saved_caps:
            try:
                self.capabilities = set(json.loads(saved_caps))
            except (ValueError, TypeError):
                pass

        has_complete_devs_cache = False
        if saved_devs:
            try:
                parsed_devs = json.loads(saved_devs)
                if isinstance(parsed_devs, dict):
                    self.devices_info.update(parsed_devs)
                    has_complete_devs_cache = "wearable_hw_model" in parsed_devs
                    resolved = resolve_product_model(
                        self.devices_info.get("wearable_product_id"),
                        self.devices_info.get("wearable_hw_model") or "",
                    )
                    if resolved and self.devices_info.get("wearable_name") != resolved:
                        self.devices_info["wearable_name"] = resolved
                        await self.hass.async_add_executor_job(
                            self.db.set_meta, "devices_info", json.dumps(self.devices_info)
                        )
            except (ValueError, TypeError):
                pass

        if not force and saved_caps and last_chk and has_complete_devs_cache:
            try:
                if time.time() - int(last_chk) < 86400:
                    return self.capabilities, self.devices_info
            except (ValueError, TypeError):
                pass

        devs_res = await self._get_json(f"/users/{self.uid}/devices?enableMultiDevice=true")
        for d in (devs_res or {}).get("items", []) or []:
            if d.get("activeStatus") != 1:
                continue
            dtype = d.get("deviceType")
            fw = d.get("firmwareVersion")
            dev_source = d.get("deviceSource")
            pid: int | None = None
            hw_model = ""
            add: dict[str, Any] = {}
            try:
                raw_add = json.loads(d.get("additionalInfo") or "{}")
                if isinstance(raw_add, dict):
                    add = raw_add
                if add.get("productId") is not None:
                    pid = int(add["productId"])
                hw_model = str(add.get("model") or add.get("productVersion") or d.get("model") or "").strip()
            except (ValueError, TypeError):
                pass

            if pid is None and dev_source:
                try:
                    pid = int(dev_source) >> 16
                except (ValueError, TypeError):
                    pass

            matched_model = resolve_product_model(pid, hw_model)
            disp = (
                d.get("displayName")
                or d.get("deviceName")
                or add.get("deviceName")
                or add.get("productName")
                or ""
            ).strip()
            model_name = matched_model or disp
            if dtype == 0:
                self.devices_info["wearable_name"] = model_name or (
                    f"Zepp Wearable ({hw_model})"
                    if hw_model
                    else (f"Zepp Wearable (#{pid})" if pid else "Zepp Wearable")
                )
                self.devices_info["wearable_fw"] = fw
                self.devices_info["wearable_product_id"] = pid
                self.devices_info["wearable_hw_model"] = hw_model
            elif dtype == 1:
                self.devices_info["scale_name"] = model_name or "Zepp Smart Scale"
                self.devices_info["scale_fw"] = fw

        now = dt_util.now()
        e_ms = int(now.timestamp() * 1000)
        s_ms = int((now - timedelta(days=14)).timestamp() * 1000)
        e_str = now.strftime("%Y-%m-%d")
        s_str = (now - timedelta(days=14)).strftime("%Y-%m-%d")

        probes = {
            CAP_WORKOUTS: "/v1/sport/run/history.json?limit=1",
            CAP_GEARS: f"/users/{self.uid}/gears",
            CAP_SCALE: f"/users/{self.uid}/members/-1/weightRecords?limit=1",
            CAP_STEPS: (
                f"/v1/data/band_data.json?query_type=summary&device_type=android_phone"
                f"&userid={self.uid}&from_date={s_str}&to_date={e_str}"
            ),
            CAP_HRV_RMSSD: f"/v2/users/me/events?eventType=HRVRMSSD&subType=real_data&from={s_ms}&to={e_ms}&limit=3",
            CAP_HRV_SDNN: f"/v2/users/me/events?eventType=hrv_sdnn&subType=real_data&from={s_ms}&to={e_ms}&limit=3",
            CAP_BIOCHARGE: f"/v2/users/me/events?eventType=Charge&subType=real_data&from={s_ms}&to={e_ms}&limit=3",
            CAP_STRESS: f"/v2/users/me/events?eventType=all_day_stress&from={s_ms}&to={e_ms}&limit=3",
            CAP_PAI: f"/v2/users/me/events?eventType=PaiHealthInfo&from={s_ms}&to={e_ms}&limit=3",
            CAP_SPO2: f"/v2/users/me/events?eventType=blood_oxygen&from={s_ms}&to={e_ms}&limit=3",
            CAP_READINESS: f"/v2/users/me/events?eventType=readiness&subType=watch_score&from={s_ms}&to={e_ms}&limit=3",
            CAP_SKIN_TEMP: f"/v2/users/me/events?eventType=skinTemp&subType=real_data&from={s_ms}&to={e_ms}&limit=3",
            CAP_EMOTION: f"/v2/users/me/events?eventType=Emotion&subType=real_data&from={s_ms}&to={e_ms}&limit=3",
            CAP_LACTATE: f"/v2/users/me/events?eventType=LactateThreshold&subType=summary&from={s_ms}&to={e_ms}&limit=3",
        }
        keys = list(probes.keys())
        results = await asyncio.gather(*(self._get_json(probes[k]) for k in keys))

        caps: set[str] = set()
        for k, res in zip(keys, results):
            if not isinstance(res, dict):
                continue
            if k == CAP_WORKOUTS and (res.get("data", {}).get("summary") or []):
                caps.add(CAP_WORKOUTS)
            elif k == CAP_GEARS and (res.get("data", {}).get("items") or []):
                caps.add(CAP_GEARS)
            elif k == CAP_SCALE and (res.get("items") or []):
                caps.add(CAP_SCALE)
            elif k == CAP_STEPS:
                if res.get("data", []) or []:
                    caps.add(CAP_STEPS)
                    caps.add(CAP_SLEEP)
            elif res.get("items"):
                caps.add(k)

        self.capabilities = caps
        await self.hass.async_add_executor_job(self.db.set_meta, "capabilities", json.dumps(sorted(caps)))
        await self.hass.async_add_executor_job(self.db.set_meta, "devices_info", json.dumps(self.devices_info))
        await self.hass.async_add_executor_job(self.db.set_meta, "cap_checked_at", str(int(time.time())))
        return self.capabilities, self.devices_info

    def _parse_biometrics_window(
        self, payloads: dict[str, dict[str, Any] | None]
    ) -> dict[str, dict[str, Any]]:
        by_date: dict[str, dict[str, Any]] = {}

        def _day(dstr: str | None) -> dict[str, Any] | None:
            return by_date.setdefault(dstr, {}) if dstr else None

        for item in (payloads.get("band") or {}).get("data", []) or []:
            dstr = item.get("date_time")
            if not dstr or "summary" not in item:
                continue
            try:
                dec = json.loads(base64.b64decode(item["summary"]).decode("utf-8"))
            except Exception:  # noqa: BLE001
                continue
            d = _day(dstr)
            if d is None:
                continue
            stp = dec.get("stp", {})
            if stp.get("ttl") is not None:
                d["steps"] = int(stp.get("ttl") or 0)
                d["distance_km"] = round(float(stp.get("dis") or 0) / 1000, 2)
                d["calories"] = int(stp.get("cal") or 0)
            slp = dec.get("slp", {})
            st, ed = int(slp.get("st") or 0), int(slp.get("ed") or 0)
            dp, lt, wk = int(slp.get("dp") or 0), int(slp.get("lt") or 0), int(slp.get("wk") or 0)
            if ed > st and (dp + lt) > 0:
                tot_min = max(dp + lt, int(round((ed - st) / 60)) - wk)
                d["sleep_total_min"] = tot_min
                d["sleep_deep_min"] = dp
                d["sleep_light_min"] = lt
                d["sleep_rem_min"] = max(0, tot_min - dp - lt)
                d["sleep_awake_min"] = wk
                if (slp.get("ss") or 0) > 0:
                    d["sleep_score"] = int(slp["ss"])
                if (slp.get("rhr") or 0) > 0:
                    d["resting_hr"] = int(slp["rhr"])
                d["sleep_start"] = datetime.fromtimestamp(st, tz=timezone.utc).astimezone(dt_util.DEFAULT_TIME_ZONE).strftime("%H:%M")
                d["sleep_end"] = datetime.fromtimestamp(ed, tz=timezone.utc).astimezone(dt_util.DEFAULT_TIME_ZONE).strftime("%H:%M")

        for item in (payloads.get("daily") or {}).get("items", []) or []:
            dv = item.get("value", {}) or {}
            d = _day(dv.get("dateString") or _ts_ms_to_local_date(dv.get("startTime") or item.get("timestamp")))
            if d is None:
                continue
            if dv.get("totalSteps") is not None:
                d["steps"] = max(int(d.get("steps") or 0), int(dv.get("totalSteps") or 0))
            if dv.get("totalCalories") is not None:
                d["calories"] = int(dv.get("totalCalories") or 0)
            if dv.get("totalBurningDuration") is not None:
                d["active_min"] = int(dv.get("totalBurningDuration") or 0)
            if dv.get("stepGoal") is not None:
                d["step_goal"] = int(dv["stepGoal"])
            if dv.get("calorieGoal") is not None:
                d["calorie_goal"] = int(dv["calorieGoal"])

        for hkey in ("hrv_rmssd", "hrv_sdnn"):
            for item in (payloads.get(hkey) or {}).get("items", []) or []:
                hv = item.get("value", {}) or {}
                d = _day(_ts_ms_to_local_date(hv.get("startTime") or item.get("timestamp")))
                if d is None:
                    continue
                vals = [s.get("hrv") for s in (hv.get("samples") or []) if isinstance(s.get("hrv"), (int, float)) and s.get("hrv") > 0]
                if vals:
                    d["hrv_last"] = int(vals[-1])
                    d["hrv_avg"] = round(sum(vals) / len(vals), 1)

        for item in (payloads.get("charge") or {}).get("items", []) or []:
            cv = item.get("value", {}) or {}
            dstr_c = _ts_ms_to_local_date(cv.get("startTime") or item.get("timestamp"))
            d = _day(dstr_c)
            if d is None:
                continue
            samples = cv.get("samples", []) or []
            if samples:
                last = samples[-1]
                phys = round(float(last.get("physical") or 0), 1)
                ment = round(float(last.get("mental") or 0), 1)
                d["biocharge_physical"] = phys
                d["biocharge_mental"] = ment

                wake_total: int | None = None
                for s in samples:
                    tot_v = s.get("total")
                    if tot_v is not None and 0 <= int(tot_v) <= 100:
                        if s.get("indexAfterWake") == 0 or wake_total is None:
                            wake_total = int(tot_v)

                # Fallback se il watch aveva sonno notturno ma 'total' non era valorizzato nel sample
                if wake_total is None and (d.get("sleep_total_min") or 0) > 0:
                    wake_idx = last.get("indexAfterWake")
                    if isinstance(wake_idx, int) and 0 <= wake_idx < len(samples):
                        ws = samples[max(0, len(samples) - 1 - wake_idx)]
                        wake_total = int(round((float(ws.get("physical") or 0) + float(ws.get("mental") or 0)) / 2.0))

                if wake_total is not None:
                    d["hybrid_charge_wake"] = wake_total

                last_tot = last.get("total")
                if last_tot is not None and 0 <= int(last_tot) <= 100:
                    d["hybrid_charge"] = int(last_tot)
                elif wake_total is not None or (d.get("sleep_total_min") or 0) > 0:
                    d["hybrid_charge"] = int(round((phys + ment) / 2.0))

                for s in reversed(samples):
                    if s.get("exertionScore") is not None:
                        d["exertion_score"] = int(s["exertionScore"])
                        break

        for item in (payloads.get("insight") or {}).get("items", []) or []:
            iv = item.get("value", {}) or {}
            d = _day(_ts_ms_to_local_date(iv.get("startTime") or item.get("timestamp")))
            if d is not None:
                samples = iv.get("samples", []) or []
                if samples and samples[-1].get("insight") is not None:
                    d["biocharge_insight"] = int(samples[-1]["insight"])

        for item in (payloads.get("stress") or {}).get("items", []) or []:
            sv = item.get("value", {}) or {}
            d = _day(_ts_ms_to_local_date(item.get("timestamp")))
            if d is None:
                continue
            if sv.get("avgStress") is not None:
                try:
                    d["stress_avg"] = int(float(sv["avgStress"]))
                except (TypeError, ValueError):
                    pass
            raw_sd = sv.get("data")
            sdata = json.loads(raw_sd) if isinstance(raw_sd, str) else (raw_sd if isinstance(raw_sd, list) else [])
            svals = [int(x["value"]) for x in sdata if isinstance(x, dict) and isinstance(x.get("value"), (int, float)) and x["value"] > 0]
            if svals:
                d["stress_current"] = svals[-1]
                d["stress_max"] = max(svals)
                d["stress_min"] = min(svals)
                if d.get("stress_avg") is None:
                    d["stress_avg"] = round(sum(svals) / len(svals))

        for item in (payloads.get("pai") or {}).get("items", []) or []:
            pv = item.get("value", {}) or {}
            d = _day(_ts_ms_to_local_date(pv.get("time") or item.get("timestamp")))
            if d is None:
                continue
            try:
                if pv.get("totalPai") is not None:
                    d["pai_total"] = round(float(pv["totalPai"]), 1)
                if pv.get("dailyPai") is not None:
                    d["pai_daily"] = round(float(pv["dailyPai"]), 1)
                if not d.get("resting_hr") and pv.get("restHr"):
                    d["resting_hr"] = int(float(pv["restHr"]))
            except (TypeError, ValueError):
                pass

        for item in (payloads.get("spo2") or {}).get("items", []) or []:
            spv = item.get("value", {}) or {}
            extra_raw = spv.get("extra")
            extra = json.loads(extra_raw) if isinstance(extra_raw, str) else (extra_raw if isinstance(extra_raw, dict) else {})
            ts_sp = extra.get("timestamp") or item.get("timestamp")
            d = _day(_ts_ms_to_local_date(ts_sp))
            if d is not None and extra.get("spo2") and int(extra["spo2"]) > 0:
                d["spo2"] = int(extra["spo2"])
                d["spo2_time"] = datetime.fromtimestamp(int(ts_sp) / 1000, tz=timezone.utc).astimezone(dt_util.DEFAULT_TIME_ZONE).strftime("%d/%m/%Y %H:%M")

        for item in (payloads.get("odi") or {}).get("items", []) or []:
            ov = item.get("value", {}) or {}
            odi_raw = ov.get("odi")
            d = _day(_ts_ms_to_local_date(item.get("timestamp")))
            if d is not None and odi_raw is not None:
                try:
                    odi_val = float(odi_raw)
                    if 0.0 <= odi_val <= 150.0:
                        d["sleep_hypopnea"] = round(odi_val, 2)
                except (TypeError, ValueError):
                    pass
        
        for item in (payloads.get("readiness") or {}).get("items", []) or []:
            rv = item.get("value", {}) or {}
            d = _day(_ts_ms_to_local_date(rv.get("startTime") or rv.get("timestamp") or item.get("timestamp")))
            if d is None:
                continue
            score = rv.get("rdnsScore")
            if score is None:
                score = rv.get("score") or rv.get("readinessScore") or rv.get("watchScore")
            if score is None and isinstance(rv.get("samples"), list) and rv["samples"]:
                score = rv["samples"][-1].get("score") or rv["samples"][-1].get("value")
            if score is not None:
                try:
                    sc = int(float(score))
                    if 0 <= sc <= 100:
                        d["readiness"] = sc
                except (TypeError, ValueError):
                    pass
            if not d.get("hrv_avg") and rv.get("sleepHRV") is not None:
                try:
                    shrv = int(float(rv["sleepHRV"]))
                    if 0 < shrv < 255:
                        d["hrv_avg"] = float(shrv)
                        d["hrv_last"] = shrv
                except (TypeError, ValueError):
                    pass

        for item in (payloads.get("skin_temp") or {}).get("items", []) or []:
            tv = item.get("value", {}) or {}
            d = _day(_ts_ms_to_local_date(tv.get("startTime") or item.get("timestamp")))
            if d is None:
                continue
            val = tv.get("delta") or tv.get("skinTempDelta") or tv.get("temp")
            if val is None and isinstance(tv.get("samples"), list) and tv["samples"]:
                val = tv["samples"][-1].get("delta") or tv["samples"][-1].get("temp") or tv["samples"][-1].get("value")
            if val is not None:
                d["skin_temp_delta"] = round(float(val), 2)

        for item in (payloads.get("emotion") or {}).get("items", []) or []:
            ev = item.get("value", {}) or {}
            d = _day(_ts_ms_to_local_date(ev.get("startTime") or item.get("timestamp")))
            if d is None:
                continue
            lbl = ev.get("emotion") or ev.get("label") or ev.get("state")
            if lbl is None and isinstance(ev.get("samples"), list) and ev["samples"]:
                lbl = ev["samples"][-1].get("emotion") or ev["samples"][-1].get("value")
            if lbl is not None:
                d["emotion_label"] = str(lbl)

        for item in (payloads.get("lactate") or {}).get("items", []) or []:
            lv = item.get("value", {}) or {}
            d = _day(_ts_ms_to_local_date(item.get("timestamp")))
            if d is not None:
                hr = lv.get("heartRate") or lv.get("hr") or lv.get("lactateHeartRate")
                if hr is not None:
                    d["lactate_hr"] = int(float(hr))

        # Decodifica ipnogramma + FC notturna + frequenza respiratoria
        hr_by_date: dict[str, bytes] = {}
        stages_by_date: dict[str, tuple[int, int, list[dict[str, Any]]]] = {}
        for item in (payloads.get("band_detail") or {}).get("data", []) or []:
            dstr = item.get("date_time")
            if not dstr:
                continue
            if item.get("data_hr"):
                try:
                    hr_by_date[dstr] = base64.b64decode(item["data_hr"])
                except Exception:  # noqa: BLE001
                    pass
            if "summary" in item:
                try:
                    dec = json.loads(base64.b64decode(item["summary"]).decode("utf-8"))
                    slp = dec.get("slp") or {}
                    st_t, ed_t = int(slp.get("st") or 0), int(slp.get("ed") or 0)
                    stg = slp.get("stage") or []
                    if ed_t > st_t and stg:
                        stages_by_date[dstr] = (st_t, ed_t, stg)
                except Exception:  # noqa: BLE001
                    pass

        resp_by_date: dict[str, bytes] = {}
        for item in (payloads.get("resp") or {}).get("items", []) or []:
            rv = item.get("value") or {}
            meas = rv.get("measurements")
            dstr = _ts_ms_to_local_date(item.get("timestamp"))
            if dstr and meas:
                try:
                    resp_by_date[dstr] = base64.b64decode(meas)
                except Exception:  # noqa: BLE001
                    pass

        for dstr, (st_ts, ed_ts, raw_stages) in stages_by_date.items():
            d = _day(dstr)
            if d is None:
                continue
            try:
                dt_mid = datetime.strptime(dstr, "%Y-%m-%d").replace(tzinfo=dt_util.DEFAULT_TIME_ZONE)
            except ValueError:
                continue
            mid_ts = int(dt_mid.timestamp())
            prev_mid_ts = mid_ts - 86400
            prev_dstr = (dt_mid - timedelta(days=1)).strftime("%Y-%m-%d")

            norm_stages: list[dict[str, int]] = []
            for sg in raw_stages:
                try:
                    sg_s_ts = prev_mid_ts + int(sg["start"]) * 60
                    sg_e_ts = prev_mid_ts + int(sg["stop"]) * 60
                    s_off = max(0, round((sg_s_ts - st_ts) / 60))
                    e_off = max(s_off + 1, round((sg_e_ts - st_ts) / 60))
                    norm_stages.append({"s": s_off, "e": e_off, "m": int(sg.get("mode") or 4)})
                except (KeyError, TypeError, ValueError):
                    continue

            tot_min = max(1, round((ed_ts - st_ts) / 60))
            hr_cur = hr_by_date.get(dstr, b"")
            hr_prev = hr_by_date.get(prev_dstr, b"")
            rp_cur = resp_by_date.get(dstr, b"")
            rp_prev = resp_by_date.get(prev_dstr, b"")

            hr_series: list[dict[str, int]] = []
            resp_series: list[dict[str, int]] = []
            for off in range(0, tot_min + 1, 2):
                t_cur = st_ts + off * 60
                m_idx = int((t_cur - mid_ts) // 60)
                if 0 <= m_idx < 1440:
                    if m_idx < len(hr_cur) and 25 <= hr_cur[m_idx] <= 220:
                        hr_series.append({"m": off, "v": int(hr_cur[m_idx])})
                    if m_idx < len(rp_cur) and 5 <= rp_cur[m_idx] <= 50:
                        resp_series.append({"m": off, "v": int(rp_cur[m_idx])})
                elif -1440 <= m_idx < 0:
                    p_idx = 1440 + m_idx
                    if p_idx < len(hr_prev) and 25 <= hr_prev[p_idx] <= 220:
                        hr_series.append({"m": off, "v": int(hr_prev[p_idx])})
                    if p_idx < len(rp_prev) and 5 <= rp_prev[p_idx] <= 50:
                        resp_series.append({"m": off, "v": int(rp_prev[p_idx])})

            if norm_stages:
                d["sleep_stages_json"] = json.dumps(norm_stages, separators=(",", ":"))
            if hr_series:
                d["sleep_hr_json"] = json.dumps(hr_series, separators=(",", ":"))
            if resp_series:
                d["sleep_resp_json"] = json.dumps(resp_series, separators=(",", ":"))

        return by_date

    async def async_fetch_biometrics_window(
        self, start_dt: datetime, end_dt: datetime
    ) -> dict[str, dict[str, Any]]:
        s_ms = int(start_dt.timestamp() * 1000)
        e_ms = int(end_dt.timestamp() * 1000)
        s_str, e_str = start_dt.strftime("%Y-%m-%d"), end_dt.strftime("%Y-%m-%d")
        caps = self.capabilities

        reqs: dict[str, str] = {}
        if CAP_STEPS in caps or CAP_SLEEP in caps:
            reqs["band"] = f"/v1/data/band_data.json?query_type=summary&device_type=android_phone&userid={self.uid}&from_date={s_str}&to_date={e_str}"
            reqs["daily"] = f"/v2/users/me/events?eventType=DailyHealth&subType=summary&from={s_ms}&to={e_ms}&limit=100"
        if CAP_SLEEP in caps and (end_dt - start_dt).days <= 35:
            reqs["band_detail"] = f"/v1/data/band_data.json?query_type=detail&device_type=android_phone&userid={self.uid}&from_date={s_str}&to_date={e_str}"
            reqs["resp"] = f"/v2/users/me/events?eventType=RespiratoryRate&from={s_ms}&to={e_ms}&limit=100"
        if CAP_HRV_RMSSD in caps:
            reqs["hrv_rmssd"] = f"/v2/users/me/events?eventType=HRVRMSSD&subType=real_data&from={s_ms}&to={e_ms}&limit=100"
        if CAP_HRV_SDNN in caps:
            reqs["hrv_sdnn"] = f"/v2/users/me/events?eventType=hrv_sdnn&subType=real_data&from={s_ms}&to={e_ms}&limit=100"
        if CAP_BIOCHARGE in caps:
            reqs["charge"] = f"/v2/users/me/events?eventType=Charge&subType=real_data&from={s_ms}&to={e_ms}&limit=100"
            reqs["insight"] = f"/v2/users/me/events?eventType=Charge&subType=insight_data&from={s_ms}&to={e_ms}&limit=100"
        if CAP_STRESS in caps:
            reqs["stress"] = f"/v2/users/me/events?eventType=all_day_stress&from={s_ms}&to={e_ms}&limit=100"
        if CAP_PAI in caps:
            reqs["pai"] = f"/v2/users/me/events?eventType=PaiHealthInfo&from={s_ms}&to={e_ms}&limit=100"
        if CAP_SPO2 in caps:
            reqs["spo2"] = f"/v2/users/me/events?eventType=blood_oxygen&from={s_ms}&to={e_ms}&limit=100"
        if CAP_SPO2 in caps or CAP_SLEEP in caps:
            reqs["odi"] = f"/v2/users/me/events?eventType=blood_oxygen&subType=odi&from={s_ms}&to={e_ms}&limit=100"
        if CAP_READINESS in caps:
            reqs["readiness"] = f"/v2/users/me/events?eventType=readiness&subType=watch_score&from={s_ms}&to={e_ms}&limit=100"
        if CAP_SKIN_TEMP in caps:
            reqs["skin_temp"] = f"/v2/users/me/events?eventType=skinTemp&subType=real_data&from={s_ms}&to={e_ms}&limit=100"
        if CAP_EMOTION in caps:
            reqs["emotion"] = f"/v2/users/me/events?eventType=Emotion&subType=real_data&from={s_ms}&to={e_ms}&limit=100"
        if CAP_LACTATE in caps:
            reqs["lactate"] = f"/v2/users/me/events?eventType=LactateThreshold&subType=summary&from={s_ms}&to={e_ms}&limit=100"

        if not reqs:
            return {}
        keys = list(reqs.keys())
        res_list = await asyncio.gather(*(self._get_json(reqs[k]) for k in keys))
        return await self.hass.async_add_executor_job(
            self._parse_biometrics_window, dict(zip(keys, res_list))
        )

    async def async_fetch_recent(self, now: datetime) -> dict[str, Any]:
        caps = self.capabilities
        hist_coro = (
            self._get_json("/v1/sport/run/history.json?limit=1000")
            if CAP_WORKOUTS in caps
            else asyncio.sleep(0, result=None)
        )
        gears_coro = (
            self._get_json(f"/users/{self.uid}/gears")
            if CAP_GEARS in caps
            else asyncio.sleep(0, result=None)
        )
        weight_coro = (
            self._get_json(f"/users/{self.uid}/members/-1/weightRecords?limit=10")
            if CAP_SCALE in caps
            else asyncio.sleep(0, result=None)
        )
        templates_coro = self.async_fetch_training_templates()
        hist_res, gears_res, weight_res, by_date, templates_raw = await asyncio.gather(
            hist_coro,
            gears_coro,
            weight_coro,
            self.async_fetch_biometrics_window(now - timedelta(days=7), now),
            templates_coro,
        )
        return {
            "workouts_raw": (hist_res or {}).get("data", {}).get("summary", []) or [],
            "gears_raw": (gears_res or {}).get("data", {}).get("items", []) or [],
            "weight_items": (weight_res or {}).get("items", []) or [],
            "biometrics_by_date": by_date,
            "templates_raw": templates_raw,
        }

    async def async_fetch_workout_detail(
        self, trackid: str, source: str = "", heart_range: str = ""
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
        src = source or "run.mifit.huami.com"
        src_q = urllib.parse.quote(str(src))
        det_res = await self._get_json(
            f"/v1/sport/run/detail.json?trackid={urllib.parse.quote(str(trackid))}&source={src_q}"
        )
        if not det_res or not isinstance(det_res.get("data"), dict):
            return None
        ddata = det_res["data"]
        points = decode_gps_points(ddata)
        laps = decode_kilo_pace(ddata.get("kilo_pace") or "")
        zones = decode_heart_range(heart_range, int(ddata.get("time_cost") or 0))
        return points, laps, zones, ddata

    async def async_fetch_all_weight_records(self) -> list[dict[str, Any]]:
        if CAP_SCALE not in self.capabilities:
            return []
        all_w: list[dict[str, Any]] = []
        seen: set[int] = set()
        to_time: int | None = None
        for _ in range(25):
            q = f"/users/{self.uid}/members/-1/weightRecords?limit=200" + (
                f"&toTime={to_time}" if to_time else ""
            )
            w_res = await self._get_json(q)
            items = (w_res or {}).get("items", []) or []
            new_items = [
                x for x in items if x.get("generatedTime") and int(x["generatedTime"]) not in seen
            ]
            if not new_items:
                break
            for x in new_items:
                seen.add(int(x["generatedTime"]))
            all_w.extend(new_items)
            if len(items) < 200:
                break
            oldest = min(int(x["generatedTime"]) for x in new_items)
            if to_time is not None and oldest >= to_time:
                break
            to_time = oldest - 1
            await asyncio.sleep(0.25)
        return all_w