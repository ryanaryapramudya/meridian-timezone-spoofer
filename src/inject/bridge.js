(function () {
  'use strict';

  const EVENT_NAME = '__meridian_cfg_sync_v1__';

  function pushToMainWorld(config) {
    if (!config) return;
    try {
      document.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: config }));
    } catch {
      // ignore
    }
  }

  // Request resolved config for this tab immediately at document_start
  try {
    chrome.runtime.sendMessage({ type: 'GET_EFFECTIVE_CONFIG' }, (response) => {
      if (chrome.runtime.lastError || !response) return;
      pushToMainWorld(response);
    });
  } catch {
    // ignore if extension context invalidated
  }

  // Listen for live config pushes from background service worker
  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'PUSH_CONFIG') {
        pushToMainWorld(msg.config);
      }
    });
  } catch {
    // ignore
  }
})();
