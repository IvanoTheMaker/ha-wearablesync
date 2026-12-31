"""Sensori adattivi universali completi per WearableSync (Unofficial)."""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfLength, UnitOfMass, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import (
    CAP_BIOCHARGE,
    CAP_EMOTION,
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
    DOMAIN,
    PROVIDER_GARMIN,
    PROVIDER_XIAOMI,
    PROVIDER_ZEPP,
    SPORT_TYPES,
)
from .coordinator import WearableSyncCoordinator


@dataclass(frozen=True, kw_only=True)
class WearableSyncSensorDescription(SensorEntityDescription):
    device_group: str
    required_caps: tuple[str, ...]
    scale_field: str | None = None
    zepp_only: bool = False
    value_fn: Callable[[dict[str, Any]], Any]
    attrs_fn: Callable[[dict[str, Any]], dict[str, Any]] | None = None


def _last_w(d: dict[str, Any]) -> dict[str, Any]:
    ws = d.get("workouts") or []
    return ws[0] if ws else {}


def _hc_attrs(d: dict[str, Any]) -> dict[str, Any]:
    bio = d.get("biometrics") or {}
    hc = bio.get("hybrid_charge")
    wk = bio.get("hybrid_charge_wake")
    return {
        "wake": wk,
        "balance": (hc - wk) if (hc is not None and wk is not None) else None,
    }


