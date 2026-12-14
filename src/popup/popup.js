import {
  GOOGLE_AI_US_BUNDLE,
  PRESETS,
  getAllTimeZones,
  getUtcOffsetLabel,
  inferCoordsForTimeZone,
  inferLocaleForTimeZone,
  matchDomainRule
} from '../shared/timezones.js';

const SYSTEM_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const ALL_TZS = getAllTimeZones();
const IS_EXTENSION = typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);

// Standalone preview fallback state (only used when opened directly in browser outside chrome-extension://)
const previewState = {
  state: {
    global: {
      enabled: false,
      timeZone: 'America/New_York',
      locale: 'en-US',
      spoofLocale: true,
      spoofGeo: false,
      engine: 'js'
    },
    domainRules: {
      'aistudio.google.com': {
        enabled: true,
        timeZone: 'America/New_York',
        locale: 'en-US',
        spoofLocale: true,
        spoofGeo: true,
        engine: 'js'
      }
    },
    tabRules: {},
    webrtcGuard: false,
    autoFollowVpn: false,
    theme: 'light'
  },
  activeTab: {
    id: 1,
    url: 'https://aistudio.google.com/',
    title: 'Google AI Studio (Preview)',
    hostname: 'aistudio.google.com'
  }
};

let appState = null;
let activeTab = null;
let effectiveConfig = null;
let cdpFallbackActive = false;
let selectedScope = 'tab'; // 'tab' | 'domain' | 'global'
let draft = {
  enabled: false,
  timeZone: 'America/New_York',
  locale: 'en-US',
  spoofLocale: true,
  spoofGeo: false,
  engine: 'js'
};
let clockTimer = null;
let bannerTimer = null;
let clearConfirmTimer = null;
let clearAllArmed = false;
let tzDropdownMatches = [];
let tzActiveIndex = -1;

// DOM elements
const els = {
  html: document.documentElement,
  activeHostLabel: document.getElementById('activeHostLabel'),
  reloadTabBtn: document.getElementById('reloadTabBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  tabs: Array.from(document.querySelectorAll('.tab-btn')),
  panels: {
    tabControl: document.getElementById('panelControl'),
    tabRules: document.getElementById('panelRules'),
    tabInspector: document.getElementById('panelInspector')
  },
  rulesCount: document.getElementById('rulesCount'),
  statusBanner: document.getElementById('statusBanner'),
  effectiveDot: document.getElementById('effectiveDot'),
  effectiveSourceLabel: document.getElementById('effectiveSourceLabel'),
  scopeEnableToggle: document.getElementById('scopeEnableToggle'),
  liveClockTime: document.getElementById('liveClockTime'),
  liveClockDate: document.getElementById('liveClockDate'),
  liveClockOffset: document.getElementById('liveClockOffset'),
  effectiveTzLabel: document.getElementById('effectiveTzLabel'),
  systemCompareLabel: document.getElementById('systemCompareLabel'),
  overrideHint: document.getElementById('overrideHint'),
  scopeBtns: Array.from(document.querySelectorAll('.seg-btn')),
  scopeDomainBtn: document.getElementById('scopeDomainBtn'),
  syncIpBtn: document.getElementById('syncIpBtn'),
  presetGrid: document.getElementById('presetGrid'),
  tzSearchInput: document.getElementById('tzSearchInput'),
  tzDropdown: document.getElementById('tzDropdown'),
  engineBtns: Array.from(document.querySelectorAll('.mini-seg-btn')),
  engineHint: document.getElementById('engineHint'),
  spoofLocaleToggle: document.getElementById('spoofLocaleToggle'),
  resolvedLocalePreview: document.getElementById('resolvedLocalePreview'),
  spoofGeoToggle: document.getElementById('spoofGeoToggle'),
  resolvedGeoPreview: document.getElementById('resolvedGeoPreview'),
  applyReloadBtn: document.getElementById('applyReloadBtn'),
  clearScopeBtn: document.getElementById('clearScopeBtn'),
  addDomainForm: document.getElementById('addDomainForm'),
  domainPatternInput: document.getElementById('domainPatternInput'),
  domainTzSelect: document.getElementById('domainTzSelect'),
  applyGoogleBundleBtn: document.getElementById('applyGoogleBundleBtn'),
  exportRulesBtn: document.getElementById('exportRulesBtn'),
  importRulesBtn: document.getElementById('importRulesBtn'),
  clearAllRulesBtn: document.getElementById('clearAllRulesBtn'),
  importRulesFile: document.getElementById('importRulesFile'),
  domainRulesMeta: document.getElementById('domainRulesMeta'),
  domainRulesList: document.getElementById('domainRulesList'),
  tabRulesMeta: document.getElementById('tabRulesMeta'),
  tabRulesList: document.getElementById('tabRulesList'),
  webrtcGuardToggle: document.getElementById('webrtcGuardToggle'),
  autoFollowVpnToggle: document.getElementById('autoFollowVpnToggle'),
  ipSyncStatusLabel: document.getElementById('ipSyncStatusLabel'),
  runProbeBtn: document.getElementById('runProbeBtn'),
  probeResultsContainer: document.getElementById('probeResultsContainer')
};

function sendBgMessage(payload) {
  if (IS_EXTENSION) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(payload, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(resp || { ok: false, error: 'Empty response' });
      });
    });
  }
  return handlePreviewMessage(payload);
}

