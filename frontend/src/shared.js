/** Helper condivisi per WearableSync Cards. */
import { getLang, tr, trSport } from "./i18n.js";

export { STYLE_LABELS, SHARED_CARD_THEME_CSS, themeColor, renderMetricGrid } from "./themes.js";
export { getLang, tr, trSport } from "./i18n.js";
export { svgRing, svgSparkline, cyberHeroArc, renderMultiTrendSvg } from "./charts.js";

export const DEVICE_ICON_OPTIONS = [
    ["auto", "Auto"],
    ["watch", "Smartwatch"],
    ["ring", "Smart Ring (Helio Ring)"],
    ["strap", "Strap (Helio Strap)"],
    ["core", "Core (Helio Core)"],
    ["band", "Smart Band"],
];

export const UNIT_OPTIONS = [
    ["auto", "Auto (Home Assistant)"],
    ["metric", "Metric (km, m, kg)"],
    ["imperial", "Imperial (mi, ft, lb)"],
];

export function escHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function getUnitOptions(hass) {
    return [
        ["auto", tr(hass, "unit_auto")],
        ["metric", tr(hass, "unit_metric")],
        ["imperial", tr(hass, "unit_imperial")],
    ];
}

export function isImperial(hass, cfgUnit = "auto") {
    if (cfgUnit === "imperial") return true;
    if (cfgUnit === "metric") return false;
    const us = hass?.config?.unit_system;
    return us?.length === "mi" || us?.unit_of_length === "mi" || us?.mass === "lb";
}

export function fmtDist(km, imperial) {
    if (km == null) return "-";
    const val = imperial ? km * 0.621371 : km;
    const u = imperial ? "mi" : "km";
    return `${val.toFixed(2)} ${u}`;
}

export function fmtSpeed(kmh, imperial) {
    if (kmh == null) return "-";
    const val = imperial ? kmh * 0.621371 : kmh;
    const u = imperial ? "mph" : "km/h";
    return `${val.toFixed(1)} ${u}`;
}

export function fmtAlt(m, imperial) {
    if (m == null) return "-";
    const val = imperial ? Math.round(m * 3.28084) : Math.round(m);
    const u = imperial ? "ft" : "m";
    return `${val} ${u}`;
}

export function fmtPaceVal(secPerKm, imperial) {
    if (!secPerKm || secPerKm <= 0) return "-";
    const sec = imperial ? Math.round(secPerKm * 1.60934) : Math.round(secPerKm);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    const u = imperial ? "/mi" : "/km";
    return `${String(m).padStart(2, "0")}'${String(s).padStart(2, "0")}"${u}`;
}

export function fmtWeight(kg, imperial) {
    if (kg == null) return "-";
    const val = imperial ? (kg * 2.20462).toFixed(1) : Number(kg).toFixed(1);
    const u = imperial ? "lb" : "kg";
    return `${val} ${u}`;
}

export function fmtStride(cm, imperial) {
    if (cm == null) return "-";
    return imperial ? `${(Number(cm) / 2.54).toFixed(1)} in` : `${Math.round(Number(cm))} cm`;
}

export function fmtFriendlyDay(hass, isoDate, fallbackLabel = "") {
    if (!isoDate) return fallbackLabel;
    const now = new Date();
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (isoDate === iso(now)) return tr(hass, "today");
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (isoDate === iso(yest)) return tr(hass, "yesterday");
    return fallbackLabel;
}

export function isBikeWorkout(typeId, gearName = "") {
    if ([4, 9, 10, 47, 48, 143, 206, 207, 208, 209, 210, 211, 212].includes(Number(typeId))) return true;
    const g = String(gearName || "").toLowerCase();
    return /(bike|bici|road|mtb|gravel|velo|fahrrad|canyon|trek|specialized|giant|orbea|cube|scott|pinarello|bianchi|cannondale|airstreeem)/.test(g);
}

export function inferDeviceKind(deviceName = "") {
    const s = String(deviceName).toLowerCase();
    if (s.includes("ring")) return "ring";
    if (s.includes("strap")) return "strap";
    if (s.includes("core")) return "core";
    if (s.includes("band")) return "band";
    if (s.includes("scale") || s.includes("bilancia")) return "scale";
    return "watch";
}

