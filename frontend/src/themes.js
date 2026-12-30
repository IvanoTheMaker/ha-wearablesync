/** Motore centralizzato degli stili grafici e griglie metriche per WearableSync Cards. */

export const STYLE_LABELS = {
    zepp: "Native / Clean",
    mushroom: "Mushroom / Pill",
    tech: "Tech / HUD",
    futuristic: "Futuristic / Neon",
    cyber: "Cyber-Sport / Neon HUD",
    editorial: "Editorial / Nordic Light",
};

const EDITORIAL_COLOR_MAP = {
    "#10b981": "#6E8572", // salvia
    "#22c55e": "#6E8572",
    "#34d399": "#6E8572",
    "#14b8a6": "#5D807B",
    "#22d3ee": "#5B7A8C", // ardesia
    "#38bdf8": "#5B7A8C",
    "#0ea5e9": "#5B7A8C",
    "#06b6d4": "#5B7A8C",
    "#f59e0b": "#C79355", // ocra calda
    "#eab308": "#C79355",
    "#f97316": "#C47D4E",
    "#fb923c": "#C47D4E",
    "#ef4444": "#B85C47", // terracotta
    "#f43f5e": "#B85C47",
    "#fb7185": "#B86E68",
    "#a855f7": "#8A798D", // prugna polverosa
    "#8b5cf6": "#8A798D",
    "#6366f1": "#6F7896",
    "#c084fc": "#8A798D",
    "#ec4899": "#A36B7E",
    "#94a3b8": "#8C867C",
    "#cbd5e1": "#78736A",
};

export function themeColor(col, style) {
    if (style !== "editorial" || !col) return col;
    return EDITORIAL_COLOR_MAP[String(col).toLowerCase()] || "#6E8572";
}

