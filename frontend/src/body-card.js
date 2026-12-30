import { escHtml,
    renderMetricGrid,
    themeColor,
    SHARED_CARD_THEME_CSS,
    STYLE_LABELS,
    buildAccountOptionsHtml,
    cyberHeroArc,
    fmtWeight,
    getUnitOptions,
    isImperial,
    loadAccountOptions,
    openWearableSyncModal,
    renderDeviceSvg,
    renderMultiTrendSvg,
    svgRing,
    svgSparkline,
    tr,
    getMetricBadge,
    renderContextPill,
    renderSkeletonHtml,
    showCardError,
    withAccount,
} from "./shared.js";

const DEFAULT_BODY_CFG = {
    account: "",
    theme_style: "cyber",
    unit_system: "auto",
    default_period: "365",
    show_style_switcher: true,
    hide_controls: false,
    show_bmi_bar: true,
    show_metrics_grid: true,
    show_weight_chart: true,
    show_compare_chart: true,
    show_history_table: true,
};

class WearableSyncBodyCard extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_BODY_CFG };
        this._style = "cyber";
        this._period = "365";
        this._data = null;
        this._activeTrends = new Set(["weight", "fat_rate", "muscle_rate"]);
        this._loaded = false;
    }

    static getConfigElement() { return document.createElement("wearablesync-body-card-editor"); }
    static getStubConfig() { return { ...DEFAULT_BODY_CFG }; }

    setConfig(config) {
        const prev = this._config || {};
        this._config = { ...DEFAULT_BODY_CFG, ...(config || {}) };
        if (this._config.theme_style && STYLE_LABELS[this._config.theme_style]) this._style = this._config.theme_style;
        if (prev.default_period !== this._config.default_period) this._period = String(this._config.default_period || "365");
        if (this._loaded) {
            if ((prev.account || "") !== (this._config.account || "")) this._load();
            else if (this._data) this._render();
        }
    }

    getCardSize() { return 10; }

    set hass(hass) {
        this._hass = hass;
        if (!this._loaded) {
            this._loaded = true;
            this._style = this._config.theme_style || "cyber";
            this._period = String(this._config.default_period || "365");
            this._renderShell();
            this._load();
        }
    }

    _metas(imp = false) {
        const h = this._hass;
        const wu = imp ? "lb" : "kg";
        const f1 = (v) => Number(v).toFixed(1);
        return [
            { key: "weight", label: `${tr(h, "weight_col")} (${wu})`, color: "#38bdf8", fmt: (v) => `${f1(v)} ${wu}` },
            { key: "fat_rate", label: `${tr(h, "fat")} (%)`, color: "#f97316", fmt: (v) => `${f1(v)}%` },
            { key: "muscle_rate", label: `${tr(h, "muscle")} (%)`, color: "#10b981", fmt: (v) => `${f1(v)}%` },
            { key: "skeletal_muscle", label: `${tr(h, "skel_m")} (${wu})`, color: "#22c55e", fmt: (v) => `${f1(v)} ${wu}` },
            { key: "body_water_rate", label: `${tr(h, "water")} (%)`, color: "#06b6d4", fmt: (v) => `${f1(v)}%` },
            { key: "bmi", label: "BMI", color: "#eab308", fmt: (v) => `${f1(v)}` },
            { key: "visceral_fat", label: tr(h, "visc_fat"), color: "#ef4444", fmt: (v) => `${Math.round(Number(v) * 10) / 10}` },
            { key: "body_score", label: tr(h, "score"), color: "#a855f7", fmt: (v) => `${Math.round(v)}` },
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
        select, button { background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 999px; padding: 5px 10px; font-size: 12px; cursor: pointer; }
        select { border-radius: 8px; }
        button.active { border-color: #38bdf8; color: #38bdf8; font-weight: 700; }
        .hero { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 10px; }
        .wbig { font-size: 36px; font-weight: 700; line-height: 1; }
        .sec { background: var(--secondary-background-color); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
        .sec-h { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
        .bmi-bar { position: relative; height: 10px; border-radius: 99px; display: flex; overflow: visible; margin: 12px 0 6px; }
        .bmi-ptr { position: absolute; top: -4px; width: 4px; height: 18px; background: #fff; border-radius: 2px; box-shadow: 0 0 4px #000; transform: translateX(-50%); }
        .bmi-lbls { display: flex; justify-content: space-between; font-size: 10px; color: var(--secondary-text-color); }
        .tpills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
        .tpill { padding: 4px 9px; font-size: 11px; opacity: 0.45; }
        .tpill.on { opacity: 1; border-color: currentColor; font-weight: 600; }
        .fs-btn { padding: 3px 9px; font-size: 12px; border-radius: 999px; }
        .tbl { max-height: 240px; overflow: auto; -webkit-overflow-scrolling: touch; font-size: 12px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { padding: 5px 6px; border-bottom: 1px solid var(--divider-color); text-align: left; }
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
        .g-cyber { display: grid; grid-template-columns: repeat(auto-fit, minmax(125px, 1fr)); gap: 8px; }
        .p-cyber { background: linear-gradient(170deg, rgba(15,23,42,0.92), rgba(10,18,34,0.96)); border: 1px solid; border-radius: 13px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
        .p-cyber .ct { display: flex; justify-content: space-between; font-size: 10px; color: #cbd5e1; }
        .p-cyber .v { font-size: 18px; font-weight: 800; color: #f8fafc; }
        @media (max-width: 480px) {
        th, td { padding: 5px 4px; font-size: 11px; white-space: nowrap; }
        .g-cyber, .g-tech { grid-template-columns: repeat(2, 1fr); }
        }
      </style>
      <ha-card id="cardRoot">
        <div class="top">
          <div><div class="title" id="bd-title"></div><div class="sub" id="bd-sub">${tr(h, "loading")}</div></div>
          <div id="bd-stwrap"></div>
        </div>
        <div id="bd-now">${renderSkeletonHtml(3)}</div>
        <div class="hist-hdr" id="bd-hist-hdr">
          <span class="hist-title">${tr(h, "hist_charts")}</span>
          <div class="tabs"><button data-p="30">${tr(h, "d30")}</button><button data-p="90">${tr(h, "d90")}</button><button data-p="365">${tr(h, "y1")}</button><button data-p="all">${tr(h, "all")}</button></div>
        </div>
        <div id="bd-hist"></div>
      </ha-card>`;

        this.shadowRoot.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => { this._period = b.getAttribute("data-p"); this._render(); }));
    }

    async _load() {
        const acc = this._config.account || "";
        try {
            this._data = await this._hass.callApi("GET", withAccount("wearablesync/body", acc));
            this._render();
        } catch (e) { console.error("Errore WearableSyncBodyCard:", e); showCardError(this.shadowRoot.getElementById("bd-now"), this._hass, e, () => this._load()); }
    }

    _render() {
        const r = this.shadowRoot, st = this._style, h = this._hass;
        r.getElementById("cardRoot").className = `style-${st}`;
        r.querySelectorAll("[data-p]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-p") === this._period));
        if (!this._data) return;

        const scaleTitle = this._data.scale_name || tr(h, "body_title");
        const brandStr = this._data.brand ? `${this._data.brand} • ` : "";
        r.getElementById("bd-title").innerHTML = `${renderDeviceSvg("scale", 28, st === "cyber" || st === "futuristic")}<span>${escHtml(scaleTitle)}</span>`;
        const stWrap = r.getElementById("bd-stwrap");
        if (this._config.show_style_switcher && !this._config.hide_controls) {
            stWrap.innerHTML = `<div style="display:flex; gap:6px; align-items:center;"><select id="stSel">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${st === k ? "selected" : ""}>${l}</option>`).join("")}</select><button id="bd-ref" title="${tr(h, "refresh")}">↻</button></div>`;
            stWrap.querySelector("#stSel").addEventListener("change", (e) => { this._style = e.target.value; this._render(); });
            stWrap.querySelector("#bd-ref").addEventListener("click", async (e) => {
                const btn = e.currentTarget;
                if (btn) { btn.disabled = true; btn.textContent = "⌛"; }
                try { await this._hass.callApi("POST", withAccount("wearablesync/refresh", this._config.account)); } catch (err) { }
                await this._load();
                if (btn) { btn.disabled = false; btn.textContent = "↻"; }
            });
        } else stWrap.innerHTML = "";

        const c = this._config, allRecs = this._data.records || [], lat = this._data.latest || {}, prev = this._data.previous || {};
        r.getElementById("bd-sub").textContent = lat.date_str ? `${brandStr}${tr(h, "last_weigh")}: ${lat.date_str} • ${allRecs.length} ${tr(h, "weigh_cnt")}` : `${brandStr}${tr(h, "no_scale")}`;

        const nowEl = r.getElementById("bd-now"), histEl = r.getElementById("bd-hist");
        if (!lat.weight) {
            nowEl.innerHTML = `<div class="sec" style="text-align:center;">${tr(h, "no_scale")}</div>`;
            histEl.innerHTML = "";
            r.getElementById("bd-hist-hdr").style.display = "none";
            return;
        }
        const imp = isImperial(h, this._config.unit_system);
        const f1 = (v) => Number(v).toFixed(1);

        const diff = prev.weight ? (lat.weight - prev.weight) : null;
        const diffStr = diff != null ? `${diff > 0 ? "+" : ""}${imp ? (diff * 2.20462).toFixed(1) + " lb" : diff.toFixed(1) + " kg"}` : "";
        const diffCol = diff == null ? "" : diff > 0 ? "#f59e0b" : "#10b981";
        const validScore = lat.body_score != null && Number(lat.body_score) > 0;
        const heroWeightStr = imp ? (lat.weight * 2.20462).toFixed(1) : f1(lat.weight);

        const heroCol = themeColor("#22d3ee", st);
        const heroSh = st === "cyber" ? "text-shadow:0 0 12px rgba(34,211,238,0.55);" : "";
        let nowHtml = (st === "cyber" || st === "editorial")
            ? `<div class="hero"><div><span class="wbig" style="color:${st === "editorial" ? "var(--primary-text-color)" : heroCol}; ${heroSh}">${heroWeightStr}</span> <span style="font-size:15px; color:var(--secondary-text-color);">${imp ? "lb" : "kg"}</span> ${diffStr ? `<span style="margin-left:8px; font-size:13px; font-weight:700; color:${themeColor(diffCol, st)};">${diffStr}</span>` : ""}</div>${validScore ? cyberHeroArc(lat.body_score, String(Math.round(lat.body_score)), tr(h, "score"), "#a855f7", st) : ""}</div>`
            : `<div class="hero"><div><span class="wbig">${heroWeightStr}</span> <span style="font-size:15px; color:var(--secondary-text-color);">${imp ? "lb" : "kg"}</span> ${diffStr ? `<span style="margin-left:8px; font-size:13px; font-weight:600; color:${diffCol};">${diffStr}</span>` : ""}</div>${validScore ? `<div style="text-align:right;"><div style="font-size:20px; font-weight:700;">${Math.round(lat.body_score)}</div><div style="font-size:11px; color:var(--secondary-text-color);">${tr(h, "score")}</div></div>` : ""}</div>`;

        if (c.show_bmi_bar && lat.bmi != null) {
            const bmi = Number(lat.bmi), posPct = Math.max(2, Math.min(98, ((bmi - 15) / 20) * 100));
            const cat = bmi < 18.5 ? tr(h, "underw") : bmi < 25 ? tr(h, "normal") : bmi < 30 ? tr(h, "overw") : tr(h, "obese");
            nowHtml += `<div class="sec"><div class="sec-h"><span>BMI: ${bmi.toFixed(1)} (${cat})</span>${lat.stand_body_weight ? `<span>${tr(h, "ideal_w")}: ${fmtWeight(lat.stand_body_weight, imp)}</span>` : ""}</div><div class="bmi-bar" style="${st === "cyber" ? "box-shadow:0 0 8px rgba(56,189,248,0.3);" : ""}"><div style="width:17.5%; background:#38bdf8; border-radius:99px 0 0 99px;"></div><div style="width:32.5%; background:#10b981;"></div><div style="width:25%; background:#f59e0b;"></div><div style="width:25%; background:#ef4444; border-radius:0 99px 99px 0;"></div><div class="bmi-ptr" style="left:${posPct}%;"></div></div><div class="bmi-lbls"><span>15</span><span>18.5</span><span>25</span><span>30</span><span>35</span></div></div>`;
        }

        if (c.show_metrics_grid) {
            const last14 = allRecs.slice(-14);
            const mList = [
                { k: "fat_rate", v: lat.fat_rate != null ? `${f1(lat.fat_rate)}%` : null, l: tr(h, "fat"), ico: "🔥", col: "#f97316", pct: lat.fat_rate || 25 },
                { k: "muscle_rate", v: lat.muscle_rate != null ? `${f1(lat.muscle_rate)}%` : null, l: tr(h, "muscle"), ico: "💪", col: "#10b981", pct: lat.muscle_rate || 50 },
                { k: "skeletal_muscle", v: lat.skeletal_muscle != null ? fmtWeight(lat.skeletal_muscle, imp) : null, l: tr(h, "skel_m"), ico: "🦴", col: "#22c55e", pct: 65 },
                { k: "body_water_rate", v: lat.body_water_rate != null ? `${f1(lat.body_water_rate)}%` : null, l: tr(h, "water"), ico: "💧", col: "#06b6d4", pct: lat.body_water_rate || 50 },
                { k: "visceral_fat", v: lat.visceral_fat != null ? `${Math.round(Number(lat.visceral_fat) * 10) / 10}` : null, l: tr(h, "visc_fat"), ico: "🫀", col: "#ef4444", pct: Math.min(100, (lat.visceral_fat || 0) * 4), badge: getMetricBadge(h, "visceral_fat", lat.visceral_fat) },
                { k: "subcutaneous_fat", v: lat.subcutaneous_fat != null ? `${f1(lat.subcutaneous_fat)}%` : null, l: tr(h, "sub_fat"), ico: "📊", col: "#f59e0b", pct: lat.subcutaneous_fat || 20 },
                { k: "bone_mass", v: lat.bone_mass != null ? fmtWeight(lat.bone_mass, imp) : null, l: tr(h, "bone"), ico: "🦴", col: "#94a3b8", pct: 60 },
                { k: "protein_ratio", v: lat.protein_ratio != null ? `${f1(lat.protein_ratio)}%` : null, l: tr(h, "protein"), ico: "🥩", col: "#ec4899", pct: (lat.protein_ratio || 16) * 4 },
                { k: "metabolism", v: lat.metabolism != null ? `${Math.round(lat.metabolism)} kcal` : null, l: tr(h, "bmr"), ico: "⚡", col: "#38bdf8", pct: 70 },
                { k: "muscle_age", v: lat.muscle_age != null ? `${Math.round(lat.muscle_age)} ${tr(h, "years_u")}` : null, l: tr(h, "body_age"), ico: "🧬", col: "#a855f7", pct: 60 },
            ].filter((x) => x.v != null);
            if (mList.length) {
                const gHtml = renderMetricGrid(mList, {
                    style: st,
                    sparkFn: svgSparkline,
                    ringFn: svgRing,
                    pillFn: (x) => renderContextPill(x.badge),
                    rows: last14,
                    prefix: "bd",
                });
                nowHtml += `<div class="sec">${gHtml}</div>`;
            }
        }
        nowEl.innerHTML = nowHtml;

        let recs = allRecs;
        if (this._period !== "all") {
            const cutSec = Math.floor(Date.now() / 1000) - Number(this._period) * 86400;
            recs = allRecs.filter((x) => (x.generated_time || 0) >= cutSec);
        }
        const convRecs = imp ? recs.map((x) => ({
            ...x,
            weight: x.weight != null ? Number((x.weight * 2.20462).toFixed(1)) : null,
            skeletal_muscle: x.skeletal_muscle != null ? Number((x.skeletal_muscle * 2.20462).toFixed(1)) : null,
        })) : recs;

        const showAnyHist = c.show_weight_chart || c.show_compare_chart || c.show_history_table;
        r.getElementById("bd-hist-hdr").style.display = showAnyHist ? "flex" : "none";
        const tabsEl = r.querySelector("#bd-hist-hdr .tabs");
        if (tabsEl) tabsEl.style.display = c.hide_controls ? "none" : "flex";

        const metas = this._metas(imp);
        const wu = imp ? "lb" : "kg";
        let histHtml = "";
        if (c.show_weight_chart && convRecs.length) {
            histHtml += `<div class="sec"><div class="sec-h"><span>${tr(h, "w_trend")}</span><span style="display:flex; align-items:center; gap:8px;"><span>${convRecs.length} ${tr(h, "weigh_cnt")}</span><button class="fs-btn" id="bd-wfs-btn">⤢</button></span></div><div id="bd-wchart"></div></div>`;
        }
        if (c.show_compare_chart && convRecs.length) {
            const avail = metas.filter((m) => convRecs.some((x) => x[m.key] != null));
            histHtml += `<div class="sec"><div class="sec-h"><span>${tr(h, "comp_trend")}</span><button class="fs-btn" id="bd-fs-btn">⤢</button></div><div class="tpills">${avail.map((m) => `<button class="tpill ${this._activeTrends.has(m.key) ? "on" : ""}" data-wk="${m.key}" style="color:${m.color};">${this._activeTrends.has(m.key) ? "✓ " : "+ "}${m.label}</button>`).join("")}</div><div id="bd-cchart"></div></div>`;
        }
        if (c.show_history_table && convRecs.length) {
            const rev = [...convRecs].reverse().slice(0, 60);
            histHtml += `<div class="sec"><div class="sec-h"><span>${tr(h, "weigh_hist")}</span></div><div class="tbl"><table><tr><th>${tr(h, "date_col")}</th><th>${tr(h, "weight_col")} (${wu})</th><th>${tr(h, "fat_col")}</th><th>${tr(h, "musc_col")}</th><th>${tr(h, "water_col")}</th><th>BMI</th></tr>${rev.map((x) => `<tr><td>${escHtml(x.short_date)}</td><td><strong>${x.weight != null ? f1(x.weight) : "-"}</strong></td><td>${x.fat_rate != null ? f1(x.fat_rate) + "%" : "-"}</td><td>${x.muscle_rate != null ? f1(x.muscle_rate) + "%" : "-"}</td><td>${x.body_water_rate != null ? f1(x.body_water_rate) + "%" : "-"}</td><td>${x.bmi != null ? f1(x.bmi) : "-"}</td></tr>`).join("")}</table></div></div>`;
        }
        histEl.innerHTML = histHtml;

        if (c.show_weight_chart && convRecs.length) {
            renderMultiTrendSvg(histEl.querySelector("#bd-wchart"), convRecs, metas, new Set(["weight"]), "short_date", (s) => s || "", false, st, tr(h, "no_hist"));
            histEl.querySelector("#bd-wfs-btn")?.addEventListener("click", () => this._openModal(convRecs, new Set(["weight"]), true, imp));
        }
        if (c.show_compare_chart && convRecs.length) {
            renderMultiTrendSvg(histEl.querySelector("#bd-cchart"), convRecs, metas, this._activeTrends, "short_date", (s) => s || "", false, st, tr(h, "no_hist"));
            histEl.querySelectorAll("[data-wk]").forEach((btn) => btn.addEventListener("click", () => {
                const k = btn.getAttribute("data-wk");
                if (this._activeTrends.has(k) && this._activeTrends.size > 1) this._activeTrends.delete(k);
                else this._activeTrends.add(k);
                this._render();
            }));
            histEl.querySelector("#bd-fs-btn")?.addEventListener("click", () => this._openModal(convRecs, this._activeTrends, false, imp));
        }
    }

    _openModal(recs, keysSet, weightOnly = false, imp = false) {
        const h = this._hass, metas = this._metas(imp), avail = metas.filter((m) => recs.some((x) => x[m.key] != null));
        const { box, close } = openWearableSyncModal(this._style);
        const renderInside = () => {
            const topLeft = weightOnly
                ? `<strong style="font-size:15px;">${tr(h, "w_trend")} (${recs.length})</strong>`
                : `<div style="display:flex; flex-wrap:wrap; gap:6px; flex:1 1 auto;">${avail.map((m) => `<button class="zm-pill ${keysSet.has(m.key) ? "on" : ""}" data-bwk="${m.key}" style="color:${m.color};">${keysSet.has(m.key) ? "✓ " : "+ "}${m.label}</button>`).join("")}</div>`;
            box.innerHTML = `<div class="zm-head">${topLeft}<button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button></div><div class="zm-body" id="zm-chart"></div>`;
            box.querySelector("#zm-x").addEventListener("click", close);
            renderMultiTrendSvg(box.querySelector("#zm-chart"), recs, metas, keysSet, "short_date", (s) => s || "", true, this._style, tr(h, "no_hist"));
            if (!weightOnly) {
                box.querySelectorAll("[data-bwk]").forEach((b) => b.addEventListener("click", () => {
                    const k = b.getAttribute("data-bwk");
                    if (keysSet.has(k) && keysSet.size > 1) keysSet.delete(k);
                    else keysSet.add(k);
                    renderInside(); this._render();
                }));
            }
        };
        renderInside();
    }
}

class WearableSyncBodyCardEditor extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_BODY_CFG };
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
    setConfig(config) { this._config = { ...DEFAULT_BODY_CFG, ...(config || {}) }; this._render(); }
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
            ["show_style_switcher", tr(h, "show_switcher")], ["show_bmi_bar", "BMI"],
            ["hide_controls", tr(h, "hide_controls")],
            ["show_metrics_grid", tr(h, "body_title")], ["show_weight_chart", tr(h, "w_trend")],
            ["show_compare_chart", tr(h, "comp_trend")], ["show_history_table", tr(h, "weigh_hist")],
        ];
        this.shadowRoot.innerHTML = `
      <style>.ed { display: flex; flex-direction: column; gap: 10px; } .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; } select { padding: 6px 8px; border-radius: 6px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); min-width: 150px; } input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--primary-color); }</style>
      <div class="ed">
        <div class="row"><label>${tr(h, "account_lbl")}</label><select id="account">${buildAccountOptionsHtml(h, this._accOptions, c.account)}</select></div>
        <div class="row"><label>${tr(h, "style")}</label><select id="theme_style">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${c.theme_style === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "unit_system")}</label><select id="unit_system">${getUnitOptions(h).map(([k, l]) => `<option value="${k}" ${c.unit_system === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "hist_charts")}</label><select id="default_period">${[["30", tr(h, "d30")], ["90", tr(h, "d90")], ["365", tr(h, "y1")], ["all", tr(h, "all")]].map(([v, l]) => `<option value="${v}" ${String(c.default_period) === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        ${toggles.map(([k, l]) => `<label class="row" style="cursor:pointer;"><span>${l}</span><input type="checkbox" data-k="${k}" ${c[k] ? "checked" : ""}/></label>`).join("")}
      </div>`;
        this.shadowRoot.getElementById("account").addEventListener("change", (e) => this._emit({ ...this._config, account: e.target.value }));
        this.shadowRoot.getElementById("theme_style").addEventListener("change", (e) => this._emit({ ...this._config, theme_style: e.target.value }));
        this.shadowRoot.getElementById("unit_system").addEventListener("change", (e) => this._emit({ ...this._config, unit_system: e.target.value }));
        this.shadowRoot.getElementById("default_period").addEventListener("change", (e) => this._emit({ ...this._config, default_period: e.target.value }));
        this.shadowRoot.querySelectorAll("input[data-k]").forEach((cb) => cb.addEventListener("change", (e) => this._emit({ ...this._config, [e.target.getAttribute("data-k")]: e.target.checked })));
    }
}

if (!customElements.get("wearablesync-body-card-editor")) customElements.define("wearablesync-body-card-editor", WearableSyncBodyCardEditor);
if (!customElements.get("wearablesync-body-card")) customElements.define("wearablesync-body-card", WearableSyncBodyCard);