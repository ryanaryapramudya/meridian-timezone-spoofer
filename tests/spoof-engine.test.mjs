import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GOOGLE_AI_US_BUNDLE,
  buildAcceptLanguage,
  extractHostname,
  inferCoordsForTimeZone,
  inferLocaleForTimeZone,
  matchDomainRule
} from '../src/shared/timezones.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const engineSource = fs.readFileSync(path.join(__dirname, '../src/inject/spoof-engine.js'), 'utf8');

function createSandbox() {
  const ctx = vm.createContext({ console });
  vm.runInContext(engineSource, ctx);
  const globalObj = vm.runInContext('globalThis', ctx);
  const install = vm.runInContext('globalThis[Symbol.for("meridian.installer.v1")]', ctx);
  return { ctx, globalObj, install };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('DST-aware offset calculation for America/New_York (EST +300, EDT +240)', () => {
  const { ctx, globalObj, install } = createSandbox();
  install(globalObj, { enabled: true, timeZone: 'America/New_York', locale: 'en-US', spoofLocale: true });

  const winterOffset = vm.runInContext('new Date("2026-01-15T12:00:00Z").getTimezoneOffset()', ctx);
  const summerOffset = vm.runInContext('new Date("2026-07-15T12:00:00Z").getTimezoneOffset()', ctx);
  assert.equal(winterOffset, 300);
  assert.equal(summerOffset, 240);
});

test('Date getters, toString(), and multi-arg constructor match spoofed zone', () => {
  const { ctx, globalObj, install } = createSandbox();
  install(globalObj, { enabled: true, timeZone: 'America/New_York', locale: 'en-US', spoofLocale: true });

  const winterHour = vm.runInContext('new Date("2026-01-15T12:00:00Z").getHours()', ctx);
  const summerHour = vm.runInContext('new Date("2026-07-15T12:00:00Z").getHours()', ctx);
  const str = vm.runInContext('new Date("2026-01-15T12:00:00Z").toString()', ctx);
  assert.equal(winterHour, 7);
  assert.equal(summerHour, 8);
  assert.match(str, /Thu Jan 15 2026 07:00:00 GMT-0500 \(Eastern Standard Time\)/);

  const constructedUtc = vm.runInContext('new Date(2026, 0, 15, 7, 0, 0).toISOString()', ctx);
  assert.equal(constructedUtc, '2026-01-15T12:00:00.000Z');
});

test('Intl.DateTimeFormat().resolvedOptions() reports spoofed timezone and locale', () => {
  const { ctx, globalObj, install } = createSandbox();
  install(globalObj, { enabled: true, timeZone: 'America/Los_Angeles', locale: 'en-US', spoofLocale: true });

  const resolved = vm.runInContext('Intl.DateTimeFormat().resolvedOptions()', ctx);
  assert.equal(resolved.timeZone, 'America/Los_Angeles');
  assert.equal(resolved.locale, 'en-US');
});

test('Function.prototype.toString preserves [native code] signature', () => {
  const { ctx, globalObj, install } = createSandbox();
  install(globalObj, { enabled: true, timeZone: 'America/New_York', locale: 'en-US', spoofLocale: true });

  const fnStr = vm.runInContext('Function.prototype.toString.call(Date.prototype.getTimezoneOffset)', ctx);
  const intlStr = vm.runInContext('Function.prototype.toString.call(Intl.DateTimeFormat)', ctx);
  assert.equal(fnStr, 'function getTimezoneOffset() { [native code] }');
  assert.equal(intlStr, 'function DateTimeFormat() { [native code] }');
});

test('Live config update switches timezone and disables cleanly', () => {
  const { ctx, globalObj, install } = createSandbox();
  const controller = install(globalObj, { enabled: true, timeZone: 'Asia/Tokyo', locale: 'ja-JP', spoofLocale: true });
  assert.equal(vm.runInContext('new Date("2026-01-15T12:00:00Z").getTimezoneOffset()', ctx), -540);

  controller.update({ enabled: true, timeZone: 'Europe/London', locale: 'en-GB', spoofLocale: true });
  assert.equal(vm.runInContext('new Date("2026-01-15T12:00:00Z").getTimezoneOffset()', ctx), 0);
  assert.equal(vm.runInContext('new Date("2026-07-15T12:00:00Z").getTimezoneOffset()', ctx), -60);

  controller.update({ enabled: false });
  assert.equal(controller.getState().enabled, false);
});

test('Domain wildcard matching and locale/Accept-Language helpers', () => {
  const rules = {
    '*.google.com': { enabled: true, timeZone: 'America/New_York' },
    'aistudio.google.com': { enabled: true, timeZone: 'America/Los_Angeles' }
  };
  assert.equal(matchDomainRule('aistudio.google.com', rules).rule.timeZone, 'America/Los_Angeles');
  assert.equal(matchDomainRule('gemini.google.com', rules).rule.timeZone, 'America/New_York');
  assert.equal(matchDomainRule('example.org', rules), null);

  assert.equal(extractHostname('https://aistudio.google.com/prompts'), 'aistudio.google.com');
  assert.equal(extractHostname('chrome://extensions'), null);
  assert.equal(inferLocaleForTimeZone('America/New_York'), 'en-US');
  assert.equal(buildAcceptLanguage('en-US'), 'en-US,en;q=0.9');
  const nyCoords = inferCoordsForTimeZone('America/New_York');
  assert.equal(Math.round(nyCoords.latitude), 41);
  assert.equal(Math.round(nyCoords.longitude), -74);
  assert.ok(GOOGLE_AI_US_BUNDLE.includes('aistudio.google.com'));
  assert.ok(GOOGLE_AI_US_BUNDLE.includes('gemini.google.com'));
});

test('Date.parse and single-string local Date() respect spoofed timezone and DST', () => {
  const { ctx, globalObj, install } = createSandbox();
  install(globalObj, { enabled: true, timeZone: 'America/New_York', locale: 'en-US', spoofLocale: true });

  const winterIso = vm.runInContext('new Date("2026-01-15T09:00:00").toISOString()', ctx);
  const summerIso = vm.runInContext('new Date("2026-07-15T09:00:00").toISOString()', ctx);
  const parsedWinter = vm.runInContext('new Date(Date.parse("2026-01-15T09:00:00")).toISOString()', ctx);
  const nonIsoWinter = vm.runInContext('new Date("Jan 15, 2026 09:00:00").toISOString()', ctx);
  const nonIsoAm = vm.runInContext('new Date("Jan 15, 2026 09:00:00 AM").toISOString()', ctx);
  assert.equal(winterIso, '2026-01-15T14:00:00.000Z');
  assert.equal(summerIso, '2026-07-15T13:00:00.000Z');
  assert.equal(parsedWinter, '2026-01-15T14:00:00.000Z');
  assert.equal(nonIsoWinter, '2026-01-15T14:00:00.000Z');
  assert.equal(nonIsoAm, '2026-01-15T14:00:00.000Z');
  assert.equal(vm.runInContext('new Date().constructor === Date', ctx), true);
  assert.equal(vm.runInContext('new Date() instanceof Date', ctx), true);
  assert.equal(
    vm.runInContext('Function.prototype.toString.call(Date.parse)', ctx),
    'function parse() { [native code] }'
  );
});

test('Intl.NumberFormat, Collator, and PluralRules sync spoofed locale with native toString', () => {
  const { ctx, globalObj, install } = createSandbox();
  install(globalObj, { enabled: true, timeZone: 'America/New_York', locale: 'en-US', spoofLocale: true });

  assert.equal(vm.runInContext('Intl.NumberFormat().resolvedOptions().locale', ctx), 'en-US');
  assert.equal(vm.runInContext('new Intl.Collator().resolvedOptions().locale', ctx), 'en-US');
  assert.ok(vm.runInContext('new Intl.PluralRules().resolvedOptions().locale', ctx).startsWith('en'));
  assert.equal(vm.runInContext('new Intl.RelativeTimeFormat().resolvedOptions().locale', ctx), 'en-US');
  assert.equal(vm.runInContext('new Intl.ListFormat().resolvedOptions().locale', ctx), 'en-US');
  assert.equal(
    vm.runInContext('Function.prototype.toString.call(Intl.NumberFormat)', ctx),
    'function NumberFormat() { [native code] }'
  );
});

console.log(`\nAll ${passed} tests passed.`);
