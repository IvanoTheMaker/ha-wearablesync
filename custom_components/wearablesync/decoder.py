"""Decoder per tracce GPS, battito, cadenza, potenza, pendenza, forza, parziali, modelli a intervalli ed export GPX."""
from __future__ import annotations

from datetime import datetime, timezone
import json
import math
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from .const import STRENGTH_EXERCISES


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1 - a)))


def decode_heart_rate(hr_str: str) -> list[tuple[int, int]]:
    """Decodifica '4,86;,1;,4;...' -> [(t_sec, bpm), ...]."""
    if not hr_str:
        return []
    out: list[tuple[int, int]] = []
    t = 0
    hr = 0
    for part in hr_str.split(";"):
        if not part or "," not in part:
            continue
        dt_s, dhr_s = part.split(",", 1)
        try:
            dt = int(dt_s) if dt_s else 1
            dhr = int(dhr_s)
        except ValueError:
            continue
        t += dt
        hr += dhr
        if hr > 0:
            out.append((t, hr))
    return out


def decode_dt_value_series(raw_str: str) -> list[tuple[int, float]]:
    """Decodifica serie 'dt,val;dt,val;...' (usata per speed e power_meter)."""
    if not raw_str:
        return []
    out: list[tuple[int, float]] = []
    t = 0
    for part in raw_str.split(";"):
        if not part or "," not in part:
            continue
        dt_s, val_s = part.split(",", 1)
        try:
            dt = int(dt_s) if dt_s else 1
            val = float(val_s)
        except ValueError:
            continue
        t += dt
        out.append((t, val))
    return out


def decode_gait_cadence(gait_str: str) -> list[tuple[int, int]]:
    """Decodifica 'dt,d_steps,cum_m,cadence_spm;...' -> [(t_sec, spm), ...]."""
    if not gait_str:
        return []
    out: list[tuple[int, int]] = []
    t = 0
    for part in gait_str.split(";"):
        if not part:
            continue
        cols = part.split(",")
        if len(cols) < 4:
            continue
        try:
            dt = int(cols[0]) if cols[0] else 1
            cad = int(float(cols[3]))
        except ValueError:
            continue
        t += dt
        if cad > 0:
            out.append((t, cad))
    return out


def decode_pace_series(pace_str: str) -> list[tuple[int, float]]:
    """Decodifica '0.55;0.50;...' (sec/m) -> [(t_sec, sec_per_km), ...]."""
    if not pace_str:
        return []
    out: list[tuple[int, float]] = []
    for idx, part in enumerate(pace_str.split(";")):
        if not part:
            continue
        try:
            spm = float(part)
        except ValueError:
            continue
        if 0.12 <= spm <= 1.5:
            out.append((idx, round(spm * 1000.0, 1)))
    return out


def compute_stride_series(
    speed_series: list[tuple[int, float]],
    cadence_series: list[tuple[int, int]],
) -> list[tuple[int, int]]:
    """Calcola la serie della falcata in cm da velocità (m/s) e cadenza (spm)."""
    if not speed_series or not cadence_series:
        return []
    out: list[tuple[int, int]] = []
    c_idx = 0
    for t, spd_ms in speed_series:
        while c_idx + 1 < len(cadence_series) and cadence_series[c_idx + 1][0] <= t:
            c_idx += 1
        cad = cadence_series[c_idx][1]
        if spd_ms > 0.4 and cad > 40 and abs(cadence_series[c_idx][0] - t) <= 5:
            stride_cm = round((spd_ms / (cad / 60.0)) * 100.0)
            if 30 <= stride_cm <= 220:
                out.append((t, stride_cm))
    return out


