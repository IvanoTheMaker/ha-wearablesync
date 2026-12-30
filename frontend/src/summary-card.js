import { escHtml,
    renderMetricGrid,
    themeColor,
    DEVICE_ICON_OPTIONS,
    SHARED_CARD_THEME_CSS,
    STYLE_LABELS,
    buildAccountOptionsHtml,
    cyberHeroArc,
    fmtDist,
    fmtDurShort,
    fmtHm,
    fmtWeight,
    getUnitOptions,
    isImperial,
    inferDeviceKind,
    loadAccountOptions,
    renderDeviceSvg,
    svgRing,
    svgSparkline,
    tr,
    getSportVisual,
    calcDelta7d,
    getMetricBadge,
    renderContextPill,
    fmtFriendlyDay,
    trSport,
    haNavigate,
    formatSyncStatus,
    renderSkeletonHtml,
    showCardError,
    withAccount,
} from "./shared.js";

const DEFAULT_CUSTOM_BADGES = ["steps", "sleep", "recovery", "vitals", "workout", "weight", "hrv", "fat_rate"];

const SUMMARY_DEFAULT_CFG = {
    account: "",
    title: "WearableSync Overview",
    theme_style: "cyber",
    device_icon: "auto",
    unit_system: "auto",
    show_style_switcher: true,
    hide_controls: false,
    badge_count: "auto",
    custom_badges: [...DEFAULT_CUSTOM_BADGES],
    nav_path: "",
    nav_steps: "",
    nav_sleep: "",
    nav_recovery: "",
    nav_vitals: "",
    nav_workout: "",
    nav_weight: "",
    show_steps: true, show_sleep: true, show_recovery: true,
    show_vitals: true, show_workout: true, show_weight: true,
};

function getBadgeCatalog(h) {
    return [
        ["steps", tr(h, "steps_today")],
        ["sleep", tr(h, "sleep_lbl")],
        ["recovery", `${tr(h, "recovery")} (Auto)`],
        ["hybrid_charge", tr(h, "hybrid_charge")],
        ["biocharge", "BioCharge"],
        ["readiness", tr(h, "readiness")],
        ["hrv", "HRV"],
        ["vitals", `${tr(h, "vitals")} (Auto)`],
        ["resting_hr", tr(h, "rhr")],
        ["stress", tr(h, "stress_cur")],
        ["pai", tr(h, "pai")],
        ["spo2", tr(h, "spo2")],
        ["workout", tr(h, "last_workout")],
        ["weight", tr(h, "body_weight")],
        ["fat_rate", tr(h, "fat")],
        ["bmi", "BMI"],
    ];
}

