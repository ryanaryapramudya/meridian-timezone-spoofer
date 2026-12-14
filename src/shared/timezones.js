export const PRESETS = [
  {
    id: 'us-ny',
    code: 'NY',
    label: 'New York',
    region: 'US East',
    timeZone: 'America/New_York',
    locale: 'en-US',
    acceptLanguage: 'en-US,en;q=0.9',
    coords: { latitude: 40.7128, longitude: -74.006, accuracy: 35 }
  },
  {
    id: 'us-la',
    code: 'LA',
    label: 'Los Angeles',
    region: 'US West',
    timeZone: 'America/Los_Angeles',
    locale: 'en-US',
    acceptLanguage: 'en-US,en;q=0.9',
    coords: { latitude: 34.0522, longitude: -118.2437, accuracy: 35 }
  },
  {
    id: 'us-chi',
    code: 'CHI',
    label: 'Chicago',
    region: 'US Central',
    timeZone: 'America/Chicago',
    locale: 'en-US',
    acceptLanguage: 'en-US,en;q=0.9',
    coords: { latitude: 41.8781, longitude: -87.6298, accuracy: 35 }
  },
  {
    id: 'uk-lon',
    code: 'LON',
    label: 'London',
    region: 'United Kingdom',
    timeZone: 'Europe/London',
    locale: 'en-GB',
    acceptLanguage: 'en-GB,en;q=0.9',
    coords: { latitude: 51.5074, longitude: -0.1278, accuracy: 35 }
  },
  {
    id: 'sg-sin',
    code: 'SG',
    label: 'Singapore',
    region: 'Southeast Asia',
    timeZone: 'Asia/Singapore',
    locale: 'en-SG',
    acceptLanguage: 'en-SG,en;q=0.9',
    coords: { latitude: 1.3521, longitude: 103.8198, accuracy: 35 }
  },
  {
    id: 'jp-tyo',
    code: 'TYO',
    label: 'Tokyo',
    region: 'Japan',
    timeZone: 'Asia/Tokyo',
    locale: 'ja-JP',
    acceptLanguage: 'ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7',
    coords: { latitude: 35.6762, longitude: 139.6503, accuracy: 35 }
  },
  {
    id: 'de-ber',
    code: 'BER',
    label: 'Berlin',
    region: 'Central Europe',
    timeZone: 'Europe/Berlin',
    locale: 'de-DE',
    acceptLanguage: 'de-DE,de;q=0.9,en;q=0.8',
    coords: { latitude: 52.52, longitude: 13.405, accuracy: 35 }
  },
  {
    id: 'au-syd',
    code: 'SYD',
    label: 'Sydney',
    region: 'Australia',
    timeZone: 'Australia/Sydney',
    locale: 'en-AU',
    acceptLanguage: 'en-AU,en;q=0.9',
    coords: { latitude: -33.8688, longitude: 151.2093, accuracy: 35 }
  }
];

export const GOOGLE_AI_US_BUNDLE = [
  'aistudio.google.com',
  'gemini.google.com',
  'labs.google'
];

const LOCALE_BY_PREFIX = {
  'America/New_York': 'en-US',
  'America/Los_Angeles': 'en-US',
  'America/Chicago': 'en-US',
  'America/Denver': 'en-US',
  'America/Phoenix': 'en-US',
  'America/Anchorage': 'en-US',
  'Pacific/Honolulu': 'en-US',
  'America/Toronto': 'en-CA',
  'America/Vancouver': 'en-CA',
  'America/Sao_Paulo': 'pt-BR',
  'America/Mexico_City': 'es-MX',
  'Europe/London': 'en-GB',
  'Europe/Paris': 'fr-FR',
  'Europe/Berlin': 'de-DE',
  'Europe/Amsterdam': 'nl-NL',
  'Europe/Madrid': 'es-ES',
  'Europe/Rome': 'it-IT',
  'Europe/Zurich': 'de-CH',
  'Asia/Tokyo': 'ja-JP',
  'Asia/Seoul': 'ko-KR',
  'Asia/Singapore': 'en-SG',
  'Asia/Jakarta': 'id-ID',
  'Asia/Makassar': 'id-ID',
  'Asia/Jayapura': 'id-ID',
  'Asia/Shanghai': 'zh-CN',
  'Asia/Hong_Kong': 'zh-HK',
  'Asia/Taipei': 'zh-TW',
  'Asia/Kolkata': 'en-IN',
  'Asia/Dubai': 'en-AE',
  'Australia/Sydney': 'en-AU',
  'Australia/Melbourne': 'en-AU',
  'Pacific/Auckland': 'en-NZ'
};

