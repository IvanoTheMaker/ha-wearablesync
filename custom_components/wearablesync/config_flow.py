"""Config Flow multi-brand per WearableSync (Unofficial)."""
from __future__ import annotations

import asyncio
from collections.abc import Mapping
import logging
import secrets
import time
from typing import Any
import urllib.parse

import aiohttp
import voluptuous as vol

from homeassistant import config_entries
from homeassistant.components.http import current_request
from homeassistant.core import callback
from homeassistant.data_entry_flow import AbortFlow
from homeassistant.helpers.network import NoURLAvailableError, get_url
from homeassistant.helpers.selector import (
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .auth_views import cleanup_expired_nonces, ensure_auth_views
from .const import (
    AUTH_EMAIL,
    AUTH_TOKEN,
    CONF_ALIAS,
    CONF_APP_TOKEN,
    CONF_AUTH_METHOD,
    CONF_BACKFILL_DAYS,
    CONF_EMAIL,
    CONF_GARMIN_IS_CN,
    CONF_HOST,
    CONF_PASSWORD,
    CONF_PROVIDER,
    CONF_SCAN_INTERVAL,
    CONF_USER_ID,
    CONF_XIAOMI_PASS_TOKEN,
    CONF_XIAOMI_REGION,
    CONF_XIAOMI_SECURITY,
    DEFAULT_BACKFILL_DAYS,
    DEFAULT_SCAN_INTERVAL,
    DOMAIN,
    PROVIDER_GARMIN,
    PROVIDER_XIAOMI,
    PROVIDER_ZEPP,
    XIAOMI_HOSTS,
)
from .providers.garmin import _login_garmin_sync, _resume_garmin_mfa_sync
from .providers.xiaomi import (
    async_discover_xiaomi_host,
    async_login_xiaomi,
    async_xiaomi_qr_poll,
    async_xiaomi_qr_start,
)
from .providers.zepp import async_discover_host, async_login_with_email

_LOGGER = logging.getLogger(__name__)

VALID_BACKFILL_VALUES = {"90", "180", "365", "730", "0"}

PASSWORD_SELECTOR = TextSelector(
    TextSelectorConfig(type=TextSelectorType.PASSWORD)
)

BACKFILL_SELECTOR = SelectSelector(
    SelectSelectorConfig(
        options=[
            SelectOptionDict(value="90", label="90 days"),
            SelectOptionDict(value="180", label="180 days"),
            SelectOptionDict(value="365", label="1 year (365 days)"),
            SelectOptionDict(value="730", label="2 years"),
            SelectOptionDict(value="0", label="All available history"),
        ],
        mode=SelectSelectorMode.DROPDOWN,
    )
)

XIAOMI_REGION_SELECTOR = SelectSelector(
    SelectSelectorConfig(
        options=[
            SelectOptionDict(value="auto", label="Auto-detect"),
            SelectOptionDict(value="de", label="Europe (de)"),
            SelectOptionDict(value="us", label="Americas (us)"),
            SelectOptionDict(value="sg", label="Singapore / Global (sg)"),
            SelectOptionDict(value="ru", label="Russia (ru)"),
            SelectOptionDict(value="in", label="India (in)"),
            SelectOptionDict(value="cn", label="China Mainland (cn)"),
        ],
        mode=SelectSelectorMode.DROPDOWN,
    )
)


def _entry_title(brand_lbl: str, uid: str, alias: str = "") -> str:
    al = str(alias or "").strip()
    return f"WearableSync — {al} ({brand_lbl})" if al else f"WearableSync — {brand_lbl} ({uid})"


class WearableSyncConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Config Flow multi-brand (Zepp/Amazfit, Xiaomi Mi Fitness e Garmin Connect)."""

    VERSION = 1

    def __init__(self) -> None:
        self._provider: str = PROVIDER_ZEPP
        self._nonce: str | None = None
        self._ext_uid: str = ""
        self._ext_token: str = ""
        self._qr_state: dict[str, Any] | None = None
        self._qr_result: dict[str, str] | None = None
        self._garmin_email: str = ""
        self._garmin_is_cn: bool = False
        self._garmin_alias: str = ""
        self._garmin_client_state: Any = None
        self._garmin_scan_interval: int = DEFAULT_SCAN_INTERVAL
        self._garmin_backfill_days: int = DEFAULT_BACKFILL_DAYS

    def _get_or_create_nonce(self) -> str:
        ensure_auth_views(self.hass)
        pending = cleanup_expired_nonces(self.hass)
        if not self._nonce or self._nonce not in pending:
            self._nonce = secrets.token_urlsafe(18)
            pending[self._nonce] = {
                "created": time.time(),
                "flow_id": self.flow_id,
                "uid": None,
                "token": None,
            }
        else:
            pending[self._nonce]["flow_id"] = self.flow_id
        return self._nonce

    def _build_helper_url(self, nonce: str) -> str:
        query = f"nonce={urllib.parse.quote(nonce, safe='')}"
        req = current_request.get()
        if req is not None:
            proto = (req.headers.get("X-Forwarded-Proto") or req.scheme or "").split(",")[0].strip()
            host = (req.headers.get("X-Forwarded-Host") or req.host or "").split(",")[0].strip()
            if proto and host:
                return f"{proto}://{host}/api/wearablesync/auth-helper?{query}"
        try:
            base = get_url(self.hass, prefer_external=True).rstrip("/")
        except NoURLAvailableError:
            base = ""
        return f"{base}/api/wearablesync/auth-helper?{query}"

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        return self.async_show_menu(
            step_id="user",
            menu_options=["brand_zepp", "brand_xiaomi", "brand_garmin"],
        )

    # ------------------------------------------------------------------
    # ZEPP / AMAZFIT FLOW
    # ------------------------------------------------------------------
    async def async_step_brand_zepp(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        self._provider = PROVIDER_ZEPP
        ensure_auth_views(self.hass)
        return self.async_show_menu(
            step_id="brand_zepp",
            menu_options=[AUTH_TOKEN, AUTH_EMAIL, "token_manual"],
        )

    async def async_step_token(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        nonce = self._get_or_create_nonce()
        pending = cleanup_expired_nonces(self.hass)

        if user_input is None:
            return self.async_external_step(
                step_id="token",
                url=self._build_helper_url(nonce),
            )

        self._ext_uid = (user_input.get("user_id") or pending.get(nonce, {}).get("uid") or "").strip()
        self._ext_token = (user_input.get("app_token") or pending.get(nonce, {}).get("token") or "").strip()
        pending.pop(nonce, None)
        return self.async_external_step_done(next_step_id="token_options")

    async def async_step_token_options(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if not self._ext_uid or not self._ext_token:
            return self.async_abort(reason="missing_token_helper")

        if user_input is not None:
            alias = str(user_input.get(CONF_ALIAS) or "").strip()
            host, err = await async_discover_host(self.hass, self._ext_token)
            if err or not host:
                errors["base"] = err or "cannot_connect"
            else:
                await self.async_set_unique_id(f"{PROVIDER_ZEPP}_{self._ext_uid}")
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=_entry_title("Zepp", self._ext_uid, alias),
                    data={
                        CONF_PROVIDER: PROVIDER_ZEPP,
                        CONF_ALIAS: alias,
                        CONF_AUTH_METHOD: AUTH_TOKEN,
                        CONF_USER_ID: self._ext_uid,
                        CONF_APP_TOKEN: self._ext_token,
                        CONF_HOST: host,
                        CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                        CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
                    },
                )

        schema = vol.Schema(
            {
                vol.Optional(CONF_ALIAS, default=""): str,
                vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): vol.All(
                    vol.Coerce(int), vol.Range(min=2, max=120)
                ),
                vol.Required(CONF_BACKFILL_DAYS, default=str(DEFAULT_BACKFILL_DAYS)): BACKFILL_SELECTOR,
            }
        )
        return self.async_show_form(step_id="token_options", data_schema=schema, errors=errors)

    async def async_step_token_manual(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            uid = user_input[CONF_USER_ID].strip()
            token = user_input[CONF_APP_TOKEN].strip()
            alias = str(user_input.get(CONF_ALIAS) or "").strip()
            host, err = await async_discover_host(self.hass, token)
            if err or not host:
                errors["base"] = err or "cannot_connect"
            else:
                await self.async_set_unique_id(f"{PROVIDER_ZEPP}_{uid}")
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=_entry_title("Zepp", uid, alias),
                    data={
                        CONF_PROVIDER: PROVIDER_ZEPP,
                        CONF_ALIAS: alias,
                        CONF_AUTH_METHOD: AUTH_TOKEN,
                        CONF_USER_ID: uid,
                        CONF_APP_TOKEN: token,
                        CONF_HOST: host,
                        CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                        CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
                    },
                )

        schema = vol.Schema(
            {
                vol.Optional(CONF_ALIAS, default=""): str,
                vol.Required(CONF_USER_ID): str,
                vol.Required(CONF_APP_TOKEN): PASSWORD_SELECTOR,
                vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): vol.All(
                    vol.Coerce(int), vol.Range(min=2, max=120)
                ),
                vol.Required(CONF_BACKFILL_DAYS, default=str(DEFAULT_BACKFILL_DAYS)): BACKFILL_SELECTOR,
            }
        )
        return self.async_show_form(step_id="token_manual", data_schema=schema, errors=errors)

    async def async_step_email(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            email = user_input[CONF_EMAIL].strip()
            password = user_input[CONF_PASSWORD]
            alias = str(user_input.get(CONF_ALIAS) or "").strip()
            try:
                uid, token = await async_login_with_email(self.hass, email, password)
                host, err = await async_discover_host(self.hass, token)
                if err or not host:
                    errors["base"] = err or "cannot_connect"
                else:
                    await self.async_set_unique_id(f"{PROVIDER_ZEPP}_{uid}")
                    self._abort_if_unique_id_configured()
                    return self.async_create_entry(
                        title=_entry_title("Zepp", uid, alias),
                        data={
                            CONF_PROVIDER: PROVIDER_ZEPP,
                            CONF_ALIAS: alias,
                            CONF_AUTH_METHOD: AUTH_EMAIL,
                            CONF_EMAIL: email,
                            CONF_PASSWORD: password,
                            CONF_USER_ID: uid,
                            CONF_APP_TOKEN: token,
                            CONF_HOST: host,
                            CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                            CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
                        },
                    )
            except AbortFlow:
                raise
            except ValueError:
                errors["base"] = "invalid_auth"
            except (aiohttp.ClientError, TimeoutError):
                errors["base"] = "cannot_connect"
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Errore login email Zepp")
                errors["base"] = "unknown"

        schema = vol.Schema(
            {
                vol.Optional(CONF_ALIAS, default=""): str,
                vol.Required(CONF_EMAIL): str,
                vol.Required(CONF_PASSWORD): PASSWORD_SELECTOR,
                vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): vol.All(
                    vol.Coerce(int), vol.Range(min=2, max=120)
                ),
                vol.Required(CONF_BACKFILL_DAYS, default=str(DEFAULT_BACKFILL_DAYS)): BACKFILL_SELECTOR,
            }
        )
        return self.async_show_form(step_id="email", data_schema=schema, errors=errors)

    # ------------------------------------------------------------------
    # XIAOMI (MI FITNESS) FLOW
    # ------------------------------------------------------------------
    async def async_step_brand_xiaomi(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        self._provider = PROVIDER_XIAOMI
        return self.async_show_menu(
            step_id="brand_xiaomi",
            menu_options=["xiaomi_qr", "xiaomi_email", "xiaomi_token"],
        )

    async def async_step_xiaomi_qr(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        is_reauth = self.source == config_entries.SOURCE_REAUTH
        if self._qr_state is None:
            try:
                self._qr_state = await async_xiaomi_qr_start(self.hass)
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Errore avvio QR Xiaomi")
                return self.async_abort(reason="cannot_connect")

        if user_input is not None:
            try:
                self._qr_result = await async_xiaomi_qr_poll(
                    self.hass, self._qr_state, timeout_s=15
                )
                uid = self._qr_result["user_id"]
                stoken = self._qr_result["service_token"]
                ssec = self._qr_result["ssecurity"]
                ptok = self._qr_result.get("pass_token", "")
                pref_reg = user_input.get(CONF_XIAOMI_REGION, "auto")

                reg, host, err = await async_discover_xiaomi_host(
                    self.hass, uid, stoken, ssec, None if pref_reg == "auto" else pref_reg
                )
                if err or not host or not reg:
                    errors["base"] = err or "cannot_connect"
                else:
                    await self.async_set_unique_id(f"{PROVIDER_XIAOMI}_{uid}")
                    if is_reauth:
                        self._abort_if_unique_id_mismatch(reason="wrong_account")
                        return self.async_update_reload_and_abort(
                            self._get_reauth_entry(),
                            data_updates={
                                CONF_APP_TOKEN: stoken,
                                CONF_XIAOMI_SECURITY: ssec,
                                CONF_XIAOMI_PASS_TOKEN: ptok,
                                CONF_XIAOMI_REGION: reg,
                                CONF_HOST: host,
                            },
                        )
                    self._abort_if_unique_id_configured()
                    alias = str(user_input.get(CONF_ALIAS) or "").strip()
                    return self.async_create_entry(
                        title=_entry_title("Xiaomi", uid, alias),
                        data={
                            CONF_PROVIDER: PROVIDER_XIAOMI,
                            CONF_ALIAS: alias,
                            CONF_AUTH_METHOD: AUTH_TOKEN,
                            CONF_USER_ID: uid,
                            CONF_APP_TOKEN: stoken,
                            CONF_XIAOMI_SECURITY: ssec,
                            CONF_XIAOMI_PASS_TOKEN: ptok,
                            CONF_XIAOMI_REGION: reg,
                            CONF_HOST: host,
                            CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                            CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
                        },
                    )
            except AbortFlow:
                raise
            except ValueError:
                errors["base"] = "qr_timeout"
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Errore polling QR Xiaomi")
                errors["base"] = "cannot_connect"

        if is_reauth:
            cur_reg = self._get_reauth_entry().data.get(CONF_XIAOMI_REGION, "auto")
            schema = vol.Schema(
                {vol.Required(CONF_XIAOMI_REGION, default=cur_reg): XIAOMI_REGION_SELECTOR}
            )
        else:
            schema = vol.Schema(
                {
                    vol.Optional(CONF_ALIAS, default=""): str,
                    vol.Required(CONF_XIAOMI_REGION, default="auto"): XIAOMI_REGION_SELECTOR,
                    vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): vol.All(
                        vol.Coerce(int), vol.Range(min=2, max=120)
                    ),
                    vol.Required(CONF_BACKFILL_DAYS, default=str(DEFAULT_BACKFILL_DAYS)): BACKFILL_SELECTOR,
                }
            )

        return self.async_show_form(
            step_id="xiaomi_qr",
            data_schema=schema,
            errors=errors,
            description_placeholders={
                "login_url": self._qr_state.get("login_url", ""),
                "qr_url": self._qr_state.get("qr_url", ""),
            },
        )

    async def async_step_xiaomi_email(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        is_reauth = self.source == config_entries.SOURCE_REAUTH
        if user_input is not None:
            email = user_input[CONF_EMAIL].strip()
            password = user_input[CONF_PASSWORD]
            pref_reg = user_input.get(CONF_XIAOMI_REGION, "auto")
            try:
                auth = await async_login_xiaomi(self.hass, email, password)
                uid = auth["user_id"]
                stoken = auth["service_token"]
                ssec = auth["ssecurity"]
                ptok = auth.get("pass_token", "")
                reg, host, err = await async_discover_xiaomi_host(
                    self.hass, uid, stoken, ssec, None if pref_reg == "auto" else pref_reg
                )
                if err or not host or not reg:
                    errors["base"] = err or "cannot_connect"
                else:
                    await self.async_set_unique_id(f"{PROVIDER_XIAOMI}_{uid}")
                    if is_reauth:
                        self._abort_if_unique_id_mismatch(reason="wrong_account")
                        return self.async_update_reload_and_abort(
                            self._get_reauth_entry(),
                            data_updates={
                                CONF_EMAIL: email,
                                CONF_PASSWORD: password,
                                CONF_APP_TOKEN: stoken,
                                CONF_XIAOMI_SECURITY: ssec,
                                CONF_XIAOMI_PASS_TOKEN: ptok,
                                CONF_XIAOMI_REGION: reg,
                                CONF_HOST: host,
                            },
                        )
                    self._abort_if_unique_id_configured()
                    alias = str(user_input.get(CONF_ALIAS) or "").strip()
                    return self.async_create_entry(
                        title=_entry_title("Xiaomi", uid, alias),
                        data={
                            CONF_PROVIDER: PROVIDER_XIAOMI,
                            CONF_ALIAS: alias,
                            CONF_AUTH_METHOD: AUTH_EMAIL,
                            CONF_EMAIL: email,
                            CONF_PASSWORD: password,
                            CONF_USER_ID: uid,
                            CONF_APP_TOKEN: stoken,
                            CONF_XIAOMI_SECURITY: ssec,
                            CONF_XIAOMI_PASS_TOKEN: ptok,
                            CONF_XIAOMI_REGION: reg,
                            CONF_HOST: host,
                            CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                            CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
                        },
                    )
            except AbortFlow:
                raise
            except ValueError as err:
                msg = str(err)
                errors["base"] = msg if msg in ("xiaomi_2fa", "invalid_auth", "cannot_connect") else "invalid_auth"
            except (aiohttp.ClientError, TimeoutError):
                errors["base"] = "cannot_connect"
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Errore login email Xiaomi")
                errors["base"] = "unknown"

        if is_reauth:
            reauth_data = self._get_reauth_entry().data
            schema = vol.Schema(
                {
                    vol.Required(CONF_EMAIL, default=reauth_data.get(CONF_EMAIL, "")): str,
                    vol.Required(CONF_PASSWORD): PASSWORD_SELECTOR,
                    vol.Required(
                        CONF_XIAOMI_REGION, default=reauth_data.get(CONF_XIAOMI_REGION, "auto")
                    ): XIAOMI_REGION_SELECTOR,
                }
            )
        else:
            schema = vol.Schema(
                {
                    vol.Optional(CONF_ALIAS, default=""): str,
                    vol.Required(CONF_EMAIL): str,
                    vol.Required(CONF_PASSWORD): PASSWORD_SELECTOR,
                    vol.Required(CONF_XIAOMI_REGION, default="auto"): XIAOMI_REGION_SELECTOR,
                    vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): vol.All(
                        vol.Coerce(int), vol.Range(min=2, max=120)
                    ),
                    vol.Required(CONF_BACKFILL_DAYS, default=str(DEFAULT_BACKFILL_DAYS)): BACKFILL_SELECTOR,
                }
            )
        return self.async_show_form(step_id="xiaomi_email", data_schema=schema, errors=errors)

    async def async_step_xiaomi_token(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            uid = user_input[CONF_USER_ID].strip()
            stoken = user_input[CONF_APP_TOKEN].strip()
            ssec = user_input[CONF_XIAOMI_SECURITY].strip()
            alias = str(user_input.get(CONF_ALIAS) or "").strip()
            pref_reg = user_input.get(CONF_XIAOMI_REGION, "auto")
            reg, host, err = await async_discover_xiaomi_host(
                self.hass, uid, stoken, ssec, None if pref_reg == "auto" else pref_reg
            )
            if err or not host or not reg:
                errors["base"] = err or "cannot_connect"
            else:
                await self.async_set_unique_id(f"{PROVIDER_XIAOMI}_{uid}")
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=_entry_title("Xiaomi", uid, alias),
                    data={
                        CONF_PROVIDER: PROVIDER_XIAOMI,
                        CONF_ALIAS: alias,
                        CONF_AUTH_METHOD: AUTH_TOKEN,
                        CONF_USER_ID: uid,
                        CONF_APP_TOKEN: stoken,
                        CONF_XIAOMI_SECURITY: ssec,
                        CONF_XIAOMI_REGION: reg,
                        CONF_HOST: host,
                        CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                        CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
                    },
                )

        schema = vol.Schema(
            {
                vol.Optional(CONF_ALIAS, default=""): str,
                vol.Required(CONF_USER_ID): str,
                vol.Required(CONF_APP_TOKEN): PASSWORD_SELECTOR,
                vol.Required(CONF_XIAOMI_SECURITY): PASSWORD_SELECTOR,
                vol.Required(CONF_XIAOMI_REGION, default="de"): XIAOMI_REGION_SELECTOR,
                vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): vol.All(
                    vol.Coerce(int), vol.Range(min=2, max=120)
                ),
                vol.Required(CONF_BACKFILL_DAYS, default=str(DEFAULT_BACKFILL_DAYS)): BACKFILL_SELECTOR,
            }
        )
        return self.async_show_form(step_id="xiaomi_token", data_schema=schema, errors=errors)

    # ------------------------------------------------------------------
    # GARMIN CONNECT FLOW
    # ------------------------------------------------------------------
    async def async_step_brand_garmin(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Autenticazione Garmin Connect (Email + Password + supporto 2FA/MFA)."""
        self._provider = PROVIDER_GARMIN
        is_reauth = self.source == config_entries.SOURCE_REAUTH
        errors: dict[str, str] = {}

        if user_input is not None:
            email = user_input[CONF_EMAIL].strip()
            password = user_input[CONF_PASSWORD]
            is_cn = bool(user_input.get(CONF_GARMIN_IS_CN, False))
            self._garmin_email = email
            self._garmin_is_cn = is_cn
            if not is_reauth:
                self._garmin_alias = str(user_input.get(CONF_ALIAS) or "").strip()
                self._garmin_scan_interval = int(user_input[CONF_SCAN_INTERVAL])
                self._garmin_backfill_days = int(user_input[CONF_BACKFILL_DAYS])

            storage_root = self.hass.config.path(".storage")
            try:
                res = await self.hass.async_add_executor_job(
                    _login_garmin_sync, email, password, is_cn, storage_root
                )
                if res.get("status") == "needs_mfa":
                    self._garmin_client_state = res["client_state"]
                    return await self.async_step_garmin_mfa()

                uid = res["uid"]
                tokenstore = res["tokenstore"]
                await self.async_set_unique_id(f"{PROVIDER_GARMIN}_{uid}")
                if is_reauth:
                    self._abort_if_unique_id_mismatch(reason="wrong_account")
                    return self.async_update_reload_and_abort(
                        self._get_reauth_entry(),
                        data_updates={
                            CONF_APP_TOKEN: tokenstore,
                            CONF_GARMIN_IS_CN: is_cn,
                        },
                    )
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=_entry_title("Garmin", uid, self._garmin_alias),
                    data={
                        CONF_PROVIDER: PROVIDER_GARMIN,
                        CONF_ALIAS: self._garmin_alias,
                        CONF_AUTH_METHOD: AUTH_EMAIL,
                        CONF_USER_ID: uid,
                        CONF_APP_TOKEN: tokenstore,
                        CONF_GARMIN_IS_CN: is_cn,
                        CONF_SCAN_INTERVAL: self._garmin_scan_interval,
                        CONF_BACKFILL_DAYS: self._garmin_backfill_days,
                    },
                )
            except AbortFlow:
                raise
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Garmin login error: %s", err)
                msg = str(err).lower()
                if "mfa" in msg or "2fa" in msg:
                    errors["base"] = "garmin_mfa_required"
                elif "auth" in msg or "401" in msg or "403" in msg or "credentials" in msg or "unauthorized" in msg:
                    errors["base"] = "invalid_auth"
                else:
                    errors["base"] = "cannot_connect"

        if is_reauth:
            reauth_data = self._get_reauth_entry().data
            schema = vol.Schema(
                {
                    vol.Required(CONF_EMAIL): str,
                    vol.Required(CONF_PASSWORD): PASSWORD_SELECTOR,
                    vol.Optional(
                        CONF_GARMIN_IS_CN, default=bool(reauth_data.get(CONF_GARMIN_IS_CN, False))
                    ): bool,
                }
            )
        else:
            schema = vol.Schema(
                {
                    vol.Optional(CONF_ALIAS, default=""): str,
                    vol.Required(CONF_EMAIL): str,
                    vol.Required(CONF_PASSWORD): PASSWORD_SELECTOR,
                    vol.Optional(CONF_GARMIN_IS_CN, default=False): bool,
                    vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): vol.All(
                        vol.Coerce(int), vol.Range(min=2, max=120)
                    ),
                    vol.Required(CONF_BACKFILL_DAYS, default=str(DEFAULT_BACKFILL_DAYS)): BACKFILL_SELECTOR,
                }
            )
        return self.async_show_form(step_id="brand_garmin", data_schema=schema, errors=errors)

    async def async_step_garmin_mfa(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Inserimento del codice di verifica a 2 fattori (MFA) inviato da Garmin."""
        errors: dict[str, str] = {}
        is_reauth = self.source == config_entries.SOURCE_REAUTH

        if user_input is not None:
            mfa_code = str(user_input.get("mfa_code") or "").strip()
            storage_root = self.hass.config.path(".storage")
            try:
                res = await self.hass.async_add_executor_job(
                    _resume_garmin_mfa_sync,
                    self._garmin_client_state,
                    mfa_code,
                    self._garmin_is_cn,
                    self._garmin_email,
                    storage_root,
                )
                uid = res["uid"]
                tokenstore = res["tokenstore"]
                await self.async_set_unique_id(f"{PROVIDER_GARMIN}_{uid}")
                if is_reauth:
                    self._abort_if_unique_id_mismatch(reason="wrong_account")
                    return self.async_update_reload_and_abort(
                        self._get_reauth_entry(),
                        data_updates={
                            CONF_APP_TOKEN: tokenstore,
                            CONF_GARMIN_IS_CN: self._garmin_is_cn,
                        },
                    )
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=_entry_title("Garmin", uid, self._garmin_alias),
                    data={
                        CONF_PROVIDER: PROVIDER_GARMIN,
                        CONF_ALIAS: self._garmin_alias,
                        CONF_AUTH_METHOD: AUTH_EMAIL,
                        CONF_USER_ID: uid,
                        CONF_APP_TOKEN: tokenstore,
                        CONF_GARMIN_IS_CN: self._garmin_is_cn,
                        CONF_SCAN_INTERVAL: self._garmin_scan_interval,
                        CONF_BACKFILL_DAYS: self._garmin_backfill_days,
                    },
                )
            except AbortFlow:
                raise
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Garmin MFA confirmation error: %s", err)
                errors["base"] = "invalid_mfa"

        schema = vol.Schema({vol.Required("mfa_code"): str})
        return self.async_show_form(step_id="garmin_mfa", data_schema=schema, errors=errors)

    # ------------------------------------------------------------------
    # REAUTH
    # ------------------------------------------------------------------
    async def async_step_reauth(
        self, entry_data: Mapping[str, Any]
    ) -> config_entries.ConfigFlowResult:
        self._provider = entry_data.get(CONF_PROVIDER, PROVIDER_ZEPP)
        if self._provider == PROVIDER_XIAOMI:
            return await self.async_step_xiaomi_qr()
        if self._provider == PROVIDER_GARMIN:
            return await self.async_step_brand_garmin()
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        nonce = self._get_or_create_nonce()
        pending = cleanup_expired_nonces(self.hass)
        if user_input is None:
            return self.async_external_step(
                step_id="reauth_confirm",
                url=self._build_helper_url(nonce),
            )
        self._ext_uid = (user_input.get("user_id") or pending.get(nonce, {}).get("uid") or "").strip()
        self._ext_token = (user_input.get("app_token") or pending.get(nonce, {}).get("token") or "").strip()
        pending.pop(nonce, None)
        return self.async_external_step_done(next_step_id="reauth_finish")

    async def async_step_reauth_finish(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        entry = self._get_reauth_entry()
        if not self._ext_token:
            return self.async_abort(reason="missing_token_helper")
        if self._ext_uid:
            await self.async_set_unique_id(f"{PROVIDER_ZEPP}_{self._ext_uid}")
            self._abort_if_unique_id_mismatch(reason="wrong_account")
        host, err = await async_discover_host(self.hass, self._ext_token)
        if err or not host:
            return self.async_abort(reason=err or "invalid_auth")
        return self.async_update_reload_and_abort(
            entry,
            data_updates={CONF_APP_TOKEN: self._ext_token, CONF_HOST: host},
        )

    @staticmethod
    @callback
    def async_get_options_flow(
        config_entry: config_entries.ConfigEntry,
    ) -> WearableSyncOptionsFlow:
        return WearableSyncOptionsFlow()


class WearableSyncOptionsFlow(config_entries.OptionsFlow):
    """Opzioni multi-brand (Zepp, Xiaomi e Garmin) con token nascosti."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        cur_provider = self.config_entry.data.get(CONF_PROVIDER, PROVIDER_ZEPP)
        if cur_provider == PROVIDER_XIAOMI:
            return await self.async_step_init_xiaomi(user_input)
        if cur_provider == PROVIDER_GARMIN:
            return await self.async_step_init_garmin(user_input)

        errors: dict[str, str] = {}
        cur_alias = str(self.config_entry.data.get(CONF_ALIAS) or "")
        cur_uid = self.config_entry.data.get(CONF_USER_ID, "")
        cur_token = self.config_entry.data.get(CONF_APP_TOKEN, "")
        cur_host = self.config_entry.data.get(CONF_HOST, "-")
        cur_scan = int(self.config_entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL))
        cur_days = str(self.config_entry.data.get(CONF_BACKFILL_DAYS, DEFAULT_BACKFILL_DAYS))
        if cur_days not in VALID_BACKFILL_VALUES:
            cur_days = str(DEFAULT_BACKFILL_DAYS)

        if user_input is not None:
            new_alias = str(user_input.get(CONF_ALIAS) or "").strip()
            new_uid = user_input[CONF_USER_ID].strip()
            entered_token = str(user_input.get(CONF_APP_TOKEN) or "").strip()
            new_token = entered_token or cur_token
            host, err = await async_discover_host(self.hass, new_token)
            if err or not host:
                errors["base"] = err or "invalid_auth"
            else:
                new_data = {
                    **self.config_entry.data,
                    CONF_PROVIDER: PROVIDER_ZEPP,
                    CONF_ALIAS: new_alias,
                    CONF_USER_ID: new_uid,
                    CONF_APP_TOKEN: new_token,
                    CONF_HOST: host,
                    CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                    CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
                }
                self.hass.config_entries.async_update_entry(
                    self.config_entry,
                    title=_entry_title("Zepp", new_uid, new_alias),
                    data=new_data,
                )
                await self.hass.config_entries.async_reload(self.config_entry.entry_id)
                return self.async_create_entry(title="", data={})

        schema = vol.Schema(
            {
                vol.Optional(CONF_ALIAS, default=cur_alias): str,
                vol.Required(CONF_USER_ID, default=cur_uid): str,
                vol.Optional(CONF_APP_TOKEN, default=""): PASSWORD_SELECTOR,
                vol.Required(CONF_SCAN_INTERVAL, default=cur_scan): vol.All(
                    vol.Coerce(int), vol.Range(min=2, max=120)
                ),
                vol.Required(CONF_BACKFILL_DAYS, default=cur_days): BACKFILL_SELECTOR,
            }
        )
        return self.async_show_form(
            step_id="init",
            data_schema=schema,
            errors=errors,
            description_placeholders={"host": cur_host, "provider": "ZEPP"},
        )

    async def async_step_init_xiaomi(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        cur_alias = str(self.config_entry.data.get(CONF_ALIAS) or "")
        cur_uid = self.config_entry.data.get(CONF_USER_ID, "")
        cur_token = self.config_entry.data.get(CONF_APP_TOKEN, "")
        cur_ssec = self.config_entry.data.get(CONF_XIAOMI_SECURITY, "")
        cur_reg = self.config_entry.data.get(CONF_XIAOMI_REGION, "de")
        if cur_reg not in XIAOMI_HOSTS:
            cur_reg = "de"
        cur_host = self.config_entry.data.get(CONF_HOST, "-")
        cur_scan = int(self.config_entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL))
        cur_days = str(self.config_entry.data.get(CONF_BACKFILL_DAYS, DEFAULT_BACKFILL_DAYS))
        if cur_days not in VALID_BACKFILL_VALUES:
            cur_days = str(DEFAULT_BACKFILL_DAYS)

        if user_input is not None:
            new_alias = str(user_input.get(CONF_ALIAS) or "").strip()
            new_uid = user_input[CONF_USER_ID].strip()
            entered_token = str(user_input.get(CONF_APP_TOKEN) or "").strip()
            entered_ssec = str(user_input.get(CONF_XIAOMI_SECURITY) or "").strip()
            new_token = entered_token or cur_token
            new_ssec = entered_ssec or cur_ssec
            pref_reg = user_input.get(CONF_XIAOMI_REGION, "de")
            reg, host, err = await async_discover_xiaomi_host(
                self.hass, new_uid, new_token, new_ssec, None if pref_reg == "auto" else pref_reg
            )
            if err or not host or not reg:
                errors["base"] = err or "invalid_auth"
            else:
                new_data = {
                    **self.config_entry.data,
                    CONF_PROVIDER: PROVIDER_XIAOMI,
                    CONF_ALIAS: new_alias,
                    CONF_USER_ID: new_uid,
                    CONF_APP_TOKEN: new_token,
                    CONF_XIAOMI_SECURITY: new_ssec,
                    CONF_XIAOMI_REGION: reg,
                    CONF_HOST: host,
                    CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                    CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
                }
                self.hass.config_entries.async_update_entry(
                    self.config_entry,
                    title=_entry_title("Xiaomi", new_uid, new_alias),
                    data=new_data,
                )
                await self.hass.config_entries.async_reload(self.config_entry.entry_id)
                return self.async_create_entry(title="", data={})

        schema = vol.Schema(
            {
                vol.Optional(CONF_ALIAS, default=cur_alias): str,
                vol.Required(CONF_USER_ID, default=cur_uid): str,
                vol.Optional(CONF_APP_TOKEN, default=""): PASSWORD_SELECTOR,
                vol.Optional(CONF_XIAOMI_SECURITY, default=""): PASSWORD_SELECTOR,
                vol.Required(CONF_XIAOMI_REGION, default=cur_reg): XIAOMI_REGION_SELECTOR,
                vol.Required(CONF_SCAN_INTERVAL, default=cur_scan): vol.All(
                    vol.Coerce(int), vol.Range(min=2, max=120)
                ),
                vol.Required(CONF_BACKFILL_DAYS, default=cur_days): BACKFILL_SELECTOR,
            }
        )
        return self.async_show_form(
            step_id="init_xiaomi",
            data_schema=schema,
            errors=errors,
            description_placeholders={"host": cur_host, "provider": "XIAOMI"},
        )

    async def async_step_init_garmin(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        cur_alias = str(self.config_entry.data.get(CONF_ALIAS) or "")
        cur_uid = self.config_entry.data.get(CONF_USER_ID, "")
        cur_scan = int(self.config_entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL))
        cur_days = str(self.config_entry.data.get(CONF_BACKFILL_DAYS, DEFAULT_BACKFILL_DAYS))
        if cur_days not in VALID_BACKFILL_VALUES:
            cur_days = str(DEFAULT_BACKFILL_DAYS)

        if user_input is not None:
            new_alias = str(user_input.get(CONF_ALIAS) or "").strip()
            new_data = {
                **self.config_entry.data,
                CONF_ALIAS: new_alias,
                CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                CONF_BACKFILL_DAYS: int(user_input[CONF_BACKFILL_DAYS]),
            }
            self.hass.config_entries.async_update_entry(
                self.config_entry,
                title=_entry_title("Garmin", cur_uid, new_alias),
                data=new_data,
            )
            await self.hass.config_entries.async_reload(self.config_entry.entry_id)
            return self.async_create_entry(title="", data={})

        schema = vol.Schema(
            {
                vol.Optional(CONF_ALIAS, default=cur_alias): str,
                vol.Required(CONF_SCAN_INTERVAL, default=cur_scan): vol.All(
                    vol.Coerce(int), vol.Range(min=2, max=120)
                ),
                vol.Required(CONF_BACKFILL_DAYS, default=cur_days): BACKFILL_SELECTOR,
            }
        )
        return self.async_show_form(
            step_id="init_garmin",
            data_schema=schema,
            description_placeholders={"provider": "GARMIN", "uid": cur_uid},
        )