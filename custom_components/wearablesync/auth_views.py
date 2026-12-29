"""Viste HTTP multilingua per login social 1-Click con avanzamento automatico."""
from __future__ import annotations

import html
import logging
import time

from aiohttp import web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

I18N: dict[str, dict[str, str]] = {
    "en": {
        "title": "WearableSync — Google / Apple Sign-In",
        "intro": "Home Assistant is waiting: as soon as you click the bookmark below, setup will continue automatically.",
        "s1_h": "1. Drag this bookmark to your Bookmarks Bar (for this sign-in)",
        "s1_btn": "⚡ Send to WearableSync",
        "s1_n": "Each bookmark contains a one-time code valid for 10 minutes. Replace it if you sign in again later (press <b>Ctrl+Shift+B</b> if the bar is hidden).",
        "s2_h": "2. Sign in on the official Zepp portal",
        "s2_btn": "Open Zepp Login (Google / Apple) →",
        "s2_n": "Sign in with your Google or Apple account in the newly opened tab.",
        "s3_h": "3. Click the bookmark in the top bar",
        "s3_p": "Once signed in on Zepp, click <b>⚡ Send to WearableSync</b> in your bookmarks bar: this window will close automatically and Home Assistant will proceed.",
        "wait": "⏳ Waiting for Zepp credentials...",
        "done_msg": "✅ Credentials received! Returning to Home Assistant...",
        "alert": "Please sign in on watchface.zepp.com with Google or Apple first!",
        "cb_h": "✅ Zepp credentials received!",
        "cb_p": "Home Assistant received your token.<br/>You can close this tab and return to Home Assistant.",
        "expired": "<h2>Session expired or invalid.</h2><p>Close this tab and restart setup in Home Assistant.</p>",
    },
    "it": {
        "title": "WearableSync — Accesso con Google / Apple",
        "intro": "Home Assistant è in attesa: appena clicchi il preferito qui sotto completerà la connessione da solo.",
        "s1_h": "1. Trascina questo pulsante nei Preferiti (per questo accesso)",
        "s1_btn": "⚡ Invia a WearableSync",
        "s1_n": "Ogni preferito contiene un codice monouso valido 10 minuti. Sostituiscilo se ripeti l'accesso in futuro (premi <b>Ctrl+Shift+B</b> se la barra è nascosta).",
        "s2_h": "2. Accedi al portale ufficiale Zepp",
        "s2_btn": "Apri Zepp Login (Google / Apple) →",
        "s2_n": "Accedi con Google o Apple nella scheda che si apre.",
        "s3_h": "3. Clicca il preferito nella barra in alto",
        "s3_p": "Appena sei dentro Zepp, clicca <b>⚡ Invia a WearableSync</b>: questa finestra si chiuderà da sola e Home Assistant proseguirà automaticamente.",
        "wait": "⏳ In attesa delle credenziali da Zepp...",
        "done_msg": "✅ Credenziali ricevute! Ritorno a Home Assistant...",
        "alert": "Accedi prima a watchface.zepp.com con Google o Apple!",
        "cb_h": "✅ Credenziali Zepp ricevute!",
        "cb_p": "Home Assistant ha ricevuto il token.<br/>Puoi chiudere questa scheda e tornare su Home Assistant.",
        "expired": "<h2>Sessione scaduta o non valida.</h2><p>Chiudi questa scheda e riprova da Home Assistant.</p>",
    },
    "fr": {
        "title": "WearableSync — Connexion Google / Apple",
        "intro": "Home Assistant est en attente : dès que vous cliquez sur le favori ci-dessous, la configuration continue automatiquement.",
        "s1_h": "1. Glissez ce bouton dans vos favoris (pour cette connexion)",
        "s1_btn": "⚡ Envoyer à WearableSync",
        "s1_n": "Chaque favori contient un code unique valable 10 minutes. Remplacez-le lors d'une future connexion (appuyez sur <b>Ctrl+Shift+B</b> si masquée).",
        "s2_h": "2. Connectez-vous sur le portail officiel Zepp",
        "s2_btn": "Ouvrir Zepp Login (Google / Apple) →",
        "s2_n": "Connectez-vous avec Google ou Apple dans le nouvel onglet.",
        "s3_h": "3. Cliquez sur le favori dans la barre du haut",
        "s3_p": "Une fois connecté sur Zepp, cliquez sur <b>⚡ Envoyer à WearableSync</b> : cette fenêtre se fermera et Home Assistant continuera.",
        "wait": "⏳ En attente des identifiants Zepp...",
        "done_msg": "✅ Identifiants reçus ! Retour à Home Assistant...",
        "alert": "Connectez-vous d'abord sur watchface.zepp.com avec Google ou Apple !",
        "cb_h": "✅ Identifiants Zepp reçus !",
        "cb_p": "Home Assistant a reçu votre jeton.<br/>Vous pouvez fermer cet onglet et revenir sur Home Assistant.",
        "expired": "<h2>Session expirée ou invalide.</h2><p>Fermez cet onglet et relancez la configuration dans Home Assistant.</p>",
    },
    "es": {
        "title": "WearableSync — Acceso con Google / Apple",
        "intro": "Home Assistant está esperando: en cuanto pulses el marcador de abajo, continuará automáticamente.",
        "s1_h": "1. Arrastra este botón a tu barra de marcadores (para este acceso)",
        "s1_btn": "⚡ Enviar a WearableSync",
        "s1_n": "Cada marcador contiene un código único válido por 10 minutos. Reemplázalo si vuelves a iniciar sesión (pulsa <b>Ctrl+Shift+B</b> si está oculta).",
        "s2_h": "2. Inicia sesión en el portal oficial de Zepp",
        "s2_btn": "Abrir Zepp Login (Google / Apple) →",
        "s2_n": "Inicia sesión con tu cuenta de Google o Apple en la nueva pestaña.",
        "s3_h": "3. Haz clic en el marcador de la barra superior",
        "s3_p": "Una vez dentro de Zepp, haz clic en <b>⚡ Enviar a WearableSync</b>: esta ventana se cerrará y Home Assistant continuará.",
        "wait": "⏳ Esperando credenciales de Zepp...",
        "done_msg": "✅ ¡Credenciales recibidas! Volviendo a Home Assistant...",
        "alert": "¡Inicia sesión primero en watchface.zepp.com con Google o Apple!",
        "cb_h": "✅ ¡Credenciales de Zepp recibidas!",
        "cb_p": "Home Assistant recibió tu token.<br/>Puedes cerrar esta pestaña y volver a Home Assistant.",
        "expired": "<h2>Sesión caducada o no válida.</h2><p>Cierra esta pestaña y reinicia la configuración en Home Assistant.</p>",
    },
    "de": {
        "title": "WearableSync — Google / Apple Anmeldung",
        "intro": "Home Assistant wartet: Sobald du unten auf das Lesezeichen klickst, wird die Einrichtung automatisch fortgesetzt.",
        "s1_h": "1. Ziehe dieses Lesezeichen in deine Leiste (für diese Anmeldung)",
        "s1_btn": "⚡ An WearableSync senden",
        "s1_n": "Jedes Lesezeichen enthält einen 10 Minuten gültigen Einmalcode. Ersetze es bei einer späteren Anmeldung (<b>Strg+Umschalt+B</b> blendet die Leiste ein).",
        "s2_h": "2. Im offiziellen Zepp-Portal anmelden",
        "s2_btn": "Zepp Login öffnen (Google / Apple) →",
        "s2_n": "Melde dich im neu geöffneten Tab mit Google oder Apple an.",
        "s3_h": "3. Klicke oben auf das Lesezeichen",
        "s3_p": "Nach der Anmeldung bei Zepp klicke auf <b>⚡ An WearableSync senden</b>: Dieses Fenster schließt sich automatisch.",
        "wait": "⏳ Warte auf Zepp-Zugangsdaten...",
        "done_msg": "✅ Zugangsdaten erhalten! Zurück zu Home Assistant...",
        "alert": "Bitte melde dich zuerst auf watchface.zepp.com mit Google oder Apple an!",
        "cb_h": "✅ Zepp-Zugangsdaten erhalten!",
        "cb_p": "Home Assistant hat dein Token empfangen.<br/>Du kannst diesen Tab schließen und zu Home Assistant zurückkehren.",
        "expired": "<h2>Sitzung abgelaufen oder ungültig.</h2><p>Schließe diesen Tab und starte die Einrichtung in Home Assistant neu.</p>",
    },
}