const COORDS_BY_TZ = {
  'America/New_York': { latitude: 40.7128, longitude: -74.006, accuracy: 35 },
  'America/Los_Angeles': { latitude: 34.0522, longitude: -118.2437, accuracy: 35 },
  'America/Chicago': { latitude: 41.8781, longitude: -87.6298, accuracy: 35 },
  'America/Denver': { latitude: 39.7392, longitude: -104.9903, accuracy: 35 },
  'America/Phoenix': { latitude: 33.4484, longitude: -112.074, accuracy: 35 },
  'America/Toronto': { latitude: 43.6532, longitude: -79.3832, accuracy: 35 },
  'Europe/London': { latitude: 51.5074, longitude: -0.1278, accuracy: 35 },
  'Europe/Paris': { latitude: 48.8566, longitude: 2.3522, accuracy: 35 },
  'Europe/Berlin': { latitude: 52.52, longitude: 13.405, accuracy: 35 },
  'Europe/Amsterdam': { latitude: 52.3676, longitude: 4.9041, accuracy: 35 },
  'Asia/Singapore': { latitude: 1.3521, longitude: 103.8198, accuracy: 35 },
  'Asia/Tokyo': { latitude: 35.6762, longitude: 139.6503, accuracy: 35 },
  'Asia/Seoul': { latitude: 37.5665, longitude: 126.978, accuracy: 35 },
  'Asia/Jakarta': { latitude: -6.2088, longitude: 106.8456, accuracy: 35 },
  'Australia/Sydney': { latitude: -33.8688, longitude: 151.2093, accuracy: 35 }
};

export function inferLocaleForTimeZone(timeZone) {
  if (!timeZone) return 'en-US';
  if (LOCALE_BY_PREFIX[timeZone]) return LOCALE_BY_PREFIX[timeZone];
  if (timeZone.startsWith('America/')) return 'en-US';
  if (timeZone.startsWith('Europe/')) return 'en-GB';
  if (timeZone.startsWith('Australia/')) return 'en-AU';
  return 'en-US';
}

export function inferCoordsForTimeZone(timeZone) {
  if (!timeZone) return null;
  if (COORDS_BY_TZ[timeZone]) return { ...COORDS_BY_TZ[timeZone] };
  if (timeZone.startsWith('America/')) return { ...COORDS_BY_TZ['America/New_York'] };
  if (timeZone.startsWith('Europe/')) return { ...COORDS_BY_TZ['Europe/London'] };
  if (timeZone.startsWith('Asia/')) return { ...COORDS_BY_TZ['Asia/Singapore'] };
  if (timeZone.startsWith('Australia/')) return { ...COORDS_BY_TZ['Australia/Sydney'] };
  return null;
}

export function buildAcceptLanguage(locale) {
  if (!locale) return 'en-US,en;q=0.9';
  const base = locale.split('-')[0];
  if (base === 'en') {
    return `${locale},en;q=0.9`;
  }
  return `${locale},${base};q=0.9,en-US;q=0.8,en;q=0.7`;
}

export function getShortBadgeCode(timeZone) {
  if (!timeZone) return '';
  const preset = PRESETS.find((p) => p.timeZone === timeZone);
  if (preset) return preset.code;
  const parts = timeZone.split('/');
  const city = (parts[parts.length - 1] || timeZone).replace(/[^A-Za-z]/g, '');
  return city.slice(0, 3).toUpperCase() || 'TZ';
}

export function getUtcOffsetLabel(timeZone, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset'
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === 'timeZoneName');
    return tzPart ? tzPart.value.replace('GMT', 'UTC') : 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getAllTimeZones() {
  if (typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function') {
    try {
      return Intl.supportedValuesOf('timeZone');
    } catch {
      // fallback below
    }
  }
  return PRESETS.map((p) => p.timeZone);
}

export function extractHostname(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function matchDomainRule(hostname, domainRules) {
  if (!hostname || !domainRules) return null;
  if (domainRules[hostname]) {
    return { pattern: hostname, rule: domainRules[hostname] };
  }
  const entries = Object.entries(domainRules);
  let bestMatch = null;
  for (const [pattern, rule] of entries) {
    const normalized = pattern.trim().toLowerCase();
    if (!normalized) continue;
    if (normalized.startsWith('*.')) {
      const suffix = normalized.slice(2);
      if (hostname === suffix || hostname.endsWith('.' + suffix)) {
        if (!bestMatch || normalized.length > bestMatch.pattern.length) {
          bestMatch = { pattern, rule };
        }
      }
    } else if (hostname === normalized || hostname.endsWith('.' + normalized)) {
      if (!bestMatch || normalized.length > bestMatch.pattern.length) {
        bestMatch = { pattern, rule };
      }
    }
  }
  return bestMatch;
}
