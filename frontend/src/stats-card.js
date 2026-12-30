import { escHtml,
    DEVICE_ICON_OPTIONS,
    SHARED_CARD_THEME_CSS,
    STYLE_LABELS,
    buildAccountOptionsHtml,
    cyberHeroArc,
    fmtDist,
    fmtDur,
    fmtPaceVal,
    getUnitOptions,
    isImperial,
    inferDeviceKind,
    isBikeWorkout,
    loadAccountOptions,
    openWearableSyncModal,
    renderDeviceSvg,
    renderMetricGrid,
    svgRing,
    svgSparkline,
    themeColor,
    tr,
    getSportVisual,
    buildSportOptionsHtml,
    loadSportFilterOptions,
    fmtFriendlyDay,
    trSport,
    renderSkeletonHtml,
    showCardError,
    withAccount,
} from "./shared.js";

const DEFAULT_STATS_CFG = {
    account: "",
    theme_style: "cyber",
    device_icon: "auto",
    unit_system: "auto",
    show_style_switcher: true,
    hide_controls: false,
    sport_filter: "all",
    default_period: "year",
    show_chart: true,
    show_gears: true,
    show_list: true,
    list_limit: 50,
};

function renderStatsBarsHtml(buckets, useKm, style, large = false, hass = null, imp = false) {
    const isGlow = style === "cyber" || style === "futuristic", isTech = style === "tech";
    const maxB = Math.max(0.01, ...buckets.map((b) => b.v)), showBarVal = buckets.length <= 14 || large;
    const barFill = isGlow ? "linear-gradient(180deg, #22d3ee, #10b981)" : isTech ? "#38bdf8" : themeColor("#10b981", style);
    const barRadius = isTech ? "1px 1px 0 0" : style === "mushroom" ? "8px 8px 0 0" : "4px 4px 0 0";
    const glowCss = isGlow ? "box-shadow:0 0 8px rgba(34,211,238,0.4);" : "";
    const heightPx = large ? "100%" : "125px";
    const unitLbl = imp ? "mi" : "km";
    return `<div class="bars" style="height:${heightPx}; ${large ? "flex:1 1 0; min-height:0; padding-top:22px;" : ""}">${buckets.map((b) => {
        const hPct = Math.round((b.v / maxB) * 100), valStr = b.v > 0 ? (useKm ? b.v.toFixed(1) : Math.round(b.v)) : "";
        return `<div class="bar-col" title="${b.fullLbl || b.lbl}: ${useKm ? b.v.toFixed(2) + " " + unitLbl : Math.round(b.v) + " min"}">${showBarVal && valStr ? `<span class="bar-val">${valStr}</span>` : ""}<div class="bar-fill ${b.v <= 0 ? "zero" : ""}" style="height:${Math.max(3, hPct)}%; border-radius:${barRadius}; ${b.v > 0 ? `background:${barFill}; ${glowCss}` : ""}"></div><span class="bar-lbl">${b.lbl}</span></div>`;
    }).join("")}</div>`;
}

