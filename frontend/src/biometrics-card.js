import { escHtml,
    DEVICE_ICON_OPTIONS,
    SHARED_CARD_THEME_CSS,
    STYLE_LABELS,
    buildAccountOptionsHtml,
    cyberHeroArc,
    fmtDist,
    fmtHm,
    fmtShortDate,
    getUnitOptions,
    inferDeviceKind,
    isImperial,
    loadAccountOptions,
    openWearableSyncModal,
    renderDeviceSvg,
    renderMetricGrid,
    renderMultiTrendSvg,
    svgRing,
    svgSparkline,
    themeColor,
    tr,
    calcDelta7d,
    getMetricBadge,
    renderContextPill,
    formatSyncStatus,
    renderSkeletonHtml,
    showCardError,
    withAccount,
} from "./shared.js";

const DEFAULT_BIO_CFG = {
    account: "",
    theme_style: "cyber",
    device_icon: "auto",
    unit_system: "auto",
    default_days: 30,
    show_style_switcher: true,
    hide_controls: false,
    show_today_activity: true,
    show_today_recovery: true,
    show_steps_chart: true,
    show_sleep_chart: true,
    show_trends_chart: true,
};


function hmToPlotHour(hm) {
    if (!hm || !String(hm).includes(":")) return null;
    const [hh, mm] = String(hm).split(":").map(Number);
    if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
    const h = hh + mm / 60;
    return h < 18 ? h + 24 : h;
}