def compute_slope_distribution(points: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Calcola distribuzione In salita / Piano / In discesa dai punti GPS con altitudine."""
    valid = [p for p in points if p.get("alt") is not None]
    if len(valid) < 10:
        return None
    up_s = 0
    flat_s = 0
    down_s = 0
    n = len(valid)
    jl = 0
    jr = 0
    for i in range(n):
        ti = valid[i]["t"]
        while jl < i and ti - valid[jl]["t"] > 5:
            jl += 1
        while jr + 1 < n and valid[jr + 1]["t"] - ti <= 5:
            jr += 1
        dd = valid[jr]["d"] - valid[jl]["d"]
        dt = max(1, (valid[i]["t"] - valid[i - 1]["t"]) if i > 0 else 1)
        if dd >= 8.0:
            grade = ((valid[jr]["alt"] - valid[jl]["alt"]) / dd) * 100.0
            if grade > 1.3:
                up_s += dt
            elif grade < -1.3:
                down_s += dt
            else:
                flat_s += dt
        else:
            flat_s += dt
    tot = up_s + flat_s + down_s
    if tot <= 0:
        return None

    def _fmt(s: int) -> str:
        m, r = divmod(s, 60)
        return f"{m:02d}:{r:02d}"

    return {
        "uphill_s": up_s,
        "flat_s": flat_s,
        "downhill_s": down_s,
        "uphill_str": _fmt(up_s),
        "flat_str": _fmt(flat_s),
        "downhill_str": _fmt(down_s),
        "uphill_pct": round(up_s / tot * 100),
        "flat_pct": round(flat_s / tot * 100),
        "downhill_pct": round(down_s / tot * 100),
    }


def decode_gps_points(detail: dict[str, Any]) -> list[dict[str, Any]]:
    """Decodifica longitude_latitude + time + altitude + heart_rate in punti completi."""
    ll_str = detail.get("longitude_latitude") or ""
    if not ll_str.strip():
        return []

    raw_coords: list[tuple[float, float]] = []
    lat_acc = 0
    lon_acc = 0
    for pair in ll_str.split(";"):
        if not pair or "," not in pair:
            continue
        a_s, b_s = pair.split(",", 1)
        try:
            lat_acc += int(a_s)
            lon_acc += int(b_s)
        except ValueError:
            continue
        lat = lat_acc / 1e8
        lon = lon_acc / 1e8
        if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
            raw_coords.append((lat, lon))

    if not raw_coords:
        return []

    time_parts = [p for p in (detail.get("time") or "").split(";") if p]
    times: list[int] = []
    t_acc = 0
    for i in range(len(raw_coords)):
        if i < len(time_parts):
            try:
                t_acc += max(0, int(time_parts[i]))
            except ValueError:
                t_acc += 1
        else:
            t_acc += 1
        times.append(t_acc)

    alt_parts = (detail.get("altitude") or "").split(";")
    alts: list[float | None] = []
    for i in range(len(raw_coords)):
        val: float | None = None
        if i < len(alt_parts) and alt_parts[i]:
            try:
                raw_a = int(alt_parts[i])
                if raw_a > -100000:
                    val = round(raw_a / 100.0, 1)
            except ValueError:
                pass
        alts.append(val)

    hr_series = decode_heart_rate(detail.get("heart_rate") or "")
    hr_idx = 0
    hr_at_point: list[int | None] = []
    for t in times:
        while hr_idx + 1 < len(hr_series) and hr_series[hr_idx + 1][0] <= t:
            hr_idx += 1
        if hr_series and hr_series[hr_idx][0] <= t + 5:
            hr_at_point.append(hr_series[hr_idx][1])
        else:
            hr_at_point.append(None)

    cum_dist: list[float] = [0.0]
    for i in range(1, len(raw_coords)):
        d = _haversine_m(
            raw_coords[i - 1][0],
            raw_coords[i - 1][1],
            raw_coords[i][0],
            raw_coords[i][1],
        )
        dt = max(1, times[i] - times[i - 1])
        if d / dt > 60.0:
            d = 0.0
        cum_dist.append(cum_dist[-1] + d)

    points: list[dict[str, Any]] = []
    n = len(raw_coords)
    j_left = 0
    j_right = 0
    for i in range(n):
        ti = times[i]
        while j_left < i and ti - times[j_left] > 4:
            j_left += 1
        while j_right + 1 < n and times[j_right + 1] - ti <= 4:
            j_right += 1
        dt_win = times[j_right] - times[j_left]
        dd_win = cum_dist[j_right] - cum_dist[j_left]
        spd_ms = dd_win / dt_win if dt_win > 0 else 0.0
        spd_kmh = round(spd_ms * 3.6, 2)
        pace_min_km = round(1000.0 / (spd_ms * 60.0), 2) if spd_ms > 0.35 else None

        points.append(
            {
                "lat": round(raw_coords[i][0], 7),
                "lon": round(raw_coords[i][1], 7),
                "t": ti,
                "d": round(cum_dist[i], 1),
                "spd": spd_kmh,
                "pace": pace_min_km,
                "hr": hr_at_point[i],
                "alt": alts[i],
            }
        )
    return points


def _fmt_cum_ms(ms: int) -> str:
    tot_cs = round(max(0, ms) / 10)
    cs = tot_cs % 100
    tot_s = tot_cs // 100
    h, rem = divmod(tot_s, 3600)
    m, s = divmod(rem, 60)
    if h > 0:
        return f"{h}:{m:02d}:{s:02d}.{cs:02d}"
    return f"{m:02d}:{s:02d}.{cs:02d}"


def decode_kilo_pace(kilo_str: str) -> list[dict[str, Any]]:
    """Decodifica i parziali al km con durata cumulativa precisa."""
    if not kilo_str:
        return []
    laps: list[dict[str, Any]] = []
    cum_ms = 0
    for entry in kilo_str.split(";"):
        if not entry:
            continue
        cols = entry.split(",")
        if len(cols) < 6:
            continue
        try:
            km_idx = int(cols[0]) + 1
            sec = int(float(cols[1]))
            avg_hr = int(float(cols[4])) if cols[4] and int(float(cols[4])) > 0 else None
            cum_sec = int(float(cols[5])) if cols[5] else 0
            split_ms = int(float(cols[6])) if len(cols) > 6 and cols[6] else sec * 1000
            cadence = (
                int(float(cols[13]))
                if len(cols) > 13 and cols[13] and int(float(cols[13])) > 0
                else None
            )
        except ValueError:
            continue
        cum_ms += split_ms
        m, s = divmod(max(0, sec), 60)
        laps.append(
            {
                "km": km_idx,
                "seconds": sec,
                "split_ms": split_ms,
                "cum_sec": cum_sec,
                "cum_ms": cum_ms,
                "cum_str": _fmt_cum_ms(cum_ms),
                "pace_str": f"{m:02d}'{s:02d}\"",
                "avg_hr": avg_hr,
                "cadence": cadence,
            }
        )
    return laps


def decode_heart_range(hr_range: str, total_dur_s: int = 0) -> list[dict[str, Any]]:
    """Decodifica heart_range nelle 5 zone Zepp (range bpm e % identici all'app)."""
    if not hr_range:
        return []
    parsed: list[tuple[int, int]] = []
    for part in hr_range.split(";"):
        if "," not in part:
            continue
        sec_s, limit_s = part.split(",", 1)
        try:
            parsed.append((int(sec_s), int(limit_s)))
        except ValueError:
            continue
    if not parsed:
        return []

    if len(parsed) >= 6:
        meta = [
            (1, "Leggero", "#94a3b8"),
            (2, "Intensivo", "#38bdf8"),
            (3, "Aerobico", "#22c55e"),
            (4, "Anaerobico", "#f59e0b"),
            (5, "VO2 max", "#ef4444"),
        ]
        zones_raw = []
        tot_s = max(total_dur_s, sum(p[0] for p in parsed), 1)
        for idx, name, color in meta:
            sec, hi_raw = parsed[idx]
            lo = parsed[idx - 1][1]
            hi = hi_raw if idx == 5 else hi_raw - 1
            m, s = divmod(max(0, sec), 60)
            zones_raw.append(
                {
                    "zone": name,
                    "color": color,
                    "min_hr": lo,
                    "max_hr": hi,
                    "seconds": sec,
                    "minutes": round(sec / 60.0, 1),
                    "time_str": f"{m:02d}:{s:02d}",
                    "pct": int((sec / tot_s) * 100),
                }
            )
        zones_raw.reverse()
        return zones_raw

    tot_s = max(total_dur_s, sum(p[0] for p in parsed), 1)
    out = []
    for idx, (sec, hi) in enumerate(parsed):
        m, s = divmod(max(0, sec), 60)
        out.append(
            {
                "zone": f"Z{idx+1}",
                "color": "#38bdf8",
                "min_hr": 0,
                "max_hr": hi,
                "seconds": sec,
                "minutes": round(sec / 60.0, 1),
                "time_str": f"{m:02d}:{s:02d}",
                "pct": int((sec / tot_s) * 100),
            }
        )
    out.reverse()
    return out


# ----------------------------------------------------------------------
# MODELLI DI ALLENAMENTO (TEMPLATES) ED INTERVALLI ESEGUITI (LAP)
# ----------------------------------------------------------------------

def _expand_interval_node(node: dict[str, Any]) -> list[dict[str, Any]]:
    if not isinstance(node, dict):
        return []
    ntype = str(node.get("type") or "").upper()
    if ntype == "PARENT":
        res: list[dict[str, Any]] = []
        for ch in node.get("children") or []:
            res.extend(_expand_interval_node(ch))
        return res
    if ntype == "CIRCLE":
        times = int(node.get("circleTimes") or 1)
        inner: list[dict[str, Any]] = []
        for ch in node.get("children") or []:
            inner.extend(_expand_interval_node(ch))
        return inner * max(1, times)
    if ntype == "NODE":
        ti = node.get("trainingInterval") or {}
        return [
            {
                "interval_type": str(ti.get("intervalType") or "1"),
                "interval_unit": str(ti.get("intervalUnit") or "1"),
                "interval_unit_value": str(ti.get("intervalUnitValue") or ""),
                "desc": str(ti.get("intervalDesc") or ti.get("actionName") or ""),
                "action_id": ti.get("actionType"),
                "action_name": ti.get("actionName"),
                "weight": ti.get("strengthWeight"),
            }
        ]
    return []


def expand_template_intervals(template_data: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Espande la struttura ad albero PARENT/CIRCLE/NODE in una lista sequenziale piatta di intervalli."""
    if not template_data or not isinstance(template_data, dict):
        return []
    root = (
        template_data.get("trainingIntervals")
        or template_data.get("trainingInterval")
        or template_data.get("intervals")
        or template_data
    )
    return _expand_interval_node(root)


def decode_interval_laps(
    lap_str: str, template_data: dict[str, Any] | None = None
) -> list[dict[str, Any]]:
    """Decodifica lap di Zepp per allenamenti a intervalli e li associa per posizione al modello."""
    if not lap_str:
        return []

    tpl_steps = expand_template_intervals(template_data) if template_data else []
    intervals: list[dict[str, Any]] = []

    type_names = {
        "0": "Riscaldamento",
        "1": "Lavoro",
        "2": "Riposo",
        "4": "Defaticamento",
    }

    for idx, entry in enumerate(lap_str.split(";")):
        if not entry:
            continue
        cols = entry.split(",")
        if len(cols) < 28:
            continue
        try:
            lap_idx = int(cols[0])
            dur_s = int(float(cols[1]))
            avg_hr = int(float(cols[4])) if cols[4] and int(float(cols[4])) > 0 else None
            cum_s = int(float(cols[5])) if cols[5] else 0
            calories = round(float(cols[15]), 1) if len(cols) > 15 and cols[15] else 0.0
            phase_raw = cols[27] if len(cols) > 27 else "2"
            dur_ms = int(float(cols[43])) if len(cols) > 43 and cols[43] else dur_s * 1000
            cum_ms = int(float(cols[57])) if len(cols) > 57 and cols[57] else cum_s * 1000
        except ValueError:
            continue

        phase = "work" if phase_raw == "2" else ("rest" if phase_raw == "3" else "work")
        step_info = tpl_steps[idx] if idx < len(tpl_steps) else None

        name = ""
        target_str = ""
        if step_info:
            name = step_info.get("desc") or step_info.get("action_name") or ""
            st_type = step_info.get("interval_type")
            if not name:
                name = type_names.get(st_type, "Intervallo")

            u = step_info.get("interval_unit")
            v = step_info.get("interval_unit_value")
            if u == "0" and v:
                target_str = f"{float(v) / 1000.0:.2f} km"
            elif u == "1" and v:
                tm, ts = divmod(int(float(v)), 60)
                target_str = f"{tm:02d}:{ts:02d}"
            elif u == "8":
                target_str = "Libero" if v == "-1" else f"{v} rip"
        else:
            name = "Riposo" if phase == "rest" else f"Intervallo {lap_idx + 1}"

        m, s = divmod(max(0, dur_s), 60)
        intervals.append(
            {
                "index": lap_idx + 1,
                "name": name,
                "phase": phase,
                "duration_s": round(dur_ms / 1000.0, 1),
                "duration_str": f"{m:02d}:{s:02d}",
                "cum_s": round(cum_ms / 1000.0, 1),
                "avg_hr": avg_hr,
                "calories": calories,
                "target": target_str,
            }
        )
    return intervals


# ----------------------------------------------------------------------
# FORZA & RADAR MOVIMENTO
# ----------------------------------------------------------------------

_POS_TO_MUSCLE: dict[int, str] = {
    1: "abs", 2: "abs", 48: "abs", 49: "abs",
    3: "front_delts", 4: "front_delts",
    38: "rear_delts", 39: "rear_delts",
    5: "chest", 6: "chest",
    7: "obliques", 8: "obliques",
    10: "biceps", 11: "biceps",
    12: "forearms", 13: "forearms", 24: "forearms", 25: "forearms",
    14: "quads", 15: "quads", 32: "quads", 33: "quads",
    42: "inner_thighs", 43: "inner_thighs",
    30: "shins", 31: "shins",
    16: "calves", 17: "calves",
    19: "lats", 20: "lats",
    34: "upper_back", 35: "upper_back", 40: "upper_back", 41: "upper_back",
    22: "triceps", 23: "triceps",
    26: "glutes", 27: "glutes", 44: "glutes", 45: "glutes",
    28: "hamstrings", 29: "hamstrings",
    36: "lower_back", 37: "lower_back",
}

_ZEPPOS_CACHE: dict[int, dict[str, Any]] | None = None


def _get_zeppos_catalog() -> dict[int, dict[str, Any]]:
    global _ZEPPOS_CACHE
    if _ZEPPOS_CACHE is not None:
        return _ZEPPOS_CACHE
    cat: dict[int, dict[str, Any]] = {}
    jpath = Path(__file__).resolve().parent / "zeppos.json"
    if jpath.exists():
        try:
            raw = json.loads(jpath.read_text(encoding="utf-8"))
            valid_muscles = {
                "abs", "front_delts", "rear_delts", "chest", "obliques",
                "biceps", "forearms", "quads", "inner_thighs", "shins",
                "calves", "lats", "upper_back", "triceps", "glutes",
                "hamstrings", "lower_back",
            }
            for ex in raw.get("exercises") or []:
                aid = ex.get("actionType")
                if aid is None:
                    continue
                prim = {_POS_TO_MUSCLE[p] for p in (ex.get("mainPositions") or []) if p in _POS_TO_MUSCLE}
                sec = {_POS_TO_MUSCLE[p] for p in (ex.get("subPositions") or []) if p in _POS_TO_MUSCLE}
                if not prim and ex.get("filters", {}).get("muscle"):
                    for m in ex["filters"]["muscle"]:
                        if m in valid_muscles:
                            prim.add(m)
                        elif m == "lower_abs":
                            prim.add("abs")
                        elif m == "hip_flexors":
                            prim.add("quads")
                        elif m == "outer_hips":
                            prim.add("glutes")
                        elif m == "neck":
                            prim.add("upper_back")
                cat[int(aid)] = {
                    "name": ex.get("actionName") or ex.get("name") or f"Exercise #{aid}",
                    "primary": list(prim),
                    "secondary": list(sec - prim),
                }
        except (OSError, ValueError, TypeError):
            pass
    _ZEPPOS_CACHE = cat
    return cat

_GARMIN_CATEGORY_MUSCLES: dict[str, tuple[list[str], list[str]]] = {
    "BENCH_PRESS": (["chest"], ["triceps", "front_delts"]),
    "PUSH_UP": (["chest"], ["triceps", "front_delts", "abs"]),
    "FLYE": (["chest"], ["front_delts"]),
    "PULL_UP": (["lats", "upper_back"], ["biceps", "forearms"]),
    "ROW": (["lats", "upper_back"], ["biceps", "rear_delts", "lower_back"]),
    "LAT_PULLDOWN": (["lats"], ["biceps", "upper_back"]),
    "DEADLIFT": (["lower_back", "glutes", "hamstrings"], ["quads", "forearms", "upper_back"]),
    "HYPEREXTENSION": (["lower_back"], ["glutes", "hamstrings"]),
    "SHRUG": (["upper_back"], ["forearms"]),
    "SQUAT": (["quads", "glutes"], ["hamstrings", "lower_back", "abs"]),
    "LUNGE": (["quads", "glutes"], ["hamstrings", "calves"]),
    "LEG_CURL": (["hamstrings"], ["calves"]),
    "LEG_PRESS": (["quads", "glutes"], ["hamstrings"]),
    "CALF_RAISE": (["calves"], []),
    "HIP_RAISE": (["glutes"], ["hamstrings", "lower_back"]),
    "HIP_SWING": (["glutes", "hamstrings"], ["lower_back", "abs"]),
    "HIP_STABILITY": (["glutes"], ["abs", "lower_back"]),
    "SHOULDER_PRESS": (["front_delts"], ["triceps", "upper_back"]),
    "LATERAL_RAISE": (["front_delts", "rear_delts"], ["upper_back"]),
    "SHOULDER_STABILITY": (["front_delts", "rear_delts"], ["upper_back"]),
    "CURL": (["biceps"], ["forearms"]),
    "TRICEPS_EXTENSION": (["triceps"], []),
    "CARRY": (["forearms", "upper_back"], ["abs", "obliques"]),
    "CRUNCH": (["abs"], ["obliques"]),
    "SIT_UP": (["abs"], ["obliques"]),
    "PLANK": (["abs", "obliques"], ["lower_back", "front_delts"]),
    "CORE": (["abs", "obliques"], ["lower_back"]),
    "LEG_RAISE": (["abs"], ["quads"]),
    "CHOP": (["obliques", "abs"], ["front_delts"]),
    "OLYMPIC_LIFT": (["quads", "glutes", "upper_back"], ["hamstrings", "lower_back", "front_delts"]),
    "TOTAL_BODY": (["quads", "glutes", "chest", "lats"], ["abs", "front_delts"]),
    "CARDIO": (["quads", "calves"], ["glutes", "abs"]),
    "PLYO": (["quads", "calves", "glutes"], ["hamstrings"]),
}


def decode_strength_data(
    w_raw: dict[str, Any], d_raw: dict[str, Any], total_dur_s: int = 0
) -> dict[str, Any] | None:
    """Decodifica serie, ripetizioni, pesi (kg), muscoli e i 5 punteggi del radar movimento."""
    sets: list[dict[str, Any]] = []
    primary_muscles: set[str] = set()
    secondary_muscles: set[str] = set()
    lap_str = d_raw.get("lap") or ""

    def _add_ex(aid: int) -> str:
        info = _get_zeppos_catalog().get(aid) or STRENGTH_EXERCISES.get(aid)
        if isinstance(info, dict):
            primary_muscles.update(info.get("primary") or [])
            secondary_muscles.update(info.get("secondary") or [])
            return str(info.get("name") or f"Exercise #{aid}")
        return f"Exercise #{aid}" if aid > 0 else "Free Set"

    if lap_str:
        prev_cum_ms = 0
        for entry in lap_str.split(";"):
            if not entry:
                continue
            cols = entry.split(",")
            if len(cols) < 29:
                continue
            try:
                set_idx = int(cols[0]) + 1
                dur_s = int(float(cols[1]))
                avg_hr = int(float(cols[4])) if cols[4] and int(float(cols[4])) > 0 else None
                weight = round(float(cols[21]), 1) if cols[21] and float(cols[21]) > 0 else None
                reps = int(float(cols[22])) if cols[22] else 0
                action_id = int(float(cols[28])) if cols[28] else 0
                dur_ms = int(float(cols[43])) if len(cols) > 43 and cols[43] and int(float(cols[43])) > 0 else dur_s * 1000
                cum_ms = int(float(cols[57])) if len(cols) > 57 and cols[57] and int(float(cols[57])) > 0 else 0
            except ValueError:
                continue
            rest_ms = max(0, (cum_ms - dur_ms) - prev_cum_ms) if cum_ms > 0 else 0
            if cum_ms > 0:
                prev_cum_ms = cum_ms
            sets.append({
                "set": set_idx,
                "action_id": action_id,
                "exercise": _add_ex(action_id),
                "reps": reps,
                "weight_kg": weight,
                "volume_kg": round(reps * weight, 1) if weight and reps > 0 else 0.0,
                "duration_s": round(dur_ms / 1000),
                "rest_s": round(rest_ms / 1000),
                "avg_hr": avg_hr,
            })

    if not sets and w_raw.get("strength_training_group"):
        try:
            grp = w_raw["strength_training_group"]
            if isinstance(grp, str):
                grp = json.loads(grp)
            if isinstance(grp, list):
                for idx, item in enumerate(grp, start=1):
                    aid = int(item.get("actionType") or 0)
                    reps = int(item.get("count") or 0)
                    sets.append({
                        "set": idx,
                        "action_id": aid,
                        "exercise": _add_ex(aid),
                        "reps": reps,
                        "weight_kg": None,
                        "volume_kg": 0.0,
                        "duration_s": None,
                        "rest_s": None,
                        "avg_hr": None,
                    })
        except (ValueError, TypeError):
            pass
    
    if not sets and isinstance(d_raw.get("exerciseSets"), list):
        garmin_rest_s = 0
        set_counter = 0
        for item in d_raw["exerciseSets"]:
            if not isinstance(item, dict):
                continue
            set_type = str(item.get("setType") or "ACTIVE").upper()
            dur_s = int(round(float(item.get("duration") or 0)))
            if set_type == "REST":
                garmin_rest_s += dur_s
                continue
            ex_list = item.get("exercises") or []
            ex_info = ex_list[0] if ex_list and isinstance(ex_list[0], dict) else {}
            cat = str(ex_info.get("category") or item.get("category") or "").upper()
            sub = str(ex_info.get("name") or ex_info.get("subCategory") or "").upper()
            if cat in _GARMIN_CATEGORY_MUSCLES:
                p_list, s_list = _GARMIN_CATEGORY_MUSCLES[cat]
                primary_muscles.update(p_list)
                secondary_muscles.update(s_list)
            raw_label = sub or cat or "Strength Set"
            ex_name = raw_label.replace("_", " ").title()
            reps = int(item.get("repetitionCount") or 0)
            raw_w = item.get("weight")
            weight_kg: float | None = None
            if raw_w is not None and float(raw_w) > 0:
                wf = float(raw_w)
                weight_kg = round(wf / 1000.0, 1) if wf > 500 else round(wf, 1)
            set_counter += 1
            sets.append({
                "set": set_counter,
                "action_id": set_counter,
                "exercise": ex_name,
                "reps": reps,
                "weight_kg": weight_kg,
                "volume_kg": round(reps * weight_kg, 1) if weight_kg and reps > 0 else 0.0,
                "duration_s": dur_s or None,
                "rest_s": 0,
                "avg_hr": None,
            })
        if sets and garmin_rest_s > 0:
            sets[-1]["rest_s"] = garmin_rest_s

    secondary_muscles -= primary_muscles

    scores_dict: dict[str, float] | None = None
    raw_scores = w_raw.get("strengthScores")
    parsed_scores: list[float] = []
    if raw_scores:
        try:
            arr = json.loads(raw_scores) if isinstance(raw_scores, str) else raw_scores
            if isinstance(arr, list) and len(arr) >= 5:
                parsed_scores = [round(float(x), 1) for x in arr[:5]]
        except (ValueError, TypeError):
            pass

    if not parsed_scores and d_raw.get("strengthAssess"):
        try:
            assess = d_raw["strengthAssess"]
            if isinstance(assess, str):
                assess = json.loads(assess)
            if isinstance(assess, list):
                buckets: list[list[float]] = [[], [], [], [], []]
                for item in assess:
                    eq = item.get("eq") or []
                    for i in range(min(5, len(eq))):
                        sce = eq[i].get("sce")
                        if isinstance(sce, (int, float)) and sce >= 0:
                            buckets[i].append(float(sce))
                if all(buckets):
                    parsed_scores = [round(sum(b) / len(b), 1) for b in buckets]
        except (ValueError, TypeError):
            pass

    if len(parsed_scores) == 5:
        scores_dict = {
            "stability": parsed_scores[0],
            "consistency": parsed_scores[1],
            "continuity": parsed_scores[2],
            "rhythm": parsed_scores[3],
            "speed_decay": parsed_scores[4],
        }

    if not sets and not scores_dict:
        return None

    active_s = sum(s["duration_s"] or 0 for s in sets)
    rest_s = max(0, total_dur_s - active_s) if active_s > 0 and total_dur_s > active_s else sum(s["rest_s"] or 0 for s in sets)
    return {
        "sets": sets,
        "scores": scores_dict,
        "muscles": {
            "primary": sorted(primary_muscles),
            "secondary": sorted(secondary_muscles),
        },
        "total_sets": len(sets) or (int(w_raw["total_group"]) if int(w_raw.get("total_group") or -1) > 0 else 0),
        "total_reps": sum(s["reps"] for s in sets),
        "total_volume_kg": round(sum(s["volume_kg"] for s in sets), 1),
        "active_s": active_s,
        "rest_s": rest_s,
    }


def build_gpx(workout: dict[str, Any], points: list[dict[str, Any]]) -> str:
    """Genera una stringa XML GPX standard esportabile ovunque."""
    name = escape(str(workout.get("sport_name") or "Allenamento Zepp"))
    end_ts = int(workout.get("end_time") or 0)
    dur_s = int(workout.get("duration_s") or 0)
    start_ts = max(0, end_ts - dur_s)

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="Zepp Amazfit HA Integration" '
        'xmlns="http://www.topografix.com/GPX/1/1" '
        'xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">',
        f"  <trk><name>{name}</name><trkseg>",
    ]
    for p in points:
        iso_t = datetime.fromtimestamp(start_ts + int(p["t"]), tz=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        ele = f"<ele>{p['alt']}</ele>" if p.get("alt") is not None else ""
        ext = (
            f"<extensions><gpxtpx:TrackPointExtension>"
            f"<gpxtpx:hr>{p['hr']}</gpxtpx:hr>"
            f"</gpxtpx:TrackPointExtension></extensions>"
            if p.get("hr") is not None
            else ""
        )
        lines.append(
            f'    <trkpt lat="{p["lat"]}" lon="{p["lon"]}">{ele}<time>{iso_t}</time>{ext}</trkpt>'
        )
    lines.append("  </trkseg></trk></gpx>")
    return "\n".join(lines)