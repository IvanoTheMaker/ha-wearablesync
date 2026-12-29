# ⚡ WearableSync (Unofficial)

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg?style=for-the-badge)](https://github.com/hacs/integration)
[![GitHub Release](https://img.shields.io/github/v/release/IvanoTheMaker/ha-wearablesync?style=for-the-badge&color=10B981)](https://github.com/IvanoTheMaker/ha-wearablesync/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg?style=for-the-badge)](https://www.gnu.org/licenses/agpl-3.0)
[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2024.1%2B-blueviolet?style=for-the-badge&logo=home-assistant)](https://www.home-assistant.io/)
[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/ivanomemins)

**WearableSync** is an advanced, high-performance, and unified Home Assistant integration designed to sync daily biometrics, detailed sleep analytics, full body composition, and workout telemetry across multiple wearable ecosystems into local SQLite databases — **including 6 bundled Lovelace dashboard cards out of the box**.

Supported ecosystems:
- **Zepp / Amazfit** (Smartwatches, Helio Ring, Smart Scales)
- **Garmin Connect** (Watches, Edge cycling computers, Index Smart Scales)
- **Xiaomi Mi Fitness** (Xiaomi Watches, Redmi Watches, Smart Bands, Body Composition Scales)

---

## ✨ Key Features

- **🌐 Multi-Brand & Multi-Account Architecture:**
  - Connect devices from different ecosystems simultaneously (e.g. Amazfit Balance + Garmin Forerunner + Redmi Watch / Xiaomi Band).
  - Multi-user ready: connect family members with isolated SQLite databases (`wearablesync_{provider}_{uid}.db`).
  - Custom person aliases (e.g., *Amazfit Balance (John)* vs. *Forerunner 55 (Sarah)*).
- **🔋 Energy & Recovery Engine:**
  - **Zepp:** HybridCharge (wake level, continuous daytime drain, net balance) & BioCharge (Physical + Mental).
  - **Garmin:** Body Battery (current level, peak/wake charge, drained energy) & Training Readiness.
  - **Xiaomi:** Vitality score (cardiovascular activity index).
- **🌙 Detailed Sleep Architecture:**
  - Sleep duration, Sleep Score, Bedtime & Wake-up times, and nocturnal **Hypopnea (ODI)** index (Zepp).
  - Exact stages: **Deep**, **Light**, **REM**, and **Awake**.
  - Minute-by-minute sleep hypnogram with synchronized nocturnal Heart Rate (HR) and Respiratory Rate curves.
  - Sleep Regularity tracking across days and weeks.
- **🏋️ Workouts & GPS Telemetry:**
  - Synchronizes historical and real-time workouts with unified sport type mapping.
  - Interactive GPS maps with speed/HR heatmaps, kilometer splits, elevation profiles (when recorded by the device), and 1-click **GPX export**.
  - Strength training sets, reps, volume, and **3D anatomical muscle heatmaps** (Zepp & Garmin `exerciseSets`).
  - **Shoe & Bike Gear tracking** on both Zepp and Garmin Connect.
- **⚖️ Smart Scale & Body Composition:**
  - Weight, BMI, Body Fat %, Muscle Mass %, Skeletal Muscle, Body Water %, Visceral Fat, Bone Mass, Basal Metabolic Rate (BMR), and Metabolic Age.
- **🎨 All-in-One Bundled Cards (Zero External CDN):**
  - 6 custom Lovelace cards are **bundled inside this integration**, served locally from `/wearablesync_cards/`, and auto-registered as a Lovelace resource during setup.
  - **Leaflet 1.9.4** (JS, CSS, and BSD-2-Clause license) is bundled directly inside the card file — zero third-party runtime script downloads.
- **⚡ 100% Async & Secure:**
  - Non-blocking I/O (including Xiaomi RC4 crypto offloaded to executor threads).
  - Masked password/token inputs, strict `unique_id` checks on reauthentication, and SQLite in WAL mode for instant card rendering.

---

## 📡 Exposed Entities & Sensors

WearableSync automatically creates and maintains standard Home Assistant sensors for your devices.

> **Adaptive Sensor Generation:** Sensors are dynamically provisioned based on the active hardware capabilities of your account. If a device does not track a specific metric (e.g. skin temperature, hypopnea, or cycling power), the corresponding sensor is cleanly omitted to keep your entity registry tidy.

---

### 🔋 Energy & Recovery Sensors

| Sensor | Entity Name (Zepp) | Entity Name (Garmin) | Unit | Description / Attributes |
| :--- | :--- | :--- | :---: | :--- |
| `sensor.<device>_hybrid_charge` | **HybridCharge** | **Body Battery** | — | Real-time energy reserve (0–100). Attributes: `wake`, `balance` |
| `sensor.<device>_hybrid_charge_wake` | **HybridCharge wake** | **Body Battery peak** | — | Morning charge level upon wake-up / recovery peak |
| `sensor.<device>_readiness` | **Readiness score** | **Training Readiness** | — | Morning physical readiness index (0–100) |
| `sensor.<device>_biocharge_physical` | **BioCharge physical** | *(Zepp only)* | `%` | Cumulative physical energy reserve |
| `sensor.<device>_biocharge_mental` | **BioCharge mental** | *(Zepp only)* | `%` | Continuous mental resilience reserve |
| `sensor.<device>_biocharge_insight` | **BioCharge insight** | *(Zepp only)* | — | Discrete recovery state evaluation index |

---

### 🌙 Daily Biometrics & Sleep

| Sensor | Name | Device Class / Unit | Description |
| :--- | :--- | :---: | :--- |
| `steps_today` | Steps today | `steps` | Daily accumulated step count (Attributes: `goal`) |
| `distance_today` | Distance today | `km` / `mi` | Daily walking and running distance |
| `calories_today` | Calories today | `kcal` | Active calories burned today |
| `active_minutes_today` | Active minutes today | `min` | Moderate and vigorous activity duration |
| `resting_hr` | Resting heart rate | `bpm` | Lowest nocturnal / resting heart rate |
| `sleep_total` | Sleep total | `min` | Total sleep time (Attributes: `start`, `end`, `awake_min`) |
| `sleep_deep` | Sleep deep | `min` | Slow-wave deep sleep stage duration |
| `sleep_light` | Sleep light | `min` | Light sleep stage duration |
| `sleep_rem` | Sleep REM | `min` | Rapid Eye Movement sleep stage duration |
| `sleep_score` | Sleep score | — | Quality score of the main nocturnal sleep (0–100) |
| `sleep_hypopnea` | Sleep hypopnea | `events/h` | Nocturnal hypopnea / ODI index *(Zepp only)* |
| `hrv_avg` | HRV average | `ms` | Nocturnal average Heart Rate Variability (RMSSD) |
| `hrv_last` | HRV last | `ms` | Most recently recorded HRV measurement |
| `stress_current` | Stress current | — | Real-time autonomic nervous stress level (0–100) |
| `stress_avg` | Stress average | — | Full-day average stress level (Attributes: `min`, `max`) |
| `pai_total` | PAI total / Vitality | — | 7-day rolling cardiovascular activity index (Attributes: `daily`) |
| `spo2` | SpO2 | `%` | Blood oxygen saturation level (Attributes: `measured_at`) |
| `skin_temp_delta` | Skin temperature delta | `°C` / `°F` | Deviation from nocturnal baseline skin temperature |
| `lactate_hr` | Lactate threshold HR | `bpm` | Heart rate threshold estimated by aerobic tests |
| `emotion` | Emotion state | — | Categorized emotional state label |

---

### 🏋️ Workouts & Performance Telemetry

| Sensor | Name | Unit | Description |
| :--- | :--- | :---: | :--- |
| `last_workout` | Last workout | — | Sport title & discipline (Attributes: GPS trackid, pace, HR, load, gear) |
| `last_workout_date` | Last workout date | `timestamp` | Exact finish time in ISO format |
| `last_workout_duration` | Last workout duration | `min` | Active workout time |
| `last_workout_distance` | Last workout distance | `km` / `mi` | Distance covered in the session |
| `last_workout_calories` | Last workout calories | `kcal` | Energy expenditure of the activity |
| `last_workout_avg_hr` | Last workout avg HR | `bpm` | Average heart rate during the workout |
| `last_workout_max_hr` | Last workout max HR | `bpm` | Peak heart rate recorded |
| `last_workout_load` | Last workout load | — | Training load / Xiaomi Vitality score |
| `vo2_max` | VO2 Max | `mL/kg/min` | Maximal oxygen uptake calculated by your device |
| `workouts_7d_count` | Workouts 7d | — | Sessions completed in the last 7 days (Attributes: 7d distance, duration, load) |
| `workouts_7d_distance` | Workouts 7d distance | `km` / `mi` | Cumulative 7-day training distance |
| `workouts_7d_load` | Workouts 7d load | — | Cumulative 7-day training load |
| `workouts_30d_count` | Workouts 30d | — | Sessions completed in the last 30 days (Attributes: 30d distance) |
| `workouts_total_count` | Workouts total | — | All-time workout counter (Attributes: total distance) |
| `archive_synced_details` | Archive DB details | — | Workouts with full telemetry & GPS points in local SQLite |

---

### ⚖️ Smart Scale & Body Composition

Created automatically when an Amazfit, Garmin Index, or Xiaomi scale is present:

| Sensor | Name | Unit | Description |
| :--- | :--- | :---: | :--- |
| `scale_weight` | Weight | `kg` / `lb` | Most recent body weight measurement |
| `scale_bmi` | BMI | — | Body Mass Index categorized by medical thresholds |
| `scale_fat_rate` | Body fat | `%` | Total body fat percentage (Attributes: `subcutaneous_fat`) |
| `scale_muscle_rate` | Muscle mass | `%` | Total body muscle percentage |
| `scale_skeletal_muscle` | Skeletal muscle | `kg` / `lb` | Absolute skeletal muscle mass |
| `scale_water_rate` | Body water | `%` | Total body water percentage |
| `scale_visceral_fat` | Visceral fat | — | Visceral fat rating (1–30) |
| `scale_bone_mass` | Bone mass | `kg` / `lb` | Bone mineral mass |
| `scale_metabolism` | Basal metabolism | `kcal` | Estimated Basal Metabolic Rate (BMR) |
| `scale_body_score` | Body score | — | Comprehensive body composition rating (0–100) |
| `scale_muscle_age` | Body age | `years` | Metabolic body age estimation |

---

### 👟 Dynamic Gear & Per-Sport Sensors

- **Last Activity by Sport:** A dedicated timestamp sensor (`sensor.<device>_last_<sport>`) is automatically maintained for every sport discipline you practice (e.g. *Last Outdoor Running*, *Last Road Cycling*, *Last Strength Training*).
- **Shoe & Bike Mileage Tracking (`Gear`):** Active shoes and bikes registered in **Zepp** or **Garmin Connect** get a cumulative distance sensor (`sensor.<device>_gear_<name>`) tracking total mileage, remaining lifespan, session count, and percentage wear.

---

## 📱 Supported Ecosystems & Authentication

| Ecosystem | Supported Devices | Authentication Methods |
| :--- | :--- | :--- |
| **Zepp / Amazfit** | Amazfit Balance, Cheetah, T-Rex, GTR, GTS, Bip, Helio Ring, Smart Scales | • **1-Click Browser Assistant** (Google / Apple sign-in; single-use bookmark valid 10 min)<br>• Direct Email & Password<br>• Manual User ID & App Token |
| **Garmin Connect** | Forerunner, Fenix, Epix, Venu, Instinct, Edge computers, Index S2 Scale | • Direct Garmin SSO (Email & Password)<br>• **Two-Factor Authentication (2FA / MFA)** interactive prompt<br>• Long-lived persistent OAuth tokenstore |
| **Xiaomi (Mi Fitness)** | Xiaomi Watch S series, Redmi Watch series, Smart Band series, Smart Scales | • **QR Code Sign-in** (bypasses Captcha & 2FA)<br>• Direct Xiaomi ID / Email & Password<br>• Persistent `passToken` silent session renewal |

---

## 📦 Installation

### Method 1: HACS (Recommended)

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=IvanoTheMaker&repository=ha-wearablesync&category=integration)

1. Ensure [HACS](https://hacs.xyz/) is installed in your Home Assistant instance.
2. In Home Assistant, navigate to **HACS → Integrations**.
3. Click the **3 dots** in the top right corner and choose **Custom repositories**.
4. Enter the repository URL:
   ```text
   https://github.com/IvanoTheMaker/ha-wearablesync
   ```
5. Select category: **Integration**, then click **Add**.
6. Find **WearableSync** in the list and click **Download**.
7. Restart Home Assistant.

### Method 2: Manual Installation

1. Download the latest release `.zip` from the [Releases](https://github.com/IvanoTheMaker/ha-wearablesync/releases) page.
2. Extract the `custom_components/wearablesync` folder.
3. Copy it into your Home Assistant directory:
   ```text
   <ha_config>/custom_components/wearablesync/
   ```
4. Restart Home Assistant.

> **Upgrading from an older separate `wearablesync-cards` install?**  
> Remove the old standalone `wearablesync-cards` plugin from HACS (and its `/hacsfiles/wearablesync-cards/...` dashboard resource). WearableSync now bundles and auto-registers the cards from `/wearablesync_cards/wearablesync-cards.js`.

---

## ⚙️ Configuration

1. In Home Assistant, go to **Settings → Devices & Services → Integrations**.
2. Click **+ Add Integration** and search for **WearableSync**.
3. Choose your wearable brand:
   - **Zepp / Amazfit:** choose *Sign in with Google / Apple* (a helper tab guides you through a single-use 10-minute bookmarklet) or enter direct credentials.
   - **Garmin Connect:** enter your Garmin account email and password. If two-factor authentication is active, a 6-digit verification code prompt will appear.
   - **Xiaomi:** select *QR Code Sign-In*, scan the generated link/QR with your phone, and confirm.
4. *(Optional)* Set a **Person / Alias** label (e.g. `Ivano`, `Sarah`) to easily distinguish family members or multiple devices.

---

## 🎨 Bundled Lovelace Cards

WearableSync ships with **6 custom Lovelace cards** already bundled and automatically registered in Lovelace (storage mode):

**1. Overview Summary Card** (`custom:wearablesync-summary-card`)
- Adaptive hero gauge displaying today's primary activity or energy balance.
- Up to 8 configurable metric badges: Steps, Sleep, HybridCharge / Body Battery, Readiness, RHR, HRV, Stress, SpO2, Last Workout, Weight, Body Fat, and BMI.
- Trend indicators with 7-day comparative delta pills.
- Dedicated per-tile navigation paths (e.g. tap *Sleep* to navigate to your dedicated sleep view).

**2. Biometrics & Sleep Card** (`custom:wearablesync-biometrics-card`)
- Daily activity rings and goal progress (Steps, Distance, Calories, Active Minutes).
- **Energy Panels:**
  - **Zepp:** `HybridCharge` (current score, wake level, and net daytime drain) + `BioCharge` (Physical + Mental reserves).
  - **Garmin:** `Body Battery` (current level, peak/wake recharge, drained energy) + `Training Readiness`.
  - **Xiaomi:** `Vitality` (cardiovascular PAI score).
- **Sleep Architecture:**
  - Duration vs. Sleep Regularity tabs.
  - Interactive minute-by-minute **Sleep Hypnogram** (*Deep*, *Light*, *REM*, *Awake*) with synchronized nocturnal Heart Rate and Breathing Rate curves.
  - Fullscreen expansion (`⤢`) with crosshair inspection.
- Expandable tooltip buttons (`ⓘ`) with touch support on mobile.

**3. Workouts & GPS Map Card** (`custom:wearablesync-workout-card`)
-  — Bundled offline Leaflet GPS with **Speed and Heart Rate heatmap gradients**, starting/finishing points, and kilometer milestone markers.
- Multi-layer map switcher: *Dark Canvas*, *Topo / Street*, and *Satellite Imagery*.
- 1-click **GPX track download**.
- Telemetry charts: Pace, Heart Rate, HR Zones (1–5), Elevation profile, Cadence, Stride length, and Cycling Power.
- **Gym & Strength Mode:** 3D anatomical body heatmap highlighting targeted primary and secondary muscle groups, plus complete set-by-set weight and repetition tables.

**4. Period Stats & Gear Card** (`custom:wearablesync-stats-card`)
- Period analytics across **Week**, **Month**, **Year**, or **All-Time**.
- Sport type filtering dropdown with activity counts.
- Mileage tracking for running shoes and bicycles (`Gear`) with visual wear thresholds.
- Historical workout log with tap-to-inspect interaction.

**5. Body & Smart Scale Card** (`custom:wearablesync-body-card`)
- Hero weight display with recent weigh-in comparison.
- Visual BMI scale bar categorized by standard medical ranges.
- 10-metric composition grid: Body Fat %, Muscle %, Skeletal Muscle, Body Water %, Visceral Fat, Subcutaneous Fat, Bone Mass, Basal Metabolism (BMR), and Metabolic Age.
- Historical weigh-in table and multi-trend comparative graphs.
 
**6. Activity Calendar Card** (`custom:wearablesync-calendar-card`)
- Full interactive monthly calendar grid.
- Visual day badges for recorded workouts, step goal achievements, and weigh-in dots.
- Tap any date to view daily summaries, workouts, and biometrics.

---

## 🖼️ Visual Themes

Every card comes equipped with a real-time visual style switcher and full graphical customization:

| Style | Description |
| :--- | :--- |
| **Cyber-Sport / Neon HUD** | High-contrast dark sci-fi aesthetic with neon glow, hero arcs, and telemetry borders. |
| **Editorial / Nordic Light** | Warm, paper/stone palette (`#F4F1EA`) with soft sage, slate, and terracotta accents. Perfect for wall tablets and bright day themes. |
| **Mushroom / Pill** | Minimalist rounded cards with soft tinted icon circles matching the Home Assistant Mushroom ecosystem. |
| **Tech / Telemetry HUD** | Monospaced industrial telemetry styling with cyan accents and micro-progress bars. |
| **Futuristic / Glass** | Glassmorphism design with backdrop blur, translucent layers, and neon circular rings. |
| **Native / Clean** | Understated, clean card tiles matching default Home Assistant Lovelace themes. |

<table>
  <tr>
    <td align="center" width="33%">
      <b>Cyber-Sport / Neon HUD</b><br>
      <a href="images/cyber-sport.png"><img src="images/cyber-sport.png" width="100%" alt="Cyber-Sport / Neon HUD"></a>
    </td>
    <td align="center" width="33%">
      <b>Editorial / Nordic Light</b><br>
      <a href="images/editorial-nordic.png"><img src="images/editorial-nordic.png" width="100%" alt="Editorial / Nordic Light"></a>
    </td>
    <td align="center" width="33%">
      <b>Mushroom / Pill</b><br>
      <a href="images/mushroom-pill.png"><img src="images/mushroom-pill.png" width="100%" alt="Mushroom / Pill"></a>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <b>Tech / Telemetry HUD</b><br>
      <a href="images/tech-telemetry.png"><img src="images/tech-telemetry.png" width="100%" alt="Tech / Telemetry HUD"></a>
    </td>
    <td align="center" width="33%">
      <b>Futuristic / Glass</b><br>
      <a href="images/futuristic-glass.png"><img src="images/futuristic-glass.png" width="100%" alt="Futuristic / Glass"></a>
    </td>
    <td align="center" width="33%">
      <b>Native / Clean</b><br>
      <a href="images/native-clean.png"><img src="images/native-clean.png" width="100%" alt="Native / Clean"></a>
    </td>
  </tr>
</table>



> If you manage Lovelace resources in **YAML mode**, add this resource manually:
> ```yaml
> - url: /wearablesync_cards/wearablesync-cards.js
>   type: module
> ```

---

## 🔒 Privacy & Local Storage

All synchronized fitness, telemetry, and biometric data are stored locally inside your Home Assistant configuration directory (`<ha_config>/wearablesync_{provider}_{uid}.db`). Garmin OAuth session files (if written) are stored under `<ha_config>/.storage/wearablesync_garmin_{uid}` and are automatically removed when you delete the integration entry.

No data is ever sent to third-party analytic servers or cloud proxies.

---

## 🙏 Acknowledgments & Third-Party Assets

- **[Gadgetbridge](https://codeberg.org/Freeyourgadget/Gadgetbridge):** Strength training exercise catalog and muscle mapping data (`zeppos.json`) are adapted from the Gadgetbridge project (AGPL-3.0).
- **[Leaflet 1.9.4](https://leafletjs.com/):** Interactive offline GPS maps are powered by bundled Leaflet (BSD-2-Clause License).

---

## 📄 License

This project is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**. See the [LICENSE](LICENSE) file for details.

*Maps are powered by bundled [Leaflet 1.9.4](https://leafletjs.com/) (BSD-2-Clause License).*

---

*Disclaimer: WearableSync is an independent open-source project and is not affiliated, endorsed, or supported by Zepp Health, Huami, Garmin Ltd., or Xiaomi Inc.*
