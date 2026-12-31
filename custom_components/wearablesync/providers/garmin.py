"""Garmin Connect provider adapter for WearableSync."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import os
from pathlib import Path
import time
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from ..const import (
    CAP_BIOCHARGE,
    CAP_GEARS,
    CAP_HRV_RMSSD,
    CAP_READINESS,
    CAP_SCALE,
    CAP_SLEEP,
    CAP_SPO2,
    CAP_STEPS,
    CAP_STRESS,
    CAP_WORKOUTS,
    CONF_APP_TOKEN,
    CONF_GARMIN_IS_CN,
    CONF_USER_ID,
    GARMIN_SPORT_MAP,
    SPORT_TYPE_OTHER,
    PROVIDER_GARMIN,
)
from .base import ProviderAuthError, WearableProvider

try:
    from garminconnect import (
        Garmin,
        GarminConnectAuthenticationError,
        GarminConnectConnectionError,
    )
except ImportError:  # pragma: no cover
    Garmin = None  # type: ignore[assignment]
    GarminConnectAuthenticationError = Exception  # type: ignore[assignment,misc]
    GarminConnectConnectionError = Exception  # type: ignore[assignment,misc]

_LOGGER = logging.getLogger(__name__)

# Mappa livelli sonno Garmin -> standard ipnogramma (4=Leggero, 5=Profondo, 7=Veglia, 8=REM)
_GARMIN_SLEEP_MAP: dict[int, int] = {
    0: 5,  # Deep
    1: 4,  # Light
    2: 8,  # REM
    3: 7,  # Awake
}


def _require_garmin_lib() -> None:
    if Garmin is None:
        raise RuntimeError("garminconnect library not installed yet; restart Home Assistant")

def garmin_token_dir(hass: HomeAssistant, uid: str) -> str:
    """Restituisce il percorso sicuro della cartella token Garmin usando hass.config.path."""
    safe_uid = "".join(ch for ch in str(uid) if ch.isalnum() or ch in ("-", "_")) or "default"
    return hass.config.path(".storage", f"wearablesync_garmin_{safe_uid}")

def _dump_tokens(api: Any, token_dir: str = "") -> str:
    """Estrae i token OAuth in formato stringa compatibile con tutte le versioni di garminconnect."""
    for obj in (api, getattr(api, "client", None), getattr(api, "garth", None)):
        if obj is not None and hasattr(obj, "dumps") and callable(obj.dumps):
            try:
                res = obj.dumps()
                if res:
                    return str(res)
            except Exception:  # noqa: BLE001
                pass

    if token_dir and hasattr(api, "dump") and callable(api.dump):
        try:
            os.makedirs(token_dir, exist_ok=True)
            api.dump(token_dir)
            p = Path(token_dir) / "garmin_tokens.json"
            if p.exists():
                return p.read_text(encoding="utf-8")
        except Exception:  # noqa: BLE001
            pass

    return "garmin_authenticated_session"


def _restore_session_sync(api: Any, tokenstore: str, token_dir: str = "") -> None:
    """Ripristina la sessione OAuth persistente."""
    for obj in (api, getattr(api, "client", None), getattr(api, "garth", None)):
        if obj is not None and hasattr(obj, "loads") and callable(obj.loads):
            try:
                obj.loads(tokenstore)
                return
            except Exception:  # noqa: BLE001
                pass

    if token_dir:
        try:
            os.makedirs(token_dir, exist_ok=True)
            p = Path(token_dir) / "garmin_tokens.json"
            if tokenstore and tokenstore != "garmin_authenticated_session":
                p.write_text(tokenstore, encoding="utf-8")
            if p.exists():
                api.login(token_dir)
                return
        except Exception:  # noqa: BLE001
            pass

    api.login()


def _extract_uid_sync(api: Any, fallback: str = "") -> str:
    try:
        prof = api.get_user_profile() or {}
        pid = prof.get("profileId") or prof.get("userName")
        if pid:
            return str(pid)
    except Exception:  # noqa: BLE001
        pass
    try:
        if getattr(api, "display_name", None):
            return str(api.display_name)
    except Exception:  # noqa: BLE001
        pass
    return fallback or "garmin_user"



def _login_garmin_sync(
    email: str, password: str, is_cn: bool = False, storage_root: str = ""
) -> dict[str, Any]:
    """Esegue login sincrono su Garmin SSO. Ritorna status='ok' o 'needs_mfa'."""
    _require_garmin_lib()
    api = Garmin(email=email, password=password, is_cn=is_cn, return_on_mfa=True)
    res1 = api.login()
    if isinstance(res1, tuple) and len(res1) == 2:
        status, client_state = res1
        if status == "needs_mfa":
            return {"status": "needs_mfa", "client_state": client_state}
    elif res1 == "needs_mfa":
        return {"status": "needs_mfa", "client_state": getattr(api, "_mfa_client_state", None)}

    uid = _extract_uid_sync(api, email)
    safe_uid = "".join(ch for ch in str(uid) if ch.isalnum() or ch in ("-", "_")) or "default"
    token_dir = os.path.join(storage_root, f"wearablesync_garmin_{safe_uid}") if storage_root else ""
    tokenstore = _dump_tokens(api, token_dir)
    return {"status": "ok", "uid": uid, "tokenstore": tokenstore}


def _resume_garmin_mfa_sync(
    client_state: Any,
    mfa_code: str,
    is_cn: bool = False,
    fallback_email: str = "",
    storage_root: str = "",
) -> dict[str, Any]:
    """Completa il login Garmin dopo inserimento codice MFA/2FA."""
    _require_garmin_lib()
    api = Garmin(is_cn=is_cn, return_on_mfa=True)
    api.resume_login(client_state, mfa_code.strip())
    uid = _extract_uid_sync(api, fallback_email)
    safe_uid = "".join(ch for ch in str(uid) if ch.isalnum() or ch in ("-", "_")) or "default"
    token_dir = os.path.join(storage_root, f"wearablesync_garmin_{safe_uid}") if storage_root else ""
    tokenstore = _dump_tokens(api, token_dir)
    return {"status": "ok", "uid": uid, "tokenstore": tokenstore}


def _parse_garmin_ts(val: Any) -> int:
    if not val:
        return 0
    if isinstance(val, (int, float)):
        v = int(val)
        return v // 1000 if v > 10_000_000_000 else v
    s = str(val).strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%S.%f"):
        try:
            dt = datetime.strptime(s[:19], fmt[:len(s[:19])])
            return int(dt.replace(tzinfo=timezone.utc).timestamp())
        except ValueError:
            pass
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp())
    except ValueError:
        return 0


def _ts_ms_to_hhmm(ts_val: Any) -> str | None:
    try:
        t = int(ts_val)
        if t > 10_000_000_000:
            t //= 1000
        if t <= 0:
            return None
        return datetime.fromtimestamp(t, tz=timezone.utc).strftime("%H:%M")
    except (TypeError, ValueError):
        return None


class GarminProvider(WearableProvider):
    """Connettore cloud Garmin Connect tramite garminconnect."""

    provider_id = PROVIDER_GARMIN
    brand_name = "Garmin Connect"

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, db: Any) -> None:
        self.hass = hass
        self.entry = entry
        self.db = db
        self.uid: str = entry.data[CONF_USER_ID].strip()
        self.tokenstore: str = entry.data.get(CONF_APP_TOKEN, "").strip()
        self.is_cn: bool = bool(entry.data.get(CONF_GARMIN_IS_CN, False))
        self.capabilities: set[str] = set()
        self.devices_info: dict[str, Any] = {
            "wearable_name": "Garmin Wearable",
            "wearable_fw": None,
            "scale_name": "Garmin Smart Scale",
            "scale_fw": None,
        }
        self._api: Any = None
        self._profile_pk: int | None = None

    def _get_client_sync(self) -> Any:
        _require_garmin_lib()
        if self._api is None:
            api = Garmin(is_cn=self.is_cn)
            token_dir = garmin_token_dir(self.hass, self.uid)
            _restore_session_sync(api, self.tokenstore, token_dir)
            self._api = api
        return self._api

    def _persist_token_if_rotated(self) -> None:
        if not self._api:
            return
        try:
            token_dir = garmin_token_dir(self.hass, self.uid)
            latest = _dump_tokens(self._api, token_dir)
            if latest and latest != self.tokenstore and latest != "garmin_authenticated_session":
                self.tokenstore = latest
                self.hass.loop.call_soon_threadsafe(
                    lambda: self.hass.config_entries.async_update_entry(
                        self.entry,
                        data={**self.entry.data, CONF_APP_TOKEN: latest},
                    )
                )
        except Exception:  # noqa: BLE001
            pass

    async def _run(self, fn: Any, *args: Any) -> Any:
        try:
            return await self.hass.async_add_executor_job(fn, *args)
        except GarminConnectAuthenticationError as err:
            self._api = None
            raise ProviderAuthError(f"Garmin auth error: {err}") from err
        except Exception as err:  # noqa: BLE001
            msg = str(err).lower()
            if "401" in msg or "403" in msg or "unauthorized" in msg or "oauth" in msg:
                self._api = None
                raise ProviderAuthError(msg) from err
            raise

    def _ensure_profile_pk_sync(self, api: Any) -> int | None:
        if self._profile_pk:
            return self._profile_pk
        cached_pk = self.devices_info.get("garmin_profile_pk")
        if cached_pk:
            try:
                self._profile_pk = int(cached_pk)
                return self._profile_pk
            except (TypeError, ValueError):
                pass
        for src in (
            getattr(getattr(api, "garth", None), "profile", None),
            getattr(api, "user_profile", None),
        ):
            if isinstance(src, dict):
                pk = src.get("profileId") or src.get("userProfileId") or src.get("id")
                if pk:
                    try:
                        self._profile_pk = int(pk)
                        return self._profile_pk
                    except (TypeError, ValueError):
                        pass
        try:
            prof = api.get_user_profile() or {}
            pk = prof.get("id") or prof.get("profileId") or prof.get("userProfileId")
            if pk:
                self._profile_pk = int(pk)
                return self._profile_pk
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass
        return None

    @staticmethod
    def _is_supported_gear(g: dict[str, Any]) -> bool:
        """Mantiene solo Scarpe e Bici (esclude componenti bici, sci, sup, ecc.)."""
        g_type = str(g.get("gearTypeName") or "").lower()
        if "component" in g_type:
            return False
        if g.get("gearTypePk") in (1, 2):
            return True
        return any(tok in g_type for tok in ("shoe", "bike", "cycling"))

    def _detect_sync(self) -> tuple[set[str], dict[str, Any]]:
        api = self._get_client_sync()
        devs_info = dict(self.devices_info)
        caps: set[str] = {CAP_STEPS, CAP_SLEEP, CAP_STRESS, CAP_BIOCHARGE}

        try:
            devs = api.get_devices() or []
            for d in devs:
                name = str(d.get("productDisplayName") or d.get("partNumber") or "").strip()
                fw = str(d.get("currentFirmwareVersion") or "").strip() or None
                d_type = str(d.get("deviceTypeSimpleName") or "").lower()
                if "scale" in name.lower() or "index" in name.lower() or "scale" in d_type:
                    devs_info["scale_name"] = name or "Garmin Index Scale"
                    devs_info["scale_fw"] = fw
                    caps.add(CAP_SCALE)
                elif name and devs_info.get("wearable_name") == "Garmin Wearable":
                    devs_info["wearable_name"] = name
                    devs_info["wearable_fw"] = fw
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        pk = self._ensure_profile_pk_sync(api)
        if pk:
            devs_info["garmin_profile_pk"] = pk

        today_str = dt_util.now().strftime("%Y-%m-%d")
        try:
            if api.get_activities(0, 1) or []:
                caps.add(CAP_WORKOUTS)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass
        try:
            if pk:
                gears = [g for g in (api.get_gear(pk) or []) if self._is_supported_gear(g)]
                if gears:
                    caps.add(CAP_GEARS)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass
        try:
            if api.get_hrv_data(today_str):
                caps.add(CAP_HRV_RMSSD)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass
        try:
            if api.get_training_readiness(today_str):
                caps.add(CAP_READINESS)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass
        try:
            if api.get_spo2_data(today_str):
                caps.add(CAP_SPO2)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass
        try:
            start_w = (dt_util.now() - timedelta(days=90)).strftime("%Y-%m-%d")
            w_res = api.get_weigh_ins(start_w, today_str) or {}
            if w_res.get("dailyWeightSummaries") or w_res.get("dateWeightList"):
                caps.add(CAP_SCALE)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        self._persist_token_if_rotated()
        return caps, devs_info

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
        has_pk = False
        if saved_devs:
            try:
                parsed = json.loads(saved_devs)
                if isinstance(parsed, dict):
                    self.devices_info.update(parsed)
                    has_pk = "garmin_profile_pk" in parsed
            except (ValueError, TypeError):
                pass

        if not force and saved_caps and last_chk and has_pk:
            try:
                if time.time() - int(last_chk) < 86400:
                    return self.capabilities, self.devices_info
            except (ValueError, TypeError):
                pass

        caps, devs = await self._run(self._detect_sync)
        self.capabilities = caps
        self.devices_info.update(devs)
        await self.hass.async_add_executor_job(self.db.set_meta, "capabilities", json.dumps(sorted(caps)))
        await self.hass.async_add_executor_job(self.db.set_meta, "devices_info", json.dumps(self.devices_info))
        await self.hass.async_add_executor_job(self.db.set_meta, "cap_checked_at", str(int(time.time())))
        return self.capabilities, self.devices_info

    def _fetch_day_biometrics_sync(self, api: Any, dstr: str) -> dict[str, Any]:
        d: dict[str, Any] = {}
        try:
            summ = api.get_user_summary(dstr) or {}
            if summ.get("totalSteps") is not None:
                d["steps"] = int(summ["totalSteps"])
            if summ.get("dailyStepGoal"):
                d["step_goal"] = int(summ["dailyStepGoal"])
            if summ.get("totalDistanceMeters") is not None:
                d["distance_km"] = round(float(summ["totalDistanceMeters"]) / 1000.0, 2)
            if summ.get("activeKilocalories") is not None:
                d["calories"] = int(round(float(summ["activeKilocalories"])))
            mod_m = int(summ.get("moderateIntensityMinutes") or 0)
            vig_m = int(summ.get("vigorousIntensityMinutes") or 0)
            if (mod_m + vig_m) > 0:
                d["active_min"] = mod_m + vig_m * 2
            if summ.get("restingHeartRate"):
                d["resting_hr"] = int(summ["restingHeartRate"])
            if summ.get("averageStressLevel") is not None and int(summ["averageStressLevel"]) > 0:
                d["stress_avg"] = int(summ["averageStressLevel"])
            if summ.get("maxStressLevel") is not None and int(summ["maxStressLevel"]) > 0:
                d["stress_max"] = int(summ["maxStressLevel"])
            # Body Battery Garmin -> mappata in hybrid_charge / hybrid_charge_wake
            if summ.get("bodyBatteryMostRecentValue") is not None:
                d["hybrid_charge"] = int(round(float(summ["bodyBatteryMostRecentValue"])))
            bb_wake = summ.get("bodyBatteryAtWakeTime")
            if bb_wake is None:
                bb_wake = summ.get("bodyBatteryHighestValue")
            if bb_wake is not None:
                d["hybrid_charge_wake"] = int(round(float(bb_wake)))
            if summ.get("averageSpo2") is not None and float(summ["averageSpo2"]) > 0:
                d["spo2"] = int(round(float(summ["averageSpo2"])))
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        try:
            slp_res = api.get_sleep_data(dstr) or {}
            slp = slp_res.get("dailySleepDTO") or {}
            tot_s = int(slp.get("sleepTimeSeconds") or 0)
            if tot_s > 0:
                d["sleep_total_min"] = round(tot_s / 60)
                d["sleep_deep_min"] = round(int(slp.get("deepSleepSeconds") or 0) / 60)
                d["sleep_light_min"] = round(int(slp.get("lightSleepSeconds") or 0) / 60)
                d["sleep_rem_min"] = round(int(slp.get("remSleepSeconds") or 0) / 60)
                d["sleep_awake_min"] = round(int(slp.get("awakeSleepSeconds") or 0) / 60)
                sc = (slp.get("sleepScores") or {}).get("overall", {}).get("value")
                if sc is not None:
                    d["sleep_score"] = int(sc)
                st_str = _ts_ms_to_hhmm(slp.get("sleepStartTimestampLocal"))
                ed_str = _ts_ms_to_hhmm(slp.get("sleepEndTimestampLocal"))
                if st_str:
                    d["sleep_start"] = st_str
                if ed_str:
                    d["sleep_end"] = ed_str

                # Decodifica fasi sonno (ipnogramma) + battito + respirazione notturna
                st_gmt = _parse_garmin_ts(slp.get("sleepStartTimestampGMT"))
                levels = slp_res.get("sleepLevels") or []
                if levels and st_gmt > 0:
                    norm_stages: list[dict[str, int]] = []
                    for lv in levels:
                        lv_s = _parse_garmin_ts(lv.get("startGMT"))
                        lv_e = _parse_garmin_ts(lv.get("endGMT"))
                        if lv_e <= lv_s:
                            continue
                        s_off = max(0, round((lv_s - st_gmt) / 60))
                        e_off = max(s_off + 1, round((lv_e - st_gmt) / 60))
                        act_lvl = int(round(float(lv.get("activityLevel") or 1)))
                        norm_stages.append({"s": s_off, "e": e_off, "m": _GARMIN_SLEEP_MAP.get(act_lvl, 4)})
                    if norm_stages:
                        d["sleep_stages_json"] = json.dumps(norm_stages, separators=(",", ":"))

                hr_list = slp_res.get("sleepHeartRate") or []
                if hr_list and st_gmt > 0:
                    hr_series = []
                    for item in hr_list:
                        val = item.get("value")
                        ts_pt = _parse_garmin_ts(item.get("startGMT"))
                        if val is not None and 25 <= int(val) <= 220 and ts_pt >= st_gmt:
                            hr_series.append({"m": round((ts_pt - st_gmt) / 60), "v": int(val)})
                    if hr_series:
                        d["sleep_hr_json"] = json.dumps(hr_series, separators=(",", ":"))

                resp_list = slp_res.get("wellnessEpochRespirationDataDTOList") or []
                if resp_list and st_gmt > 0:
                    resp_series = []
                    for item in resp_list:
                        val = item.get("respirationValue")
                        ts_pt = _parse_garmin_ts(item.get("startTimeGMT"))
                        if val is not None and 5 <= float(val) <= 50 and ts_pt >= st_gmt:
                            resp_series.append({"m": round((ts_pt - st_gmt) / 60), "v": int(round(float(val)))})
                    if resp_series:
                        d["sleep_resp_json"] = json.dumps(resp_series, separators=(",", ":"))

            if not d.get("resting_hr") and slp.get("restingHeartRate"):
                d["resting_hr"] = int(slp["restingHeartRate"])
            if slp_res.get("avgOvernightHrv"):
                d["hrv_avg"] = round(float(slp_res["avgOvernightHrv"]), 1)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        try:
            hrv_res = api.get_hrv_data(dstr) or {}
            hs = hrv_res.get("hrvSummary") or {}
            if hs.get("lastNightAvg"):
                d["hrv_avg"] = round(float(hs["lastNightAvg"]), 1)
                d["hrv_last"] = int(round(float(hs["lastNightAvg"])))
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        try:
            rdns = api.get_training_readiness(dstr) or []
            if isinstance(rdns, list) and rdns:
                sc = rdns[-1].get("score")
                if sc is not None and 0 <= int(sc) <= 100:
                    d["readiness"] = int(sc)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        return d

    def _fetch_biometrics_window_sync(
        self, start_dt: datetime, end_dt: datetime
    ) -> dict[str, dict[str, Any]]:
        api = self._get_client_sync()
        out: dict[str, dict[str, Any]] = {}
        cur = start_dt.date()
        end_d = end_dt.date()
        while cur <= end_d:
            dstr = cur.strftime("%Y-%m-%d")
            day_data = self._fetch_day_biometrics_sync(api, dstr)
            if day_data:
                out[dstr] = day_data
            cur += timedelta(days=1)
        self._persist_token_if_rotated()
        return out

    async def async_fetch_biometrics_window(
        self, start_dt: datetime, end_dt: datetime
    ) -> dict[str, dict[str, Any]]:
        return await self._run(self._fetch_biometrics_window_sync, start_dt, end_dt)

    def _normalize_weight_items(self, raw_weigh: dict[str, Any] | None) -> list[dict[str, Any]]:
        if not isinstance(raw_weigh, dict):
            return []
        entries: list[dict[str, Any]] = []
        for s in raw_weigh.get("dailyWeightSummaries") or []:
            lat = s.get("latestWeight")
            if isinstance(lat, dict):
                entries.append(lat)
        for item in raw_weigh.get("dateWeightList") or []:
            if isinstance(item, dict):
                entries.append(item)

        out: list[dict[str, Any]] = []
        seen: set[int] = set()
        for w in entries:
            raw_g = w.get("weight")
            if raw_g is None:
                continue
            weight_kg = round(float(raw_g) / 1000.0, 2) if float(raw_g) > 300 else round(float(raw_g), 2)
            gt = _parse_garmin_ts(w.get("timestampGMT") or w.get("date"))
            if gt <= 0 or gt in seen:
                continue
            seen.add(gt)
            bone_raw = w.get("boneMass")
            bone_kg = round(float(bone_raw) / 1000.0, 2) if bone_raw and float(bone_raw) > 50 else bone_raw
            musc_raw = w.get("muscleMass")
            musc_kg = round(float(musc_raw) / 1000.0, 2) if musc_raw and float(musc_raw) > 300 else musc_raw
            musc_pct = round((musc_kg / weight_kg) * 100, 1) if musc_kg and weight_kg > 0 and musc_kg < weight_kg else musc_raw
            out.append(
                {
                    "generatedTime": gt,
                    "summary": {
                        "weight": weight_kg,
                        "bmi": w.get("bmi"),
                        "fatRate": w.get("bodyFat"),
                        "muscleRate": musc_pct,
                        "skeletalMuscle": musc_kg,
                        "bodyWaterRate": w.get("bodyWater"),
                        "visceralFat": w.get("visceralFat"),
                        "boneMass": bone_kg,
                        "metabolism": w.get("basalMetabolicRate"),
                        "muscleAge": w.get("metabolicAge"),
                    },
                }
            )
        out.sort(key=lambda x: int(x["generatedTime"]), reverse=True)
        return out

    def _fetch_recent_sync(self, now: datetime) -> dict[str, Any]:
        api = self._get_client_sync()
        today_str = now.strftime("%Y-%m-%d")
        week_ago_str = (now - timedelta(days=7)).strftime("%Y-%m-%d")

        workouts_norm: list[dict[str, Any]] = []
        try:
            acts = api.get_activities(0, 100) or []
            for a in acts:
                aid = str(a.get("activityId") or "")
                if not aid:
                    continue
                t_key = str((a.get("activityType") or {}).get("typeKey") or "").lower()
                tid = GARMIN_SPORT_MAP.get(t_key, SPORT_TYPE_OTHER)
                dur_s = int(round(float(a.get("duration") or 0)))
                dist_m = float(a.get("distance") or 0)
                start_ts = _parse_garmin_ts(a.get("startTimeGMT") or a.get("startTimeLocal"))
                end_ts = start_ts + dur_s if start_ts > 0 else 0
                avg_spd = float(a.get("averageSpeed") or 0)
                avg_pace = (1.0 / avg_spd) if avg_spd > 0 else ((dur_s / dist_m) if dist_m > 0 else 0.0)
                te_aer = a.get("aerobicTrainingEffect")
                te_ana = a.get("anaerobicTrainingEffect")
                workouts_norm.append(
                    {
                        "trackid": aid,
                        "end_time": end_ts,
                        "type": tid,
                        "run_time": dur_s,
                        "dis": dist_m,
                        "calorie": float(a.get("calories") or 0),
                        "avg_heart_rate": float(a.get("averageHR") or 0),
                        "max_heart_rate": int(a.get("maxHR") or 0),
                        "min_heart_rate": int(a.get("minHR") or 0),
                        "avg_pace": avg_pace,
                        "max_pace": (1.0 / float(a["maxSpeed"])) if a.get("maxSpeed") else None,
                        "exercise_load": int(round(float(a.get("activityTrainingLoad") or 0))),
                        "te": round(float(te_aer) * 10) if te_aer is not None else None,
                        "anaerobic_te": round(float(te_ana) * 10) if te_ana is not None else None,
                        "VO2_max": int(round(float(a["vO2MaxValue"]))) if a.get("vO2MaxValue") else None,
                        "altitude_ascend": float(a["elevationGain"]) if a.get("elevationGain") is not None else -1,
                        "altitude_descend": float(a["elevationLoss"]) if a.get("elevationLoss") is not None else -1,
                        "avg_cadence": a.get("averageRunningCadenceInStepsPerMinute"),
                        "max_cadence": a.get("maxRunningCadenceInStepsPerMinute"),
                        "average_power": a.get("avgPower"),
                        "max_power": a.get("maxPower"),
                        "sport_title": a.get("activityName") or "",
                        "source": "garmin.connect",
                    }
                )
        except GarminConnectAuthenticationError:
            raise
        except Exception as err:  # noqa: BLE001
            _LOGGER.warning("Garmin get_activities err: %s", err)

        gears_norm: list[dict[str, Any]] = []
        try:
            pk = self._ensure_profile_pk_sync(api)
            if pk:
                for g in api.get_gear(pk) or []:
                    if not self._is_supported_gear(g):
                        continue
                    gid = str(g.get("uuid") or "")
                    if not gid:
                        continue
                    tot_m = 0.0
                    tot_cnt = 0
                    try:
                        gs = api.get_gear_stats(gid) or {}
                        tot_m = float(gs.get("totalDistance") or 0)
                        tot_cnt = int(gs.get("totalActivities") or 0)
                    except GarminConnectAuthenticationError:
                        raise
                    except Exception:  # noqa: BLE001
                        pass
                    make_model = " ".join(
                        x for x in (g.get("gearMakeName"), g.get("gearModelName")) if x
                    ).strip()
                    brand_model = str(
                        g.get("displayName") or g.get("customMakeModel") or make_model or "Garmin Gear"
                    ).strip()
                    gears_norm.append(
                        {
                            "gearId": gid,
                            "brandModel": brand_model,
                            "totalDistanceM": tot_m,
                            "totalCount": tot_cnt,
                            "targetDistanceM": float(g.get("maximumMeters") or 0),
                            "status": 1 if str(g.get("gearStatusName") or "active").lower() == "active" else 0,
                        }
                    )
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        if gears_norm and workouts_norm:
            for w in workouts_norm[:20]:
                try:
                    ag = api.get_activity_gear(w["trackid"]) or []
                    if isinstance(ag, list) and ag and isinstance(ag[0], dict) and ag[0].get("uuid"):
                        w["gearId"] = str(ag[0]["uuid"])
                except GarminConnectAuthenticationError:
                    raise
                except Exception:  # noqa: BLE001
                    pass

        weight_items: list[dict[str, Any]] = []
        try:
            w_res = api.get_weigh_ins(week_ago_str, today_str)
            weight_items = self._normalize_weight_items(w_res)
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        by_date = self._fetch_biometrics_window_sync(now - timedelta(days=7), now)

        self._persist_token_if_rotated()
        return {
            "workouts_raw": workouts_norm,
            "gears_raw": gears_norm,
            "weight_items": weight_items,
            "biometrics_by_date": by_date,
        }

    async def async_fetch_recent(self, now: datetime) -> dict[str, Any]:
        return await self._run(self._fetch_recent_sync, now)

    def _fetch_workout_detail_sync(
        self, trackid: str
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
        api = self._get_client_sync()
        det = api.get_activity_details(trackid, maxchart=2000, maxpoly=4000)
        if not isinstance(det, dict):
            return None

        descriptors = {
            d.get("metricsIndex"): d.get("key")
            for d in (det.get("metricDescriptors") or [])
            if d.get("metricsIndex") is not None
        }
        key_to_idx = {v: k for k, v in descriptors.items()}

        def _val(row: list[Any], *keys: str) -> float | None:
            for k in keys:
                idx = key_to_idx.get(k)
                if idx is not None and idx < len(row) and row[idx] is not None:
                    return float(row[idx])
            return None

        points: list[dict[str, Any]] = []
        metrics = det.get("activityDetailMetrics") or []
        t0: float | None = None
        for m_item in metrics:
            row = m_item.get("metrics") or []
            lat = _val(row, "directLatitude")
            lon = _val(row, "directLongitude")
            if lat is None or lon is None or (abs(lat) < 0.001 and abs(lon) < 0.001):
                continue
            ts = _val(row, "directTimestamp")
            if ts is not None and ts > 10_000_000_000:
                ts /= 1000.0
            if t0 is None and ts is not None:
                t0 = ts
            t_sec = int(round(ts - t0)) if (ts is not None and t0 is not None) else len(points)
            spd = _val(row, "directSpeed") or 0.0
            hr = _val(row, "directHeartRate")
            alt = _val(row, "directElevation")
            dist = _val(row, "sumDistance") or 0.0
            points.append(
                {
                    "lat": round(lat, 6),
                    "lon": round(lon, 6),
                    "t": max(0, t_sec),
                    "d": round(dist, 1),
                    "spd": round(spd, 2),
                    "pace": round(1000.0 / (spd * 60.0), 2) if spd > 0.2 else None,
                    "hr": int(round(hr)) if hr else None,
                    "alt": round(alt, 1) if alt is not None else None,
                }
            )

        if not points:
            for idx, p in enumerate((det.get("geoPolylineDTO") or {}).get("polyline") or []):
                if p.get("lat") is not None and p.get("lon") is not None:
                    points.append(
                        {
                            "lat": round(float(p["lat"]), 6),
                            "lon": round(float(p["lon"]), 6),
                            "t": idx,
                            "d": 0.0,
                            "spd": 0.0,
                            "pace": None,
                            "hr": None,
                            "alt": None,
                        }
                    )

        laps: list[dict[str, Any]] = []
        try:
            sp_res = api.get_activity_splits(trackid) or {}
            cum_s = 0
            for idx, lap in enumerate(sp_res.get("lapDTOs") or [], start=1):
                sec = int(round(float(lap.get("duration") or 0)))
                cum_s += sec
                m, s = divmod(cum_s, 60)
                laps.append(
                    {
                        "km": idx,
                        "seconds": sec,
                        "avg_hr": int(round(float(lap["averageHR"]))) if lap.get("averageHR") else None,
                        "cum_sec": cum_s,
                        "cum_str": f"{m:02d}:{s:02d}",
                    }
                )
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        zones: list[dict[str, Any]] = []
        zone_colors = {1: "#38bdf8", 2: "#10b981", 3: "#eab308", 4: "#f97316", 5: "#ef4444"}
        zone_names = {1: "Leggero", 2: "Intensivo", 3: "Aerobico", 4: "Anaerobico", 5: "VO2 max"}
        try:
            z_res = api.get_activity_hr_in_timezones(trackid) or []
            tot_z = sum(float(z.get("secsInZone") or 0) for z in z_res) or 1.0
            for z in z_res:
                zn = int(z.get("zoneNumber") or 1)
                sec = int(round(float(z.get("secsInZone") or 0)))
                m, s = divmod(sec, 60)
                zones.append(
                    {
                        "zone": zone_names.get(zn, f"Zona {zn}"),
                        "min_hr": int(z.get("zoneLowBoundary") or 0),
                        "max_hr": 200,
                        "seconds": sec,
                        "time_str": f"{m:02d}:{s:02d}",
                        "pct": round((sec / tot_z) * 100),
                        "color": zone_colors.get(zn, "#94a3b8"),
                    }
                )
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass
        
        try:
            a_type = str(
                ((det.get("summaryDTO") or {}).get("activityType") or {}).get("typeKey") or ""
            ).lower()
            if not a_type or any(
                k in a_type for k in ("strength", "hiit", "cardio", "fitness", "cross", "training", "gym")
            ):
                es_res = api.get_activity_exercise_sets(trackid)
                if isinstance(es_res, dict) and es_res.get("exerciseSets"):
                    det["exerciseSets"] = es_res["exerciseSets"]
        except GarminConnectAuthenticationError:
            raise
        except Exception:  # noqa: BLE001
            pass

        self._persist_token_if_rotated()
        return points, laps, zones, det

    async def async_fetch_workout_detail(
        self, trackid: str, source: str = "", heart_range: str = ""
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
        return await self._run(self._fetch_workout_detail_sync, trackid)

    def _fetch_all_weight_sync(self) -> list[dict[str, Any]]:
        api = self._get_client_sync()
        today_str = dt_util.now().strftime("%Y-%m-%d")
        start_str = (dt_util.now() - timedelta(days=730)).strftime("%Y-%m-%d")
        res = api.get_weigh_ins(start_str, today_str)
        self._persist_token_if_rotated()
        return self._normalize_weight_items(res)

    async def async_fetch_all_weight_records(self) -> list[dict[str, Any]]:
        if CAP_SCALE not in self.capabilities:
            return []
        return await self._run(self._fetch_all_weight_sync)