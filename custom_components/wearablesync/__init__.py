"""Integrazione WearableSync per Home Assistant."""
from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers import config_validation as cv

from .const import DOMAIN
from .coordinator import WearableSyncCoordinator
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


def _get_target_coord(hass: HomeAssistant, account: str | None = None) -> WearableSyncCoordinator | None:
    entries = hass.data.get(DOMAIN, {})
    if not entries:
        return None
    if account and account != "auto":
        acc = str(account).strip()
        for coord in entries.values():
            if acc in (_account_id(coord), coord.entry.entry_id, coord.uid):
                return coord
    for coord in entries.values():
        return coord
    return None


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Configura WearableSync da una voce di configurazione."""
    coordinator = WearableSyncCoordinator(hass, entry)
    await coordinator.async_config_entry_first_refresh()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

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

    # Registra servizi di Home Assistant per creare/modificare/eliminare modelli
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
    """Rimuove una voce di configurazione."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        coordinator: WearableSyncCoordinator = hass.data[DOMAIN].pop(entry.entry_id)
        await coordinator.async_shutdown()
    return unload_ok