export const SHARED_CARD_THEME_CSS = `
  ha-card { padding: 14px; display: block; overflow: hidden; box-sizing: border-box; }
  @media (max-width: 480px) { ha-card { padding: 11px; } }
  ha-card.style-tech,
  ha-card.style-futuristic,
  ha-card.style-cyber {
    --primary-text-color: #f8fafc;
    --secondary-text-color: #94a3b8;
    --divider-color: rgba(148,163,184,0.22);
    --secondary-background-color: rgba(15,23,42,0.85);
  }
  ha-card.style-tech {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    border: 1px solid rgba(56,189,248,0.38);
    background: linear-gradient(180deg, rgba(2,6,23,0.92), rgba(15,23,42,0.92));
    color: #e2e8f0;
  }
  ha-card.style-tech .sec, ha-card.style-tech .pill {
    background: rgba(2,6,23,0.65); border: 1px solid rgba(56,189,248,0.28); border-radius: 4px;
  }
  ha-card.style-mushroom .sec, ha-card.style-mushroom .pill { border-radius: 18px; }
  ha-card.style-futuristic {
    background: linear-gradient(145deg, rgba(15,23,42,0.88), rgba(30,41,59,0.78));
    border: 1px solid rgba(56,189,248,0.28); backdrop-filter: blur(12px); color: #f8fafc;
  }
  ha-card.style-futuristic .sec {
    background: rgba(255,255,255,0.05); border: 1px solid rgba(148,163,184,0.22); border-radius: 16px;
  }
  ha-card.style-cyber {
    background: radial-gradient(circle at top right, rgba(34,211,238,0.12), transparent 45%),
                linear-gradient(160deg, #060b17 0%, #0d172c 100%);
    border: 1px solid rgba(56,189,248,0.42);
    box-shadow: inset 0 0 24px rgba(14,165,233,0.08);
    color: #f8fafc;
  }
  ha-card.style-cyber .sec {
    background: linear-gradient(170deg, rgba(15,23,42,0.92), rgba(10,18,34,0.96));
    border: 1px solid rgba(56,189,248,0.3);
    box-shadow: inset 0 0 18px rgba(56,189,248,0.08);
  }
  ha-card.style-cyber .pill {
    background: rgba(15,23,42,0.88);
    border: 1px solid rgba(56,189,248,0.28);
    box-shadow: inset 0 0 12px rgba(56,189,248,0.07);
  }
  ha-card.style-cyber select, ha-card.style-cyber button,
  ha-card.style-tech select, ha-card.style-tech button,
  ha-card.style-futuristic select, ha-card.style-futuristic button {
    background: #0f172a; color: #e2e8f0; border-color: rgba(56,189,248,0.35);
  }
  ha-card.style-editorial {
    background: #f4f1ea;
    border: 1px solid #e6dfd3;
    border-radius: 22px;
    box-shadow: 0 8px 26px rgba(43,41,37,0.06);
    color: #2b2925;
    --primary-text-color: #2b2925;
    --secondary-text-color: #78736a;
    --secondary-background-color: #ffffff;
    --divider-color: rgba(43,41,37,0.10);
  }
  ha-card.style-editorial .sec {
    background: #ffffff;
    border: 1px solid rgba(43,41,37,0.07);
    border-radius: 16px;
    box-shadow: 0 2px 10px rgba(43,41,37,0.04);
  }
  ha-card.style-editorial select,
  ha-card.style-editorial button {
    background: #ffffff;
    color: #2b2925;
    border: 1px solid #dfd8ca;
  }
  ha-card.style-editorial button.active {
    background: #eae4d6;
    border-color: #6e8572;
    color: #2b2925;
  }
  ha-card.style-editorial .day {
    background: #ffffff;
    border-color: rgba(43,41,37,0.08);
  }
  ha-card.style-editorial .day.today { border-color: #6e8572; }
  ha-card.style-editorial .day.sel {
    border-color: #5b7a8c;
    background: #ebe6db;
    box-shadow: none;
  }
  ha-card.style-editorial .w-item,
  ha-card.style-editorial .b-tile,
  ha-card.style-editorial .bio-det {
    background: #faf8f3;
    border-color: rgba(43,41,37,0.09);
  }
  ha-card.style-editorial .tip-box {
    background: #ffffff;
    color: #2b2925;
    border-color: #6e8572;
    box-shadow: 0 4px 16px rgba(43,41,37,0.08);
  }
  ha-card.style-editorial .info-btn {
    color: #5b7a8c;
    border-color: rgba(91,122,140,0.45);
  }
  ha-card.style-editorial .cy-div,
  ha-card.style-editorial .cy-speed-bar {
    height: 1px;
    background: rgba(43,41,37,0.12);
    box-shadow: none;
  }
  .ws-g-ed { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 135px), 1fr)); gap: 9px; }
  .ws-p-ed {
    background: #ffffff;
    border: 1px solid rgba(43,41,37,0.08);
    border-radius: 16px;
    padding: 11px 12px;
    box-shadow: 0 2px 8px rgba(43,41,37,0.04);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 5px;
  }
  .ws-p-ed .ed-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 11px; color: #78736a; font-weight: 500; }
  .ws-p-ed .ed-val { font-size: 20px; font-weight: 700; color: #2b2925; line-height: 1.1; display: flex; align-items: center; justify-content: space-between; gap: 5px; flex-wrap: wrap; }
  .ws-p-ed .ed-sub { font-size: 11px; color: #78736a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ws-p-ed .ed-bar { height: 5px; border-radius: 99px; background: #ece7dc; overflow: hidden; margin-top: 2px; }
  .ws-p-ed .ed-bar div { height: 100%; border-radius: 99px; }
  @keyframes z-pulse { 0%, 100% { opacity: 0.45; } 50% { opacity: 0.9; } }
  .z-skel-wrap { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; }
  .z-skel { height: 64px; border-radius: 12px; background: rgba(148,163,184,0.16); animation: z-pulse 1.3s ease-in-out infinite; }
  .z-err { background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.4); color: #fca5a5; border-radius: 12px; padding: 12px; text-align: center; font-size: 13px; }
  .z-retry { margin-top: 8px; background: rgba(239,68,68,0.22); color: #fff; border: 1px solid rgba(239,68,68,0.5); border-radius: 8px; padding: 5px 12px; font-size: 12px; cursor: pointer; }
`;

