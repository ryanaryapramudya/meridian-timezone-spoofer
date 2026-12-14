import {
  GOOGLE_AI_US_BUNDLE,
  buildAcceptLanguage,
  extractHostname,
  getShortBadgeCode,
  inferCoordsForTimeZone,
  inferLocaleForTimeZone,
  matchDomainRule
} from '../shared/timezones.js';

const STORAGE_KEY = 'meridianStateV1';
const MAIN_SCRIPT_ID = 'meridian-main-spoof';
const GLOBAL_DNR_RULE_ID = 10001;
const DOMAIN_DNR_BASE_ID = 20000;
const TAB_DNR_BASE_ID = 40000;
const VPN_WATCH_ALARM = 'meridian-vpn-watch';

const DEFAULT_STATE = {
  global: {
    enabled: false,
    timeZone: 'America/New_York',
    locale: 'en-US',
    spoofLocale: true,
    spoofGeo: false,
    engine: 'js'
  },
  domainRules: {},
  tabRules: {},
  webrtcGuard: false,
  autoFollowVpn: false,
  lastIpSync: null,
  theme: 'auto'
};

const attachedCdpTabs = new Set();
const cdpFallbackTabs = new Set();

async function loadState() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const raw = result[STORAGE_KEY];
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_STATE);
  }
  return {
    global: Object.assign({}, DEFAULT_STATE.global, raw.global || {}),
    domainRules: raw.domainRules && typeof raw.domainRules === 'object' ? raw.domainRules : {},
    tabRules: raw.tabRules && typeof raw.tabRules === 'object' ? raw.tabRules : {},
    webrtcGuard: Boolean(raw.webrtcGuard),
    autoFollowVpn: Boolean(raw.autoFollowVpn),
    lastIpSync: raw.lastIpSync && typeof raw.lastIpSync === 'object' ? raw.lastIpSync : null,
    theme: raw.theme || 'auto'
  };
}

async function saveState(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

export function resolveEffectiveConfig(state, tabId, url) {
  const tabKey = tabId != null ? String(tabId) : null;
  if (tabKey && state.tabRules[tabKey]) {
    const rule = state.tabRules[tabKey];
    return {
      enabled: Boolean(rule.enabled),
      timeZone: rule.timeZone,
      locale: rule.locale || inferLocaleForTimeZone(rule.timeZone),
      spoofLocale: Boolean(rule.spoofLocale),
      spoofGeo: Boolean(rule.spoofGeo),
      coords: rule.coords || inferCoordsForTimeZone(rule.timeZone),
      engine: rule.engine === 'cdp' ? 'cdp' : 'js',
      source: 'tab',
      matchedPattern: null
    };
  }

  const hostname = extractHostname(url);
  if (hostname) {
    const domainMatch = matchDomainRule(hostname, state.domainRules);
    if (domainMatch) {
      const rule = domainMatch.rule;
      return {
        enabled: Boolean(rule.enabled),
        timeZone: rule.timeZone,
        locale: rule.locale || inferLocaleForTimeZone(rule.timeZone),
        spoofLocale: Boolean(rule.spoofLocale),
        spoofGeo: Boolean(rule.spoofGeo),
        coords: rule.coords || inferCoordsForTimeZone(rule.timeZone),
        engine: rule.engine === 'cdp' ? 'cdp' : 'js',
        source: 'domain',
        matchedPattern: domainMatch.pattern
      };
    }
  }

  if (state.global && state.global.enabled) {
    return {
      enabled: true,
      timeZone: state.global.timeZone,
      locale: state.global.locale || inferLocaleForTimeZone(state.global.timeZone),
      spoofLocale: Boolean(state.global.spoofLocale),
      spoofGeo: Boolean(state.global.spoofGeo),
      coords: state.global.coords || inferCoordsForTimeZone(state.global.timeZone),
      engine: state.global.engine === 'cdp' ? 'cdp' : 'js',
      source: 'global',
      matchedPattern: null
    };
  }

  return {
    enabled: false,
    timeZone: null,
    locale: null,
    spoofLocale: false,
    spoofGeo: false,
    coords: null,
    engine: 'js',
    source: 'off',
    matchedPattern: null
  };
}

async function ensureMainWorldScriptRegistered() {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [MAIN_SCRIPT_ID] });
    if (existing && existing.length > 0) return;
    await chrome.scripting.registerContentScripts([
      {
        id: MAIN_SCRIPT_ID,
        matches: ['<all_urls>'],
        js: ['src/inject/spoof-engine.js'],
        runAt: 'document_start',
        allFrames: true,
        matchOriginAsFallback: true,
        world: 'MAIN'
      }
    ]);
  } catch (err) {
    console.warn('[Meridian] Failed to register MAIN world script:', err);
  }
}