def _pick_lang(hass: HomeAssistant, request: web.Request) -> dict[str, str]:
    ha_lang = (hass.config.language or "").split("-")[0].lower()
    if ha_lang in I18N:
        return I18N[ha_lang]
    acc = (request.headers.get("Accept-Language") or "").split(",")[0].split("-")[0].lower()
    return I18N.get(acc, I18N["en"])


def ensure_auth_views(hass: HomeAssistant) -> None:
    if hass.data.get(f"{DOMAIN}_auth_views_registered"):
        return
    hass.http.register_view(WearableSyncAuthHelperView())
    hass.http.register_view(WearableSyncAuthStatusView())
    hass.http.register_view(WearableSyncAuthCallbackView())
    hass.data[f"{DOMAIN}_auth_views_registered"] = True


def cleanup_expired_nonces(hass: HomeAssistant) -> dict[str, dict]:
    pending: dict[str, dict] = hass.data.setdefault(f"{DOMAIN}_pending_auth", {})
    now = time.time()
    expired = [k for k, v in pending.items() if now - v.get("created", 0) > 600]
    for k in expired:
        pending.pop(k, None)
    return pending


HELPER_HTML = """<!DOCTYPE html>
<html lang="__LANG__">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>__TITLE__</title>
<style>
  body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:#0f172a; color:#f1f5f9; display:flex; justify-content:center; padding:28px 14px; }
  .card { max-width:560px; width:100%; background:#1e293b; border:1px solid rgba(148,163,184,0.28); border-radius:16px; padding:24px; box-shadow:0 20px 50px rgba(0,0,0,0.5); }
  h1 { margin:0 0 8px; font-size:22px; }
  p { color:#cbd5e1; line-height:1.5; font-size:14px; }
  .step { background:#0f172a; border-radius:12px; padding:14px 16px; margin:14px 0; border:1px solid rgba(148,163,184,0.18); }
  .step h3 { margin:0 0 6px; font-size:15px; color:#38bdf8; }
  .btn { display:inline-block; padding:10px 16px; border-radius:10px; font-weight:700; text-decoration:none; font-size:14px; cursor:pointer; }
  .bm { background:linear-gradient(135deg,#10b981,#0ea5e9); color:#0f172a; cursor:grab; }
  .zepp { background:#334155; color:#f8fafc; border:1px solid rgba(148,163,184,0.35); }
  .note { font-size:12px; color:#94a3b8; margin-top:8px; }
  .wait { text-align:center; font-size:13px; color:#38bdf8; margin-top:12px; }
</style>
</head>
<body>
  <div class="card">
    <h1>__TITLE__</h1>
    <p>__INTRO__</p>
    <div class="step"><h3>__S1_H__</h3><a id="bm" class="btn bm" href="#">__S1_BTN__</a><div class="note">__S1_N__</div></div>
    <div class="step"><h3>__S2_H__</h3><a class="btn zepp" href="https://watchface.zepp.com/" target="_blank" rel="noopener">__S2_BTN__</a><div class="note">__S2_N__</div></div>
    <div class="step"><h3>__S3_H__</h3><p style="margin:0;">__S3_P__</p></div>
    <div class="wait" id="wstatus">__WAIT__</div>
  </div>
<script>
(() => {
  const origin = window.location.origin;
  const nonce = "__NONCE__";
  const alertMsg = "__ALERT__";
  const fn = [
    "(() => {",
    "  const ck = {};",
    "  document.cookie.split(';').forEach(p => {",
    "    const i = p.indexOf('=');",
    "    if (i > 0) ck[p.slice(0, i).trim()] = p.slice(i + 1).trim();",
    "  });",
    "  let u = '', t = '';",
    "  const z = ck['hm-user-login-info'];",
    "  if (z) {",
    "    try { const j = JSON.parse(decodeURIComponent(z)).token_info || {}; u = j.user_id || ''; t = j.app_token || ''; }",
    "    catch(e) { try { const j = JSON.parse(decodeURI(z.replaceAll('%2C', ','))).token_info || {}; u = j.user_id || ''; t = j.app_token || ''; } catch(e2) {} }",
    "  }",
    "  if (!u) u = ck['userid'] || '';",
    "  if (!t) t = ck['apptoken'] || '';",
    "  if (!u || !t) { alert(" + JSON.stringify(alertMsg) + "); return; }",
    "  location.href = '" + origin + "/api/wearablesync/auth-callback?nonce=" + nonce + "&uid=' + encodeURIComponent(u) + '&token=' + encodeURIComponent(t);",
    "})();"
  ].join("");
  document.getElementById("bm").href = "javascript:" + encodeURIComponent(fn);

  let finished = false;
  const finishBridge = () => {
    if (finished) return;
    finished = true;
    document.getElementById("wstatus").textContent = "__DONE_MSG__";
    if (window.opener) {
      try { window.opener.postMessage({ type: "externalAuth" }, window.location.origin); } catch (e) {}
    }
    setTimeout(() => { try { window.close(); } catch (e) {} }, 400);
  };

  try {
    const bc = new BroadcastChannel("wearablesync_auth");
    bc.onmessage = (ev) => { if (ev.data && ev.data.nonce === nonce) finishBridge(); };
  } catch (e) {}

  const timer = setInterval(async () => {
    if (finished) { clearInterval(timer); return; }
    try {
      const r = await fetch(origin + "/api/wearablesync/auth-status?nonce=" + encodeURIComponent(nonce));
      if (r.ok) { const j = await r.json(); if (j.ready) { clearInterval(timer); finishBridge(); } }
    } catch (e) {}
  }, 1200);
})();
</script>
</body>
</html>"""


