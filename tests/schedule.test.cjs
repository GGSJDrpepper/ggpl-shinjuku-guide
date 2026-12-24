const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

const app = readFileSync(require.resolve("../docs/app.js"), "utf8");
const minute = 60000;
const importedAt = "2026-12-24T13:42:00+09:00";
const tournaments = ["2026-12-24", "2026-12-25", "2026-12-27"].map(date => ({
  category: "tournament", date, title: "Game " + date, importedAt
}));

async function guide(start, protocol = "https:") {
  let now = Date.parse(start + "+09:00");
  const timers = new Map();
  const listeners = {};
  const urls = [];
  const list = {};
  const document = {
    documentElement: {},
    querySelector: selector => selector === "#event-list" ? list : null,
    querySelectorAll: () => [],
    addEventListener: (name, fn) => { listeners[name] = fn; }
  };
  const page = vm.createContext({
    document, window: { location: { protocol }, addEventListener: document.addEventListener },
    AbortController,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    async fetch(url) {
      urls.push(url);
      return { ok: !page.offline, json: async () => structuredClone(page.data || tournaments) };
    }
  });
  await vm.runInContext(app, page);
  async function tick(ms) {
    now += ms;
    for (const [fn, deadline] of timers) {
      if (now >= deadline) {
        timers.delete(fn);
        await fn();
      }
    }
  }
  function next() {
    listeners.click({ target: { closest: selector =>
      selector === "[data-date-step]" ? { dataset: { dateStep: "1" } } : null
    } });
  }
  return { page, list, document, urls, tick, next, listeners };
}

test("five-minute refresh preserves the selected date and displays the import time", async () => {
  const { page, list, urls, tick, next } = await guide("2026-12-24T16:00");
  assert.match(urls[0], /^events\.json\?v=/);
  assert.match(list.innerHTML, /13:42 JST/);
  next();
  page.data = tournaments.map(item => ({ ...item, title: item.title + " updated" }));
  await tick(5 * minute - 1);
  assert.equal(urls.length, 1);
  await tick(1);
  assert.equal(urls.length, 2);
  assert.match(list.innerHTML, /Game 2026-12-25 updated/);
  for (const lang of vm.runInContext("Object.keys(locales)", page)) {
    page.applyLanguage(lang);
    assert.match(list.innerHTML, /<time datetime="2026-12-24T04:42:00.000Z">[^<]*13[.:]42[^<]*JST<\/time>/);
    assert.ok(list.innerHTML.includes(page.t("eventsUpdated")));
  }
});

test("JST midnight switches to today, even during an outage", async () => {
  const { page, list, tick, next, urls } = await guide("2026-12-24T23:59");
  next();
  next();
  assert.match(list.innerHTML, /Game 2026-12-27/);
  page.offline = true;
  await tick(minute);
  assert.equal(urls.length, 2);
  assert.match(list.innerHTML, /Game 2026-12-25/);
  assert.match(list.innerHTML, /13:42 JST/);
  assert.match(list.innerHTML, /event-update-error/);
  page.offline = false;
  await tick(5 * minute);
  assert.doesNotMatch(list.innerHTML, /event-update-error/);
});

test("wake events coalesce, file previews use Pages, days off don't show future games", async () => {
  const { document, list, urls, tick, listeners, next } = await guide("2026-12-25T18:00", "file:");
  assert.match(urls[0], /^https:\/\/ggsjdrpepper\.github\.io\/ggpl-shinjuku-guide\/events\.json/);
  document.hidden = true;
  listeners.visibilitychange();
  await tick(12 * 60 * minute);
  assert.equal(urls.length, 1);
  document.hidden = false;
  listeners.visibilitychange();
  listeners.pageshow({ persisted: true });
  listeners.focus();
  await tick(100);
  assert.equal(urls.length, 2);
  assert.match(list.innerHTML, /Dec 26/);
  assert.doesNotMatch(list.innerHTML, /Game 2026-/);
  next();
  assert.match(list.innerHTML, /Game 2026-12-27/);
});

test("JG Free nominations and the guide use the selected language, not JOPT tickets", async () => {
  const { page, list, tick } = await guide("2026-12-24T18:00");
  page.data = [{
    ...tournaments[0],
    prize: "JG Free",
    prizeDetails: [{ rank: "1", items: { en: ["JG Free 20権利推薦"] } }]
  }];
  await tick(5 * minute);
  const langs = vm.runInContext("Object.keys(locales)", page);
  assert.equal(langs.length, 15);
  for (const lang of langs) {
    page.applyLanguage(lang);
    assert.equal(list.innerHTML.match(/aria-controls="jg-guide"/g).length, 2);
    assert.match(list.innerHTML, /JG Free · [^<]*20/);
    assert.doesNotMatch(list.innerHTML, />[^<]*\bprize\b|プライズ/i);
    if (lang !== "ja") assert.doesNotMatch(list.innerHTML, /権利/);
    for (const key of ["jgTitle", "jgIntro", "jgDownload", "jgLine", "jgRegister", "jgApplyText", "jgCheckText", "jgPlayText", "jgExample", "jgClose"]) {
      assert.ok(page.t(key) && page.t(key) !== key);
      if (lang !== "en") assert.notEqual(page.t(key), vm.runInContext(`translations.en.${key}`, page));
    }
    assert.doesNotMatch(page.renderEntryRights("JOPT権利 3権利"), /jg-info/);
    assert.equal(page.renderEntryRights("<test>"), "&lt;test&gt;");
  }
});