function renderStepsSvg(container, rows, large = false, style = "zepp", hass = null, imp = false) {
    if (!rows.length) return;
    const isGlow = style === "cyber" || style === "futuristic";
    const isTech = style === "tech";
    const W = large ? 940 : 560, H = large ? 380 : 145, L = 46, R = 10, T = 12, B = 22;
    const pw = W - L - R, ph = H - T - B, n = rows.length, slot = pw / n;
    const barW = Math.max(1.0, slot * (n > 120 ? 0.78 : 0.72));
    const goal = rows.find((r) => r.step_goal > 0)?.step_goal || 8000;
    const maxS = Math.max(goal * 1.15, ...rows.map((r) => r.steps || 0), 1000);
    const yOf = (v) => T + ph - (v / maxS) * ph;

    const tickCol = style === "editorial" ? "#78736a" : "#94a3b8";
    const gridCol = isTech ? "rgba(56,189,248,0.24)" : "rgba(148,163,184,0.16)";
    const gridDash = isTech ? 'stroke-dasharray="3 3"' : "";
    const gridHtml = [0, Math.round(maxS / 2), Math.round(maxS)].map((gv) => {
        const yy = yOf(gv).toFixed(1);
        return `<line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" stroke="${gridCol}" ${gridDash} stroke-width="1"/><text x="${L - 5}" y="${Number(yy) + 3}" text-anchor="end" fill="${tickCol}" font-size="${large ? 11 : 9}">${gv >= 1000 ? (gv / 1000).toFixed(1).replace(".0", "") + "k" : gv}</text>`;
    }).join("");

    const cGoal = themeColor("#10b981", style);
    const cLo = themeColor("#38bdf8", style);
    const goalLine = `<line x1="${L}" y1="${yOf(goal).toFixed(1)}" x2="${W - R}" y2="${yOf(goal).toFixed(1)}" stroke="${cGoal}" stroke-opacity="0.65" stroke-dasharray="4 3" stroke-width="1.3"/>`;
    const defs = isGlow ? `<defs><linearGradient id="st_ok" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#22d3ee"/><stop offset="100%" stop-color="#10b981"/></linearGradient><linearGradient id="st_lo" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#6366f1"/></linearGradient></defs>` : "";

    const barsHtml = rows.map((r, i) => {
        const s = r.steps || 0, g = r.step_goal || goal;
        const x = (L + i * slot + (slot - barW) / 2).toFixed(2), h = Math.max(1.5, (s / maxS) * ph), y = (T + ph - h).toFixed(2);
        const col = s <= 0 ? "rgba(148,163,184,0.15)" : isGlow ? (s >= g ? "url(#st_ok)" : "url(#st_lo)") : (s >= g ? cGoal : cLo);
        const filt = isGlow && s >= g && n <= 95 ? 'style="filter:drop-shadow(0 0 3px rgba(34,211,238,0.6));"' : "";
        return `<rect x="${x}" y="${y}" width="${barW.toFixed(2)}" height="${h.toFixed(2)}" rx="${n > 100 ? 0.5 : 2}" fill="${col}" ${filt}/>`;
    }).join("");

    const xIdxs = n > 1 ? [0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1] : [0];
    const xTicks = [...new Set(xIdxs)].map((idx) => `<text x="${(L + idx * slot + slot / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="${tickCol}" font-size="${large ? 11 : 9}">${escHtml(fmtShortDate(rows[idx].date_str))}</text>`).join("");
    const wrapStyle = large ? "position:relative; width:100%; height:100%; display:flex; align-items:center; justify-content:center;" : "position:relative; width:100%;";
    const svgStyle = large ? "width:100%; height:100%; max-height:100%; display:block;" : "width:100%; height:auto; display:block;";
    const tipCss = style === "editorial"
        ? "background:rgba(255,255,255,0.96); color:#2b2925; border:1px solid #dfd8ca;"
        : "background:rgba(2,6,23,0.92); color:#fff; border:1px solid rgba(148,163,184,0.3);";

    container.innerHTML = `<div style="${wrapStyle}"><div class="btip" style="position:absolute; top:2px; right:6px; max-width:calc(100% - 12px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; ${tipCss} padding:4px 9px; border-radius:6px; font-size:${large ? 12 : 11}px; pointer-events:none; display:none;"></div><svg class="bsvg" viewBox="0 0 ${W} ${H}" style="${svgStyle} touch-action:pan-y;">${defs}${gridHtml}${barsHtml}${goalLine}${xTicks}<line class="bline" x1="0" y1="${T}" x2="0" y2="${T + ph}" stroke="currentColor" stroke-opacity="0.45" stroke-width="1" style="display:none;"/></svg></div>`;

    const svg = container.querySelector(".bsvg"), tip = container.querySelector(".btip"), bline = container.querySelector(".bline");
    const stepsWord = tr(hass, "steps").toLowerCase();
    const onMove = (clientX) => {
        const rect = svg.getBoundingClientRect(), idx = Math.max(0, Math.min(n - 1, Math.floor((((clientX - rect.left) / rect.width) * W - L) / slot)));
        const r = rows[idx], cx = (L + idx * slot + slot / 2).toFixed(1);
        bline.setAttribute("x1", cx); bline.setAttribute("x2", cx); bline.style.display = "block"; tip.style.display = "block";
        tip.textContent = `${fmtShortDate(r.date_str)} • ${(r.steps || 0).toLocaleString()} ${stepsWord}${r.distance_km != null ? ` • ${fmtDist(r.distance_km, imp)}` : ""}`;
    };
    svg.addEventListener("mousemove", (e) => onMove(e.clientX));
    svg.addEventListener("touchstart", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
    svg.addEventListener("touchmove", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
    svg.addEventListener("mouseleave", () => { bline.style.display = "none"; tip.style.display = "none"; });
}

function renderSleepSvg(container, rows, selectedDate, onSelectDate, large = false, style = "zepp", hass = null) {
    if (!rows.length) return;
    const isGlow = style === "cyber" || style === "futuristic", isTech = style === "tech";
    const W = large ? 940 : 560, H = large ? 310 : 140, L = 40, R = 10, T = 12, B = 22;
    const pw = W - L - R, ph = H - T - B, n = rows.length, slot = pw / n, barW = Math.max(1.2, slot * (n > 120 ? 0.8 : 0.72));
    const maxMin = Math.max(480, ...rows.map((r) => r.sleep_total_min || 0)), yOf = (m) => T + ph - (m / maxMin) * ph;
    const gridCol = isTech ? "rgba(56,189,248,0.24)" : "rgba(148,163,184,0.16)", gridDash = isTech ? 'stroke-dasharray="3 3"' : "";
    const tickCol = style === "editorial" ? "#78736a" : "#94a3b8";
    const gridHtml = [0, Math.round(maxMin / 2), maxMin].map((gm) => {
        const yy = yOf(gm).toFixed(1);
        return `<line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" stroke="${gridCol}" ${gridDash} stroke-width="1"/><text x="${L - 5}" y="${Number(yy) + 3}" text-anchor="end" fill="${tickCol}" font-size="${large ? 11 : 9}">${(gm / 60).toFixed(0)}h</text>`;
    }).join("");

    const cRem = themeColor("#a855f7", style);
    const cLt = themeColor("#38bdf8", style);
    const cDp = themeColor("#6366f1", style);

    const barsHtml = rows.map((r, i) => {
        const tot = r.sleep_total_min || 0, x = (L + i * slot + (slot - barW) / 2).toFixed(2);
        if (!tot) return `<rect x="${x}" y="${(T + ph - 2).toFixed(2)}" width="${barW.toFixed(2)}" height="2" fill="rgba(148,163,184,0.15)"/>`;
        const dp = r.sleep_deep_min || 0, lt = r.sleep_light_min || 0, hTot = (tot / maxMin) * ph;
        const hDp = (dp / tot) * hTot, hLt = (lt / tot) * hTot, hRm = Math.max(0, hTot - hDp - hLt), yTop = T + ph - hTot;
        const isSel = r.date_str === selectedDate, hitW = Math.max(barW, 10), hitX = (L + i * slot + slot / 2 - hitW / 2).toFixed(2);
        const glowAttr = isGlow ? 'style="filter:drop-shadow(0 0 4px rgba(168,85,247,0.55));"' : "";
        return `<g class="slp-hit" data-sd="${escHtml(r.date_str)}" style="cursor:pointer;"><g ${glowAttr}><rect x="${x}" y="${yTop.toFixed(2)}" width="${barW.toFixed(2)}" height="${hRm.toFixed(2)}" fill="${cRem}"/><rect x="${x}" y="${(yTop + hRm).toFixed(2)}" width="${barW.toFixed(2)}" height="${hLt.toFixed(2)}" fill="${cLt}"/><rect x="${x}" y="${(yTop + hRm + hLt).toFixed(2)}" width="${barW.toFixed(2)}" height="${hDp.toFixed(2)}" fill="${cDp}"/></g>${isSel ? `<rect x="${(Number(x) - 1).toFixed(2)}" y="${(yTop - 1).toFixed(2)}" width="${(barW + 2).toFixed(2)}" height="${(hTot + 2).toFixed(2)}" fill="none" stroke="currentColor" stroke-width="1.5"/>` : ""}<rect x="${hitX}" y="${T}" width="${hitW.toFixed(2)}" height="${ph}" fill="transparent"/></g>`;
    }).join("");

    const xIdxs = n > 1 ? [0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1] : [0];
    const xTicks = [...new Set(xIdxs)].map((idx) => `<text x="${(L + idx * slot + slot / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="${tickCol}" font-size="${large ? 11 : 9}">${escHtml(fmtShortDate(rows[idx].date_str))}</text>`).join("");
    const wrapStyle = large ? "position:relative; width:100%; height:100%; display:flex; align-items:center; justify-content:center;" : "position:relative; width:100%;";
    const svgStyle = large ? "width:100%; height:100%; max-height:100%; display:block;" : "width:100%; height:auto; display:block;";
    const tipCss = style === "editorial"
        ? "background:rgba(255,255,255,0.96); color:#2b2925; border:1px solid #dfd8ca;"
        : "background:rgba(2,6,23,0.92); color:#fff; border:1px solid rgba(148,163,184,0.3);";

    container.innerHTML = `<div style="${wrapStyle}"><div class="stip" style="position:absolute; top:2px; right:6px; max-width:calc(100% - 12px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; ${tipCss} padding:4px 9px; border-radius:6px; font-size:${large ? 12 : 11}px; pointer-events:none; display:none;"></div><svg class="ssvg" viewBox="0 0 ${W} ${H}" style="${svgStyle} touch-action:pan-y;">${gridHtml}${barsHtml}${xTicks}</svg></div>`;

    const svg = container.querySelector(".ssvg"), tip = container.querySelector(".stip");
    const dL = tr(hass, "deep")[0], lL = tr(hass, "light")[0], rL = tr(hass, "rem")[0];
    const showTip = (ds) => {
        const r = rows.find((x) => x.date_str === ds);
        if (r) { tip.style.display = "block"; tip.textContent = `${fmtShortDate(ds)} • ${fmtHm(r.sleep_total_min)} (${dL}:${r.sleep_deep_min || 0}m ${lL}:${r.sleep_light_min || 0}m ${rL}:${r.sleep_rem_min || 0}m)`; }
    };
    svg.querySelectorAll(".slp-hit").forEach((g) => {
        const ds = g.getAttribute("data-sd");
        g.addEventListener("click", () => { showTip(ds); if (onSelectDate) onSelectDate(ds); });
        g.addEventListener("mouseenter", () => showTip(ds));
        g.addEventListener("touchstart", () => showTip(ds), { passive: true });
        g.addEventListener("mouseleave", () => { tip.style.display = "none"; });
    });
}

function renderSleepRegularitySvg(container, rows, selectedDate, onSelectDate, large = false, style = "zepp") {
    if (!rows.length) return;
    const isGlow = style === "cyber" || style === "futuristic", isTech = style === "tech";
    const W = large ? 940 : 560, H = large ? 310 : 145, L = 44, R = 10, T = 14, B = 22;
    const pw = W - L - R, ph = H - T - B, n = rows.length, slot = pw / n, barW = Math.max(1.5, slot * (n > 90 ? 0.72 : 0.62));
    const parsed = rows.map((r) => ({ r, s: hmToPlotHour(r.sleep_start), e: hmToPlotHour(r.sleep_end) }));
    const valid = parsed.filter((x) => x.s != null && x.e != null && x.e > x.s);
    const minH = valid.length ? Math.min(22, Math.floor(Math.min(...valid.map((x) => x.s)))) : 22;
    const maxH = valid.length ? Math.max(33, Math.ceil(Math.max(...valid.map((x) => x.e)))) : 34;
    const span = Math.max(4, maxH - minH);
    const yOf = (h) => T + ((h - minH) / span) * ph;
    const fmtHr = (h) => `${String(Math.floor(h) % 24).padStart(2, "0")}:00`;

    const tickCol = style === "editorial" ? "#78736a" : "#94a3b8";
    const gridCol = isTech ? "rgba(56,189,248,0.24)" : "rgba(148,163,184,0.16)", gridDash = isTech ? 'stroke-dasharray="3 3"' : "";
    const gridHtml = [minH, Math.round((minH + maxH) / 2), maxH].map((gh) => {
        const yy = yOf(gh).toFixed(1);
        return `<line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" stroke="${gridCol}" ${gridDash} stroke-width="1"/><text x="${L - 5}" y="${Number(yy) + 3}" text-anchor="end" fill="${tickCol}" font-size="${large ? 11 : 9}">${fmtHr(gh)}</text>`;
    }).join("");

    const col = themeColor(isGlow ? "#6366f1" : "#38bdf8", style);
    const barsHtml = parsed.map((item, i) => {
        const x = (L + i * slot + (slot - barW) / 2).toFixed(2);
        if (item.s == null || item.e == null || item.e <= item.s) {
            return `<rect x="${x}" y="${(T + ph / 2).toFixed(1)}" width="${barW.toFixed(2)}" height="2" fill="rgba(148,163,184,0.15)"/>`;
        }
        const y1 = yOf(item.s), y2 = yOf(item.e), bh = Math.max(3, y2 - y1);
        const isSel = item.r.date_str === selectedDate;
        const hitW = Math.max(barW, 10), hitX = (L + i * slot + slot / 2 - hitW / 2).toFixed(2);
        const glowAttr = isGlow ? 'style="filter:drop-shadow(0 0 4px rgba(99,102,241,0.55));"' : "";
        return `<g class="sreg-hit" data-sd="${escHtml(item.r.date_str)}" style="cursor:pointer;"><rect x="${x}" y="${y1.toFixed(1)}" width="${barW.toFixed(2)}" height="${bh.toFixed(1)}" rx="3" fill="${col}" ${glowAttr} ${isSel ? 'stroke="currentColor" stroke-width="1.5"' : ""}/>${n <= 20 ? `<text x="${(Number(x) + barW / 2).toFixed(1)}" y="${(y1 - 3).toFixed(1)}" text-anchor="middle" fill="${tickCol}" font-size="8">${item.r.sleep_start}</text>` : ""}<rect x="${hitX}" y="${T}" width="${hitW.toFixed(2)}" height="${ph}" fill="transparent"/></g>`;
    }).join("");

    const xIdxs = n > 1 ? [0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1] : [0];
    const xTicks = [...new Set(xIdxs)].map((idx) => `<text x="${(L + idx * slot + slot / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="${tickCol}" font-size="${large ? 11 : 9}">${escHtml(fmtShortDate(rows[idx].date_str))}</text>`).join("");
    const wrapStyle = large ? "position:relative; width:100%; height:100%; display:flex; align-items:center; justify-content:center;" : "position:relative; width:100%;";
    const svgStyle = large ? "width:100%; height:100%; max-height:100%; display:block;" : "width:100%; height:auto; display:block;";
    const tipCss = style === "editorial"
        ? "background:rgba(255,255,255,0.96); color:#2b2925; border:1px solid #dfd8ca;"
        : "background:rgba(2,6,23,0.92); color:#fff; border:1px solid rgba(148,163,184,0.3);";

    container.innerHTML = `<div style="${wrapStyle}"><div class="rtip" style="position:absolute; top:2px; right:6px; max-width:calc(100% - 12px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; ${tipCss} padding:4px 9px; border-radius:6px; font-size:${large ? 12 : 11}px; pointer-events:none; display:none;"></div><svg class="rsvg" viewBox="0 0 ${W} ${H}" style="${svgStyle} touch-action:pan-y;">${gridHtml}${barsHtml}${xTicks}</svg></div>`;

    const svg = container.querySelector(".rsvg"), tip = container.querySelector(".rtip");
    const showTip = (ds) => {
        const r = rows.find((x) => x.date_str === ds);
        if (r) { tip.style.display = "block"; tip.textContent = `${fmtShortDate(ds)} • ${r.sleep_start || "?"} → ${r.sleep_end || "?"} (${fmtHm(r.sleep_total_min)})`; }
    };
    svg.querySelectorAll(".sreg-hit").forEach((g) => {
        const ds = g.getAttribute("data-sd");
        g.addEventListener("click", () => { showTip(ds); if (onSelectDate) onSelectDate(ds); });
        g.addEventListener("mouseenter", () => showTip(ds));
        g.addEventListener("touchstart", () => showTip(ds), { passive: true });
        g.addEventListener("mouseleave", () => { tip.style.display = "none"; });
    });
}

function renderHypnogramSvg(container, detail, summaryRow, showHr, showResp, large = false, style = "zepp", hass = null) {
    const stages = detail?.stages || [];
    const hrArr = detail?.hr_series || [];
    const respArr = detail?.resp_series || [];
    if (!stages.length) {
        container.innerHTML = `<div style="text-align:center; font-size:12px; color:var(--secondary-text-color); padding:14px 6px;">${tr(hass, "no_hist")}</div>`;
        return;
    }

    const isGlow = style === "cyber" || style === "futuristic";
    const W = large ? 940 : 560, H = large ? 340 : 190, L = 12, R = 52, T = 18, B = 24;
    const pw = W - L - R, ph = H - T - B;
    const maxMin = Math.max(1, ...stages.map((s) => s.e));
    const xOf = (m) => L + (m / maxMin) * pw;

    const rowOf = (mode) => (mode === 7 ? 0 : mode === 8 ? 1 : mode === 5 ? 3 : 2);
    const colOf = (mode) => themeColor(mode === 7 ? "#f59e0b" : mode === 8 ? "#a855f7" : mode === 5 ? "#6366f1" : "#38bdf8", style);
    const lblOf = (mode) => (mode === 7 ? tr(hass, "awake") : mode === 8 ? tr(hass, "rem") : mode === 5 ? tr(hass, "deep") : tr(hass, "light"));
    const rowLabels = [tr(hass, "awake"), tr(hass, "rem"), tr(hass, "light"), tr(hass, "deep")];
    const rowH = ph / 4;
    const tickCol = style === "editorial" ? "#78736a" : "#94a3b8";

    const bgLines = [0, 1, 2, 3].map((rIdx) => {
        const yMid = T + rIdx * rowH + rowH / 2;
        return `<line x1="${L}" y1="${(T + rIdx * rowH).toFixed(1)}" x2="${W - R}" y2="${(T + rIdx * rowH).toFixed(1)}" stroke="rgba(148,163,184,0.12)" stroke-width="1"/><text x="${W - R + 6}" y="${(yMid + 3).toFixed(1)}" fill="${tickCol}" font-size="${large ? 11 : 9}">${rowLabels[rIdx]}</text>`;
    }).join("") + `<line x1="${L}" y1="${T + ph}" x2="${W - R}" y2="${T + ph}" stroke="rgba(148,163,184,0.12)" stroke-width="1"/>`;

    const rects = [];
    const connectors = [];
    const connCol = style === "editorial" ? "rgba(43,41,37,0.28)" : "rgba(226,232,240,0.3)";
    for (let i = 0; i < stages.length; i++) {
        const sg = stages[i], rIdx = rowOf(sg.m), col = colOf(sg.m);
        const x1 = xOf(sg.s), x2 = xOf(sg.e), bw = Math.max(1.5, x2 - x1);
        const y = T + rIdx * rowH + 3, h = rowH - 6;
        const filt = isGlow ? `style="filter:drop-shadow(0 0 3px ${col}66);"` : "";
        rects.push(`<rect x="${x1.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${col}" fill-opacity="0.82" ${filt}/>`);
        if (i > 0) {
            const prevR = rowOf(stages[i - 1].m);
            if (prevR !== rIdx) {
                const yA = T + prevR * rowH + rowH / 2, yB = T + rIdx * rowH + rowH / 2;
                connectors.push(`<line x1="${x1.toFixed(1)}" y1="${yA.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${yB.toFixed(1)}" stroke="${connCol}" stroke-dasharray="2 2" stroke-width="1"/>`);
            }
        }
    }

    const hrCol = themeColor("#f43f5e", style);
    const rpCol = themeColor("#22c55e", style);
    const overlaySvg = [];
    if (showHr && hrArr.length > 1) {
        const vals = hrArr.map((p) => p.v), minH = Math.min(...vals) - 4, maxH = Math.max(...vals) + 4, spH = Math.max(10, maxH - minH);
        const yHr = (v) => T + ph - ((v - minH) / spH) * ph;
        const path = hrArr.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.m).toFixed(1)},${yHr(p.v).toFixed(1)}`).join(" ");
        overlaySvg.push(`<path d="${path}" fill="none" stroke="${hrCol}" stroke-width="${large ? 2.2 : 1.7}" ${isGlow ? `style="filter:drop-shadow(0 0 4px ${hrCol});"` : ""}/>`);
    }
    if (showResp && respArr.length > 1) {
        const vals = respArr.map((p) => p.v), minR = Math.min(...vals) - 2, maxR = Math.max(...vals) + 2, spR = Math.max(4, maxR - minR);
        const yRp = (v) => T + ph - ((v - minR) / spR) * ph;
        const path = respArr.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.m).toFixed(1)},${yRp(p.v).toFixed(1)}`).join(" ");
        overlaySvg.push(`<path d="${path}" fill="none" stroke="${rpCol}" stroke-width="${large ? 2.0 : 1.5}" ${isGlow ? `style="filter:drop-shadow(0 0 4px ${rpCol});"` : ""}/>`);
    }

    const stStr = detail?.sleep_start || summaryRow?.sleep_start || "00:00";
    const [sh, sm] = stStr.split(":").map((x) => Number(x) || 0);
    const fmtClock = (off) => {
        const tot = (sh * 60 + sm + Math.round(off)) % 1440;
        return `${String(Math.floor(tot / 60)).padStart(2, "0")}:${String(tot % 60).padStart(2, "0")}`;
    };
    const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
        const off = Math.round(maxMin * f);
        return `<text x="${xOf(off).toFixed(1)}" y="${H - 5}" text-anchor="${f === 0 ? "start" : f === 1 ? "end" : "middle"}" fill="${tickCol}" font-size="${large ? 11 : 9}">${fmtClock(off)}</text>`;
    }).join("");

    const wrapStyle = large ? "position:relative; width:100%; height:100%; display:flex; align-items:center; justify-content:center;" : "position:relative; width:100%;";
    const svgStyle = large ? "width:100%; height:100%; max-height:100%; display:block;" : "width:100%; height:auto; display:block;";
    const tipCss = style === "editorial"
        ? "background:rgba(255,255,255,0.96); color:#2b2925; border:1px solid #dfd8ca;"
        : "background:rgba(2,6,23,0.92); color:#fff; border:1px solid rgba(148,163,184,0.3);";
    const lineCol = style === "editorial" ? "rgba(43,41,37,0.45)" : "rgba(255,255,255,0.75)";

    container.innerHTML = `<div style="${wrapStyle}"><div class="htip" style="position:absolute; top:0px; left:6px; max-width:calc(100% - 12px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; ${tipCss} padding:4px 9px; border-radius:6px; font-size:${large ? 12 : 11}px; pointer-events:none; display:none;"></div><svg class="hsvg" viewBox="0 0 ${W} ${H}" style="${svgStyle} touch-action:pan-y;">${bgLines}${connectors.join("")}${rects.join("")}${overlaySvg.join("")}${xTicks}<line class="hline" x1="0" y1="${T}" x2="0" y2="${T + ph}" stroke="${lineCol}" stroke-width="1.2" style="display:none;"/></svg></div>`;

    const svg = container.querySelector(".hsvg"), tip = container.querySelector(".htip"), hline = container.querySelector(".hline");
    const nearest = (arr, mTarget) => {
        if (!arr.length) return null;
        let best = arr[0];
        for (const p of arr) if (Math.abs(p.m - mTarget) < Math.abs(best.m - mTarget)) best = p;
        return Math.abs(best.m - mTarget) <= 10 ? best.v : null;
    };
    const onMove = (clientX) => {
        const rect = svg.getBoundingClientRect();
        const mTarget = Math.max(0, Math.min(maxMin, ((((clientX - rect.left) / rect.width) * W - L) / pw) * maxMin));
        const curStage = stages.find((s) => mTarget >= s.s && mTarget <= s.e) || stages[stages.length - 1];
        const parts = [`${fmtClock(mTarget)} • ${lblOf(curStage.m)}`];
        if (showHr) {
            const hrv = nearest(hrArr, mTarget);
            if (hrv != null) parts.push(`❤️ ${hrv} bpm`);
        }
        if (showResp) {
            const rpv = nearest(respArr, mTarget);
            if (rpv != null) parts.push(`🫁 ${rpv} brpm`);
        }
        const x = xOf(mTarget).toFixed(1);
        hline.setAttribute("x1", x); hline.setAttribute("x2", x); hline.style.display = "block"; tip.style.display = "block";
        tip.textContent = parts.join(" • ");
    };
    svg.addEventListener("mousemove", (e) => onMove(e.clientX));
    svg.addEventListener("touchstart", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
    svg.addEventListener("touchmove", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
    svg.addEventListener("mouseleave", () => { hline.style.display = "none"; tip.style.display = "none"; });
}

class WearableSyncBiometricsCard extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_BIO_CFG };
        this._style = "cyber";
        this._days = 30;
        this._rawData = null;
        this._selectedSleepDate = null;
        this._sleepTab = "duration";
        this._openHc = false;
        this._openBio = false;
        this._openHypno = false;
        this._showSleepHr = true;
        this._showSleepResp = true;
        this._sleepDetailCache = {};
        this._activeTrends = new Set(["resting_hr", "hrv_avg", "stress_avg"]);
        this._loaded = false;
    }

    static getConfigElement() { return document.createElement("wearablesync-biometrics-card-editor"); }
    static getStubConfig() { return { ...DEFAULT_BIO_CFG }; }

    setConfig(config) {
        const prev = this._config || {};
        this._config = { ...DEFAULT_BIO_CFG, ...(config || {}) };
        if (this._config.theme_style && STYLE_LABELS[this._config.theme_style]) this._style = this._config.theme_style;
        if (prev.default_days !== this._config.default_days) this._days = Number(this._config.default_days || 30);
        if (this._loaded) {
            if ((prev.account || "") !== (this._config.account || "")) {
                this._sleepDetailCache = {};
                this._load();
            } else if (this._rawData) {
                this._render();
            }
        }
    }

    getCardSize() { return 10; }

    set hass(hass) {
        this._hass = hass;
        if (!this._loaded) {
            this._loaded = true;
            this._style = this._config.theme_style || "cyber";
            this._days = Number(this._config.default_days || 30);
            this._renderShell();
            this._load();
        }
    }

    _metas() {
        const h = this._hass;
        const imp = isImperial(h, this._config.unit_system);
        const isGarmin = this._rawData?.provider === "garmin";
        const isXiaomi = this._rawData?.provider === "xiaomi";
        return [
            { key: "resting_hr", label: tr(h, "rhr"), color: "#ef4444", fmt: (v) => `${Math.round(v)} bpm` },
            { key: "hrv_avg", label: tr(h, "hrv_avg"), color: "#10b981", fmt: (v) => `${v} ms` },
            { key: "stress_avg", label: tr(h, "stress_avg"), color: "#f59e0b", fmt: (v) => `${Math.round(v)}` },
            { key: "hybrid_charge", label: isGarmin ? tr(h, "body_battery") : tr(h, "hybrid_charge"), color: "#10b981", fmt: (v) => `${Math.round(v)}` },
            { key: "biocharge_physical", label: tr(h, "bio_phys"), color: "#38bdf8", fmt: (v) => `${v}%` },
            { key: "biocharge_mental", label: tr(h, "bio_ment"), color: "#a855f7", fmt: (v) => `${v}%` },
            { key: "readiness", label: isGarmin ? tr(h, "tr_readiness") : tr(h, "readiness"), color: "#22d3ee", fmt: (v) => `${Math.round(v)}` },
            {
                key: "skin_temp_delta",
                label: tr(h, "skin_temp"),
                color: "#fb7185",
                fmt: (v) => {
                    const dv = imp ? Number((v * 1.8).toFixed(1)) : v;
                    return `${dv > 0 ? "+" : ""}${dv}${imp ? "°F" : "°C"}`;
                },
            },
            { key: "pai_total", label: isXiaomi ? tr(h, "vitality") : tr(h, "pai"), color: "#ec4899", fmt: (v) => `${v}` },
            { key: "sleep_score", label: tr(h, "sleep_score"), color: "#6366f1", fmt: (v) => `${Math.round(v)}` },
            { key: "sleep_hypopnea", label: tr(h, "hypopnea"), color: "#f43f5e", fmt: (v) => `${v} ${tr(h, "hypopnea_unit")}` },
            { key: "spo2", label: tr(h, "spo2"), color: "#14b8a6", fmt: (v) => `${Math.round(v)}%` },
        ];
    }

    _renderShell() {
        const h = this._hass;
        this.shadowRoot.innerHTML = `
      <style>
        ${SHARED_CARD_THEME_CSS}
        .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
        .title { font-size: 16px; font-weight: 700; display: flex; align-items: center; gap: 7px; }
        .sub { font-size: 11px; color: var(--secondary-text-color); }
        .hist-hdr { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin: 14px 0 10px; padding-top: 10px; border-top: 1px solid var(--divider-color); }
        .hist-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: var(--secondary-text-color); }
        .tabs { display: flex; gap: 6px; }
        select, button { background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 999px; padding: 5px 11px; font-size: 12px; cursor: pointer; }
        select { border-radius: 8px; }
        button.active { border-color: #38bdf8; color: #38bdf8; font-weight: 700; }
        .sec { background: var(--secondary-background-color); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
        .sec-h { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
        .prog-bg { height: 8px; border-radius: 99px; background: rgba(148,163,184,0.2); overflow: hidden; margin: 6px 0 8px; }
        .prog-fill { height: 100%; border-radius: 99px; background: #10b981; }
        .sleep-detail { margin-top: 10px; padding-top: 10px; border-top: 1px solid rgba(148,163,184,0.16); }
        .sleep-bar { display: flex; height: 12px; border-radius: 99px; overflow: hidden; margin: 8px 0; gap: 2px; }
        .sleep-leg { display: flex; flex-wrap: wrap; gap: 10px; font-size: 11px; color: var(--secondary-text-color); }
        .snav { padding: 2px 8px; font-size: 11px; border-radius: 6px; }
        .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; }
        .tpills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
        .tpill { padding: 4px 9px; font-size: 11px; opacity: 0.45; }
        .tpill.on { opacity: 1; border-color: currentColor; font-weight: 600; }
        .fs-btn { padding: 3px 9px; font-size: 12px; border-radius: 999px; }
        .cy-div { height: 2px; margin: 8px 0 12px; border-radius: 99px; background: linear-gradient(90deg, #10b981, #22d3ee, #a855f7, #ef4444); box-shadow: 0 0 8px rgba(34,211,238,0.45); }
        .bio-det { border: 1px solid rgba(148,163,184,0.22); border-radius: 10px; padding: 8px 10px; margin-bottom: 8px; background: rgba(148,163,184,0.06); }
        .bio-det summary { cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; list-style: none; user-select: none; }
        .bio-det summary::-webkit-details-marker { display: none; }
        .det-left { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; flex-shrink: 0; }
        .det-right { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--secondary-text-color); text-align: right; flex-wrap: wrap; justify-content: flex-end; }
        .bio-det .det-body { margin-top: 9px; padding-top: 8px; border-top: 1px solid rgba(148,163,184,0.14); }
        .info-btn { display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px; border-radius: 50%; font-size: 10px; font-style: normal; color: #38bdf8; border: 1px solid rgba(56,189,248,0.45); cursor: pointer; margin-left: 4px; vertical-align: middle; line-height: 1; flex-shrink: 0; }
        .info-btn:hover { background: rgba(56,189,248,0.2); }
        .tip-box { background: rgba(15,23,42,0.95); color: #f8fafc; border: 1px solid #38bdf8; border-radius: 10px; padding: 8px 11px; font-size: 12px; margin-bottom: 10px; display: none; justify-content: space-between; align-items: flex-start; gap: 10px; box-shadow: 0 6px 20px rgba(0,0,0,0.45); }
        .tip-box.show { display: flex; }
        .g-zepp { display: grid; grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); gap: 8px; text-align: center; }
        .p-zepp { background: rgba(148,163,184,0.09); border-radius: 10px; padding: 8px 6px; }
        .p-zepp .v { font-size: 16px; font-weight: 700; }
        .p-zepp .l { font-size: 11px; color: var(--secondary-text-color); margin-top: 2px; }
        .g-mush { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
        .p-mush { display: flex; align-items: center; gap: 9px; background: rgba(148,163,184,0.09); border-radius: 16px; padding: 8px 10px; }
        .m-ico { width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 15px; flex-shrink: 0; }
        .p-mush .v { font-size: 15px; font-weight: 700; line-height: 1.1; }
        .p-mush .l { font-size: 11px; color: var(--secondary-text-color); }
        .g-tech { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 7px; }
        .p-tech { background: rgba(2,6,23,0.65); border: 1px solid rgba(56,189,248,0.28); border-left: 3px solid #38bdf8; border-radius: 4px; padding: 7px 9px; }
        .p-tech .th { display: flex; justify-content: space-between; font-size: 9px; color: #94a3b8; letter-spacing: 0.5px; }
        .p-tech .v { font-size: 17px; font-weight: 700; margin: 3px 0; color: #f8fafc; }
        .p-tech .tb { height: 3px; background: rgba(148,163,184,0.2); }
        .p-tech .tb div { height: 100%; }
        .g-fut { display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 8px; }
        .p-fut { display: flex; align-items: center; gap: 9px; background: rgba(255,255,255,0.05); border: 1px solid rgba(148,163,184,0.22); border-radius: 16px; padding: 8px 10px; }
        .p-fut .v { font-size: 16px; font-weight: 700; color: #f8fafc; }
        .p-fut .l { font-size: 10px; color: #cbd5e1; text-transform: uppercase; }
        .g-cyber { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
        .p-cyber { background: linear-gradient(170deg, rgba(15,23,42,0.92), rgba(10,18,34,0.96)); border: 1px solid; border-radius: 13px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
        .p-cyber .ct { display: flex; justify-content: space-between; font-size: 10px; color: #cbd5e1; }
        .p-cyber .v { font-size: 18px; font-weight: 800; color: #f8fafc; }
        @media (max-width: 480px) {
        .g-mush, .g-fut { grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); }
        .g-cyber, .g-tech { grid-template-columns: repeat(2, 1fr); }
        .p-tech .th, .p-cyber .ct { font-size: 10px; }
        .p-cyber .v { font-size: 16px; }
        }
      </style>
      <ha-card id="cardRoot">
        <div class="top">
          <div><div class="title" id="bio-title"></div><div class="sub" id="bio-sub">${tr(h, "loading")}</div></div>
          <div id="bio-stwrap"></div>
        </div>
        <div id="bio-hero"></div>
        <div id="bio-now">${renderSkeletonHtml(3)}</div>
        <div class="hist-hdr" id="hist-hdr">
          <span class="hist-title">${tr(h, "hist_charts")}</span>
          <div class="tabs"><button data-d="7">${tr(h, "d7")}</button><button data-d="30">${tr(h, "d30")}</button><button data-d="90">${tr(h, "d90")}</button><button data-d="365">${tr(h, "y1")}</button></div>
        </div>
        <div id="bio-hist"></div>
      </ha-card>`;

        this.shadowRoot.querySelectorAll("[data-d]").forEach((b) => {
            b.addEventListener("click", () => { this._days = Number(b.getAttribute("data-d")); this._selectedSleepDate = null; this._load(); });
        });
    }

    async _load() {
        const acc = this._config.account || "";
        try {
            const [bioRes, capsRes] = await Promise.all([
                this._hass.callApi("GET", withAccount(`wearablesync/biometrics?days=${this._days}`, acc)),
                this._hass.callApi("GET", withAccount("wearablesync/capabilities", acc)),
            ]);
            this._rawData = {
                days: bioRes.days || [], bio: bioRes.latest || {}, backfill_done: bioRes.backfill_done,
                caps: capsRes?.capabilities || [],
                provider: capsRes?.provider || bioRes?.provider || "",
                brand: capsRes?.brand || bioRes?.brand || "WearableSync",
                device: capsRes?.devices?.wearable_name || bioRes?.device_name || capsRes?.brand || "Wearable Device",
            };
            this._render();
        } catch (e) { console.error("Errore WearableSyncBiometricsCard:", e); showCardError(this.shadowRoot.getElementById("bio-now"), this._hass, e, () => this._load()); }
    }

    async _getSleepDetail(dateStr) {
        if (!dateStr) return null;
        const acc = this._config.account || "";
        const cKey = `${acc}::${dateStr}`;
        if (this._sleepDetailCache[cKey] !== undefined) return this._sleepDetailCache[cKey];
        try {
            const det = await this._hass.callApi("GET", withAccount(`wearablesync/sleep/${dateStr}`, acc));
            this._sleepDetailCache[cKey] = det;
            return det;
        } catch (e) {
            this._sleepDetailCache[cKey] = null;
            return null;
        }
    }

    _infoIcon(tipText) {
        if (!tipText) return "";
        return `<span class="info-btn" data-tip="${escHtml(tipText)}" title="${escHtml(tipText)}" role="button" tabindex="0">ⓘ</span>`;
    }

    _renderTileGrid(items, rows) {
        const tip7 = tr(this._hass, "vs_7d");
        const pill = (x) => renderContextPill(x.badge, x.isTrend ? tip7 : "");
        return renderMetricGrid(items, {
            style: this._style,
            sparkFn: svgSparkline,
            ringFn: svgRing,
            pillFn: pill,
            infoFn: (t) => this._infoIcon(t),
            rows,
            prefix: "bm",
            tip7,
        });
    }

    _buildEnergyPanelsHtml(lat, rows) {
        const h = this._hass;
        const isGarmin = this._rawData?.provider === "garmin";
        let out = "";

        const hasHc = lat.hybrid_charge != null || lat.hybrid_charge_wake != null || rows.some((r) => r.hybrid_charge != null);
        if (hasHc) {
            const hc = lat.hybrid_charge, wk = lat.hybrid_charge_wake;
            const drain = (hc != null && wk != null) ? (hc - wk) : null;
            const drainStr = drain != null ? `${drain >= 0 ? "+" : ""}${drain}` : "--";
            const pTitle = isGarmin ? tr(h, "body_battery") : tr(h, "hybrid_charge");
            const wTitle = isGarmin ? tr(h, "bb_peak") : tr(h, "hc_wake");
            const pTip = isGarmin ? tr(h, "tip_bb") : tr(h, "tip_hc");
            const wTip = isGarmin ? tr(h, "tip_bb_wake") : tr(h, "tip_hc_wake");
            const hcSummaryRight = hc != null
                ? `<span class="det-right"><strong style="color:var(--primary-text-color);">${hc}</strong>${renderContextPill(getMetricBadge(h, "readiness", hc))}${drain != null ? `<span style="color:${themeColor(drain < 0 ? "#f59e0b" : "#10b981", this._style)};">(${drainStr})</span>` : ""}<span>▾</span></span>`
                : `<span class="det-right">-- (${tr(h, "hc_needs_sleep")}) ▾</span>`;
            const hcItems = [
                { k: "hybrid_charge", v: hc != null ? `${hc}` : "--", l: pTitle, ico: "⚡", col: "#10b981", pct: hc || 0, badge: hc != null ? getMetricBadge(h, "readiness", hc) : null, tip: pTip },
                { k: "hybrid_charge_wake", v: wk != null ? `${wk}` : "--", l: wTitle, ico: "🌅", col: "#38bdf8", pct: wk || 0, badge: wk != null ? getMetricBadge(h, "readiness", wk) : null, tip: wTip },
                { k: null, v: drainStr, l: tr(h, "hc_drain"), ico: "📉", col: drain != null && drain < 0 ? "#f59e0b" : "#10b981", pct: Math.min(100, Math.abs(drain || 0) * 2), tip: tr(h, "tip_hc_drain") },
            ];
            out += `<details class="bio-det" id="det-hc" ${this._openHc ? "open" : ""}><summary><span class="det-left">⚡ ${pTitle}${this._infoIcon(pTip)}</span>${hcSummaryRight}</summary><div class="det-body">${this._renderTileGrid(hcItems, rows)}</div></details>`;
        }

        const hasBio = !isGarmin && (lat.biocharge_physical != null || lat.biocharge_mental != null || lat.readiness != null);
        if (hasBio) {
            const physShort = tr(h, "bio_phys").replace(/biocharge\s*/i, "").trim();
            const mentShort = tr(h, "bio_ment").replace(/biocharge\s*/i, "").trim();
            const sumParts = [];
            if (lat.biocharge_physical != null) sumParts.push(`${physShort} ${lat.biocharge_physical}%`);
            if (lat.biocharge_mental != null) sumParts.push(`${mentShort} ${lat.biocharge_mental}%`);
            if (lat.readiness != null) sumParts.push(`${tr(h, "readiness")} ${escHtml(lat.readiness)}`);
            const bioItems = [
                { k: "biocharge_physical", v: lat.biocharge_physical != null ? `${lat.biocharge_physical}%` : null, l: tr(h, "bio_phys"), ico: "🔋", col: "#10b981", pct: lat.biocharge_physical || 0, badge: getMetricBadge(h, "biocharge_physical", lat.biocharge_physical), tip: tr(h, "tip_bio_phys") },
                { k: "biocharge_mental", v: lat.biocharge_mental != null ? `${lat.biocharge_mental}%` : null, l: tr(h, "bio_ment"), ico: "🧠", col: "#a855f7", pct: lat.biocharge_mental || 0, badge: getMetricBadge(h, "biocharge_mental", lat.biocharge_mental), tip: tr(h, "tip_bio_ment") },
                { k: "readiness", v: lat.readiness != null ? escHtml(lat.readiness) : null, l: tr(h, "readiness"), ico: "⚡", col: "#22d3ee", pct: lat.readiness || 0, badge: getMetricBadge(h, "readiness", lat.readiness), tip: tr(h, "tip_readiness") },
            ].filter((x) => x.v != null);
            out += `<details class="bio-det" id="det-bio" ${this._openBio ? "open" : ""}><summary><span class="det-left">🔋 BioCharge${this._infoIcon(tr(h, "tip_bio_phys"))}</span><span class="det-right">${sumParts.join(" • ")} ▾</span></summary><div class="det-body">${this._renderTileGrid(bioItems, rows)}</div></details>`;
        }

        return out;
    }

    _buildSleepDetailHtml(sleepRows, selSleep, includeHypno = true) {
        const h = this._hass;
        if (!selSleep || !selSleep.sleep_total_min) {
            return `<div class="sleep-detail" style="font-size:12px; color:var(--secondary-text-color); text-align:center;">${tr(h, "no_sleep")}</div>`;
        }
        const tot = selSleep.sleep_total_min + (selSleep.sleep_awake_min || 0) || 1;
        const dp = selSleep.sleep_deep_min || 0, lt = selSleep.sleep_light_min || 0, rm = selSleep.sleep_rem_min || 0, wk = selSleep.sleep_awake_min || 0;
        const idx = sleepRows.findIndex((x) => x.date_str === selSleep.date_str);
        const navBtns = sleepRows.length > 1 ? `<button class="snav" id="slp-prev" ${idx <= 0 ? "disabled" : ""}>◀</button><button class="snav" id="slp-next" ${idx >= sleepRows.length - 1 ? "disabled" : ""}>▶</button>` : "";
        const cDp = themeColor("#6366f1", this._style);
        const cLt = themeColor("#38bdf8", this._style);
        const cRm = themeColor("#a855f7", this._style);
        const cWk = themeColor("#f59e0b", this._style);
        const hrCol = themeColor("#f43f5e", this._style);
        const rpCol = themeColor("#22c55e", this._style);
        const hypHtml = selSleep.sleep_hypopnea != null
            ? `<span><i class="dot" style="background:${hrCol}"></i>${tr(h, "hypopnea")}: ${selSleep.sleep_hypopnea} ${tr(h, "hypopnea_unit")}</span>`
            : "";
        const hypnoPanel = includeHypno
            ? `<details class="bio-det" id="det-hypno" style="margin-top:10px; margin-bottom:0;" ${this._openHypno ? "open" : ""}>
            <summary><span class="det-left">🌙 ${tr(h, "sleep_hypno")} (${escHtml(fmtShortDate(selSleep.date_str))})</span><span class="det-right"><button class="fs-btn" id="hypno-fs-btn" style="padding:1px 7px; font-size:11px;">⤢</button><span>▾</span></span></summary>
            <div class="det-body">
              <div class="tpills" style="margin-bottom:6px;">
                <button class="tpill ${this._showSleepHr ? "on" : ""}" id="hypno-hr-btn" style="color:${hrCol};">${this._showSleepHr ? "✓ " : "+ "}❤️ ${tr(h, "sleep_hr")}</button>
                <button class="tpill ${this._showSleepResp ? "on" : ""}" id="hypno-resp-btn" style="color:${rpCol};">${this._showSleepResp ? "✓ " : "+ "}🫁 ${tr(h, "sleep_resp")}</button>
              </div>
              <div id="hypno-svg-box" style="min-height:90px;">${renderSkeletonHtml(2)}</div>
            </div>
           </details>`
            : "";
        return `<div class="sleep-detail"><div class="sec-h" style="margin-bottom:4px;"><span>${tr(h, "night_of")} ${escHtml(fmtShortDate(selSleep.date_str))} (${escHtml(selSleep.sleep_start || "?")} → ${escHtml(selSleep.sleep_end || "?")})</span><span style="display:flex; align-items:center; gap:6px;"><strong>${fmtHm(selSleep.sleep_total_min)}</strong>${selSleep.sleep_score ? ` • ${tr(h, "score_short")} ${selSleep.sleep_score} ${renderContextPill(getMetricBadge(h, "sleep_score", selSleep.sleep_score))}` : ""} ${navBtns}</span></div><div class="sleep-bar"><div style="width:${(dp / tot) * 100}%; background:${cDp};"></div><div style="width:${(lt / tot) * 100}%; background:${cLt};"></div><div style="width:${(rm / tot) * 100}%; background:${cRm};"></div><div style="width:${(wk / tot) * 100}%; background:${cWk};"></div></div><div class="sleep-leg"><span><i class="dot" style="background:${cDp}"></i>${tr(h, "deep")}: ${fmtHm(dp)}</span><span><i class="dot" style="background:${cLt}"></i>${tr(h, "light")}: ${fmtHm(lt)}</span><span><i class="dot" style="background:${cRm}"></i>${tr(h, "rem")}: ${fmtHm(rm)}</span><span><i class="dot" style="background:${cWk}"></i>${tr(h, "awake")}: ${wk}m</span>${hypHtml}</div>${hypnoPanel}</div>`;
    }

    async _drawHypnoBox(box, selSleep, large = false) {
        if (!box || !selSleep?.date_str) return;
        const det = await this._getSleepDetail(selSleep.date_str);
        renderHypnogramSvg(box, det, selSleep, this._showSleepHr, this._showSleepResp, large, this._style, this._hass);
    }

    _bindInfoButtons(scope) {
        scope.querySelectorAll(".info-btn").forEach((el) => {
            const showTip = (e) => {
                e.preventDefault();
                e.stopPropagation();
                const txt = el.getAttribute("data-tip");
                const box = this.shadowRoot.getElementById("bio-tipbox");
                const txtEl = this.shadowRoot.getElementById("bio-tiptxt");
                if (!box || !txtEl || !txt) return;
                if (box.classList.contains("show") && txtEl.textContent === txt) {
                    box.classList.remove("show");
                } else {
                    txtEl.textContent = txt;
                    box.classList.add("show");
                }
            };
            el.addEventListener("click", showTip);
            el.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") showTip(e);
            });
        });
    }

    _render() {
        const r = this.shadowRoot, st = this._style, h = this._hass;
        r.getElementById("cardRoot").className = `style-${st}`;
        r.querySelectorAll("[data-d]").forEach((b) => b.classList.toggle("active", Number(b.getAttribute("data-d")) === this._days));
        if (!this._rawData) return;

        const c = this._config, lat = this._rawData.bio || {}, rows = this._rawData.days || [];
        const imp = isImperial(h, c.unit_system);
        const isGarmin = this._rawData.provider === "garmin";
        const isXiaomi = this._rawData.provider === "xiaomi";
        const devKind = c.device_icon && c.device_icon !== "auto" ? c.device_icon : inferDeviceKind(this._rawData.device);
        r.getElementById("bio-title").innerHTML = `${renderDeviceSvg(devKind, 30, st === "cyber" || st === "futuristic")}<span>${escHtml(this._rawData.device)}</span>`;

        const stWrap = r.getElementById("bio-stwrap");
        if (c.show_style_switcher && !c.hide_controls) {
            stWrap.innerHTML = `<div style="display:flex; gap:6px; align-items:center;"><select id="stSel">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${st === k ? "selected" : ""}>${l}</option>`).join("")}</select><button id="bio-ref" title="${tr(h, "refresh")}">↻</button></div>`;
            stWrap.querySelector("#stSel").addEventListener("change", (e) => { this._style = e.target.value; this._render(); });
            stWrap.querySelector("#bio-ref").addEventListener("click", async (e) => {
                const btn = e.currentTarget;
                if (btn) { btn.disabled = true; btn.textContent = "⌛"; }
                this._sleepDetailCache = {};
                try { await this._hass.callApi("POST", withAccount("wearablesync/refresh", this._config.account)); } catch (err) { }
                await this._load();
                if (btn) { btn.disabled = false; btn.textContent = "↻"; }
            });
        } else stWrap.innerHTML = "";

        const archTxt = this._rawData.backfill_done ? `${rows.length} ${tr(h, "days_arch")}` : `${tr(h, "syncing_arch")} (${rows.length})...`;
        r.getElementById("bio-sub").innerHTML = `${escHtml(this._rawData.brand)} • ${archTxt} • ${formatSyncStatus(h, lat.date_str)}`;

        const heroEl = r.getElementById("bio-hero");
        if (st === "cyber" || st === "editorial") {
            const steps = lat.steps ?? 0, goal = lat.step_goal || 8000, pct = Math.min(100, Math.round((steps / goal) * 100));
            const heroVal = lat.hybrid_charge != null ? `${lat.hybrid_charge}` : (lat.readiness != null ? `${escHtml(lat.readiness)}` : `${steps.toLocaleString()}`);
            const heroSub = lat.hybrid_charge != null
                ? (isGarmin ? tr(h, "body_battery") : tr(h, "hybrid_charge"))
                : (lat.readiness != null ? (isGarmin ? tr(h, "tr_readiness") : tr(h, "readiness")) : `${tr(h, "steps")} (${pct}%)`);
            heroEl.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; gap:10px;"><span style="font-size:11px; color:var(--secondary-text-color); text-transform:uppercase; letter-spacing:0.6px;">${tr(h, "health_rec")} • ${escHtml(this._rawData.brand)}</span>${cyberHeroArc(lat.hybrid_charge ?? lat.readiness ?? pct, heroVal, heroSub, "#22d3ee", st)}</div><div class="cy-div"></div>`;
        } else heroEl.innerHTML = "";

        let nowHtml = "";
        if (c.show_today_activity && (lat.steps != null || lat.calories != null)) {
            const steps = lat.steps ?? 0, goal = lat.step_goal || 8000, pct = Math.min(100, Math.round((steps / goal) * 100));
            const barCol = st === "cyber" ? "linear-gradient(90deg, #10b981, #22d3ee)" : themeColor("#10b981", st);
            const actItems = [
                { k: "steps", v: steps.toLocaleString(), l: tr(h, "steps"), ico: "👟", col: "#10b981", pct, isTrend: true, badge: steps > 0 ? calcDelta7d(rows, "steps", steps, lat.date_str, { higherIsGood: true, isPct: true, minAbs: 2 }) : null },
                { k: "distance_km", v: lat.distance_km != null ? fmtDist(lat.distance_km, imp) : "-", l: tr(h, "dist"), ico: "📍", col: "#38bdf8", pct: Math.min(100, (lat.distance_km || 0) * 10) },
                { k: "calories", v: lat.calories != null ? `${lat.calories} kcal` : "-", l: tr(h, "calories"), ico: "🔥", col: "#f59e0b", pct: Math.min(100, Math.round(((lat.calories || 0) / 500) * 100)) },
                { k: "active_min", v: lat.active_min != null ? `${lat.active_min} min` : "-", l: tr(h, "act_min"), ico: "⏱️", col: "#a855f7", pct: Math.min(100, Math.round(((lat.active_min || 0) / 30) * 100)) },
            ];
            nowHtml += `<div class="sec"><div class="sec-h"><span>${tr(h, "act_today")} (${escHtml(fmtShortDate(lat.date_str))})</span><span>${steps.toLocaleString()} / ${goal.toLocaleString()} (${pct}%)</span></div><div class="prog-bg"><div class="prog-fill" style="width:${pct}%; background:${barCol};"></div></div>${this._renderTileGrid(actItems, rows)}</div>`;
        }

        if (c.show_today_recovery) {
            const skinTempStr = lat.skin_temp_delta != null
                ? (() => {
                    const dv = imp ? Number((lat.skin_temp_delta * 1.8).toFixed(1)) : lat.skin_temp_delta;
                    return `${dv > 0 ? "+" : ""}${dv}${imp ? "°F" : "°C"}`;
                })()
                : null;
            const energyHtml = this._buildEnergyPanelsHtml(lat, rows);
            const recs = [
                { k: "readiness", v: isGarmin && lat.readiness != null ? escHtml(lat.readiness) : null, l: tr(h, "tr_readiness"), ico: "🎯", col: "#22d3ee", pct: lat.readiness || 0, badge: getMetricBadge(h, "readiness", lat.readiness), tip: tr(h, "tip_tr") },
                { k: "skin_temp_delta", v: skinTempStr, l: tr(h, "skin_temp"), ico: "🌡️", col: "#fb7185", pct: 60, tip: tr(h, "tip_skin_temp") },
                { k: null, v: lat.emotion_label != null ? escHtml(lat.emotion_label) : null, l: tr(h, "emotion"), ico: "😌", col: "#c084fc", pct: 70 },
                { k: "stress_avg", v: lat.stress_current ?? lat.stress_avg, l: lat.stress_current != null ? tr(h, "stress_cur") : tr(h, "stress_avg"), ico: "🌀", col: "#f59e0b", pct: lat.stress_current ?? lat.stress_avg ?? 0, badge: getMetricBadge(h, "stress_avg", lat.stress_current ?? lat.stress_avg), tip: tr(h, "tip_stress") },
                { k: "stress_max", v: lat.stress_max != null ? `${lat.stress_min ?? "-"} / ${lat.stress_max}` : null, l: tr(h, "stress_mm"), ico: "📈", col: "#f97316", pct: lat.stress_max || 0, tip: tr(h, "tip_stress") },
                { k: "hrv_avg", v: lat.hrv_avg != null ? `${lat.hrv_avg} ms` : null, l: tr(h, "hrv_avg"), ico: "〰️", col: "#10b981", pct: Math.min(100, lat.hrv_avg || 0), isTrend: true, badge: calcDelta7d(rows, "hrv_avg", lat.hrv_avg, lat.date_str, { higherIsGood: true, isPct: true, minAbs: 2 }), tip: tr(h, "tip_hrv") },
                { k: "hrv_last", v: lat.hrv_last != null ? `${lat.hrv_last} ms` : null, l: tr(h, "hrv_last"), ico: "💓", col: "#34d399", pct: Math.min(100, lat.hrv_last || 0), tip: tr(h, "tip_hrv") },
                { k: "resting_hr", v: lat.resting_hr != null ? `${lat.resting_hr} bpm` : null, l: tr(h, "rhr"), ico: "❤️", col: "#ef4444", pct: Math.min(100, lat.resting_hr || 0), isTrend: true, badge: calcDelta7d(rows, "resting_hr", lat.resting_hr, lat.date_str, { higherIsGood: false, isPct: false, unit: "bpm", minAbs: 1 }), tip: tr(h, "tip_rhr") },
                { k: "lactate_hr", v: lat.lactate_hr != null ? `${lat.lactate_hr} bpm` : null, l: tr(h, "lactate"), ico: "🔥", col: "#f43f5e", pct: 85 },
                { k: "pai_total", v: lat.pai_total, l: isXiaomi ? tr(h, "vitality") : tr(h, "pai"), ico: "🛡️", col: "#ec4899", pct: Math.min(100, lat.pai_total || 0), badge: getMetricBadge(h, "pai_total", lat.pai_total), tip: isXiaomi ? tr(h, "tip_vitality") : tr(h, "tip_pai") },
                { k: "spo2", v: lat.spo2 != null ? `${lat.spo2}%` : null, l: tr(h, "spo2"), ico: "🫁", col: "#14b8a6", pct: lat.spo2 || 0, badge: getMetricBadge(h, "spo2", lat.spo2), tip: tr(h, "tip_spo2") },
            ].filter((x) => x.v != null);
            if (energyHtml || recs.length) {
                const tipHtml = `<div class="tip-box" id="bio-tipbox"><span id="bio-tiptxt"></span><button id="bio-tipx" style="padding:1px 7px; font-size:11px; flex-shrink:0;">✕</button></div>`;
                nowHtml += `<div class="sec"><div class="sec-h"><span>${tr(h, "health_rec")}</span></div>${tipHtml}${energyHtml}${recs.length ? this._renderTileGrid(recs, rows) : ""}</div>`;
            }
        }
        const nowEl = r.getElementById("bio-now");
        nowEl.innerHTML = nowHtml;
        this._bindInfoButtons(nowEl);
        nowEl.querySelector("#bio-tipx")?.addEventListener("click", () => {
            nowEl.querySelector("#bio-tipbox")?.classList.remove("show");
        });
        nowEl.querySelector("#det-hc")?.addEventListener("toggle", (e) => { this._openHc = e.target.open; });
        nowEl.querySelector("#det-bio")?.addEventListener("toggle", (e) => { this._openBio = e.target.open; });

        const showAnyHist = c.show_steps_chart || c.show_sleep_chart || c.show_trends_chart;
        r.getElementById("hist-hdr").style.display = showAnyHist ? "flex" : "none";
        const tabsEl = r.querySelector("#hist-hdr .tabs");
        if (tabsEl) tabsEl.style.display = c.hide_controls ? "none" : "flex";
        const histEl = r.getElementById("bio-hist");
        let histHtml = "";

        const hasSteps = c.show_steps_chart && rows.some((x) => x.steps != null);
        if (hasSteps) {
            const avgSteps = Math.round(rows.reduce((a, b) => a + (b.steps || 0), 0) / Math.max(1, rows.length));
            histHtml += `<div class="sec"><div class="sec-h"><span>${tr(h, "steps_hist")}</span><span style="display:flex; align-items:center; gap:8px;"><span>${tr(h, "avg_lbl")}: ${avgSteps.toLocaleString()}</span><button class="fs-btn" id="steps-fs-btn">⤢</button></span></div><div id="steps-svg-box"></div></div>`;
        }

        const sleepRows = rows.filter((x) => (x.sleep_total_min || 0) > 0);
        const selSleep = (() => {
            if (!this._selectedSleepDate || !sleepRows.some((x) => x.date_str === this._selectedSleepDate)) {
                this._selectedSleepDate = sleepRows.length ? sleepRows[sleepRows.length - 1].date_str : null;
            }
            return sleepRows.find((x) => x.date_str === this._selectedSleepDate) || (lat.sleep_total_min ? lat : null);
        })();
        if (c.show_sleep_chart) {
            const avgSlp = sleepRows.length ? sleepRows.reduce((a, b) => a + b.sleep_total_min, 0) / sleepRows.length : 0;
            histHtml += `<div class="sec"><div class="sec-h"><span>${this._sleepTab === "regularity" ? tr(h, "sleep_reg") : tr(h, "sleep_hist")}</span><span style="display:flex; align-items:center; gap:6px;"><button class="snav ${this._sleepTab === "duration" ? "active" : ""}" id="slp-tab-dur">${tr(h, "dur_tab")}</button><button class="snav ${this._sleepTab === "regularity" ? "active" : ""}" id="slp-tab-reg">${tr(h, "reg_tab")}</button><span>${sleepRows.length ? fmtHm(avgSlp) : "-"}</span><button class="fs-btn" id="sleep-fs-btn">⤢</button></span></div><div id="sleep-svg-box"></div>${this._buildSleepDetailHtml(sleepRows, selSleep, true)}</div>`;
        }

        const metas = this._metas();
        if (c.show_trends_chart) {
            const avail = metas.filter((m) => rows.some((x) => x[m.key] != null));
            if (avail.length) {
                histHtml += `<div class="sec"><div class="sec-h"><span>${tr(h, "trends_title")}</span><button class="fs-btn" id="bio-fs-btn">⤢</button></div><div class="tpills">${avail.map((m) => `<button class="tpill ${this._activeTrends.has(m.key) ? "on" : ""}" data-bk="${m.key}" style="color:${themeColor(m.color, st)};">${this._activeTrends.has(m.key) ? "✓ " : "+ "}${m.label}</button>`).join("")}</div><div id="bio-trend-chart"></div></div>`;
            }
        }

        histEl.innerHTML = histHtml;
        if (hasSteps) {
            renderStepsSvg(histEl.querySelector("#steps-svg-box"), rows, false, st, h, imp);
            histEl.querySelector("#steps-fs-btn")?.addEventListener("click", () => this._openStepsModal(rows, imp));
        }
        if (c.show_sleep_chart) {
            const slpBox = histEl.querySelector("#sleep-svg-box");
            if (this._sleepTab === "regularity") {
                renderSleepRegularitySvg(slpBox, rows, this._selectedSleepDate, (ds) => { this._selectedSleepDate = ds; this._render(); }, false, st);
            } else {
                renderSleepSvg(slpBox, rows, this._selectedSleepDate, (ds) => { this._selectedSleepDate = ds; this._render(); }, false, st, h);
            }
            histEl.querySelector("#slp-tab-dur")?.addEventListener("click", () => { this._sleepTab = "duration"; this._render(); });
            histEl.querySelector("#slp-tab-reg")?.addEventListener("click", () => { this._sleepTab = "regularity"; this._render(); });
            histEl.querySelector("#sleep-fs-btn")?.addEventListener("click", () => this._openSleepModal(rows, sleepRows, lat));
            histEl.querySelector("#slp-prev")?.addEventListener("click", () => {
                const idx = sleepRows.findIndex((x) => x.date_str === this._selectedSleepDate);
                if (idx > 0) { this._selectedSleepDate = sleepRows[idx - 1].date_str; this._render(); }
            });
            histEl.querySelector("#slp-next")?.addEventListener("click", () => {
                const idx = sleepRows.findIndex((x) => x.date_str === this._selectedSleepDate);
                if (idx >= 0 && idx + 1 < sleepRows.length) { this._selectedSleepDate = sleepRows[idx + 1].date_str; this._render(); }
            });

            const detHypno = histEl.querySelector("#det-hypno");
            const hypnoBox = histEl.querySelector("#hypno-svg-box");
            if (detHypno && hypnoBox && selSleep) {
                if (this._openHypno) this._drawHypnoBox(hypnoBox, selSleep, false);
                detHypno.addEventListener("toggle", (e) => {
                    this._openHypno = e.target.open;
                    if (this._openHypno) this._drawHypnoBox(hypnoBox, selSleep, false);
                });
                histEl.querySelector("#hypno-hr-btn")?.addEventListener("click", () => {
                    this._showSleepHr = !this._showSleepHr;
                    this._openHypno = true;
                    this._render();
                });
                histEl.querySelector("#hypno-resp-btn")?.addEventListener("click", () => {
                    this._showSleepResp = !this._showSleepResp;
                    this._openHypno = true;
                    this._render();
                });
                histEl.querySelector("#hypno-fs-btn")?.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this._openHypnoModal(selSleep);
                });
            }
        }
        if (c.show_trends_chart) {
            const chartBox = histEl.querySelector("#bio-trend-chart");
            if (chartBox) {
                renderMultiTrendSvg(chartBox, rows, metas, this._activeTrends, "date_str", fmtShortDate, false, st, tr(h, "no_hist"));
                histEl.querySelectorAll("[data-bk]").forEach((btn) => btn.addEventListener("click", () => {
                    const k = btn.getAttribute("data-bk");
                    if (this._activeTrends.has(k) && this._activeTrends.size > 1) this._activeTrends.delete(k);
                    else this._activeTrends.add(k);
                    this._render();
                }));
                histEl.querySelector("#bio-fs-btn")?.addEventListener("click", () => this._openTrendsModal(rows));
            }
        }
    }

    _openStepsModal(rows, imp = false) {
        const h = this._hass, { box, close } = openWearableSyncModal(this._style);
        box.innerHTML = `<div class="zm-head"><strong style="font-size:15px;">${tr(h, "steps_hist")} (${rows.length})</strong><button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button></div><div class="zm-body" id="zm-s"></div>`;
        box.querySelector("#zm-x").addEventListener("click", close);
        renderStepsSvg(box.querySelector("#zm-s"), rows, true, this._style, h, imp);
    }

    _openSleepModal(rows, sleepRows, lat) {
        const h = this._hass, { box, close } = openWearableSyncModal(this._style);
        const avgSlp = sleepRows.length ? sleepRows.reduce((a, b) => a + b.sleep_total_min, 0) / sleepRows.length : 0;
        const renderInside = () => {
            const selSleep = sleepRows.find((x) => x.date_str === this._selectedSleepDate) || (lat.sleep_total_min ? lat : null);
            box.innerHTML = `<div class="zm-head"><div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;"><strong style="font-size:15px;">${this._sleepTab === "regularity" ? tr(h, "sleep_reg") : tr(h, "sleep_hist")} • ${tr(h, "avg_lbl")}: ${sleepRows.length ? fmtHm(avgSlp) : "-"}</strong><button class="zm-pill ${this._sleepTab === "duration" ? "on" : ""}" id="zm-sdur">${tr(h, "dur_tab")}</button><button class="zm-pill ${this._sleepTab === "regularity" ? "on" : ""}" id="zm-sreg">${tr(h, "reg_tab")}</button></div><button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button></div><div class="zm-body" id="zm-slp"></div>${this._buildSleepDetailHtml(sleepRows, selSleep, false)}`;
            box.querySelector("#zm-x").addEventListener("click", close);
            box.querySelector("#zm-sdur").addEventListener("click", () => { this._sleepTab = "duration"; renderInside(); this._render(); });
            box.querySelector("#zm-sreg").addEventListener("click", () => { this._sleepTab = "regularity"; renderInside(); this._render(); });
            if (this._sleepTab === "regularity") {
                renderSleepRegularitySvg(box.querySelector("#zm-slp"), rows, this._selectedSleepDate, (ds) => { this._selectedSleepDate = ds; renderInside(); this._render(); }, true, this._style);
            } else {
                renderSleepSvg(box.querySelector("#zm-slp"), rows, this._selectedSleepDate, (ds) => { this._selectedSleepDate = ds; renderInside(); this._render(); }, true, this._style, h);
            }
            box.querySelector("#slp-prev")?.addEventListener("click", () => {
                const idx = sleepRows.findIndex((x) => x.date_str === this._selectedSleepDate);
                if (idx > 0) { this._selectedSleepDate = sleepRows[idx - 1].date_str; renderInside(); this._render(); }
            });
            box.querySelector("#slp-next")?.addEventListener("click", () => {
                const idx = sleepRows.findIndex((x) => x.date_str === this._selectedSleepDate);
                if (idx >= 0 && idx + 1 < sleepRows.length) { this._selectedSleepDate = sleepRows[idx + 1].date_str; renderInside(); this._render(); }
            });
        };
        renderInside();
    }

    _openHypnoModal(selSleep) {
        if (!selSleep) return;
        const h = this._hass, { box, close } = openWearableSyncModal(this._style);
        const hrCol = themeColor("#f43f5e", this._style), rpCol = themeColor("#22c55e", this._style);
        const renderInside = () => {
            box.innerHTML = `<div class="zm-head"><div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;"><strong style="font-size:15px;">🌙 ${escHtml(fmtShortDate(selSleep.date_str))} (${escHtml(selSleep.sleep_start || "?")} → ${escHtml(selSleep.sleep_end || "?")})</strong><button class="zm-pill ${this._showSleepHr ? "on" : ""}" id="zm-hhr" style="color:${hrCol};">${this._showSleepHr ? "✓ " : "+ "}❤️ ${tr(h, "sleep_hr")}</button><button class="zm-pill ${this._showSleepResp ? "on" : ""}" id="zm-hrp" style="color:${rpCol};">${this._showSleepResp ? "✓ " : "+ "}🫁 ${tr(h, "sleep_resp")}</button></div><button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button></div><div class="zm-body" id="zm-hypno">${renderSkeletonHtml(2)}</div>`;
            box.querySelector("#zm-x").addEventListener("click", close);
            box.querySelector("#zm-hhr").addEventListener("click", () => { this._showSleepHr = !this._showSleepHr; renderInside(); this._render(); });
            box.querySelector("#zm-hrp").addEventListener("click", () => { this._showSleepResp = !this._showSleepResp; renderInside(); this._render(); });
            this._drawHypnoBox(box.querySelector("#zm-hypno"), selSleep, true);
        };
        renderInside();
    }

    _openTrendsModal(rows) {
        const h = this._hass, metas = this._metas(), avail = metas.filter((m) => rows.some((x) => x[m.key] != null));
        const { box, close } = openWearableSyncModal(this._style);
        const renderInside = () => {
            box.innerHTML = `<div class="zm-head"><div style="display:flex; flex-wrap:wrap; gap:6px; flex:1 1 auto;">${avail.map((m) => `<button class="zm-pill ${this._activeTrends.has(m.key) ? "on" : ""}" data-mk="${m.key}" style="color:${themeColor(m.color, this._style)};">${this._activeTrends.has(m.key) ? "✓ " : "+ "}${m.label}</button>`).join("")}</div><button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button></div><div class="zm-body" id="zm-chart"></div>`;
            box.querySelector("#zm-x").addEventListener("click", close);
            renderMultiTrendSvg(box.querySelector("#zm-chart"), rows, metas, this._activeTrends, "date_str", fmtShortDate, true, this._style, tr(h, "no_hist"));
            box.querySelectorAll("[data-mk]").forEach((b) => b.addEventListener("click", () => {
                const k = b.getAttribute("data-mk");
                if (this._activeTrends.has(k) && this._activeTrends.size > 1) this._activeTrends.delete(k);
                else this._activeTrends.add(k);
                renderInside(); this._render();
            }));
        };
        renderInside();
    }
}

