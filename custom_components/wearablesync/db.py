"""Database SQLite universale per WearableSync."""
from __future__ import annotations

import json
import sqlite3
import time
from typing import Any

from .const import SPORT_TYPES


def _sport_label(type_id: Any, title: str | None) -> str:
    try:
        st = int(type_id)
    except (TypeError, ValueError):
        st = -1
    base = SPORT_TYPES.get(st, f"Sport ({st})")
    if title and str(title).strip():
        return f"{base} - {str(title).strip()}"
    return base


class WearableSyncDB:
    """Wrapper SQLite in modalità WAL."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=30)
        conn.row_factory = sqlite3.Row
        return conn

    def _ensure_column(self, conn: sqlite3.Connection, table: str, col: str, col_type: str) -> None:
        try:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {col_type};")
        except sqlite3.OperationalError:
            pass

    def init_db(self) -> None:
        with self._connect() as conn:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS workouts (
                    trackid TEXT PRIMARY KEY,
                    end_time INTEGER, type_id INTEGER, sport_name TEXT,
                    duration_s INTEGER, distance_m REAL, calories REAL,
                    avg_hr REAL, max_hr INTEGER, min_hr INTEGER, avg_pace REAL,
                    exercise_load INTEGER, te_aerobic REAL, te_anaerobic REAL,
                    vo2_max INTEGER, total_step INTEGER, altitude_ascend REAL,
                    altitude_descend REAL, gear_id TEXT, course_title TEXT,
                    heart_range TEXT, source TEXT, raw_json TEXT
                );
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_workouts_end_time ON workouts(end_time DESC);")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS workout_details (
                    trackid TEXT PRIMARY KEY,
                    has_gps INTEGER, points_count INTEGER, points_json TEXT,
                    laps_json TEXT, zones_json TEXT, raw_json TEXT, synced_at INTEGER
                );
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS gears (
                    gear_id TEXT PRIMARY KEY, brand_model TEXT,
                    total_distance_m REAL, total_count INTEGER,
                    target_distance_m REAL, status INTEGER, raw_json TEXT
                );
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS daily_biometrics (
                    date_str TEXT PRIMARY KEY,
                    steps INTEGER, distance_km REAL, calories INTEGER, active_min INTEGER,
                    resting_hr INTEGER, sleep_total_min INTEGER, sleep_deep_min INTEGER,
                    sleep_light_min INTEGER, sleep_rem_min INTEGER, sleep_awake_min INTEGER,
                    sleep_start TEXT, sleep_end TEXT, sleep_score INTEGER,
                    hrv_last INTEGER, hrv_avg REAL,
                    biocharge_physical REAL, biocharge_mental REAL, biocharge_insight INTEGER,
                    exertion_score INTEGER, hybrid_charge INTEGER, hybrid_charge_wake INTEGER,
                    stress_current INTEGER, stress_avg INTEGER,
                    stress_min INTEGER, stress_max INTEGER, pai_total REAL, pai_daily REAL,
                    spo2 INTEGER, readiness INTEGER, skin_temp_delta REAL,
                    emotion_label TEXT, lactate_hr INTEGER,
                    step_goal INTEGER, calorie_goal INTEGER,
                    sleep_hypopnea REAL, sleep_stages_json TEXT, sleep_hr_json TEXT,
                    sleep_resp_json TEXT, raw_json TEXT
                );
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS weight_records (
                    generated_time INTEGER PRIMARY KEY,
                    weight REAL, bmi REAL, fat_rate REAL, muscle_rate REAL,
                    skeletal_muscle REAL, body_water_rate REAL, visceral_fat REAL,
                    bone_mass REAL, metabolism REAL, muscle_age INTEGER, body_score INTEGER,
                    subcutaneous_fat REAL, protein_ratio REAL, stand_body_weight REAL,
                    raw_json TEXT
                );
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS training_templates (
                    template_id TEXT PRIMARY KEY,
                    client_workout_id INTEGER,
                    training_type_id INTEGER,
                    training_type_name TEXT,
                    title TEXT,
                    description TEXT,
                    data_version INTEGER,
                    status TEXT,
                    updated_at INTEGER,
                    intervals_json TEXT,
                    raw_json TEXT
                );
                """
            )
            for tbl in ("workouts", "gears", "daily_biometrics", "weight_records"):
                self._ensure_column(conn, tbl, "provider", "TEXT DEFAULT 'zepp'")
            for col, ctype in (
                ("hybrid_charge", "INTEGER"),
                ("hybrid_charge_wake", "INTEGER"),
                ("sleep_hypopnea", "REAL"),
                ("sleep_stages_json", "TEXT"),
                ("sleep_hr_json", "TEXT"),
                ("sleep_resp_json", "TEXT"),
            ):
                self._ensure_column(conn, "daily_biometrics", col, ctype)
            conn.commit()

    def get_meta(self, key: str) -> str | None:
        with self._connect() as conn:
            row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
            return row["value"] if row else None

    def set_meta(self, key: str, value: str) -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (key, value),
            )
            conn.commit()

    def upsert_workouts(self, rows: list[dict[str, Any]]) -> None:
        if not rows:
            return
        params = []
        for r in rows:
            tid = str(r.get("trackid") or "")
            if not tid:
                continue
            te_raw, ana_raw = r.get("te"), r.get("anaerobic_te")
            title = r.get("course_title") or r.get("sport_title")
            params.append(
                (
                    tid, int(r.get("end_time") or 0), int(r.get("type") or -1),
                    _sport_label(r.get("type"), title),
                    int(float(r.get("run_time") or 0)), float(r.get("dis") or 0),
                    float(r.get("calorie") or 0), float(r.get("avg_heart_rate") or 0),
                    int(r.get("max_heart_rate") or 0), int(r.get("min_heart_rate") or 0),
                    float(r.get("avg_pace") or 0), int(r.get("exercise_load") or 0),
                    round(te_raw / 10, 1) if isinstance(te_raw, (int, float)) and te_raw > 0 else None,
                    round(ana_raw / 10, 1) if isinstance(ana_raw, (int, float)) and ana_raw > 0 else None,
                    int(r["VO2_max"]) if isinstance(r.get("VO2_max"), (int, float)) and r["VO2_max"] > 0 else None,
                    int(r.get("total_step") or 0), float(r.get("altitude_ascend") or -1),
                    float(r.get("altitude_descend") or -1), r.get("gearId") or "",
                    title or "", r.get("heart_range") or "", r.get("source") or "",
                    json.dumps(r, ensure_ascii=False),
                )
            )
        with self._connect() as conn:
            conn.executemany(
                """
                INSERT INTO workouts (
                    trackid, end_time, type_id, sport_name, duration_s, distance_m,
                    calories, avg_hr, max_hr, min_hr, avg_pace, exercise_load,
                    te_aerobic, te_anaerobic, vo2_max, total_step, altitude_ascend,
                    altitude_descend, gear_id, course_title, heart_range, source, raw_json
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(trackid) DO UPDATE SET
                    end_time=excluded.end_time, type_id=excluded.type_id, sport_name=excluded.sport_name,
                    gear_id=excluded.gear_id, exercise_load=excluded.exercise_load,
                    raw_json=excluded.raw_json
                """,
                params,
            )
            conn.commit()

    def get_missing_detail_tracks(self, limit: int = 1000) -> list[tuple[str, str, str]]:
        with self._connect() as conn:
            cur = conn.execute(
                """
                SELECT w.trackid, w.source, w.heart_range
                FROM workouts w LEFT JOIN workout_details d ON w.trackid = d.trackid
                WHERE d.trackid IS NULL ORDER BY w.end_time DESC LIMIT ?
                """,
                (limit,),
            )
            return [(row["trackid"], row["source"], row["heart_range"]) for row in cur.fetchall()]

    def upsert_workout_detail(self, trackid: str, points: list[dict[str, Any]], laps: list[dict[str, Any]], zones: list[dict[str, Any]], raw_detail: dict[str, Any]) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO workout_details (trackid, has_gps, points_count, points_json, laps_json, zones_json, raw_json, synced_at)
                VALUES (?,?,?,?,?,?,?,?)
                ON CONFLICT(trackid) DO UPDATE SET
                    has_gps=excluded.has_gps, points_count=excluded.points_count,
                    points_json=excluded.points_json, laps_json=excluded.laps_json,
                    zones_json=excluded.zones_json, raw_json=excluded.raw_json, synced_at=excluded.synced_at
                """,
                (str(trackid), 1 if points else 0, len(points), json.dumps(points, separators=(",", ":")), json.dumps(laps, ensure_ascii=False), json.dumps(zones, ensure_ascii=False), json.dumps(raw_detail, ensure_ascii=False), int(time.time())),
            )
            conn.commit()

    def get_sync_counts(self) -> tuple[int, int]:
        with self._connect() as conn:
            tot = conn.execute("SELECT COUNT(*) FROM workouts").fetchone()[0]
            det = conn.execute("SELECT COUNT(*) FROM workout_details").fetchone()[0]
            return int(tot), int(det)

    def upsert_gears(self, gears_raw: list[dict[str, Any]]) -> None:
        if not gears_raw:
            return
        with self._connect() as conn:
            for g in gears_raw:
                gid = g.get("gearId")
                if not gid:
                    continue
                conn.execute(
                    """
                    INSERT INTO gears (gear_id, brand_model, total_distance_m, total_count, target_distance_m, status, raw_json)
                    VALUES (?,?,?,?,?,?,?)
                    ON CONFLICT(gear_id) DO UPDATE SET
                        brand_model=excluded.brand_model, total_distance_m=excluded.total_distance_m,
                        total_count=excluded.total_count, target_distance_m=excluded.target_distance_m,
                        status=excluded.status, raw_json=excluded.raw_json
                    """,
                    (gid, g.get("brandModel") or "", float(g.get("totalDistanceM") or 0), int(g.get("totalCount") or 0), float(g.get("targetDistanceM") or 0), int(g.get("status") or 1), json.dumps(g, ensure_ascii=False)),
                )
            conn.commit()

    def upsert_daily_biometrics_batch(self, by_date: dict[str, dict[str, Any]]) -> None:
        if not by_date:
            return
        params = []
        for date_str, b in by_date.items():
            if not date_str:
                continue
            params.append((
                date_str, b.get("steps"), b.get("distance_km"), b.get("calories"), b.get("active_min"),
                b.get("resting_hr"), b.get("sleep_total_min"), b.get("sleep_deep_min"),
                b.get("sleep_light_min"), b.get("sleep_rem_min"), b.get("sleep_awake_min"),
                b.get("sleep_start"), b.get("sleep_end"), b.get("sleep_score"),
                b.get("hrv_last"), b.get("hrv_avg"), b.get("biocharge_physical"),
                b.get("biocharge_mental"), b.get("biocharge_insight"), b.get("exertion_score"),
                b.get("hybrid_charge"), b.get("hybrid_charge_wake"),
                b.get("stress_current"), b.get("stress_avg"), b.get("stress_min"), b.get("stress_max"),
                b.get("pai_total"), b.get("pai_daily"), b.get("spo2"),
                b.get("readiness"), b.get("skin_temp_delta"), b.get("emotion_label"), b.get("lactate_hr"),
                b.get("step_goal"), b.get("calorie_goal"),
                b.get("sleep_hypopnea"), b.get("sleep_stages_json"), b.get("sleep_hr_json"),
                b.get("sleep_resp_json"), json.dumps(b, ensure_ascii=False),
            ))
        with self._connect() as conn:
            conn.executemany(
                """
                INSERT INTO daily_biometrics (
                    date_str, steps, distance_km, calories, active_min, resting_hr,
                    sleep_total_min, sleep_deep_min, sleep_light_min, sleep_rem_min, sleep_awake_min,
                    sleep_start, sleep_end, sleep_score, hrv_last, hrv_avg,
                    biocharge_physical, biocharge_mental, biocharge_insight, exertion_score,
                    hybrid_charge, hybrid_charge_wake,
                    stress_current, stress_avg, stress_min, stress_max, pai_total, pai_daily,
                    spo2, readiness, skin_temp_delta, emotion_label, lactate_hr,
                    step_goal, calorie_goal,
                    sleep_hypopnea, sleep_stages_json, sleep_hr_json, sleep_resp_json, raw_json
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(date_str) DO UPDATE SET
                    steps=COALESCE(excluded.steps, daily_biometrics.steps),
                    distance_km=COALESCE(excluded.distance_km, daily_biometrics.distance_km),
                    calories=COALESCE(excluded.calories, daily_biometrics.calories),
                    active_min=COALESCE(excluded.active_min, daily_biometrics.active_min),
                    resting_hr=COALESCE(excluded.resting_hr, daily_biometrics.resting_hr),
                    sleep_total_min=COALESCE(excluded.sleep_total_min, daily_biometrics.sleep_total_min),
                    sleep_deep_min=COALESCE(excluded.sleep_deep_min, daily_biometrics.sleep_deep_min),
                    sleep_light_min=COALESCE(excluded.sleep_light_min, daily_biometrics.sleep_light_min),
                    sleep_rem_min=COALESCE(excluded.sleep_rem_min, daily_biometrics.sleep_rem_min),
                    sleep_awake_min=COALESCE(excluded.sleep_awake_min, daily_biometrics.sleep_awake_min),
                    sleep_start=COALESCE(excluded.sleep_start, daily_biometrics.sleep_start),
                    sleep_end=COALESCE(excluded.sleep_end, daily_biometrics.sleep_end),
                    sleep_score=COALESCE(excluded.sleep_score, daily_biometrics.sleep_score),
                    hrv_last=COALESCE(excluded.hrv_last, daily_biometrics.hrv_last),
                    hrv_avg=COALESCE(excluded.hrv_avg, daily_biometrics.hrv_avg),
                    biocharge_physical=COALESCE(excluded.biocharge_physical, daily_biometrics.biocharge_physical),
                    biocharge_mental=COALESCE(excluded.biocharge_mental, daily_biometrics.biocharge_mental),
                    biocharge_insight=COALESCE(excluded.biocharge_insight, daily_biometrics.biocharge_insight),
                    exertion_score=COALESCE(excluded.exertion_score, daily_biometrics.exertion_score),
                    hybrid_charge=COALESCE(excluded.hybrid_charge, daily_biometrics.hybrid_charge),
                    hybrid_charge_wake=COALESCE(excluded.hybrid_charge_wake, daily_biometrics.hybrid_charge_wake),
                    stress_current=COALESCE(excluded.stress_current, daily_biometrics.stress_current),
                    stress_avg=COALESCE(excluded.stress_avg, daily_biometrics.stress_avg),
                    stress_min=COALESCE(excluded.stress_min, daily_biometrics.stress_min),
                    stress_max=COALESCE(excluded.stress_max, daily_biometrics.stress_max),
                    pai_total=COALESCE(excluded.pai_total, daily_biometrics.pai_total),
                    pai_daily=COALESCE(excluded.pai_daily, daily_biometrics.pai_daily),
                    spo2=COALESCE(excluded.spo2, daily_biometrics.spo2),
                    readiness=COALESCE(excluded.readiness, daily_biometrics.readiness),
                    skin_temp_delta=COALESCE(excluded.skin_temp_delta, daily_biometrics.skin_temp_delta),
                    emotion_label=COALESCE(excluded.emotion_label, daily_biometrics.emotion_label),
                    lactate_hr=COALESCE(excluded.lactate_hr, daily_biometrics.lactate_hr),
                    step_goal=COALESCE(excluded.step_goal, daily_biometrics.step_goal),
                    calorie_goal=COALESCE(excluded.calorie_goal, daily_biometrics.calorie_goal),
                    sleep_hypopnea=COALESCE(excluded.sleep_hypopnea, daily_biometrics.sleep_hypopnea),
                    sleep_stages_json=COALESCE(excluded.sleep_stages_json, daily_biometrics.sleep_stages_json),
                    sleep_hr_json=COALESCE(excluded.sleep_hr_json, daily_biometrics.sleep_hr_json),
                    sleep_resp_json=COALESCE(excluded.sleep_resp_json, daily_biometrics.sleep_resp_json),
                    raw_json=excluded.raw_json
                """,
                params,
            )
            conn.commit()

    def upsert_weight_records(self, items: list[dict[str, Any]]) -> None:
        if not items:
            return
        params = []
        for item in items:
            gt = item.get("generatedTime")
            s = item.get("summary") or {}
            if not gt:
                continue
            params.append((
                int(gt), s.get("weight"), s.get("bmi"), s.get("fatRate"), s.get("muscleRate"),
                s.get("skeletalMuscle"), s.get("bodyWaterRate"), s.get("visceralFat"),
                s.get("boneMass"), s.get("metabolism"), s.get("muscleAge"), s.get("bodyScore"),
                s.get("subcutaneousFat"), s.get("proteinRatio"), s.get("standBodyWeight"),
                json.dumps(item, ensure_ascii=False),
            ))
        with self._connect() as conn:
            conn.executemany(
                """
                INSERT INTO weight_records (
                    generated_time, weight, bmi, fat_rate, muscle_rate, skeletal_muscle,
                    body_water_rate, visceral_fat, bone_mass, metabolism, muscle_age, body_score,
                    subcutaneous_fat, protein_ratio, stand_body_weight, raw_json
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(generated_time) DO UPDATE SET raw_json=excluded.raw_json
                """,
                params,
            )
            conn.commit()

    def get_biometrics_history(self, days: int = 365) -> list[dict[str, Any]]:
        with self._connect() as conn:
            cur = conn.execute(
                "SELECT * FROM daily_biometrics ORDER BY date_str DESC LIMIT ?",
                (days,),
            )
            rows = []
            for r in cur.fetchall():
                d = dict(r)
                d.pop("raw_json", None)
                stages = d.pop("sleep_stages_json", None)
                hr_j = d.pop("sleep_hr_json", None)
                resp_j = d.pop("sleep_resp_json", None)
                d["has_sleep_detail"] = bool(stages or hr_j or resp_j)
                rows.append(d)
            rows.reverse()
            return rows

    def get_sleep_detail(self, date_str: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT date_str, sleep_total_min, sleep_deep_min, sleep_light_min,
                       sleep_rem_min, sleep_awake_min, sleep_start, sleep_end,
                       sleep_score, sleep_hypopnea, resting_hr, hrv_avg,
                       sleep_stages_json, sleep_hr_json, sleep_resp_json
                FROM daily_biometrics WHERE date_str = ?
                """,
                (date_str,),
            ).fetchone()
            if not row:
                return None
            d = dict(row)
            d["stages"] = json.loads(d.pop("sleep_stages_json") or "[]")
            d["hr_series"] = json.loads(d.pop("sleep_hr_json") or "[]")
            d["resp_series"] = json.loads(d.pop("sleep_resp_json") or "[]")
            return d

    def get_weight_history(self, limit: int = 2000) -> list[dict[str, Any]]:
        with self._connect() as conn:
            cur = conn.execute(
                "SELECT * FROM weight_records ORDER BY generated_time ASC LIMIT ?",
                (limit,),
            )
            rows = []
            for r in cur.fetchall():
                d = dict(r)
                d.pop("raw_json", None)
                rows.append(d)
            return rows

    def list_workouts(self, limit: int = 200) -> list[dict[str, Any]]:
        with self._connect() as conn:
            cur = conn.execute(
                """
                SELECT w.trackid, COALESCE(w.provider, 'zepp') AS provider, w.end_time, w.type_id, w.sport_name, w.duration_s,
                       w.distance_m, w.calories, w.avg_hr, w.max_hr, w.avg_pace,
                       w.exercise_load, w.te_aerobic, w.te_anaerobic, w.gear_id,
                       g.brand_model AS gear_name, COALESCE(d.has_gps, 0) AS has_gps
                FROM workouts w
                LEFT JOIN gears g ON w.gear_id = g.gear_id
                LEFT JOIN workout_details d ON w.trackid = d.trackid
                ORDER BY w.end_time DESC LIMIT ?
                """,
                (limit,),
            )
            return [dict(row) for row in cur.fetchall()]

    def get_workout_full(self, trackid: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT w.*, g.brand_model AS gear_name, d.has_gps, d.points_count,
                       d.points_json, d.laps_json, d.zones_json, d.raw_json AS detail_raw_json
                FROM workouts w
                LEFT JOIN gears g ON w.gear_id = g.gear_id
                LEFT JOIN workout_details d ON w.trackid = d.trackid
                WHERE w.trackid = ?
                """,
                (str(trackid),),
            ).fetchone()
            if not row:
                return None
            res = dict(row)
            res["points"] = json.loads(res.pop("points_json") or "[]")
            res["laps"] = json.loads(res.pop("laps_json") or "[]")
            res["zones"] = json.loads(res.pop("zones_json") or "[]")
            res["w_raw"] = json.loads(res.pop("raw_json") or "{}")
            res["d_raw"] = json.loads(res.pop("detail_raw_json") or "{}")
            return res
            
    def upsert_training_templates(self, items: list[dict[str, Any]], replace_all: bool = False) -> None:
        if not isinstance(items, list):
            return
        params = []
        keep_ids: list[str] = []
        for it in items:
            tid = str(it.get("id") or it.get("template_id") or "").strip()
            if not tid:
                continue
            keep_ids.append(tid)
            intervals_obj = it.get("trainingIntervals") or it.get("trainingInterval") or {}
            params.append(
                (
                    tid,
                    int(it.get("clientWorkoutId") or 0),
                    int(it.get("trainingTypeId") or 0),
                    str(it.get("trainingTypeName") or ""),
                    str(it.get("title") or ""),
                    str(it.get("description") or ""),
                    int(it.get("dataVersion") or 0),
                    str(it.get("status") or "AVAILABLE"),
                    int(it.get("updatedAt") or it.get("createdAt") or int(time.time() * 1000)),
                    json.dumps(intervals_obj, ensure_ascii=False),
                    json.dumps(it, ensure_ascii=False),
                )
            )
        with self._connect() as conn:
            if replace_all:
                if keep_ids:
                    placeholders = ",".join("?" for _ in keep_ids)
                    conn.execute(
                        f"DELETE FROM training_templates WHERE template_id NOT IN ({placeholders})",
                        keep_ids,
                    )
                else:
                    conn.execute("DELETE FROM training_templates")
            if params:
                conn.executemany(
                    """
                    INSERT INTO training_templates (
                        template_id, client_workout_id, training_type_id, training_type_name,
                        title, description, data_version, status, updated_at, intervals_json, raw_json
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                    ON CONFLICT(template_id) DO UPDATE SET
                        client_workout_id=excluded.client_workout_id,
                        training_type_id=excluded.training_type_id,
                        training_type_name=excluded.training_type_name,
                        title=excluded.title,
                        description=excluded.description,
                        data_version=excluded.data_version,
                        status=excluded.status,
                        updated_at=excluded.updated_at,
                        intervals_json=excluded.intervals_json,
                        raw_json=excluded.raw_json
                    """,
                    params,
                )
            conn.commit()

    def list_training_templates(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            cur = conn.execute(
                "SELECT * FROM training_templates ORDER BY updated_at DESC"
            )
            out = []
            for r in cur.fetchall():
                d = dict(r)
                d["intervals"] = json.loads(d.pop("intervals_json") or "{}")
                d.pop("raw_json", None)
                out.append(d)
            return out

    def get_template_by_title(self, title: str) -> dict[str, Any] | None:
        t_clean = str(title or "").strip().lower()
        if not t_clean:
            return None
        with self._connect() as conn:
            cur = conn.execute("SELECT * FROM training_templates ORDER BY updated_at DESC")
            for r in cur.fetchall():
                if str(r["title"] or "").strip().lower() == t_clean:
                    d = dict(r)
                    d["intervals"] = json.loads(d.pop("intervals_json") or "{}")
                    d.pop("raw_json", None)
                    return d
        return None

    def delete_training_template(self, template_id: str) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM training_templates WHERE template_id = ?", (str(template_id),))
            conn.commit()