export function renderMetricGrid(items, {
    style = "cyber",
    sparkFn = null,
    ringFn = null,
    pillFn = null,
    infoFn = null,
    navAttrFn = null,
    rows = [],
    prefix = "m",
    tip7 = "",
} = {}) {
    const getPill = (x) => (pillFn ? pillFn(x, tip7) : "");
    const getInfo = (x) => (infoFn && x.tip ? infoFn(x.tip) : "");
    const getNav = (x, cls) => (navAttrFn ? navAttrFn(x, cls) : `class="${cls}"`);
    const getSpark = (x, idx) => {
        if (!sparkFn) return "";
        const arr = x.spark || (x.k && rows.length ? rows.slice(-14).map((z) => z[x.k]) : null);
        return arr ? sparkFn(arr, themeColor(x.col || x.color, style), prefix + idx, style) : "";
    };

    if (style === "editorial") {
        return `<div class="ws-g-ed">${items.map((x, idx) => {
            const c = themeColor(x.col || x.color, "editorial");
            const lbl = x.l || x.title || "";
            const val = x.v ?? x.value ?? "-";
            const ico = x.ico || x.icon || "";
            const sub = x.sub ? `<div class="ed-sub">${x.sub}</div>` : "";
            const spk = getSpark(x, idx);
            const bar = !spk && x.pct != null ? `<div class="ed-bar"><div style="width:${Math.min(100, Math.round(x.pct))}%; background:${c};"></div></div>` : "";
            return `<div ${getNav(x, "ws-p-ed")}><div class="ed-top"><span>${lbl}${getInfo(x)}</span><span style="color:${c};">${ico}</span></div><div class="ed-val"><span>${val}</span>${getPill(x)}</div>${spk}${bar}${sub}</div>`;
        }).join("")}</div>`;
    }

    if (style === "mushroom") {
        return `<div class="g-mush">${items.map((x) => {
            const c = x.col || x.color || "#38bdf8";
            const lbl = x.l || x.title || "";
            const val = x.v ?? x.value ?? "-";
            const ico = x.ico || x.icon || "";
            return `<div ${getNav(x, "p-mush t-mush")}><div class="m-ico" style="background:${c}28; color:${c};">${ico}</div><div style="min-width:0;"><div class="v m-val" style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;"><span>${val}</span>${getPill(x)}</div><div class="l m-ttl">${lbl}${getInfo(x)}</div>${x.sub ? `<div class="m-sub">${x.sub}</div>` : ""}</div></div>`;
        }).join("")}</div>`;
    }

    if (style === "tech") {
        return `<div class="g-tech">${items.map((x) => {
            const c = x.col || x.color || "#38bdf8";
            const lbl = x.l || x.title || "";
            const val = x.v ?? x.value ?? "-";
            const pct = Math.min(100, Math.round(x.pct || 0));
            return `<div ${getNav(x, "p-tech t-tech")} style="border-left-color:${c};"><div class="th tc-head"><span>// ${lbl.toUpperCase()}${getInfo(x)}</span><span style="color:${c};">${pct}%</span></div><div class="v tc-val" style="display:flex; align-items:center; justify-content:space-between; gap:5px; flex-wrap:wrap;"><span>${val}</span>${getPill(x)}</div><div class="tb tc-bar"><div style="width:${pct}%; background:${c};"></div></div>${x.sub ? `<div class="tc-sub">${x.sub}</div>` : ""}</div>`;
        }).join("")}</div>`;
    }

    if (style === "futuristic") {
        return `<div class="g-fut">${items.map((x) => {
            const c = x.col || x.color || "#38bdf8";
            const lbl = x.l || x.title || "";
            const val = x.v ?? x.value ?? "-";
            const ring = ringFn ? ringFn(x.pct || 0, c, 42, true, style) : "";
            return `<div ${getNav(x, "p-fut t-fut")}>${ring}<div style="min-width:0;"><div class="v f-val" style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;"><span>${val}</span>${getPill(x)}</div><div class="l f-ttl">${lbl}${getInfo(x)}</div>${x.sub ? `<div class="f-sub">${x.sub}</div>` : ""}</div></div>`;
        }).join("")}</div>`;
    }

    if (style === "cyber") {
        return `<div class="g-cyber">${items.map((x, idx) => {
            const c = x.col || x.color || "#22d3ee";
            const lbl = x.l || x.title || "";
            const val = x.v ?? x.value ?? "-";
            const ico = x.ico || x.icon || "";
            return `<div ${getNav(x, "p-cyber t-cyber")} style="border-color:${c}75; box-shadow:inset 0 0 16px ${c}1a;"><div class="ct cy-top"><span class="cy-lbl">${lbl}${getInfo(x)}</span><span style="color:${c}; text-shadow:0 0 6px ${c};">${ico}</span></div><div class="v cy-val" style="display:flex; align-items:center; justify-content:space-between; gap:5px; flex-wrap:wrap; text-shadow:0 0 8px ${c}44;"><span>${val}</span>${getPill(x)}</div>${getSpark(x, idx)}${x.sub ? `<div class="cy-sub">${x.sub}</div>` : ""}</div>`;
        }).join("")}</div>`;
    }

    // Native / Clean (zepp)
    return `<div class="g-zepp">${items.map((x) => {
        const lbl = x.l || x.title || "";
        const val = x.v ?? x.value ?? "-";
        return `<div ${getNav(x, "p-zepp t-zepp")}><div class="v">${val}</div>${x.badge ? `<div style="margin-top:2px;">${getPill(x)}</div>` : ""}<div class="l t-top">${lbl}${getInfo(x)}</div>${x.sub ? `<div class="s">${x.sub}</div>` : ""}</div>`;
    }).join("")}</div>`;
}