class WearableSyncStatsCard extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_STATS_CFG };
        this._style = "cyber";
        this._deviceName = "Wearable Device";
        this._brand = "WearableSync";
        this._gears = [];
        this._allWorkouts = [];
        this._sportFilter = "all";
        this._period = "year";
        this._selYear = new Date().getFullYear();
        this._selMonth = new Date().getMonth() + 1;
        this._selWeekIdx = 0;
        this._weeks = [];
        this._loaded = false;
    }

    static getConfigElement() { return document.createElement("wearablesync-stats-card-editor"); }
    static getStubConfig() { return { ...DEFAULT_STATS_CFG }; }

    setConfig(config) {
        const prev = this._config || {};
        this._config = { ...DEFAULT_STATS_CFG, ...(config || {}) };
        if (this._config.theme_style && STYLE_LABELS[this._config.theme_style]) this._style = this._config.theme_style;
        if (prev.sport_filter !== this._config.sport_filter) this._sportFilter = this._config.sport_filter || "all";
        if (prev.default_period !== this._config.default_period) this._period = this._config.default_period || "year";
        if (this._loaded) {
            if ((prev.account || "") !== (this._config.account || "")) this._load();
            else this._renderBody();
        }
    }

    getCardSize() { return 10; }

    set hass(hass) {
        this._hass = hass;
        if (!this._loaded) {
            this._loaded = true;
            this._style = this._config.theme_style || "cyber";
            this._sportFilter = this._config.sport_filter || "all";
            this._period = this._config.default_period || "year";
            this._renderShell();
            this._load();
        }
    }

    _renderShell() {
        const h = this._hass;
        this.shadowRoot.innerHTML = `
      <style>
        ${SHARED_CARD_THEME_CSS}
        .hdr { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
        .title { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 7px; }
        .top { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
        select, button { background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 6px 10px; font-size: 13px; cursor: pointer; }
        #spSel { flex: 1 1 150px; }
        .date-drops { display: flex; gap: 6px; flex-wrap: wrap; }
        .hero-num { font-size: 38px; font-weight: 700; line-height: 1.05; }
        .hero-lbl { font-size: 12px; color: var(--secondary-text-color); margin-bottom: 12px; }
        .cy-div { height: 2px; margin: 8px 0 12px; border-radius: 99px; background: linear-gradient(90deg, #10b981, #22d3ee, #a855f7, #f59e0b); box-shadow: 0 0 8px rgba(34,211,238,0.45); }
        .sec { background: var(--secondary-background-color); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
        .sec-h { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; }
        .fs-btn { padding: 3px 9px; font-size: 12px; border-radius: 999px; }
        .bars { display: flex; align-items: flex-end; gap: 4px; padding-top: 16px; }
        .bar-col { flex: 1 1 0; display: flex; flex-direction: column; align-items: center; height: 100%; justify-content: flex-end; min-width: 0; }
        .bar-fill { width: 100%; max-width: 24px; min-height: 2px; }
        .bar-fill.zero { background: rgba(148,163,184,0.18) !important; height: 2px !important; }
        .bar-lbl { font-size: 10px; color: var(--secondary-text-color); margin-top: 4px; }
        .bar-val { font-size: 9px; margin-bottom: 2px; white-space: nowrap; }
        .tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 12px; }
        .tab-btn { padding: 7px 4px; border-radius: 999px; font-size: 12px; text-align: center; }
        .tab-btn.active { border-color: #38bdf8; color: #38bdf8; font-weight: 700; }
        .gear-row { margin-bottom: 8px; } .gear-row:last-child { margin-bottom: 0; }
        .gear-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 13px; margin-bottom: 4px; }
        .gear-sub { font-size: 11px; color: var(--secondary-text-color); }
        .gear-bar-bg { height: 7px; border-radius: 99px; background: rgba(148,163,184,0.2); overflow: hidden; }
        .gear-bar-fill { height: 100%; border-radius: 99px; }
        .list { max-height: 420px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
        .day-hdr { font-size: 12px; font-weight: 700; color: var(--secondary-text-color); margin-top: 8px; padding-bottom: 2px; border-bottom: 1px solid var(--divider-color); }
        .w-item { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: var(--secondary-background-color); border-radius: 10px; padding: 9px 11px; cursor: pointer; }
        .w-item:hover { filter: brightness(1.12); }
        .w-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
        .w-badge { width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 15px; flex-shrink: 0; }
        .w-title { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .w-meta { font-size: 12px; color: var(--secondary-text-color); margin-top: 2px; }
        .w-time { font-size: 12px; color: var(--secondary-text-color); flex-shrink: 0; }
        .g-zepp { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; text-align: center; }
        .p-zepp { background: var(--secondary-background-color); border-radius: 10px; padding: 8px; }
        .p-zepp .v { font-size: 18px; font-weight: 700; }
        .p-zepp .l { font-size: 11px; color: var(--secondary-text-color); }
        .g-mush { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 8px; margin-bottom: 12px; }
        .p-mush { display: flex; align-items: center; gap: 9px; background: var(--secondary-background-color); border-radius: 18px; padding: 9px 11px; }
        .m-ico { width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 15px; flex-shrink: 0; }
        .p-mush .v { font-size: 16px; font-weight: 700; line-height: 1.1; }
        .p-mush .l { font-size: 11px; color: var(--secondary-text-color); }
        .g-tech { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; margin-bottom: 12px; }
        .p-tech { background: rgba(2,6,23,0.65); border: 1px solid rgba(56,189,248,0.28); border-left: 3px solid #38bdf8; border-radius: 4px; padding: 8px 9px; }
        .p-tech .th { display: flex; justify-content: space-between; font-size: 9px; color: #94a3b8; letter-spacing: 0.5px; }
        .p-tech .v { font-size: 17px; font-weight: 700; margin: 3px 0; color: #f8fafc; }
        .p-tech .tb { height: 3px; background: rgba(148,163,184,0.2); }
        .p-tech .tb div { height: 100%; }
        .g-fut { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin-bottom: 12px; }
        .p-fut { display: flex; align-items: center; gap: 9px; background: rgba(255,255,255,0.05); border: 1px solid rgba(148,163,184,0.22); border-radius: 16px; padding: 9px 10px; }
        .p-fut .v { font-size: 16px; font-weight: 700; color: #f8fafc; }
        .p-fut .l { font-size: 10px; color: #cbd5e1; text-transform: uppercase; }
        .g-cyber { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
        .p-cyber { background: linear-gradient(170deg, rgba(15,23,42,0.92), rgba(10,18,34,0.96)); border: 1px solid; border-radius: 13px; padding: 9px 10px; display: flex; flex-direction: column; gap: 4px; }
        .p-cyber .ct { display: flex; justify-content: space-between; font-size: 10px; color: #cbd5e1; }
        .p-cyber .v { font-size: 18px; font-weight: 800; color: #f8fafc; }
        .ws-g-ed { margin-bottom: 12px; }
        ha-card.style-tech .w-item { border-radius: 4px; border-left: 3px solid #38bdf8; }
        ha-card.style-mushroom .w-item { border-radius: 18px; }
        ha-card.style-cyber .w-item { border-color: rgba(56,189,248,0.25); }
        @media (max-width: 480px) {
        #spSel { flex: 1 1 100%; }
        .date-drops { width: 100%; }
        .date-drops select { flex: 1 1 0; }
        .g-zepp, .g-tech, .g-cyber { grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); }
        .p-zepp .v, .p-tech .v, .p-cyber .v { font-size: 15px; }
        .bar-val { font-size: 8px; }
        .bar-lbl { font-size: 9px; }
        }
      </style>
      <ha-card id="cardRoot">
        <div class="hdr"><div class="title" id="st-title"></div><span id="stWrap"></span></div>
        <div class="top"><select id="spSel"></select><div class="date-drops" id="dateDrops"></div></div>
        <div class="tabs"><button class="tab-btn" data-p="week">${tr(h, "week")}</button><button class="tab-btn" data-p="month">${tr(h, "month")}</button><button class="tab-btn" data-p="year">${tr(h, "year")}</button><button class="tab-btn" data-p="all">${tr(h, "all")}</button></div>
        <div id="summary">${renderSkeletonHtml(3)}</div><div id="chartArea"></div><div id="gearsArea"></div><div class="list" id="wList"></div>
      </ha-card>`;

        this.shadowRoot.getElementById("spSel").addEventListener("change", (e) => { this._sportFilter = e.target.value; this._renderBody(); });
        this.shadowRoot.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => { this._period = b.getAttribute("data-p"); this._renderBody(); }));
    }

    async _load() {
        const acc = this._config.account || "";
        try {
            const [res, capsRes] = await Promise.all([
                this._hass.callApi("GET", withAccount("wearablesync/workouts?limit=1000", acc)),
                this._hass.callApi("GET", withAccount("wearablesync/capabilities", acc)),
            ]);
            this._brand = capsRes?.brand || "WearableSync";
            this._deviceName = capsRes?.devices?.wearable_name || this._brand;
            this._gears = capsRes?.gears || [];
            this._allWorkouts = res.workouts || [];
            const spSel = this.shadowRoot.getElementById("spSel"), seen = new Map(), years = new Set();
            this._allWorkouts.forEach((w) => {
                const k = String(w.type_id);
                if (!seen.has(k)) seen.set(k, w.sport_name.split(" - ")[0]);
                if (w.year > 0) years.add(w.year);
            });
            const opts = await loadSportFilterOptions(this._hass, false, acc);
            spSel.innerHTML = buildSportOptionsHtml(this._hass, opts, this._sportFilter);
            spSel.value = seen.has(this._sportFilter) ? this._sportFilter : "all";
            this._years = Array.from(years).sort((a, b) => b - a);
            if (this._years.length && !this._years.includes(this._selYear)) this._selYear = this._years[0];

            this._weeks = [];
            const now = new Date(), dayOfWeek = (now.getDay() + 6) % 7, monThis = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);
            for (let i = 0; i < 26; i++) {
                const s = new Date(monThis.getFullYear(), monThis.getMonth(), monThis.getDate() - i * 7), e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6);
                const fmt = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
                const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                this._weeks.push({ label: i === 0 ? `${tr(this._hass, "this_week")} (${fmt(s)}-${fmt(e)})` : `${fmt(s)} - ${fmt(e)}/${e.getFullYear()}`, startIso: iso(s), endIso: iso(e), startDate: s });
            }
            this._renderBody();
        } catch (e) { console.error("Errore WearableSyncStatsCard:", e); showCardError(this.shadowRoot.getElementById("summary"), this._hass, e, () => this._load()); }
    }

    _renderBody() {
        const r = this.shadowRoot, st = this._style, h = this._hass;
        r.getElementById("cardRoot").className = `style-${st}`;
        r.querySelectorAll("[data-p]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-p") === this._period));
        const hideCtrl = !!this._config.hide_controls;
        const topEl = r.querySelector(".top");
        const tabsEl = r.querySelector(".tabs");
        if (topEl) topEl.style.display = hideCtrl ? "none" : "flex";
        if (tabsEl) tabsEl.style.display = hideCtrl ? "none" : "grid";

        const devKind = this._config.device_icon && this._config.device_icon !== "auto" ? this._config.device_icon : inferDeviceKind(this._deviceName);
        r.getElementById("st-title").innerHTML = `${renderDeviceSvg(devKind, 26, st === "cyber" || st === "futuristic")}<span>${tr(h, "stats_title")}</span><span style="font-size:11px; color:var(--secondary-text-color); font-weight:400;">• ${escHtml(this._deviceName)}</span>`;

        const stWrap = r.getElementById("stWrap");
        if (this._config.show_style_switcher && !hideCtrl) {
            stWrap.innerHTML = `<div style="display:flex; gap:6px; align-items:center;"><select id="stSel">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${st === k ? "selected" : ""}>${l}</option>`).join("")}</select><button id="st-ref" title="${tr(h, "refresh")}">↻</button></div>`;
            stWrap.querySelector("#stSel").addEventListener("change", (e) => { this._style = e.target.value; this._renderBody(); });
            stWrap.querySelector("#st-ref").addEventListener("click", async (e) => {
                const btn = e.currentTarget;
                if (btn) { btn.disabled = true; btn.textContent = "⌛"; }
                try { await this._hass.callApi("POST", withAccount("wearablesync/refresh", this._config.account)); } catch (err) { }
                await this._load();
                if (btn) { btn.disabled = false; btn.textContent = "↻"; }
            });
        } else stWrap.innerHTML = "";

        const dd = r.getElementById("dateDrops"); dd.innerHTML = "";
        if (this._period === "year" || this._period === "month") {
            const ySel = document.createElement("select");
            (this._years || [this._selYear]).forEach((y) => { const o = document.createElement("option"); o.value = y; o.textContent = y; ySel.appendChild(o); });
            ySel.value = this._selYear; ySel.addEventListener("change", (e) => { this._selYear = Number(e.target.value); this._renderBody(); });
            dd.appendChild(ySel);
        }
        if (this._period === "month") {
            const mSel = document.createElement("select");
            tr(h, "months").forEach((m, idx) => { const o = document.createElement("option"); o.value = idx + 1; o.textContent = m; mSel.appendChild(o); });
            mSel.value = this._selMonth; mSel.addEventListener("change", (e) => { this._selMonth = Number(e.target.value); this._renderBody(); });
            dd.appendChild(mSel);
        }
        if (this._period === "week") {
            const wSel = document.createElement("select");
            this._weeks.forEach((w, idx) => { const o = document.createElement("option"); o.value = idx; o.textContent = w.label; wSel.appendChild(o); });
            wSel.value = this._selWeekIdx; wSel.addEventListener("change", (e) => { this._selWeekIdx = Number(e.target.value); this._renderBody(); });
            dd.appendChild(wSel);
        }

        const bySport = this._sportFilter === "all" ? this._allWorkouts : this._allWorkouts.filter((w) => String(w.type_id) === String(this._sportFilter));
        let items = bySport;
        if (this._period === "year") items = bySport.filter((w) => w.year === this._selYear);
        else if (this._period === "month") items = bySport.filter((w) => w.year === this._selYear && w.month === this._selMonth);
        else if (this._period === "week" && this._weeks[this._selWeekIdx]) { const wk = this._weeks[this._selWeekIdx]; items = bySport.filter((w) => w.iso_date >= wk.startIso && w.iso_date <= wk.endIso); }

        const totKm = items.reduce((a, b) => a + (b.distance_km || 0), 0), totH = items.reduce((a, b) => a + (b.duration_s || 0), 0) / 3600;
        const imp = isImperial(h, this._config.unit_system);
        const unitLbl = imp ? "mi" : "km";
        const totKcal = Math.round(items.reduce((a, b) => a + (b.calories || 0), 0)), useKm = totKm > 0.1;

        let buckets = [];
        const valOf = (w) => useKm ? ((w.distance_km || 0) * (imp ? 0.621371 : 1)) : ((w.duration_s || 0) / 60);
        if (this._period === "year") {
            buckets = Array.from({ length: 12 }, (_, i) => ({ lbl: String(i + 1), v: 0 }));
            items.forEach((w) => { if (w.month >= 1 && w.month <= 12) buckets[w.month - 1].v += valOf(w); });
        } else if (this._period === "month") {
            const daysInM = new Date(this._selYear, this._selMonth, 0).getDate();
            buckets = Array.from({ length: daysInM }, (_, i) => ({ lbl: (i + 1) % 5 === 0 || i === 0 ? String(i + 1) : "", fullLbl: `${i + 1}/${this._selMonth}`, v: 0 }));
            items.forEach((w) => { if (w.day >= 1 && w.day <= daysInM) buckets[w.day - 1].v += valOf(w); });
        } else if (this._period === "week" && this._weeks[this._selWeekIdx]) {
            const names = tr(h, "weekdays"), start = this._weeks[this._selWeekIdx].startDate;
            buckets = names.map((n, i) => { const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i); return { lbl: n, iso: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, v: 0 }; });
            items.forEach((w) => { const b = buckets.find((x) => x.iso === w.iso_date); if (b) b.v += valOf(w); });
        } else {
            buckets = [...(this._years || [])].reverse().map((y) => ({ lbl: String(y), v: 0 }));
            items.forEach((w) => { const b = buckets.find((x) => x.lbl === String(w.year)); if (b) b.v += valOf(w); });
        }

        const heroMain = useKm ? fmtDist(totKm, imp) : `${totH.toFixed(1)} h`;
        const heroSub = useKm ? tr(h, "tot_dist") : tr(h, "tot_dur");
        const kpiList = [
            { v: items.length, l: tr(h, "sessions"), ico: "🏆", col: "#22d3ee", pct: Math.min(100, items.length), spark: buckets.map((b) => b.v) },
            { v: `${totH.toFixed(1)} h`, l: tr(h, "dur_h"), ico: "⏱️", col: "#10b981", pct: Math.min(100, Math.round(totH)), spark: null },
            { v: totKcal.toLocaleString(), l: tr(h, "tot_cal"), ico: "🔥", col: "#f59e0b", pct: Math.min(100, Math.round(totKcal / 1000)), spark: null },
        ];

        const kpisHtml = renderMetricGrid(kpiList, {
            style: st,
            sparkFn: svgSparkline,
            ringFn: svgRing,
            prefix: "st",
        });

        const heroHtml = (st === "cyber" || st === "editorial")
            ? `<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:6px;"><span style="font-size:12px; color:var(--secondary-text-color); text-transform:uppercase;">${heroSub}</span>${cyberHeroArc(Math.min(100, Math.round((totKm || totH) / 5)), heroMain, `${items.length} ${tr(h, "sessions")}`, "#22d3ee", st)}</div><div class="cy-div"></div>`
            : `<div class="hero-num">${heroMain}</div><div class="hero-lbl">${heroSub}</div>`;

        r.getElementById("summary").innerHTML = heroHtml + kpisHtml;

        const chartEl = r.getElementById("chartArea");
        if (!this._config.show_chart) { chartEl.innerHTML = ""; }
        else {
            chartEl.innerHTML = `<div class="sec"><div class="sec-h"><span>${tr(h, "dist_lbl")} (${useKm ? unitLbl : "min"})</span><button class="fs-btn" id="st-fs-btn">⤢</button></div>${renderStatsBarsHtml(buckets, useKm, st, false, h, imp)}</div>`;
            chartEl.querySelector("#st-fs-btn")?.addEventListener("click", () => this._openBarModal(buckets, useKm, imp));
        }

        const gearsEl = r.getElementById("gearsArea");
        const activeGears = (this._gears || []).filter((g) => g.status === 1);
        const gearsToShow = activeGears.length ? activeGears : (this._gears || []);
        if (!this._config.show_gears || !gearsToShow.length) {
            gearsEl.innerHTML = "";
        } else {
            const isGlow = st === "cyber" || st === "futuristic", isTech = st === "tech", rad = isTech ? "1px" : "99px";
            const gearsHtml = gearsToShow.map((g) => {
                const pct = g.wear_pct != null ? Math.min(100, Math.round(g.wear_pct)) : null;
                const barCol = pct == null
                    ? themeColor("#38bdf8", st)
                    : pct >= 95
                        ? themeColor("#ef4444", st)
                        : pct >= 75
                            ? themeColor("#f59e0b", st)
                            : (isGlow ? "linear-gradient(90deg, #10b981, #22d3ee)" : themeColor("#10b981", st));
                const glow = isGlow ? "box-shadow:0 0 8px rgba(34,211,238,0.45);" : "";
                const gDist = imp ? (g.distance_km * 0.621371).toFixed(1) : g.distance_km;
                const gTarg = g.target_km ? (imp ? Math.round(g.target_km * 0.621371) : g.target_km) : null;
                const rightTxt = gTarg ? `${gDist} / ${gTarg} ${unitLbl} (${g.wear_pct}%)` : `${gDist} ${unitLbl}`;
                const isBikeGear = isBikeWorkout(0, g.brand_model) || (this._allWorkouts || []).some((w) => w.gear_name === g.brand_model && isBikeWorkout(w.type_id, ""));
                const gIco = isBikeGear ? "🚲" : "👟";
                const subParts = [`${g.total_count} ${tr(h, "runs")}`];
                if (g.remaining_km != null) subParts.push(`${fmtDist(g.remaining_km, imp)} ${tr(h, "km_left")}`);
                return `<div class="gear-row"><div class="gear-top"><strong>${gIco} ${escHtml(g.brand_model)}</strong><span><strong>${rightTxt}</strong></span></div>${pct != null ? `<div class="gear-bar-bg" style="border-radius:${rad};"><div class="gear-bar-fill" style="width:${pct}%; background:${barCol}; border-radius:${rad}; ${glow}"></div></div>` : ""}<div class="gear-sub" style="margin-top:3px;">${subParts.join(" • ")}</div></div>`;
            }).join("");
            gearsEl.innerHTML = `<div class="sec"><div class="sec-h"><span>${isTech ? `// ${tr(h, "gear_title").toUpperCase()}` : tr(h, "gear_title")}</span></div>${gearsHtml}</div>`;
        }

        const listEl = r.getElementById("wList");
        if (!this._config.show_list) { listEl.innerHTML = ""; return; }
        let lastDay = ""; const listHtml = [];
        items.slice(0, Number(this._config.list_limit || 50)).forEach((w) => {
            if (w.short_date !== lastDay) { lastDay = w.short_date; listHtml.push(`<div class="day-hdr">${fmtFriendlyDay(h, w.iso_date, `${escHtml(w.short_date)}/${w.year}`)}</div>`); }
            const sp = getSportVisual(w.type_id, w.sport_name, w.gear_name);
            const bg = themeColor(sp.color, st);
            const ico = sp.icon;
            const pace = w.avg_pace > 0 ? ` • ${fmtPaceVal(w.avg_pace * 1000, imp)}` : "", km = w.distance_km > 0 ? ` • ${fmtDist(w.distance_km, imp)}` : "";
            const cal = w.calories > 0 ? ` • ${Math.round(w.calories)} kcal` : "", hr = w.avg_hr > 0 ? ` • ♥ ${Math.round(w.avg_hr)}` : "";
            listHtml.push(`<div class="w-item sec" data-tid="${escHtml(w.trackid)}"><div class="w-left"><div class="w-badge" style="background:${bg}22; color:${bg};">${ico}</div><div style="min-width:0;"><div class="w-title">${escHtml(trSport(h, w.sport_name))}</div><div class="w-meta">⏱ ${fmtDur(w.duration_s)}${pace}${km}${cal}${hr}</div></div></div><div class="w-time">${escHtml(w.time_str)}</div></div>`);
        });
        listEl.innerHTML = listHtml.join("") || `<div style="text-align:center; padding:16px; color:var(--secondary-text-color);">${tr(h, "no_act")}</div>`;
        listEl.querySelectorAll(".w-item").forEach((el) => el.addEventListener("click", () => window.dispatchEvent(new CustomEvent("wearablesync-select-workout", { detail: { trackid: el.getAttribute("data-tid"), account: this._config.account || "" } }))));
    }

    _openBarModal(buckets, useKm, imp = false) {
        const h = this._hass, unitLbl = imp ? "mi" : "km", { box, close } = openWearableSyncModal(this._style);
        box.innerHTML = `<div class="zm-head"><strong style="font-size:15px;">${tr(h, "dist_lbl")} (${useKm ? unitLbl : "min"})</strong><button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button></div>
      <div class="zm-body" style="align-items:stretch;"><style>
        #wearablesync-global-modal .bars { display:flex; align-items:flex-end; gap:5px; width:100%; height:100%; padding:14px 4px 4px; box-sizing:border-box; }
        #wearablesync-global-modal .bar-col { flex:1 1 0; display:flex; flex-direction:column; align-items:center; height:100%; justify-content:flex-end; min-width:0; }
        #wearablesync-global-modal .bar-fill { width:100%; max-width:34px; min-height:2px; }
        #wearablesync-global-modal .bar-fill.zero { background:rgba(148,163,184,0.18) !important; height:2px !important; }
        #wearablesync-global-modal .bar-lbl { font-size:11px; color:#94a3b8; margin-top:5px; }
        #wearablesync-global-modal .bar-val { font-size:10px; color:#f1f5f9; margin-bottom:3px; white-space:nowrap; }
      </style>${renderStatsBarsHtml(buckets, useKm, this._style, true, h, imp)}</div>`;
        box.querySelector("#zm-x").addEventListener("click", close);
    }
}