SENSORS: tuple[WearableSyncSensorDescription, ...] = (
    # --- WORKOUTS ---
    WearableSyncSensorDescription(
        key="last_workout", name="Last workout", icon="mdi:run-fast",
        device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: _last_w(d).get("sport"),
        attrs_fn=lambda d: {
            "trackid": _last_w(d).get("trackid"), "date": _last_w(d).get("date"),
            "duration": _last_w(d).get("duration_str"), "distance_km": _last_w(d).get("distance_km"),
            "calories": _last_w(d).get("calories"), "avg_hr": _last_w(d).get("avg_hr"),
            "max_hr": _last_w(d).get("max_hr"), "pace": _last_w(d).get("pace_str"),
            "load": _last_w(d).get("load"), "te_aerobic": _last_w(d).get("te_aerobic"),
            "te_anaerobic": _last_w(d).get("te_anaerobic"), "gear": _last_w(d).get("gear"),
        },
    ),
    WearableSyncSensorDescription(
        key="last_workout_date", name="Last workout date", device_class=SensorDeviceClass.TIMESTAMP,
        icon="mdi:calendar-clock", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: _last_w(d).get("end_dt"),
    ),
    WearableSyncSensorDescription(
        key="last_workout_duration", name="Last workout duration", device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:timer-outline", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: _last_w(d).get("duration_min"),
    ),
    WearableSyncSensorDescription(
        key="last_workout_distance", name="Last workout distance", device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:map-marker-distance", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: _last_w(d).get("distance_km"),
    ),
    WearableSyncSensorDescription(
        key="last_workout_calories", name="Last workout calories", native_unit_of_measurement="kcal",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:fire",
        device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: _last_w(d).get("calories"),
    ),
    WearableSyncSensorDescription(
        key="last_workout_avg_hr", name="Last workout avg HR", native_unit_of_measurement="bpm",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:heart-pulse",
        device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: _last_w(d).get("avg_hr"),
    ),
    WearableSyncSensorDescription(
        key="last_workout_max_hr", name="Last workout max HR", native_unit_of_measurement="bpm",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:heart-flash",
        device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: _last_w(d).get("max_hr"),
    ),
    WearableSyncSensorDescription(
        key="last_workout_load", name="Last workout load", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:weight-lifter", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: _last_w(d).get("load"),
    ),
    WearableSyncSensorDescription(
        key="workouts_7d_count", name="Workouts 7d", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:counter", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: d.get("stats", {}).get("count_7d"),
        attrs_fn=lambda d: {
            "distance_km": d.get("stats", {}).get("dist_7d_km"),
            "duration_min": d.get("stats", {}).get("dur_7d_min"),
            "calories": d.get("stats", {}).get("cal_7d"),
            "load": d.get("stats", {}).get("load_7d"),
        },
    ),
    WearableSyncSensorDescription(
        key="workouts_7d_distance", name="Workouts 7d distance", device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:run", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: d.get("stats", {}).get("dist_7d_km"),
    ),
    WearableSyncSensorDescription(
        key="workouts_7d_load", name="Workouts 7d load", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:chart-bar", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: d.get("stats", {}).get("load_7d"),
    ),
    WearableSyncSensorDescription(
        key="workouts_30d_count", name="Workouts 30d", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:calendar-month", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: d.get("stats", {}).get("count_30d"),
        attrs_fn=lambda d: {"distance_km": d.get("stats", {}).get("dist_30d_km")},
    ),
    WearableSyncSensorDescription(
        key="workouts_total_count", name="Workouts total", state_class=SensorStateClass.TOTAL_INCREASING,
        icon="mdi:trophy-outline", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: d.get("stats", {}).get("count_total"),
        attrs_fn=lambda d: {"total_distance_km": d.get("stats", {}).get("dist_total_km")},
    ),
    WearableSyncSensorDescription(
        key="vo2_max", name="VO2 Max", native_unit_of_measurement="mL/kg/min",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:lungs",
        device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: d.get("stats", {}).get("latest_vo2max"),
    ),
    WearableSyncSensorDescription(
        key="archive_synced_details", name="Archive DB details", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:database-check", device_group="workouts", required_caps=(CAP_WORKOUTS,),
        value_fn=lambda d: d.get("archive", {}).get("synced_details"),
        attrs_fn=lambda d: {
            "total_workouts": d.get("archive", {}).get("total_workouts"),
            "syncing": d.get("archive", {}).get("syncing"),
            "db_path": d.get("archive", {}).get("db_path"),
        },
    ),

    # --- BIOMETRICS & SLEEP ---
    WearableSyncSensorDescription(
        key="steps_today", name="Steps today", native_unit_of_measurement="steps",
        state_class=SensorStateClass.TOTAL_INCREASING, icon="mdi:shoe-print",
        device_group="wearable", required_caps=(CAP_STEPS,),
        value_fn=lambda d: d.get("biometrics", {}).get("steps"),
        attrs_fn=lambda d: {"goal": d.get("biometrics", {}).get("step_goal")},
    ),
    WearableSyncSensorDescription(
        key="distance_today", name="Distance today", device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS, state_class=SensorStateClass.TOTAL_INCREASING,
        icon="mdi:walk", device_group="wearable", required_caps=(CAP_STEPS,),
        value_fn=lambda d: d.get("biometrics", {}).get("distance_km"),
    ),
    WearableSyncSensorDescription(
        key="calories_today", name="Calories today", native_unit_of_measurement="kcal",
        state_class=SensorStateClass.TOTAL_INCREASING, icon="mdi:fire",
        device_group="wearable", required_caps=(CAP_STEPS,),
        value_fn=lambda d: d.get("biometrics", {}).get("calories"),
    ),
    WearableSyncSensorDescription(
        key="active_minutes_today", name="Active minutes today", device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES, state_class=SensorStateClass.TOTAL_INCREASING,
        icon="mdi:clock-fast", device_group="wearable", required_caps=(CAP_STEPS,),
        value_fn=lambda d: d.get("biometrics", {}).get("active_min"),
    ),
    WearableSyncSensorDescription(
        key="resting_hr", name="Resting heart rate", native_unit_of_measurement="bpm",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:heart-pulse",
        device_group="wearable", required_caps=(CAP_SLEEP, CAP_PAI),
        value_fn=lambda d: d.get("biometrics", {}).get("resting_hr"),
    ),
    WearableSyncSensorDescription(
        key="sleep_total", name="Sleep total", device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:sleep", device_group="wearable", required_caps=(CAP_SLEEP,),
        value_fn=lambda d: d.get("biometrics", {}).get("sleep_total_min"),
        attrs_fn=lambda d: {
            "start": d.get("biometrics", {}).get("sleep_start"),
            "end": d.get("biometrics", {}).get("sleep_end"),
            "awake_min": d.get("biometrics", {}).get("sleep_awake_min"),
        },
    ),
    WearableSyncSensorDescription(
        key="sleep_deep", name="Sleep deep", device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:weather-night", device_group="wearable", required_caps=(CAP_SLEEP,),
        value_fn=lambda d: d.get("biometrics", {}).get("sleep_deep_min"),
    ),
    WearableSyncSensorDescription(
        key="sleep_light", name="Sleep light", device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:sleep", device_group="wearable", required_caps=(CAP_SLEEP,),
        value_fn=lambda d: d.get("biometrics", {}).get("sleep_light_min"),
    ),
    WearableSyncSensorDescription(
        key="sleep_rem", name="Sleep REM", device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:eye-outline", device_group="wearable", required_caps=(CAP_SLEEP,),
        value_fn=lambda d: d.get("biometrics", {}).get("sleep_rem_min"),
    ),
    WearableSyncSensorDescription(
        key="sleep_score", name="Sleep score", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:star-circle-outline", device_group="wearable", required_caps=(CAP_SLEEP,),
        value_fn=lambda d: d.get("biometrics", {}).get("sleep_score"),
    ),
    WearableSyncSensorDescription(
        key="sleep_hypopnea", name="Sleep hypopnea", native_unit_of_measurement="events/h",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:weather-windy",
        device_group="wearable", required_caps=(CAP_SLEEP,), zepp_only=True,
        value_fn=lambda d: d.get("biometrics", {}).get("sleep_hypopnea"),
    ),
    WearableSyncSensorDescription(
        key="hrv_last", name="HRV last", native_unit_of_measurement="ms",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:sine-wave",
        device_group="wearable", required_caps=(CAP_HRV_RMSSD, CAP_HRV_SDNN),
        value_fn=lambda d: d.get("biometrics", {}).get("hrv_last"),
    ),
    WearableSyncSensorDescription(
        key="hrv_avg", name="HRV average", native_unit_of_measurement="ms",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:chart-bell-curve",
        device_group="wearable", required_caps=(CAP_HRV_RMSSD, CAP_HRV_SDNN),
        value_fn=lambda d: d.get("biometrics", {}).get("hrv_avg"),
    ),
    WearableSyncSensorDescription(
        key="hybrid_charge", name="HybridCharge",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:battery-charging-90",
        device_group="wearable", required_caps=(CAP_BIOCHARGE,),
        value_fn=lambda d: d.get("biometrics", {}).get("hybrid_charge"),
        attrs_fn=_hc_attrs,
    ),
    WearableSyncSensorDescription(
        key="hybrid_charge_wake", name="HybridCharge wake",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:battery-high",
        device_group="wearable", required_caps=(CAP_BIOCHARGE,),
        value_fn=lambda d: d.get("biometrics", {}).get("hybrid_charge_wake"),
    ),
    WearableSyncSensorDescription(
        key="biocharge_physical", name="BioCharge physical", native_unit_of_measurement="%",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:battery-charging-80",
        device_group="wearable", required_caps=(CAP_BIOCHARGE,), zepp_only=True,
        value_fn=lambda d: d.get("biometrics", {}).get("biocharge_physical"),
    ),
    WearableSyncSensorDescription(
        key="biocharge_mental", name="BioCharge mental", native_unit_of_measurement="%",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:head-lightbulb-outline",
        device_group="wearable", required_caps=(CAP_BIOCHARGE,), zepp_only=True,
        value_fn=lambda d: d.get("biometrics", {}).get("biocharge_mental"),
    ),
    WearableSyncSensorDescription(
        key="biocharge_insight", name="BioCharge insight", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:gauge", device_group="wearable", required_caps=(CAP_BIOCHARGE,), zepp_only=True,
        value_fn=lambda d: d.get("biometrics", {}).get("biocharge_insight"),
    ),
    WearableSyncSensorDescription(
        key="stress_current", name="Stress current", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:brain", device_group="wearable", required_caps=(CAP_STRESS,),
        value_fn=lambda d: d.get("biometrics", {}).get("stress_current"),
        attrs_fn=lambda d: {
            "min": d.get("biometrics", {}).get("stress_min"),
            "max": d.get("biometrics", {}).get("stress_max"),
        },
    ),
    WearableSyncSensorDescription(
        key="stress_avg", name="Stress average", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:head-cog-outline", device_group="wearable", required_caps=(CAP_STRESS,),
        value_fn=lambda d: d.get("biometrics", {}).get("stress_avg"),
    ),
    WearableSyncSensorDescription(
        key="pai_total", name="PAI total", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:shield-star-outline", device_group="wearable", required_caps=(CAP_PAI,),
        value_fn=lambda d: d.get("biometrics", {}).get("pai_total"),
        attrs_fn=lambda d: {"daily": d.get("biometrics", {}).get("pai_daily")},
    ),
    WearableSyncSensorDescription(
        key="spo2", name="SpO2", native_unit_of_measurement="%",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:water-percent",
        device_group="wearable", required_caps=(CAP_SPO2,),
        value_fn=lambda d: d.get("biometrics", {}).get("spo2"),
        attrs_fn=lambda d: {"measured_at": d.get("biometrics", {}).get("spo2_time")},
    ),
    WearableSyncSensorDescription(
        key="readiness", name="Readiness score", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:lightning-bolt-circle", device_group="wearable", required_caps=(CAP_READINESS,),
        value_fn=lambda d: d.get("biometrics", {}).get("readiness"),
    ),
    WearableSyncSensorDescription(
        key="skin_temp_delta", name="Skin temperature delta", native_unit_of_measurement="°C",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:thermometer",
        device_group="wearable", required_caps=(CAP_SKIN_TEMP,),
        value_fn=lambda d: d.get("biometrics", {}).get("skin_temp_delta"),
    ),
    WearableSyncSensorDescription(
        key="emotion", name="Emotion state", icon="mdi:emoticon-outline",
        device_group="wearable", required_caps=(CAP_EMOTION,),
        value_fn=lambda d: d.get("biometrics", {}).get("emotion_label"),
    ),
    WearableSyncSensorDescription(
        key="lactate_hr", name="Lactate threshold HR", native_unit_of_measurement="bpm",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:heart-cog",
        device_group="wearable", required_caps=(CAP_LACTATE,),
        value_fn=lambda d: d.get("biometrics", {}).get("lactate_hr"),
    ),

    # --- SMART SCALE ---
    WearableSyncSensorDescription(
        key="scale_weight", name="Weight", device_class=SensorDeviceClass.WEIGHT,
        native_unit_of_measurement=UnitOfMass.KILOGRAMS, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:scale-bathroom", device_group="scale", required_caps=(CAP_SCALE,),
        value_fn=lambda d: d.get("scale", {}).get("weight"),
    ),
    WearableSyncSensorDescription(
        key="scale_bmi", name="BMI", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:human", device_group="scale", required_caps=(CAP_SCALE,),
        scale_field="bmi", value_fn=lambda d: d.get("scale", {}).get("bmi"),
    ),
    WearableSyncSensorDescription(
        key="scale_fat_rate", name="Body fat", native_unit_of_measurement="%",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:percent",
        device_group="scale", required_caps=(CAP_SCALE,), scale_field="fat_rate",
        value_fn=lambda d: d.get("scale", {}).get("fat_rate"),
        attrs_fn=lambda d: {"subcutaneous_fat": d.get("scale", {}).get("subcutaneous_fat")},
    ),
    WearableSyncSensorDescription(
        key="scale_muscle_rate", name="Muscle mass", native_unit_of_measurement="%",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:arm-flex",
        device_group="scale", required_caps=(CAP_SCALE,), scale_field="muscle_rate",
        value_fn=lambda d: d.get("scale", {}).get("muscle_rate"),
    ),
    WearableSyncSensorDescription(
        key="scale_skeletal_muscle", name="Skeletal muscle", device_class=SensorDeviceClass.WEIGHT,
        native_unit_of_measurement=UnitOfMass.KILOGRAMS, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:arm-flex-outline", device_group="scale", required_caps=(CAP_SCALE,),
        scale_field="skeletal_muscle", value_fn=lambda d: d.get("scale", {}).get("skeletal_muscle"),
    ),
    WearableSyncSensorDescription(
        key="scale_water_rate", name="Body water", native_unit_of_measurement="%",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:water-percent",
        device_group="scale", required_caps=(CAP_SCALE,), scale_field="body_water_rate",
        value_fn=lambda d: d.get("scale", {}).get("body_water_rate"),
    ),
    WearableSyncSensorDescription(
        key="scale_visceral_fat", name="Visceral fat", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:stomach", device_group="scale", required_caps=(CAP_SCALE,),
        scale_field="visceral_fat", value_fn=lambda d: d.get("scale", {}).get("visceral_fat"),
    ),
    WearableSyncSensorDescription(
        key="scale_bone_mass", name="Bone mass", device_class=SensorDeviceClass.WEIGHT,
        native_unit_of_measurement=UnitOfMass.KILOGRAMS, state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:bone", device_group="scale", required_caps=(CAP_SCALE,),
        scale_field="bone_mass", value_fn=lambda d: d.get("scale", {}).get("bone_mass"),
    ),
    WearableSyncSensorDescription(
        key="scale_metabolism", name="Basal metabolism", native_unit_of_measurement="kcal",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:fire-circle",
        device_group="scale", required_caps=(CAP_SCALE,), scale_field="metabolism",
        value_fn=lambda d: d.get("scale", {}).get("metabolism"),
    ),
    WearableSyncSensorDescription(
        key="scale_body_score", name="Body score", state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:medal-outline", device_group="scale", required_caps=(CAP_SCALE,),
        scale_field="body_score", value_fn=lambda d: d.get("scale", {}).get("body_score"),
    ),
    WearableSyncSensorDescription(
        key="scale_muscle_age", name="Body age", native_unit_of_measurement="years",
        state_class=SensorStateClass.MEASUREMENT, icon="mdi:account-clock-outline",
        device_group="scale", required_caps=(CAP_SCALE,), scale_field="muscle_age",
        value_fn=lambda d: d.get("scale", {}).get("muscle_age"),
    ),
)


