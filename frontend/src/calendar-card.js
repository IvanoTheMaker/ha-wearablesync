import { escHtml,
    SHARED_CARD_THEME_CSS,
    STYLE_LABELS,
    buildAccountOptionsHtml,
    buildSportOptionsHtml,
    fmtDist,
    fmtDur,
    fmtFriendlyDay,
    fmtHm,
    fmtPaceVal,
    fmtWeight,
    formatSyncStatus,
    getLang,
    getMetricBadge,
    getSportVisual,
    getUnitOptions,
    isImperial,
    loadAccountOptions,
    loadSportFilterOptions,
    openWearableSyncModal,
    renderContextPill,
    renderSkeletonHtml,
    showCardError,
    tr,
    trSport,
    withAccount,
} from "./shared.js";

const DEFAULT_CAL_CFG = {
    account: "",
    theme_style: "cyber",
    unit_system: "auto",
    sport_filter: "all",
    show_style_switcher: true,
    hide_controls: false,
    show_month_summary: true,
    show_workouts: true,
    show_steps: true,
    show_sleep: true,
    show_scale: true,
    show_day_detail: true,
};

function isoOfDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function bodyRecordIso(r) {
    if (r.date_str && /^\d{4}-\d{2}-\d{2}/.test(r.date_str)) return r.date_str.slice(0, 10);
    if (r.generated_time) return isoOfDate(new Date(r.generated_time * 1000));
    return null;
}