async function handlePreviewMessage(payload) {
  const s = previewState.state;
  const tab = previewState.activeTab;

  const computeEffective = () => {
    const tabKey = String(tab.id);
    if (s.tabRules[tabKey]) {
      return { ...s.tabRules[tabKey], source: 'tab', matchedPattern: null };
    }
    const dm = matchDomainRule(tab.hostname, s.domainRules);
    if (dm) {
      return { ...dm.rule, source: 'domain', matchedPattern: dm.pattern };
    }
    if (s.global.enabled) {
      return { ...s.global, source: 'global', matchedPattern: null };
    }
    return { enabled: false, timeZone: null, locale: null, spoofLocale: false, engine: 'js', source: 'off', matchedPattern: null };
  };

  if (payload.type === 'GET_POPUP_STATE') {
    return { ok: true, state: structuredClone(s), activeTab: tab, effective: computeEffective(), cdpAttached: false };
  }
  if (payload.type === 'SAVE_RULE') {
    if (payload.scope === 'tab') {
      if (!payload.rule) delete s.tabRules[String(tab.id)];
      else s.tabRules[String(tab.id)] = payload.rule;
    } else if (payload.scope === 'domain' && payload.pattern) {
      if (!payload.rule) delete s.domainRules[payload.pattern];
      else s.domainRules[payload.pattern] = payload.rule;
    } else if (payload.scope === 'global' && payload.rule) {
      s.global = { ...s.global, ...payload.rule };
    }
    return { ok: true, state: structuredClone(s), cdpError: null };
  }
  if (payload.type === 'DELETE_RULE') {
    if (payload.scope === 'domain') delete s.domainRules[payload.key];
    if (payload.scope === 'tab') delete s.tabRules[String(payload.key)];
    return { ok: true, state: structuredClone(s), effective: computeEffective() };
  }
  if (payload.type === 'CLEAR_ALL_RULES') {
    s.domainRules = {};
    s.tabRules = {};
    return { ok: true, state: structuredClone(s) };
  }
  if (payload.type === 'SET_THEME') {
    s.theme = payload.theme;
    return { ok: true, theme: s.theme };
  }
  if (payload.type === 'SET_WEBRTC_GUARD') {
    s.webrtcGuard = Boolean(payload.enabled);
    return { ok: true, webrtcGuard: s.webrtcGuard };
  }
  if (payload.type === 'SET_AUTO_FOLLOW_VPN') {
    s.autoFollowVpn = Boolean(payload.enabled);
    if (s.autoFollowVpn) {
      s.lastIpSync = { ok: true, timeZone: 'America/New_York', place: 'Preview, US', provider: 'preview', timestamp: Date.now(), error: null };
    }
    return { ok: true, autoFollowVpn: s.autoFollowVpn, synced: { ok: true, timeZone: 'America/New_York' } };
  }
  if (payload.type === 'IMPORT_RULES') {
    let count = 0;
    if (payload.data && payload.data.domainRules) {
      for (const [k, v] of Object.entries(payload.data.domainRules)) {
        s.domainRules[k] = v;
        count += 1;
      }
    }
    return { ok: true, state: structuredClone(s), importedCount: count };
  }
  if (payload.type === 'APPLY_GOOGLE_AI_BUNDLE') {
    const tz = payload.timeZone || 'America/New_York';
    for (const domain of GOOGLE_AI_US_BUNDLE) {
      s.domainRules[domain] = {
        enabled: true,
        timeZone: tz,
        locale: inferLocaleForTimeZone(tz),
        spoofLocale: true,
        spoofGeo: true,
        engine: 'js'
      };
    }
    return { ok: true, state: structuredClone(s), count: GOOGLE_AI_US_BUNDLE.length };
  }
  if (payload.type === 'RELOAD_TAB') {
    return { ok: true };
  }
  if (payload.type === 'SYNC_FROM_IP') {
    return { ok: true, timeZone: 'America/New_York', city: 'Preview', country: 'US' };
  }
  if (payload.type === 'RUN_LEAK_PROBE') {
    const eff = computeEffective();
    const tz = eff.enabled && eff.timeZone ? eff.timeZone : SYSTEM_TZ;
    return {
      ok: true,
      probe: {
        intlTz: tz,
        intlLocale: eff.spoofLocale && eff.locale ? eff.locale : navigator.language,
        numberLocale: eff.spoofLocale && eff.locale ? eff.locale : navigator.language,
        dateOffset: new Date().getTimezoneOffset(),
        dateStr: new Date().toString(),
        navLang: eff.spoofLocale && eff.locale ? eff.locale : navigator.language,
        fnNative: true,
        iframeTz: tz,
        iframeError: null,
        workerTz: tz,
        workerError: null
      }
    };
  }
  return { ok: false, error: 'Unsupported preview action' };
}

