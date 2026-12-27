# ⚡ WearableSync (Unofficial)

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg?style=for-the-badge)](https://github.com/hacs/integration)
[![GitHub Release](https://img.shields.io/github/v/release/IvanoTheMaker/ha-wearablesync?style=for-the-badge&color=10B981)](https://github.com/IvanoTheMaker/ha-wearablesync/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg?style=for-the-badge)](https://www.gnu.org/licenses/agpl-3.0)
[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2024.1%2B-blueviolet?style=for-the-badge&logo=home-assistant)](https://www.home-assistant.io/)
[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/ivanomemins)

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=IvanoTheMaker&repository=ha-wearablesync&category=integration)

**WearableSync** is an advanced, high-performance, and unified Home Assistant integration designed to sync daily biometrics, detailed sleep analytics, full body composition, and workout telemetry across multiple wearable ecosystems into local SQLite databases.

Supported ecosystems:
- **Zepp / Amazfit** (Smartwatches, Helio Ring, Smart Scales)
- **Garmin Connect** (Watches, Edge cycling computers, Index Smart Scales)
- **Xiaomi Mi Fitness** (Xiaomi Watches, Smart Bands, Body Composition Scales)

---

## ✨ Key Features

- **🌐 Multi-Brand & Multi-Account Architecture:**
  - Connect devices from different ecosystems simultaneously (e.g. Amazfit Balance + Garmin Forerunner + Xiaomi Band).
  - Multi-user ready: connect family members with isolated SQLite databases (`wearablesync_{provider}_{uid}.db`).
  - Custom person aliases (e.g., *Amazfit Balance (John)* vs. *Amazfit Balance (Sarah)*).
- **🔋 Energy & Recovery Engine:**
  - **Zepp:** HybridCharge (wake level, continuous daytime drain, net balance) & BioCharge (Physical + Mental).
  - **Garmin:** Body Battery (current level, peak/wake charge, drained energy) & Training Readiness.
  - **Xiaomi:** Vitality (PAI cardio score).
- **🌙 Medical-Grade Sleep Architecture:**
  - Sleep duration, Sleep Score, Bedtime & Wake-up times.
  - Exact stages: **Deep**, **Light**, **REM**, and **Awake**.
  - Minute-by-minute sleep hypnogram with synchronized nocturnal Heart Rate (HR) and Respiratory Rate curves.
  - Sleep Regularity tracking across days and weeks.
- **🏋️ Workouts & GPS Telemetry:**
  - Synchronizes historical and real-time workouts (1,130+ sport types cataloged).
  - High-frequency GPS tracks with interactive pace/HR heatmaps and elevation profiles.
  - Splits per kilometer, aerobic/anaerobic Training Effect, exercise load, VO2 Max.
  - Strength training sets, reps, volume, and **3D anatomical muscle heatmaps**.
  - 1-click **GPX export** for any recorded activity.
- **⚖️ Smart Scale & Body Composition:**
  - Weight, BMI, Body Fat %, Muscle Mass %, Skeletal Muscle, Body Water %, Visceral Fat, Bone Mass, Basal Metabolic Rate (BMR), and Metabolic Age.
- **⚡ 100% Async & Native Core:**
  - Zero blocking I/O on the Home Assistant main event loop.
  - SQLite in WAL (Write-Ahead Logging) mode for instant card rendering.

---

## 📡 Exposed Entities & Sensors

WearableSync automatically creates and maintains standard Home Assistant sensors for your devices. 

> **Adaptive Sensor Generation:** Sensors are dynamically provisioned based on the active hardware capabilities of your account. If a device does not track a specific metric (e.g. skin temperature or cycling power), the corresponding sensor is cleanly omitted to keep your entity registry tidy.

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
| `calories_today` | Calories today | `kcal` | Active burning calories burned today |
| `active_minutes_today` | Active minutes today | `min` | Moderate and vigorous activity duration |
| `resting_hr` | Resting heart rate | `bpm` | Lowest nocturnal / resting heart rate |
| `sleep_total` | Sleep total | `min` | Total sleep time (Attributes: `start`, `end`, `awake_min`) |
| `sleep_deep` | Sleep deep | `min` | Slow-wave deep sleep stage duration |
| `sleep_light` | Sleep light | `min` | Light sleep stage duration |
| `sleep_rem` | Sleep REM | `min` | Rapid Eye Movement sleep stage duration |
| `sleep_score` | Sleep score | — | Quality score of the main nocturnal sleep (0–100) |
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
| `last_workout_duration`| Last workout duration | `min` | Active workout time |
| `last_workout_distance`| Last workout distance | `km` / `mi` | Distance covered in the session |
| `last_workout_calories`| Last workout calories | `kcal` | Energy expenditure of the activity |
| `last_workout_avg_hr`  | Last workout avg HR | `bpm` | Average heart rate during the workout |
| `last_workout_max_hr`  | Last workout max HR | `bpm` | Peak heart rate recorded |
| `last_workout_load`    | Last workout load | — | EPOC / Exercise training load score |
| `vo2_max`              | VO2 Max | `mL/kg/min` | Maximal oxygen uptake calculated by your device |
| `workouts_7d_count`    | Workouts 7d | — | Sessions completed in the last 7 days (Attributes: 7d distance, duration, load) |
| `workouts_7d_distance` | Workouts 7d distance | `km` / `mi` | Cumulative 7-day training distance |
| `workouts_7d_load`     | Workouts 7d load | — | Cumulative 7-day training load |
| `workouts_30d_count`   | Workouts 30d | — | Sessions completed in the last 30 days (Attributes: 30d distance) |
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
- **Shoe & Bike Mileage Tracking (`Gear`):** If you register shoes or bikes in Zepp or Garmin Connect, a cumulative distance sensor (`sensor.<device>_gear_<name>`) tracks total mileage, remaining lifespan, session count, and percentage wear.

---

## 📱 Supported Ecosystems & Authentication

| Ecosystem | Supported Devices | Authentication Methods |
| :--- | :--- | :--- |
| **Zepp / Amazfit** | Amazfit Balance, Cheetah, T-Rex, GTR, GTS, Bip, Helio Ring, Smart Scales | • **1-Click Browser Assistant** (Google / Apple sign-in)<br>• Direct Email & Password<br>• Manual User ID & App Token |
| **Garmin Connect** | Forerunner, Fenix, Epix, Venu, Instinct, Edge computers, Index S2 Scale | • Direct Garmin SSO (Email & Password)<br>• **Two-Factor Authentication (2FA / MFA)** interactive prompt<br>• Long-lived persistent OAuth tokenstore (~1 year) |
| **Xiaomi (Mi Fitness)** | Xiaomi Watch S series, Smart Band series, Xiaomi Smart Scales | • **QR Code Sign-in** (bypasses Captcha & 2FA)<br>• Direct Xiaomi ID / Email & Password<br>• Persistent `passToken` silent session renewal |

---

## 📦 Installation

### Method 1: HACS (Recommended)

1. Ensure [HACS](https://hacs.xyz/) is installed in your Home Assistant instance.
2. In Home Assistant, navigate to **HACS → Integrations**.
3. Click the **3 dots** in the top right corner and choose **Custom repositories**.
4. Enter the repository URL:
   https://github.com/IvanoTheMaker/ha-wearablesync
5. Select category: Integration, then click Add.
6. Find WearableSync in the list and click Download.
7. Restart Home Assistant.

### Method 2: Manual Installation

1. Download the latest release .zip from the Releases page.
2. Extract the custom_components/wearablesync folder.
3. Copy it into your Home Assistant directory:

/config/custom_components/wearablesync/
4. Restart Home Assistant.

## ⚙️ Configuration

1. In Home Assistant, go to **Settings → Devices & Services → Integrations**.
2. Click **+ Add Integration** and search for **WearableSync**.
3. Choose your wearable brand:
   - **Zepp / Amazfit:** choose *Sign in with Google / Apple* (a new tab will handle the token negotiation) or enter direct credentials.
   - **Garmin Connect:** enter your Garmin account email and password. If two-factor authentication is active on your Garmin account, a 6-digit verification code prompt will appear.
   - **Xiaomi:** select *QR Code Sign-In*, scan the generated link/QR with your phone, and confirm.
4. *(Optional)* Set a **Person / Alias** label (e.g. `Ivano`, `Sarah`) to easily distinguish family members or multiple devices.

---

## 📊 Companion Frontend Cards

WearableSync includes a modular, 6-card custom Lovelace bundle: **[wearablesync-cards](https://github.com/IvanoTheMaker/wearablesync-cards)**.

- **Overview Summary Card** (Adaptive KPIs, ring progress, dynamic brand header)
- **Biometrics & Sleep Card** (Steps, sleep stages hypnogram, HR/respiration curves, HybridCharge/Body Battery)
- **Workouts & GPS Map Card** (Leaflet GPS heatmap, overlay telemetry, strength muscle map, GPX export)
- **Period Stats & Gear Card** (Weekly/monthly/yearly distance distribution, shoe & bike mileage tracking)
- **Body & Smart Scale Card** (Weight history, BMI gauge, 10 body composition metrics)
- **Activity Calendar Card** (Full interactive monthly calendar)

All cards feature **6 visual styles**, including **Cyber-Sport Neon HUD** and the new **Editorial / Nordic Light**.

---

## 🔒 Privacy & Local Storage

All synchronized fitness, telemetry, and biometric data are stored locally inside your Home Assistant instance in `/config/wearablesync_{provider}_{uid}.db`. No data is ever sent to third-party analytic servers or cloud proxies.

---

## 📄 License

This project is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**. See the [LICENSE](LICENSE) file for details.

---

*Disclaimer: WearableSync is an independent open-source project and is not affiliated, endorsed, or supported by Zepp Health, Huami, Garmin Ltd., or Xiaomi Inc.*
