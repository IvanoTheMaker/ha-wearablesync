"""Xiaomi (Mi Fitness / Xiaomi Cloud) provider adapter for WearableSync."""
from __future__ import annotations

import asyncio
import base64
from datetime import datetime, timedelta, timezone
import gzip
import hashlib
import json
import logging
import math
import os
import struct
import time
from typing import Any
import urllib.parse

import aiohttp

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util

from ..const import (
    SPORT_TYPE_OTHER,
    AUTH_EMAIL,
    CAP_PAI,
    CAP_SCALE,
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
    CONF_XIAOMI_PASS_TOKEN,
    CONF_XIAOMI_REGION,
    CONF_XIAOMI_SECURITY,
    PROVIDER_XIAOMI,
    XIAOMI_HOSTS,
)
from .base import ProviderAuthError, WearableProvider

_LOGGER = logging.getLogger(__name__)

_XIAOMI_UA = "Android-13-1.0.0-Xiaomi-APP-com.xiaomi.wearable"
_XIAOMI_HOME_UA = "Android-7.1.1-1.0.0-ONEPLUS A3010-136-Xiaomi-APP-com.xiaomi.smarthome"
_FDS_AES_IV = b"1234567887654321"

_XIAOMI_SLEEP_MAP: dict[int, int] = {
    1: 7,  # Veglia (awake)
    2: 5,  # Profondo (deep)
    3: 4,  # Leggero (light)
    4: 8,  # REM
    5: 7,  # Veglia (awake)
}

XIAOMI_SPORT_TYPE_MAP: dict[str, int] = {
    "outdoor_running": 1,
    "running": 1,
    "treadmill": 3,
    "walking": 6,
    "outdoor_walking": 6,
    "indoor_walking": 8,
    "outdoor_cycling": 9,
    "cycling": 9,
    "indoor_cycling": 10,
    "swimming": 14,
    "pool_swimming": 14,
    "open_water_swimming": 15,
    "freestyle": 16,
    "free_training": 16,
    "indoor_fitness": 24,
    "hiking": 22,
    "trekking": 22,
    "trail_running": 7,
    "elliptical": 12,
    "rowing_machine": 23,
    "jump_rope": 21,
    "yoga": 60,
    "pilates": 61,
    "badminton": 92,
    "tennis": 17,
    "padel": 216,
}


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1 - a)))


def _b64u_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64u_decode(text: str) -> bytes:
    s = text.strip().strip('"')
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def _aes_decrypt_fds(object_key_b64: str, raw_text: str) -> bytes | None:
    """Decifra un file FDS di Mi Fitness (AES-128-CBC + PKCS7, IV fisso)."""
    try:
        from cryptography.hazmat.primitives import padding as sym_padding
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

        key = _b64u_decode(object_key_b64)
        ct = _b64u_decode(raw_text)
        dec = Cipher(algorithms.AES(key), modes.CBC(_FDS_AES_IV)).decryptor()
        padded = dec.update(ct) + dec.finalize()
        unpadder = sym_padding.PKCS7(128).unpadder()
        pt = unpadder.update(padded) + unpadder.finalize()
        if pt[:2] == b"\x1f\x8b":
            pt = gzip.decompress(pt)
        return pt
    except Exception as err:  # noqa: BLE001
        _LOGGER.debug("Xiaomi FDS AES decrypt error: %s", err)
        return None


def _gen_fds_suffix(sid: str, ts_sec: int, tz_in_15m: int, proto_type: int, file_type: int) -> str:
    """Costruisce il suffix FDS secondo FitnessFDSUploader + FitnessDataId.genDataTypeByte()."""
    data_type_byte = ((1 << 7) + ((proto_type & 0x1F) << 2) + (file_type & 0x03)) & 0xFF
    tz_clamped = max(-128, min(127, int(tz_in_15m)))
    key_bytes = struct.pack("<IbB", int(ts_sec) & 0xFFFFFFFF, tz_clamped, data_type_byte)
    sid_hash = _b64u_encode(hashlib.sha1(sid.encode("utf-8")).digest())
    return f"{_b64u_encode(key_bytes)}_{sid_hash}"