async function isCdpAttached(tabId) {
  if (attachedCdpTabs.has(tabId)) return true;
  try {
    const targets = await chrome.debugger.getTargets();
    const found = targets.some((t) => t.tabId === tabId && t.attached);
    if (found) attachedCdpTabs.add(tabId);
    return found;
  } catch {
    return false;
  }
}

async function applyCdpOverride(tabId, config) {
  try {
    const alreadyAttached = await isCdpAttached(tabId);
    if (!alreadyAttached) {
      await chrome.debugger.attach({ tabId }, '1.3');
      attachedCdpTabs.add(tabId);
    }
    await chrome.debugger.sendCommand({ tabId }, 'Emulation.setTimezoneOverride', {
      timezoneId: config.timeZone
    });
    if (config.spoofLocale && config.locale) {
      await chrome.debugger.sendCommand({ tabId }, 'Emulation.setLocaleOverride', {
        locale: config.locale
      });
    } else {
      await chrome.debugger.sendCommand({ tabId }, 'Emulation.setLocaleOverride', {
        locale: ''
      });
    }
    if (config.spoofGeo && config.coords) {
      await chrome.debugger.sendCommand({ tabId }, 'Emulation.setGeolocationOverride', {
        latitude: config.coords.latitude,
        longitude: config.coords.longitude,
        accuracy: config.coords.accuracy || 35
      });
    } else {
      await chrome.debugger.sendCommand({ tabId }, 'Emulation.clearGeolocationOverride');
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

async function applyWebRtcGuard(enabled) {
  try {
    if (!chrome.privacy || !chrome.privacy.network || !chrome.privacy.network.webRTCIPHandlingPolicy) {
      return { ok: false, error: 'Privacy API unavailable' };
    }
    await chrome.privacy.network.webRTCIPHandlingPolicy.set({
      value: enabled ? 'disable_non_proxied_udp' : 'default'
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

async function detachCdp(tabId) {
  const attached = await isCdpAttached(tabId);
  if (!attached) return;
  try {
    await chrome.debugger.sendCommand({ tabId }, 'Emulation.setTimezoneOverride', { timezoneId: '' });
    await chrome.debugger.sendCommand({ tabId }, 'Emulation.setLocaleOverride', { locale: '' });
    await chrome.debugger.sendCommand({ tabId }, 'Emulation.clearGeolocationOverride');
  } catch {
    // ignore if tab closing
  }
  try {
    await chrome.debugger.detach({ tabId });
  } catch {
    // ignore
  }
  attachedCdpTabs.delete(tabId);
}

async function pushJsConfigToTab(tabId, config) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      injectImmediately: true,
      func: (cfg) => {
        const sym = Symbol.for('meridian.spoof.controller.v1');
        if (window[sym]) {
          window[sym].update(cfg);
        } else {
          document.dispatchEvent(new CustomEvent('__meridian_cfg_sync_v1__', { detail: cfg }));
        }
      },
      args: [config]
    });
  } catch {
    // Expected on chrome://, edge://, or Chrome Web Store pages
  }
}

async function syncGlobalSessionAcceptLanguageRule(state) {
  try {
    const removeRuleIds = [GLOBAL_DNR_RULE_ID];
    const addRules = [];

    if (state.global && state.global.enabled && state.global.spoofLocale && state.global.locale) {
      const excludedDomains = [];
      for (const [pattern, rule] of Object.entries(state.domainRules || {})) {
        if (!rule || !rule.enabled || !rule.spoofLocale) {
          const domain = pattern.replace(/^\*\./, '').trim().toLowerCase();
          if (domain) excludedDomains.push(domain);
        }
      }

      const excludedTabIds = [];
      for (const [tabIdStr, rule] of Object.entries(state.tabRules || {})) {
        if (!rule || !rule.enabled || !rule.spoofLocale) {
          const numId = Number(tabIdStr);
          if (Number.isInteger(numId) && numId >= 0) excludedTabIds.push(numId);
        }
      }

      const condition = {
        resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'fetch']
      };
      if (excludedDomains.length > 0) condition.excludedRequestDomains = excludedDomains;
      if (excludedTabIds.length > 0) condition.excludedTabIds = excludedTabIds;

      addRules.push({
        id: GLOBAL_DNR_RULE_ID,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            {
              header: 'Accept-Language',
              operation: 'set',
              value: buildAcceptLanguage(state.global.locale)
            }
          ]
        },
        condition
      });
    }

    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds, addRules });
  } catch (err) {
    console.warn('[Meridian] DNR global session rule sync failed:', err);
  }
}