class WearableSyncBiometricsCardEditor extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_BIO_CFG };
        this._rendered = false;
        this._accOptions = null;
        this._accLoaded = false;
        this._accLoading = false;
    }
    set hass(hass) {
        const lang = hass?.language;
        this._hass = hass;
        if (!this._rendered || this._lastLang !== lang) {
            this._lastLang = lang;
            this._accLoaded = false;
            this._render();
        }
        this._ensureAccounts();
    }
    setConfig(config) { this._config = { ...DEFAULT_BIO_CFG, ...(config || {}) }; this._render(); }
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
    _render() {
        this._rendered = true;
        const c = this._config, h = this._hass;
        const toggles = [
            ["show_style_switcher", tr(h, "show_switcher")], ["show_today_activity", tr(h, "act_today")],
            ["hide_controls", tr(h, "hide_controls")],
            ["show_today_recovery", tr(h, "health_rec")], ["show_steps_chart", tr(h, "steps_hist")],
            ["show_sleep_chart", tr(h, "sleep_hist")], ["show_trends_chart", tr(h, "trends_title")],
        ];
        this.shadowRoot.innerHTML = `
      <style>.ed { display: flex; flex-direction: column; gap: 10px; } .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; } select { padding: 6px 8px; border-radius: 6px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); min-width: 150px; } input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--primary-color); }</style>
      <div class="ed">
        <div class="row"><label>${tr(h, "account_lbl")}</label><select id="account">${buildAccountOptionsHtml(h, this._accOptions, c.account)}</select></div>
        <div class="row"><label>${tr(h, "style")}</label><select id="theme_style">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${c.theme_style === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "device_icon")}</label><select id="device_icon">${DEVICE_ICON_OPTIONS.map(([k, l]) => `<option value="${k}" ${c.device_icon === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "unit_system")}</label><select id="unit_system">${getUnitOptions(h).map(([k, l]) => `<option value="${k}" ${c.unit_system === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "hist_charts")}</label><select id="default_days">${[[7, tr(h, "d7")], [30, tr(h, "d30")], [90, tr(h, "d90")], [365, tr(h, "y1")]].map(([v, l]) => `<option value="${v}" ${Number(c.default_days) === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        ${toggles.map(([k, l]) => `<label class="row" style="cursor:pointer;"><span>${l}</span><input type="checkbox" data-k="${k}" ${c[k] ? "checked" : ""}/></label>`).join("")}
      </div>`;
        ["account", "theme_style", "device_icon", "unit_system"].forEach((id) => this.shadowRoot.getElementById(id).addEventListener("change", (e) => this._emit({ ...this._config, [id]: e.target.value })));
        this.shadowRoot.getElementById("default_days").addEventListener("change", (e) => this._emit({ ...this._config, default_days: Number(e.target.value) }));
        this.shadowRoot.querySelectorAll("input[data-k]").forEach((cb) => cb.addEventListener("change", (e) => this._emit({ ...this._config, [e.target.getAttribute("data-k")]: e.target.checked })));
    }
}

if (!customElements.get("wearablesync-biometrics-card-editor")) customElements.define("wearablesync-biometrics-card-editor", WearableSyncBiometricsCardEditor);
if (!customElements.get("wearablesync-biometrics-card")) customElements.define("wearablesync-biometrics-card", WearableSyncBiometricsCard);