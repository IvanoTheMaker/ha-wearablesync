"""Integrazione WearableSync per Home Assistant."""
from __future__ import annotations

import logging
from pathlib import Path
import shutil

import voluptuous as vol

from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers import config_validation as cv

from .const import CONF_PROVIDER, CONF_USER_ID, DOMAIN, PROVIDER_GARMIN
from .coordinator import WearableSyncCoordinator
from .providers.garmin import garmin_token_dir
from .views import (
    WearableSyncAccountsView,
    WearableSyncBiometricsView,
    WearableSyncBodyView,
    WearableSyncCapabilitiesView,
    WearableSyncRefreshView,
    WearableSyncSleepDetailView,
    WearableSyncTemplateDetailView,
    WearableSyncTemplatesView,
    WearableSyncWorkoutDetailView,
    WearableSyncWorkoutGpxView,
    WearableSyncWorkoutsListView,
    _account_id,
)

_LOGGER = logging.getLogger(__name__)

PLATFORMS: list[Platform] = [
    Platform.SENSOR,
    Platform.BUTTON,
]

CARDS_URL_BASE = "/wearablesync_cards"
CARDS_JS_PATH = f"{CARDS_URL_BASE}/wearablesync-cards.js"
CARDS_VERSION = "1.0.6"


def _get_target_coord(hass: HomeAssistant, account: str | None = None) -> WearableSyncCoordinator | None:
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


async def _async_register_cards(hass: HomeAssistant) -> None:
    """Serve le card integrate da custom_components/wearablesync/www/ e le registra in Lovelace."""
    if hass.data.get(f"{DOMAIN}_cards_registered"):
        return
    www_dir = Path(__file__).resolve().parent / "www"
    js_file = www_dir / "wearablesync-cards.js"
    if not js_file.exists():
        _LOGGER.debug("WearableSync cards file not found at %s", js_file)
        return

    try:
        await hass.http.async_register_static_paths(
            [StaticPathConfig(CARDS_URL_BASE, str(www_dir), cache_headers=True)]
        )
    except Exception as err:  # noqa: BLE001
        _LOGGER.debug("WearableSync static path registration skipped: %s", err)

    target_url = f"{CARDS_JS_PATH}?v={CARDS_VERSION}"
    try:
        lovelace_data = hass.data.get("lovelace")
        resources = (
            getattr(lovelace_data, "resources", None)
            if lovelace_data is not None
            else None
        )
        if resources is None and isinstance(lovelace_data, dict):
            resources = lovelace_data.get("resources")
        if resources is not None and hasattr(resources, "async_create_item"):
            if not getattr(resources, "loaded", True) and hasattr(resources, "async_load"):
                await resources.async_load()
            found = None
            for item in resources.async_items():
                if CARDS_JS_PATH in str(item.get("url") or ""):
                    found = item
                    break
            if found is None:
                await resources.async_create_item({"res_type": "module", "url": target_url})
            elif found.get("url") != target_url and hasattr(resources, "async_update_item"):
                await resources.async_update_item(
                    found["id"], {"res_type": "module", "url": target_url}
                )
    except Exception as err:  # noqa: BLE001
        _LOGGER.debug("WearableSync Lovelace resource auto-registration skipped: %s", err)

    hass.data[f"{DOMAIN}_cards_registered"] = True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Configura WearableSync da una voce di configurazione."""
    coordinator = WearableSyncCoordinator(hass, entry)
    await coordinator.async_config_entry_first_refresh()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    await _async_register_cards(hass)

    if not hass.data.get(f"{DOMAIN}_views_registered"):
        hass.http.register_view(WearableSyncAccountsView())
        hass.http.register_view(WearableSyncCapabilitiesView())
        hass.http.register_view(WearableSyncWorkoutsListView())
        hass.http.register_view(WearableSyncWorkoutDetailView())
        hass.http.register_view(WearableSyncWorkoutGpxView())
        hass.http.register_view(WearableSyncBiometricsView())
        hass.http.register_view(WearableSyncBodyView())
        hass.http.register_view(WearableSyncRefreshView())
        hass.http.register_view(WearableSyncSleepDetailView())
        hass.http.register_view(WearableSyncTemplatesView())
        hass.http.register_view(WearableSyncTemplateDetailView())
        hass.data[f"{DOMAIN}_views_registered"] = True

    if not hass.services.has_service(DOMAIN, "save_training_template"):
        async def _handle_save_template(call: ServiceCall) -> None:
            account = call.data.get("account")
            coord = _get_target_coord(hass, account)
            if not coord:
                raise ValueError("Nessun account WearableSync valido trovato.")
            payload = dict(call.data.get("payload") or {})
            if "title" in call.data and "title" not in payload:
                payload["title"] = call.data["title"]
            template_id = call.data.get("template_id")
            saved = await coord.provider.async_save_training_template(payload, template_id)
            await hass.async_add_executor_job(coord.db.upsert_training_templates, [saved])

        async def _handle_delete_template(call: ServiceCall) -> None:
            account = call.data.get("account")
            coord = _get_target_coord(hass, account)
            if not coord:
                raise ValueError("Nessun account WearableSync valido trovato.")
            template_id = str(call.data["template_id"])
            ok = await coord.provider.async_delete_training_template(template_id)
            if ok:
                await hass.async_add_executor_job(coord.db.delete_training_template, template_id)

        hass.services.async_register(
            DOMAIN,
            "save_training_template",
            _handle_save_template,
            schema=vol.Schema({
                vol.Optional("account"): cv.string,
                vol.Optional("template_id"): cv.string,
                vol.Optional("title"): cv.string,
                vol.Required("payload"): dict,
            }),
        )
        hass.services.async_register(
            DOMAIN,
            "delete_training_template",
            _handle_delete_template,
            schema=vol.Schema({
                vol.Optional("account"): cv.string,
                vol.Required("template_id"): cv.string,
            }),
        )

    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Rimuove temporaneamente una voce di configurazione."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        coordinator: WearableSyncCoordinator = hass.data[DOMAIN].pop(entry.entry_id)
        await coordinator.async_shutdown()
    return unload_ok


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Pulisce i file locali di sessione Garmin quando l'account viene eliminato."""
    if entry.data.get(CONF_PROVIDER) == PROVIDER_GARMIN:
        uid = str(entry.data.get(CONF_USER_ID) or "").strip()
        if uid:
            token_dir = garmin_token_dir(hass, uid)
            await hass.async_add_executor_job(shutil.rmtree, token_dir, True)