/** Grafici SVG condivisi per WearableSync Cards (con adattamento automatico al tema). */
import { themeColor } from "./themes.js";

export function svgRing(pct, color, size = 46, glow = false, style = "zepp") {
    const c = themeColor(color, style);
    const p = Math.max(0, Math.min(100, pct || 0)), r = 18, circ = 2 * Math.PI * r, dash = (p / 100) * circ;
    const filt = glow && style !== "editorial" ? `filter:drop-shadow(0 0 6px ${c});` : "";
    return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" style="flex-shrink:0; ${filt}"><circle cx="22" cy="22" r="${r}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="4"/><circle cx="22" cy="22" r="${r}" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 22 22)"/><text x="22" y="25" text-anchor="middle" fill="currentColor" font-size="10" font-weight="700">${Math.round(p)}%</text></svg>`;
}

export function svgSparkline(values, color, id, style = "cyber") {
    const c = themeColor(color, style);
    const isEd = style === "editorial";
    const pts = (values || []).filter((v) => v != null && !Number.isNaN(Number(v))).map(Number);
    if (pts.length < 2) {
        const bg = isEd ? `${c}33` : `linear-gradient(90deg, ${c}44, ${c})`;
        const sh = isEd ? "" : `box-shadow:0 0 8px ${c}66;`;
        return `<div style="height:24px; display:flex; align-items:center;"><div style="width:100%; height:4px; border-radius:99px; background:${bg}; ${sh}"></div></div>`;
    }
    const minV = Math.min(...pts), maxV = Math.max(...pts), span = Math.max(0.5, maxV - minV), W = 140, H = 28, P = 3;
    const coords = pts.map((v, i) => [(i / (pts.length - 1)) * W, H - P - ((v - minV) / span) * (H - P * 2)].map((n) => n.toFixed(1)));
    const lineD = coords.map((pt, i) => `${i === 0 ? "M" : "L"}${pt[0]},${pt[1]}`).join(" ");
    const areaD = `${lineD} L${W},${H} L0,${H} Z`, last = coords[coords.length - 1];
    const lineFilt = isEd ? "" : `style="filter:drop-shadow(0 0 4px ${c});"`;
    const opTop = isEd ? "0.22" : "0.45";
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%; height:26px; display:block; overflow:visible;"><defs><linearGradient id="sp_${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${c}" stop-opacity="${opTop}"/><stop offset="100%" stop-color="${c}" stop-opacity="0.0"/></linearGradient></defs><path d="${areaD}" fill="url(#sp_${id})"/><path d="${lineD}" fill="none" stroke="${c}" stroke-width="1.8" ${lineFilt}/><circle cx="${last[0]}" cy="${last[1]}" r="2.4" fill="#fff" stroke="${c}" stroke-width="1.5"/></svg>`;
}

export function cyberHeroArc(pct, mainText, subText, accent = "#22d3ee", style = "cyber") {
    const c = themeColor(accent, style);
    const isEd = style === "editorial";
    const p = Math.max(0, Math.min(100, pct || 0)), cx = 62, cy = 48, r = 38;
    const aEnd = Math.PI - (p / 100) * Math.PI, xEnd = cx + r * Math.cos(aEnd), yEnd = cy - r * Math.sin(aEnd);
    const trackCol = isEd ? "#e5dfd3" : "rgba(148,163,184,0.22)";
    const filt = isEd ? "" : `style="filter:drop-shadow(0 0 6px ${c});"`;
    const valCol = isEd ? "#2b2925" : c;
    const valSh = isEd ? "" : `text-shadow: 0 0 12px ${c}88;`;
    const subCol = isEd ? "#78736a" : "#94a3b8";
    return `<div style="text-align:right; display:flex; align-items:center; gap:10px;"><svg width="74" height="42" viewBox="0 0 124 62" style="overflow:visible;"><path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="${trackCol}" stroke-width="7" stroke-linecap="round"/><path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${xEnd.toFixed(1)} ${yEnd.toFixed(1)}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" ${filt}/><circle cx="${xEnd.toFixed(1)}" cy="${yEnd.toFixed(1)}" r="4" fill="#fff" stroke="${c}" stroke-width="1.5"/></svg><div><div style="font-size:22px; font-weight:800; color:${valCol}; ${valSh} line-height:1;">${mainText}</div><div style="font-size:10px; color:${subCol}; margin-top:2px;">${subText}</div></div></div>`;
}

export function renderMultiTrendSvg(container, rows, metas, activeKeys, labelKey = "date_str", fmtLbl = (s) => s, large = false, style = "zepp", emptyMsg = "No historical data") {
    const activeMeta = metas.filter((m) => activeKeys.has(m.key) && rows.some((r) => r[m.key] != null));
    if (!activeMeta.length || !rows.length) {
        container.innerHTML = `<div style="text-align:center; padding:18px; font-size:12px; color:#94a3b8;">${emptyMsg}</div>`;
        return;
    }

    const isGlow = style === "futuristic" || style === "cyber";
    const isSoftArea = isGlow || style === "editorial";
    const isTech = style === "tech";
    const W = large ? 940 : 560, H = large ? 380 : 195, L = 48, R = 14, T = 16, B = 26, pw = W - L - R, ph = H - T - B, n = rows.length;
    const xOf = (idx) => L + (n > 1 ? (idx / (n - 1)) * pw : pw / 2);

    const defs = [];
    const paths = activeMeta.map((m, mIdx) => {
        const cCol = themeColor(m.color, style);
        const pts = [];
        rows.forEach((r, idx) => { if (r[m.key] != null) pts.push({ idx, v: Number(r[m.key]) }); });
        const vals = pts.map((p) => p.v), minV = Math.min(...vals), maxV = Math.max(...vals), pad = Math.max(0.5, (maxV - minV) * 0.12);
        const lo = minV - pad, hi = maxV + pad, span = Math.max(0.1, hi - lo);
        const yOf = (v) => T + ph - ((v - lo) / span) * ph;
        const coords = pts.map((p) => [xOf(p.idx), yOf(p.v)]);
        const dPath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(" ");

        let areaSvg = "";
        if (isSoftArea && coords.length > 1) {
            const gid = `mtg_${m.key}_${mIdx}_${large ? "L" : "S"}`;
            const op = style === "editorial" ? "0.20" : "0.36";
            defs.push(`<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${cCol}" stop-opacity="${op}"/><stop offset="100%" stop-color="${cCol}" stop-opacity="0.01"/></linearGradient>`);
            areaSvg = `<path d="${dPath} L${coords[coords.length - 1][0].toFixed(1)},${T + ph} L${coords[0][0].toFixed(1)},${T + ph} Z" fill="url(#${gid})"/>`;
        }
        const glowCss = isGlow ? `style="filter:drop-shadow(0 0 5px ${cCol});"` : "";
        const dots = pts.length <= 45 ? coords.map((c) => `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="${large ? 3.2 : 2.5}" fill="${cCol}"/>`).join("") : "";
        return `${areaSvg}<path d="${dPath}" fill="none" stroke="${cCol}" stroke-width="${large ? 2.6 : 2.1}" ${glowCss} opacity="0.96"/>${dots}`;
    }).join("");

    const prim = activeMeta[0], primCol = themeColor(prim.color, style);
    const pVals = rows.map((r) => r[prim.key]).filter((v) => v != null).map(Number);
    const pMin = Math.min(...pVals), pMax = Math.max(...pVals), pad = Math.max(0.5, (pMax - pMin) * 0.12), lo = pMin - pad, hi = pMax + pad;
    const gridCol = isTech ? "rgba(56,189,248,0.22)" : "rgba(148,163,184,0.16)";
    const gridDash = isTech ? 'stroke-dasharray="3 3"' : "";
    const tickCol = style === "editorial" ? "#78736a" : "#94a3b8";
    const gridHtml = (large ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]).map((f) => {
        const yy = (T + f * ph).toFixed(1), val = hi - f * (hi - lo);
        return `<line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" stroke="${gridCol}" ${gridDash} stroke-width="1"/><text x="${L - 6}" y="${Number(yy) + 4}" text-anchor="end" fill="${primCol}" font-size="${large ? 11 : 10}">${Math.round(val * 10) / 10}</text>`;
    }).join("");
    const xIdxs = n > 1 ? [0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1] : [0];
    const xTicks = [...new Set(xIdxs)].map((idx) => `<text x="${xOf(idx).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${tickCol}" font-size="${large ? 11 : 10}">${fmtLbl(rows[idx][labelKey])}</text>`).join("");

    const wrapStyle = large ? "position:relative; width:100%; height:100%; display:flex; align-items:center; justify-content:center;" : "position:relative; width:100%;";
    const svgStyle = large ? "width:100%; height:100%; max-height:100%; display:block;" : "width:100%; height:auto; display:block;";

    const tipCss = style === "editorial"
        ? "background:rgba(255,255,255,0.96); color:#2b2925; border:1px solid #dfd8ca;"
        : "background:rgba(2,6,23,0.92); color:#fff; border:1px solid rgba(148,163,184,0.3);";
    container.innerHTML = `<div style="${wrapStyle}"><div class="htip" style="position:absolute; top:2px; right:6px; max-width:calc(100% - 12px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; ${tipCss} padding:4px 10px; border-radius:7px; font-size:${large ? 12 : 11}px; pointer-events:none; display:none; z-index:5;"></div><svg class="hsvg" viewBox="0 0 ${W} ${H}" style="${svgStyle} touch-action:pan-y;"><defs>${defs.join("")}</defs>${gridHtml}${paths}${xTicks}<line class="hline" x1="0" y1="${T}" x2="0" y2="${T + ph}" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2" style="display:none;"/></svg></div>`;

    const svg = container.querySelector(".hsvg"), tip = container.querySelector(".htip"), hline = container.querySelector(".hline");
    const onMove = (clientX) => {
        const rect = svg.getBoundingClientRect(), idx = Math.max(0, Math.min(n - 1, Math.round(((((clientX - rect.left) / rect.width) * W - L) / pw) * (n - 1))));
        const row = rows[idx], parts = [fmtLbl(row[labelKey])];
        activeMeta.forEach((m) => { if (row[m.key] != null) parts.push(`${m.label}: ${m.fmt(row[m.key])}`); });
        const x = xOf(idx).toFixed(1);
        hline.setAttribute("x1", x); hline.setAttribute("x2", x); hline.style.display = "block"; tip.style.display = "block";
        tip.textContent = parts.join(" • ");
    };
    svg.addEventListener("mousemove", (e) => onMove(e.clientX));
    svg.addEventListener("touchstart", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
    svg.addEventListener("touchmove", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
    svg.addEventListener("mouseleave", () => { hline.style.display = "none"; tip.style.display = "none"; });
}