def _with_alias(name: str, alias: str) -> str:
    return f"{name} ({alias})" if alias else name


def _device_info(coord: WearableSyncCoordinator, group: str) -> DeviceInfo:
    devs = coord.devices_info
    alias = getattr(coord, "alias", "") or ""
    brand = coord.provider.brand_name or "WearableSync"
    base_w = devs.get("wearable_name") or "Wearable Device"
    base_s = devs.get("scale_name") or "Smart Scale"

    if group == "scale":
        return DeviceInfo(
            identifiers={(DOMAIN, f"{coord.uid}_scale")},
            name=_with_alias(base_s, alias),
            manufacturer=brand,
            sw_version=devs.get("scale_fw"),
        )
    if group == "workouts":
        return DeviceInfo(
            identifiers={(DOMAIN, f"{coord.uid}_workouts")},
            name=_with_alias(f"{base_w} — Workouts", alias),
            manufacturer=brand,
            sw_version=devs.get("wearable_fw"),
        )
    return DeviceInfo(
        identifiers={(DOMAIN, f"{coord.uid}_wearable")},
        name=_with_alias(base_w, alias),
        manufacturer=brand,
        sw_version=devs.get("wearable_fw"),
    )


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coord: WearableSyncCoordinator = hass.data[DOMAIN][entry.entry_id]
    caps = set(coord.capabilities)
    scale_data = coord.data.get("scale") or {}

    entities: list[SensorEntity] = []
    for desc in SENSORS:
        if desc.zepp_only and coord.provider_id != PROVIDER_ZEPP:
            continue
        if not any(rc in caps for rc in desc.required_caps):
            continue
        if desc.scale_field and scale_data.get(desc.scale_field) is None:
            continue
        entities.append(WearableSyncStandardSensor(coord, desc))

    for tid in sorted((coord.data.get("last_by_type") or {}).keys()):
        if tid in SPORT_TYPES:
            entities.append(WearableSyncSportSensor(coord, tid))

    for gid, ginfo in (coord.data.get("gears") or {}).items():
        if ginfo.get("status") == 1:
            entities.append(WearableSyncGearSensor(coord, gid))

    async_add_entities(entities)