async function syncDynamicAcceptLanguageRules(state) {
  try {
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing.map((r) => r.id);
    const addRules = [];

    let idx = 0;
    for (const [pattern, rule] of Object.entries(state.domainRules || {})) {
      if (!rule || !rule.enabled || !rule.spoofLocale || !rule.locale) continue;
      const domain = pattern.replace(/^\*\./, '').trim().toLowerCase();
      if (!domain) continue;
      addRules.push({
        id: DOMAIN_DNR_BASE_ID + idx,
        priority: 2,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            {
              header: 'Accept-Language',
              operation: 'set',
              value: buildAcceptLanguage(rule.locale)
            }
          ]
        },
        condition: {
          requestDomains: [domain],
          resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'fetch']
        }
      });
      idx += 1;
    }

    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    await syncGlobalSessionAcceptLanguageRule(state);
  } catch (err) {
    console.warn('[Meridian] DNR dynamic rules sync failed:', err);
  }
}

async function syncTabAcceptLanguageRule(tabId, config) {
  const ruleId = TAB_DNR_BASE_ID + (tabId % 20000);
  try {
    const removeRuleIds = [ruleId];
    const addRules = [];
    if (config && config.enabled && config.spoofLocale && config.locale) {
      addRules.push({
        id: ruleId,
        priority: 3,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            {
              header: 'Accept-Language',
              operation: 'set',
              value: buildAcceptLanguage(config.locale)
            }
          ]
        },
        condition: {
          tabIds: [tabId],
          resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'fetch']
        }
      });
    }
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds, addRules });
  } catch {
    // ignore
  }
}

async function updateBadgeForTab(tabId, config) {
  try {
    if (!config || !config.enabled || !config.timeZone) {
      await chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }
    const code = getShortBadgeCode(config.timeZone);
    await chrome.action.setBadgeText({ tabId, text: code });
    await chrome.action.setBadgeBackgroundColor({
      tabId,
      color: config.engine === 'cdp' ? '#A86408' : '#C8431A'
    });
    await chrome.action.setBadgeTextColor({ tabId, color: '#FFFFFF' });
  } catch {
    // tab may have closed
  }
}

async function applyConfigToTab(tabId, url, state) {
  const config = resolveEffectiveConfig(state, tabId, url);
  await updateBadgeForTab(tabId, config);
  await syncTabAcceptLanguageRule(tabId, config);

  const isHttp = typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
  if (!isHttp) {
    if (attachedCdpTabs.has(tabId)) await detachCdp(tabId);
    return { config, cdpError: null };
  }

  if (config.enabled && config.engine === 'cdp') {
    const res = await applyCdpOverride(tabId, config);
    if (res.ok) {
      cdpFallbackTabs.delete(tabId);
      // Keep JS engine disabled while CDP handles it natively to avoid double-patching
      await pushJsConfigToTab(tabId, { enabled: false });
      return { config, cdpError: null };
    }
    // Fallback cleanly to Stealth JS if CDP attach fails (e.g. DevTools already open)
    cdpFallbackTabs.add(tabId);
    const jsFallback = Object.assign({}, config, { engine: 'js' });
    await pushJsConfigToTab(tabId, jsFallback);
    await updateBadgeForTab(tabId, jsFallback);
    return { config: jsFallback, cdpError: res.error };
  }

  cdpFallbackTabs.delete(tabId);
  if (attachedCdpTabs.has(tabId)) {
    await detachCdp(tabId);
  }
  await pushJsConfigToTab(tabId, config);
  return { config, cdpError: null };
}