class WearableSyncSummaryCard extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...SUMMARY_DEFAULT_CFG };
        this._style = "cyber";
        this._loaded = false;
        this._lastFetch = 0;
        this._rawData = null;
    }

    static getConfigElement() { return document.createElement("wearablesync-summary-card-editor"); }
    static getStubConfig() { return { ...SUMMARY_DEFAULT_CFG }; }

    setConfig(config) {
        const prevAcc = this._config?.account || "";
        this._config = { ...SUMMARY_DEFAULT_CFG, ...(config || {}) };
        if (this._config.theme_style && STYLE_LABELS[this._config.theme_style]) this._style = this._config.theme_style;
        if (this._loaded) {
            if (prevAcc !== (this._config.account || "")) this._fetchData();
            else if (this._rawData) this._render();
        }
    }

    getCardSize() { return 5; }

    set hass(hass) {
        this._hass = hass;
        const now = Date.now();
        if (!this._loaded) {
            this._loaded = true;
            this._style = this._config.theme_style || "cyber";
            this.shadowRoot.innerHTML = `<style>${SHARED_CARD_THEME_CSS}</style><ha-card class="style-${this._style}">${renderSkeletonHtml(4)}</ha-card>`;
            this._fetchData();
        } else if (now - this._lastFetch > 120000) {
            this._fetchData();
        }
    }

    async _fetchData() {
        if (!this._hass) return;
        this._lastFetch = Date.now();
        const acc = this._config.account || "";
        try {
            const capsRes = await this._hass.callApi("GET", withAccount("wearablesync/capabilities", acc));
            const caps = new Set(capsRes.capabilities || []);
            const [bioRes, wRes, bodyRes] = await Promise.all([
                this._hass.callApi("GET", withAccount("wearablesync/biometrics?days=14", acc)),
                caps.has("workouts") ? this._hass.callApi("GET", withAccount("wearablesync/workouts?limit=1", acc)) : Promise.resolve({ workouts: [] }),
                caps.has("scale") ? this._hass.callApi("GET", withAccount("wearablesync/body", acc)) : Promise.resolve({ latest: {}, records: [] }),
            ]);
            const lastW = (wRes.workouts || [])[0] || null;
            let wDetail = null;
            if (lastW) {
                try { wDetail = await this._hass.callApi("GET", withAccount(`wearablesync/workout/${lastW.trackid}`, acc)); } catch (e) { }
            }
            this._rawData = {
                caps: Array.from(caps),
                brand: capsRes.brand || "WearableSync",
                provider: capsRes.provider || "",
                device: capsRes.devices?.wearable_name || capsRes.brand || "WearableSync",
                bio: bioRes.latest || {}, bioDays: bioRes.days || [],
                workout: lastW, workoutCharts: wDetail?.charts || {},
                body: bodyRes.latest || {}, bodyRecords: (bodyRes.records || []).slice(-14),
            };
            this._render();
        } catch (e) {
            showCardError(this.shadowRoot.querySelector("ha-card"), this._hass, e, () => this._fetchData());
        }
    }

    _buildTile(type, d, strict = false) {
        const imp = isImperial(this._hass, this._config.unit_system);
        const h = this._hass, caps = new Set(d.caps || []), { bio, bioDays, workout, workoutCharts, body, bodyRecords } = d, c = this._config;
        const navFor = (k) => String(c[k] || c.nav_path || "").trim();
        const isGarmin = d.provider === "garmin";
        const isXiaomi = d.provider === "xiaomi";

        if (type === "steps") {
            if (!strict && !caps.has("steps") && bio.steps == null) return null;
            const steps = bio.steps ?? 0, goal = bio.step_goal || 8000, pct = Math.min(100, Math.round((steps / goal) * 100));
            return {
                icon: "👟", color: "#10b981", title: tr(h, "steps_today"), value: bio.steps != null ? steps.toLocaleString() : "-",
                sub: `/ ${goal.toLocaleString()} (${pct}%)`, pct, spark: bioDays.map((x) => x.steps),
                isTrend: true, badge: steps > 0 ? calcDelta7d(bioDays, "steps", steps, bio.date_str, { higherIsGood: true, isPct: true, minAbs: 2 }) : null,
                nav: navFor("nav_steps"),
            };
        }
        if (type === "sleep") {
            if (!strict && !caps.has("sleep") && bio.sleep_total_min == null) return null;
            const tot = bio.sleep_total_min;
            const slpBadge = bio.sleep_score != null ? getMetricBadge(h, "sleep_score", bio.sleep_score) : calcDelta7d(bioDays, "sleep_total_min", tot, bio.date_str, { higherIsGood: true, isPct: true, minAbs: 2 });
            return {
                icon: "🌙", color: "#6366f1", title: tr(h, "sleep_lbl"), value: tot ? fmtHm(tot) : "-",
                sub: bio.sleep_score ? `${tr(h, "score_short")} ${bio.sleep_score} • ${escHtml(bio.sleep_start)}→${escHtml(bio.sleep_end)}` : tr(h, "last_night"),
                pct: bio.sleep_score != null ? bio.sleep_score : (tot ? Math.min(100, Math.round((tot / 480) * 100)) : 0),
                spark: bioDays.map((x) => x.sleep_total_min).filter((v) => v > 0),
                isTrend: bio.sleep_score == null, badge: slpBadge,
                nav: navFor("nav_sleep"),
            };
        }
        if (type === "recovery") {
            if (!strict && bio.hybrid_charge == null && bio.readiness == null && bio.biocharge_physical == null && bio.hrv_avg == null) return null;
            const mainVal = bio.hybrid_charge != null
                ? `${bio.hybrid_charge}`
                : bio.readiness != null
                    ? `${bio.readiness}`
                    : bio.biocharge_physical != null
                        ? `${Math.round(bio.biocharge_physical)}%`
                        : (bio.hrv_avg != null ? `${bio.hrv_avg} ms` : "-");
            const lbl = bio.hybrid_charge != null
                ? (isGarmin ? tr(h, "body_battery") : tr(h, "hybrid_charge"))
                : bio.readiness != null
                    ? (isGarmin ? tr(h, "tr_readiness") : tr(h, "readiness"))
                    : bio.biocharge_physical != null ? "BioCharge" : "HRV";
            const recBadge = bio.hybrid_charge != null
                ? getMetricBadge(h, "readiness", bio.hybrid_charge)
                : bio.readiness != null
                    ? getMetricBadge(h, "readiness", bio.readiness)
                    : bio.biocharge_physical != null
                        ? getMetricBadge(h, "biocharge_physical", bio.biocharge_physical)
                        : calcDelta7d(bioDays, "hrv_avg", bio.hrv_avg, bio.date_str, { higherIsGood: true, isPct: true, minAbs: 2 });
            const subParts = [];
            if (bio.hybrid_charge != null && bio.hybrid_charge_wake != null) {
                const dr = bio.hybrid_charge - bio.hybrid_charge_wake;
                subParts.push(`${isGarmin ? tr(h, "bb_peak") : tr(h, "hc_wake")} ${bio.hybrid_charge_wake} (${dr >= 0 ? "+" : ""}${dr})`);
            } else if (bio.biocharge_mental != null) {
                subParts.push(`${tr(h, "bio_ment")} ${Math.round(bio.biocharge_mental)}%`);
            }
            if (bio.hrv_avg != null) subParts.push(`HRV ${bio.hrv_avg}ms`);
            if (bio.skin_temp_delta != null) {
                const dv = imp ? Number((bio.skin_temp_delta * 1.8).toFixed(1)) : bio.skin_temp_delta;
                subParts.push(`${tr(h, "skin_temp")} ${dv > 0 ? "+" : ""}${dv}${imp ? "°F" : "°C"}`);
            }
            if (bio.emotion_label) subParts.push(escHtml(bio.emotion_label));
            return {
                icon: "⚡", color: "#22d3ee", title: lbl, value: mainVal, sub: subParts.join(" • ") || tr(h, "recovery"),
                pct: bio.hybrid_charge ?? bio.readiness ?? bio.biocharge_physical ?? 75,
                spark: bioDays.map((x) => x.hybrid_charge ?? x.hrv_avg ?? x.biocharge_physical),
                isTrend: bio.hybrid_charge == null && bio.readiness == null && bio.biocharge_physical == null,
                badge: recBadge,
                nav: navFor("nav_recovery"),
            };
        }
        if (type === "hybrid_charge") {
            const v = bio.hybrid_charge;
            const wk = bio.hybrid_charge_wake;
            const drain = (v != null && wk != null) ? (v - wk) : null;
            const wakeLbl = isGarmin ? tr(h, "bb_peak") : tr(h, "hc_wake");
            const subTxt = v == null
                ? tr(h, "hc_needs_sleep")
                : (wk != null ? `${wakeLbl} ${wk} • ${drain >= 0 ? "+" : ""}${drain}` : tr(h, "recovery"));
            return {
                icon: "🔋", color: "#10b981", title: isGarmin ? tr(h, "body_battery") : tr(h, "hybrid_charge"), value: v != null ? `${v}` : "--",
                sub: subTxt, pct: v ?? 0, spark: bioDays.map((x) => x.hybrid_charge),
                isTrend: false, badge: v != null ? getMetricBadge(h, "readiness", v) : null,
                nav: navFor("nav_recovery"),
            };
        }
        if (type === "biocharge") {
            const v = bio.biocharge_physical;
            return {
                icon: "⚡", color: "#22d3ee", title: "BioCharge", value: v != null ? `${Math.round(v)}%` : "-",
                sub: bio.biocharge_mental != null ? `${tr(h, "bio_ment")} ${Math.round(bio.biocharge_mental)}%` : tr(h, "recovery"),
                pct: v ?? 0, spark: bioDays.map((x) => x.biocharge_physical),
                isTrend: false, badge: v != null ? getMetricBadge(h, "biocharge_physical", v) : null,
                nav: navFor("nav_recovery"),
            };
        }
        if (type === "readiness") {
            const v = bio.readiness;
            return {
                icon: "⚡", color: "#38bdf8", title: isGarmin ? tr(h, "tr_readiness") : tr(h, "readiness"), value: v != null ? `${v}` : "-",
                sub: bio.hrv_avg != null ? `HRV ${bio.hrv_avg} ms` : tr(h, "recovery"),
                pct: v ?? 0, spark: bioDays.map((x) => x.readiness),
                isTrend: false, badge: v != null ? getMetricBadge(h, "readiness", v) : null,
                nav: navFor("nav_recovery"),
            };
        }
        if (type === "hybrid_charge") {
            const v = bio.hybrid_charge;
            const wk = bio.hybrid_charge_wake;
            const drain = (v != null && wk != null) ? (v - wk) : null;
            const subTxt = v == null
                ? tr(h, "hc_needs_sleep")
                : (wk != null ? `${(isGarmin ? tr(h, "bb_peak") : tr(h, "hc_wake"))} ${wk} • ${drain >= 0 ? "+" : ""}${drain}` : tr(h, "recovery"));
            return {
                icon: "🔋", color: "#10b981", title: isGarmin ? tr(h, "body_battery") : tr(h, "hybrid_charge"), value: v != null ? `${v}` : "--",
                sub: subTxt, pct: v ?? 0, spark: bioDays.map((x) => x.hybrid_charge),
                isTrend: false, badge: v != null ? getMetricBadge(h, "readiness", v) : null,
                nav: navFor("nav_recovery"),
            };
        }
        if (type === "biocharge") {
            const v = bio.biocharge_physical;
            return {
                icon: "⚡", color: "#22d3ee", title: "BioCharge", value: v != null ? `${Math.round(v)}%` : "-",
                sub: bio.biocharge_mental != null ? `${tr(h, "bio_ment")} ${Math.round(bio.biocharge_mental)}%` : tr(h, "recovery"),
                pct: v ?? 0, spark: bioDays.map((x) => x.biocharge_physical),
                isTrend: false, badge: v != null ? getMetricBadge(h, "biocharge_physical", v) : null,
                nav: navFor("nav_recovery"),
            };
        }
        if (type === "readiness") {
            const v = bio.readiness;
            return {
                icon: "⚡", color: "#38bdf8", title: tr(h, "readiness"), value: v != null ? `${v}` : "-",
                sub: bio.hrv_avg != null ? `HRV ${bio.hrv_avg} ms` : tr(h, "recovery"),
                pct: v ?? 0, spark: bioDays.map((x) => x.readiness),
                isTrend: false, badge: v != null ? getMetricBadge(h, "readiness", v) : null,
                nav: navFor("nav_recovery"),
            };
        }
        if (type === "hrv") {
            const v = bio.hrv_avg ?? bio.hrv_last;
            return {
                icon: "〰️", color: "#10b981", title: "HRV", value: v != null ? `${v} ms` : "-",
                sub: bio.hrv_last != null ? `${tr(h, "hrv_last")}: ${bio.hrv_last} ms` : tr(h, "recovery"),
                pct: Math.min(100, v || 0), spark: bioDays.map((x) => x.hrv_avg ?? x.hrv_last),
                isTrend: true, badge: v != null ? calcDelta7d(bioDays, "hrv_avg", v, bio.date_str, { higherIsGood: true, isPct: true, minAbs: 2 }) : null,
                nav: navFor("nav_recovery"),
            };
        }
        if (type === "vitals") {
            if (!strict && bio.resting_hr == null && bio.stress_current == null && bio.pai_total == null && bio.spo2 == null) return null;
            const hr = bio.resting_hr != null ? `${bio.resting_hr} bpm` : null, st = (bio.stress_current ?? bio.stress_avg) != null ? `${tr(h, "stress_cur")} ${bio.stress_current ?? bio.stress_avg}` : null;
            const paiLbl = isXiaomi ? "Vitality" : "PAI";
            const sub = [bio.pai_total != null ? `${paiLbl} ${bio.pai_total}` : null, bio.spo2 != null ? `SpO2 ${bio.spo2}%` : null, bio.lactate_hr != null ? `${tr(h, "lactate")} ${bio.lactate_hr}` : null, st && hr ? st : null].filter(Boolean).join(" • ");
            const vitBadge = bio.resting_hr != null
                ? calcDelta7d(bioDays, "resting_hr", bio.resting_hr, bio.date_str, { higherIsGood: false, isPct: false, unit: "bpm", minAbs: 1 })
                : getMetricBadge(h, "stress_avg", bio.stress_current ?? bio.stress_avg);
            return {
                icon: "❤️", color: "#ef4444", title: tr(h, "vitals"), value: hr || st || (bio.pai_total != null ? `${paiLbl} ${bio.pai_total}` : "-"),
                sub: sub || tr(h, "daily_state"), pct: Math.min(100, bio.stress_current ?? bio.resting_hr ?? 50),
                spark: bioDays.map((x) => x.stress_avg ?? x.resting_hr),
                isTrend: bio.resting_hr != null, badge: vitBadge,
                nav: navFor("nav_vitals"),
            };
        }
        if (type === "resting_hr") {
            const v = bio.resting_hr;
            return {
                icon: "❤️", color: "#ef4444", title: tr(h, "rhr"), value: v != null ? `${v} bpm` : "-",
                sub: tr(h, "daily_state"), pct: Math.min(100, v || 0), spark: bioDays.map((x) => x.resting_hr),
                isTrend: true, badge: v != null ? calcDelta7d(bioDays, "resting_hr", v, bio.date_str, { higherIsGood: false, isPct: false, unit: "bpm", minAbs: 1 }) : null,
                nav: navFor("nav_vitals"),
            };
        }
        if (type === "stress") {
            const v = bio.stress_current ?? bio.stress_avg;
            return {
                icon: "🌀", color: "#f59e0b", title: tr(h, "stress_cur"), value: v != null ? `${v}` : "-",
                sub: bio.stress_max != null ? `${tr(h, "stress_mm")}: ${bio.stress_min ?? "-"}/${bio.stress_max}` : tr(h, "daily_state"),
                pct: Math.min(100, v || 0), spark: bioDays.map((x) => x.stress_avg),
                isTrend: false, badge: v != null ? getMetricBadge(h, "stress_avg", v) : null,
                nav: navFor("nav_vitals"),
            };
        }
        if (type === "pai") {
            const v = bio.pai_total;
            return {
                icon: "🛡️", color: "#ec4899", title: isXiaomi ? tr(h, "vitality") : tr(h, "pai"), value: v != null ? `${v}` : "-",
                sub: tr(h, "st_goal"), pct: Math.min(100, v || 0), spark: bioDays.map((x) => x.pai_total),
                isTrend: false, badge: v != null ? getMetricBadge(h, "pai_total", v) : null,
                nav: navFor("nav_vitals"),
            };
        }
        if (type === "spo2") {
            const v = bio.spo2;
            return {
                icon: "🫁", color: "#14b8a6", title: tr(h, "spo2"), value: v != null ? `${v}%` : "-",
                sub: tr(h, "vitals"), pct: v || 0, spark: bioDays.map((x) => x.spo2),
                isTrend: false, badge: v != null ? getMetricBadge(h, "spo2", v) : null,
                nav: navFor("nav_vitals"),
            };
        }
        if (type === "workout") {
            if (!strict && !workout) return null;
            if (!workout) return { icon: "🏅", color: "#f59e0b", title: tr(h, "last_workout"), value: "-", sub: tr(h, "no_act"), pct: 0, spark: [], nav: navFor("nav_workout") };
            const sp = getSportVisual(workout.type_id, workout.sport_name, workout.gear_name);
            const km = workout.distance_km > 0 ? fmtDist(workout.distance_km, imp) : fmtDurShort(workout.duration_s);
            const hrPts = (workoutCharts.hr || []).map((p) => p.v), step = Math.max(1, Math.floor(hrPts.length / 28));
            return {
                icon: sp.icon, color: sp.color, title: tr(h, "last_workout"), value: km,
                sub: escHtml(`${trSport(h, workout.sport_name)} • ${fmtFriendlyDay(h, workout.iso_date, workout.short_date)}`),
                pct: Math.min(100, Math.round(((workout.te_aerobic || 3) / 5) * 100)), spark: hrPts.filter((_, i) => i % step === 0),
                nav: navFor("nav_workout"),
            };
        }
        if (type === "weight") {
            if (!strict && body.weight == null) return null;
            const wConv = imp ? bodyRecords.map((r) => ({ ...r, weight: r.weight != null ? r.weight * 2.20462 : null })) : bodyRecords;
            const curW = body.weight != null ? (imp ? body.weight * 2.20462 : body.weight) : null;
            return {
                icon: "⚖️", color: "#a855f7", title: tr(h, "body_weight"), value: body.weight != null ? fmtWeight(body.weight, imp) : "-",
                sub: [
                    body.fat_rate != null ? `${tr(h, "fat_col")} ${Number(body.fat_rate).toFixed(1)}%` : null,
                    body.bmi != null ? `BMI ${Number(body.bmi).toFixed(1)}` : null,
                ].filter(Boolean).join(" • ") || tr(h, "no_scale"),
                pct: body.body_score || 60, spark: bodyRecords.map((r) => r.weight),
                isTrend: true, badge: curW != null ? calcDelta7d(wConv, "weight", curW, null, { neutral: true, isPct: false, unit: imp ? "lb" : "kg", minAbs: 0.1 }) : null,
                nav: navFor("nav_weight"),
            };
        }
        if (type === "fat_rate") {
            const v = body.fat_rate;
            return {
                icon: "🔥", color: "#f97316", title: tr(h, "fat"), value: v != null ? `${Number(v).toFixed(1)}%` : "-",
                sub: body.muscle_rate != null ? `${tr(h, "muscle")} ${Number(body.muscle_rate).toFixed(1)}%` : tr(h, "body_title"),
                pct: v || 0, spark: bodyRecords.map((r) => r.fat_rate),
                isTrend: true, badge: v != null ? calcDelta7d(bodyRecords, "fat_rate", v, null, { higherIsGood: false, isPct: false, unit: "%", minAbs: 0.1 }) : null,
                nav: navFor("nav_weight"),
            };
        }
        if (type === "bmi") {
            const v = body.bmi;
            return {
                icon: "📊", color: "#eab308", title: "BMI", value: v != null ? `${Number(v).toFixed(1)}` : "-",
                sub: body.stand_body_weight ? `${tr(h, "ideal_w")}: ${fmtWeight(body.stand_body_weight, imp)}` : tr(h, "body_title"),
                pct: v ? Math.min(100, Math.round((v / 35) * 100)) : 0, spark: bodyRecords.map((r) => r.bmi),
                isTrend: true, badge: null, nav: navFor("nav_weight"),
            };
        }
        return null;
    }

    _buildItems(d) {
        const c = this._config;
        const cnt = c.badge_count;
        if (cnt && cnt !== "auto" && Number(cnt) > 0) {
            const n = Math.min(8, Math.max(1, Number(cnt)));
            const slots = Array.isArray(c.custom_badges) ? c.custom_badges : DEFAULT_CUSTOM_BADGES;
            const out = [];
            for (let i = 0; i < n; i++) {
                const type = slots[i] || DEFAULT_CUSTOM_BADGES[i] || "steps";
                const tile = this._buildTile(type, d, true);
                if (tile) out.push(tile);
            }
            return out;
        }
        const classic = [
            c.show_steps ? "steps" : null,
            c.show_sleep ? "sleep" : null,
            c.show_recovery ? "recovery" : null,
            c.show_vitals ? "vitals" : null,
            c.show_workout ? "workout" : null,
            c.show_weight ? "weight" : null,
        ].filter(Boolean);
        return classic.map((t) => this._buildTile(t, d, false)).filter(Boolean);
    }

    _render() {
        if (!this._rawData) return;
        const d = this._rawData, items = this._buildItems(d), st = this._style, title = this._config.title || d.device;
        const devKind = this._config.device_icon && this._config.device_icon !== "auto" ? this._config.device_icon : inferDeviceKind(d.device);

        const navAttr = (it, cls) => it.nav ? `class="${cls} nav-link" data-nav="${escHtml(it.nav)}" role="button" tabindex="0"` : `class="${cls}"`;

        const hideCtrl = !!this._config.hide_controls;
        const switcherHtml = this._config.show_style_switcher
            ? `<select id="stSel">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${st === k ? "selected" : ""}>${l}</option>`).join("")}</select>` : "";
        const syncTxt = formatSyncStatus(this._hass, d.bio?.date_str);
        const brandLabel = String(d.brand || "WearableSync").toUpperCase();
        const rightHtml = hideCtrl
            ? ""
            : `<div class="hdr-r">${switcherHtml}<button id="refBtn" title="${tr(this._hass, "refresh")}">↻</button></div>`;

        let headerHtml = `<div class="hdr"><div class="hdr-t">${renderDeviceSvg(devKind, 28, st === "futuristic")}<span>${escHtml(title)}</span><span class="hdr-sub">• ${escHtml(d.device)} (${escHtml(d.brand || "WearableSync")}) • ${syncTxt}</span></div>${rightHtml}</div>`;
        const tip7 = tr(this._hass, "vs_7d");
        const pill = (it) => renderContextPill(it.badge, it.isTrend ? tip7 : "");

        if (st === "cyber" || st === "editorial") {
            const firstIt = items[0] || { pct: 70, value: "-", title: "" };
            const subCol = themeColor("#38bdf8", st);
            headerHtml = `
        <div class="hdr" style="margin-bottom:8px;">
          <div style="display:flex; align-items:center; gap:9px;">${renderDeviceSvg(devKind, 36, st === "cyber")}<div><div style="font-size:13px; font-weight:700; color:var(--primary-text-color);">${escHtml(d.device)}</div><div style="font-size:10px; color:${subCol}; letter-spacing:0.6px; text-transform:uppercase;">${escHtml(brandLabel)} • ${syncTxt}</div></div></div>
          ${rightHtml}
        </div>
        <div class="cy-hero"><div style="font-size:11px; color:var(--secondary-text-color); letter-spacing:0.8px; text-transform:uppercase;">${escHtml(title)}</div>${cyberHeroArc(firstIt.pct, firstIt.value, firstIt.title, "#22d3ee", st)}</div><div class="cy-div"></div>`;
        }

        const tilesHtml = renderMetricGrid(items, {
            style: st,
            sparkFn: svgSparkline,
            ringFn: svgRing,
            pillFn: pill,
            navAttrFn: navAttr,
            prefix: "sm",
            tip7,
        });

        this.shadowRoot.innerHTML = `
      <style>
        ${SHARED_CARD_THEME_CSS}
        .hdr { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
        .hdr-t { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 7px; }
        .hdr-sub { font-size: 11px; color: var(--secondary-text-color); font-weight: 400; }
        .hdr-r { display: flex; gap: 6px; align-items: center; }
        select, button { background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 4px 8px; font-size: 12px; cursor: pointer; }
        .nav-link { cursor: pointer; transition: transform 0.14s ease, filter 0.14s ease; }
        .nav-link:hover { filter: brightness(1.12); transform: translateY(-1px); }
        .nav-link:active { transform: scale(0.98); }
        .g-zepp { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); gap: 10px; }
        .t-zepp { background: var(--secondary-background-color); border-radius: 14px; padding: 11px 12px; }
        .t-zepp .t-top { font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--secondary-text-color); margin-bottom: 6px; }
        .t-zepp .t-mid { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
        .t-zepp .v { font-size: 20px; font-weight: 700; line-height: 1.1; }
        .t-zepp .s { font-size: 11px; color: var(--secondary-text-color); margin-top: 3px; }
        .g-mush { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 8px; }
        .t-mush { display: flex; align-items: center; gap: 11px; background: var(--secondary-background-color); border-radius: 14px; padding: 10px 12px; }
        .m-ico { width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0; }
        .m-txt { min-width: 0; }
        .m-val { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
        .m-ttl { font-size: 12px; font-weight: 500; color: var(--secondary-text-color); }
        .m-sub { font-size: 11px; color: var(--secondary-text-color); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .g-tech { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); gap: 8px; }
        .t-tech { background: rgba(2, 6, 23, 0.55); border: 1px solid rgba(56,189,248,0.28); border-left: 3px solid #38bdf8; border-radius: 4px; padding: 9px 10px; }
        .tc-head { display: flex; justify-content: space-between; font-size: 10px; color: #94a3b8; letter-spacing: 0.6px; }
        .tc-val { font-size: 20px; font-weight: 700; margin: 4px 0; color: #f8fafc; }
        .tc-bar { height: 4px; background: rgba(148,163,184,0.2); margin-bottom: 5px; }
        .tc-bar div { height: 100%; }
        .tc-sub { font-size: 10px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .g-fut { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 175px), 1fr)); gap: 10px; }
        .t-fut { display: flex; align-items: center; gap: 11px; background: linear-gradient(135deg, rgba(255,255,255,0.07), rgba(255,255,255,0.02)); border: 1px solid rgba(148,163,184,0.22); border-radius: 16px; padding: 11px 12px; }
        .f-ttl { font-size: 11px; color: #cbd5e1; text-transform: uppercase; letter-spacing: 0.5px; }
        .f-val { font-size: 20px; font-weight: 700; color: #f8fafc; line-height: 1.15; margin-top: 2px; }
        .f-sub { font-size: 11px; color: #94a3b8; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .cy-hero { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
        .cy-div { height: 2px; margin: 10px 0 12px; border-radius: 99px; background: linear-gradient(90deg, #10b981, #22d3ee, #f59e0b, #ef4444); box-shadow: 0 0 8px rgba(34,211,238,0.45); }
        .g-cyber { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 145px), 1fr)); gap: 10px; }
        .t-cyber { background: linear-gradient(170deg, rgba(15,23,42,0.92), rgba(10,18,34,0.96)); border: 1px solid; border-radius: 14px; padding: 10px 11px; display: flex; flex-direction: column; justify-content: space-between; gap: 4px; }
        .cy-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
        .cy-lbl { font-size: 11px; font-weight: 600; color: #cbd5e1; }
        .cy-val { font-size: 21px; font-weight: 800; color: #f8fafc; line-height: 1.1; }
        .cy-sub { font-size: 10px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      </style>
      <ha-card class="style-${st}">${headerHtml}${tilesHtml}</ha-card>`;

        this.shadowRoot.getElementById("refBtn")?.addEventListener("click", async (e) => {
            const btn = e.currentTarget;
            if (btn) { btn.disabled = true; btn.textContent = "⌛"; }
            try { await this._hass.callApi("POST", withAccount("wearablesync/refresh", this._config.account)); } catch (err) { }
            await this._fetchData();
            if (btn) { btn.disabled = false; btn.textContent = "↻"; }
        });
        const sel = this.shadowRoot.getElementById("stSel");
        if (sel) sel.addEventListener("change", (e) => { this._style = e.target.value; this._render(); });
        this.shadowRoot.querySelectorAll("[data-nav]").forEach((el) => {
            const target = el.getAttribute("data-nav");
            if (!target) return;
            el.addEventListener("click", () => haNavigate(target));
            el.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); haNavigate(target); }
            });
        });
    }
}

class WearableSyncSummaryCardEditor extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: "open" });
        this._config = { ...SUMMARY_DEFAULT_CFG };
        this._rendered = false;
        this._detailsOpen = false;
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
    setConfig(config) { this._config = { ...SUMMARY_DEFAULT_CFG, ...(config || {}) }; this._render(); }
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
        const cnt = c.badge_count || "auto";
        const isCustom = cnt !== "auto" && Number(cnt) > 0;
        const nSlots = isCustom ? Math.min(8, Math.max(1, Number(cnt))) : 0;
        const catalog = getBadgeCatalog(h);
        const curSlots = Array.isArray(c.custom_badges) ? c.custom_badges : DEFAULT_CUSTOM_BADGES;

        const baseToggles = [
            ["show_style_switcher", tr(h, "show_switcher")], ["hide_controls", tr(h, "hide_controls")],
        ];
        const classicToggles = [
            ["show_steps", tr(h, "steps_today")], ["show_sleep", tr(h, "sleep_lbl")],
            ["show_recovery", tr(h, "recovery")], ["show_vitals", tr(h, "vitals")],
            ["show_workout", tr(h, "last_workout")], ["show_weight", tr(h, "body_weight")],
        ];
        const tileNavs = [
            ["nav_steps", tr(h, "steps_today")], ["nav_sleep", tr(h, "sleep_lbl")],
            ["nav_recovery", tr(h, "recovery")], ["nav_vitals", tr(h, "vitals")],
            ["nav_workout", tr(h, "last_workout")], ["nav_weight", tr(h, "body_weight")],
        ];
        const hasCustomNav = tileNavs.some(([k]) => !!c[k]);
        const isOpen = this._detailsOpen || hasCustomNav;
        const slotHtml = isCustom
            ? Array.from({ length: nSlots }, (_, idx) => {
                const val = curSlots[idx] || DEFAULT_CUSTOM_BADGES[idx] || "steps";
                return `<div class="row"><label>${tr(h, "badge_slot")} ${idx + 1}</label><select data-slot="${idx}">${catalog.map(([k, l]) => `<option value="${k}" ${val === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>`;
            }).join("")
            : classicToggles.map(([k, l]) => `<label class="row" style="cursor:pointer;"><span>${l}</span><input type="checkbox" data-k="${k}" ${c[k] ? "checked" : ""}/></label>`).join("");

        this.shadowRoot.innerHTML = `
      <style>.ed { display: flex; flex-direction: column; gap: 10px; } .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; } input[type="text"], select { padding: 6px 8px; border-radius: 6px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); min-width: 150px; } input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--primary-color); } details { border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 10px; } summary { cursor: pointer; font-size: 13px; font-weight: 600; } .sub-ed { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; } .hint { font-size: 11px; color: var(--secondary-text-color); }</style>
      <div class="ed">
        <div class="row"><label>${tr(h, "account_lbl")}</label><select id="account">${buildAccountOptionsHtml(h, this._accOptions, c.account)}</select></div>
        <div class="row"><label>${tr(h, "title")}</label><input type="text" id="title" value="${escHtml(c.title)}"/></div>
        <div class="row"><label>${tr(h, "style")}</label><select id="theme_style">${Object.entries(STYLE_LABELS).map(([k, l]) => `<option value="${k}" ${c.theme_style === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "device_icon")}</label><select id="device_icon">${DEVICE_ICON_OPTIONS.map(([k, l]) => `<option value="${k}" ${c.device_icon === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "unit_system")}</label><select id="unit_system">${getUnitOptions(h).map(([k, l]) => `<option value="${k}" ${c.unit_system === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="row"><label>${tr(h, "badge_count")}</label><select id="badge_count"><option value="auto" ${cnt === "auto" ? "selected" : ""}>${tr(h, "badge_auto")}</option>${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}" ${String(cnt) === String(n) ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        ${slotHtml}
        <div class="row"><label>${tr(h, "nav_path")}</label><input type="text" id="nav_path" value="${escHtml(c.nav_path)}" placeholder="/lovelace/wearable"/></div>
        <details id="navDet" ${isOpen ? "open" : ""}>
          <summary>${tr(h, "nav_per_tile")}</summary>
          <div class="sub-ed">
            <div class="hint">${tr(h, "nav_hint")}</div>
            ${tileNavs.map(([k, l]) => `<div class="row"><label>${l}</label><input type="text" data-navk="${k}" value="${escHtml(c[k])}" placeholder="${escHtml(c.nav_path || "/lovelace/...")}"/></div>`).join("")}
          </div>
        </details>
        ${baseToggles.map(([k, l]) => `<label class="row" style="cursor:pointer;"><span>${l}</span><input type="checkbox" data-k="${k}" ${c[k] ? "checked" : ""}/></label>`).join("")}
      </div>`;
        ["account", "title", "theme_style", "device_icon", "unit_system", "nav_path"].forEach((id) => this.shadowRoot.getElementById(id).addEventListener("change", (e) => this._emit({ ...this._config, [id]: e.target.value })));
        this.shadowRoot.getElementById("badge_count").addEventListener("change", (e) => {
            const val = e.target.value;
            const next = { ...this._config, badge_count: val, custom_badges: [...curSlots] };
            this._emit(next);
            this._render();
        });
        this.shadowRoot.querySelectorAll("select[data-slot]").forEach((sel) => sel.addEventListener("change", (e) => {
            const idx = Number(e.target.getAttribute("data-slot"));
            const arr = [...curSlots];
            while (arr.length <= idx) arr.push(DEFAULT_CUSTOM_BADGES[arr.length] || "steps");
            arr[idx] = e.target.value;
            this._emit({ ...this._config, custom_badges: arr });
        }));
        this.shadowRoot.getElementById("navDet").addEventListener("toggle", (e) => { this._detailsOpen = e.target.open; });
        this.shadowRoot.querySelectorAll("input[data-navk]").forEach((inp) => inp.addEventListener("change", (e) => this._emit({ ...this._config, [e.target.getAttribute("data-navk")]: e.target.value })));
        this.shadowRoot.querySelectorAll("input[data-k]").forEach((cb) => cb.addEventListener("change", (e) => this._emit({ ...this._config, [e.target.getAttribute("data-k")]: e.target.checked })));
    }
}

if (!customElements.get("wearablesync-summary-card-editor")) customElements.define("wearablesync-summary-card-editor", WearableSyncSummaryCardEditor);
if (!customElements.get("wearablesync-summary-card")) customElements.define("wearablesync-summary-card", WearableSyncSummaryCard);