function showBanner(text, variant = 'ok') {
  if (bannerTimer) clearTimeout(bannerTimer);
  els.statusBanner.textContent = text;
  els.statusBanner.className = `status-banner is-${variant}`;
  els.statusBanner.hidden = false;
  bannerTimer = setTimeout(() => {
    els.statusBanner.hidden = true;
  }, 4000);
}

function applyTheme(themePref) {
  let resolved = themePref;
  if (resolved === 'auto') {
    resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  els.html.setAttribute('data-theme', resolved === 'dark' ? 'dark' : 'light');
}

function getScopeRule(scope) {
  if (!appState) return null;
  if (scope === 'tab' && activeTab) {
    return appState.tabRules[String(activeTab.id)] || null;
  }
  if (scope === 'domain' && activeTab && activeTab.hostname) {
    const match = matchDomainRule(activeTab.hostname, appState.domainRules);
    return match ? match.rule : null;
  }
  if (scope === 'global') {
    return appState.global || null;
  }
  return null;
}

function loadDraftForScope(scope) {
  const existing = getScopeRule(scope);
  if (existing) {
    draft = {
      enabled: Boolean(existing.enabled),
      timeZone: existing.timeZone || 'America/New_York',
      locale: existing.locale || inferLocaleForTimeZone(existing.timeZone || 'America/New_York'),
      spoofLocale: existing.spoofLocale !== false,
      spoofGeo: Boolean(existing.spoofGeo),
      engine: existing.engine === 'cdp' ? 'cdp' : 'js'
    };
  } else {
    const fallbackTz = (effectiveConfig && effectiveConfig.timeZone) || appState?.global?.timeZone || 'America/New_York';
    draft = {
      enabled: false,
      timeZone: fallbackTz,
      locale: inferLocaleForTimeZone(fallbackTz),
      spoofLocale: true,
      spoofGeo: false,
      engine: 'js'
    };
  }
  renderControlDraft();
}

function renderControlDraft() {
  els.scopeEnableToggle.checked = draft.enabled;
  els.tzSearchInput.value = draft.timeZone;
  els.spoofLocaleToggle.checked = draft.spoofLocale;
  els.resolvedLocalePreview.textContent = draft.locale;
  els.spoofGeoToggle.checked = draft.spoofGeo;
  const coords = inferCoordsForTimeZone(draft.timeZone);
  els.resolvedGeoPreview.textContent = coords
    ? `${coords.latitude.toFixed(2)}, ${coords.longitude.toFixed(2)}`
    : 'N/A';

  for (const btn of els.scopeBtns) {
    const isSel = btn.dataset.scope === selectedScope;
    btn.classList.toggle('is-active', isSel);
    btn.setAttribute('aria-checked', String(isSel));
  }

  for (const btn of els.engineBtns) {
    const isSel = btn.dataset.engine === draft.engine;
    btn.classList.toggle('is-active', isSel);
    btn.setAttribute('aria-checked', String(isSel));
  }

  els.engineHint.textContent = draft.engine === 'cdp'
    ? '100% V8/Blink native override, shows Chrome debugging banner'
    : 'Stealth MAIN-world hook, clean without browser banner';

  const hasExistingOverride = (selectedScope === 'tab' || selectedScope === 'domain') && Boolean(getScopeRule(selectedScope));
  els.clearScopeBtn.hidden = !hasExistingOverride;

  // Show override hint if another higher-precedence scope is active
  let hint = '';
  if (effectiveConfig && effectiveConfig.source !== 'off') {
    if (selectedScope === 'domain' && effectiveConfig.source === 'tab') {
      hint = 'Overridden by This Tab rule';
    } else if (selectedScope === 'global' && (effectiveConfig.source === 'tab' || effectiveConfig.source === 'domain')) {
      hint = `Overridden by ${effectiveConfig.source === 'tab' ? 'This Tab' : effectiveConfig.matchedPattern}`;
    }
  }
  els.overrideHint.textContent = hint;
  els.overrideHint.hidden = !hint;

  // Highlight selected preset
  const presetBtns = els.presetGrid.querySelectorAll('.preset-btn');
  for (const btn of presetBtns) {
    btn.classList.toggle('is-selected', btn.dataset.tz === draft.timeZone);
  }

  updateLiveClock();
}

function renderEffectiveHeader() {
  const isSpoofing = Boolean(effectiveConfig && effectiveConfig.enabled && effectiveConfig.timeZone);
  els.effectiveDot.className = 'status-dot';
  if (isSpoofing) {
    els.effectiveDot.classList.add(effectiveConfig.engine === 'cdp' ? 'is-cdp' : 'is-js');
    const sourceText = effectiveConfig.source === 'tab'
      ? 'Active on this tab'
      : effectiveConfig.source === 'domain'
        ? `Domain rule (${effectiveConfig.matchedPattern})`
        : 'Global rule active';
    const engineTag = cdpFallbackActive
      ? 'CDP fallback -> Stealth JS'
      : (effectiveConfig.engine === 'cdp' ? 'CDP' : 'Stealth JS');
    els.effectiveSourceLabel.textContent = `${sourceText} · ${engineTag}`;
    els.effectiveTzLabel.textContent = effectiveConfig.timeZone;
  } else {
    els.effectiveSourceLabel.textContent = 'Passthrough (System default)';
    els.effectiveTzLabel.textContent = SYSTEM_TZ;
  }

  const sysOffset = getUtcOffsetLabel(SYSTEM_TZ);
  els.systemCompareLabel.textContent = `System ${sysOffset}`;
}

function updateLiveClock() {
  const now = new Date();
  const displayTz = draft.enabled
    ? draft.timeZone
    : (effectiveConfig && effectiveConfig.enabled && effectiveConfig.timeZone ? effectiveConfig.timeZone : SYSTEM_TZ);

  try {
    const timeFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: displayTz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    const dateFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: displayTz,
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    });
    els.liveClockTime.textContent = timeFmt.format(now);
    els.liveClockDate.textContent = dateFmt.format(now);
    els.liveClockOffset.textContent = getUtcOffsetLabel(displayTz, now);
  } catch {
    els.liveClockTime.textContent = '--:--:--';
    els.liveClockDate.textContent = 'Invalid timezone';
    els.liveClockOffset.textContent = 'UTC';
  }
}

