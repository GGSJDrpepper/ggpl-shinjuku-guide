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

async function guide(start, protocol = "https:", device = null) {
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
    document, window: { navigator: device, location: { protocol }, addEventListener: document.addEventListener, scrollTo() {} },
    AbortController, URLSearchParams,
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
  assert.equal(langs.length, 30);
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

test("all language options have complete page, ring game and registration copy", async () => {
  const { page, document } = await guide("2026-12-24T18:00");
  const html = readFileSync(require.resolve("../docs/index.html"), "utf8");
  const options = Array.from(vm.runInContext("languageGroups.flatMap(g => g.items.map(i => i.id))", page)).sort();
  const keys = new Set([...html.matchAll(/data-i18n="(\w+)"/g), ...app.matchAll(/\bt\("(\w+)"\)/g)].map(m => m[1]));
  const { locales, translations, gameIdGuideSteps, ringGameGuideCopy } = vm.runInContext(
    "({ locales, translations, gameIdGuideSteps, ringGameGuideCopy })", page);
  assert.deepEqual(options, Object.keys(locales).sort());
  for (const lang of options) {
    page.applyLanguage(lang);
    assert.equal(document.documentElement.lang, locales[lang]);
    assert.equal(document.documentElement.dir, ["ar", "he", "fa", "ur"].includes(lang) ? "rtl" : "ltr");
    assert.ok(vm.runInContext(`["search", "title", "empty", ...languageGroups.map(g => g.region)].every(k => pickerCopy["${lang}"][k])`, page));
    for (const key of keys) assert.ok(translations[lang][key]?.trim(), lang + ": " + key);
    assert.equal(ringGameGuideCopy[lang].filter(Boolean).length, 7);
    const steps = gameIdGuideSteps[lang];
    assert.equal(steps.length, 20);
    assert.ok(steps[3].body.includes("Entrar / Logar"), lang);
    assert.ok(steps[8].body.includes("090 → 90"), lang);
    for (const [i, step] of steps.entries()) {
      assert.ok(step.title && step.body);
      if (lang !== "en") assert.notEqual(step.body, gameIdGuideSteps.en[i].body, lang + ": " + i);
      if (gameIdGuideSteps.en[i].note) assert.ok(step.note);
      assert.equal(step.flag, gameIdGuideSteps.en[i].flag);
    }
    if (lang !== "en") {
      for (const key of ["eventPrevDay", "eventNextDay", "cashGamePeriodDay", "cashGamePeriodNight", "eventsSource", "eventStartLate"]) {
        assert.notEqual(page.t(key), translations.en[key], lang + ": " + key);
      }
    }
    assert.match(page.t("reviewOffer"), /800/);
    assert.match(page.t("jgCheckText"), /30/);
    assert.match(page.t("jgLink"), /JOPT Games/);
    assert.match(page.t("jgLink"), /Game ID/);
    assert.match(page.t("jgShare"), /JG Club/);
    assert.match(page.t("jgSponsor"), /3[.,\s]000/);
    assert.match(page.t("jgCredit"), /JG Pro/);
    assert.match(page.t("jgExample"), /8.*3.*5/);
    assert.doesNotMatch(page.renderCashGameGuide({}), /undefined|NaN/);
  }
});

test("JG Free screenshots have matching local assets and captions in each language", async () => {
  const { page, document } = await guide("2026-12-24T18:00");
  const flows = { gameid: 5, ticket: 7, contract: 6 };
  const lists = Object.keys(flows).map(flow => ({ dataset: { flow } }));
  document.querySelectorAll = selector => selector === ".jg-screens" ? lists : [];
  const { locales, jgScreenCaptions } = vm.runInContext("({ locales, jgScreenCaptions })", page);
  for (const lang of Object.keys(locales)) {
    page.applyLanguage(lang);
    for (const { dataset: { flow }, innerHTML } of lists) {
      const captions = jgScreenCaptions[lang][flow];
      assert.equal(captions.length, flows[flow]);
      assert.ok(captions.every(text => text.trim()));
      assert.ok(innerHTML.includes(page.escapeHtml(captions[0])));
      const images = [...innerHTML.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]);
      assert.equal(images.length, captions.length);
      for (const [i, path] of images.entries()) {
        assert.equal(path, `assets/jg-free/${flow}-${i + 1}.png`);
        if (lang === "en") assert.ok(require.resolve("../docs/" + path));
      }
    }
    assert.match(jgScreenCaptions[lang].contract[2], /3[.,\s]000.*5[.,\s]000/);
  }
});

