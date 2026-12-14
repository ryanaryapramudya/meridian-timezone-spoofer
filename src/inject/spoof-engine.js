(function () {
  'use strict';

  const CONTROLLER_SYM = Symbol.for('meridian.spoof.controller.v1');
  const EVENT_NAME = '__meridian_cfg_sync_v1__';

  function installMeridianSpoof(win, initialConfig) {
    if (!win || !win.Date || !win.Intl) return null;

    if (win[CONTROLLER_SYM]) {
      if (initialConfig !== undefined) {
        win[CONTROLLER_SYM].update(initialConfig);
      }
      return win[CONTROLLER_SYM];
    }

    const NativeDate = win.Date;
    const NativeDateProto = NativeDate.prototype;
    const NativeDTF = win.Intl.DateTimeFormat;
    const NativeDTFProto = NativeDTF.prototype;
    const NativeResolvedOptions = NativeDTFProto.resolvedOptions;
    const NativeFnToString = win.Function.prototype.toString;
    const NativeWorker = win.Worker;

    const nativeToStringMap = new WeakMap();
    function maskNative(fn, name) {
      const label = name || fn.name || '';
      nativeToStringMap.set(fn, `function ${label}() { [native code] }`);
      try {
        Object.defineProperty(fn, 'name', { value: label, configurable: true });
      } catch {
        // ignore non-configurable
      }
      return fn;
    }

    const patchedFnToString = function toString() {
      if (nativeToStringMap.has(this)) {
        return nativeToStringMap.get(this);
      }
      return NativeFnToString.call(this);
    };
    maskNative(patchedFnToString, 'toString');
    try {
      Object.defineProperty(win.Function.prototype, 'toString', {
        value: patchedFnToString,
        writable: true,
        configurable: true
      });
    } catch {
      // ignore if frozen
    }

    let state = {
      enabled: false,
      timeZone: null,
      locale: null,
      spoofLocale: false,
      spoofGeo: false,
      coords: null
    };

    const partsFormatterCache = new Map();
    const tzNameLongCache = new Map();
    const tzNameShortCache = new Map();

    function getPartsFormatter(tz) {
      let fmt = partsFormatterCache.get(tz);
      if (!fmt) {
        fmt = new NativeDTF('en-US', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hourCycle: 'h23'
        });
        partsFormatterCache.set(tz, fmt);
      }
      return fmt;
    }

    function getOffsetMinutes(ms, tz) {
      if (!Number.isFinite(ms)) return NaN;
      const fmt = getPartsFormatter(tz);
      const parts = fmt.formatToParts(new NativeDate(ms));
      let year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.type === 'year') year = Number(p.value);
        else if (p.type === 'month') month = Number(p.value);
        else if (p.type === 'day') day = Number(p.value);
        else if (p.type === 'hour') hour = Number(p.value) % 24;
        else if (p.type === 'minute') minute = Number(p.value);
        else if (p.type === 'second') second = Number(p.value);
      }
      const asUtcMs = NativeDate.UTC(year, month - 1, day, hour, minute, second);
      const wholeSecMs = Math.floor(ms / 1000) * 1000;
      return Math.round((wholeSecMs - asUtcMs) / 60000);
    }

    function getTzLongName(ms, tz) {
      let fmt = tzNameLongCache.get(tz);
      if (!fmt) {
        fmt = new NativeDTF('en-US', { timeZone: tz, timeZoneName: 'long' });
        tzNameLongCache.set(tz, fmt);
      }
      const parts = fmt.formatToParts(new NativeDate(ms));
      const tzPart = parts.find((p) => p.type === 'timeZoneName');
      return tzPart ? tzPart.value : tz;
    }

    function formatGmtOffset(offsetMinutes) {
      // offsetMinutes is UTC - local (e.g. +300 for GMT-0500, -420 for GMT+0700)
      const sign = offsetMinutes <= 0 ? '+' : '-';
      const abs = Math.abs(offsetMinutes);
      const hh = String(Math.floor(abs / 60)).padStart(2, '0');
      const mm = String(abs % 60).padStart(2, '0');
      return `GMT${sign}${hh}${mm}`;
    }

    const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    function getShiftedDate(dateObj) {
      const ms = NativeDateProto.getTime.call(dateObj);
      if (!Number.isFinite(ms)) return null;
      const offset = getOffsetMinutes(ms, state.timeZone);
      return {
        ms,
        offset,
        shifted: new NativeDate(ms - offset * 60000)
      };
    }

    function pad2(n) {
      return String(n).padStart(2, '0');
    }

    function formatDatePart(shifted) {
      const wd = WEEKDAYS[shifted.getUTCDay()];
      const mo = MONTHS[shifted.getUTCMonth()];
      const dd = pad2(shifted.getUTCDate());
      const yyyy = String(shifted.getUTCFullYear()).padStart(4, '0');
      return `${wd} ${mo} ${dd} ${yyyy}`;
    }

    function formatTimePart(ms, offset, shifted) {
      const hh = pad2(shifted.getUTCHours());
      const mm = pad2(shifted.getUTCMinutes());
      const ss = pad2(shifted.getUTCSeconds());
      const gmt = formatGmtOffset(offset);
      const longName = getTzLongName(ms, state.timeZone);
      return `${hh}:${mm}:${ss} ${gmt} (${longName})`;
    }

    // Save native Date prototype methods
    const nativeGetTimezoneOffset = NativeDateProto.getTimezoneOffset;
    const nativeGetFullYear = NativeDateProto.getFullYear;
    const nativeGetYear = NativeDateProto.getYear;
    const nativeGetMonth = NativeDateProto.getMonth;
    const nativeGetDate = NativeDateProto.getDate;
    const nativeGetDay = NativeDateProto.getDay;
    const nativeGetHours = NativeDateProto.getHours;
    const nativeGetMinutes = NativeDateProto.getMinutes;
    const nativeGetSeconds = NativeDateProto.getSeconds;
    const nativeGetMilliseconds = NativeDateProto.getMilliseconds;
    const nativeToString = NativeDateProto.toString;
    const nativeToDateString = NativeDateProto.toDateString;
    const nativeToTimeString = NativeDateProto.toTimeString;
    const nativeToLocaleString = NativeDateProto.toLocaleString;
    const nativeToLocaleDateString = NativeDateProto.toLocaleDateString;
    const nativeToLocaleTimeString = NativeDateProto.toLocaleTimeString;
    const nativeSetFullYear = NativeDateProto.setFullYear;
    const nativeSetMonth = NativeDateProto.setMonth;
    const nativeSetDate = NativeDateProto.setDate;
    const nativeSetHours = NativeDateProto.setHours;
    const nativeSetMinutes = NativeDateProto.setMinutes;
    const nativeSetSeconds = NativeDateProto.setSeconds;
    const nativeSetMilliseconds = NativeDateProto.setMilliseconds;

    function applyLocalMutation(dateObj, mutator) {
      const info = getShiftedDate(dateObj);
      if (!info) return NaN;
      mutator(info.shifted);
      const approxUtc = info.shifted.getTime() + info.offset * 60000;
      const refinedOffset = getOffsetMinutes(approxUtc, state.timeZone);
      const finalMs = info.shifted.getTime() + refinedOffset * 60000;
      return NativeDateProto.setTime.call(dateObj, finalMs);
    }

    function patchDateProtoMethod(name, fn) {
      maskNative(fn, name);
      Object.defineProperty(NativeDateProto, name, {
        value: fn,
        writable: true,
        configurable: true
      });
    }

    patchDateProtoMethod('getTimezoneOffset', function getTimezoneOffset() {
      if (!state.enabled || !state.timeZone) return nativeGetTimezoneOffset.call(this);
      const ms = NativeDateProto.getTime.call(this);
      return getOffsetMinutes(ms, state.timeZone);
    });

    patchDateProtoMethod('getFullYear', function getFullYear() {
      if (!state.enabled || !state.timeZone) return nativeGetFullYear.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCFullYear() : NaN;
    });

    patchDateProtoMethod('getYear', function getYear() {
      if (!state.enabled || !state.timeZone) return nativeGetYear.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCFullYear() - 1900 : NaN;
    });

    patchDateProtoMethod('getMonth', function getMonth() {
      if (!state.enabled || !state.timeZone) return nativeGetMonth.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCMonth() : NaN;
    });

    patchDateProtoMethod('getDate', function getDate() {
      if (!state.enabled || !state.timeZone) return nativeGetDate.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCDate() : NaN;
    });

    patchDateProtoMethod('getDay', function getDay() {
      if (!state.enabled || !state.timeZone) return nativeGetDay.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCDay() : NaN;
    });

    patchDateProtoMethod('getHours', function getHours() {
      if (!state.enabled || !state.timeZone) return nativeGetHours.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCHours() : NaN;
    });

    patchDateProtoMethod('getMinutes', function getMinutes() {
      if (!state.enabled || !state.timeZone) return nativeGetMinutes.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCMinutes() : NaN;
    });

    patchDateProtoMethod('getSeconds', function getSeconds() {
      if (!state.enabled || !state.timeZone) return nativeGetSeconds.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCSeconds() : NaN;
    });

    patchDateProtoMethod('getMilliseconds', function getMilliseconds() {
      if (!state.enabled || !state.timeZone) return nativeGetMilliseconds.call(this);
      const info = getShiftedDate(this);
      return info ? info.shifted.getUTCMilliseconds() : NaN;
    });

    patchDateProtoMethod('toString', function toString() {
      if (!state.enabled || !state.timeZone) return nativeToString.call(this);
      const info = getShiftedDate(this);
      if (!info) return 'Invalid Date';
      return `${formatDatePart(info.shifted)} ${formatTimePart(info.ms, info.offset, info.shifted)}`;
    });

    patchDateProtoMethod('toDateString', function toDateString() {
      if (!state.enabled || !state.timeZone) return nativeToDateString.call(this);
      const info = getShiftedDate(this);
      if (!info) return 'Invalid Date';
      return formatDatePart(info.shifted);
    });

    patchDateProtoMethod('toTimeString', function toTimeString() {
      if (!state.enabled || !state.timeZone) return nativeToTimeString.call(this);
      const info = getShiftedDate(this);
      if (!info) return 'Invalid Date';
      return formatTimePart(info.ms, info.offset, info.shifted);
    });

    function mergeLocaleAndTz(locales, options) {
      const effectiveLocales = locales !== undefined
        ? locales
        : (state.spoofLocale && state.locale ? state.locale : undefined);
      const effectiveOptions = options ? Object.assign({}, options) : {};
      if (!effectiveOptions.timeZone && state.timeZone) {
        effectiveOptions.timeZone = state.timeZone;
      }
      return { effectiveLocales, effectiveOptions };
    }

    patchDateProtoMethod('toLocaleString', function toLocaleString(locales, options) {
      if (!state.enabled || !state.timeZone) return nativeToLocaleString.call(this, locales, options);
      const { effectiveLocales, effectiveOptions } = mergeLocaleAndTz(locales, options);
      return nativeToLocaleString.call(this, effectiveLocales, effectiveOptions);
    });

    patchDateProtoMethod('toLocaleDateString', function toLocaleDateString(locales, options) {
      if (!state.enabled || !state.timeZone) return nativeToLocaleDateString.call(this, locales, options);
      const { effectiveLocales, effectiveOptions } = mergeLocaleAndTz(locales, options);
      return nativeToLocaleDateString.call(this, effectiveLocales, effectiveOptions);
    });

    patchDateProtoMethod('toLocaleTimeString', function toLocaleTimeString(locales, options) {
      if (!state.enabled || !state.timeZone) return nativeToLocaleTimeString.call(this, locales, options);
      const { effectiveLocales, effectiveOptions } = mergeLocaleAndTz(locales, options);
      return nativeToLocaleTimeString.call(this, effectiveLocales, effectiveOptions);
    });

    patchDateProtoMethod('setFullYear', function setFullYear(...args) {
      if (!state.enabled || !state.timeZone) return nativeSetFullYear.apply(this, args);
      return applyLocalMutation(this, (s) => s.setUTCFullYear(...args));
    });

    patchDateProtoMethod('setMonth', function setMonth(...args) {
      if (!state.enabled || !state.timeZone) return nativeSetMonth.apply(this, args);
      return applyLocalMutation(this, (s) => s.setUTCMonth(...args));
    });

    patchDateProtoMethod('setDate', function setDate(...args) {
      if (!state.enabled || !state.timeZone) return nativeSetDate.apply(this, args);
      return applyLocalMutation(this, (s) => s.setUTCDate(...args));
    });

    patchDateProtoMethod('setHours', function setHours(...args) {
      if (!state.enabled || !state.timeZone) return nativeSetHours.apply(this, args);
      return applyLocalMutation(this, (s) => s.setUTCHours(...args));
    });

    patchDateProtoMethod('setMinutes', function setMinutes(...args) {
      if (!state.enabled || !state.timeZone) return nativeSetMinutes.apply(this, args);
      return applyLocalMutation(this, (s) => s.setUTCMinutes(...args));
    });

    patchDateProtoMethod('setSeconds', function setSeconds(...args) {
      if (!state.enabled || !state.timeZone) return nativeSetSeconds.apply(this, args);
      return applyLocalMutation(this, (s) => s.setUTCSeconds(...args));
    });

    patchDateProtoMethod('setMilliseconds', function setMilliseconds(...args) {
      if (!state.enabled || !state.timeZone) return nativeSetMilliseconds.apply(this, args);
      return applyLocalMutation(this, (s) => s.setUTCMilliseconds(...args));
    });

    // Patch Date.parse and Date constructor for local datetime strings & multi-arg construction
    const ISO_LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
    const HAS_EXPLICIT_TZ_RE = /(Z|[+-]\d{2}:?\d{2}|GMT|UTC|\b(?!AM\b|PM\b)[A-Z]{2,5}\b\s*$)/i;

    function parseLocalDateInSpoofedTz(input) {
      if (typeof input !== 'string') return null;
      const trimmed = input.trim();
      const m = ISO_LOCAL_RE.exec(trimmed);
      if (m) {
        const year = Number(m[1]);
        const month = Number(m[2]) - 1;
        const day = Number(m[3]);
        const hour = Number(m[4]);
        const minute = Number(m[5]);
        const second = m[6] ? Number(m[6]) : 0;
        const ms = m[7] ? Number(m[7].padEnd(3, '0')) : 0;
        const utcGuess = NativeDate.UTC(year, month, day, hour, minute, second, ms);
        if (!Number.isFinite(utcGuess)) return null;
        const off1 = getOffsetMinutes(utcGuess, state.timeZone);
        const approx = utcGuess + off1 * 60000;
        const off2 = getOffsetMinutes(approx, state.timeZone);
        return utcGuess + off2 * 60000;
      }
      // Handle non-ISO local strings without explicit timezone (e.g. "Jan 15, 2026 09:00:00", "01/15/2026 09:00")
      if (!HAS_EXPLICIT_TZ_RE.test(trimmed) && /\d{1,2}:\d{2}/.test(trimmed)) {
        const nativeMs = nativeDateParse.call(NativeDate, trimmed);
        if (Number.isFinite(nativeMs)) {
          const nativeOff = nativeGetTimezoneOffset.call(new NativeDate(nativeMs));
          const utcAsLocal = nativeMs - nativeOff * 60000;
          const off1 = getOffsetMinutes(utcAsLocal, state.timeZone);
          const approx = utcAsLocal + off1 * 60000;
          const off2 = getOffsetMinutes(approx, state.timeZone);
          return utcAsLocal + off2 * 60000;
        }
      }
      return null;
    }

    const nativeDateParse = NativeDate.parse;
    const patchedDateParse = function parse(dateString) {
      if (state.enabled && state.timeZone && typeof dateString === 'string') {
        const spoofedMs = parseLocalDateInSpoofedTz(dateString);
        if (spoofedMs !== null) return spoofedMs;
      }
      return nativeDateParse.call(NativeDate, dateString);
    };
    maskNative(patchedDateParse, 'parse');
    try {
      Object.defineProperty(NativeDate, 'parse', {
        value: patchedDateParse,
        writable: true,
        configurable: true
      });
    } catch {
      // ignore
    }

    const PatchedDate = new Proxy(NativeDate, {
      apply(target, thisArg, args) {
        if (!state.enabled || !state.timeZone) {
          return Reflect.apply(target, thisArg, args);
        }
        return new NativeDate().toString();
      },
      construct(target, args, newTarget) {
        if (state.enabled && state.timeZone) {
          if (args.length === 1 && typeof args[0] === 'string') {
            const spoofedMs = parseLocalDateInSpoofedTz(args[0]);
            if (spoofedMs !== null) {
              return Reflect.construct(target, [spoofedMs], newTarget === PatchedDate ? target : newTarget);
            }
          } else if (args.length >= 2) {
            const [y, m, d = 1, h = 0, min = 0, s = 0, ms = 0] = args;
            const fullYear = (typeof y === 'number' && y >= 0 && y <= 99) ? 1900 + y : y;
            const utcGuess = NativeDate.UTC(fullYear, m, d, h, min, s, ms);
            if (Number.isFinite(utcGuess)) {
              const off1 = getOffsetMinutes(utcGuess, state.timeZone);
              const approx = utcGuess + off1 * 60000;
              const off2 = getOffsetMinutes(approx, state.timeZone);
              const finalMs = utcGuess + off2 * 60000;
              return Reflect.construct(target, [finalMs], newTarget === PatchedDate ? target : newTarget);
            }
          }
        }
        return Reflect.construct(target, args, newTarget === PatchedDate ? target : newTarget);
      }
    });
    maskNative(PatchedDate, 'Date');
    try {
      Object.defineProperty(win, 'Date', {
        value: PatchedDate,
        writable: true,
        configurable: true
      });
      Object.defineProperty(NativeDateProto, 'constructor', {
        value: PatchedDate,
        writable: true,
        configurable: true
      });
    } catch {
      // ignore
    }

    // Patch Intl.DateTimeFormat
    function PatchedDateTimeFormat(locales, options) {
      if (!state.enabled || !state.timeZone) {
        return new NativeDTF(locales, options);
      }
      const { effectiveLocales, effectiveOptions } = mergeLocaleAndTz(locales, options);
      return new NativeDTF(effectiveLocales, effectiveOptions);
    }
    PatchedDateTimeFormat.prototype = NativeDTFProto;
    PatchedDateTimeFormat.supportedLocalesOf = NativeDTF.supportedLocalesOf;
    maskNative(PatchedDateTimeFormat, 'DateTimeFormat');

    try {
      Object.defineProperty(win.Intl, 'DateTimeFormat', {
        value: PatchedDateTimeFormat,
        writable: true,
        configurable: true
      });
    } catch {
      // ignore
    }

    // Also guard resolvedOptions in case an instance was created before state toggled
    const patchedResolvedOptions = function resolvedOptions() {
      const opts = NativeResolvedOptions.call(this);
      if (state.enabled && state.timeZone && !opts.timeZone) {
        opts.timeZone = state.timeZone;
      }
      return opts;
    };
    maskNative(patchedResolvedOptions, 'resolvedOptions');
    try {
      Object.defineProperty(NativeDTFProto, 'resolvedOptions', {
        value: patchedResolvedOptions,
        writable: true,
        configurable: true
      });
    } catch {
      // ignore
    }

    // Patch Intl.NumberFormat, Collator, PluralRules, RelativeTimeFormat, and ListFormat for locale consistency
    for (const ctorName of ['NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat']) {
      const NativeIntlCtor = win.Intl[ctorName];
      if (typeof NativeIntlCtor !== 'function') continue;
      const WrappedIntlCtor = new Proxy(NativeIntlCtor, {
        apply(target, thisArg, args) {
          const [locales, options] = args;
          const effectiveLocales = locales !== undefined
            ? locales
            : (state.enabled && state.spoofLocale && state.locale ? state.locale : undefined);
          return Reflect.apply(target, thisArg, options !== undefined ? [effectiveLocales, options] : [effectiveLocales]);
        },
        construct(target, args, newTarget) {
          const [locales, options] = args;
          const effectiveLocales = locales !== undefined
            ? locales
            : (state.enabled && state.spoofLocale && state.locale ? state.locale : undefined);
          return Reflect.construct(
            target,
            options !== undefined ? [effectiveLocales, options] : [effectiveLocales],
            newTarget === WrappedIntlCtor ? target : newTarget
          );
        }
      });
      maskNative(WrappedIntlCtor, ctorName);
      try {
        Object.defineProperty(win.Intl, ctorName, {
          value: WrappedIntlCtor,
          writable: true,
          configurable: true
        });
      } catch {
        // ignore
      }
    }

    // Patch navigator.language & navigator.languages (when spoofLocale is active)
    if (win.navigator && win.Navigator && win.Navigator.prototype) {
      const navProto = win.Navigator.prototype;
      const origLangDesc = Object.getOwnPropertyDescriptor(navProto, 'language');
      const origLangsDesc = Object.getOwnPropertyDescriptor(navProto, 'languages');

      if (origLangDesc && origLangDesc.get) {
        const langGetter = function language() {
          if (state.enabled && state.spoofLocale && state.locale) {
            return state.locale;
          }
          return origLangDesc.get.call(this);
        };
        maskNative(langGetter, 'get language');
        try {
          Object.defineProperty(navProto, 'language', {
            get: langGetter,
            configurable: true,
            enumerable: true
          });
        } catch {
          // ignore
        }
      }

      if (origLangsDesc && origLangsDesc.get) {
        const langsGetter = function languages() {
          if (state.enabled && state.spoofLocale && state.locale) {
            const base = state.locale.split('-')[0];
            return Object.freeze(base !== state.locale ? [state.locale, base] : [state.locale]);
          }
          return origLangsDesc.get.call(this);
        };
        maskNative(langsGetter, 'get languages');
        try {
          Object.defineProperty(navProto, 'languages', {
            get: langsGetter,
            configurable: true,
            enumerable: true
          });
        } catch {
          // ignore
        }
      }
    }

    // Patch HTMLIFrameElement.prototype.contentWindow to propagate into about:blank / srcdoc iframes
    if (win.HTMLIFrameElement && win.HTMLIFrameElement.prototype) {
      const cwDesc = Object.getOwnPropertyDescriptor(win.HTMLIFrameElement.prototype, 'contentWindow');
      if (cwDesc && cwDesc.get) {
        const cwGetter = function contentWindow() {
          const childWin = cwDesc.get.call(this);
          if (childWin && state.enabled) {
            try {
              if (!childWin[CONTROLLER_SYM]) {
                installMeridianSpoof(childWin, state);
              } else {
                childWin[CONTROLLER_SYM].update(state);
              }
            } catch {
              // cross-origin iframe, handled by all_frames injection
            }
          }
          return childWin;
        };
        maskNative(cwGetter, 'get contentWindow');
        try {
          Object.defineProperty(win.HTMLIFrameElement.prototype, 'contentWindow', {
            get: cwGetter,
            configurable: true,
            enumerable: true
          });
        } catch {
          // ignore
        }
      }
    }

    // Patch classic Worker constructor to inject timezone spoof into same-origin / blob Workers
    if (typeof NativeWorker === 'function' && typeof win.Blob === 'function' && win.URL && typeof win.URL.createObjectURL === 'function') {
      const workerBootstrap = (cfg) => `
        (function(){
          const tz = ${JSON.stringify(cfg.timeZone)};
          const locale = ${JSON.stringify(cfg.locale)};
          const spoofLocale = ${JSON.stringify(!!cfg.spoofLocale)};
          const NativeDate = Date;
          const NativeDTF = Intl.DateTimeFormat;
          const partsFmt = new NativeDTF('en-US', {
            timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
          });
          function getOffset(ms) {
            const parts = partsFmt.formatToParts(new NativeDate(ms));
            let y=0,mo=1,d=1,h=0,mi=0,s=0;
            for (const p of parts) {
              if (p.type==='year') y=+p.value;
              else if (p.type==='month') mo=+p.value;
              else if (p.type==='day') d=+p.value;
              else if (p.type==='hour') h=+p.value%24;
              else if (p.type==='minute') mi=+p.value;
              else if (p.type==='second') s=+p.value;
            }
            const asUtc = NativeDate.UTC(y, mo-1, d, h, mi, s);
            return Math.round((Math.floor(ms/1000)*1000 - asUtc)/60000);
          }
          Date.prototype.getTimezoneOffset = function getTimezoneOffset() {
            return getOffset(this.getTime());
          };
          const WrappedDTF = function DateTimeFormat(l, o) {
            const opts = o ? Object.assign({}, o) : {};
            if (!opts.timeZone) opts.timeZone = tz;
            const loc = l !== undefined ? l : (spoofLocale && locale ? locale : undefined);
            return new NativeDTF(loc, opts);
          };
          WrappedDTF.prototype = NativeDTF.prototype;
          WrappedDTF.supportedLocalesOf = NativeDTF.supportedLocalesOf;
          Intl.DateTimeFormat = WrappedDTF;
        })();
      `;

      const PatchedWorker = function Worker(scriptURL, options) {
        if (state.enabled && state.timeZone) {
          try {
            const resolvedUrl = new win.URL(String(scriptURL), win.location.href).href;
            const isModule = Boolean(options && options.type === 'module');
            const loaderLine = isModule
              ? `import ${JSON.stringify(resolvedUrl)};`
              : `importScripts(${JSON.stringify(resolvedUrl)});`;
            const shim = `${workerBootstrap(state)}\n${loaderLine}`;
            const blob = new win.Blob([shim], { type: 'application/javascript' });
            const blobUrl = win.URL.createObjectURL(blob);
            return new NativeWorker(blobUrl, options);
          } catch {
            // fallback to native if CSP blocks blob: workers
          }
        }
        return new NativeWorker(scriptURL, options);
      };
      PatchedWorker.prototype = NativeWorker.prototype;
      maskNative(PatchedWorker, 'Worker');
      try {
        Object.defineProperty(win, 'Worker', {
          value: PatchedWorker,
          writable: true,
          configurable: true
        });
      } catch {
        // ignore
      }
    }

    // Patch navigator.geolocation (when spoofGeo is enabled)
    if (win.navigator && win.navigator.geolocation) {
      const geo = win.navigator.geolocation;
      const geoProto = Object.getPrototypeOf(geo) || geo;
      const nativeGetPos = geoProto.getCurrentPosition;
      const nativeWatchPos = geoProto.watchPosition;

      function buildSpoofedPosition(coords) {
        const jitterLat = (Math.random() - 0.5) * 0.002;
        const jitterLon = (Math.random() - 0.5) * 0.002;
        return {
          coords: {
            latitude: Number((coords.latitude + jitterLat).toFixed(6)),
            longitude: Number((coords.longitude + jitterLon).toFixed(6)),
            altitude: null,
            accuracy: coords.accuracy || 35,
            altitudeAccuracy: null,
            heading: null,
            speed: null
          },
          timestamp: NativeDate.now()
        };
      }

      if (typeof nativeGetPos === 'function') {
        const patchedGetCurrentPosition = function getCurrentPosition(success, error, options) {
          if (state.enabled && state.spoofGeo && state.coords && typeof success === 'function') {
            const pos = buildSpoofedPosition(state.coords);
            win.setTimeout(() => success(pos), 15);
            return;
          }
          return nativeGetPos.call(this, success, error, options);
        };
        maskNative(patchedGetCurrentPosition, 'getCurrentPosition');
        try {
          Object.defineProperty(geoProto, 'getCurrentPosition', {
            value: patchedGetCurrentPosition,
            writable: true,
            configurable: true
          });
        } catch {
          // ignore
        }
      }

      if (typeof nativeWatchPos === 'function') {
        const patchedWatchPosition = function watchPosition(success, error, options) {
          if (state.enabled && state.spoofGeo && state.coords && typeof success === 'function') {
            const pos = buildSpoofedPosition(state.coords);
            const id = win.setTimeout(() => success(pos), 20);
            return id;
          }
          return nativeWatchPos.call(this, success, error, options);
        };
        maskNative(patchedWatchPosition, 'watchPosition');
        try {
          Object.defineProperty(geoProto, 'watchPosition', {
            value: patchedWatchPosition,
            writable: true,
            configurable: true
          });
        } catch {
          // ignore
        }
      }
    }

    // Future-proof Temporal.Now.timeZoneId() hook
    if (win.Temporal && win.Temporal.Now && typeof win.Temporal.Now.timeZoneId === 'function') {
      const nativeTemporalTz = win.Temporal.Now.timeZoneId;
      const patchedTemporalTz = function timeZoneId() {
        if (state.enabled && state.timeZone) return state.timeZone;
        return nativeTemporalTz.call(this);
      };
      maskNative(patchedTemporalTz, 'timeZoneId');
      try {
        Object.defineProperty(win.Temporal.Now, 'timeZoneId', {
          value: patchedTemporalTz,
          writable: true,
          configurable: true
        });
      } catch {
        // ignore
      }
    }

    const controller = {
      update(nextConfig) {
        if (!nextConfig || !nextConfig.enabled || !nextConfig.timeZone) {
          state = {
            enabled: false,
            timeZone: null,
            locale: null,
            spoofLocale: false,
            spoofGeo: false,
            coords: null
          };
          return;
        }
        // Validate timeZone using NativeDTF before applying
        try {
          new NativeDTF('en-US', { timeZone: nextConfig.timeZone });
          state = {
            enabled: true,
            timeZone: nextConfig.timeZone,
            locale: nextConfig.locale || null,
            spoofLocale: Boolean(nextConfig.spoofLocale),
            spoofGeo: Boolean(nextConfig.spoofGeo),
            coords: nextConfig.coords || null
          };
        } catch {
          // invalid timezone ignored
        }
      },
      getState() {
        return Object.assign({}, state);
      }
    };

    Object.defineProperty(win, CONTROLLER_SYM, {
      value: controller,
      enumerable: false,
      configurable: false,
      writable: false
    });

    if (initialConfig) {
      controller.update(initialConfig);
    }

    if (win.document && typeof win.document.addEventListener === 'function') {
      win.document.addEventListener(EVENT_NAME, (evt) => {
        if (evt && evt.detail) {
          controller.update(evt.detail);
        }
      });
    }

    return controller;
  }

  // Browser MAIN-world auto-install
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    installMeridianSpoof(window);
  }

  // Node / test export support
  if (typeof globalThis !== 'undefined') {
    Object.defineProperty(globalThis, Symbol.for('meridian.installer.v1'), {
      value: installMeridianSpoof,
      enumerable: false,
      configurable: true
    });
  }
})();