function renderPresets() {
  els.presetGrid.innerHTML = '';
  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.dataset.tz = p.timeZone;
    btn.title = `${p.label} (${p.timeZone})`;
    btn.innerHTML = `
      <span class="preset-code">${p.code}</span>
      <span class="preset-city">${p.label}</span>
    `;
    btn.addEventListener('click', () => {
      draft.timeZone = p.timeZone;
      draft.locale = p.locale;
      draft.enabled = true;
      renderControlDraft();
      persistCurrentScope(false);
    });
    els.presetGrid.appendChild(btn);
  }
}

function populateDomainTzSelect() {
  els.domainTzSelect.innerHTML = '';
  const presetGroup = document.createElement('optgroup');
  presetGroup.label = 'Quick Presets';
  for (const p of PRESETS) {
    const opt = document.createElement('option');
    opt.value = p.timeZone;
    opt.textContent = `${p.label} (${p.timeZone})`;
    presetGroup.appendChild(opt);
  }
  els.domainTzSelect.appendChild(presetGroup);

  const allGroup = document.createElement('optgroup');
  allGroup.label = 'All IANA Zones';
  for (const tz of ALL_TZS) {
    const opt = document.createElement('option');
    opt.value = tz;
    opt.textContent = tz;
    allGroup.appendChild(opt);
  }
  els.domainTzSelect.appendChild(allGroup);
}

function selectTimezoneFromDropdown(tz) {
  draft.timeZone = tz;
  draft.locale = inferLocaleForTimeZone(tz);
  draft.enabled = true;
  closeTzDropdown();
  renderControlDraft();
  persistCurrentScope(false);
}

function updateActiveDropdownOption() {
  const buttons = els.tzDropdown.querySelectorAll('.tz-option[data-tz]');
  buttons.forEach((btn, idx) => {
    const active = idx === tzActiveIndex;
    btn.classList.toggle('is-active', active);
    if (active) {
      els.tzSearchInput.setAttribute('aria-activedescendant', btn.id);
      btn.scrollIntoView({ block: 'nearest' });
    }
  });
  if (tzActiveIndex < 0) {
    els.tzSearchInput.removeAttribute('aria-activedescendant');
  }
}

function renderTzDropdown(query) {
  const q = query.trim().toLowerCase();
  tzDropdownMatches = q
    ? ALL_TZS.filter((tz) => tz.toLowerCase().includes(q)).slice(0, 30)
    : PRESETS.map((p) => p.timeZone);
  tzActiveIndex = tzDropdownMatches.length > 0 ? 0 : -1;

  els.tzDropdown.innerHTML = '';
  if (tzDropdownMatches.length === 0) {
    const li = document.createElement('li');
    li.className = 'tz-option';
    li.textContent = 'No matching IANA timezone';
    els.tzDropdown.appendChild(li);
  } else {
    tzDropdownMatches.forEach((tz, idx) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `tz-opt-${idx}`;
      btn.dataset.tz = tz;
      btn.className = 'tz-option mono';
      btn.innerHTML = `<span>${tz}</span><span class="tz-option-offset">${getUtcOffsetLabel(tz)}</span>`;
      btn.addEventListener('click', () => selectTimezoneFromDropdown(tz));
      li.appendChild(btn);
      els.tzDropdown.appendChild(li);
    });
  }
  els.tzDropdown.hidden = false;
  els.tzSearchInput.setAttribute('aria-expanded', 'true');
  updateActiveDropdownOption();
}

function closeTzDropdown() {
  els.tzDropdown.hidden = true;
  els.tzSearchInput.setAttribute('aria-expanded', 'false');
  els.tzSearchInput.removeAttribute('aria-activedescendant');
  tzActiveIndex = -1;
}

