# Meridian: Timezone & Locale Spoofer

**By Ryan Arya Pramudya**

A Manifest V3 Chrome extension for per-tab and per-domain timezone, locale, geolocation, and `Accept-Language` spoofing, built with a **Hybrid Stealth JS + Native CDP** architecture and a live leak inspector.

---

## Preview

| Control (Light Mode) | Control (Dark Mode) |
| :---: | :---: |
| ![Meridian Control Light](docs/screenshots/control-light.png) | ![Meridian Control Dark](docs/screenshots/control-dark.png) |

| Domain Rules & Google AI Bundle | Live Leak Inspector |
| :---: | :---: |
| ![Meridian Rules](docs/screenshots/rules-dark.png) | ![Meridian Inspector](docs/screenshots/inspector-dark.png) |

---

## Key Features

### Hybrid Spoofing Engine
| Capability | Stealth JS (Default) | Native CDP (Strict) |
| :--- | :--- | :--- |
| **Mechanism** | `MAIN`-world injection at `document_start` | `chrome.debugger` (`Emulation.setTimezoneOverride`, `setLocaleOverride`, `setGeolocationOverride`) |
| **DST Accuracy** | Dynamic IANA offset calculation via cached native `Intl` | Native V8 / Blink engine |
| **APIs Covered** | `Date` (getters, setters, constructor, ISO & non-ISO `Date.parse`), `Intl.DateTimeFormat`, `NumberFormat`, `Collator`, `PluralRules`, `RelativeTimeFormat`, `ListFormat`, `Temporal.Now`, `navigator.language(s)`, `navigator.geolocation`, `about:blank` iframe, classic & ES module `Worker` | Full browser tab, all frames, Service Workers & Web Workers |
| **Signature Stealth** | Preserves `[native code]` on `Function.prototype.toString` and `new Date().constructor === Date` | 100% native engine behavior |
| **Chrome Banner** | None (clean daily use) | Shows Chrome's debugging banner; auto-falls back to Stealth JS if dismissed |

### Granular Scope & Privacy Controls
- **Scope Hierarchy:** `This Tab` > `This Domain` (supports wildcards such as `*.google.com`) > `Global`.
- **HTTP `Accept-Language` Sync:** Modifies real HTTP request headers via `declarativeNetRequest`, with proper exclusions for disabled domains and tabs.
- **1-Click Google AI US Bundle:** Quickly configures `aistudio.google.com`, `gemini.google.com`, and `labs.google` to `America/New_York` (`en-US`, locale + geolocation sync).
- **Match VPN IP & Auto-Follow VPN:** Detects timezone from your active VPN exit IP across 4 fallback providers (`ipwho.is`, `get.geojs.io`, `ipapi.co`, `worldtimeapi.org`), with optional 5-minute background sync and visible sync status.
- **WebRTC IP Leak Guard:** Toggles `disable_non_proxied_udp` via Chrome's `privacy` API to prevent local IP leaks while on VPN.
- **Live Leak Inspector:** Probes the active tab for `Intl.DateTimeFormat`, `Date.getTimezoneOffset()`, `about:blank` iframe, Web Worker, `navigator.language`, `Intl.NumberFormat` locale, and `Function.toString` stealth.
- **Workflow Utilities:** Full keyboard combobox (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), `Alt+Shift+M` shortcut to toggle the active tab, JSON Export/Import, safe 2-click Reset, and Light/Dark theme toggle.

---

## Installation (Load Unpacked in Chrome)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/ryanaryapramudya/meridian-timezone-spoofer.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `meridian-timezone-spoofer` folder.
5. Pin **Meridian** to your toolbar.

---

## Quick Start (Example: Google AI in US Timezone)

1. Open `aistudio.google.com` or `gemini.google.com`.
2. Click the **Meridian** toolbar icon (or go to the **Rules** tab and click **`+ Apply US`** on the Google AI US Bundle).
3. Select **NY** (`America/New_York`) or **LA** (`America/Los_Angeles`) and click **Apply & Reload Tab**.
4. Open the **Inspector** tab and click **Run Check** to confirm all probes report **Clean** / **Native**.

---

## Development & Testing

### Run Unit Tests
```bash
node tests/spoof-engine.test.mjs
```

### Build Clean Release Zip
```bash
./scripts/package-release.sh
```
Outputs a clean store-ready archive in `dist/meridian-v1.2.0.zip` (excluding `tests/`, `docs/`, and `scripts/`).

---

## Privacy & License

- Privacy policy: see [PRIVACY.md](PRIVACY.md). All rules and preferences are stored locally in `chrome.storage.local` with zero analytics or telemetry.
- License: [MIT](LICENSE) © 2026 Ryan Arya Pramudya.