class WearableSyncAuthHelperView(HomeAssistantView):
    url = "/api/wearablesync/auth-helper"
    name = "api:wearablesync:auth_helper"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        tr = _pick_lang(hass, request)
        nonce = request.query.get("nonce", "").strip()
        pending = cleanup_expired_nonces(hass)
        if not nonce or nonce not in pending:
            return web.Response(text=tr["expired"], content_type="text/html", status=400)
        page = (
            HELPER_HTML.replace("__NONCE__", html.escape(nonce))
            .replace("__LANG__", (hass.config.language or "en")[:2])
            .replace("__TITLE__", tr["title"])
            .replace("__INTRO__", tr["intro"])
            .replace("__S1_H__", tr["s1_h"])
            .replace("__S1_BTN__", tr["s1_btn"])
            .replace("__S1_N__", tr["s1_n"])
            .replace("__S2_H__", tr["s2_h"])
            .replace("__S2_BTN__", tr["s2_btn"])
            .replace("__S2_N__", tr["s2_n"])
            .replace("__S3_H__", tr["s3_h"])
            .replace("__S3_P__", tr["s3_p"])
            .replace("__WAIT__", tr["wait"])
            .replace("__DONE_MSG__", tr["done_msg"])
            .replace("__ALERT__", tr["alert"].replace('"', '\\"'))
        )
        return web.Response(text=page, content_type="text/html")