test("PokerGuild conditions retain seat deadlines, totals and placement counts", async () => {
  const { page } = await guide("2026-12-24T18:00");
  const offer = { ja: "Friday Classic 4K 【Lv.2終了時までのご着席で1,000円引き】" };
  const satellite = { ja: "【上位7名合計21権利】JOPTバズーカサテライト" };
  for (const lang of vm.runInContext("Object.keys(locales)", page)) {
    page.applyLanguage(lang);
    const discount = page.tournamentTitle(offer);
    const title = page.tournamentTitle(satellite);
    const thousand = (1000).toLocaleString(page.document.documentElement.lang, { numberingSystem: "latn" });
    assert.ok(discount.includes("Friday Classic 4K") && discount.includes("2") && discount.includes(thousand));
    assert.equal(page.displayEntryFee("1,000 JPY"), thousand + " JPY");
    assert.equal(page.displayEntryFee("Free"), "Free");
    assert.ok(page.formatChipAmount({ chips: "1,000" }).includes(thousand));
    assert.ok(title.includes("JOPT") && title.includes("7") && title.includes("21"));
    assert.doesNotMatch(discount + title, /[{}]|undefined/);
    if (lang !== "ja") assert.doesNotMatch(discount + title, /終了時|上位|権利/);
    assert.equal(page.tournamentTitle("Special Event"), "Special Event");
  }
  page.applyLanguage("ru");
  assert.equal(page.entryRightCount("21"), "21 право на участие");
  assert.equal(page.entryRightCount("3"), "3 права на участие");
  assert.equal(page.entryRightCount("11"), "11 прав на участие");
  page.applyLanguage("tr");
  assert.equal(page.entryRightCount("3"), "3 katılım hakkı");
  assert.equal(page.formatChipAmount({ chips: "1,000", upTo: true }), "En fazla 1.000 fiş");
  assert.equal(page.formatPrizeRank("2nd"), "2. sıra");
  page.applyLanguage("en");
  assert.equal(page.formatChipAmount({ chips: "1" }), "1 chip");
  assert.equal(page.entryRightCount("1"), "1 entry right");
});

test("device language preferences, Chinese variants and reception overrides", async () => {
  const { page } = await guide("2026-12-24T18:00");
  for (const [id, tag] of Object.entries(vm.runInContext("locales", page))) {
    assert.equal(page.preferredLanguage(["xx", tag]), id);
  }
  assert.equal(page.preferredLanguage(["zh-Hant"]), "zhTW");
  assert.equal(page.preferredLanguage(["zh-Hant-HK"]), "zhHK");
  assert.equal(page.preferredLanguage(["zh-Hans-HK"]), "zh");
  assert.equal(page.preferredLanguage(["fil-PH"]), "tl");
  assert.equal(page.preferredLanguage(["xx"]), "en");
  const ipad = { platform: "MacIntel", maxTouchPoints: 5 };
  assert.ok(page.isReceptionDevice(ipad, ""));
  assert.ok(page.isReceptionDevice({ userAgent: "iPad" }, ""));
  assert.ok(!page.isReceptionDevice(ipad, "?kiosk=0"));
  assert.ok(!page.isReceptionDevice({ platform: "MacIntel", maxTouchPoints: 0 }, ""));
  assert.ok(page.isReceptionDevice({}, "?kiosk=1"));
});

test("reception resets after inactivity, including after sleep; personal devices do not", async () => {
  const phone = { languages: ["ar-EG"], userAgent: "iPhone" };
  const guest = await guide("2026-12-24T14:00", "https:", phone);
  assert.equal(guest.document.documentElement.lang, "ar-SA");
  guest.page.applyLanguage("pl");
  await guest.tick(4 * minute);
  assert.equal(guest.document.documentElement.lang, "pl-PL");
  const ipad = { ...phone, platform: "MacIntel", maxTouchPoints: 5 };
  const { page, document, listeners, tick, next, list } = await guide("2026-12-24T14:00", "https:", ipad);
  assert.equal(document.documentElement.lang, "en-US");
  page.applyLanguage("he");
  next();
  await tick(2 * minute);
  listeners.pointerdown();
  await tick(2 * minute);
  assert.equal(document.documentElement.lang, "he-IL");
  await tick(minute);
  assert.equal(document.documentElement.lang, "en-US");
  assert.match(list.innerHTML, /Game 2026-12-24/);
  listeners.pointerdown();
  page.applyLanguage("ne");
  document.hidden = true;
  listeners.visibilitychange();
  await tick(4 * minute);
  document.hidden = false;
  listeners.visibilitychange();
  assert.equal(document.documentElement.lang, "en-US");
});