class WearableSyncStatsCardEditor extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_STATS_CFG };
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
    setConfig(config) { this._config = { ...DEFAULT_STATS_CFG, ...(config || {}) }; this._render(); }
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
        this.shadowRoot.innerHTML = `
      <style>.ed { display: flex; flex-direction: column; gap: 10px; } .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; } select { padding: 6px 8px; border-radius: 6px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); min-width: 150px; } input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--primary-color); }</style>
      <div class="ed">
        <div class="row"><label>${tr(h, "account_lbl")}</label><select id="account">${buildAccountOptionsHtml(h, this._accOptions, c.account)}</select></div>
        <div class="row"><label>${tr(h, "style")}</label><select id="theme_style">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${c.theme_style === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "device_icon")}</label><select id="device_icon">${DEVICE_ICON_OPTIONS.map(([k, l]) => `<option value="${k}" ${c.device_icon === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "unit_system")}</label><select id="unit_system">${getUnitOptions(h).map(([k, l]) => `<option value="${k}" ${c.unit_system === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>Sport</label><select id="sport_filter">${buildSportOptionsHtml(h, this._sportOptions, c.sport_filter)}</select></div>
        <div class="row"><label>${tr(h, "period")}</label><select id="default_period">${[["week", tr(h, "week")], ["month", tr(h, "month")], ["year", tr(h, "year")], ["all", tr(h, "all")]].map(([v, l]) => `<option value="${v}" ${c.default_period === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "limit")}</label><select id="list_limit">${[20, 50, 100, 300, 1000].map((n) => `<option value="${n}" ${Number(c.list_limit) === n ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        <label class="row" style="cursor:pointer;"><span>${tr(h, "show_switcher")}</span><input type="checkbox" id="show_style_switcher" ${c.show_style_switcher ? "checked" : ""}/></label>
        <label class="row" style="cursor:pointer;"><span>${tr(h, "hide_controls")}</span><input type="checkbox" id="hide_controls" ${c.hide_controls ? "checked" : ""}/></label>
        <label class="row" style="cursor:pointer;"><span>${tr(h, "dist_lbl")}</span><input type="checkbox" id="show_chart" ${c.show_chart ? "checked" : ""}/></label>
        <label class="row" style="cursor:pointer;"><span>${tr(h, "gear_title")}</span><input type="checkbox" id="show_gears" ${c.show_gears ? "checked" : ""}/></label>
        <label class="row" style="cursor:pointer;"><span>${tr(h, "sessions")}</span><input type="checkbox" id="show_list" ${c.show_list ? "checked" : ""}/></label>
      </div>`;
        ["account", "theme_style", "device_icon", "unit_system", "sport_filter", "default_period"].forEach((id) => this.shadowRoot.getElementById(id).addEventListener("change", (e) => {
            this._emit({ ...this._config, [id]: e.target.value });
            if (id === "account") {
                this._sportsLoaded = false;
                this._ensureSportOptions();
            }
        }));
        ["show_style_switcher", "hide_controls", "show_chart", "show_gears", "show_list"].forEach((id) => this.shadowRoot.getElementById(id).addEventListener("change", (e) => this._emit({ ...this._config, [id]: e.target.checked })));
    }
}

if (!customElements.get("wearablesync-stats-card-editor")) customElements.define("wearablesync-stats-card-editor", WearableSyncStatsCardEditor);
if (!customElements.get("wearablesync-stats-card")) customElements.define("wearablesync-stats-card", WearableSyncStatsCard);