async function syncAllOpenTabs(state) {
  await syncDynamicAcceptLanguageRules(state);
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id != null) {
      await applyConfigToTab(tab.id, tab.url, state);
    }
  }
}

async function detectTimezoneFromIp() {
  const endpoints = [
    {
      name: 'ipwho.is',
      url: 'https://ipwho.is/',
      parse: (d) => d && d.success !== false && d.timezone && d.timezone.id ? {
        timeZone: d.timezone.id,
        city: d.city || '',
        country: d.country || '',
        ip: d.ip || ''
      } : null
    },
    {
      name: 'geojs.io',
      url: 'https://get.geojs.io/v1/ip/geo.json',
      parse: (d) => d && d.timezone ? {
        timeZone: d.timezone,
        city: d.city || '',
        country: d.country || '',
        ip: d.ip || ''
      } : null
    },
    {
      name: 'ipapi.co',
      url: 'https://ipapi.co/json/',
      parse: (d) => d && d.timezone ? {
        timeZone: d.timezone,
        city: d.city || '',
        country: d.country_name || d.country || '',
        ip: d.ip || ''
      } : null
    },
    {
      name: 'worldtimeapi.org',
      url: 'https://worldtimeapi.org/api/ip',
      parse: (d) => d && d.timezone ? {
        timeZone: d.timezone,
        city: '',
        country: '',
        ip: d.client_ip || ''
      } : null
    }
  ];

  const errors = [];
  for (const ep of endpoints) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(ep.url, { signal: controller.signal, cache: 'no-store' });
      clearTimeout(timeout);
      if (!res.ok) {
        errors.push(`${ep.name} (${res.status})`);
        continue;
      }
      const data = await res.json();
      const parsed = ep.parse(data);
      if (parsed && parsed.timeZone) {
        return { ok: true, provider: ep.name, timestamp: Date.now(), ...parsed };
      }
    } catch {
      errors.push(`${ep.name} (network)`);
    }
  }
  return {
    ok: false,
    timestamp: Date.now(),
    error: `All IP lookup providers failed: ${errors.join(', ')}`
  };
}

async function syncVpnWatchAlarm(enabled) {
  try {
    if (!chrome.alarms) return;
    if (enabled) {
      await chrome.alarms.create(VPN_WATCH_ALARM, { periodInMinutes: 5 });
    } else {
      await chrome.alarms.clear(VPN_WATCH_ALARM);
    }
  } catch {
    // ignore
  }
}

async function runAutoFollowVpnTick() {
  const state = await loadState();
  if (!state.autoFollowVpn) return { ok: false, skipped: true };
  const detected = await detectTimezoneFromIp();
  if (!detected.ok || !detected.timeZone) {
    state.lastIpSync = {
      ok: false,
      timeZone: null,
      place: '',
      provider: null,
      timestamp: detected.timestamp || Date.now(),
      error: detected.error || 'Lookup failed'
    };
    await saveState(state);
    return detected;
  }
  const place = [detected.city, detected.country].filter(Boolean).join(', ');
  state.lastIpSync = {
    ok: true,
    timeZone: detected.timeZone,
    place,
    provider: detected.provider || '',
    timestamp: detected.timestamp || Date.now(),
    error: null
  };
  if (state.global.timeZone !== detected.timeZone || !state.global.enabled) {
    state.global.enabled = true;
    state.global.timeZone = detected.timeZone;
    state.global.locale = inferLocaleForTimeZone(detected.timeZone);
    state.global.coords = inferCoordsForTimeZone(detected.timeZone);
    await saveState(state);
    await syncAllOpenTabs(state);
  } else {
    await saveState(state);
  }
  return { ok: true, timeZone: detected.timeZone, city: detected.city, country: detected.country, provider: detected.provider };
}

