#!/usr/bin/env python3
"""Compila src/*.js + Leaflet 1.9.4 offline in un unico wearablesync-cards.js."""
import json
import os
import re

here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, "src")
vendor = os.path.join(here, "vendor")


def _read_src(path: str) -> str:
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            return f.read()
    except UnicodeDecodeError:
        print(f"ATTENZIONE: '{os.path.basename(path)}' non e' in UTF-8! Risalvalo in UTF-8.")
        with open(path, "r", encoding="cp1252", errors="replace") as f:
            return f.read()


def _strip_module_syntax(code: str) -> str:
    code = re.sub(
        r'^export\s*\{[\s\S]*?\}\s*from\s*["\']\.\/[^"\']+["\'];\s*',
        "",
        code,
        flags=re.M,
    )
    code = re.sub(
        r'^import\s*\{[\s\S]*?\}\s*from\s*["\']\.\/[^"\']+["\'];\s*',
        "",
        code,
        flags=re.M,
    )
    code = re.sub(r'^export\s+', "", code, flags=re.M)
    return code


leaflet_js = _read_src(os.path.join(vendor, "leaflet.js"))
leaflet_css = _read_src(os.path.join(vendor, "leaflet.css"))
leaflet_lic = _read_src(os.path.join(vendor, "LEAFLET-LICENSE")).strip()
# Evita 404 console su immagini marker di default non usate (usiamo circleMarker/SVG)
leaflet_css = re.sub(r'url\(images/[^)]+\)', "none", leaflet_css)

parts = [
    "// WearableSync Cards Bundle (includes bundled Leaflet 1.9.4)\n",
    f"/*\nLeaflet 1.9.4 License:\n{leaflet_lic}\n*/\n",
    f"const LEAFLET_CSS = {json.dumps(leaflet_css)};\n",
    f"if (!window.L) {{\n{leaflet_js}\n}}\n",
    """(() => {
  if (!document.getElementById("wearablesync-leaflet-css")) {
    const st = document.createElement("style");
    st.id = "wearablesync-leaflet-css";
    st.textContent = LEAFLET_CSS;
    document.head.appendChild(st);
  }
})();\n""",
]

for base_mod in ["themes.js", "i18n.js", "charts.js", "shared.js"]:
    parts.append(_strip_module_syntax(_read_src(os.path.join(src, base_mod))))
    parts.append("\n")

for mod in ["summary-card.js", "workout-card.js", "stats-card.js", "biometrics-card.js", "body-card.js", "calendar-card.js"]:
    code = _strip_module_syntax(_read_src(os.path.join(src, mod)))
    parts.append(f"(() => {{\n{code}\n}})();\n")

parts.append('''
window.customCards = window.customCards || [];
[
  { type: "wearablesync-summary-card", name: "WearableSync Overview", description: "Adaptive summary card with 6 visual styles" },
  { type: "wearablesync-workout-card", name: "WearableSync Workouts & Map", description: "Full workout detail, map, overlay charts, strength & 6 styles" },
  { type: "wearablesync-stats-card", name: "WearableSync Stats & Gear", description: "Period stats, gear mileage & workout list" },
  { type: "wearablesync-biometrics-card", name: "WearableSync Biometrics & Sleep", description: "Steps, sleep hypnogram, HRV, HybridCharge, Body Battery, Readiness" },
  { type: "wearablesync-body-card", name: "WearableSync Body & Scale", description: "Weight, BMI bar, body composition & history charts" },
  { type: "wearablesync-calendar-card", name: "WearableSync Calendar", description: "Interactive monthly calendar with workouts, steps, sleep & scale" }
].forEach((c) => {
  if (!window.customCards.some((x) => x.type === c.type)) window.customCards.push(c);
});
''')

out_path = os.path.join(here, "wearablesync-cards.js")
with open(out_path, "w", encoding="utf-8") as f:
    f.write("\n".join(parts))
print("Bundle creato:", out_path, os.path.getsize(out_path), "bytes")