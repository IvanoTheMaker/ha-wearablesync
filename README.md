# ⚡ WearableSync (Unofficial)

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg?style=for-the-badge)](https://github.com/hacs/integration)
[![GitHub Release](https://img.shields.io/github/v/release/YOUR_GITHUB_USER/ha-wearablesync?style=for-the-badge&color=10B981)](https://github.com/YOUR_GITHUB_USER/ha-wearablesync/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg?style=for-the-badge)](https://www.gnu.org/licenses/agpl-3.0)
[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2024.1%2B-blueviolet?style=for-the-badge&logo=home-assistant)](https://www.home-assistant.io/)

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
   https://github.com/YOUR_GITHUB_USER/ha-wearablesync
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

WearableSync includes a modular, 6-card custom Lovelace bundle: **[wearablesync-cards](https://github.com/YOUR_GITHUB_USER/wearablesync-cards)**.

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