class WearableSyncStandardSensor(CoordinatorEntity[WearableSyncCoordinator], SensorEntity):
    entity_description: WearableSyncSensorDescription
    _attr_has_entity_name = True

    def __init__(self, coordinator: WearableSyncCoordinator, description: WearableSyncSensorDescription) -> None:
        super().__init__(coordinator)
        self.entity_description = description
        self._attr_unique_id = f"{coordinator.uid}_{description.key}"
        self._attr_device_info = _device_info(coordinator, description.device_group)

        if coordinator.provider_id == PROVIDER_GARMIN:
            if description.key == "hybrid_charge":
                self._attr_name = "Body Battery"
            elif description.key == "hybrid_charge_wake":
                self._attr_name = "Body Battery peak"
            elif description.key == "readiness":
                self._attr_name = "Training Readiness"
        elif coordinator.provider_id == PROVIDER_XIAOMI:
            if description.key == "pai_total":
                self._attr_name = "Vitality"

    @property
    def native_value(self) -> Any:
        return self.entity_description.value_fn(self.coordinator.data)

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        return self.entity_description.attrs_fn(self.coordinator.data) if self.entity_description.attrs_fn else None


class WearableSyncSportSensor(CoordinatorEntity[WearableSyncCoordinator], SensorEntity):
    _attr_has_entity_name = True
    _attr_icon = "mdi:medal"

    def __init__(self, coordinator: WearableSyncCoordinator, type_id: int) -> None:
        super().__init__(coordinator)
        self.type_id = type_id
        self._attr_name = f"Last {SPORT_TYPES[type_id]}"
        self._attr_unique_id = f"{coordinator.uid}_sport_{type_id}"
        self._attr_device_info = _device_info(coordinator, "workouts")

    @property
    def native_value(self) -> str | None:
        return (self.coordinator.data.get("last_by_type") or {}).get(self.type_id, {}).get("date")

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        w = (self.coordinator.data.get("last_by_type") or {}).get(self.type_id)
        if not w:
            return None
        return {
            "sport": w.get("sport"), "duration": w.get("duration_str"),
            "distance_km": w.get("distance_km"), "calories": w.get("calories"),
            "avg_hr": w.get("avg_hr"), "pace": w.get("pace_str"),
            "load": w.get("load"), "gear": w.get("gear"),
        }