function renderRulesPanel() {
  if (!appState) return;
  const domainEntries = Object.entries(appState.domainRules || {});
  const tabEntries = Object.entries(appState.tabRules || {});
  const totalRules = domainEntries.length + tabEntries.length;
  els.rulesCount.textContent = String(totalRules);
  els.domainRulesMeta.textContent = `${domainEntries.length} saved`;
  els.tabRulesMeta.textContent = `${tabEntries.length} active`;
  if (els.clearAllRulesBtn) {
    els.clearAllRulesBtn.hidden = totalRules === 0;
  }

  // Domain rules list
  els.domainRulesList.innerHTML = '';
  if (domainEntries.length === 0) {
    els.domainRulesList.innerHTML = `
      <div class="empty-state">
        <p class="empty-title">No domain rules yet</p>
        <p class="empty-sub">Add a pattern like *.google.com above to spoof automatically on matching sites.</p>
      </div>
    `;
  } else {
    for (const [pattern, rule] of domainEntries) {
      const item = document.createElement('div');
      item.className = 'rule-item';
      item.innerHTML = `
        <div class="rule-info">
          <span class="rule-target mono">${pattern}</span>
          <span class="rule-meta">
            <span class="mono">${rule.timeZone}</span>
            <span class="engine-tag ${rule.engine === 'cdp' ? 'is-cdp' : ''}">${rule.engine === 'cdp' ? 'CDP' : 'JS'}</span>
          </span>
        </div>
      `;
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'rule-delete-btn';
      delBtn.textContent = 'Remove';
      delBtn.setAttribute('aria-label', `Remove domain rule ${pattern}`);
      delBtn.addEventListener('click', () => deleteRule('domain', pattern));
      item.appendChild(delBtn);
      els.domainRulesList.appendChild(item);
    }
  }

  // Tab rules list
  els.tabRulesList.innerHTML = '';
  if (tabEntries.length === 0) {
    els.tabRulesList.innerHTML = `
      <div class="empty-state">
        <p class="empty-title">No per-tab overrides</p>
        <p class="empty-sub">Use This Tab in Control to override a single tab without affecting other tabs.</p>
      </div>
    `;
  } else {
    for (const [tabId, rule] of tabEntries) {
      const isCurrent = activeTab && String(activeTab.id) === String(tabId);
      const item = document.createElement('div');
      item.className = 'rule-item';
      item.innerHTML = `
        <div class="rule-info">
          <span class="rule-target">Tab #${tabId}${isCurrent ? ' (Current)' : ''}</span>
          <span class="rule-meta">
            <span class="mono">${rule.timeZone}</span>
            <span class="engine-tag ${rule.engine === 'cdp' ? 'is-cdp' : ''}">${rule.engine === 'cdp' ? 'CDP' : 'JS'}</span>
          </span>
        </div>
      `;
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'rule-delete-btn';
      delBtn.textContent = 'Remove';
      delBtn.setAttribute('aria-label', `Remove override for tab ${tabId}`);
      delBtn.addEventListener('click', () => deleteRule('tab', tabId));
      item.appendChild(delBtn);
      els.tabRulesList.appendChild(item);
    }
  }
}

async function persistCurrentScope(reloadTab) {
  const payload = {
    type: 'SAVE_RULE',
    scope: selectedScope,
    tabId: activeTab ? activeTab.id : null,
    pattern: selectedScope === 'domain' && activeTab ? activeTab.hostname : null,
    rule: {
      enabled: draft.enabled,
      timeZone: draft.timeZone,
      locale: draft.locale,
      spoofLocale: draft.spoofLocale,
      spoofGeo: draft.spoofGeo,
      coords: inferCoordsForTimeZone(draft.timeZone),
      engine: draft.engine
    },
    reloadTab: Boolean(reloadTab)
  };

  if (selectedScope === 'domain' && (!activeTab || !activeTab.hostname)) {
    showBanner('Open a normal website to save a domain rule.', 'warn');
    return;
  }

  const res = await sendBgMessage(payload);
  if (!res.ok) {
    showBanner(res.error || 'Failed to save rule.', 'err');
    return;
  }

  await refreshState();
  if (res.cdpError) {
    showBanner(`CDP attach notice: ${res.cdpError}`, 'warn');
  } else if (reloadTab) {
    showBanner(`Applied ${draft.enabled ? draft.timeZone : 'passthrough'} and reloaded tab.`, 'ok');
  } else {
    showBanner(`Saved ${selectedScope} rule (${draft.enabled ? draft.timeZone : 'disabled'}).`, 'ok');
  }
}

async function clearCurrentScope() {
  const payload = {
    type: 'SAVE_RULE',
    scope: selectedScope,
    tabId: activeTab ? activeTab.id : null,
    pattern: selectedScope === 'domain' && activeTab ? activeTab.hostname : null,
    rule: null,
    reloadTab: false
  };
  const res = await sendBgMessage(payload);
  if (!res.ok) {
    showBanner(res.error || 'Unable to clear rule.', 'err');
    return;
  }
  await refreshState();
  showBanner(`Cleared ${selectedScope} override.`, 'ok');
}

async function deleteRule(scope, key) {
  const res = await sendBgMessage({
    type: 'DELETE_RULE',
    scope,
    key,
    activeTabId: activeTab ? activeTab.id : null
  });
  if (!res.ok) {
    showBanner(res.error || 'Failed to delete rule.', 'err');
    return;
  }
  await refreshState();
  showBanner('Rule removed.', 'ok');
}

