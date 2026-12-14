(async function runMeridianLeakProbe() {
  const now = new Date();
  const intlTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
  const numberLocale = Intl.NumberFormat().resolvedOptions().locale;
  const dateOffset = now.getTimezoneOffset();
  const dateStr = now.toString();
  const navLang = navigator.language;
  const fnNative = Function.prototype.toString.call(Date.prototype.getTimezoneOffset).includes('[native code]');

  let iframeTz = null;
  let iframeError = null;
  try {
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    document.documentElement.appendChild(iframe);
    iframeTz = iframe.contentWindow.Intl.DateTimeFormat().resolvedOptions().timeZone;
    iframe.remove();
  } catch (err) {
    iframeError = err && err.message ? err.message : 'Blocked by CSP';
  }

  let workerTz = null;
  let workerError = null;
  try {
    workerTz = await new Promise((resolve, reject) => {
      const code = `postMessage(Intl.DateTimeFormat().resolvedOptions().timeZone);`;
      const blob = new Blob([code], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      const timer = setTimeout(() => {
        worker.terminate();
        URL.revokeObjectURL(url);
        reject(new Error('Worker timeout'));
      }, 1500);
      worker.onmessage = (e) => {
        clearTimeout(timer);
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve(e.data);
      };
      worker.onerror = () => {
        clearTimeout(timer);
        worker.terminate();
        URL.revokeObjectURL(url);
        reject(new Error('Blocked by CSP'));
      };
    });
  } catch (err) {
    workerError = err && err.message ? err.message : 'Unavailable';
  }

  return {
    intlTz,
    intlLocale,
    numberLocale,
    dateOffset,
    dateStr,
    navLang,
    fnNative,
    iframeTz,
    iframeError,
    workerTz,
    workerError
  };
})();