def _parse_xiaomi_metrics_bin(
    pt: bytes, start_ts: int
) -> tuple[dict[int, int], dict[int, int], dict[int, int]]:
    """Estrae (hr_map, cadence_map, stride_map) dal file binario metriche (fileType=0)."""
    hr_map: dict[int, int] = {}
    cad_map: dict[int, int] = {}
    stride_map: dict[int, int] = {}
    if len(pt) < 40:
        return hr_map, cad_map, stride_map

    # Auto-allinea l'offset iniziale (29 o 30 byte a seconda del firmware/sport)
    candidates = [30, 29, 28, 31, 32]
    target = struct.pack("<I", int(start_ts) & 0xFFFFFFFF)
    pos = pt.find(target, 12, 64)
    if pos >= 0:
        for delta in (8, 9, 10):
            if pos + delta not in candidates:
                candidates.insert(0, pos + delta)

    best_start = 30
    best_score = -1
    for cand in candidates:
        if cand < 20 or len(pt) < cand + 16:
            continue
        n_tot = (len(pt) - cand) // 8
        step = max(1, n_tot // 40)
        score = 0
        for idx in range(0, n_tot, step):
            off = cand + idx * 8
            b_hr = pt[off + 1]
            b_str = pt[off + 4]
            b_cad = pt[off + 5]
            if 40 <= b_hr <= 220:
                score += 2
            if b_str == 0 or 40 <= b_str <= 180:
                score += 1
            if b_cad == 0 or 50 <= b_cad <= 230:
                score += 1
        if (len(pt) - cand) % 8 == 0:
            score += 3
        if score > best_score:
            best_score = score
            best_start = cand

    n_rec = (len(pt) - best_start) // 8
    for idx in range(n_rec):
        off = best_start + idx * 8
        bpm = pt[off + 1]
        stride_cm = pt[off + 4]
        cad = pt[off + 5]
        if 35 <= bpm <= 220:
            hr_map[idx] = int(bpm)
        if 30 <= stride_cm <= 220:
            stride_map[idx] = int(stride_cm)
        if 40 <= cad <= 240:
            cad_map[idx] = int(cad)
    return hr_map, cad_map, stride_map


def _parse_xiaomi_gps_bin(
    pt: bytes, start_ts: int, hr_map: dict[int, int]
) -> list[dict[str, Any]]:
    """Estrae punti GPS completi dal file binario traccia (fileType=2: 9B header + 18B/punto)."""
    hdr_size = 9
    if len(pt) < hdr_size + 18 or (len(pt) - hdr_size) % 18 != 0:
        return []

    raw_pts: list[tuple[int, float, float]] = []
    n_rec = (len(pt) - hdr_size) // 18
    for idx in range(n_rec):
        off = hdr_size + idx * 18
        r_ts, lon, lat, _acc, _extra = struct.unpack_from("<IfffH", pt, off)
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            continue
        if abs(lat) < 0.001 and abs(lon) < 0.001:
            continue
        t_sec = max(0, int(r_ts) - int(start_ts)) if r_ts >= start_ts else idx
        raw_pts.append((t_sec, lat, lon))

    if not raw_pts:
        return []

    cum_dist = [0.0]
    for i in range(1, len(raw_pts)):
        d = _haversine_m(raw_pts[i - 1][1], raw_pts[i - 1][2], raw_pts[i][1], raw_pts[i][2])
        dt = max(1, raw_pts[i][0] - raw_pts[i - 1][0])
        if d / dt > 60.0:
            d = 0.0
        cum_dist.append(cum_dist[-1] + d)

    points: list[dict[str, Any]] = []
    n = len(raw_pts)
    jl = 0
    jr = 0
    for i in range(n):
        ti, lat, lon = raw_pts[i]
        while jl < i and ti - raw_pts[jl][0] > 4:
            jl += 1
        while jr + 1 < n and raw_pts[jr + 1][0] - ti <= 4:
            jr += 1
        dt_w = raw_pts[jr][0] - raw_pts[jl][0]
        dd_w = cum_dist[jr] - cum_dist[jl]
        spd_ms = dd_w / dt_w if dt_w > 0 else 0.0
        spd_kmh = round(spd_ms * 3.6, 2)
        pace_min_km = round(1000.0 / (spd_ms * 60.0), 2) if spd_ms > 0.35 else None

        hr_val = hr_map.get(ti)
        if hr_val is None and hr_map:
            near = min(hr_map.keys(), key=lambda k: abs(k - ti))
            if abs(near - ti) <= 3:
                hr_val = hr_map[near]

        points.append(
            {
                "lat": round(lat, 7),
                "lon": round(lon, 7),
                "t": ti,
                "d": round(cum_dist[i], 1),
                "spd": spd_kmh,
                "pace": pace_min_km,
                "hr": hr_val,
                "alt": None,
            }
        )
    return points


def _rc4_crypt(key_bytes: bytes, data: bytes) -> bytes:
    """Xiaomi MiCloud RC4 con scarto iniziale di 1024 byte (KSA drop-1024)."""
    s = list(range(256))
    j = 0
    klen = len(key_bytes)
    for i in range(256):
        j = (j + s[i] + key_bytes[i % klen]) & 0xFF
        s[i], s[j] = s[j], s[i]

    i = j = 0
    for _ in range(1024):
        i = (i + 1) & 0xFF
        j = (j + s[i]) & 0xFF
        s[i], s[j] = s[j], s[i]

    out = bytearray(len(data))
    for idx, b in enumerate(data):
        i = (i + 1) & 0xFF
        j = (j + s[i]) & 0xFF
        s[i], s[j] = s[j], s[i]
        out[idx] = b ^ s[(s[i] + s[j]) & 0xFF]
    return bytes(out)


def _rc4_decrypt_json(snonce: str, raw_txt: str) -> Any:
    """Decrypt and parse a response (blocking: run in the executor)."""
    dec = _rc4_crypt(base64.b64decode(snonce), base64.b64decode(raw_txt))
    return json.loads(dec.decode("utf-8"))


def _generate_nonce() -> str:
    ts_min = int(time.time() / 60)
    raw = os.urandom(8) + ts_min.to_bytes(4, "big")
    return base64.b64encode(raw).decode("ascii")


def _signed_nonce(ssecurity: str, nonce: str) -> str:
    h = hashlib.sha256()
    h.update(base64.b64decode(ssecurity))
    h.update(base64.b64decode(nonce))
    return base64.b64encode(h.digest()).decode("ascii")


def _generate_enc_signature(
    method: str, uri: str, signed_nonce: str, params: dict[str, str]
) -> str:
    parts = [method.upper(), uri]
    for k in sorted(params.keys()):
        parts.append(f"{k}={params[k]}")
    parts.append(signed_nonce)
    raw = "&".join(parts).encode("utf-8")
    return base64.b64encode(hashlib.sha1(raw).digest()).decode("ascii")


def _encrypt_params(
    method: str, uri: str, ssecurity: str, data_obj: dict[str, Any]
) -> tuple[dict[str, str], str, str]:
    nonce = _generate_nonce()
    snonce = _signed_nonce(ssecurity, nonce)
    key = base64.b64decode(snonce)

    raw_params: dict[str, str] = {
        "data": json.dumps(data_obj, separators=(",", ":"), ensure_ascii=False)
    }
    raw_params["rc4_hash__"] = _generate_enc_signature(method, uri, snonce, raw_params)

    enc_params: dict[str, str] = {}
    for k, v in raw_params.items():
        enc_params[k] = base64.b64encode(_rc4_crypt(key, v.encode("utf-8"))).decode("ascii")

    enc_params["signature"] = _generate_enc_signature(method, uri, snonce, enc_params)
    enc_params["_nonce"] = nonce
    enc_params["ssecurity"] = ssecurity
    return enc_params, snonce, nonce


async def _follow_location_for_tokens(
    session: aiohttp.ClientSession,
    jar: aiohttp.CookieJar,
    location: str,
) -> tuple[str, str]:
    service_token = ""
    pass_token = ""
    async with session.get(
        location, allow_redirects=True, timeout=aiohttp.ClientTimeout(total=15)
    ) as r3:
        for resp_obj in [*r3.history, r3]:
            if not service_token and "serviceToken" in resp_obj.cookies:
                service_token = resp_obj.cookies["serviceToken"].value
            if not pass_token and "passToken" in resp_obj.cookies:
                pass_token = resp_obj.cookies["passToken"].value
    for cookie in jar:
        if not service_token and cookie.key == "serviceToken" and cookie.value:
            service_token = cookie.value
        if not pass_token and cookie.key == "passToken" and cookie.value:
            pass_token = cookie.value
    return service_token, pass_token


async def async_login_xiaomi(
    hass: HomeAssistant, username: str, password: str
) -> dict[str, str]:
    dev_id = "wb_" + os.urandom(8).hex()
    headers = {"User-Agent": _XIAOMI_UA, "Accept": "*/*"}
    jar = aiohttp.CookieJar(unsafe=True)
    async with aiohttp.ClientSession(cookie_jar=jar, headers=headers) as session:
        jar.update_cookies({"deviceId": dev_id, "sdkVersion": "accountsdk-18.8.15"})

        url1 = "https://account.xiaomi.com/pass/serviceLogin?sid=miothealth&_json=true"
        async with session.get(url1, timeout=aiohttp.ClientTimeout(total=15)) as r1:
            txt1 = await r1.text()
            j1 = json.loads(txt1.replace("&&&START&&&", ""))
            sign = j1.get("_sign") or ""
            qs = j1.get("qs") or "%3Fsid%3Dmiothealth%26_json%3Dtrue"
            cb = j1.get("callback") or "https://hlth.io.mi.com/sts"
            if not sign and not j1.get("ssecurity"):
                raise ValueError("cannot_connect")

        if j1.get("ssecurity") and j1.get("location") and j1.get("userId"):
            j2 = j1
        else:
            pwd_hash = hashlib.md5(password.encode("utf-8")).hexdigest().upper()
            url2 = "https://account.xiaomi.com/pass/serviceLoginAuth2"
            payload2 = {
                "_json": "true",
                "qs": qs,
                "sid": j1.get("sid") or "miothealth",
                "_sign": sign,
                "callback": cb,
                "user": username.strip(),
                "hash": pwd_hash,
            }
            async with session.post(url2, data=payload2, timeout=aiohttp.ClientTimeout(total=15)) as r2:
                txt2 = await r2.text()
                j2 = json.loads(txt2.replace("&&&START&&&", ""))

        if j2.get("notificationUrl") or j2.get("captchaUrl"):
            raise ValueError("xiaomi_2fa")

        ssecurity = j2.get("ssecurity") or ""
        user_id = str(j2.get("userId") or "")
        location = j2.get("location") or ""
        if not ssecurity or not user_id or not location:
            raise ValueError("invalid_auth")

        service_token, cookie_pt = await _follow_location_for_tokens(session, jar, location)
        if not service_token:
            raise ValueError("invalid_auth")

        pass_token = str(j2.get("passToken") or cookie_pt or "")
        return {
            "user_id": user_id,
            "service_token": service_token,
            "ssecurity": ssecurity,
            "pass_token": pass_token,
        }


async def async_xiaomi_qr_start(hass: HomeAssistant) -> dict[str, Any]:
    dev_id = "wb_" + os.urandom(8).hex()
    headers = {"User-Agent": _XIAOMI_UA, "Accept": "*/*"}
    jar = aiohttp.CookieJar(unsafe=True)
    jar.update_cookies({"deviceId": dev_id, "sdkVersion": "accountsdk-18.8.15"})

    async with aiohttp.ClientSession(cookie_jar=jar, headers=headers) as session:
        url1 = "https://account.xiaomi.com/pass/serviceLogin?sid=miothealth&_json=true"
        async with session.get(url1, timeout=aiohttp.ClientTimeout(total=15)) as r1:
            txt1 = await r1.text()
            j1 = json.loads(txt1.replace("&&&START&&&", ""))
            raw_qs = j1.get("qs") or "%3Fsid%3Dmiothealth%26_json%3Dtrue"
            qs_val = urllib.parse.unquote(raw_qs)
            cb = j1.get("callback") or ""
            sid = j1.get("sid") or "miothealth"
            svc_param = j1.get("serviceParam") or ""
            if not cb:
                raise ValueError("cannot_connect")

        query_params = {
            "_qrsize": "240",
            "qs": qs_val,
            "callback": cb,
            "_hasLogo": "false",
            "sid": sid,
            "serviceParam": svc_param,
            "_locale": "en_US",
            "_dc": str(int(time.time() * 1000)),
        }
        url2 = "https://account.xiaomi.com/longPolling/loginUrl"
        async with session.get(url2, params=query_params, timeout=aiohttp.ClientTimeout(total=15)) as resp:
            txt = await resp.text()
            data = json.loads(txt.replace("&&&START&&&", ""))
            qr_url = data.get("qr") or ""
            lp_url = data.get("lp") or ""
            login_url = data.get("loginUrl") or qr_url
            if not qr_url or not lp_url:
                raise ValueError("cannot_connect")
            return {"dev_id": dev_id, "qr_url": qr_url, "lp_url": lp_url, "login_url": login_url}


async def async_xiaomi_qr_poll(
    hass: HomeAssistant, qr_state: dict[str, Any], timeout_s: int = 180
) -> dict[str, str]:
    headers = {"User-Agent": _XIAOMI_UA, "Accept": "*/*"}
    jar = aiohttp.CookieJar(unsafe=True)
    jar.update_cookies({"deviceId": qr_state["dev_id"], "sdkVersion": "accountsdk-18.8.15"})
    deadline = time.monotonic() + timeout_s

    async with aiohttp.ClientSession(cookie_jar=jar, headers=headers) as session:
        j_res: dict[str, Any] = {}
        while time.monotonic() < deadline:
            try:
                async with session.get(qr_state["lp_url"], timeout=aiohttp.ClientTimeout(total=25)) as resp:
                    if resp.status == 200:
                        txt = await resp.text()
                        parsed = json.loads(txt.replace("&&&START&&&", ""))
                        if parsed.get("ssecurity") and parsed.get("location") and parsed.get("userId"):
                            j_res = parsed
                            break
            except (aiohttp.ClientError, TimeoutError, ValueError):
                pass
            await asyncio.sleep(1.5)

        if not j_res:
            raise ValueError("qr_timeout")

        ssecurity = str(j_res["ssecurity"])
        user_id = str(j_res["userId"])
        location = str(j_res["location"])

        service_token, cookie_pt = await _follow_location_for_tokens(session, jar, location)
        if not service_token:
            raise ValueError("invalid_auth")

        pass_token = str(j_res.get("passToken") or cookie_pt or "")
        return {
            "user_id": user_id,
            "service_token": service_token,
            "ssecurity": ssecurity,
            "pass_token": pass_token,
        }


async def async_refresh_xiaomi_with_passtoken(
    hass: HomeAssistant, uid: str, pass_token: str, sid: str = "miothealth"
) -> dict[str, str]:
    if not uid or not pass_token:
        raise ValueError("invalid_auth")
    dev_id = "wb_" + os.urandom(8).hex()
    ua = _XIAOMI_HOME_UA if sid == "xiaomiio" else _XIAOMI_UA
    headers = {"User-Agent": ua, "Accept": "*/*"}
    jar = aiohttp.CookieJar(unsafe=True)
    jar.update_cookies(
        {
            "userId": uid,
            "passToken": pass_token,
            "deviceId": dev_id,
            "sdkVersion": "accountsdk-18.8.15",
        }
    )
    async with aiohttp.ClientSession(cookie_jar=jar, headers=headers) as session:
        url = f"https://account.xiaomi.com/pass/serviceLogin?sid={sid}&_json=true"
        async with session.get(url, timeout=aiohttp.ClientTimeout(total=15)) as resp:
            txt = await resp.text()
            j1 = json.loads(txt.replace("&&&START&&&", ""))
            ssecurity = str(j1.get("ssecurity") or "")
            location = str(j1.get("location") or "")
            if not ssecurity or not location:
                raise ValueError("invalid_auth")

        service_token, cookie_pt = await _follow_location_for_tokens(session, jar, location)
        if not service_token:
            raise ValueError("invalid_auth")

        new_pt = str(j1.get("passToken") or cookie_pt or pass_token)
        return {
            "user_id": str(j1.get("userId") or uid),
            "service_token": service_token,
            "ssecurity": ssecurity,
            "pass_token": new_pt,
        }


async def async_fetch_xiaomi_device_info(
    hass: HomeAssistant,
    region: str,
    uid: str,
    pass_token: str,
    watch_sids: set[str],
) -> dict[str, Any]:
    if not pass_token or not uid:
        return {}
    try:
        tok = await async_refresh_xiaomi_with_passtoken(hass, uid, pass_token, sid="xiaomiio")
        iot_host = "api.io.mi.com" if region == "cn" else f"{region}.api.io.mi.com"
        enc_params, snonce, _ = await hass.async_add_executor_job(
            _encrypt_params,
            "POST",
            "/home/device_list",
            tok["ssecurity"],
            {"getVirtualModel": False, "getHuamiDevices": 1},
        )
        headers = {
            "User-Agent": _XIAOMI_HOME_UA,
            "x-xiaomi-protocal-flag-cli": "PROTOCAL-HTTP2",
            "MIOT-ENCRYPT-ALGORITHM": "ENCRYPT-RC4",
            "Accept-Encoding": "identity",
            "Content-Type": "application/x-www-form-urlencoded",
            "Cookie": (
                f"userId={uid}; serviceToken={tok['service_token']}; "
                f"YetAnotherServiceToken={tok['service_token']}"
            ),
        }
        session = async_get_clientsession(hass)
        async with session.post(
            f"https://{iot_host}/app/home/device_list",
            data=enc_params,
            headers=headers,
            timeout=aiohttp.ClientTimeout(total=15),
        ) as resp:
            if resp.status != 200:
                return {}
            raw_txt = await resp.text()
            parsed = await hass.async_add_executor_job(_rc4_decrypt_json, snonce, raw_txt)
            dev_list = (parsed.get("result") or {}).get("list") or []
    except Exception as err:  # noqa: BLE001
        _LOGGER.debug("Xiaomi device_list fallback: %s", err)
        return {}

    out: dict[str, Any] = {}
    for d in dev_list:
        did = str(d.get("did") or "")
        model = str(d.get("model") or "").lower()
        name = str(d.get("name") or "").strip()
        fw = str((d.get("extra") or {}).get("fw_version") or "").strip() or None
        if not name:
            continue
        if "scale" in model or "yunmai" in model:
            out["scale_name"] = name
            out["scale_fw"] = fw
        elif did in watch_sids or any(
            k in model for k in (".watch.", ".band.", "miwear", "wearable", "hmpace")
        ):
            out["wearable_name"] = name
            out["wearable_fw"] = fw
            out["wearable_hw_model"] = model
    return out


async def async_xiaomi_request(
    hass: HomeAssistant,
    host: str,
    uid: str,
    service_token: str,
    ssecurity: str,
    path: str,
    data_obj: dict[str, Any] | None = None,
    method: str = "POST",
    sign_path: str | None = None,
) -> tuple[dict[str, Any] | None, int]:
    """Esegue chiamata firmata e cifrata RC4 verso hlth.io.mi.com (supporta GET/POST e sign_path custom)."""
    session = async_get_clientsession(hass)
    is_get = method.upper() == "GET"
    sig_p = sign_path or path
    enc_params, snonce, _ = await hass.async_add_executor_job(
        _encrypt_params, "GET" if is_get else "POST", sig_p, ssecurity, data_obj or {}
    )
    headers = {
        "User-Agent": _XIAOMI_UA,
        "x-xiaomi-protocal-flag-cli": "PROTOCAL-HTTP2",
        "MIOT-ENCRYPT-ALGORITHM": "ENCRYPT-RC4",
        "Accept-Encoding": "identity",
        "Content-Type": "application/x-www-form-urlencoded",
        "Cookie": f"userId={uid}; serviceToken={service_token}; YetAnotherServiceToken={service_token}",
    }
    url = f"https://{host}{path}"
    if is_get:
        url = f"{url}?{urllib.parse.urlencode(enc_params)}"

    try:
        req_coro = (
            session.get(url, headers=headers, timeout=aiohttp.ClientTimeout(total=20))
            if is_get
            else session.post(
                url, data=enc_params, headers=headers, timeout=aiohttp.ClientTimeout(total=20)
            )
        )
        async with req_coro as resp:
            if resp.status in (401, 403):
                return None, resp.status
            if resp.status != 200:
                return None, resp.status
            raw_txt = await resp.text()
            try:
                parsed = await hass.async_add_executor_job(_rc4_decrypt_json, snonce, raw_txt)
                return parsed, 200
            except Exception:  # noqa: BLE001
                try:
                    return json.loads(raw_txt), 200
                except ValueError:
                    return None, 500
    except (aiohttp.ClientError, TimeoutError):
        return None, 0


async def async_discover_xiaomi_host(
    hass: HomeAssistant,
    uid: str,
    service_token: str,
    ssecurity: str,
    preferred_region: str | None = None,
) -> tuple[str | None, str | None, str | None]:
    regions = [preferred_region] if preferred_region in XIAOMI_HOSTS else list(XIAOMI_HOSTS.keys())
    now_ts = int(time.time())

    async def _probe(reg: str) -> tuple[str, str, int]:
        host = XIAOMI_HOSTS[reg]
        res, status = await async_xiaomi_request(
            hass,
            host,
            uid,
            service_token,
            ssecurity,
            "/app/v1/data/get_fitness_data_by_time",
            {"start_time": now_ts - 86400, "end_time": now_ts},
        )
        if status == 200 and isinstance(res, dict) and res.get("code") in (0, 1, None):
            return reg, host, 200
        return reg, host, status

    results = await asyncio.gather(*(_probe(r) for r in regions))
    for reg, host, st in results:
        if st == 200:
            return reg, host, None
    if any(st in (401, 403) for _, _, st in results):
        return None, None, "invalid_auth"
    return None, None, "cannot_connect"


def _json_dict(raw: Any) -> dict[str, Any]:
    """Converte il campo value in dict; un record malformato viene ignorato."""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return {}
    return dict(raw) if isinstance(raw, dict) else {}


def _ts_to_local_date(ts_val: Any) -> str | None:
    try:
        t = int(ts_val)
        if t > 10_000_000_000:
            t //= 1000
        if t <= 0:
            return None
        return (
            datetime.fromtimestamp(t, tz=timezone.utc)
            .astimezone(dt_util.DEFAULT_TIME_ZONE)
            .strftime("%Y-%m-%d")
        )
    except (TypeError, ValueError):
        return None


def _ts_to_hhmm(ts_val: Any) -> str | None:
    try:
        t = int(ts_val)
        if t > 10_000_000_000:
            t //= 1000
        if t <= 0:
            return None
        return (
            datetime.fromtimestamp(t, tz=timezone.utc)
            .astimezone(dt_util.DEFAULT_TIME_ZONE)
            .strftime("%H:%M")
        )
    except (TypeError, ValueError):
        return None


class XiaomiProvider(WearableProvider):
    """Connettore cloud Xiaomi Mi Fitness (hlth.io.mi.com + api.io.mi.com + FDS GPS/HR)."""

    provider_id = PROVIDER_XIAOMI
    brand_name = "Xiaomi (Mi Fitness)"

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, db: Any) -> None:
        self.hass = hass
        self.entry = entry
        self.db = db
        self.uid: str = entry.data[CONF_USER_ID].strip()
        self.service_token: str = entry.data[CONF_APP_TOKEN].strip()
        self.ssecurity: str = entry.data.get(CONF_XIAOMI_SECURITY, "").strip()
        self.pass_token: str = entry.data.get(CONF_XIAOMI_PASS_TOKEN, "").strip()
        self.region: str = entry.data.get(CONF_XIAOMI_REGION, "de").strip()
        self.host: str = entry.data.get(CONF_HOST) or XIAOMI_HOSTS.get(self.region, "de.hlth.io.mi.com")
        self.auth_method: str = entry.data.get(CONF_AUTH_METHOD, "token")
        self.capabilities: set[str] = set()
        self.devices_info: dict[str, Any] = {
            "wearable_name": "Xiaomi Wearable",
            "wearable_fw": None,
            "scale_name": "Xiaomi Smart Scale",
            "scale_fw": None,
        }

    async def _try_auto_relogin(self) -> bool:
        if self.pass_token:
            try:
                res = await async_refresh_xiaomi_with_passtoken(
                    self.hass, self.uid, self.pass_token
                )
                self.uid = res["user_id"]
                self.service_token = res["service_token"]
                self.ssecurity = res["ssecurity"]
                self.pass_token = res.get("pass_token") or self.pass_token
                self.hass.config_entries.async_update_entry(
                    self.entry,
                    data={
                        **self.entry.data,
                        CONF_USER_ID: self.uid,
                        CONF_APP_TOKEN: self.service_token,
                        CONF_XIAOMI_SECURITY: self.ssecurity,
                        CONF_XIAOMI_PASS_TOKEN: self.pass_token,
                    },
                )
                _LOGGER.info("WearableSync (Xiaomi): serviceToken rinnovato silenziosamente via passToken")
                return True
            except Exception as err:  # noqa: BLE001
                _LOGGER.debug("Xiaomi rinnovo via passToken fallito: %s", err)

        if self.auth_method != AUTH_EMAIL:
            return False
        email = self.entry.data.get(CONF_EMAIL)
        password = self.entry.data.get(CONF_PASSWORD)
        if not email or not password:
            return False
        try:
            res = await async_login_xiaomi(self.hass, email, password)
            self.uid = res["user_id"]
            self.service_token = res["service_token"]
            self.ssecurity = res["ssecurity"]
            self.pass_token = res.get("pass_token") or self.pass_token
            self.hass.config_entries.async_update_entry(
                self.entry,
                data={
                    **self.entry.data,
                    CONF_USER_ID: self.uid,
                    CONF_APP_TOKEN: self.service_token,
                    CONF_XIAOMI_SECURITY: self.ssecurity,
                    CONF_XIAOMI_PASS_TOKEN: self.pass_token,
                },
            )
            return True
        except Exception:  # noqa: BLE001
            return False

    async def _post(
        self, path: str, payload: dict[str, Any] | None = None, retry_auth: bool = True
    ) -> dict[str, Any] | None:
        res, status = await async_xiaomi_request(
            self.hass, self.host, self.uid, self.service_token, self.ssecurity, path, payload, method="POST"
        )
        if status in (401, 403):
            if retry_auth and await self._try_auto_relogin():
                return await self._post(path, payload, retry_auth=False)
            raise ProviderAuthError(f"Xiaomi HTTP {status}")
        return res

    async def _get(
        self,
        path: str,
        payload: dict[str, Any] | None = None,
        retry_auth: bool = True,
        sign_path: str | None = None,
    ) -> dict[str, Any] | None:
        res, status = await async_xiaomi_request(
            self.hass,
            self.host,
            self.uid,
            self.service_token,
            self.ssecurity,
            path,
            payload,
            method="GET",
            sign_path=sign_path,
        )
        if status in (401, 403):
            if retry_auth and await self._try_auto_relogin():
                return await self._get(path, payload, retry_auth=False, sign_path=sign_path)
            raise ProviderAuthError(f"Xiaomi HTTP {status}")
        return res

    _incomplete = 0

    async def _fetch_pages(self, path: str, base: dict[str, Any]) -> list[dict[str, Any]]:
        """Scarica tutte le pagine di un endpoint dati, segnalando errori e troncamenti."""
        all_items: list[dict[str, Any]] = []
        next_key = ""
        for _ in range(200):
            payload = dict(base)
            if next_key:
                payload["next_key"] = next_key
            res = await self._post(path, payload)
            if not isinstance(res, dict) or res.get("code") not in (0, 1, None):
                _LOGGER.warning(
                    "Xiaomi %s (key=%s): risposta non valida, code=%s",
                    path, base.get("key"), res.get("code") if isinstance(res, dict) else None,
                )
                self._incomplete += 1
                break
            r_obj = res.get("result") or res.get("data") or {}
            all_items.extend(r_obj.get("data_list") or [])
            if not r_obj.get("has_more") or not r_obj.get("next_key"):
                break
            next_key = str(r_obj["next_key"])
            await asyncio.sleep(0.15)
        else:
            self._incomplete += 1
            _LOGGER.warning("Xiaomi %s (key=%s): limite di pagine raggiunto, %d record", path, base.get("key"), len(all_items))
        return all_items

    async def _fetch_daily_sleep(self, start_ts: int, end_ts: int) -> list[dict[str, Any]]:
        """Sonno dal report giornaliero, con una voce per ogni sessione."""
        rows = await self._fetch_pages(
            "/app/v1/data/get_aggregated_fitness_data_by_time",
            {
                "tag": "daily_report", "key": "sleep", "reverse": True, "limit": 50,
                "start_time": start_ts - 86400, "end_time": end_ts + 86400,
            },
        )
        out: list[dict[str, Any]] = []
        for row in rows:
            val = _json_dict(row.get("value"))
            if row.get("deleted") or not val:
                continue
            segments = [x for x in val.get("segment_details") or [] if isinstance(x, dict)]
            for seg in segments or [val]:
                seg = dict(seg)
                seg.setdefault("time", seg.get("wake_up_time") or row.get("time"))
                if len(segments) == 1 and val.get("sleep_score"):
                    seg.setdefault("sleep_score", val["sleep_score"])
                out.append({"key": "sleep", "time": row.get("time"), "value": seg})
        _LOGGER.debug("Xiaomi sleep daily: %d righe, %d sessioni", len(rows), len(out))
        return out

    async def _fetch_daily_resting_hr(self, start_ts: int, end_ts: int) -> list[dict[str, Any]]:
        """Battito a riposo dal report giornaliero (campo avg_rhr)."""
        rows = await self._fetch_pages(
            "/app/v1/data/get_aggregated_fitness_data_by_time",
            {
                "tag": "daily_report", "key": "heart_rate", "reverse": True, "limit": 50,
                "start_time": start_ts - 86400, "end_time": end_ts + 86400,
            },
        )
        out: list[dict[str, Any]] = []
        for row in rows:
            rhr = _json_dict(row.get("value")).get("avg_rhr")
            if rhr and not row.get("deleted"):
                out.append({"key": "resting_heart_rate", "time": row.get("time"), "value": {"bpm": rhr}})
        _LOGGER.debug("Xiaomi resting HR daily: %d righe, %d valori", len(rows), len(out))
        return out

    async def _fetch_fitness_items(self, start_ts: int, end_ts: int) -> list[dict[str, Any]]:
        window = {"start_time": start_ts, "end_time": end_ts}
        path = "/app/v1/data/get_fitness_data_by_time"
        items: list[dict[str, Any]] = []
        day_start = start_ts
        while day_start <= end_ts:  # un giorno per richiesta, ognuno con il proprio limite di pagine
            day_end = min(day_start + 86399, end_ts)
            items += await self._fetch_pages(path, {"start_time": day_start, "end_time": day_end})
            day_start = day_end + 1
        raw_sleep = await self._fetch_pages(path, {**window, "key": "sleep"})
        daily_sleep = await self._fetch_daily_sleep(start_ts, end_ts)
        _LOGGER.debug(
            "Xiaomi raw: %d record, chiavi=%s; sleep raw: %d",
            len(items), sorted({str(x.get("key")) for x in items}), len(raw_sleep),
        )
        # il daily va per primo: a parità di durata prevalgono i record grezzi
        daily_rhr = await self._fetch_daily_resting_hr(start_ts, end_ts)
        return daily_sleep + daily_rhr + [x for x in items + raw_sleep if not x.get("deleted")]

    async def _fetch_sport_records(self) -> list[dict[str, Any]]:
        """Scarica tutta la cronologia allenamenti paginando next_key / watermark."""
        all_recs: list[dict[str, Any]] = []
        seen: set[tuple[str, str, int]] = set()
        wm: Any = 0
        next_key = ""
        for _ in range(30):
            payload: dict[str, Any] = {"watermark": wm}
            if next_key:
                payload["next_key"] = next_key
            try:
                res = await self._get("/app/v1/data/get_sport_records_by_watermark", payload)
            except ProviderAuthError:
                raise
            except Exception as err:  # noqa: BLE001
                _LOGGER.debug("Xiaomi get_sport_records_by_watermark: %s", err)
                break
            if not isinstance(res, dict):
                break
            r_obj = res.get("result") or {}
            recs = r_obj.get("sport_records") or []
            added = 0
            for r in recs:
                r_id = (str(r.get("sid") or ""), str(r.get("key") or ""), int(r.get("time") or 0))
                if r_id not in seen:
                    seen.add(r_id)
                    all_recs.append(r)
                    added += 1
            if not r_obj.get("has_more") or added == 0:
                break
            nk = str(r_obj.get("next_key") or "").strip()
            new_wm = r_obj.get("watermark")
            if nk and nk != next_key:
                next_key = nk
            elif new_wm is not None and new_wm != wm:
                wm = new_wm
                next_key = ""
            else:
                break
            await asyncio.sleep(0.15)
        return all_recs

    async def _fetch_fds_sport_files(
        self, sid: str, start_ts: int, tz_in_15m: int, proto_type: int
    ) -> tuple[bytes | None, bytes | None]:
        """Scarica e decifra i file binari FDS (fileType=0 metriche/HR, fileType=2 traccia GPS)."""
        suf_metrics = _gen_fds_suffix(sid, start_ts, tz_in_15m, proto_type, 0)
        suf_gps = _gen_fds_suffix(sid, start_ts, tz_in_15m, proto_type, 2)
        payload = {
            "did": sid,
            "items": [
                {"timestamp": start_ts, "suffix": suf_metrics},
                {"timestamp": start_ts, "suffix": suf_gps},
            ],
        }
        resp = await self._get(
            "/healthapp/service/gen_download_url",
            payload,
            sign_path="/service/gen_download_url",
        )
        res_map = (resp or {}).get("result") or {}
        if not isinstance(res_map, dict):
            return None, None

        session = async_get_clientsession(self.hass)

        async def _dl(key_name: str) -> bytes | None:
            info = res_map.get(key_name) or {}
            url = info.get("url")
            obj_key = info.get("obj_key") or info.get("object_key") or ""
            if not url or not obj_key:
                return None
            try:
                async with session.get(url, timeout=aiohttp.ClientTimeout(total=15)) as r:
                    if r.status != 200:
                        return None
                    raw_txt = await r.text()
                    return await self.hass.async_add_executor_job(
                        _aes_decrypt_fds, obj_key, raw_txt
                    )
            except (aiohttp.ClientError, TimeoutError):
                return None

        metrics_bytes, gps_bytes = await asyncio.gather(
            _dl(f"{suf_metrics}_{start_ts}"),
            _dl(f"{suf_gps}_{start_ts}"),
        )
        return metrics_bytes, gps_bytes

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

        has_hw_model = False
        if saved_devs:
            try:
                parsed_devs = json.loads(saved_devs)
                if isinstance(parsed_devs, dict):
                    self.devices_info.update(parsed_devs)
                    has_hw_model = "wearable_hw_model" in parsed_devs
            except (ValueError, TypeError):
                pass

        if not force and saved_caps and last_chk and (has_hw_model or not self.pass_token):
            try:
                if time.time() - int(last_chk) < 86400:
                    return self.capabilities, self.devices_info
            except (ValueError, TypeError):
                pass

        now = dt_util.now()
        s_ts = int((now - timedelta(days=14)).timestamp())
        e_ts = int(now.timestamp())
        fit_items = await self._fetch_fitness_items(s_ts, e_ts)
        sport_recs = await self._fetch_sport_records()

        caps: set[str] = {CAP_STEPS}
        keys_seen = {str(x.get("key") or "").lower() for x in fit_items}
        if any("sleep" in k for k in keys_seen):
            caps.add(CAP_SLEEP)
        if any("stress" in k for k in keys_seen):
            caps.add(CAP_STRESS)
        if any("spo2" in k for k in keys_seen):
            caps.add(CAP_SPO2)
        if any("vitality" in k for k in keys_seen):
            caps.add(CAP_PAI)
        if any("weight" in k for k in keys_seen):
            caps.add(CAP_SCALE)
        if sport_recs:
            caps.add(CAP_WORKOUTS)

        watch_sids = {str(x.get("sid")) for x in fit_items if str(x.get("sid") or "").isdigit()}
        for sr in sport_recs:
            sid_s = str(sr.get("sid") or "")
            if sid_s.isdigit():
                watch_sids.add(sid_s)

        dev_meta = await async_fetch_xiaomi_device_info(
            self.hass, self.region, self.uid, self.pass_token, watch_sids
        )
        if dev_meta:
            self.devices_info.update(dev_meta)
        elif watch_sids and self.devices_info.get("wearable_name") == "Xiaomi Wearable":
            self.devices_info["wearable_name"] = "Xiaomi Watch / Band"

        self.capabilities = caps
        await self.hass.async_add_executor_job(self.db.set_meta, "capabilities", json.dumps(sorted(caps)))
        await self.hass.async_add_executor_job(self.db.set_meta, "devices_info", json.dumps(self.devices_info))
        await self.hass.async_add_executor_job(self.db.set_meta, "cap_checked_at", str(int(time.time())))
        return self.capabilities, self.devices_info

    def _normalize_items(
        self, items: list[dict[str, Any]]
    ) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
        by_date: dict[str, dict[str, Any]] = {}
        weight_items: list[dict[str, Any]] = []
        seen_weights: set[int] = set()
        seen_step_buckets: set[tuple[str, int]] = set()
        seen_cal_buckets: set[tuple[str, int]] = set()
        intensity_by_date: dict[str, set[int]] = {}

        hr_points: list[tuple[int, int]] = []
        sleep_candidates: list[dict[str, Any]] = []
        stress_by_date: dict[str, list[tuple[int, int]]] = {}
        spo2_by_date: dict[str, tuple[int, int]] = {}

        for item in items:
            key = str(item.get("key") or "").lower()
            raw_val = item.get("value")
            val = _json_dict(raw_val)
            ts_item = int(
                val.get("device_wake_up_time")
                or val.get("date_time")
                or val.get("time")
                or item.get("time")
                or item.get("update_time")
                or 0
            )

            if key in ("heart_rate", "single_heart_rate"):
                t_hr = int(val.get("time") or item.get("time") or 0)
                bpm = int(val.get("bpm") or 0)
                if t_hr > 0 and 30 <= bpm <= 220:
                    hr_points.append((t_hr, bpm))
                continue

            dstr = _ts_to_local_date(ts_item)
            if not dstr:
                continue
            d = by_date.setdefault(dstr, {})

            if key == "steps":
                b_id = (key, ts_item)
                if b_id not in seen_step_buckets:
                    seen_step_buckets.add(b_id)
                    d["steps"] = int(d.get("steps") or 0) + int(val.get("steps") or val.get("step") or 0)
                    if val.get("distance") is not None:
                        cur_dis = float(d.get("distance_km") or 0.0)
                        d["distance_km"] = round(cur_dis + float(val["distance"]) / 1000.0, 2)
                    if val.get("calories") is not None and "calories_direct" not in d:
                        d["_step_cal"] = float(d.get("_step_cal") or 0.0) + float(val["calories"])
            elif key == "calories":
                b_id = (key, ts_item)
                if b_id not in seen_cal_buckets:
                    seen_cal_buckets.add(b_id)
                    d["calories_direct"] = float(d.get("calories_direct") or 0.0) + float(val.get("calories") or 0)
            elif key == "weight" and val.get("weight") is not None:
                if ts_item > 10_000_000_000:
                    ts_item //= 1000
                if ts_item not in seen_weights:
                    seen_weights.add(ts_item)
                    weight_items.append(
                        {
                            "generatedTime": ts_item,
                            "summary": {
                                "weight": float(val["weight"]),
                                "bmi": val.get("bmi"),
                                "fatRate": val.get("body_fat_rate") or val.get("fat_rate"),
                                "muscleRate": val.get("muscle_rate"),
                                "bodyWaterRate": val.get("water_rate"),
                                "visceralFat": val.get("visceral_fat"),
                                "boneMass": val.get("bone_mass"),
                                "metabolism": val.get("bmr") or val.get("metabolism"),
                                "bodyScore": val.get("body_score"),
                            },
                        }
                    )
            elif "sleep" in key:
                val["_dstr"] = dstr
                sleep_candidates.append(val)
            elif key == "resting_heart_rate":
                bpm = val.get("bpm") or val.get("resting_hr")
                if bpm and int(bpm) > 0:
                    d["resting_hr"] = int(bpm)
            elif key == "vitality":
                if val.get("latest_accumulated_vitality") is not None:
                    d["pai_total"] = round(float(val["latest_accumulated_vitality"]), 1)
                low_v = int(val.get("daily_low_intensity_vitality") or 0)
                med_v = int(val.get("daily_medium_intensity_vitality") or 0)
                high_v = int(val.get("daily_high_intensity_vitality") or 0)
                if (low_v + med_v + high_v) > 0:
                    d["pai_daily"] = float(low_v + med_v + high_v)
            elif "stress" in key:
                st_v = val.get("stress") if val.get("stress") is not None else val.get("avg_stress")
                if st_v is not None and 0 < int(st_v) <= 100:
                    stress_by_date.setdefault(dstr, []).append((ts_item, int(st_v)))
            elif "spo2" in key and val.get("spo2"):
                sp_v = int(val["spo2"])
                if 50 <= sp_v <= 100:
                    prev_sp = spo2_by_date.get(dstr)
                    if prev_sp is None or ts_item >= prev_sp[0]:
                        spo2_by_date[dstr] = (ts_item, sp_v)
            elif key == "intensity" and ts_item > 0:
                intensity_by_date.setdefault(dstr, set()).add(ts_item)

        for dstr, pts in stress_by_date.items():
            pts.sort(key=lambda x: x[0])
            vals = [p[1] for p in pts]
            d = by_date.setdefault(dstr, {})
            d["stress_current"] = vals[-1]
            d["stress_avg"] = round(sum(vals) / len(vals))
            d["stress_min"] = min(vals)
            d["stress_max"] = max(vals)

        for dstr, (ts_sp, sp_v) in spo2_by_date.items():
            d = by_date.setdefault(dstr, {})
            d["spo2"] = sp_v
            t_s = ts_sp // 1000 if ts_sp > 10_000_000_000 else ts_sp
            if t_s > 0:
                d["spo2_time"] = (
                    datetime.fromtimestamp(t_s, tz=timezone.utc)
                    .astimezone(dt_util.DEFAULT_TIME_ZONE)
                    .strftime("%d/%m/%Y %H:%M")
                )
        for dstr, ts_set in intensity_by_date.items():
            if ts_set:
                d = by_date.setdefault(dstr, {})
                d["active_min"] = len(ts_set)

        for val in sleep_candidates:
            dstr = val["_dstr"]
            d = by_date.setdefault(dstr, {})
            dp = int(val.get("sleep_deep_duration") or 0)
            lt = int(val.get("sleep_light_duration") or 0)
            rm = int(val.get("sleep_rem_duration") or 0)
            wk = int(val.get("sleep_awake_duration") or 0)
            tot = int(val.get("total_duration") or val.get("duration") or 0)
            if tot > 1440:
                tot //= 60
            if tot <= 0 and (dp + lt + rm) > 0:
                tot = dp + lt + rm

            if tot > 0 and tot >= int(d.get("sleep_total_min") or 0):
                d["sleep_total_min"] = tot
                d["sleep_deep_min"] = dp
                d["sleep_light_min"] = lt
                d["sleep_rem_min"] = rm
                d["sleep_awake_min"] = wk
                if val.get("sleep_score"):
                    d["sleep_score"] = int(val["sleep_score"])
                bt = int(val.get("bedtime") or val.get("device_bedtime") or 0)
                wt = int(val.get("device_wake_up_time") or val.get("wake_up_time") or 0)
                if bt > 0:
                    d["sleep_start"] = _ts_to_hhmm(bt)
                if wt > 0:
                    d["sleep_end"] = _ts_to_hhmm(wt)

                stg_items = val.get("items") or []
                if stg_items and bt > 0:
                    norm_stages: list[dict[str, int]] = []
                    for sg in stg_items:
                        sg_s = int(sg.get("start_time") or 0)
                        sg_e = int(sg.get("end_time") or 0)
                        if sg_e <= sg_s:
                            continue
                        s_off = max(0, round((sg_s - bt) / 60))
                        e_off = max(s_off + 1, round((sg_e - bt) / 60))
                        st_num = int(sg.get("state") or 3)
                        mode = _XIAOMI_SLEEP_MAP.get(st_num, 4)
                        norm_stages.append({"s": s_off, "e": e_off, "m": mode})
                    if norm_stages:
                        d["sleep_stages_json"] = json.dumps(norm_stages, separators=(",", ":"))

                if bt > 0 and wt > bt and hr_points:
                    night_hr = [
                        {"m": max(0, round((t - bt) / 60)), "v": bpm}
                        for t, bpm in hr_points
                        if bt <= t <= wt
                    ]
                    night_hr.sort(key=lambda x: x["m"])
                    if night_hr:
                        d["sleep_hr_json"] = json.dumps(night_hr, separators=(",", ":"))

        for d in by_date.values():
            if "calories_direct" in d:
                d["calories"] = round(d.pop("calories_direct"))
                d.pop("_step_cal", None)
            elif "_step_cal" in d:
                d["calories"] = round(d.pop("_step_cal"))

        weight_items.sort(key=lambda x: int(x["generatedTime"]), reverse=True)
        return by_date, weight_items

    def _normalize_workouts(self, sport_records: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for r in sport_records:
            raw_v = r.get("value")
            val = json.loads(raw_v) if isinstance(raw_v, str) else (raw_v if isinstance(raw_v, dict) else {})
            key = str(r.get("key") or val.get("key") or "workout").lower()
            tid = XIAOMI_SPORT_TYPE_MAP.get(key, SPORT_TYPE_OTHER)

            start_t = int(val.get("start_time") or val.get("time") or r.get("time") or 0)
            dur_s = int(round(float(val.get("duration") or 0)))
            end_t = int(val.get("end_time") or (start_t + dur_s))
            dist_m = float(val.get("distance") or 0)
            cal = float(val.get("total_cal") or val.get("calories") or 0)

            avg_pace_val = val.get("avg_pace")
            avg_pace = (float(avg_pace_val) / 1000.0) if avg_pace_val and float(avg_pace_val) > 0 else (
                (dur_s / dist_m) if dist_m > 0 else 0.0
            )
            max_pace_val = val.get("max_pace")
            max_pace = (float(max_pace_val) / 1000.0) if max_pace_val and float(max_pace_val) > 0 else None

            sid_str = str(r.get("sid") or "xiaomi")
            trackid = f"xi_{sid_str}_{start_t}"

            title = key.replace("_", " ").title()
            if "manually" in sid_str:
                title = f"{title} (Manual)"

            out.append(
                {
                    "trackid": trackid,
                    "end_time": end_t,
                    "type": tid,
                    "run_time": dur_s,
                    "dis": dist_m,
                    "calorie": cal,
                    "avg_heart_rate": float(val.get("avg_hrm") or 0),
                    "max_heart_rate": int(val.get("max_hrm") or 0),
                    "min_heart_rate": int(val.get("min_hrm") or 0),
                    "avg_pace": avg_pace,
                    "max_pace": max_pace,
                    "exercise_load": int(val.get("vitality") or 0),
                    "total_step": int(val.get("steps") or 0),
                    "avg_cadence": int(val.get("avg_cadence") or 0),
                    "max_cadence": int(val.get("max_cadence") or 0),
                    "avg_stride_length": int(val.get("avg_stride") or 0) or None,
                    "sport_title": title,
                    "source": "xiaomi.mi_fitness",
                    "_xi_sid": sid_str,
                    "_xi_start_time": start_t,
                    "_xi_tz15": int(round(int(r.get("zone_offset") or 0) / 900))
                    if r.get("zone_offset") is not None
                    else int(val.get("timezone") or 0),
                    "_xi_proto_type": int(val.get("proto_type") or 0),
                    "_parsed_value": val,
                }
            )
        out.sort(key=lambda x: int(x["end_time"]), reverse=True)
        return out

    async def async_fetch_biometrics_window(
        self, start_dt: datetime, end_dt: datetime
    ) -> dict[str, dict[str, Any]]:
        items = await self._fetch_fitness_items(int(start_dt.timestamp()), int(end_dt.timestamp()))
        by_date, _ = await self.hass.async_add_executor_job(self._normalize_items, items)
        return by_date

    async def async_fetch_recent(self, now: datetime) -> dict[str, Any]:
        # si riparte dal giorno prima dell'ultimo dato ricevuto, al massimo 7 giorni indietro
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        oldest = midnight - timedelta(days=7)
        last = int(await self.hass.async_add_executor_job(self.db.get_meta, "xiaomi_last_data_ts") or 0)
        start = oldest
        if last:
            last_day = datetime.fromtimestamp(last, now.tzinfo).replace(hour=0, minute=0, second=0, microsecond=0)
            start = max(oldest, min(last_day, midnight) - timedelta(days=1))
        s_ts = int(start.timestamp())
        e_ts = int(now.timestamp())
        failed_before = self._incomplete
        fit_items = await self._fetch_fitness_items(s_ts, e_ts)
        times = [int(x.get("time") or 0) for x in fit_items if x.get("key") not in ("sleep", "resting_heart_rate")]
        newest = min(max(times, default=0), e_ts)
        if newest > last and self._incomplete == failed_before:
            await self.hass.async_add_executor_job(self.db.set_meta, "xiaomi_last_data_ts", str(newest))
        _LOGGER.debug("Xiaomi sync da %s, incompleto=%s", start, self._incomplete != failed_before)
        by_date, weight_items = await self.hass.async_add_executor_job(self._normalize_items, fit_items)
        sport_records = await self._fetch_sport_records()
        workouts_norm = await self.hass.async_add_executor_job(self._normalize_workouts, sport_records)

        new_caps = set(self.capabilities)
        if any(d.get("sleep_total_min") for d in by_date.values()):
            new_caps.add(CAP_SLEEP)
        if any(d.get("stress_avg") is not None for d in by_date.values()):
            new_caps.add(CAP_STRESS)
        if any(d.get("spo2") is not None for d in by_date.values()):
            new_caps.add(CAP_SPO2)
        if any(d.get("pai_total") is not None for d in by_date.values()):
            new_caps.add(CAP_PAI)
        if weight_items:
            new_caps.add(CAP_SCALE)
        if workouts_norm:
            new_caps.add(CAP_WORKOUTS)

        if new_caps != self.capabilities:
            self.capabilities = new_caps
            await self.hass.async_add_executor_job(
                self.db.set_meta, "capabilities", json.dumps(sorted(new_caps))
            )

        return {
            "workouts_raw": workouts_norm,
            "gears_raw": [],
            "weight_items": weight_items,
            "biometrics_by_date": by_date,
        }

    async def async_fetch_workout_detail(
        self, trackid: str, source: str = "", heart_range: str = ""
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
        """Scarica e decifra traccia GPS + battito da FDS e le 5 zone cardio Xiaomi."""
        workout_full = await self.hass.async_add_executor_job(self.db.get_workout_full, trackid)
        if not workout_full:
            return None

        w_raw = workout_full.get("w_raw") or {}
        val = w_raw.get("_parsed_value") or {}
        if not val and isinstance(w_raw.get("value"), str):
            try:
                val = json.loads(w_raw["value"])
            except Exception:  # noqa: BLE001
                val = {}

        # 1. Zone cardio (5 zone Xiaomi — mostrate solo se almeno una zona ha secondi > 0)
        zone_specs = [
            ("Leggero", "#94a3b8", "hrm_warm_up_duration"),
            ("Intensivo", "#38bdf8", "hrm_fat_burning_duration"),
            ("Aerobico", "#22c55e", "hrm_aerobic_duration"),
            ("Anaerobico", "#f59e0b", "hrm_anaerobic_duration"),
            ("VO2 max", "#ef4444", "hrm_extreme_duration"),
        ]
        tot_z_raw = sum(int(val.get(f) or 0) for _, _, f in zone_specs)
        zones: list[dict[str, Any]] = []
        if tot_z_raw > 0:
            for name, col, field in zone_specs:
                sec = int(val.get(field) or 0)
                m, s = divmod(sec, 60)
                zones.append(
                    {
                        "zone": name,
                        "color": col,
                        "min_hr": 0,
                        "max_hr": 0,
                        "seconds": sec,
                        "minutes": round(sec / 60.0, 1),
                        "time_str": f"{m:02d}:{s:02d}",
                        "pct": round((sec / tot_z_raw) * 100),
                    }
                )

        # 2. Download & decifratura file binari FDS (HR + Cadenza + Falcata + GPS)
        points: list[dict[str, Any]] = []
        laps: list[dict[str, Any]] = []
        d_out = dict(val)
        sid = str(w_raw.get("_xi_sid") or "")
        start_ts = int(w_raw.get("_xi_start_time") or val.get("start_time") or val.get("time") or 0)
        tz15 = int(w_raw.get("_xi_tz15") or val.get("timezone") or 0)
        proto_type = int(w_raw.get("_xi_proto_type") or val.get("proto_type") or 0)

        if sid and "manually" not in sid and start_ts > 0 and proto_type > 0:
            try:
                metrics_bin, gps_bin = await self._fetch_fds_sport_files(
                    sid, start_ts, tz15, proto_type
                )
                hr_map: dict[int, int] = {}
                cad_map: dict[int, int] = {}
                stride_map: dict[int, int] = {}
                if metrics_bin:
                    hr_map, cad_map, stride_map = await self.hass.async_add_executor_job(
                        _parse_xiaomi_metrics_bin, metrics_bin, start_ts
                    )
                if hr_map:
                    hr_parts = []
                    prev_t, prev_h = 0, 0
                    for t_k in sorted(hr_map):
                        dt_v = t_k - prev_t
                        hr_parts.append(f"{dt_v},{hr_map[t_k] - prev_h}")
                        prev_t, prev_h = t_k, hr_map[t_k]
                    d_out["heart_rate"] = ";".join(hr_parts)
                if cad_map:
                    gait_parts = []
                    prev_t = 0
                    for t_k in sorted(cad_map):
                        gait_parts.append(f"{max(1, t_k - prev_t)},0,0,{cad_map[t_k]}")
                        prev_t = t_k
                    d_out["gait"] = ";".join(gait_parts)
                if stride_map:
                    d_out["xiaomi_stride"] = [[t_k, stride_map[t_k]] for t_k in sorted(stride_map)]
                if gps_bin:
                    points = await self.hass.async_add_executor_job(
                        _parse_xiaomi_gps_bin, gps_bin, start_ts, hr_map
                    )
            except ProviderAuthError:
                raise
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Xiaomi FDS download/parse failed for %s: %s", trackid, err)

        # 3. Split automatici per km dai punti GPS
        if points:
            next_km = 1000.0
            km_idx = 1
            prev_t = 0
            km_hrs: list[int] = []
            for p in points:
                if p.get("hr") is not None:
                    km_hrs.append(int(p["hr"]))
                if p["d"] >= next_km:
                    sec = max(1, p["t"] - prev_t)
                    m_c, s_c = divmod(p["t"], 60)
                    laps.append(
                        {
                            "km": km_idx,
                            "seconds": sec,
                            "avg_hr": round(sum(km_hrs) / len(km_hrs)) if km_hrs else None,
                            "cum_sec": p["t"],
                            "cum_str": f"{m_c:02d}:{s_c:02d}",
                        }
                    )
                    prev_t = p["t"]
                    km_hrs = []
                    km_idx += 1
                    next_km += 1000.0

        return points, laps, zones, d_out

    async def async_fetch_all_weight_records(self) -> list[dict[str, Any]]:
        now = dt_util.now()
        s_ts = int((now - timedelta(days=365)).timestamp())
        items = await self._fetch_fitness_items(s_ts, int(now.timestamp()))
        _, weight_items = await self.hass.async_add_executor_job(self._normalize_items, items)
        return weight_items