// Lifecycle listeners
chrome.runtime.onInstalled.addListener(async () => {
  await ensureMainWorldScriptRegistered();
  const state = await loadState();
  await saveState(state);
  if (state.webrtcGuard) await applyWebRtcGuard(true);
  await syncVpnWatchAlarm(state.autoFollowVpn);
  await syncAllOpenTabs(state);
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureMainWorldScriptRegistered();
  const state = await loadState();
  if (state.webrtcGuard) await applyWebRtcGuard(true);
  await syncVpnWatchAlarm(state.autoFollowVpn);
  await syncAllOpenTabs(state);
});

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm && alarm.name === VPN_WATCH_ALARM) {
      await runAutoFollowVpnTick();
    }
  });
}

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== 'toggle-active-tab') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.id == null) return;
    const state = await loadState();
    const effective = resolveEffectiveConfig(state, tab.id, tab.url);
    const tabKey = String(tab.id);
    if (effective.enabled) {
      state.tabRules[tabKey] = {
        enabled: false,
        timeZone: effective.timeZone || state.global.timeZone || 'America/New_York',
        locale: effective.locale || 'en-US',
        spoofLocale: effective.spoofLocale,
        spoofGeo: effective.spoofGeo,
        engine: 'js'
      };
    } else {
      const tz = (state.tabRules[tabKey] && state.tabRules[tabKey].timeZone) || state.global.timeZone || 'America/New_York';
      state.tabRules[tabKey] = {
        enabled: true,
        timeZone: tz,
        locale: inferLocaleForTimeZone(tz),
        spoofLocale: true,
        spoofGeo: Boolean(state.global.spoofGeo),
        coords: inferCoordsForTimeZone(tz),
        engine: 'js'
      };
    }
    await saveState(state);
    await syncGlobalSessionAcceptLanguageRule(state);
    await applyConfigToTab(tab.id, tab.url, state);
  });
}

chrome.webNavigation.onCommitted.addListener(async (details) => {
  if (details.tabId < 0) return;
  const state = await loadState();
  if (details.frameId === 0) {
    await applyConfigToTab(details.tabId, details.url, state);
  } else {
    try {
      const tab = await chrome.tabs.get(details.tabId);
      const config = resolveEffectiveConfig(state, details.tabId, tab.url);
      if (config.enabled && config.engine === 'js') {
        await pushJsConfigToTab(details.tabId, config);
      }
    } catch {
      // ignore
    }
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  attachedCdpTabs.delete(tabId);
  cdpFallbackTabs.delete(tabId);
  const state = await loadState();
  const tabKey = String(tabId);
  if (state.tabRules[tabKey]) {
    delete state.tabRules[tabKey];
    await saveState(state);
    await syncGlobalSessionAcceptLanguageRule(state);
  }
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [TAB_DNR_BASE_ID + (tabId % 20000)]
    });
  } catch {
    // ignore
  }
});

chrome.debugger.onDetach.addListener(async (source, reason) => {
  if (!source || source.tabId == null) return;
  const tabId = source.tabId;
  attachedCdpTabs.delete(tabId);
  // Auto-fallback to Stealth JS if user cancelled the debugging banner so the tab never leaks
  if (reason === 'canceled_by_user' || reason === 'target_closed') {
    if (reason === 'target_closed') return;
    try {
      const tab = await chrome.tabs.get(tabId);
      const state = await loadState();
      const config = resolveEffectiveConfig(state, tabId, tab.url);
      if (config.enabled) {
        cdpFallbackTabs.add(tabId);
        const jsFallback = Object.assign({}, config, { engine: 'js' });
        await pushJsConfigToTab(tabId, jsFallback);
        await updateBadgeForTab(tabId, jsFallback);
      }
    } catch {
      // tab closed
    }
  }
});