async function runLiveLeakCheck() {
  els.runProbeBtn.disabled = true;
  els.runProbeBtn.textContent = 'Checking...';
  els.probeResultsContainer.innerHTML = `
    <div class="empty-state">
      <p class="empty-title">Probing active tab...</p>
      <p class="empty-sub">Inspecting MAIN world, iframe, and Web Worker.</p>
    </div>
  `;

  const res = await sendBgMessage({
    type: 'RUN_LEAK_PROBE',
    tabId: activeTab ? activeTab.id : null
  });

  els.runProbeBtn.disabled = false;
  els.runProbeBtn.textContent = 'Run Check';

  if (!res.ok || !res.probe) {
    els.probeResultsContainer.innerHTML = `
      <div class="empty-state">
        <p class="empty-title">Cannot inspect this tab</p>
        <p class="empty-sub">${res.error || 'Open an http/https page and try again.'}</p>
      </div>
    `;
    return;
  }

  const p = res.probe;
  const expectedTz = effectiveConfig && effectiveConfig.enabled ? effectiveConfig.timeZone : null;
  const expectedLocale = effectiveConfig && effectiveConfig.enabled && effectiveConfig.spoofLocale ? effectiveConfig.locale : null;

  const checkMatch = (actual, expected) => {
    if (!expected) return { cls: 'is-info', text: 'System' };
    if (actual === expected) return { cls: 'is-pass', text: 'Clean' };
    return { cls: 'is-leak', text: 'Mismatch' };
  };

  const rows = [
    {
      label: 'Intl.DateTimeFormat',
      value: p.intlTz || 'Unavailable',
      state: checkMatch(p.intlTz, expectedTz)
    },
    {
      label: 'Date.getTimezoneOffset()',
      value: `${p.dateOffset} min`,
      state: expectedTz
        ? (p.intlTz === expectedTz ? { cls: 'is-pass', text: 'Synced' } : { cls: 'is-leak', text: 'Check' })
        : { cls: 'is-info', text: 'System' }
    },
    {
      label: 'about:blank Iframe',
      value: p.iframeTz || p.iframeError || 'Unavailable',
      state: p.iframeError
        ? { cls: 'is-info', text: 'CSP' }
        : checkMatch(p.iframeTz, expectedTz)
    },
    {
      label: 'Web Worker',
      value: p.workerTz || p.workerError || 'Unavailable',
      state: p.workerError
        ? { cls: 'is-info', text: 'CSP' }
        : checkMatch(p.workerTz, expectedTz)
    },
    {
      label: 'Navigator / Locale',
      value: `${p.navLang} (${p.intlLocale})`,
      state: expectedLocale
        ? (p.navLang === expectedLocale ? { cls: 'is-pass', text: 'Clean' } : { cls: 'is-leak', text: 'Mismatch' })
        : { cls: 'is-info', text: 'Default' }
    },
    {
      label: 'Intl.NumberFormat locale',
      value: p.numberLocale || 'Unavailable',
      state: expectedLocale
        ? (p.numberLocale === expectedLocale ? { cls: 'is-pass', text: 'Clean' } : { cls: 'is-leak', text: 'Mismatch' })
        : { cls: 'is-info', text: 'Default' }
    },
    {
      label: 'Function.toString stealth',
      value: p.fnNative ? '[native code]' : 'Modified signature',
      state: p.fnNative ? { cls: 'is-pass', text: 'Native' } : { cls: 'is-leak', text: 'Detected' }
    }
  ];

  els.probeResultsContainer.innerHTML = '';
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'probe-row';
    row.innerHTML = `
      <div class="probe-left">
        <span class="probe-label">${r.label}</span>
        <span class="probe-value mono" title="${r.value}">${r.value}</span>
      </div>
      <span class="probe-state ${r.state.cls}">${r.state.text}</span>
    `;
    els.probeResultsContainer.appendChild(row);
  }
}