class WearableSyncGearSensor(CoordinatorEntity[WearableSyncCoordinator], SensorEntity):
    _attr_has_entity_name = True
    _attr_device_class = SensorDeviceClass.DISTANCE
    _attr_native_unit_of_measurement = UnitOfLength.KILOMETERS
    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_icon = "mdi:shoe-sneaker"

    def __init__(self, coordinator: WearableSyncCoordinator, gear_id: str) -> None:
        super().__init__(coordinator)
        self.gear_id = gear_id
        info = coordinator.data.get("gears", {}).get(gear_id, {})
        self._attr_name = f"Gear {info.get('brand_model', gear_id)}"
        self._attr_unique_id = f"{coordinator.uid}_gear_{gear_id}"
        self._attr_device_info = _device_info(coordinator, "workouts")

    @property
    def native_value(self) -> float | None:
        g = self.coordinator.data.get("gears", {}).get(self.gear_id)
        return g.get("distance_km") if g else None

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        g = self.coordinator.data.get("gears", {}).get(self.gear_id)
        if not g:
            return None
        return {
            "model": g.get("brand_model"), "sessions": g.get("total_count"),
            "target_km": g.get("target_km"), "remaining_km": g.get("remaining_km"),
            "wear_pct": g.get("wear_pct"),
        }