// Message router for popup & bridge
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (!message || !message.type) {
      sendResponse({ ok: false, error: 'Invalid message' });
      return;
    }

    if (message.type === 'GET_EFFECTIVE_CONFIG') {
      const tabId = sender.tab ? sender.tab.id : message.tabId;
      const url = sender.tab ? sender.tab.url : message.url;
      const state = await loadState();
      const config = resolveEffectiveConfig(state, tabId, url);
      // If CDP is active, JS engine should stay passive
      if (config.engine === 'cdp') {
        sendResponse({ enabled: false });
      } else {
        sendResponse(config);
      }
      return;
    }

    if (message.type === 'GET_POPUP_STATE') {
      const state = await loadState();
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabId = activeTab ? activeTab.id : null;
      const tabUrl = activeTab ? activeTab.url : null;
      const hostname = extractHostname(tabUrl);
      const effective = resolveEffectiveConfig(state, tabId, tabUrl);
      const cdpAttached = tabId != null ? await isCdpAttached(tabId) : false;
      const cdpFallback = tabId != null ? cdpFallbackTabs.has(tabId) : false;

      sendResponse({
        ok: true,
        state,
        activeTab: activeTab ? { id: tabId, url: tabUrl, title: activeTab.title || '', hostname } : null,
        effective,
        cdpAttached,
        cdpFallback
      });
      return;
    }

    if (message.type === 'SAVE_RULE') {
      const { scope, tabId, pattern, rule, reloadTab } = message;
      const state = await loadState();

      if (scope === 'tab' && tabId != null) {
        if (!rule) {
          delete state.tabRules[String(tabId)];
        } else {
          state.tabRules[String(tabId)] = rule;
        }
      } else if (scope === 'domain' && pattern) {
        const cleanPattern = pattern.trim().toLowerCase();
        if (!rule) {
          delete state.domainRules[cleanPattern];
        } else {
          state.domainRules[cleanPattern] = rule;
        }
      } else if (scope === 'global' && rule) {
        state.global = Object.assign({}, state.global, rule);
      }

      await saveState(state);
      await syncDynamicAcceptLanguageRules(state);

      let cdpError = null;
      if (tabId != null) {
        try {
          const tab = await chrome.tabs.get(tabId);
          const res = await applyConfigToTab(tabId, tab.url, state);
          cdpError = res.cdpError;
          if (reloadTab && tab.url && (tab.url.startsWith('http://') || tab.url.startsWith('https://'))) {
            await chrome.tabs.reload(tabId);
          }
        } catch {
          // tab closed
        }
      } else {
        await syncAllOpenTabs(state);
      }

      sendResponse({ ok: true, state, cdpError });
      return;
    }

    if (message.type === 'DELETE_RULE') {
      const { scope, key, activeTabId } = message;
      const state = await loadState();
      if (scope === 'domain' && key) {
        delete state.domainRules[key];
      } else if (scope === 'tab' && key) {
        delete state.tabRules[String(key)];
      }
      await saveState(state);
      await syncAllOpenTabs(state);
      let effective = null;
      if (activeTabId != null) {
        try {
          const tab = await chrome.tabs.get(activeTabId);
          effective = resolveEffectiveConfig(state, activeTabId, tab.url);
        } catch {
          // ignore
        }
      }
      sendResponse({ ok: true, state, effective });
      return;
    }

    if (message.type === 'CLEAR_ALL_RULES') {
      const state = await loadState();
      state.domainRules = {};
      state.tabRules = {};
      await saveState(state);
      await syncAllOpenTabs(state);
      sendResponse({ ok: true, state });
      return;
    }

    if (message.type === 'SET_THEME') {
      const state = await loadState();
      state.theme = message.theme || 'auto';
      await saveState(state);
      sendResponse({ ok: true, theme: state.theme });
      return;
    }

    if (message.type === 'SET_WEBRTC_GUARD') {
      const state = await loadState();
      state.webrtcGuard = Boolean(message.enabled);
      const res = await applyWebRtcGuard(state.webrtcGuard);
      await saveState(state);
      sendResponse({ ok: res.ok, webrtcGuard: state.webrtcGuard, error: res.error });
      return;
    }

    if (message.type === 'SET_AUTO_FOLLOW_VPN') {
      const state = await loadState();
      state.autoFollowVpn = Boolean(message.enabled);
      await saveState(state);
      await syncVpnWatchAlarm(state.autoFollowVpn);
      let synced = null;
      if (state.autoFollowVpn) {
        synced = await runAutoFollowVpnTick();
      }
      sendResponse({ ok: true, autoFollowVpn: state.autoFollowVpn, synced });
      return;
    }

    if (message.type === 'IMPORT_RULES') {
      const data = message.data;
      if (!data || typeof data !== 'object') {
        sendResponse({ ok: false, error: 'Invalid JSON structure.' });
        return;
      }
      const state = await loadState();
      let importedCount = 0;
      if (data.domainRules && typeof data.domainRules === 'object') {
        for (const [pattern, rule] of Object.entries(data.domainRules)) {
          if (!pattern || !rule || typeof rule.timeZone !== 'string') continue;
          const clean = pattern.trim().toLowerCase();
          state.domainRules[clean] = {
            enabled: rule.enabled !== false,
            timeZone: rule.timeZone,
            locale: rule.locale || inferLocaleForTimeZone(rule.timeZone),
            spoofLocale: rule.spoofLocale !== false,
            spoofGeo: Boolean(rule.spoofGeo),
            coords: rule.coords || inferCoordsForTimeZone(rule.timeZone),
            engine: rule.engine === 'cdp' ? 'cdp' : 'js'
          };
          importedCount += 1;
        }
      }
      if (data.global && typeof data.global === 'object' && typeof data.global.timeZone === 'string') {
        state.global = Object.assign({}, state.global, {
          enabled: Boolean(data.global.enabled),
          timeZone: data.global.timeZone,
          locale: data.global.locale || inferLocaleForTimeZone(data.global.timeZone),
          spoofLocale: data.global.spoofLocale !== false,
          spoofGeo: Boolean(data.global.spoofGeo),
          engine: data.global.engine === 'cdp' ? 'cdp' : 'js'
        });
      }
      await saveState(state);
      await syncAllOpenTabs(state);
      sendResponse({ ok: true, state, importedCount });
      return;
    }

    if (message.type === 'APPLY_GOOGLE_AI_BUNDLE') {
      const state = await loadState();
      const tz = message.timeZone || 'America/New_York';
      const locale = inferLocaleForTimeZone(tz);
      const coords = inferCoordsForTimeZone(tz);
      for (const domain of GOOGLE_AI_US_BUNDLE) {
        state.domainRules[domain] = {
          enabled: true,
          timeZone: tz,
          locale,
          spoofLocale: true,
          spoofGeo: true,
          coords,
          engine: 'js'
        };
      }
      await saveState(state);
      await syncAllOpenTabs(state);
      sendResponse({ ok: true, state, count: GOOGLE_AI_US_BUNDLE.length });
      return;
    }

    if (message.type === 'SYNC_FROM_IP') {
      const result = await detectTimezoneFromIp();
      const state = await loadState();
      state.lastIpSync = result.ok
        ? {
            ok: true,
            timeZone: result.timeZone,
            place: [result.city, result.country].filter(Boolean).join(', '),
            provider: result.provider || '',
            timestamp: result.timestamp || Date.now(),
            error: null
          }
        : {
            ok: false,
            timeZone: null,
            place: '',
            provider: null,
            timestamp: result.timestamp || Date.now(),
            error: result.error || 'Lookup failed'
          };
      await saveState(state);
      sendResponse(result);
      return;
    }

    if (message.type === 'RUN_LEAK_PROBE') {
      const { tabId } = message;
      if (tabId == null) {
        sendResponse({ ok: false, error: 'No active tab available.' });
        return;
      }
      try {
        const tab = await chrome.tabs.get(tabId);
        if (!tab.url || (!tab.url.startsWith('http://') && !tab.url.startsWith('https://'))) {
          sendResponse({
            ok: false,
            error: 'Open a normal web page (http/https) to run the live leak inspector.'
          });
          return;
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          files: ['src/inject/leak-probe.js']
        });
        const probe = results && results[0] ? results[0].result : null;
        if (!probe) {
          sendResponse({ ok: false, error: 'Probe returned no data on this page.' });
          return;
        }
        sendResponse({ ok: true, probe });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err && err.message ? err.message : 'Unable to inspect this tab.'
        });
      }
      return;
    }

    if (message.type === 'RELOAD_TAB') {
      if (message.tabId != null) {
        try {
          await chrome.tabs.reload(message.tabId);
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: String(err) });
        }
      } else {
        sendResponse({ ok: false, error: 'Missing tabId' });
      }
      return;
    }

    sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
  })();
  return true;
});