export function renderDeviceSvg(kind = "watch", size = 36, glow = true) {
    const f = glow ? 'style="filter:drop-shadow(0 0 6px rgba(56,189,248,0.55)); flex-shrink:0;"' : 'style="flex-shrink:0;"';
    if (kind === "ring") {
        return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" ${f}><defs><linearGradient id="rngG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#94a3b8"/><stop offset="50%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs><ellipse cx="22" cy="23" rx="14" ry="11" fill="none" stroke="url(#rngG)" stroke-width="6.5"/><ellipse cx="22" cy="22" rx="14" ry="10.5" fill="none" stroke="#e2e8f0" stroke-width="1.2" opacity="0.65"/><circle cx="17" cy="29" r="1.4" fill="#10b981"/><circle cx="22" cy="30" r="1.4" fill="#ef4444"/><circle cx="27" cy="29" r="1.4" fill="#10b981"/></svg>`;
    }
    if (kind === "strap") {
        return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" ${f}><rect x="14" y="3" width="16" height="38" rx="6" fill="#1e293b" stroke="#475569" stroke-width="1.6"/><rect x="13" y="13" width="18" height="18" rx="4" fill="#0f172a" stroke="#38bdf8" stroke-width="1.8"/><rect x="17" y="20" width="10" height="3" rx="1.5" fill="#22d3ee"/><circle cx="22" cy="17" r="1.5" fill="#10b981"/></svg>`;
    }
    if (kind === "core") {
        return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" ${f}><polygon points="15,6 29,6 38,15 38,29 29,38 15,38 6,29 6,15" fill="#0f172a" stroke="#38bdf8" stroke-width="2"/><circle cx="22" cy="22" r="9" fill="none" stroke="#8b5cf6" stroke-width="1.8" stroke-dasharray="4 2"/><circle cx="22" cy="22" r="4" fill="#22d3ee"/></svg>`;
    }
    if (kind === "band") {
        return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" ${f}><rect x="16" y="2" width="12" height="40" rx="5" fill="#334155"/><rect x="14" y="9" width="16" height="26" rx="6" fill="#0f172a" stroke="#38bdf8" stroke-width="1.8"/><polyline points="17,23 19.5,23 21,18 23,26 24.5,22 27,22" fill="none" stroke="#10b981" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }
    if (kind === "scale") {
        return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" ${f}><rect x="5" y="5" width="34" height="34" rx="7" fill="#0f172a" stroke="#a855f7" stroke-width="2"/><circle cx="12" cy="12" r="2.2" fill="#94a3b8"/><circle cx="32" cy="12" r="2.2" fill="#94a3b8"/><circle cx="12" cy="32" r="2.2" fill="#94a3b8"/><circle cx="32" cy="32" r="2.2" fill="#94a3b8"/><rect x="15" y="10" width="14" height="6" rx="2" fill="#1e293b" stroke="#38bdf8" stroke-width="1"/></svg>`;
    }
    return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" ${f}><rect x="16" y="3" width="12" height="7" rx="2" fill="#334155"/><rect x="16" y="34" width="12" height="7" rx="2" fill="#334155"/><rect x="34" y="18" width="3" height="8" rx="1" fill="#64748b"/><circle cx="22" cy="22" r="13.5" fill="#0f172a" stroke="#38bdf8" stroke-width="2"/><circle cx="22" cy="22" r="10.5" fill="none" stroke="#8b5cf6" stroke-width="1" stroke-dasharray="3 2"/><line x1="22" y1="22" x2="22" y2="14.5" stroke="#f8fafc" stroke-width="1.8" stroke-linecap="round"/><line x1="22" y1="22" x2="27" y2="24" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round"/></svg>`;
}

export function fmtHm(min) {
    if (min == null) return "-";
    const m = Math.round(min), h = Math.floor(m / 60), r = m % 60;
    return h > 0 ? `${h}h ${String(r).padStart(2, "0")}m` : `${r}m`;
}

export function fmtDur(sec) {
    const s = Math.max(0, Math.round(sec || 0)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function fmtDurShort(sec) {
    const s = Math.max(0, Math.round(sec || 0)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function fmtShortDate(iso) {
    if (!iso || iso.length < 10) return iso || "";
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export function fmtPaceSec(secPerKm) {
    if (!secPerKm || secPerKm <= 0) return "-";
    const sec = Math.round(secPerKm);
    return `${String(Math.floor(sec / 60)).padStart(2, "0")}'${String(sec % 60).padStart(2, "0")}"`;
}

export function fmtPaceSm(sPerM) {
    return sPerM && sPerM > 0 ? fmtPaceSec(sPerM * 1000) : null;
}

export function openWearableSyncModal(onCloseOrStyle = null, maybeStyle = "cyber") {
    const onClose = typeof onCloseOrStyle === "function" ? onCloseOrStyle : null;
    const style = typeof onCloseOrStyle === "string" ? onCloseOrStyle : (maybeStyle || "cyber");
    const isEd = style === "editorial";

    const prev = document.getElementById("wearablesync-global-modal");
    if (prev) prev.remove();
    const backdrop = document.createElement("div");
    backdrop.id = "wearablesync-global-modal";
    backdrop.style.cssText = `position:fixed; inset:0; z-index:99999; background:${isEd ? "rgba(43,41,37,0.45)" : "rgba(2,6,23,0.82)"}; backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; padding:10px; font-family:var(--paper-font-body1_-_font-family, Roboto, sans-serif);`;
    const box = document.createElement("div");
    box.className = `zm-box${isEd ? " zm-ed" : ""}`;
    box.style.cssText = isEd
        ? "width:min(1140px, 96vw); height:min(760px, 92vh); height:min(760px, 92dvh); background:#f4f1ea; color:#2b2925; border:1px solid #dfd8ca; border-radius:20px; box-shadow:0 24px 64px rgba(43,41,37,0.22); padding:14px 16px; display:flex; flex-direction:column; gap:8px; box-sizing:border-box; overflow:hidden;"
        : "width:min(1140px, 96vw); height:min(760px, 92vh); height:min(760px, 92dvh); background:#0f172a; color:#f1f5f9; border:1px solid rgba(56,189,248,0.35); border-radius:16px; box-shadow:0 24px 64px rgba(0,0,0,0.75); padding:12px 14px; display:flex; flex-direction:column; gap:8px; box-sizing:border-box; overflow:hidden;";
    const styleEl = document.createElement("style");
    styleEl.textContent = `
    #wearablesync-global-modal .zm-head { display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; flex-shrink:0; }
    #wearablesync-global-modal .zm-body { flex:1 1 0; min-height:0; width:100%; display:flex; align-items:center; justify-content:center; overflow:hidden; }
    #wearablesync-global-modal .zm-btn { background:${isEd ? "#ffffff" : "#1e293b"}; color:${isEd ? "#2b2925" : "#f1f5f9"}; border:1px solid ${isEd ? "#dfd8ca" : "rgba(148,163,184,0.35)"}; border-radius:8px; padding:6px 11px; font-size:13px; cursor:pointer; flex-shrink:0; }
    #wearablesync-global-modal .zm-pill { display:inline-flex; align-items:center; gap:5px; padding:5px 10px; border-radius:999px; background:${isEd ? "#ffffff" : "#1e293b"}; border:1px solid ${isEd ? "#dfd8ca" : "rgba(148,163,184,0.3)"}; font-size:12px; cursor:pointer; opacity:${isEd ? "0.6" : "0.45"}; }
    #wearablesync-global-modal .zm-pill.on { opacity:1; font-weight:600; border-color:currentColor; ${isEd ? "background:#eae4d6;" : ""} }
    #wearablesync-global-modal .dark-tiles .leaflet-tile-pane { filter: invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%); }
    #wearablesync-global-modal .sleep-detail { padding-top:8px; border-top:1px solid ${isEd ? "rgba(43,41,37,0.12)" : "rgba(148,163,184,0.22)"}; flex-shrink:0; }
    #wearablesync-global-modal .sec-h { font-size:12px; font-weight:700; text-transform:uppercase; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; }
    #wearablesync-global-modal .sleep-bar { display:flex; height:12px; border-radius:99px; overflow:hidden; margin:6px 0; gap:2px; }
    #wearablesync-global-modal .sleep-leg { display:flex; flex-wrap:wrap; gap:10px; font-size:11px; color:${isEd ? "#78736a" : "#94a3b8"}; }
    #wearablesync-global-modal .dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:4px; }
    #wearablesync-global-modal .snav { background:${isEd ? "#ffffff" : "#1e293b"}; color:${isEd ? "#2b2925" : "#f1f5f9"}; border:1px solid ${isEd ? "#dfd8ca" : "rgba(148,163,184,0.35)"}; border-radius:6px; padding:2px 9px; font-size:12px; cursor:pointer; }
    ${isEd ? `
      #wearablesync-global-modal .zm-ed .zm-day { background:#ffffff !important; border-color:rgba(43,41,37,0.12) !important; color:#2b2925 !important; }
      #wearablesync-global-modal .zm-ed .zm-day.today { border-color:#6e8572 !important; }
      #wearablesync-global-modal .zm-ed .zm-day.sel { border-color:#5b7a8c !important; background:#ebe6db !important; }
      #wearablesync-global-modal .zm-ed .zm-ev { color:#2b2925 !important; }
      #wearablesync-global-modal .zm-ed .zm-foot { background:#ffffff !important; border-color:#dfd8ca !important; color:#2b2925 !important; }
      #wearablesync-global-modal .zm-ed .zm-wd, #wearablesync-global-modal .zm-ed .zm-more { color:#78736a !important; }
      #wearablesync-global-modal .zm-ed .bar-val { color:#2b2925 !important; }
      #wearablesync-global-modal .zm-ed .bar-lbl { color:#78736a !important; }
    ` : ""}
    @media (max-height: 520px) {
      #wearablesync-global-modal .zm-box { padding:8px 10px; gap:5px; }
      #wearablesync-global-modal .zm-pill { padding:3px 8px; font-size:11px; }
      #wearablesync-global-modal .zm-btn { padding:4px 8px; font-size:11px; }
    }
  `;
    backdrop.appendChild(styleEl);
    backdrop.appendChild(box);
    document.body.appendChild(backdrop);
    const close = () => { document.removeEventListener("keydown", onKey); if (onClose) onClose(); backdrop.remove(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
    return { box, close };
}

export function getSportVisual(typeId, sportName = "", gearName = "") {
    const tid = Number(typeId);
    const s = String(sportName || "").toLowerCase();

    if (/snowboard/.test(s)) return { icon: "🏂", color: "#38bdf8" };
    if (/hockey|floorball/.test(s)) return { icon: "🏒", color: "#38bdf8" };
    if (/sled|bobsleigh|toboggan|snowmobil|slittino|\bbob\b/.test(s)) return { icon: "🛷", color: "#38bdf8" };
    if (/snowshoe|ciaspole/.test(s)) return { icon: "🥾", color: "#38bdf8" };
    if (/water ski/.test(s)) return { icon: "🏄", color: "#06b6d4" };
    if (/ski|\bsci\b|scialpin|slalom|biathlon/.test(s)) return { icon: "⛷️", color: "#38bdf8" };
    if (/curling|shuffleboard/.test(s)) return { icon: "🥌", color: "#38bdf8" };
    if (/skateboard/.test(s)) return { icon: "🛹", color: "#f59e0b" };
    if (/roller|rotelle/.test(s)) return { icon: "🛼", color: "#f59e0b" };
    if (/\bice\b|skating|skate|pattin|ghiaccio/.test(s)) return { icon: "⛸️", color: "#60a5fa" };

    if (/table tennis|ping[\s-]?pong|tennistavolo|pickleball/.test(s)) return { icon: "🏓", color: "#84cc16" };
    if (/badminton|shuttlecock/.test(s)) return { icon: "🏸", color: "#84cc16" };
    if (/tennis|padel|squash|racquet/.test(s)) return { icon: "🎾", color: "#84cc16" };

    if (/diving|snorkel|immersion|apnea/.test(s)) return { icon: "🤿", color: "#06b6d4" };
    if (/motorboat|motoscafo/.test(s)) return { icon: "🚤", color: "#0ea5e9" };
    if (/paddleboard|\bsup\b|kayak|canoa|canoe|dragon/.test(s)) return { icon: "🛶", color: "#06b6d4" };
    if (/rowing|vogatore|canott|boat|\bremo\b|rudern|aviron/.test(s)) return { icon: "🚣", color: "#06b6d4" };
    if (/surf|kitesurf|windsurf|wakeboard|flowrid/.test(s)) return { icon: "🏄", color: "#06b6d4" };
    if (/sail|vela|segeln|voile/.test(s)) return { icon: "⛵", color: "#0ea5e9" };
    if (/swim|nuoto|piscina|schwimm|natacion|natation|water polo/.test(s)) return { icon: "🏊", color: "#06b6d4" };

    if (/drifting/.test(s)) return { icon: "🏎️", color: "#f59e0b" };
    if (/\batv\b|motor|moto|kart|automobil/.test(s)) return { icon: "🏍️", color: "#f59e0b" };
    if (/cycl|bike|bici|mtb|gravel|spinning|fahrrad|velo|ciclismo|bmx/.test(s) || isBikeWorkout(0, gearName)) return { icon: "🚴", color: "#eab308" };

    if (/stair|stepper|ellipt|ellitt|air walker|floor climber|battle rope/.test(s)) return { icon: "🏋️", color: "#22c55e" };
    if (/run|corsa|treadmill|tapis|maraton|marathon|trail|jog|lauf|course|correr/.test(s)) return { icon: "🏃", color: "#f97316" };
    if (/climb|arrampicat|boulder|klettern|escalad/.test(s)) return { icon: "🧗", color: "#10b981" };
    if (/orienteer/.test(s)) return { icon: "🧭", color: "#10b981" };
    if (/hik|trek|escurs|rucking|mountaineer|alpin|wandern|randonn|senderis/.test(s)) return { icon: "🥾", color: "#10b981" };
    if (/dog walk|passeggiata col cane/.test(s)) return { icon: "🐕", color: "#38bdf8" };
    if (/walk|cammin|marcia|gehen|marche|caminar/.test(s)) return { icon: "🚶", color: "#38bdf8" };

    if (/rugby/.test(s)) return { icon: "🏉", color: "#b45309" };
    if (/american football|lacrosse/.test(s)) return { icon: "🏈", color: "#b45309" };
    if (/soccer|football|foosball|calcio|calcetto|futsal|fussball|fußball/.test(s)) return { icon: "⚽", color: "#22c55e" };
    if (/basket|pallacanestro/.test(s)) return { icon: "🏀", color: "#f97316" };
    if (/volley|pallavolo|sepak/.test(s)) return { icon: "🏐", color: "#eab308" };
    if (/handball|pallamano|dodgeball/.test(s)) return { icon: "🤾", color: "#f97316" };
    if (/cricket/.test(s)) return { icon: "🏏", color: "#22c55e" };
    if (/\bgolf\b|gateball/.test(s)) return { icon: "⛳", color: "#10b981" };
    if (/baseball|softball|pelota/.test(s)) return { icon: "⚾", color: "#ef4444" };
    if (/bowling|lawn bowls/.test(s)) return { icon: "🎳", color: "#a855f7" };
    if (/billiard|pool|snooker|biliard/.test(s)) return { icon: "🎱", color: "#10b981" };
    if (/dart|freccett|shoot|tiro/.test(s)) return { icon: "🎯", color: "#ef4444" };
    if (/frisbee/.test(s)) return { icon: "🥏", color: "#38bdf8" };
    if (/kite flying/.test(s)) return { icon: "🪁", color: "#38bdf8" };

    if (/fencing|scherma/.test(s)) return { icon: "🤺", color: "#ef4444" };
    if (/\bbox(e|ing)?\b|combat|pugil|kickbox|mma|martial|marzial|karate|judo|taekwondo|kendo|capoeira|wrestl|lotta|muay|sparring/.test(s)) return { icon: "🥊", color: "#ef4444" };
    if (/archery|arco|hunt|caccia/.test(s)) return { icon: "🏹", color: "#10b981" };
    if (/horse|equest|equitazion|cavallo|\bpolo\b/.test(s)) return { icon: "🏇", color: "#f59e0b" };
    if (/fish|pesca/.test(s)) return { icon: "🎣", color: "#06b6d4" };
    if (/paragliding|parapendio|skydiving|bungee/.test(s)) return { icon: "🪂", color: "#38bdf8" };

    if (/yoga|pilates|stretch|allung|flexib|medita|breath|respir|tai ?chi|qigong/.test(s)) return { icon: "🧘", color: "#a855f7" };
    if (/dance|danza|ballo|zumba|ballet|salsa|latin|ballroom|hip-?hop|tanz|baile/.test(s)) return { icon: "💃", color: "#ec4899" };
    if (/rope|corda|gymnast|ginnast|parkour|trampolin|hula|horizontal bar|parallel bar|swing/.test(s)) return { icon: "🤸", color: "#22c55e" };
    if (/esport|motion sensing/.test(s)) return { icon: "🎮", color: "#a855f7" };
    if (/chess|scacchi|board game|mahjong|bridge|checker/.test(s)) return { icon: "♟️", color: "#a855f7" };

    if (/hyrox|hybrid|strength|forza|pesi|gym|fitness|cross|hiit|\bcore\b|free|libero|indoor|functional|calisthen|aerob|kettlebell|tug of war|kraft|muscul|fuerza/.test(s)) {
        return { icon: "🏋️", color: "#22c55e" };
    }

    if ([5, 14, 15].includes(tid)) return { icon: "🏊", color: "#06b6d4" };
    if (isBikeWorkout(tid, gearName)) return { icon: "🚴", color: "#eab308" };
    if ([1, 3, 7, 29, 192, 203].includes(tid)) return { icon: "🏃", color: "#f97316" };
    if (tid === 215) return { icon: "🐕", color: "#38bdf8" };
    if ([2, 6, 8, 52, 131].includes(tid)) return { icon: "🚶", color: "#38bdf8" };
    if ([16, 24, 38, 40, 49, 50].includes(tid)) return { icon: "🏋️", color: "#22c55e" };

    return { icon: "🏅", color: "#38bdf8" };
}

const FALLBACK_SPORT_OPTIONS = [
    ["1", "Outdoor Running"],
    ["211", "Road Cycling"],
    ["24", "Indoor Fitness"],
    ["6", "Walking"],
    ["16", "Free Training"],
    ["40", "Strength Training"],
    ["3", "Treadmill"],
    ["9", "Outdoor Cycling"],
    ["10", "Indoor Cycling"],
    ["14", "Pool Swimming"],
];

const _sportOptionsCacheMap = new Map();
const _sportOptionsPromiseMap = new Map();

export async function loadSportFilterOptions(hass, force = false, account = "") {
    if (!hass) return [["all", tr(hass, "all_sports")], ...FALLBACK_SPORT_OPTIONS];
    const lang = getLang(hass);
    const acc = String(account || "").trim();
    const cacheKey = `${lang}::${acc}`;
    const cached = _sportOptionsCacheMap.get(cacheKey);
    if (!force && cached && (Date.now() - cached.time < 60000)) return cached.opts;
    if (!force && _sportOptionsPromiseMap.has(cacheKey)) return _sportOptionsPromiseMap.get(cacheKey);

    const p = (async () => {
        try {
            const res = await hass.callApi("GET", withAccount("wearablesync/workouts?limit=1000", acc));
            const workouts = res?.workouts || [];
            const seen = new Map();
            const counts = new Map();
            workouts.forEach((w) => {
                const k = String(w.type_id);
                const label = String(w.sport_name || k).split(" - ")[0];
                if (!seen.has(k)) seen.set(k, { name: label, gear: w.gear_name || "" });
                counts.set(k, (counts.get(k) || 0) + 1);
            });

            if (seen.size > 0) {
                const dynamic = Array.from(seen.entries())
                    .sort((a, b) => (counts.get(b[0]) - counts.get(a[0])) || a[1].name.localeCompare(b[1].name))
                    .map(([tid, info]) => {
                        const sp = getSportVisual(tid, info.name, info.gear);
                        return [tid, `${sp.icon} ${trSport(hass, info.name)} (${counts.get(tid)})`];
                    });
                const opts = [["all", `${tr(hass, "all_sports")} (${workouts.length})`], ...dynamic];
                _sportOptionsCacheMap.set(cacheKey, { opts, time: Date.now() });
                return opts;
            }
        } catch (e) {
            console.warn("WearableSync: impossibile caricare gli sport dinamici, uso fallback", e);
        } finally {
            _sportOptionsPromiseMap.delete(cacheKey);
        }
        return [["all", tr(hass, "all_sports")], ...FALLBACK_SPORT_OPTIONS];
    })();

    _sportOptionsPromiseMap.set(cacheKey, p);
    return p;
}

export function buildSportOptionsHtml(hass, options, selectedVal) {
    const sel = String(selectedVal ?? "all");
    const list = options && options.length
        ? [...options]
        : [["all", tr(hass, "all_sports")], ...FALLBACK_SPORT_OPTIONS];
    if (sel !== "all" && !list.some(([v]) => String(v) === sel)) {
        const fb = FALLBACK_SPORT_OPTIONS.find(([v]) => v === sel);
        list.push([sel, fb ? fb[1] : `Sport ${sel}`]);
    }
    return list.map(([v, l]) => `<option value="${escHtml(v)}" ${sel === String(v) ? "selected" : ""}>${escHtml(l)}</option>`).join("");
}

export function getMetricBadge(hass, key, val) {
    if (val == null || Number.isNaN(Number(val))) return null;
    const v = Number(val);
    if (key === "stress_avg" || key === "stress_current") {
        if (v <= 25) return { text: tr(hass, "st_rest"), color: "#10b981" };
        if (v <= 50) return { text: tr(hass, "st_norm"), color: "#38bdf8" };
        if (v <= 75) return { text: tr(hass, "st_mod"), color: "#f59e0b" };
        return { text: tr(hass, "st_high"), color: "#ef4444" };
    }
    if (key === "visceral_fat") {
        if (v <= 9) return { text: tr(hass, "st_norm"), color: "#10b981" };
        if (v <= 14) return { text: tr(hass, "st_high"), color: "#f59e0b" };
        return { text: tr(hass, "st_vhigh"), color: "#ef4444" };
    }
    if (key === "spo2") {
        if (v >= 95) return { text: tr(hass, "st_norm"), color: "#10b981" };
        if (v >= 90) return { text: tr(hass, "st_low"), color: "#f59e0b" };
        return { text: tr(hass, "st_low"), color: "#ef4444" };
    }
    if (["readiness", "sleep_score", "biocharge_physical", "biocharge_mental"].includes(key)) {
        if (v >= 80) return { text: tr(hass, "st_opt"), color: "#10b981" };
        if (v >= 60) return { text: tr(hass, "st_good"), color: "#38bdf8" };
        return { text: tr(hass, "st_low"), color: "#f59e0b" };
    }
    if (key === "pai_total") {
        if (v >= 100) return { text: tr(hass, "st_goal"), color: "#10b981" };
        if (v >= 50) return { text: tr(hass, "st_good"), color: "#38bdf8" };
        return { text: tr(hass, "st_low"), color: "#f59e0b" };
    }
    return null;
}

export function calcDelta7d(rows, key, currentVal, currentDate = null, opts = {}) {
    if (currentVal == null || Number.isNaN(Number(currentVal)) || !Array.isArray(rows) || rows.length < 4) return null;
    const { higherIsGood = true, neutral = false, isPct = true, unit = "", minAbs = 2 } = opts;
    const cur = Number(currentVal);
    const baseRows = currentDate ? rows.filter((r) => r.date_str !== currentDate) : rows.slice(0, -1);
    const prev = baseRows
        .map((r) => Number(r[key]))
        .filter((v) => !Number.isNaN(v) && v > 0)
        .slice(-7);
    if (prev.length < 3) return null;

    const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
    if (avg <= 0) return null;
    const diff = cur - avg;

    let text = "";
    if (isPct) {
        const pct = Math.round((diff / avg) * 100);
        if (Math.abs(pct) < minAbs) return null;
        text = `${pct > 0 ? "▲ +" : "▼ "}${pct}%`;
    } else {
        const d = Math.round(diff * 10) / 10;
        if (Math.abs(d) < minAbs) return null;
        text = `${d > 0 ? "▲ +" : "▼ "}${d}${unit ? " " + unit : ""}`;
    }

    const color = neutral
        ? "#38bdf8"
        : ((diff > 0 && higherIsGood) || (diff < 0 && !higherIsGood)) ? "#10b981" : "#f59e0b";
    return { text, color };
}

export function renderContextPill(info, title = "") {
    if (!info || !info.text) return "";
    const tAttr = title ? `title="${escHtml(title)}"` : "";
    return `<span ${tAttr} style="display:inline-flex; align-items:center; font-size:10px; font-weight:700; padding:1px 6px; border-radius:999px; background:${info.color}22; color:${info.color}; border:1px solid ${info.color}44; line-height:1.3; white-space:nowrap;">${info.text}</span>`;
}

export function haNavigate(path) {
    const p = String(path || "").trim();
    if (!p) return;
    if (/^https?:\/\//i.test(p)) {
        window.open(p, "_blank", "noopener");
        return;
    }
    const target = p.startsWith("/") ? p : `/${p}`;
    window.history.pushState(null, "", target);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
}

export function renderSkeletonHtml(count = 4) {
    return `<div class="z-skel-wrap">${Array.from({ length: count }, () => '<div class="z-skel"></div>').join("")}</div>`;
}

export function showCardError(targetEl, hass, err, onRetry) {
    if (!targetEl) return;
    const detail = err?.message || err?.body?.message || "";
    const safeDetail = detail ? `<div style="font-size:11px; opacity:0.85; margin-top:4px;">${escHtml(detail)}</div>` : "";
    targetEl.innerHTML = `<div class="z-err"><div style="font-weight:700;">⚠️ ${tr(hass, "api_error")}</div>${safeDetail}${onRetry ? `<button class="z-retry" type="button">↻ ${tr(hass, "retry")}</button>` : ""}</div>`;
    if (onRetry) targetEl.querySelector(".z-retry")?.addEventListener("click", onRetry);
}

export function formatSyncStatus(hass, latestIsoDate) {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    if (!latestIsoDate) return `${tr(hass, "updated")} ${hhmm}`;
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if (latestIsoDate === todayIso) return `${tr(hass, "today")} • ${hhmm}`;
    return `<span style="color:#f59e0b; font-weight:600;">⚠ ${tr(hass, "data_of")} ${escHtml(fmtShortDate(latestIsoDate))}</span>`;
}

let _accountOptionsCache = null;
let _accountOptionsTime = 0;
let _accountOptionsLang = null;
let _accountOptionsPromise = null;

export async function loadAccountOptions(hass, force = false) {
    if (!hass) return [["", tr(hass, "account_auto")]];
    const lang = getLang(hass);
    const isFresh = _accountOptionsCache && _accountOptionsLang === lang && (Date.now() - _accountOptionsTime < 30000);
    if (!force && isFresh) return _accountOptionsCache;
    if (!force && _accountOptionsPromise) return _accountOptionsPromise;

    _accountOptionsPromise = (async () => {
        try {
            const res = await hass.callApi("GET", "wearablesync/accounts");
            const accs = res?.accounts || [];
            const opts = [["", tr(hass, "account_auto")]];
            accs.forEach((a) => {
                const base = a.wearable_name || a.title;
                const devPart = a.alias ? `${a.alias} — ${base}` : base;
                const lbl = `${devPart} (${a.brand || a.provider})`;
                opts.push([a.id, lbl]);
            });
            _accountOptionsCache = opts;
            _accountOptionsTime = Date.now();
            _accountOptionsLang = lang;
            return opts;
        } catch (e) {
            return [["", tr(hass, "account_auto")]];
        } finally {
            _accountOptionsPromise = null;
        }
    })();
    return _accountOptionsPromise;
}

export function buildAccountOptionsHtml(hass, options, selectedVal) {
    const sel = String(selectedVal ?? "");
    const list = options && options.length ? [...options] : [["", tr(hass, "account_auto")]];
    if (sel && !list.some(([v]) => String(v) === sel)) {
        list.push([sel, sel]);
    }
    return list.map(([v, l]) => `<option value="${escHtml(v)}" ${sel === String(v) ? "selected" : ""}>${escHtml(l)}</option>`).join("");
}

export function withAccount(path, account) {
    const acc = String(account || "").trim();
    if (!acc) return path;
    const sep = path.includes("?") ? "&" : "?";
    return `${path}${sep}account=${encodeURIComponent(acc)}`;
}