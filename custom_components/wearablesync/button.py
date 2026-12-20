"""Pulsante per forzare scansione capacità e backfill storico."""
from __future__ import annotations

from homeassistant.components.button import ButtonEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN
from .coordinator import WearableSyncCoordinator


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coord: WearableSyncCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([WearableSyncButton(coord)])


class WearableSyncButton(ButtonEntity):
    _attr_has_entity_name = True
    _attr_name = "Sync full archive"
    _attr_icon = "mdi:database-sync"

    def __init__(self, coordinator: WearableSyncCoordinator) -> None:
        self.coordinator = coordinator
        self._attr_unique_id = f"{coordinator.uid}_sync_archive_btn"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{coordinator.uid}_workouts")},
            name=f"{coordinator.devices_info.get('wearable_name') or 'Zepp Wearable'} — Workouts",
            manufacturer="WearableSync",
        )

    async def async_press(self) -> None:
        await self.coordinator._detect_devices_and_capabilities(force=True)
        await self.coordinator.async_request_refresh()
        self.coordinator.start_background_sync(force_bio=True)