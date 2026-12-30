import { escHtml,
    renderMetricGrid,
    themeColor,
    DEVICE_ICON_OPTIONS,
    SHARED_CARD_THEME_CSS,
    STYLE_LABELS,
    buildAccountOptionsHtml,
    cyberHeroArc,
    fmtAlt,
    fmtDist,
    fmtDur,
    fmtPaceVal,
    fmtSpeed,
    getUnitOptions,
    isImperial,
    getLang,
    inferDeviceKind,
    isBikeWorkout,
    loadAccountOptions,
    openWearableSyncModal,
    renderDeviceSvg,
    svgRing,
    svgSparkline,
    tr,
    getSportVisual,
    buildSportOptionsHtml,
    loadSportFilterOptions,
    fmtStride,
    fmtWeight,
    trSport,
    renderSkeletonHtml,
    showCardError,
    withAccount,
} from "./shared.js";

async function ensureLeaflet() {
    if (window.L) return window.L;
    throw new Error("Bundled Leaflet library not available");
}

const TILE_STYLES = {
    dark: { key: "map_dark", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", attr: "Tiles &copy; Esri", invert: true, maxZoom: 19 },
    light: { key: "map_light", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", attr: "Tiles &copy; Esri", invert: false, maxZoom: 19 },
    sat: { key: "map_sat", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", attr: "Tiles &copy; Esri", invert: false, maxZoom: 18 },
};

const ZONE_I18N = {
    "Leggero": { en: "Light", de: "Leicht", fr: "Léger", es: "Ligero" },
    "Intensivo": { en: "Intensive", de: "Intensiv", fr: "Intensif", es: "Intensivo" },
    "Aerobico": { en: "Aerobic", de: "Aerob", fr: "Aérobie", es: "Aeróbico" },
    "Anaerobico": { en: "Anaerobic", de: "Anaerob", fr: "Anaérobie", es: "Anaeróbico" },
    "VO2 max": { en: "VO2 max", de: "VO2 max", fr: "VO2 max", es: "VO2 max" },
};

function trZone(hass, name) {
    const lang = getLang(hass);
    return lang === "it" ? name : (ZONE_I18N[name]?.[lang] || ZONE_I18N[name]?.en || name);
}

const DEFAULT_CFG = {
    account: "",
    theme_style: "cyber",
    device_icon: "auto",
    unit_system: "auto",
    show_style_switcher: true,
    hide_controls: false,
    sport_filter: "all",
    map_style: "dark",
    color_mode: "speed",
    show_map: true,
    show_overview: true,
    default_expanded: false,
    show_pace: true, show_hr: true, show_zones: true, show_power: true,
    show_altitude: true, show_slope: true, show_cadence: true, show_stride: true,
    show_performance: true, show_te: true, show_laps: true, show_strength: true,
};

function heatColor(ratio) {
    const t = Math.max(0, Math.min(1, ratio));
    if (t < 0.5) {
        const k = t * 2;
        return `rgb(${Math.round(16 + 229 * k)},${Math.round(185 - 27 * k)},${Math.round(129 - 118 * k)})`;
    }
    const k = (t - 0.5) * 2;
    return `rgb(${Math.round(245 - 6 * k)},${Math.round(158 - 90 * k)},${Math.round(11 + 57 * k)})`;
}

function teLabel(hass, v) {
    if (v == null) return "-";
    if (v < 0.5) return tr(hass, "te_0");
    if (v < 1.0) return tr(hass, "te_1");
    if (v < 2.0) return tr(hass, "te_2");
    if (v < 3.0) return tr(hass, "te_3");
    if (v < 4.0) return tr(hass, "te_4");
    return tr(hass, "te_5");
}

function renderTeGauge(hass, title, val, style = "zepp") {
    const v = val != null ? Math.max(0, Math.min(5, Number(val))) : null;
    const isGlow = style === "cyber" || style === "futuristic";
    const segColors = ["#38bdf8", "#10b981", "#f59e0b", "#f97316", "#ef4444"];
    const cx = 70, cy = 62, r = 46;
    const arcs = segColors.map((col, idx) => {
        const a1 = Math.PI - (idx / 5) * Math.PI + 0.04, a2 = Math.PI - ((idx + 1) / 5) * Math.PI - 0.04;
        const x1 = cx + r * Math.cos(a1), y1 = cy - r * Math.sin(a1), x2 = cx + r * Math.cos(a2), y2 = cy - r * Math.sin(a2);
        const active = v !== null && v > idx;
        const filt = active && isGlow ? `style="filter:drop-shadow(0 0 4px ${col});"` : "";
        return `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${active ? col : "rgba(148,163,184,0.22)"}" stroke-width="8" stroke-linecap="round" ${filt}/>`;
    }).join("");
    const txt = v !== null ? v.toFixed(1) : "-", lbl = teLabel(hass, v);
    const lblCol = v === null ? "var(--secondary-text-color)" : v < 1.0 ? "#38bdf8" : v >= 4.0 ? "#ef4444" : "#10b981";
    return `<div style="text-align:center;"><div style="font-size:12px; color:var(--secondary-text-color);">${title}</div><svg viewBox="0 0 140 82" width="140" height="82">${arcs}<text x="70" y="54" text-anchor="middle" fill="currentColor" font-size="22" font-weight="700">${txt}</text></svg><div style="font-size:12px; font-weight:600; margin-top:-4px; color:${lblCol};">${lbl}</div></div>`;
}

function renderStrengthRadarSvg(hass, scores, style = "zepp", large = false) {
    if (!scores) return "";
    const isGlow = style === "cyber" || style === "futuristic";
    const isTech = style === "tech";
    const accent = style === "cyber" ? "#22d3ee" : isTech ? "#38bdf8" : "#10b981";
    const axes = [
        { lbl: tr(hass, "stability"), val: scores.stability ?? 0 },
        { lbl: tr(hass, "consistency"), val: scores.consistency ?? 0 },
        { lbl: tr(hass, "speed_decay"), val: scores.speed_decay ?? 0 },
        { lbl: tr(hass, "rhythm"), val: scores.rhythm ?? 0 },
        { lbl: tr(hass, "continuity"), val: scores.continuity ?? 0 },
    ];
    const W = large ? 480 : 350, H = large ? 320 : 230;
    const cx = W / 2, cy = H / 2 + 6, R = large ? 96 : 62;
    const pt = (idx, ratio) => {
        const a = -Math.PI / 2 + (idx * 2 * Math.PI) / 5;
        return [cx + R * ratio * Math.cos(a), cy + R * ratio * Math.sin(a)];
    };
    const rings = [0.25, 0.5, 0.75, 1].map((f) => {
        const pts = [0, 1, 2, 3, 4].map((i) => pt(i, f).map((n) => n.toFixed(1)).join(",")).join(" ");
        return `<polygon points="${pts}" fill="${f === 1 ? "rgba(148,163,184,0.08)" : "none"}" stroke="rgba(148,163,184,0.22)" stroke-width="1"/>`;
    }).join("");
    const spokes = [0, 1, 2, 3, 4].map((i) => {
        const [x, y] = pt(i, 1);
        return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`;
    }).join("");
    const polyPts = axes.map((ax, i) => pt(i, Math.max(0, Math.min(100, ax.val)) / 100).map((n) => n.toFixed(1)).join(",")).join(" ");
    const dots = axes.map((ax, i) => {
        const [x, y] = pt(i, Math.max(0, Math.min(100, ax.val)) / 100);
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${large ? 4 : 3}" fill="${accent}" stroke="#fff" stroke-width="1"/>`;
    }).join("");
    const labels = axes.map((ax, i) => {
        const [x, y] = pt(i, 1.24);
        const anchor = i === 0 ? "middle" : (i === 1 || i === 2) ? "start" : "end";
        const dy = i === 0 ? -4 : (i === 2 || i === 3) ? 8 : 2;
        return `<text x="${x.toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}" fill="currentColor" font-size="${large ? 12 : 10}" font-weight="600">${ax.lbl} <tspan fill="${accent}">${ax.val}</tspan></text>`;
    }).join("");
    const filt = isGlow ? `style="filter:drop-shadow(0 0 8px ${accent});"` : "";
    const svgStyle = large ? "width:100%; height:100%; max-height:100%; display:block;" : "width:100%; height:auto; display:block;";
    return `<svg viewBox="0 0 ${W} ${H}" style="${svgStyle}">${rings}${spokes}<polygon points="${polyPts}" fill="${accent}" fill-opacity="0.34" stroke="${accent}" stroke-width="2.2" ${filt}/>${dots}${labels}</svg>`;
}

function renderMuscleBodySvg(hass, muscles, style = "zepp") {
    const prim = new Set((muscles && muscles.primary) || []);
    const sec = new Set((muscles && muscles.secondary) || []);
    const isGlow = style === "cyber" || style === "futuristic";
    const mFill = (id) => prim.has(id) ? "#ef4444" : sec.has(id) ? "#f59e0b" : "rgba(226,232,240,0.24)";
    const mFilt = (id) => isGlow && (prim.has(id) || sec.has(id)) ? `style="filter:drop-shadow(0 0 4px ${prim.has(id) ? "#ef4444" : "#f59e0b"});"` : "";
    const silhouette = (cx) => `
      <circle cx="${cx}" cy="18" r="9.5" fill="rgba(15,23,42,0.75)" stroke="#64748b" stroke-width="1.3"/>
      <path d="M ${cx - 5} 28 L ${cx + 5} 28 L ${cx + 24} 34 L ${cx + 31} 54 L ${cx + 39} 88 L ${cx + 33} 92 L ${cx + 24} 64 L ${cx + 18} 48 L ${cx + 15} 86 L ${cx + 19} 108 L ${cx + 17} 140 L ${cx + 14} 178 L ${cx + 7} 180 L ${cx + 3} 118 L ${cx} 112 L ${cx - 3} 118 L ${cx - 7} 180 L ${cx - 14} 178 L ${cx - 17} 140 L ${cx - 19} 108 L ${cx - 15} 86 L ${cx - 18} 48 L ${cx - 24} 64 L ${cx - 33} 92 L ${cx - 39} 88 L ${cx - 31} 54 L ${cx - 24} 34 Z"
        fill="rgba(15,23,42,0.75)" stroke="#64748b" stroke-width="1.3" stroke-linejoin="round"/>`;
    return `
      <svg viewBox="0 0 260 192" style="width:100%; max-width:340px; margin:0 auto; display:block;">
        ${silhouette(60)}
        ${silhouette(200)}
        <path d="M 38 35 Q 43 32 47 37 L 42 48 L 34 45 Z" fill="${mFill("front_delts")}" ${mFilt("front_delts")}/>
        <path d="M 82 35 Q 77 32 73 37 L 78 48 L 86 45 Z" fill="${mFill("front_delts")}" ${mFilt("front_delts")}/>
        <path d="M 46 37 L 59 38 L 59 51 L 45 49 Z" fill="${mFill("chest")}" ${mFilt("chest")}/>
        <path d="M 74 37 L 61 38 L 61 51 L 75 49 Z" fill="${mFill("chest")}" ${mFilt("chest")}/>
        <path d="M 33 47 L 40 49 L 36 66 L 29 63 Z" fill="${mFill("biceps")}" ${mFilt("biceps")}/>
        <path d="M 87 47 L 80 49 L 84 66 L 91 63 Z" fill="${mFill("biceps")}" ${mFilt("biceps")}/>
        <path d="M 28 66 L 34 68 L 28 86 L 22 84 Z" fill="${mFill("forearms")}" ${mFilt("forearms")}/>
        <path d="M 92 66 L 86 68 L 92 86 L 98 84 Z" fill="${mFill("forearms")}" ${mFilt("forearms")}/>
        <rect x="46" y="55" width="5" height="27" rx="2" fill="${mFill("obliques")}" ${mFilt("obliques")}/>
        <rect x="69" y="55" width="5" height="27" rx="2" fill="${mFill("obliques")}" ${mFilt("obliques")}/>
        <rect x="52" y="54" width="16" height="30" rx="4" fill="${mFill("abs")}" ${mFilt("abs")}/>
        <path d="M 43 96 L 54 98 L 53 135 L 44 134 Z" fill="${mFill("quads")}" ${mFilt("quads")}/>
        <path d="M 77 96 L 66 98 L 67 135 L 76 134 Z" fill="${mFill("quads")}" ${mFilt("quads")}/>
        <path d="M 55 98 L 59 102 L 57 127 L 54 127 Z" fill="${mFill("inner_thighs")}" ${mFilt("inner_thighs")}/>
        <path d="M 65 98 L 61 102 L 63 127 L 66 127 Z" fill="${mFill("inner_thighs")}" ${mFilt("inner_thighs")}/>
        <path d="M 46 142 L 53 142 L 52 169 L 47 168 Z" fill="${mFill("shins")}" ${mFilt("shins")}/>
        <path d="M 74 142 L 67 142 L 68 169 L 73 168 Z" fill="${mFill("shins")}" ${mFilt("shins")}/>

        <path d="M 178 35 Q 183 32 187 37 L 182 48 L 174 45 Z" fill="${mFill("rear_delts")}" ${mFilt("rear_delts")}/>
        <path d="M 222 35 Q 217 32 213 37 L 218 48 L 226 45 Z" fill="${mFill("rear_delts")}" ${mFilt("rear_delts")}/>
        <path d="M 195 29 L 205 29 L 213 41 L 205 63 L 195 63 L 187 41 Z" fill="${mFill("upper_back")}" ${mFilt("upper_back")}/>
        <path d="M 185 45 L 194 56 L 191 71 L 185 65 Z" fill="${mFill("lats")}" ${mFilt("lats")}/>
        <path d="M 215 45 L 206 56 L 209 71 L 215 65 Z" fill="${mFill("lats")}" ${mFilt("lats")}/>
        <rect x="192" y="66" width="16" height="19" rx="3" fill="${mFill("lower_back")}" ${mFilt("lower_back")}/>
        <path d="M 173 47 L 180 49 L 176 66 L 169 63 Z" fill="${mFill("triceps")}" ${mFilt("triceps")}/>
        <path d="M 227 47 L 220 49 L 224 66 L 231 63 Z" fill="${mFill("triceps")}" ${mFilt("triceps")}/>
        <path d="M 168 66 L 174 68 L 168 86 L 162 84 Z" fill="${mFill("forearms")}" ${mFilt("forearms")}/>
        <path d="M 232 66 L 226 68 L 232 86 L 238 84 Z" fill="${mFill("forearms")}" ${mFilt("forearms")}/>
        <rect x="184" y="88" width="15" height="19" rx="6" fill="${mFill("glutes")}" ${mFilt("glutes")}/>
        <rect x="201" y="88" width="15" height="19" rx="6" fill="${mFill("glutes")}" ${mFilt("glutes")}/>
        <path d="M 184 110 L 198 112 L 196 137 L 185 136 Z" fill="${mFill("hamstrings")}" ${mFilt("hamstrings")}/>
        <path d="M 216 110 L 202 112 L 204 137 L 215 136 Z" fill="${mFill("hamstrings")}" ${mFilt("hamstrings")}/>
        <path d="M 185 142 L 194 142 L 192 169 L 186 168 Z" fill="${mFill("calves")}" ${mFilt("calves")}/>
        <path d="M 215 142 L 206 142 L 208 169 L 214 168 Z" fill="${mFill("calves")}" ${mFilt("calves")}/>
      </svg>
      <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:12px; font-size:11px; color:var(--secondary-text-color); margin-top:8px;">
        <span><i class="dot" style="background:#ef4444"></i>${tr(hass, "muscles_prim")}</span>
        <span><i class="dot" style="background:#f59e0b"></i>${tr(hass, "muscles_sec")}</span>
        <span><i class="dot" style="background:rgba(226,232,240,0.35)"></i>${tr(hass, "muscles_none")}</span>
      </div>`;
}

function buildAreaSvg({ id, series, color, colorEnd = null, avgRef, invertY = false, dotsOnly = false, zeroLine = false, fixedMin = null, fixedMax = null, dotColorFn = null, style = "zepp", fmtY = (v) => String(Math.round(v)), fmtTip }) {
    if (!series || !series.length) return { html: "", bind() { } };
    const isGlow = style === "cyber" || style === "futuristic", isTech = style === "tech";
    const isSoftArea = isGlow || style === "editorial";
    const cLine = themeColor(color, style);
    const cEnd = themeColor(colorEnd, style);
    const tickCol = style === "editorial" ? "#78736a" : "#94a3b8";
    const vals = series.map((p) => p.v), minV = Math.min(...vals), maxV = Math.max(...vals), pad = Math.max(1, (maxV - minV) * 0.12);
    const yMin = fixedMin != null ? fixedMin : (dotsOnly ? Math.max(0, Math.floor(minV - pad * 2)) : Math.floor(minV - pad));
    const yMax = fixedMax != null ? fixedMax : (zeroLine ? Math.max(2, Math.ceil(maxV + pad)) : Math.ceil(maxV + pad));
    const ySpan = Math.max(1, yMax - yMin), maxT = Math.max(1, series[series.length - 1].t);
    const W = 380, H = 148, L = 40, R = 10, T = 10, B = 22, pw = W - L - R, ph = H - T - B;
    const xOf = (t) => L + (t / maxT) * pw;
    const yOf = (v) => invertY ? T + ((v - yMin) / ySpan) * ph : T + ph - ((v - yMin) / ySpan) * ph;
    const gridCol = isTech ? "rgba(56,189,248,0.24)" : "rgba(148,163,184,0.16)", gridDash = isTech ? 'stroke-dasharray="3 3"' : "";
    const gridHtml = [yMin, (yMin + yMax) / 2, yMax].map((gv) => {
        const yy = yOf(gv).toFixed(1);
        return `<line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" stroke="${gridCol}" ${gridDash} stroke-width="1"/><text x="${L - 5}" y="${Number(yy) + 3}" text-anchor="end" fill="${tickCol}" font-size="9">${fmtY(gv)}</text>`;
    }).join("");
    const xTicks = [0, 0.33, 0.66, 1].map((f) => `<text x="${xOf(Math.round(maxT * f)).toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="${tickCol}" font-size="9">${fmtDur(Math.round(maxT * f))}</text>`).join("");
    const avgLine = avgRef != null ? `<line x1="${L}" y1="${yOf(avgRef).toFixed(1)}" x2="${W - R}" y2="${yOf(avgRef).toFixed(1)}" stroke="currentColor" stroke-opacity="0.38" stroke-dasharray="4 3" stroke-width="1"/>` : "";

    let bodySvg = "";
    const glowCss = isGlow ? `style="filter:drop-shadow(0 0 4px ${cLine});"` : "";
    if (dotsOnly) {
        bodySvg = series.map((p) => {
            const dc = dotColorFn ? themeColor(dotColorFn(p.v), style) : cLine;
            return `<circle cx="${xOf(p.t).toFixed(1)}" cy="${yOf(p.v).toFixed(1)}" r="1.9" fill="${dc}" ${isGlow ? 'opacity="0.95"' : 'opacity="0.9"'}/>`;
        }).join("");
    } else {
        const baseY = zeroLine ? yOf(0) : T + ph, coords = series.map((p) => [xOf(p.t), yOf(p.v)]);
        const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(" ");
        const strokePaint = cEnd ? `url(#${id}_s)` : cLine;
        let areaHtml = "";
        const defs = [];
        if (isSoftArea) {
            const op = style === "editorial" ? "0.22" : "0.58";
            defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="${cEnd ? "1" : "0"}" y2="1"><stop offset="0%" stop-color="${cLine}" stop-opacity="${op}"/><stop offset="100%" stop-color="${cEnd || cLine}" stop-opacity="0.02"/></linearGradient>`);
            areaHtml = `<path d="${linePath} L${coords[coords.length - 1][0].toFixed(1)},${baseY.toFixed(1)} L${coords[0][0].toFixed(1)},${baseY.toFixed(1)} Z" fill="url(#${id})"/>`;
        }
        if (cEnd) defs.push(`<linearGradient id="${id}_s" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${cLine}"/><stop offset="100%" stop-color="${cEnd}"/></linearGradient>`);
        bodySvg = `${defs.length ? `<defs>${defs.join("")}</defs>` : ""}${areaHtml}<path d="${linePath}" fill="none" stroke="${strokePaint}" stroke-width="${isGlow ? 2.3 : 2}" ${glowCss}/>`;
    }
    return {
        html: `<div class="chart-wrap"><div class="chart-tip"></div><svg class="zsvg" viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block; touch-action:pan-y;">${gridHtml}${bodySvg}${avgLine}${xTicks}<line class="cline" x1="0" y1="${T}" x2="0" y2="${T + ph}" stroke="currentColor" stroke-opacity="0.45" stroke-width="1" style="display:none;"/></svg></div>`,
        bind(container) {
            const svg = container.querySelector(".zsvg"), tip = container.querySelector(".chart-tip"), cline = container.querySelector(".cline");
            if (!svg) return;
            const onMove = (clientX) => {
                const rect = svg.getBoundingClientRect(), tTarget = Math.max(0, Math.min(maxT, ((((clientX - rect.left) / rect.width) * W - L) / pw) * maxT));
                let best = series[0];
                for (const p of series) if (Math.abs(p.t - tTarget) < Math.abs(best.t - tTarget)) best = p;
                const x = xOf(best.t).toFixed(1);
                cline.setAttribute("x1", x); cline.setAttribute("x2", x); cline.style.display = "block"; tip.style.display = "block";
                tip.textContent = fmtTip ? fmtTip(best) : `${fmtDur(best.t)} • ${fmtY(best.v)}`;
            };
            svg.addEventListener("mousemove", (e) => onMove(e.clientX));
            svg.addEventListener("touchstart", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
            svg.addEventListener("touchmove", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
            svg.addEventListener("mouseleave", () => { cline.style.display = "none"; tip.style.display = "none"; });
        },
    };
}

function drawTrackOnLeaflet(L, map, layerGroup, pts, colorMode, hass, imp = false) {
    layerGroup.clearLayers();
    if (!pts.length) return null;
    const vals = pts.map((p) => (colorMode === "speed" ? p.spd : p.hr)).filter((v) => v != null && v > 0);
    const minV = vals.length ? Math.min(...vals) : 0, maxV = vals.length ? Math.max(...vals) : 1, span = Math.max(0.1, maxV - minV);
    const step = pts.length > 2500 ? 2 : 1, bounds = [];
    for (let i = 0; i < pts.length - step; i += step) {
        const a = pts[i], b = pts[Math.min(i + step, pts.length - 1)];
        bounds.push([a.lat, a.lon]);
        const val = colorMode === "speed" ? a.spd : (a.hr || minV);
        const seg = L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: heatColor((val - minV) / span), weight: 5, opacity: 0.94 });
        seg.bindTooltip(`${fmtDist(a.d / 1000, imp)} • ${fmtSpeed(a.spd, imp)}` + (a.hr ? ` • ${a.hr} bpm` : "") + (a.alt != null ? ` • ${fmtAlt(a.alt, imp)}` : ""), { sticky: true });
        seg.addTo(layerGroup);
    }
    bounds.push([pts[pts.length - 1].lat, pts[pts.length - 1].lon]);
    L.circleMarker([pts[0].lat, pts[0].lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#10b981", fillOpacity: 1 }).bindTooltip(tr(hass, "start")).addTo(layerGroup);
    const last = pts[pts.length - 1];
    L.circleMarker([last.lat, last.lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#ef4444", fillOpacity: 1 }).bindTooltip(tr(hass, "finish")).addTo(layerGroup);

    const unitM = imp ? 1609.34 : 1000;
    const unitLbl = imp ? "mi" : "km";
    const totalUnits = pts[pts.length - 1].d / unitM;
    const uStep = totalUnits > 60 ? 10 : totalUnits > 20 ? 5 : totalUnits > 10 ? 2 : 1;
    let nextMarker = uStep * unitM;
    for (const p of pts) {
        if (p.d >= nextMarker) {
            L.circleMarker([p.lat, p.lon], { radius: 5.5, color: "#111827", weight: 1.5, fillColor: "#ffffff", fillOpacity: 0.92 }).bindTooltip(`${Math.round(nextMarker / unitM)} ${unitLbl}`).addTo(layerGroup);
            nextMarker += uStep * unitM;
        }
    }
    map.fitBounds(bounds, { padding: [24, 24] });
    return { minV, maxV };
}

class WearableSyncWorkoutCard extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_CFG };
        this._style = "cyber";
        this._deviceName = "Wearable Device";
        this._brand = "WearableSync";
        this._allWorkouts = [];
        this._sportFilter = "all";
        this._selectedId = null;
        this._colorMode = "speed";
        this._tileMode = "dark";
        this._lapMode = 1;
        this._expanded = false;
        this._overlayActive = new Set(["pace", "hr", "power", "alt"]);
        this._loaded = false;
        this._map = null;
        this._tileLayer = null;
        this._layerGroup = null;
        this._detail = null;
        this._onExternalSelect = (e) => {
            const tid = e.detail?.trackid;
            const srcAcc = e.detail?.account || "";
            const myAcc = this._config.account || "";
            if (!tid) return;
            if (srcAcc && myAcc && srcAcc !== myAcc) return;
            this._sportFilter = "all";
            const spSel = this.shadowRoot?.getElementById("sportSel");
            if (spSel) spSel.value = "all";
            this._populateWorkoutDropdown(tid, true);
            this.scrollIntoView({ behavior: "smooth", block: "start" });
        };
    }

    connectedCallback() { window.addEventListener("wearablesync-select-workout", this._onExternalSelect); }
    disconnectedCallback() { window.removeEventListener("wearablesync-select-workout", this._onExternalSelect); }
    static getConfigElement() { return document.createElement("wearablesync-workout-card-editor"); }
    static getStubConfig() { return { ...DEFAULT_CFG }; }

    setConfig(config) {
        const prev = this._config || {};
        this._config = { ...DEFAULT_CFG, ...(config || {}) };
        if (this._config.theme_style && STYLE_LABELS[this._config.theme_style]) this._style = this._config.theme_style;
        if (this._config.map_style && TILE_STYLES[this._config.map_style]) this._tileMode = this._config.map_style;
        if (this._config.color_mode) this._colorMode = this._config.color_mode;
        if (prev.sport_filter !== this._config.sport_filter) this._sportFilter = this._config.sport_filter || "all";
        if (prev.default_expanded !== this._config.default_expanded) this._expanded = !!this._config.default_expanded;
        if (this._loaded) {
            if ((prev.account || "") !== (this._config.account || "")) {
                this._loadList();
                return;
            }
            const spSel = this.shadowRoot.getElementById("sportSel");
            if (spSel) spSel.value = this._sportFilter;
            if (prev.sport_filter !== this._config.sport_filter) {
                this._populateWorkoutDropdown(null, true);
            } else if (prev.unit_system !== this._config.unit_system) {
                this._populateWorkoutDropdown(this._selectedId, false);
            }
            this._applyTileLayer();
            if (this._detail) { this._renderAll(); this._drawMap(this._detail); }
        }
    }

    getCardSize() { return 12; }

    set hass(hass) {
        this._hass = hass;
        if (!this._loaded) {
            this._loaded = true;
            this._style = this._config.theme_style || "cyber";
            this._sportFilter = this._config.sport_filter || "all";
            this._expanded = !!this._config.default_expanded;
            this._renderShell();
            this._loadList();
        }
    }

    _overlayMeta() {
        const h = this._hass;
        const imp = isImperial(h, this._config.unit_system);
        return [
            { key: "pace", label: tr(h, "pace_col"), color: "#0ea5e9", invert: true, dots: false, fmt: (v) => fmtPaceVal(v, imp) },
            { key: "hr", label: tr(h, "hr_col"), color: "#ef4444", invert: false, dots: false, fmt: (v) => `${Math.round(v)} bpm` },
            { key: "power", label: tr(h, "power_w"), color: "#f97316", invert: false, dots: false, fmt: (v) => `${Math.round(v)} W` },
            { key: "alt", label: tr(h, "alt_m"), color: "#eab308", invert: false, dots: false, fmt: (v) => fmtAlt(v, imp) },
            { key: "cadence", label: tr(h, "cadence_spm"), color: "#06b6d4", dots: true, fixedMin: 0, fixedMax: 220, dotColorFn: (v) => (v < 140 ? "#ef4444" : v < 160 ? "#f59e0b" : v < 175 ? "#10b981" : "#22d3ee"), fmt: (v) => `${Math.round(v)} spm` },
            { key: "stride", label: imp ? tr(h, "stride_in") : tr(h, "stride_cm"), color: "#10b981", dots: true, fixedMin: 0, fixedMax: 200, dotColorFn: (v) => (v < 65 ? "#ef4444" : v < 83 ? "#f59e0b" : v < 100 ? "#10b981" : "#22d3ee"), fmt: (v) => fmtStride(v, imp) },
            { key: "performance", label: tr(h, "rt_perf"), color: "#8b5cf6", invert: false, dots: false, fmt: (v) => `${v > 0 ? "+" : ""}${v}%` },
        ];
    }

    _renderShell() {
        const h = this._hass;
        this.shadowRoot.innerHTML = `
      <style>${typeof LEAFLET_CSS !== "undefined" ? LEAFLET_CSS : ""}</style>
      <style>
        ${SHARED_CARD_THEME_CSS}
        .top { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; margin-bottom: 12px; }
        select, button { background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 6px 9px; font-size: 12px; cursor: pointer; }
        #sportSel { flex: 0 1 150px; }
        #sel { flex: 1 1 200px; min-width: 0; }
        button.active { border-color: var(--primary-color); color: var(--primary-color); font-weight: 600; }
        .hero { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }
        .hero-big { font-size: 32px; font-weight: 700; line-height: 1; }
        .hero-unit { font-size: 14px; color: var(--secondary-text-color); margin-left: 4px; }
        .hero-sub { font-size: 12px; color: var(--secondary-text-color); }
        .cy-speed-bar { height: 4px; border-radius: 99px; background: linear-gradient(90deg, #10b981, #eab308, #ef4444); margin: 4px 0 12px; box-shadow: 0 0 8px rgba(34,211,238,0.35); }
        .cy-speed-lbls { display: flex; justify-content: space-between; font-size: 10px; color: #94a3b8; }
        #map-wrap { position: relative; margin-bottom: 12px; }
        #map { height: 340px; width: 100%; border-radius: 12px; background: #1e293b; }
        #map.dark-tiles .leaflet-tile-pane { filter: invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%); }
        .map-fs-btn { position: absolute; top: 10px; right: 10px; z-index: 500; background: rgba(15,23,42,0.85); color: #fff; border: 1px solid rgba(255,255,255,0.25); border-radius: 8px; padding: 5px 10px; font-size: 12px; }
        .legend { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: var(--secondary-text-color); margin-top: 5px; }
        .grad { height: 6px; flex: 1; margin: 0 8px; border-radius: 4px; background: linear-gradient(90deg, rgb(16,185,129), rgb(245,158,11), rgb(239,68,68)); }
        .empty { height: 90px; display: flex; align-items: center; justify-content: center; color: var(--secondary-text-color); background: var(--secondary-background-color); border-radius: 12px; margin-bottom: 12px; }
        ha-card.style-cyber .empty { background: linear-gradient(170deg, rgba(15,23,42,0.92), rgba(10,18,34,0.96)); border: 1px solid rgba(56,189,248,0.28); color: #94a3b8; }
        ha-card.style-tech .empty { background: rgba(2,6,23,0.65); border: 1px solid rgba(56,189,248,0.28); border-radius: 4px; color: #94a3b8; }
        ha-card.style-futuristic .empty { background: rgba(255,255,255,0.05); border: 1px solid rgba(148,163,184,0.22); color: #cbd5e1; }
        .expand-btn { width: 100%; border: none; background: transparent; color: var(--secondary-text-color); padding: 6px; font-size: 13px; font-weight: 600; cursor: pointer; margin: 6px 0 10px; }
        .sec { background: var(--secondary-background-color); border-radius: 12px; padding: 12px; }
        .sec-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; }
        .sec-title { font-size: 13px; font-weight: 700; letter-spacing: 0.4px; text-transform: uppercase; }
        .kpi-pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(80px, 1fr)); gap: 8px; text-align: center; margin-bottom: 8px; }
        .kpi-val { font-size: 20px; font-weight: 700; }
        .kpi-lbl { font-size: 11px; color: var(--secondary-text-color); }
        .seg-btn { padding: 3px 9px; font-size: 12px; border-radius: 999px; }
        .te-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .lap-row { display: grid; grid-template-columns: 38px 66px 1fr 38px 72px; align-items: center; gap: 8px; padding: 4px 0; font-size: 12px; border-bottom: 1px solid rgba(148,163,184,0.12); }
        .lap-bar-bg { height: 9px; border-radius: 99px; background: rgba(148,163,184,0.15); overflow: hidden; }
        .lap-bar-fill { height: 100%; border-radius: 99px; }
        .set-tbl { width: 100%; border-collapse: collapse; font-size: 12px; }
        .set-tbl th, .set-tbl td { padding: 5px 6px; border-bottom: 1px solid rgba(148,163,184,0.14); text-align: left; }
        .zone-row { margin-bottom: 9px; }
        .zone-top { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 3px; }
        .zone-range { font-size: 11px; color: var(--secondary-text-color); }
        .zone-bar-bg { height: 8px; border-radius: 99px; background: rgba(148,163,184,0.15); overflow: hidden; }
        .zone-bar-fill { height: 100%; border-radius: 99px; }
        .chart-wrap { position: relative; }
        .chart-tip { position: absolute; top: 4px; right: 6px; max-width: calc(100% - 12px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; background: rgba(15,23,42,0.9); color: #fff; padding: 4px 9px; border-radius: 6px; pointer-events: none; display: none; }
        ha-card.style-editorial .chart-tip { background: rgba(255,255,255,0.96); color: #2b2925; border: 1px solid #dfd8ca; }
        .slope-wrap { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; justify-content: center; }
        .slope-legend { flex: 1 1 170px; font-size: 13px; }
        .slope-item { display: flex; justify-content: space-between; margin-bottom: 8px; align-items: center; }
        .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; }
        .cards-flow { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 12px; }
        .g-zepp { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; text-align: center; }
        .p-zepp { background: var(--secondary-background-color); border-radius: 10px; padding: 9px 7px; }
        .p-zepp .v { font-size: 16px; font-weight: 700; }
        .p-zepp .l { font-size: 11px; color: var(--secondary-text-color); margin-top: 2px; }
        .g-mush { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
        .p-mush { display: flex; align-items: center; gap: 9px; background: var(--secondary-background-color); border-radius: 18px; padding: 9px 11px; }
        .m-ico { width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0; }
        .p-mush .v { font-size: 15px; font-weight: 700; line-height: 1.1; }
        .p-mush .l { font-size: 11px; color: var(--secondary-text-color); }
        .g-tech { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 7px; }
        .p-tech { background: rgba(2,6,23,0.65); border: 1px solid rgba(56,189,248,0.28); border-left: 3px solid #38bdf8; border-radius: 4px; padding: 8px 10px; }
        .p-tech .th { display: flex; justify-content: space-between; font-size: 9px; color: #94a3b8; letter-spacing: 0.5px; }
        .p-tech .v { font-size: 17px; font-weight: 700; margin: 3px 0; color: #f8fafc; }
        .p-tech .tb { height: 3px; background: rgba(148,163,184,0.2); }
        .p-tech .tb div { height: 100%; }
        .g-fut { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
        .p-fut { display: flex; align-items: center; gap: 9px; background: rgba(255,255,255,0.05); border: 1px solid rgba(148,163,184,0.22); border-radius: 16px; padding: 9px 10px; }
        .p-fut .v { font-size: 16px; font-weight: 700; color: #f8fafc; }
        .p-fut .l { font-size: 10px; color: #cbd5e1; text-transform: uppercase; }
        .g-cyber { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 8px; }
        .p-cyber { background: linear-gradient(170deg, rgba(15,23,42,0.92), rgba(10,18,34,0.96)); border: 1px solid; border-radius: 13px; padding: 9px 10px; display: flex; flex-direction: column; gap: 4px; }
        .p-cyber .ct { display: flex; justify-content: space-between; font-size: 11px; color: #cbd5e1; }
        .p-cyber .v { font-size: 19px; font-weight: 800; color: #f8fafc; }
        @media (max-width: 520px) {
        #sportSel, #sel { flex: 1 1 100%; }
        .top button { flex: 1 1 auto; text-align: center; padding: 6px 8px; font-size: 11px; }
        #map { height: 250px; }
        .lap-row { grid-template-columns: 30px 58px 1fr 32px 58px; gap: 5px; font-size: 11px; }
        .te-grid { gap: 6px; }
        }
      </style>
      <ha-card id="cardRoot">
        <div class="top">
          <select id="sportSel"></select>
          <select id="sel"></select>
          <span id="stWrap"></span>
          <button id="modeBtn">${this._colorMode === "speed" ? tr(h, "color_speed") : tr(h, "color_hr")}</button>
          <button id="tileBtn">${tr(h, "map_lbl")}: ${tr(h, TILE_STYLES[this._tileMode].key)}</button>
          <button id="ovBtn">${tr(h, "compare")} ⤢</button>
          <button id="gpxBtn">GPX</button>
          <button id="wRefBtn" title="${tr(h, "refresh")}">↻</button>
        </div>
        <div id="heroWrap"></div>
        <div id="map-wrap">
          <div id="map"></div>
          <button class="map-fs-btn" id="openMapFsBtn">⤢ ${tr(h, "expand")}</button>
          <div id="no-gps" class="empty" style="display:none;">${tr(h, "indoor_no_gps")}</div>
          <div class="legend" id="legend"><span id="leg-min">${tr(h, "slow")}</span><div class="grad"></div><span id="leg-max">${tr(h, "fast")}</span></div>
        </div>
        <div id="main6">${renderSkeletonHtml(3)}</div>
        <button class="expand-btn" id="expBtn">${tr(h, "details_show")}</button>
        <div id="extra" style="display:none; margin-bottom:12px;"></div>
        <div class="cards-flow" id="charts-flow"></div>
      </ha-card>`;

        const r = this.shadowRoot;
        r.getElementById("sportSel").addEventListener("change", (e) => { this._sportFilter = e.target.value; this._populateWorkoutDropdown(null, true); });
        r.getElementById("sel").addEventListener("change", (e) => { this._selectedId = e.target.value; this._loadDetail(this._selectedId); });
        r.getElementById("modeBtn").addEventListener("click", () => {
            this._colorMode = this._colorMode === "speed" ? "hr" : "speed";
            r.getElementById("modeBtn").textContent = this._colorMode === "speed" ? tr(this._hass, "color_speed") : tr(this._hass, "color_hr");
            if (this._detail) this._drawMap(this._detail);
        });
        r.getElementById("tileBtn").addEventListener("click", () => {
            const order = ["dark", "light", "sat"];
            this._tileMode = order[(order.indexOf(this._tileMode) + 1) % order.length];
            r.getElementById("tileBtn").textContent = `${tr(this._hass, "map_lbl")}: ${tr(this._hass, TILE_STYLES[this._tileMode].key)}`;
            this._applyTileLayer();
        });
        r.getElementById("openMapFsBtn").addEventListener("click", () => this._openMapModal());
        r.getElementById("ovBtn").addEventListener("click", () => this._openOverlayCharts());
        r.getElementById("gpxBtn").addEventListener("click", () => { if (this._selectedId) this._downloadGpx(this._selectedId); });
        r.getElementById("wRefBtn")?.addEventListener("click", async (e) => {
            const btn = e.currentTarget;
            if (btn) { btn.disabled = true; btn.textContent = "⌛"; }
            try { await this._hass.callApi("POST", withAccount("wearablesync/refresh", this._config.account)); } catch (err) { }
            await this._loadList();
            if (btn) { btn.disabled = false; btn.textContent = "↻"; }
        });
        r.getElementById("expBtn").addEventListener("click", () => { this._expanded = !this._expanded; this._updateExpandedState(); });
    }

    _updateExpandedState() {
        const extra = this.shadowRoot.getElementById("extra"), btn = this.shadowRoot.getElementById("expBtn");
        if (!extra || !btn) return;
        extra.style.display = this._expanded ? "block" : "none";
        btn.textContent = this._expanded ? tr(this._hass, "details_hide") : tr(this._hass, "details_show");
    }

    _applyTileLayer() {
        if (!this._map || !window.L) return;
        if (this._tileLayer) this._map.removeLayer(this._tileLayer);
        const cfg = TILE_STYLES[this._tileMode];
        this.shadowRoot.getElementById("map").classList.toggle("dark-tiles", !!cfg.invert);
        this._tileLayer = window.L.tileLayer(cfg.url, { attribution: cfg.attr, maxZoom: cfg.maxZoom }).addTo(this._map);
    }

    async _loadList() {
        const acc = this._config.account || "";
        try {
            const [wRes, capsRes] = await Promise.all([
                this._hass.callApi("GET", withAccount("wearablesync/workouts?limit=1000", acc)),
                this._hass.callApi("GET", withAccount("wearablesync/capabilities", acc)),
            ]);
            this._brand = capsRes?.brand || "WearableSync";
            this._deviceName = capsRes?.devices?.wearable_name || this._brand;
            this._allWorkouts = wRes.workouts || [];
            const spSel = this.shadowRoot.getElementById("sportSel"), seenTypes = new Map();
            this._allWorkouts.forEach((w) => {
                const key = String(w.type_id);
                if (!seenTypes.has(key)) seenTypes.set(key, w.sport_name.split(" - ")[0]);
            });
            spSel.innerHTML = `<option value="all">${tr(this._hass, "all_sports")} (${this._allWorkouts.length})</option>`;
            seenTypes.forEach((name, tid) => { const o = document.createElement("option"); o.value = tid; o.textContent = name; spSel.appendChild(o); });
            spSel.value = seenTypes.has(this._sportFilter) ? this._sportFilter : "all";
            this._populateWorkoutDropdown(null, true);
        } catch (e) { console.error("Errore lista WearableSync:", e); showCardError(this.shadowRoot.getElementById("main6"), this._hass, e, () => this._loadList()); }
    }

    _populateWorkoutDropdown(preferId = null, reloadDetail = true) {
        const imp = isImperial(this._hass, this._config.unit_system);
        const filtered = this._sportFilter === "all" ? this._allWorkouts : this._allWorkouts.filter((w) => String(w.type_id) === String(this._sportFilter));
        const sel = this.shadowRoot.getElementById("sel");
        sel.innerHTML = "";
        filtered.forEach((w) => {
            const o = document.createElement("option"); o.value = w.trackid;
            const km = w.distance_km > 0 ? ` • ${fmtDist(w.distance_km, imp)}` : "";
            const sp = getSportVisual(w.type_id, w.sport_name, w.gear_name);
            o.textContent = `${sp.icon} ${w.date_str} — ${trSport(this._hass, w.sport_name)}${km}${w.has_gps ? " [GPS]" : ""}`;
            sel.appendChild(o);
        });
        if (filtered.length) {
            const target = preferId && filtered.some((w) => w.trackid === preferId) ? preferId : filtered[0].trackid;
            this._selectedId = target;
            sel.value = target;
            if (reloadDetail) this._loadDetail(target);
        } else {
            this._detail = null;
            this.shadowRoot.getElementById("heroWrap").innerHTML = "";
            this.shadowRoot.getElementById("charts-flow").innerHTML = "";
            this.shadowRoot.getElementById("main6").innerHTML = `<div class="sec" style="text-align:center;">${tr(this._hass, "no_workouts")}</div>`;
            this.shadowRoot.getElementById("map-wrap").style.display = "none";
            this.shadowRoot.getElementById("expBtn").style.display = "none";
        }
    }

    async _loadDetail(trackid) {
        try {
            this._detail = await this._hass.callApi("GET", withAccount(`wearablesync/workout/${trackid}`, this._config.account));
            this._renderAll();
            await this._drawMap(this._detail);
        } catch (e) { console.error("Errore dettaglio WearableSync:", e); showCardError(this.shadowRoot.getElementById("main6"), this._hass, e, () => this._loadDetail(trackid)); }
    }

    _renderGridByStyle(items, prefix) {
        return renderMetricGrid(items, {
            style: this._style,
            sparkFn: svgSparkline,
            ringFn: svgRing,
            prefix,
        });
    }

    _renderAll() {
        const d = this._detail;
        if (!d) return;
        const cfg = this._config, m = d.metrics || {}, c = d.charts || {}, st = this._style, h = this._hass;
        const imp = isImperial(h, cfg.unit_system);
        const sd = d.strength || null;
        const hasGps = (d.points || []).length > 0;
        const showOv = cfg.show_overview !== false;
        this.shadowRoot.getElementById("heroWrap").style.display = showOv ? "block" : "none";
        this.shadowRoot.getElementById("main6").style.display = showOv ? "block" : "none";

        this.shadowRoot.getElementById("cardRoot").className = `style-${st}`;
        const topEl = this.shadowRoot.querySelector(".top");
        if (topEl) topEl.style.display = cfg.hide_controls ? "none" : "flex";

        const stWrap = this.shadowRoot.getElementById("stWrap");
        if (cfg.show_style_switcher) {
            stWrap.innerHTML = `<select id="stSel">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${st === k ? "selected" : ""}>${l}</option>`).join("")}</select>`;
            stWrap.querySelector("#stSel").addEventListener("change", (e) => { this._style = e.target.value; this._renderAll(); });
        } else stWrap.innerHTML = "";

        this.shadowRoot.getElementById("map-wrap").style.display = cfg.show_map ? "block" : "none";
        this.shadowRoot.getElementById("modeBtn").style.display = cfg.show_map && hasGps ? "inline-block" : "none";
        this.shadowRoot.getElementById("tileBtn").style.display = cfg.show_map && hasGps ? "inline-block" : "none";
        this.shadowRoot.getElementById("gpxBtn").style.display = hasGps ? "inline-block" : "none";

        const devKind = cfg.device_icon && cfg.device_icon !== "auto" ? cfg.device_icon : inferDeviceKind(this._deviceName);
        const gearIco = isBikeWorkout(d.type_id, d.gear_name) ? "🚲" : "👟";
        const sp = getSportVisual(d.type_id, d.sport_name, d.gear_name);
        const sName = escHtml(trSport(h, d.sport_name));
        const mainVal = m.distance_km > 0 ? (imp ? (m.distance_km * 0.621371).toFixed(2) : m.distance_km.toFixed(2)) : (sd && sd.total_sets > 0 ? String(sd.total_sets) : fmtDur(m.duration_s));
        const mainUnit = m.distance_km > 0 ? (imp ? "mi" : "km") : (sd && sd.total_sets > 0 ? tr(h, "sets_lbl").toLowerCase() : "");

        const heroWrap = this.shadowRoot.getElementById("heroWrap");
        if (st === "cyber" || st === "editorial") {
            const pctLoad = Math.min(100, Math.round(((m.te_aerobic || 3) / 5) * 100));
            heroWrap.innerHTML = `
     <div class="hero">
       <div style="display:flex; align-items:center; gap:9px;">
         ${renderDeviceSvg(devKind, 38, st === "cyber")}
         <div><div style="font-size:14px; font-weight:700; color:var(--primary-text-color);">${sp.icon} ${sName}</div><div class="hero-sub">${escHtml(d.date_str)} • ${escHtml(this._deviceName)}${d.gear_name ? ` • ${gearIco} ${escHtml(d.gear_name)}` : ""}</div></div>
       </div>
       ${cyberHeroArc(pctLoad, `${mainVal} ${mainUnit}`.trim(), tr(h, "session"), "#22d3ee", st)}
     </div>
     ${cfg.show_map && hasGps ? `<div class="cy-speed-lbls"><span>${tr(h, "slow")}</span><span>${tr(h, "fast")}</span></div><div class="cy-speed-bar"></div>` : ""}`;
        } else {
            heroWrap.innerHTML = `
     <div class="hero">
       <div class="hero-sub" style="display:flex; align-items:center; gap:7px;">${renderDeviceSvg(devKind, 26, st === "futuristic")}<span>${sp.icon} ${escHtml(d.date_str)} • ${sName} (${escHtml(this._deviceName)})${d.gear_name ? ` • ${gearIco} ${escHtml(d.gear_name)}` : ""}</span></div>
       <div><span class="hero-big">${mainVal}</span><span class="hero-unit">${mainUnit}</span></div>
     </div>`;
        }

        const sampleArr = (arr) => { const step = Math.max(1, Math.floor(arr.length / 26)); return arr.filter((_, i) => i % step === 0); };
        const pacePts = (c.pace || []).map((p) => p.v ? Math.round(60000 / p.v) : 0).filter((v) => v > 0);
        const hrPts = (c.hr || []).map((p) => p.v), cadPts = (c.cadence || []).map((p) => p.v), pwrPts = (c.power || []).map((p) => p.v), altPts = (c.alt || []).map((p) => p.v);

        const p6 = sd && !hasGps ? [
            { v: fmtDur(m.duration_s), l: tr(h, "duration"), col: "#10b981", ico: "⏱️", pct: 80, spark: null },
            { v: sd.total_sets || "-", l: tr(h, "sets_lbl"), col: "#22d3ee", ico: "🏋️", pct: 80, spark: null },
            { v: sd.total_reps || "-", l: tr(h, "reps_lbl"), col: "#38bdf8", ico: "🔁", pct: 75, spark: null },
            { v: sd.total_volume_kg > 0 ? fmtWeight(sd.total_volume_kg, imp) : fmtDur(sd.rest_s), l: sd.total_volume_kg > 0 ? tr(h, "volume_lbl") : tr(h, "rest_lbl"), col: "#a855f7", ico: "⚖️", pct: 70, spark: null },
            { v: m.avg_hr ? `${m.avg_hr} bpm` : "-", l: tr(h, "avg_hr"), col: "#ef4444", ico: "❤️", pct: Math.min(100, Math.round(((m.avg_hr || 0) / 190) * 100)), spark: sampleArr(hrPts) },
            { v: m.calories ? `${m.calories} kcal` : (m.exercise_load || "-"), l: m.calories ? tr(h, "calories") : tr(h, "load"), col: "#f59e0b", ico: "🔥", pct: 70, spark: null },
        ] : [
            { v: fmtDur(m.duration_s), l: tr(h, "duration"), col: "#10b981", ico: "⏱️", pct: 80, spark: null },
            { v: (m.avg_pace ? fmtPaceVal(m.avg_pace * 1000, imp) : null) || (m.avg_power ? `${m.avg_power} W` : "-"), l: tr(h, "avg_pace"), col: "#38bdf8", ico: "👟", pct: 75, spark: sampleArr(pacePts) },
            { v: m.avg_hr ? `${m.avg_hr} bpm` : "-", l: tr(h, "avg_hr"), col: "#ef4444", ico: "❤️", pct: Math.min(100, Math.round(((m.avg_hr || 0) / 190) * 100)), spark: sampleArr(hrPts) },
            { v: m.calories ? `${m.calories} kcal` : "-", l: tr(h, "calories"), col: "#f59e0b", ico: "🔥", pct: Math.min(100, Math.round(((m.calories || 0) / 700) * 100)), spark: null },
            { v: m.avg_cadence ? `${m.avg_cadence} spm` : (m.max_hr ? `${m.max_hr} bpm` : "-"), l: m.avg_cadence ? tr(h, "avg_cadence") : tr(h, "max_hr"), col: "#22c55e", ico: "👣", pct: m.avg_cadence ? Math.min(100, Math.round((m.avg_cadence / 200) * 100)) : 80, spark: sampleArr(cadPts) },
            { v: m.exercise_load || "-", l: tr(h, "load"), col: "#8b5cf6", ico: "⚡", pct: Math.min(100, Math.round(((m.exercise_load || 0) / 250) * 100)), spark: null },
        ];
        this.shadowRoot.getElementById("main6").innerHTML = this._renderGridByStyle(p6, "m6");

        const extraList = [
            { v: m.best_pace ? fmtPaceVal(m.best_pace * 1000, imp) : null, l: tr(h, "best_pace"), col: "#22d3ee", ico: "⚡", pct: 90, spark: null },
            { v: m.max_cadence ? `${m.max_cadence} spm` : null, l: tr(h, "max_cadence"), col: "#06b6d4", ico: "👣", pct: 85, spark: null },
            { v: m.stride_cm ? fmtStride(m.stride_cm, imp) : null, l: tr(h, "avg_stride"), col: "#10b981", ico: "📏", pct: 70, spark: null },
            { v: m.max_stride_cm ? fmtStride(m.max_stride_cm, imp) : null, l: tr(h, "max_stride"), col: "#34d399", ico: "📏", pct: 85, spark: null },
            { v: m.steps ? m.steps.toLocaleString() : null, l: tr(h, "steps"), col: "#38bdf8", ico: "👟", pct: 75, spark: null },
            { v: m.max_hr ? `${m.max_hr} bpm` : null, l: tr(h, "max_hr"), col: "#ef4444", ico: "💓", pct: Math.min(100, Math.round(((m.max_hr || 0) / 195) * 100)), spark: null },
            { v: m.avg_power ? `${m.avg_power} W` : null, l: tr(h, "avg_power"), col: "#f97316", ico: "⚡", pct: 70, spark: sampleArr(pwrPts) },
            { v: m.max_power ? `${m.max_power} W` : null, l: tr(h, "max_power"), col: "#fb923c", ico: "🔋", pct: 90, spark: null },
            { v: m.vo2_max, l: tr(h, "vo2_max"), col: "#22d3ee", ico: "🫁", pct: Math.min(100, (m.vo2_max || 0) * 1.5), spark: null },
            { v: m.te_aerobic != null ? m.te_aerobic.toFixed(1) : null, l: tr(h, "te_aer"), col: "#10b981", ico: "🟢", pct: (m.te_aerobic || 0) * 20, spark: null },
            { v: m.te_anaerobic != null ? m.te_anaerobic.toFixed(1) : null, l: tr(h, "te_ana"), col: "#38bdf8", ico: "🔵", pct: (m.te_anaerobic || 0) * 20, spark: null },
            { v: m.ascend_m != null ? `+${fmtAlt(m.ascend_m, imp)}` : null, l: tr(h, "elev_plus"), col: "#eab308", ico: "⛰️", pct: 65, spark: sampleArr(altPts) },
            { v: m.descend_m != null ? `-${fmtAlt(m.descend_m, imp)}` : null, l: tr(h, "elev_minus"), col: "#f59e0b", ico: "📉", pct: 65, spark: null },
            { v: m.max_alt != null ? fmtAlt(m.max_alt, imp) : null, l: tr(h, "alt_max"), col: "#eab308", ico: "🏔️", pct: 80, spark: null },
            { v: m.min_alt != null ? fmtAlt(m.min_alt, imp) : null, l: tr(h, "alt_min"), col: "#94a3b8", ico: "🏞️", pct: 40, spark: null },
            { v: m.avg_alt != null ? fmtAlt(m.avg_alt, imp) : null, l: tr(h, "alt_avg"), col: "#cbd5e1", ico: "〰️", pct: 60, spark: null },
        ].filter((x) => x.v !== null && x.v !== undefined);

        const extraEl = this.shadowRoot.getElementById("extra"), expBtn = this.shadowRoot.getElementById("expBtn");
        if (showOv && extraList.length) { expBtn.style.display = "block"; extraEl.innerHTML = this._renderGridByStyle(extraList, "ex"); this._updateExpandedState(); }
        else { expBtn.style.display = "none"; extraEl.style.display = "none"; }

        const flow = this.shadowRoot.getElementById("charts-flow");
        flow.innerHTML = "";
        const addSec = (html, afterFn) => {
            const div = document.createElement("div"); div.className = "sec"; div.innerHTML = html;
            flow.appendChild(div);
            if (afterFn) afterFn(div);
            div.querySelectorAll(".chart-fs-trigger").forEach((b) => b.addEventListener("click", () => this._openOverlayCharts(b.getAttribute("data-focus"))));
        };
        const fsBtn = (key) => `<button class="seg-btn chart-fs-trigger" data-focus="${key}">⤢</button>`;
        const isGlow = st === "cyber" || st === "futuristic";

        if (cfg.show_pace && c.pace?.length) {
            const ch = buildAreaSvg({
                id: "g_pace", series: c.pace, color: st === "cyber" ? "#22d3ee" : "#0ea5e9", colorEnd: st === "cyber" ? "#a855f7" : null,
                avgRef: m.avg_pace ? m.avg_pace * 1000 : null, invertY: true, style: st,
                fmtY: (v) => fmtPaceVal(v, imp).replace(/\/(km|mi)$/, ""),
                fmtTip: (p) => `${fmtDur(p.t)} • ${fmtPaceVal(p.v, imp)}`
            });
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "pace_km")} (${imp ? "/mi" : "/km"})</span>${fsBtn("pace")}</div><div class="kpi-pair"><div><div class="kpi-val">${m.avg_pace ? fmtPaceVal(m.avg_pace * 1000, imp) : "-"}</div><div class="kpi-lbl">${tr(h, "avg_lbl")}</div></div><div><div class="kpi-val">${m.best_pace ? fmtPaceVal(m.best_pace * 1000, imp) : "-"}</div><div class="kpi-lbl">${tr(h, "opt_lbl")}</div></div></div>${ch.html}`, (el) => ch.bind(el));
        }
        if (cfg.show_hr && c.hr?.length) {
            const ch = buildAreaSvg({ id: "g_hr", series: c.hr, color: "#ef4444", avgRef: m.avg_hr, style: st, fmtY: (v) => `${Math.round(v)}`, fmtTip: (p) => `${fmtDur(p.t)} • ${p.v} bpm` });
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "hr_bpm")}</span>${fsBtn("hr")}</div><div class="kpi-pair"><div><div class="kpi-val">${m.avg_hr || "-"}</div><div class="kpi-lbl">${tr(h, "avg_lbl")}</div></div><div><div class="kpi-val">${m.max_hr || "-"}</div><div class="kpi-lbl">${tr(h, "max_lbl")}</div></div></div>${ch.html}`, (el) => ch.bind(el));
        }
        if (cfg.show_zones && d.zones?.length) {
            const zHtml = d.zones.map((z) => {
                const range = z.min_hr > 0 ? `${z.min_hr}-${z.max_hr} bpm` : (z.max_hr > 0 ? `< ${z.max_hr} bpm` : ""), glowBar = isGlow ? `box-shadow:0 0 8px ${z.color}88;` : "";
                return `<div class="zone-row"><div class="zone-top"><div><strong>${escHtml(trZone(h, z.zone))}</strong> <span class="zone-range">${range}</span></div><div><strong>${z.pct}%</strong> <span class="zone-range">${escHtml(z.time_str)}</span></div></div><div class="zone-bar-bg"><div class="zone-bar-fill" style="width:${Math.max(2, z.pct)}%; background:${z.color}; ${glowBar}"></div></div></div>`;
            }).join("");
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "hr_zones")}</span></div>${zHtml}`);
        }
        if (cfg.show_power && c.power?.length) {
            const ch = buildAreaSvg({ id: "g_pwr", series: c.power, color: "#f97316", avgRef: m.avg_power, style: st, fmtY: (v) => `${Math.round(v)}`, fmtTip: (p) => `${fmtDur(p.t)} • ${Math.round(p.v)} W` });
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "power_w")}</span>${fsBtn("power")}</div><div class="kpi-pair"><div><div class="kpi-val">${m.avg_power || "-"}</div><div class="kpi-lbl">${tr(h, "avg_lbl")}</div></div><div><div class="kpi-val">${m.max_power || "-"}</div><div class="kpi-lbl">${tr(h, "max_lbl")}</div></div></div>${ch.html}`, (el) => ch.bind(el));
        }
        if (cfg.show_altitude && c.alt?.length) {
            const ch = buildAreaSvg({
                id: "g_alt", series: c.alt, color: "#eab308", avgRef: m.avg_alt, style: st,
                fmtY: (v) => `${imp ? Math.round(v * 3.28084) : Math.round(v)}`,
                fmtTip: (p) => `${fmtDur(p.t)} • ${fmtAlt(p.v, imp)}`
            });
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "alt_m")} (${imp ? "ft" : "m"})</span>${fsBtn("alt")}</div><div class="kpi-pair"><div><div class="kpi-val">${fmtAlt(m.avg_alt, imp)}</div><div class="kpi-lbl">${tr(h, "avg_lbl")}</div></div><div><div class="kpi-val">${fmtAlt(m.ascend_m, imp)}</div><div class="kpi-lbl">${tr(h, "elev_plus")}</div></div><div><div class="kpi-val">${fmtAlt(m.min_alt, imp)}</div><div class="kpi-lbl">${tr(h, "min_lbl")}</div></div><div><div class="kpi-val">${fmtAlt(m.max_alt, imp)}</div><div class="kpi-lbl">${tr(h, "max_lbl")}</div></div></div>${ch.html}`, (el) => ch.bind(el));
        }
        if (cfg.show_slope && d.slope_dist) {
            const sdist = d.slope_dist, circ = 2 * Math.PI * 40, uLen = (sdist.uphill_pct / 100) * circ, fLen = (sdist.flat_pct / 100) * circ, dLen = Math.max(0, circ - uLen - fLen);
            const glowAttr = isGlow ? 'style="filter:drop-shadow(0 0 8px rgba(56,189,248,0.55));"' : "";
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "slope_dist")}</span></div>
        <div class="slope-wrap"><svg width="110" height="110" viewBox="0 0 110 110" ${glowAttr}><circle cx="55" cy="55" r="40" fill="none" stroke="#ef4444" stroke-width="12" stroke-dasharray="${uLen} ${circ}" transform="rotate(-90 55 55)"/><circle cx="55" cy="55" r="40" fill="none" stroke="#f59e0b" stroke-width="12" stroke-dasharray="${fLen} ${circ}" stroke-dashoffset="${-uLen}" transform="rotate(-90 55 55)"/><circle cx="55" cy="55" r="40" fill="none" stroke="#0ea5e9" stroke-width="12" stroke-dasharray="${dLen} ${circ}" stroke-dashoffset="${-(uLen + fLen)}" transform="rotate(-90 55 55)"/></svg>
        <div class="slope-legend"><div class="slope-item"><span><i class="dot" style="background:#ef4444"></i>${tr(h, "uphill")}</span><span>${escHtml(sdist.uphill_str)} • <strong>${sdist.uphill_pct}%</strong></span></div><div class="slope-item"><span><i class="dot" style="background:#f59e0b"></i>${tr(h, "flat")}</span><span>${escHtml(sdist.flat_str)} • <strong>${sdist.flat_pct}%</strong></span></div><div class="slope-item"><span><i class="dot" style="background:#0ea5e9"></i>${tr(h, "downhill")}</span><span>${escHtml(sdist.downhill_str)} • <strong>${sdist.downhill_pct}%</strong></span></div></div></div>`);
        }
        const cadColor = (v) => (v < 140 ? "#ef4444" : v < 160 ? "#f59e0b" : v < 175 ? "#10b981" : "#22d3ee");
        const strColor = (v) => (v < 65 ? "#ef4444" : v < 83 ? "#f59e0b" : v < 100 ? "#10b981" : "#22d3ee");

        if (cfg.show_cadence && c.cadence?.length) {
            const cadMax = Math.max(220, ...c.cadence.map((p) => Math.ceil(p.v / 10) * 10));
            const ch = buildAreaSvg({ id: "g_cad", series: c.cadence, color: "#06b6d4", avgRef: m.avg_cadence, dotsOnly: true, fixedMin: 0, fixedMax: cadMax, dotColorFn: cadColor, style: st, fmtY: (v) => `${Math.round(v)}`, fmtTip: (p) => `${fmtDur(p.t)} • ${p.v} spm` });
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "cadence_spm")}</span>${fsBtn("cadence")}</div><div class="kpi-pair"><div><div class="kpi-val">${m.avg_cadence || "-"}</div><div class="kpi-lbl">${tr(h, "avg_lbl")}</div></div><div><div class="kpi-val">${m.max_cadence || "-"}</div><div class="kpi-lbl">${tr(h, "max_lbl")}</div></div></div>${ch.html}`, (el) => ch.bind(el));
        }
        if (cfg.show_stride && c.stride?.length) {
            const strMax = Math.max(200, ...c.stride.map((p) => Math.ceil(p.v / 10) * 10));
            const ch = buildAreaSvg({
                id: "g_str", series: c.stride, color: "#10b981", avgRef: m.stride_cm, dotsOnly: true, fixedMin: 0, fixedMax: strMax, dotColorFn: strColor, style: st,
                fmtY: (v) => imp ? (v / 2.54).toFixed(1) : String(Math.round(v)),
                fmtTip: (p) => `${fmtDur(p.t)} • ${fmtStride(p.v, imp)}`
            });
            addSec(`<div class="sec-head"><span class="sec-title">${imp ? tr(h, "stride_in") : tr(h, "stride_cm")}</span>${fsBtn("stride")}</div><div class="kpi-pair"><div><div class="kpi-val">${fmtStride(m.stride_cm, imp)}</div><div class="kpi-lbl">${tr(h, "avg_lbl")}</div></div><div><div class="kpi-val">${fmtStride(m.max_stride_cm, imp)}</div><div class="kpi-lbl">${tr(h, "max_lbl")}</div></div></div>${ch.html}`, (el) => ch.bind(el));
        }
        if (cfg.show_performance && c.performance?.length) {
            const vals = c.performance.map((p) => p.v);
            const ch = buildAreaSvg({ id: "g_perf", series: c.performance, color: "#8b5cf6", zeroLine: true, style: st, fmtY: (v) => `${v > 0 ? "+" : ""}${Math.round(v)}`, fmtTip: (p) => `${fmtDur(p.t)} • ${p.v}%` });
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "rt_perf")}</span>${fsBtn("performance")}</div><div class="kpi-pair"><div><div class="kpi-val">${Math.max(...vals)}</div><div class="kpi-lbl">${tr(h, "max_lbl")}</div></div><div><div class="kpi-val">${Math.min(...vals)}</div><div class="kpi-lbl">${tr(h, "min_lbl")}</div></div></div>${ch.html}`, (el) => ch.bind(el));
        }
        if (cfg.show_te && (m.te_aerobic != null || m.te_anaerobic != null)) {
            addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "te_title")}</span></div><div class="te-grid">${renderTeGauge(h, tr(h, "te_aer_s"), m.te_aerobic, st)}${renderTeGauge(h, tr(h, "te_ana_s"), m.te_anaerobic, st)}</div>`);
        }
        if (cfg.show_strength && sd) {
            if (sd.muscles) {
                addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "muscles_used")}</span></div>${renderMuscleBodySvg(h, sd.muscles, st)}`);
            }
            if (sd.scores) {
                addSec(`<div class="sec-head"><span class="sec-title">${tr(h, "movement_eval")}</span><button class="seg-btn" id="rad-fs-btn">⤢</button></div>${renderStrengthRadarSvg(h, sd.scores, st, false)}`, (el) => {
                    el.querySelector("#rad-fs-btn")?.addEventListener("click", () => this._openRadarModal(sd.scores));
                });
            }
            if (sd.sets?.length) {
                const rowsHtml = sd.sets.map((s) => {
                    const exName = s.action_id === 0 ? tr(h, "free_set") : (s.exercise ?? "");
                    const wt = s.weight_kg != null ? fmtWeight(s.weight_kg, imp) : "-";
                    return `<tr><td>${escHtml(s.set)}</td><td>${escHtml(exName)}</td><td><strong>${escHtml(s.reps)}</strong></td><td>${wt}</td><td>${s.avg_hr || "-"}</td><td>${s.duration_s != null ? fmtDur(s.duration_s) : "-"}</td></tr>`;
                }).join("");
                addSec(`
               <div class="sec-head"><span class="sec-title">${tr(h, "set_details")} (${sd.sets.length})</span><span style="font-size:11px; color:var(--secondary-text-color);">${sd.total_volume_kg > 0 ? `${tr(h, "volume_lbl")}: <strong>${fmtWeight(sd.total_volume_kg, imp)}</strong>` : ""}</span></div>
               <div style="max-height:300px; overflow-y:auto;"><table class="set-tbl"><tr><th>#</th><th>${tr(h, "exercise_col")}</th><th>${tr(h, "reps_lbl")}</th><th>${tr(h, "weight_lbl_s")}</th><th>${tr(h, "hr_col")}</th><th>${tr(h, "time_col")}</th></tr>${rowsHtml}</table></div>`);
            }
        }
        const hasStrengthSets = !!(sd && sd.sets && sd.sets.length);
        if (!hasStrengthSets && (cfg.show_strength || cfg.show_laps) && d.intervals?.length) {
            const workCol = themeColor("#10b981", st);
            const restCol = themeColor("#f59e0b", st);
            const workS = d.intervals.filter((x) => x.phase !== "rest").reduce((a, b) => a + (Number(b.duration_s) || 0), 0);
            const restS = d.intervals.filter((x) => x.phase === "rest").reduce((a, b) => a + (Number(b.duration_s) || 0), 0);
            const sumTxt = `${tr(h, "tpl_work")}: ${fmtDur(workS)} • ${tr(h, "tpl_rest")}: ${fmtDur(restS)}`;
            const rowsHtml = d.intervals.map((iv) => {
                const isRest = iv.phase === "rest";
                const pCol = isRest ? restCol : workCol;
                const pLbl = isRest ? tr(h, "tpl_rest") : tr(h, "tpl_work");
                const calStr = iv.calories > 0 ? Number(iv.calories).toFixed(1) : "-";
                return `<tr>
                  <td>${iv.index}</td>
                  <td><strong style="margin-right:5px;">${escHtml(iv.name || pLbl)}</strong><span style="font-size:10px; padding:1px 6px; border-radius:999px; background:${pCol}22; color:${pCol}; border:1px solid ${pCol}44; white-space:nowrap;">${pLbl}</span></td>
                  <td style="color:var(--secondary-text-color); white-space:nowrap;">${escHtml(iv.target || "-")}</td>
                  <td style="white-space:nowrap;">${escHtml(iv.duration_str || fmtDur(iv.duration_s))}</td>
                  <td>${iv.avg_hr || "-"}</td>
                  <td>${calStr}</td>
                </tr>`;
            }).join("");
            addSec(`
              <div class="sec-head"><span class="sec-title">${tr(h, "intervals_title")} (${d.intervals.length})</span><span style="font-size:11px; color:var(--secondary-text-color);">${sumTxt}</span></div>
              <div style="max-height:320px; overflow:auto; -webkit-overflow-scrolling:touch;">
                <table class="set-tbl">
                  <tr><th>#</th><th>${tr(h, "exercise_col")}</th><th>${tr(h, "target_col")}</th><th>${tr(h, "time_col")}</th><th>${tr(h, "hr_col")}</th><th>kcal</th></tr>
                  ${rowsHtml}
                </table>
              </div>`);
        }
        if (cfg.show_laps && d.laps?.length) addSec("", (el) => this._renderLapsInto(el, d));
    }

    _openRadarModal(scores) {
        const h = this._hass, { box, close } = openWearableSyncModal(this._style);
        box.innerHTML = `<div class="zm-head"><strong style="font-size:15px;">${tr(h, "movement_eval")}</strong><button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button></div><div class="zm-body">${renderStrengthRadarSvg(h, scores, this._style, true)}</div>`;
        box.querySelector("#zm-x").addEventListener("click", close);
    }

    async _openMapModal() {
        const d = this._detail, h = this._hass;
        if (!d || !d.points?.length) return;
        const imp = isImperial(h, this._config.unit_system);
        const L = await ensureLeaflet();
        let mMap = null, mTile = null, mLayer = null;
        const { box, close } = openWearableSyncModal(() => { if (mMap) mMap.remove(); }, this._style);
        let cMode = this._colorMode, tMode = this._tileMode;
        box.innerHTML = `
      <div class="zm-head"><strong style="font-size:15px;">${escHtml(d.date_str)} • ${escHtml(d.sport_name)} (${fmtDist(d.distance_km, imp)})</strong>
        <div style="display:flex; gap:8px; flex-wrap:wrap;"><button class="zm-btn" id="zm-cm">${cMode === "speed" ? tr(h, "color_speed") : tr(h, "color_hr")}</button><button class="zm-btn" id="zm-tm">${tr(h, "map_lbl")}: ${tr(h, TILE_STYLES[tMode].key)}</button><button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button></div></div>
      <div id="zm-map" style="flex:1 1 0; min-height:0; width:100%; border-radius:12px; background:#1e293b;"></div>
      <div style="display:flex; align-items:center; gap:10px; font-size:12px; opacity:0.8; flex-shrink:0;"><span id="zm-min">-</span><div style="height:7px; flex:1; border-radius:4px; background:linear-gradient(90deg, rgb(16,185,129), rgb(245,158,11), rgb(239,68,68));"></div><span id="zm-max">-</span></div>`;

        const mapDiv = box.querySelector("#zm-map");
        mMap = L.map(mapDiv, { zoomControl: true });
        mLayer = L.layerGroup().addTo(mMap);
        const applyTiles = () => {
            if (mTile) mMap.removeLayer(mTile);
            const cfg = TILE_STYLES[tMode];
            mapDiv.classList.toggle("dark-tiles", !!cfg.invert);
            mTile = L.tileLayer(cfg.url, { attribution: cfg.attr, maxZoom: cfg.maxZoom }).addTo(mMap);
        };
        const redraw = () => {
            const mm = drawTrackOnLeaflet(L, mMap, mLayer, d.points, cMode, h, imp);
            if (mm) {
                box.querySelector("#zm-min").textContent = cMode === "speed" ? fmtSpeed(mm.minV, imp) : `${Math.round(mm.minV)} bpm`;
                box.querySelector("#zm-max").textContent = cMode === "speed" ? fmtSpeed(mm.maxV, imp) : `${Math.round(mm.maxV)} bpm`;
            }
        };
        applyTiles(); redraw(); setTimeout(() => mMap.invalidateSize(), 100);
        box.querySelector("#zm-x").addEventListener("click", close);
        box.querySelector("#zm-cm").addEventListener("click", (e) => { cMode = cMode === "speed" ? "hr" : "speed"; e.target.textContent = cMode === "speed" ? tr(h, "color_speed") : tr(h, "color_hr"); redraw(); });
        box.querySelector("#zm-tm").addEventListener("click", (e) => { const o = ["dark", "light", "sat"]; tMode = o[(o.indexOf(tMode) + 1) % o.length]; e.target.textContent = `${tr(h, "map_lbl")}: ${tr(h, TILE_STYLES[tMode].key)}`; applyTiles(); });
    }

    _openOverlayCharts(focusKey = null) {
        if (!this._detail) return;
        if (focusKey) this._overlayActive.add(focusKey);
        const { box, close } = openWearableSyncModal(this._style);
        box.innerHTML = `<div class="zm-head"><div id="zm-pills" style="display:flex; flex-wrap:wrap; gap:6px; flex:1 1 auto;"></div><button class="zm-btn" id="zm-cx">✕ ${tr(this._hass, "close")}</button></div><div class="zm-body" id="zm-cbody"></div>`;
        box.querySelector("#zm-cx").addEventListener("click", close);
        this._renderOverlayInto(box.querySelector("#zm-pills"), box.querySelector("#zm-cbody"));
    }

    _renderOverlayInto(pillsEl, bodyEl) {
        const d = this._detail, charts = d.charts || {}, st = this._style;
        const isGlow = st === "cyber" || st === "futuristic";
        const isSoft = isGlow || st === "editorial";
        const tickCol = st === "editorial" ? "#78736a" : "#94a3b8";
        const avail = this._overlayMeta().filter((m) => (charts[m.key] || []).length > 0);
        if (!avail.length) { pillsEl.innerHTML = `<span>${tr(this._hass, "no_hist")}</span>`; bodyEl.innerHTML = ""; return; }
        pillsEl.innerHTML = avail.map((m) => `<button class="zm-pill ${this._overlayActive.has(m.key) ? "on" : ""}" data-ok="${m.key}" style="color:${themeColor(m.color, st)};"><span>${this._overlayActive.has(m.key) ? "✓" : "+"}</span><span>${m.label}</span></button>`).join("");
        pillsEl.querySelectorAll("[data-ok]").forEach((b) => b.addEventListener("click", () => {
            const k = b.getAttribute("data-ok");
            if (this._overlayActive.has(k) && this._overlayActive.size > 1) this._overlayActive.delete(k);
            else this._overlayActive.add(k);
            this._renderOverlayInto(pillsEl, bodyEl);
        }));

        const activeMeta = avail.filter((m) => this._overlayActive.has(m.key));
        if (!activeMeta.length) activeMeta.push(avail[0]);
        const W = 940, H = 410, L = 58, R = 18, T = 20, B = 28, pw = W - L - R, ph = H - T - B;
        let maxT = Math.max(1, d.metrics?.duration_s || 1);
        activeMeta.forEach((m) => { const s = charts[m.key]; if (s.length) maxT = Math.max(maxT, s[s.length - 1].t); });
        const xOf = (t) => L + (t / maxT) * pw;

        const defs = [];
        const pathsHtml = activeMeta.map((m, mIdx) => {
            const mCol = themeColor(m.color, st);
            const s = charts[m.key], vals = s.map((p) => p.v), minV = Math.min(...vals), maxV = Math.max(...vals), pad = Math.max(0.5, (maxV - minV) * 0.08);
            const lo = m.fixedMin != null ? m.fixedMin : minV - pad;
            const hi = m.fixedMax != null ? Math.max(m.fixedMax, maxV) : maxV + pad;
            const span = Math.max(0.1, hi - lo);
            const yOf = (v) => m.invert ? T + ((v - lo) / span) * ph : T + ph - ((v - lo) / span) * ph;
            if (m.dots) return s.map((p) => {
                const dc = m.dotColorFn ? themeColor(m.dotColorFn(p.v), st) : mCol;
                return `<circle cx="${xOf(p.t).toFixed(1)}" cy="${yOf(p.v).toFixed(1)}" r="2.4" fill="${dc}" opacity="0.92"/>`;
            }).join("");
            const coords = s.map((p) => [xOf(p.t), yOf(p.v)]);
            const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(" ");
            let areaHtml = "";
            if (isSoft && coords.length > 1) {
                const gid = `ovg_${m.key}_${mIdx}`;
                const op = st === "editorial" ? "0.20" : "0.38";
                defs.push(`<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${mCol}" stop-opacity="${op}"/><stop offset="100%" stop-color="${mCol}" stop-opacity="0.02"/></linearGradient>`);
                areaHtml = `<path d="${linePath} L${coords[coords.length - 1][0].toFixed(1)},${T + ph} L${coords[0][0].toFixed(1)},${T + ph} Z" fill="url(#${gid})"/>`;
            }
            const filt = isGlow ? `style="filter:drop-shadow(0 0 5px ${mCol});"` : "";
            return `${areaHtml}<path d="${linePath}" fill="none" stroke="${mCol}" stroke-width="2.4" ${filt} opacity="0.96"/>`;
        }).join("");

        const prim = activeMeta[0], primCol = themeColor(prim.color, st), pVals = charts[prim.key].map((p) => p.v), pMin = Math.min(...pVals), pMax = Math.max(...pVals);
        const pLo = prim.fixedMin != null ? prim.fixedMin : pMin;
        const pHi = prim.fixedMax != null ? Math.max(prim.fixedMax, pMax) : pMax;
        const gridHtml = [0, 0.25, 0.5, 0.75, 1].map((f) => {
            const yy = (T + f * ph).toFixed(1), val = prim.invert ? pLo + f * (pHi - pLo) : pHi - f * (pHi - pLo);
            return `<line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" stroke="rgba(148,163,184,0.2)" stroke-width="1"/><text x="${L - 7}" y="${Number(yy) + 4}" text-anchor="end" fill="${primCol}" font-size="11">${prim.fmt(val)}</text>`;
        }).join("");
        const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => `<text x="${xOf(Math.round(maxT * f)).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${tickCol}" font-size="11">${fmtDur(Math.round(maxT * f))}</text>`).join("");
        const tipCss = st === "editorial"
            ? "background:rgba(255,255,255,0.96); color:#2b2925; border:1px solid #dfd8ca;"
            : "background:rgba(2,6,23,0.92); color:#fff; border:1px solid rgba(148,163,184,0.3);";
        const lineCol = st === "editorial" ? "rgba(43,41,37,0.45)" : "rgba(255,255,255,0.7)";

        bodyEl.innerHTML = `<div style="position:relative; width:100%; height:100%; display:flex; align-items:center; justify-content:center;"><div id="ov-tip" style="position:absolute; top:4px; right:8px; max-width:calc(100% - 16px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; ${tipCss} padding:5px 10px; border-radius:8px; font-size:12px; pointer-events:none; display:none;"></div><svg id="ov-svg" viewBox="0 0 ${W} ${H}" style="width:100%; height:100%; max-height:100%; display:block; touch-action:pan-y;"><defs>${defs.join("")}</defs>${gridHtml}${pathsHtml}${xTicks}<line id="ov-line" x1="0" y1="${T}" x2="0" y2="${T + ph}" stroke="${lineCol}" stroke-width="1.2" style="display:none;"/></svg></div>`;

        const svg = bodyEl.querySelector("#ov-svg"), tip = bodyEl.querySelector("#ov-tip"), oline = bodyEl.querySelector("#ov-line");
        const onMove = (clientX) => {
            const rect = svg.getBoundingClientRect(), tTarget = Math.max(0, Math.min(maxT, ((((clientX - rect.left) / rect.width) * W - L) / pw) * maxT));
            const parts = [fmtDur(tTarget)];
            activeMeta.forEach((m) => { const s = charts[m.key]; let best = s[0]; for (const p of s) if (Math.abs(p.t - tTarget) < Math.abs(best.t - tTarget)) best = p; parts.push(`${m.label}: ${m.fmt(best.v)}`); });
            const x = xOf(tTarget).toFixed(1);
            oline.setAttribute("x1", x); oline.setAttribute("x2", x); oline.style.display = "block"; tip.style.display = "block";
            tip.textContent = parts.join("  •  ");
        };
        svg.addEventListener("mousemove", (e) => onMove(e.clientX));
        svg.addEventListener("touchstart", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
        svg.addEventListener("touchmove", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
        svg.addEventListener("mouseleave", () => { oline.style.display = "none"; tip.style.display = "none"; });
    }

    _renderLapsInto(sec, d) {
        const h = this._hass, imp = isImperial(h, this._config.unit_system), rawLaps = d.laps || [], isGlow = this._style === "cyber" || this._style === "futuristic";
        let rows = [];
        if (this._lapMode === 1) {
            rows = rawLaps.map((l) => ({ label: String(l.km), sec: l.seconds, pace: fmtPaceVal(l.seconds, imp), hr: l.avg_hr || "-", dur: escHtml(l.cum_str || fmtDur(l.cum_sec)) }));
        } else {
            for (let i = 0; i < rawLaps.length; i += 5) {
                const grp = rawLaps.slice(i, i + 5), avgS = Math.round(grp.reduce((a, b) => a + b.seconds, 0) / grp.length), hrs = grp.map((g) => g.avg_hr).filter(Boolean), last = grp[grp.length - 1];
                rows.push({ label: grp.length > 1 ? `${grp[0].km}-${last.km}` : String(grp[0].km), sec: avgS, pace: fmtPaceVal(avgS, imp), hr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : "-", dur: last.cum_str || fmtDur(last.cum_sec) });
            }
        }
        const secs = rows.map((r) => r.sec).filter((s) => s > 0), fast = Math.min(...secs), slow = Math.max(...secs);
        const htmlRows = rows.map((r) => {
            const ratio = slow > fast ? 0.35 + 0.65 * ((slow - r.sec) / (slow - fast)) : 1, isBest = r.sec === fast && rows.length > 1;
            const col = isBest ? "#10b981" : "#0ea5e9", glow = isGlow ? `box-shadow:0 0 7px ${col}88;` : "";
            return `<div class="lap-row"><span>${isBest ? `<span style="color:#10b981">▸</span> ${escHtml(r.label)}` : escHtml(r.label)}</span><strong>${escHtml(r.pace)}</strong><div class="lap-bar-bg"><div class="lap-bar-fill" style="width:${(ratio * 100).toFixed(0)}%; background:${col}; ${glow}"></div></div><span style="text-align:right;">${r.hr}</span><span style="text-align:right; color:var(--secondary-text-color);">${r.dur}</span></div>`;
        }).join("");
        sec.innerHTML = `<div class="sec-head"><span class="sec-title">${tr(h, "laps_title")} (${rawLaps.length} ${tr(h, "laps_unit")})</span><div><button class="seg-btn ${this._lapMode === 1 ? "active" : ""}" data-lm="1">1 km</button><button class="seg-btn ${this._lapMode === 5 ? "active" : ""}" data-lm="5">5 km</button></div></div><div class="lap-row" style="color:var(--secondary-text-color); font-size:11px; border:none;"><span>km</span><span>${tr(h, "pace_col")}</span><span></span><span style="text-align:right;">${tr(h, "hr_col")}</span><span style="text-align:right;">${tr(h, "time_col")}</span></div>${htmlRows}`;
        sec.querySelectorAll("[data-lm]").forEach((b) => b.addEventListener("click", () => { this._lapMode = Number(b.getAttribute("data-lm")); this._renderLapsInto(sec, d); }));
    }

    async _drawMap(d) {
        if (!this._config.show_map) return;
        const imp = isImperial(this._hass, this._config.unit_system);
        const mapEl = this.shadowRoot.getElementById("map"), noGpsEl = this.shadowRoot.getElementById("no-gps"), legEl = this.shadowRoot.getElementById("legend"), openFsBtn = this.shadowRoot.getElementById("openMapFsBtn");
        const pts = d.points || [];
        if (!pts.length) { mapEl.style.display = "none"; legEl.style.display = "none"; openFsBtn.style.display = "none"; noGpsEl.style.display = "flex"; return; }
        mapEl.style.display = "block"; legEl.style.display = "flex"; openFsBtn.style.display = "block"; noGpsEl.style.display = "none";
        const L = await ensureLeaflet();
        if (!this._map) { this._map = L.map(mapEl, { zoomControl: true }); this._applyTileLayer(); this._layerGroup = L.layerGroup().addTo(this._map); }
        const mm = drawTrackOnLeaflet(L, this._map, this._layerGroup, pts, this._colorMode, this._hass, imp);
        if (mm) {
            this.shadowRoot.getElementById("leg-min").textContent = this._colorMode === "speed" ? fmtSpeed(mm.minV, imp) : `${Math.round(mm.minV)} bpm`;
            this.shadowRoot.getElementById("leg-max").textContent = this._colorMode === "speed" ? fmtSpeed(mm.maxV, imp) : `${Math.round(mm.maxV)} bpm`;
        }
        setTimeout(() => { if (this._map) this._map.invalidateSize(); }, 150);
    }

    async _downloadGpx(trackid) {
        try {
            const resp = await this._hass.fetchWithAuth(`/api/${withAccount(`wearablesync/workout/${trackid}/gpx`, this._config.account)}`);
            if (!resp.ok) { alert(tr(this._hass, "no_gps_alert")); return; }
            const blob = await resp.blob(), url = URL.createObjectURL(blob), a = document.createElement("a");
            a.href = url; a.download = `wearablesync_${trackid}.gpx`; a.click(); URL.revokeObjectURL(url);
        } catch (e) { console.error("Errore GPX:", e); }
    }
}

