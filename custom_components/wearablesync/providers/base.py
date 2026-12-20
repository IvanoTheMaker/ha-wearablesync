"""Interfaccia astratta per i provider cloud di WearableSync."""
from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime
from typing import Any


class ProviderAuthError(Exception):
    """Sollevata quando il token o le credenziali sono scadute/non valide."""


class WearableProvider(ABC):
    """Abstract contract every wearable brand connector must implement."""

    provider_id: str = ""
    brand_name: str = ""
    supports_templates: bool = False

    @abstractmethod
    async def async_detect_devices_and_capabilities(
        self, force: bool = False
    ) -> tuple[set[str], dict[str, Any]]:
        """Rileva dispositivi associati e capabilities supportate."""

    @abstractmethod
    async def async_fetch_recent(self, now: datetime) -> dict[str, Any]:
        """Scarica i dati recenti (allenamenti, attrezzatura, peso, biometria)."""

    @abstractmethod
    async def async_fetch_workout_detail(
        self, trackid: str, source: str = "", heart_range: str = ""
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
        """Scarica e decodifica tracce GPS, lap, zone FC e dettaglio grezzo di un allenamento."""

    @abstractmethod
    async def async_fetch_biometrics_window(
        self, start_dt: datetime, end_dt: datetime
    ) -> dict[str, dict[str, Any]]:
        """Scarica la biometria giornaliera nell'intervallo [start_dt, end_dt]."""

    @abstractmethod
    async def async_fetch_all_weight_records(self) -> list[dict[str, Any]]:
        """Scarica l'intero storico pesate della bilancia."""

    async def async_fetch_training_templates(self) -> list[dict[str, Any]]:
        """Restituisce i modelli di allenamento (se supportato dal brand)."""
        return []

    async def async_save_training_template(
        self, payload: dict[str, Any], template_id: str | None = None
    ) -> dict[str, Any]:
        """Crea o aggiorna un modello di allenamento sul cloud."""
        raise NotImplementedError("Training templates not supported by this provider")

    async def async_delete_training_template(self, template_id: str) -> bool:
        """Elimina un modello di allenamento sul cloud."""
        raise NotImplementedError("Training templates not supported by this provider")