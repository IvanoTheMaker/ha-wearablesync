"""Provider registry for WearableSync."""
from .base import ProviderAuthError, WearableProvider
from .garmin import GarminProvider
from .xiaomi import XiaomiProvider
from .zepp import ZeppProvider

PROVIDERS: dict[str, type[WearableProvider]] = {
    "zepp": ZeppProvider,
    "xiaomi": XiaomiProvider,
    "garmin": GarminProvider,
}

__all__ = [
    "PROVIDERS",
    "ProviderAuthError",
    "WearableProvider",
    "GarminProvider",
    "XiaomiProvider",
    "ZeppProvider",
]