function renderIpSyncStatus(sync) {
  if (!els.ipSyncStatusLabel) return;
  if (!sync) {
    els.ipSyncStatusLabel.textContent = 'Checks every 5 min when enabled';
    return;
  }
  const timeStr = sync.timestamp
    ? new Date(sync.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';
  if (sync.ok && sync.timeZone) {
    const via = sync.provider ? ` via ${sync.provider}` : '';
    els.ipSyncStatusLabel.textContent = `Last synced ${sync.timeZone}${timeStr ? ` at ${timeStr}` : ''}${via}`;
  } else {
    els.ipSyncStatusLabel.textContent = `Last sync failed${timeStr ? ` at ${timeStr}` : ''}: ${sync.error || 'Network error'}`;
  }
}

async function refreshState() {
  const res = await sendBgMessage({ type: 'GET_POPUP_STATE' });
  if (!res.ok) {
    showBanner(res.error || 'Could not load extension state.', 'err');
    return;
  }

  appState = res.state;
  activeTab = res.activeTab;
  effectiveConfig = res.effective;
  cdpFallbackActive = Boolean(res.cdpFallback);

  applyTheme(appState.theme || 'auto');
  els.webrtcGuardToggle.checked = Boolean(appState.webrtcGuard);
  els.autoFollowVpnToggle.checked = Boolean(appState.autoFollowVpn);
  renderIpSyncStatus(appState.lastIpSync);

  if (activeTab && activeTab.hostname) {
    els.activeHostLabel.textContent = activeTab.hostname;
    els.scopeDomainBtn.disabled = false;
  } else {
    els.activeHostLabel.textContent = 'Browser internal page';
    els.scopeDomainBtn.disabled = true;
    if (selectedScope === 'domain') selectedScope = 'global';
  }

  renderEffectiveHeader();
  loadDraftForScope(selectedScope);
  renderRulesPanel();
}

function bindEvents() {
  // Tabs navigation
  for (const tabBtn of els.tabs) {
    tabBtn.addEventListener('click', () => {
      for (const b of els.tabs) {
        const isSel = b === tabBtn;
        b.classList.toggle('is-active', isSel);
        b.setAttribute('aria-selected', String(isSel));
      }
      for (const [id, panel] of Object.entries(els.panels)) {
        panel.hidden = id !== tabBtn.id;
      }
    });
  }

  // Theme toggle
  els.themeToggleBtn.addEventListener('click', async () => {
    const current = els.html.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    await sendBgMessage({ type: 'SET_THEME', theme: next });
  });

  // Reload active tab
  els.reloadTabBtn.addEventListener('click', async () => {
    if (!activeTab) return;
    await sendBgMessage({ type: 'RELOAD_TAB', tabId: activeTab.id });
    showBanner('Active tab reloaded.', 'ok');
  });

  // Scope selector
  for (const btn of els.scopeBtns) {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      selectedScope = btn.dataset.scope;
      loadDraftForScope(selectedScope);
    });
  }

  // Enable/disable switch
  els.scopeEnableToggle.addEventListener('change', () => {
    draft.enabled = els.scopeEnableToggle.checked;
    renderControlDraft();
    persistCurrentScope(false);
  });

  // Engine selector
  for (const btn of els.engineBtns) {
    btn.addEventListener('click', () => {
      draft.engine = btn.dataset.engine;
      renderControlDraft();
      if (draft.enabled) {
        persistCurrentScope(false);
      }
    });
  }

  // Locale sync checkbox
  els.spoofLocaleToggle.addEventListener('change', () => {
    draft.spoofLocale = els.spoofLocaleToggle.checked;
    renderControlDraft();
    if (draft.enabled) {
      persistCurrentScope(false);
    }
  });

  // Geolocation sync checkbox
  els.spoofGeoToggle.addEventListener('change', () => {
    draft.spoofGeo = els.spoofGeoToggle.checked;
    renderControlDraft();
    if (draft.enabled) {
      persistCurrentScope(false);
    }
  });

  // WebRTC Guard toggle
  els.webrtcGuardToggle.addEventListener('change', async () => {
    const enabled = els.webrtcGuardToggle.checked;
    const res = await sendBgMessage({ type: 'SET_WEBRTC_GUARD', enabled });
    if (!res.ok) {
      els.webrtcGuardToggle.checked = !enabled;
      showBanner(res.error || 'Unable to update WebRTC policy.', 'err');
      return;
    }
    showBanner(enabled ? 'WebRTC IP Leak Guard enabled.' : 'WebRTC IP Leak Guard disabled.', 'ok');
  });

  // Google AI US Bundle
  els.applyGoogleBundleBtn.addEventListener('click', async () => {
    const res = await sendBgMessage({ type: 'APPLY_GOOGLE_AI_BUNDLE', timeZone: 'America/New_York' });
    if (!res.ok) {
      showBanner(res.error || 'Could not apply Google AI US bundle.', 'err');
      return;
    }
    await refreshState();
    showBanner(`Applied Google AI US bundle (${res.count} domains -> America/New_York).`, 'ok');
  });

  // Auto-Follow VPN toggle
  els.autoFollowVpnToggle.addEventListener('change', async () => {
    const enabled = els.autoFollowVpnToggle.checked;
    const res = await sendBgMessage({ type: 'SET_AUTO_FOLLOW_VPN', enabled });
    if (!res.ok) {
      els.autoFollowVpnToggle.checked = !enabled;
      showBanner(res.error || 'Unable to update Auto-Follow VPN.', 'err');
      return;
    }
    await refreshState();
    showBanner(enabled ? 'Auto-Follow VPN enabled (checks every 5 min).' : 'Auto-Follow VPN disabled.', 'ok');
  });

  // Export & Import JSON rules
  els.exportRulesBtn.addEventListener('click', () => {
    if (!appState) return;
    const payload = {
      version: '1.2.0',
      exportedAt: new Date().toISOString(),
      global: appState.global,
      domainRules: appState.domainRules
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'meridian-rules.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBanner('Exported meridian-rules.json.', 'ok');
  });

  els.importRulesBtn.addEventListener('click', () => {
    els.importRulesFile.value = '';
    els.importRulesFile.click();
  });

  // Safe 2-click Reset All Rules
  els.clearAllRulesBtn.addEventListener('click', async () => {
    if (!clearAllArmed) {
      clearAllArmed = true;
      els.clearAllRulesBtn.textContent = 'Confirm?';
      if (clearConfirmTimer) clearTimeout(clearConfirmTimer);
      clearConfirmTimer = setTimeout(() => {
        clearAllArmed = false;
        els.clearAllRulesBtn.textContent = 'Reset';
      }, 3500);
      return;
    }
    if (clearConfirmTimer) clearTimeout(clearConfirmTimer);
    clearAllArmed = false;
    els.clearAllRulesBtn.textContent = 'Reset';
    const res = await sendBgMessage({ type: 'CLEAR_ALL_RULES' });
    if (!res.ok) {
      showBanner(res.error || 'Failed to reset rules.', 'err');
      return;
    }
    await refreshState();
    showBanner('Cleared all domain and tab rules.', 'ok');
  });

  els.importRulesFile.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await sendBgMessage({ type: 'IMPORT_RULES', data: parsed });
      if (!res.ok) {
        showBanner(res.error || 'Import failed.', 'err');
        return;
      }
      await refreshState();
      showBanner(`Imported ${res.importedCount} domain rules.`, 'ok');
    } catch {
      showBanner('Invalid JSON file.', 'err');
    }
  });

  // Search combobox (full keyboard navigation: ArrowDown, ArrowUp, Enter, Escape)
  els.tzSearchInput.addEventListener('focus', () => renderTzDropdown(els.tzSearchInput.value));
  els.tzSearchInput.addEventListener('input', () => renderTzDropdown(els.tzSearchInput.value));
  els.tzSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeTzDropdown();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (els.tzDropdown.hidden) {
        renderTzDropdown(els.tzSearchInput.value);
      } else if (tzDropdownMatches.length > 0) {
        tzActiveIndex = (tzActiveIndex + 1) % tzDropdownMatches.length;
        updateActiveDropdownOption();
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!els.tzDropdown.hidden && tzDropdownMatches.length > 0) {
        tzActiveIndex = (tzActiveIndex - 1 + tzDropdownMatches.length) % tzDropdownMatches.length;
        updateActiveDropdownOption();
      }
      return;
    }
    if (e.key === 'Enter' && !els.tzDropdown.hidden && tzActiveIndex >= 0 && tzDropdownMatches[tzActiveIndex]) {
      e.preventDefault();
      selectTimezoneFromDropdown(tzDropdownMatches[tzActiveIndex]);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.tzDropdown.hidden) {
      e.preventDefault();
      closeTzDropdown();
    }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.tz-combobox')) {
      closeTzDropdown();
    }
  });

  // Match VPN IP
  els.syncIpBtn.addEventListener('click', async () => {
    els.syncIpBtn.disabled = true;
    els.syncIpBtn.textContent = 'Checking IP...';
    const res = await sendBgMessage({ type: 'SYNC_FROM_IP' });
    els.syncIpBtn.disabled = false;
    els.syncIpBtn.textContent = 'Match VPN IP';
    if (!res.ok || !res.timeZone) {
      showBanner(res.error || 'Could not detect timezone from IP.', 'err');
      return;
    }
    draft.timeZone = res.timeZone;
    draft.locale = inferLocaleForTimeZone(res.timeZone);
    draft.enabled = true;
    renderControlDraft();
    await persistCurrentScope(false);
    const place = [res.city, res.country].filter(Boolean).join(', ');
    showBanner(`Matched IP timezone: ${res.timeZone}${place ? ` (${place})` : ''}`, 'ok');
  });

  // Apply & Reload
  els.applyReloadBtn.addEventListener('click', () => persistCurrentScope(true));
  els.clearScopeBtn.addEventListener('click', () => clearCurrentScope());

  // Add domain rule form
  els.addDomainForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawPattern = els.domainPatternInput.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!rawPattern) {
      showBanner('Enter a valid domain or wildcard pattern.', 'warn');
      return;
    }
    const tz = els.domainTzSelect.value;
    const res = await sendBgMessage({
      type: 'SAVE_RULE',
      scope: 'domain',
      pattern: rawPattern,
      tabId: activeTab ? activeTab.id : null,
      rule: {
        enabled: true,
        timeZone: tz,
        locale: inferLocaleForTimeZone(tz),
        spoofLocale: true,
        engine: 'js'
      },
      reloadTab: false
    });
    if (!res.ok) {
      showBanner(res.error || 'Could not add domain rule.', 'err');
      return;
    }
    els.domainPatternInput.value = '';
    await refreshState();
    showBanner(`Added rule for ${rawPattern} (${tz}).`, 'ok');
  });

  // Run live leak probe
  els.runProbeBtn.addEventListener('click', runLiveLeakCheck);
}

async function init() {
  renderPresets();
  populateDomainTzSelect();
  bindEvents();
  await refreshState();

  // Default selected scope to whichever rule is currently effective for clarity
  if (effectiveConfig && effectiveConfig.source === 'domain' && activeTab && activeTab.hostname) {
    selectedScope = 'domain';
  } else if (effectiveConfig && effectiveConfig.source === 'global') {
    selectedScope = 'global';
  } else {
    selectedScope = 'tab';
  }
  loadDraftForScope(selectedScope);

  if (clockTimer) clearInterval(clockTimer);
  clockTimer = setInterval(updateLiveClock, 1000);
}

init();