class WearableSyncCalendarCard extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_CAL_CFG };
        this._style = "cyber";
        this._sportFilter = "all";
        const now = new Date();
        this._year = now.getFullYear();
        this._month = now.getMonth() + 1;
        this._selectedDate = isoOfDate(now);
        this._workoutPage = 0;
        this._rawData = null;
        this._loaded = false;
    }

    static getConfigElement() { return document.createElement("wearablesync-calendar-card-editor"); }
    static getStubConfig() { return { ...DEFAULT_CAL_CFG }; }

    setConfig(config) {
        const prev = this._config || {};
        this._config = { ...DEFAULT_CAL_CFG, ...(config || {}) };
        if (this._config.theme_style && STYLE_LABELS[this._config.theme_style]) this._style = this._config.theme_style;
        if (prev.sport_filter !== this._config.sport_filter) {
            this._sportFilter = this._config.sport_filter || "all";
            this._workoutPage = 0;
        }
        if (this._loaded) {
            if ((prev.account || "") !== (this._config.account || "")) this._load();
            else if (this._rawData) this._render();
        }
    }

    getCardSize() { return 9; }

    set hass(hass) {
        this._hass = hass;
        if (!this._loaded) {
            this._loaded = true;
            this._style = this._config.theme_style || "cyber";
            this._sportFilter = this._config.sport_filter || "all";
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
        .title { font-size: 16px; font-weight: 700; display: flex; align-items: center; gap: 7px; }
        .sub { font-size: 11px; color: var(--secondary-text-color); margin-top: 2px; }
        select, button { background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 5px 9px; font-size: 12px; cursor: pointer; }
        button:disabled { opacity: 0.35; cursor: default; }
        .nav-bar { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
        .nav-m { display: flex; align-items: center; gap: 6px; }
        .m-lbl { font-size: 15px; font-weight: 700; min-width: 135px; text-align: center; }
        .m-sum { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; font-size: 11px; }
        .sum-chip { background: var(--secondary-background-color); border: 1px solid var(--divider-color); border-radius: 999px; padding: 3px 9px; color: var(--primary-text-color); }
        .cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; margin-bottom: 12px; }
        .wd { text-align: center; font-size: 11px; font-weight: 700; color: var(--secondary-text-color); padding-bottom: 4px; }
        .day { position: relative; min-height: 54px; background: var(--secondary-background-color); border: 1px solid transparent; border-radius: 9px; padding: 4px; display: flex; flex-direction: column; justify-content: space-between; cursor: pointer; transition: border-color 0.14s ease, filter 0.14s ease; box-sizing: border-box; }
        .day:hover { filter: brightness(1.1); }
        .day.out { opacity: 0.25; cursor: default; pointer-events: none; }
        .day.today { border-color: #38bdf8; }
        .day.sel { border-color: #22d3ee; background: rgba(34,211,238,0.14); box-shadow: 0 0 10px rgba(34,211,238,0.22); }
        .d-top { display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 700; line-height: 1; }
        .d-dots { display: flex; flex-wrap: wrap; gap: 2px; margin: 3px 0; align-items: center; }
        .d-ico { font-size: 11px; line-height: 1; }
        .d-more { font-size: 9px; color: var(--secondary-text-color); font-weight: 700; }
        .d-bar { height: 3px; border-radius: 99px; background: rgba(148,163,184,0.18); overflow: hidden; margin-top: auto; }
        .d-bar div { height: 100%; border-radius: 99px; }
        .sec { background: var(--secondary-background-color); border-radius: 12px; padding: 12px; }
        .sec-h { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
        .w-item { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: rgba(148,163,184,0.09); border-radius: 10px; padding: 8px 10px; margin-bottom: 6px; cursor: pointer; }
        .w-item:hover { filter: brightness(1.12); }
        .w-left { display: flex; align-items: center; gap: 9px; min-width: 0; }
        .w-badge { width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 14px; flex-shrink: 0; }
        .w-title { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .w-meta { font-size: 11px; color: var(--secondary-text-color); margin-top: 2px; }
        .bio-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 115px), 1fr)); gap: 7px; margin-top: 6px; }
        .b-tile { background: rgba(148,163,184,0.09); border-radius: 10px; padding: 7px 9px; }
        .b-tile .v { font-size: 14px; font-weight: 700; display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
        .b-tile .l { font-size: 10px; color: var(--secondary-text-color); margin-top: 2px; }
        ha-card.style-tech .day { border-radius: 4px; border-color: rgba(56,189,248,0.18); }
        ha-card.style-mushroom .day { border-radius: 14px; }
        ha-card.style-cyber .day { border-color: rgba(56,189,248,0.18); }
        ha-card.style-cyber .day.sel { border-color: #22d3ee; background: rgba(34,211,238,0.16); }
        @media (max-width: 480px) {
          .cal-grid { gap: 3px; }
          .day { min-height: 46px; padding: 3px; }
          .d-top { font-size: 11px; }
          .m-lbl { min-width: 110px; font-size: 14px; }
        }
      </style>
      <ha-card id="cardRoot">
        <div class="hdr">
          <div><div class="title" id="cal-title">📅 ${tr(h, "cal_title")}</div><div class="sub" id="cal-sub">${tr(h, "loading")}</div></div>
          <div id="cal-stwrap"></div>
        </div>
        <div id="cal-body">${renderSkeletonHtml(4)}</div>
      </ha-card>`;
    }

    async _load() {
        const acc = this._config.account || "";
        try {
            const [wRes, bioRes, bodyRes] = await Promise.all([
                this._hass.callApi("GET", withAccount("wearablesync/workouts?limit=1000", acc)),
                this._hass.callApi("GET", withAccount("wearablesync/biometrics?days=365", acc)),
                this._hass.callApi("GET", withAccount("wearablesync/body", acc)),
            ]);
            const workoutsByDay = new Map();
            (wRes?.workouts || []).forEach((w) => {
                if (!w.iso_date) return;
                if (!workoutsByDay.has(w.iso_date)) workoutsByDay.set(w.iso_date, []);
                workoutsByDay.get(w.iso_date).push(w);
            });
            const bioByDay = new Map();
            (bioRes?.days || []).forEach((b) => {
                if (b.date_str) bioByDay.set(b.date_str, b);
            });
            const bodyByDay = new Map();
            (bodyRes?.records || []).forEach((r) => {
                const ds = bodyRecordIso(r);
                if (ds) bodyByDay.set(ds, r);
            });
            this._rawData = {
                workoutsByDay,
                bioByDay,
                bodyByDay,
                deviceName: bioRes?.device_name || bioRes?.brand || "WearableSync",
                brand: bioRes?.brand || "",
                latestBioDate: bioRes?.latest?.date_str || null,
            };
            this._render();
        } catch (e) {
            showCardError(this.shadowRoot.getElementById("cal-body"), this._hass, e, () => this._load());
        }
    }

    _getMonthData(year, month) {
        const d = this._rawData;
        const prefix = `${year}-${String(month).padStart(2, "0")}-`;
        const firstDow = (new Date(year, month - 1, 1).getDay() + 6) % 7;
        const daysInMonth = new Date(year, month, 0).getDate();
        const todayIso = isoOfDate(new Date());

        let totW = 0, totKm = 0, totSec = 0, stepSum = 0, stepDays = 0, slpSum = 0, slpDays = 0;
        const days = [];
        for (let day = 1; day <= daysInMonth; day++) {
            const iso = `${prefix}${String(day).padStart(2, "0")}`;
            const allW = d.workoutsByDay.get(iso) || [];
            const workouts = this._sportFilter === "all" ? allW : allW.filter((w) => String(w.type_id) === String(this._sportFilter));
            const bio = d.bioByDay.get(iso) || null;
            const body = d.bodyByDay.get(iso) || null;
            totW += workouts.length;
            workouts.forEach((w) => { totKm += w.distance_km || 0; totSec += w.duration_s || 0; });
            if (bio?.steps > 0) { stepSum += bio.steps; stepDays++; }
            if (bio?.sleep_total_min > 0) { slpSum += bio.sleep_total_min; slpDays++; }
            days.push({ day, iso, workouts, bio, body, isToday: iso === todayIso });
        }
        return {
            firstDow, daysInMonth, days,
            summary: {
                totW, totKm, totSec,
                avgSteps: stepDays ? Math.round(stepSum / stepDays) : null,
                avgSleep: slpDays ? Math.round(slpSum / slpDays) : null,
            },
        };
    }

    _shiftMonth(delta) {
        let y = this._year, m = this._month + delta;
        if (m < 1) { m = 12; y--; }
        else if (m > 12) { m = 1; y++; }
        this._year = y;
        this._month = m;
        const now = new Date();
        if (y === now.getFullYear() && m === now.getMonth() + 1) this._selectedDate = isoOfDate(now);
        else this._selectedDate = `${y}-${String(m).padStart(2, "0")}-01`;
    }

    _goToday() {
        const now = new Date();
        this._year = now.getFullYear();
        this._month = now.getMonth() + 1;
        this._selectedDate = isoOfDate(now);
    }

    _buildDayDetailHtml(iso) {
        const h = this._hass, c = this._config, d = this._rawData, imp = isImperial(h, c.unit_system);
        if (!c.show_day_detail) return "";

        const allW = d.workoutsByDay.get(iso) || [];
        const workouts = this._sportFilter === "all" ? allW : allW.filter((w) => String(w.type_id) === String(this._sportFilter));
        const bio = d.bioByDay.get(iso) || null;
        const body = d.bodyByDay.get(iso) || null;

        const dtObj = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
        const wdName = tr(h, "weekdays")[(dtObj.getDay() + 6) % 7];
        const friendly = fmtFriendlyDay(h, iso, `${wdName} ${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`);

        const pageSize = 3;
        const totalPages = Math.max(1, Math.ceil(workouts.length / pageSize));
        if (this._workoutPage >= totalPages) this._workoutPage = totalPages - 1;
        if (this._workoutPage < 0) this._workoutPage = 0;
        const pageWorkouts = workouts.slice(this._workoutPage * pageSize, (this._workoutPage + 1) * pageSize);

        let inner = "";
        if (c.show_workouts && pageWorkouts.length) {
            inner += pageWorkouts.map((w) => {
                const sp = getSportVisual(w.type_id, w.sport_name, w.gear_name);
                const km = w.distance_km > 0 ? ` • ${fmtDist(w.distance_km, imp)}` : "";
                const pace = w.avg_pace > 0 ? ` • ${fmtPaceVal(w.avg_pace * 1000, imp)}` : "";
                const hr = w.avg_hr > 0 ? ` • ♥ ${Math.round(w.avg_hr)}` : "";
                const cal = w.calories > 0 ? ` • ${Math.round(w.calories)} kcal` : "";
                return `<div class="w-item" data-cal-tid="${escHtml(w.trackid)}"><div class="w-left"><div class="w-badge" style="background:${sp.color}22; color:${sp.color};">${sp.icon}</div><div style="min-width:0;"><div class="w-title">${escHtml(trSport(h, w.sport_name))}</div><div class="w-meta">⏱ ${fmtDur(w.duration_s)}${km}${pace}${hr}${cal}</div></div></div><div style="font-size:11px; color:var(--secondary-text-color); flex-shrink:0;">${escHtml(w.time_str || "")}</div></div>`;
            }).join("");
        }

        const tiles = [];
        if (c.show_steps && bio?.steps != null) {
            const pct = Math.round((bio.steps / (bio.step_goal || 8000)) * 100);
            tiles.push({ v: bio.steps.toLocaleString(), l: `${tr(h, "steps")} (${pct}%)`, badge: null });
        }
        if (c.show_sleep && bio?.sleep_total_min > 0) {
            tiles.push({
                v: fmtHm(bio.sleep_total_min),
                l: `${tr(h, "sleep_lbl")}${bio.sleep_score ? ` • ${bio.sleep_score}` : ""}`,
                badge: bio.sleep_score ? getMetricBadge(h, "sleep_score", bio.sleep_score) : null,
            });
        }
        if (bio?.resting_hr != null) tiles.push({ v: `${bio.resting_hr} bpm`, l: tr(h, "rhr"), badge: null });
        if (bio?.hrv_avg != null) tiles.push({ v: `${bio.hrv_avg} ms`, l: tr(h, "hrv_avg"), badge: null });
        if (bio?.stress_avg != null) tiles.push({ v: `${Math.round(bio.stress_avg)}`, l: tr(h, "stress_avg"), badge: getMetricBadge(h, "stress_avg", bio.stress_avg) });
        if (bio?.hybrid_charge != null) tiles.push({ v: `${bio.hybrid_charge}`, l: tr(h, "hybrid_charge"), badge: getMetricBadge(h, "readiness", bio.hybrid_charge) });
        else if (bio?.readiness != null) tiles.push({ v: `${bio.readiness}`, l: tr(h, "readiness"), badge: getMetricBadge(h, "readiness", bio.readiness) });
        else if (bio?.biocharge_physical != null) tiles.push({ v: `${bio.biocharge_physical}%`, l: tr(h, "bio_phys"), badge: getMetricBadge(h, "biocharge_physical", bio.biocharge_physical) });
        if (c.show_scale && body?.weight != null) {
            const subParts = [body.fat_rate != null ? `${Number(body.fat_rate).toFixed(1)}%` : null, body.bmi != null ? `BMI ${Number(body.bmi).toFixed(1)}` : null].filter(Boolean).join(" • ");
            tiles.push({ v: fmtWeight(body.weight, imp), l: subParts || tr(h, "body_weight"), badge: null });
        }

        if (tiles.length) {
            inner += `<div class="bio-grid">${tiles.map((t) => `<div class="b-tile"><div class="v"><span>${t.v}</span>${renderContextPill(t.badge)}</div><div class="l">${t.l}</div></div>`).join("")}</div>`;
        }
        if (!inner) inner = `<div style="text-align:center; font-size:12px; color:var(--secondary-text-color); padding:10px 0;">${tr(h, "cal_no_data")}</div>`;

        const navBtns = c.show_workouts && totalPages > 1
            ? `<button id="cal-wprev" style="padding:2px 8px; font-size:11px; border-radius:6px;" ${this._workoutPage <= 0 ? "disabled" : ""}>◀</button><span style="font-size:11px; font-weight:600;">${this._workoutPage + 1}/${totalPages}</span><button id="cal-wnext" style="padding:2px 8px; font-size:11px; border-radius:6px;" ${this._workoutPage >= totalPages - 1 ? "disabled" : ""}>▶</button>`
            : "";

        return `<div class="sec"><div class="sec-h"><span>${friendly}</span><span style="display:flex; align-items:center; gap:6px;">${workouts.length ? `<span>${workouts.length} ${tr(h, "sessions").toLowerCase()}</span>` : ""}${navBtns}</span></div>${inner}</div>`;
    }

    _buildSummaryHtml(summary, imp) {
        const h = this._hass;
        if (!this._config.show_month_summary) return "";
        const chips = [];
        if (this._config.show_workouts) {
            const distPart = summary.totKm > 0.1 ? ` • ${fmtDist(summary.totKm, imp)}` : (summary.totSec > 0 ? ` • ${(summary.totSec / 3600).toFixed(1)} h` : "");
            chips.push(`🏆 ${summary.totW} ${tr(h, "sessions").toLowerCase()}${distPart}`);
        }
        if (this._config.show_steps && summary.avgSteps != null) chips.push(`👟 ${summary.avgSteps.toLocaleString()} ${tr(h, "cal_avg_steps")}`);
        if (this._config.show_sleep && summary.avgSleep != null) chips.push(`🌙 ${fmtHm(summary.avgSleep)} ${tr(h, "cal_avg_sleep")}`);
        return chips.length ? `<div class="m-sum">${chips.map((x) => `<span class="sum-chip">${x}</span>`).join("")}</div>` : "";
    }

    _render() {
        const r = this.shadowRoot, st = this._style, h = this._hass, c = this._config;
        r.getElementById("cardRoot").className = `style-${st}`;
        if (!this._rawData) return;

        r.getElementById("cal-title").innerHTML = `📅 <span>${tr(h, "cal_title")}</span>`;
        const devPrefix = this._rawData.deviceName ? `${escHtml(this._rawData.deviceName)}${this._rawData.brand ? ` (${escHtml(this._rawData.brand)})` : ""} • ` : "";
        r.getElementById("cal-sub").innerHTML = `${devPrefix}${formatSyncStatus(h, this._rawData.latestBioDate)}`;

        const stWrap = r.getElementById("cal-stwrap");
        if (c.show_style_switcher && !c.hide_controls) {
            stWrap.innerHTML = `<div style="display:flex; gap:6px; align-items:center;"><select id="stSel">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${st === k ? "selected" : ""}>${l}</option>`).join("")}</select><button id="cal-ref" title="${tr(h, "refresh")}">↻</button></div>`;
            stWrap.querySelector("#stSel").addEventListener("change", (e) => { this._style = e.target.value; this._render(); });
            stWrap.querySelector("#cal-ref").addEventListener("click", async (e) => {
                const btn = e.currentTarget;
                if (btn) { btn.disabled = true; btn.textContent = "⌛"; }
                try { await this._hass.callApi("POST", withAccount("wearablesync/refresh", this._config.account)); } catch (err) { }
                await this._load();
                if (btn) { btn.disabled = false; btn.textContent = "↻"; }
            });
        } else stWrap.innerHTML = "";

        const imp = isImperial(h, c.unit_system);
        const { firstDow, days, summary } = this._getMonthData(this._year, this._month);
        const mName = tr(h, "months")[this._month - 1] || String(this._month);
        const wds = tr(h, "weekdays");

        const empties = Array.from({ length: firstDow }, () => `<div class="day out"></div>`).join("");
        const dayCells = days.map((d) => {
            const isSel = d.iso === this._selectedDate;
            const cls = `day${d.isToday ? " today" : ""}${isSel ? " sel" : ""}`;
            let dots = "";
            if (c.show_workouts && d.workouts.length) {
                dots += d.workouts.slice(0, 3).map((w) => `<span class="d-ico">${getSportVisual(w.type_id, w.sport_name, w.gear_name).icon}</span>`).join("");
                if (d.workouts.length > 3) dots += `<span class="d-more">+${d.workouts.length - 3}</span>`;
            }
            const scaleDot = c.show_scale && d.body ? `<span style="width:6px; height:6px; border-radius:50%; background:#a855f7;"></span>` : "";
            let stepBar = "";
            if (c.show_steps && d.bio?.steps > 0) {
                const goal = d.bio.step_goal || 8000;
                const pct = Math.min(100, Math.round((d.bio.steps / goal) * 100));
                const col = pct >= 100 ? "#10b981" : "#38bdf8";
                stepBar = `<div class="d-bar"><div style="width:${pct}%; background:${col};"></div></div>`;
            }
            return `<div class="${cls}" data-iso="${d.iso}"><div class="d-top"><span>${d.day}</span>${scaleDot}</div><div class="d-dots">${dots}</div>${stepBar}</div>`;
        }).join("");

        const bodyEl = r.getElementById("cal-body");
        bodyEl.innerHTML = `
      <div class="nav-bar">
        <div class="nav-m">
          <button id="cal-prev">◀</button>
          <span class="m-lbl">${mName} ${this._year}</span>
          <button id="cal-next">▶</button>
        </div>
        <div style="display:flex; gap:6px;">
          <button id="cal-today">${tr(h, "today")}</button>
          <button id="cal-fs" title="${tr(h, "expand")}">⤢</button>
        </div>
      </div>
      ${this._buildSummaryHtml(summary, imp)}
      <div class="cal-grid" style="margin-bottom:${c.show_day_detail ? "12px" : "0"};">${wds.map((w) => `<div class="wd">${w}</div>`).join("")}${empties}${dayCells}</div>
      ${this._buildDayDetailHtml(this._selectedDate)}`;

        bodyEl.querySelector("#cal-prev").addEventListener("click", () => { this._shiftMonth(-1); this._render(); });
        bodyEl.querySelector("#cal-next").addEventListener("click", () => { this._shiftMonth(1); this._render(); });
        bodyEl.querySelector("#cal-today").addEventListener("click", () => { this._goToday(); this._render(); });
        bodyEl.querySelector("#cal-fs").addEventListener("click", () => this._openCalendarModal());
        bodyEl.querySelectorAll("[data-iso]").forEach((el) => el.addEventListener("click", () => {
            this._selectedDate = el.getAttribute("data-iso");
            this._workoutPage = 0;
            this._render();
        }));
        bodyEl.querySelector("#cal-wprev")?.addEventListener("click", () => {
            if (this._workoutPage > 0) { this._workoutPage--; this._render(); }
        });
        bodyEl.querySelector("#cal-wnext")?.addEventListener("click", () => {
            this._workoutPage++;
            this._render();
        });
        bodyEl.querySelectorAll("[data-cal-tid]").forEach((el) => el.addEventListener("click", () => {
            const tid = el.getAttribute("data-cal-tid");
            if (!tid) return;
            window.dispatchEvent(new CustomEvent("wearablesync-select-workout", { detail: { trackid: tid, account: this._config.account || "" } }));
        }));
    }

    _openCalendarModal() {
        const h = this._hass, c = this._config, imp = isImperial(h, c.unit_system);
        const { box, close } = openWearableSyncModal();
        const renderInside = () => {
            const { firstDow, days, summary } = this._getMonthData(this._year, this._month);
            const mName = tr(h, "months")[this._month - 1] || String(this._month);
            const wds = tr(h, "weekdays");
            const empties = Array.from({ length: firstDow }, () => `<div class="zm-day out"></div>`).join("");
            const cells = days.map((d) => {
                const isSel = d.iso === this._selectedDate;
                const cls = `zm-day${d.isToday ? " today" : ""}${isSel ? " sel" : ""}`;
                const wHtml = c.show_workouts
                    ? d.workouts.slice(0, 3).map((w) => {
                        const sp = getSportVisual(w.type_id, w.sport_name, w.gear_name);
                        const val = w.distance_km > 0 ? fmtDist(w.distance_km, imp) : fmtDur(w.duration_s);
                        return `<div class="zm-ev" data-mtid="${escHtml(w.trackid)}" style="border-left:3px solid ${sp.color}; background:${sp.color}1c;" title="${escHtml(trSport(h, w.sport_name))} • ${val}"><span>${sp.icon} ${escHtml(trSport(h, w.sport_name))}</span><strong>${val}</strong></div>`;
                    }).join("") + (d.workouts.length > 3 ? `<div class="zm-more">+${d.workouts.length - 3}</div>` : "")
                    : "";
                const metaParts = [];
                if (c.show_steps && d.bio?.steps > 0) {
                    const ok = d.bio.steps >= (d.bio.step_goal || 8000);
                    metaParts.push(`<span style="color:${ok ? "#10b981" : "#38bdf8"};">👟 ${d.bio.steps >= 1000 ? (d.bio.steps / 1000).toFixed(1) + "k" : d.bio.steps}</span>`);
                }
                if (c.show_sleep && d.bio?.sleep_total_min > 0) {
                    metaParts.push(`<span style="color:#a855f7;">🌙 ${fmtHm(d.bio.sleep_total_min)}</span>`);
                }
                const wt = c.show_scale && d.body?.weight != null ? `<span class="zm-wt">⚖️ ${fmtWeight(d.body.weight, imp)}</span>` : "";
                return `<div class="${cls}" data-miso="${d.iso}"><div class="zm-dtop"><span>${d.day}</span>${wt}</div><div class="zm-evs">${wHtml}</div>${metaParts.length ? `<div class="zm-meta">${metaParts.join("")}</div>` : ""}</div>`;
            }).join("");

            const sumParts = [];
            if (c.show_workouts) sumParts.push(`🏆 ${summary.totW} ${tr(h, "sessions").toLowerCase()}${summary.totKm > 0.1 ? ` • ${fmtDist(summary.totKm, imp)}` : ""}`);
            if (c.show_steps && summary.avgSteps != null) sumParts.push(`👟 ${summary.avgSteps.toLocaleString()} ${tr(h, "cal_avg_steps")}`);
            if (c.show_sleep && summary.avgSleep != null) sumParts.push(`🌙 ${fmtHm(summary.avgSleep)} ${tr(h, "cal_avg_sleep")}`);

            box.innerHTML = `
        <style>
          #wearablesync-global-modal .zm-cal-wrap { flex:1 1 0; min-height:0; width:100%; display:flex; flex-direction:column; gap:8px; overflow:auto; }
          #wearablesync-global-modal .zm-cgrid { display:grid; grid-template-columns:repeat(7, minmax(110px, 1fr)); gap:6px; flex:1 1 auto; }
          #wearablesync-global-modal .zm-wd { text-align:center; font-size:11px; font-weight:700; color:#94a3b8; padding-bottom:2px; }
          #wearablesync-global-modal .zm-day { min-height:84px; background:#1e293b; border:1px solid rgba(148,163,184,0.2); border-radius:10px; padding:5px 6px; display:flex; flex-direction:column; gap:4px; cursor:pointer; box-sizing:border-box; }
          #wearablesync-global-modal .zm-day.out { opacity:0.2; pointer-events:none; }
          #wearablesync-global-modal .zm-day.today { border-color:#38bdf8; }
          #wearablesync-global-modal .zm-day.sel { border-color:#22d3ee; background:rgba(34,211,238,0.13); }
          #wearablesync-global-modal .zm-dtop { display:flex; justify-content:space-between; align-items:center; font-size:12px; font-weight:700; gap:4px; }
          #wearablesync-global-modal .zm-wt { font-size:10px; color:#c084fc; font-weight:600; white-space:nowrap; }
          #wearablesync-global-modal .zm-evs { display:flex; flex-direction:column; gap:3px; flex:1 1 auto; }
          #wearablesync-global-modal .zm-ev { display:flex; justify-content:space-between; align-items:center; gap:4px; padding:2px 5px; border-radius:5px; font-size:10px; color:#f8fafc; overflow:hidden; }
          #wearablesync-global-modal .zm-ev span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
          #wearablesync-global-modal .zm-ev strong { flex-shrink:0; font-size:10px; }
          #wearablesync-global-modal .zm-more { font-size:10px; color:#94a3b8; }
          #wearablesync-global-modal .zm-meta { display:flex; justify-content:space-between; gap:4px; font-size:10px; margin-top:auto; padding-top:2px; border-top:1px solid rgba(148,163,184,0.12); white-space:nowrap; }
          #wearablesync-global-modal .zm-foot { background:#1e293b; border:1px solid rgba(56,189,248,0.28); border-radius:10px; padding:8px 10px; font-size:12px; flex-shrink:0; display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; }
        </style>
        <div class="zm-head">
          <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
            <button class="zm-btn" id="zm-prev">◀</button>
            <strong style="font-size:15px; min-width:130px; text-align:center;">${mName} ${this._year}</strong>
            <button class="zm-btn" id="zm-next">▶</button>
            <button class="zm-btn" id="zm-tod">${tr(h, "today")}</button>
            ${sumParts.length ? `<span style="font-size:12px; color:#94a3b8; margin-left:6px;">${sumParts.join(" • ")}</span>` : ""}
          </div>
          <button class="zm-btn" id="zm-x">✕ ${tr(h, "close")}</button>
        </div>
        <div class="zm-cal-wrap">
          <div class="zm-cgrid">${wds.map((w) => `<div class="zm-wd">${w}</div>`).join("")}${empties}${cells}</div>
        </div>
        <div class="zm-foot">${this._buildModalFooterHtml(this._selectedDate, imp)}</div>`;

            box.querySelector("#zm-x").addEventListener("click", close);
            box.querySelector("#zm-prev").addEventListener("click", () => { this._shiftMonth(-1); renderInside(); this._render(); });
            box.querySelector("#zm-next").addEventListener("click", () => { this._shiftMonth(1); renderInside(); this._render(); });
            box.querySelector("#zm-tod").addEventListener("click", () => { this._goToday(); renderInside(); this._render(); });
            box.querySelectorAll("[data-miso]").forEach((el) => el.addEventListener("click", () => {
                this._selectedDate = el.getAttribute("data-miso");
                renderInside();
                this._render();
            }));
            box.querySelectorAll("[data-mtid]").forEach((el) => el.addEventListener("click", (e) => {
                e.stopPropagation();
                const tid = el.getAttribute("data-mtid");
                close();
                window.dispatchEvent(new CustomEvent("wearablesync-select-workout", { detail: { trackid: tid, account: this._config.account || "" } }));
            }));
        };
        renderInside();
    }

    _buildModalFooterHtml(iso, imp) {
        const h = this._hass, d = this._rawData;
        const bio = d.bioByDay.get(iso), body = d.bodyByDay.get(iso);
        const workouts = (d.workoutsByDay.get(iso) || []).filter((w) => this._sportFilter === "all" || String(w.type_id) === String(this._sportFilter));
        const parts = [`<strong>${fmtFriendlyDay(h, iso, `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`)}</strong>`];
        if (workouts.length) parts.push(`🏆 ${workouts.map((w) => `${escHtml(trSport(h, w.sport_name))} (${w.distance_km > 0 ? fmtDist(w.distance_km, imp) : fmtDur(w.duration_s)})`).join(", ")}`);
        if (bio?.steps != null) parts.push(`👟 ${bio.steps.toLocaleString()}`);
        if (bio?.sleep_total_min > 0) parts.push(`🌙 ${fmtHm(bio.sleep_total_min)}${bio.sleep_score ? ` (${bio.sleep_score})` : ""}`);
        if (bio?.resting_hr != null) parts.push(`❤️ ${bio.resting_hr} bpm`);
        if (bio?.hrv_avg != null) parts.push(`〰️ HRV ${bio.hrv_avg} ms`);
        if (bio?.stress_avg != null) parts.push(`🌀 Stress ${Math.round(bio.stress_avg)}`);
        if (body?.weight != null) parts.push(`⚖️ ${fmtWeight(body.weight, imp)}`);
        return parts.length > 1 ? `<span>${parts.join(" &nbsp;•&nbsp; ")}</span>` : `<span>${parts[0]} — ${tr(h, "cal_no_data")}</span>`;
    }
}

class WearableSyncCalendarCardEditor extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...DEFAULT_CAL_CFG };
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
    setConfig(config) { this._config = { ...DEFAULT_CAL_CFG, ...(config || {}) }; this._render(); }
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
            ["show_style_switcher", tr(h, "show_switcher")], ["hide_controls", tr(h, "hide_controls")],
            ["show_month_summary", tr(h, "stats_title")], ["show_day_detail", tr(h, "cal_day_detail")],
            ["show_workouts", tr(h, "cal_workouts")], ["show_steps", tr(h, "cal_steps")],
            ["show_sleep", tr(h, "cal_sleep")], ["show_scale", tr(h, "cal_scale")],
        ];
        this.shadowRoot.innerHTML = `
      <style>.ed { display: flex; flex-direction: column; gap: 10px; } .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; } select { padding: 6px 8px; border-radius: 6px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); min-width: 150px; } input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--primary-color); }</style>
      <div class="ed">
        <div class="row"><label>${tr(h, "account_lbl")}</label><select id="account">${buildAccountOptionsHtml(h, this._accOptions, c.account)}</select></div>
        <div class="row"><label>${tr(h, "style")}</label><select id="theme_style">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${c.theme_style === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "unit_system")}</label><select id="unit_system">${getUnitOptions(h).map(([k, l]) => `<option value="${k}" ${c.unit_system === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>Sport</label><select id="sport_filter">${buildSportOptionsHtml(h, this._sportOptions, c.sport_filter)}</select></div>
        ${toggles.map(([k, l]) => `<label class="row" style="cursor:pointer;"><span>${l}</span><input type="checkbox" data-k="${k}" ${c[k] ? "checked" : ""}/></label>`).join("")}
      </div>`;
        ["account", "theme_style", "unit_system", "sport_filter"].forEach((id) => this.shadowRoot.getElementById(id).addEventListener("change", (e) => this._emit({ ...this._config, [id]: e.target.value })));
        this.shadowRoot.querySelectorAll("input[data-k]").forEach((cb) => cb.addEventListener("change", (e) => this._emit({ ...this._config, [e.target.getAttribute("data-k")]: e.target.checked })));
    }
}

if (!customElements.get("wearablesync-calendar-card-editor")) customElements.define("wearablesync-calendar-card-editor", WearableSyncCalendarCardEditor);
if (!customElements.get("wearablesync-calendar-card")) customElements.define("wearablesync-calendar-card", WearableSyncCalendarCard);