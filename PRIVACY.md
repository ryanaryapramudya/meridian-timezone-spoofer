# Privacy Policy — Meridian: Timezone & Locale Spoofer

**Last updated:** 2026  
**Author:** Ryan Arya Pramudya

Meridian is designed to operate locally in your browser without collecting, storing, or selling personal data.

## Data Storage
- All timezone rules, domain patterns, tab overrides, theme preferences, and settings are stored strictly locally on your device using `chrome.storage.local`.
- Meridian does not run any analytics, telemetry, ads, or remote tracking servers.

## Network Requests
Meridian makes external network requests **only** when you explicitly trigger IP timezone matching:
- Clicking **Match VPN IP** in the popup, or
- Enabling the optional **Auto-Follow VPN IP** toggle (which checks periodically every 5 minutes).

When triggered, the extension queries public IP-to-timezone lookup endpoints (`ipwho.is`, `get.geojs.io`, `ipapi.co`, or `worldtimeapi.org`) solely to read the timezone associated with your current IP address. No browsing history, cookies, or page contents are transmitted.

## Permissions Used
- `storage`: Save your rules and UI preferences locally.
- `tabs` & `webNavigation`: Detect the active tab's hostname and apply per-tab or per-domain rules on navigation.
- `scripting`: Inject the `MAIN`-world timezone/locale engine and on-demand Live Leak Inspector.
- `declarativeNetRequest`: Synchronize the HTTP `Accept-Language` header with your chosen locale.
- `debugger`: Power the optional Native CDP emulation mode (`Emulation.setTimezoneOverride`, `setLocaleOverride`, `setGeolocationOverride`).
- `privacy`: Toggle the optional WebRTC IP Leak Guard (`disable_non_proxied_udp`).
- `alarms`: Run the optional 5-minute background IP check when Auto-Follow VPN is enabled.

## Contact
For questions or issues, open an issue on the project repository:  
https://github.com/ryanaryapramudya/meridian-timezone-spoofer