class WearableSyncAuthStatusView(HomeAssistantView):
    url = "/api/wearablesync/auth-status"
    name = "api:wearablesync:auth_status"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        nonce = request.query.get("nonce", "").strip()
        pending = cleanup_expired_nonces(hass)
        info = pending.get(nonce) or {}
        return self.json({"ready": bool(info.get("uid") and info.get("token"))})


class WearableSyncAuthCallbackView(HomeAssistantView):
    url = "/api/wearablesync/auth-callback"
    name = "api:wearablesync:auth_callback"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        tr = _pick_lang(hass, request)
        nonce = request.query.get("nonce", "").strip()
        uid = request.query.get("uid", "").strip()
        token = request.query.get("token", "").strip()

        pending = cleanup_expired_nonces(hass)
        if not nonce or nonce not in pending or not uid or not token:
            return web.Response(text=tr["expired"], content_type="text/html", status=400)

        pending[nonce]["uid"] = uid
        pending[nonce]["token"] = token
        flow_id = pending[nonce].get("flow_id")
        if flow_id:
            try:
                await hass.config_entries.flow.async_configure(
                    flow_id, user_input={"user_id": uid, "app_token": token}
                )
            except Exception as err:  # noqa: BLE001
                _LOGGER.debug("Avanzamento flow %s: %s", flow_id, err)

        safe_nonce = html.escape(nonce)
        page = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  body {{ margin:0; font-family:system-ui,-apple-system,sans-serif; background:#0f172a; color:#f1f5f9; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:16px; }}
  .box {{ max-width:460px; background:#1e293b; border:1px solid #10b981; border-radius:16px; padding:26px; text-align:center; }}
  h2 {{ color:#10b981; margin:0 0 10px; }} p {{ color:#cbd5e1; font-size:15px; line-height:1.5; }}
</style></head>
<body><div class="box"><h2>{tr["cb_h"]}</h2><p>{tr["cb_p"]}</p></div>
<script>
try {{ new BroadcastChannel("wearablesync_auth").postMessage({{ nonce: "{safe_nonce}" }}); }} catch (e) {{}}
if (window.opener) {{ try {{ window.opener.postMessage({{ type: "externalAuth" }}, window.location.origin); }} catch (e) {{}} }}
setTimeout(() => {{ try {{ window.close(); }} catch (e) {{}} }}, 1200);
</script></body></html>"""
        return web.Response(text=page, content_type="text/html")