class WearableSyncWorkoutCardEditor extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_CFG };
        this._rendered = false;
        this._sportOptions = null;
        this._sportsLoaded = false;
        this._sportsLoading = false;
        this._accOptions = null;
        this._accLoaded = false;
        this._accLoading = false;
    }
    set hass(hass) {
        const lang = hass?.language;
        this._hass = hass;
        if (!this._rendered || this._lastLang !== lang) {
            this._lastLang = lang;
            this._sportsLoaded = false;
            this._accLoaded = false;
            this._render();
        }
        this._ensureSportOptions();
        this._ensureAccounts();
    }
    setConfig(config) { this._config = { ...DEFAULT_CFG, ...(config || {}) }; this._render(); }
    _emit(c) { this._config = c; this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: c }, bubbles: true, composed: true })); }
    async _ensureAccounts() {
        if (!this._hass || this._accLoaded || this._accLoading) return;
        this._accLoading = true;
        try {
            const opts = await loadAccountOptions(this._hass);
            this._accOptions = opts;
            this._accLoaded = true;
            const sel = this.shadowRoot?.getElementById("account");
            if (sel) sel.innerHTML = buildAccountOptionsHtml(this._hass, opts, this._config.account);
        } finally {
            this._accLoading = false;
        }
    }
    async _ensureSportOptions() {
        if (!this._hass || this._sportsLoaded || this._sportsLoading) return;
        this._sportsLoading = true;
        try {
            const opts = await loadSportFilterOptions(this._hass, false, this._config.account || "");
            this._sportOptions = opts;
            this._sportsLoaded = true;
            const sel = this.shadowRoot?.getElementById("sport_filter");
            if (sel) sel.innerHTML = buildSportOptionsHtml(this._hass, opts, this._config.sport_filter);
        } finally {
            this._sportsLoading = false;
        }
    }
    _render() {
        this._rendered = true;
        const c = this._config, h = this._hass;
        const toggles = [
            ["show_overview", tr(h, "show_overview")],
            ["show_style_switcher", tr(h, "show_switcher")], ["show_map", tr(h, "map_lbl")],
            ["hide_controls", tr(h, "hide_controls")],
            ["default_expanded", tr(h, "details_show")], ["show_pace", tr(h, "pace_km")],
            ["show_hr", tr(h, "hr_bpm")], ["show_zones", tr(h, "hr_zones")],
            ["show_power", tr(h, "power_w")], ["show_altitude", tr(h, "alt_m")],
            ["show_slope", tr(h, "slope_dist")], ["show_cadence", tr(h, "cadence_spm")],
            ["show_stride", tr(h, "stride_cm")], ["show_performance", tr(h, "rt_perf")],
            ["show_te", tr(h, "te_title")], ["show_laps", tr(h, "laps_title")],
            ["show_strength", `${tr(h, "muscles_used")} / ${tr(h, "set_details")}`],
        ];
        this.shadowRoot.innerHTML = `
      <style>.ed { display: flex; flex-direction: column; gap: 10px; } .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; } select { padding: 6px 8px; border-radius: 6px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); min-width: 150px; } input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--primary-color); }</style>
      <div class="ed">
        <div class="row"><label>${tr(h, "account_lbl")}</label><select id="account">${buildAccountOptionsHtml(h, this._accOptions, c.account)}</select></div>
        <div class="row"><label>${tr(h, "style")}</label><select id="theme_style">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${c.theme_style === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "device_icon")}</label><select id="device_icon">${DEVICE_ICON_OPTIONS.map(([k, l]) => `<option value="${k}" ${c.device_icon === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "unit_system")}</label><select id="unit_system">${getUnitOptions(h).map(([k, l]) => `<option value="${k}" ${c.unit_system === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>Sport</label><select id="sport_filter">${buildSportOptionsHtml(h, this._sportOptions, c.sport_filter)}</select></div>
        <div class="row"><label>${tr(h, "map_lbl")}</label><select id="map_style"><option value="dark" ${c.map_style === "dark" ? "selected" : ""}>${tr(h, "map_dark")}</option><option value="light" ${c.map_style === "light" ? "selected" : ""}>${tr(h, "map_light")}</option><option value="sat" ${c.map_style === "sat" ? "selected" : ""}>${tr(h, "map_sat")}</option></select></div>
        <div class="row"><label>${tr(h, "color")}</label><select id="color_mode"><option value="speed" ${c.color_mode === "speed" ? "selected" : ""}>${tr(h, "color_speed")}</option><option value="hr" ${c.color_mode === "hr" ? "selected" : ""}>${tr(h, "color_hr")}</option></select></div>
        ${toggles.map(([k, lbl]) => `<label class="row" style="cursor:pointer;"><span>${lbl}</span><input type="checkbox" data-k="${k}" ${c[k] ? "checked" : ""}/></label>`).join("")}
      </div>`;
        ["account", "theme_style", "device_icon", "unit_system", "sport_filter", "map_style", "color_mode"].forEach((id) => this.shadowRoot.getElementById(id).addEventListener("change", (e) => this._emit({ ...this._config, [id]: e.target.value })));
        this.shadowRoot.querySelectorAll("input[data-k]").forEach((cb) => cb.addEventListener("change", (e) => this._emit({ ...this._config, [e.target.getAttribute("data-k")]: e.target.checked })));
    }
}

if (!customElements.get("wearablesync-workout-card-editor")) customElements.define("wearablesync-workout-card-editor", WearableSyncWorkoutCardEditor);
if (!customElements.get("wearablesync-workout-card")) customElements.define("wearablesync-workout-card", WearableSyncWorkoutCard);