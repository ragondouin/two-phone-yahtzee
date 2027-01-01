// Plays a full game between two phone-sized browsers, then a rematch turn.
//   node test/e2e.mjs [url] [relay,relay]   SHOTS=dir saves screenshots
import playwright from 'playwright';
import assert from 'node:assert/strict';

const url = process.argv[2] ?? 'http://127.0.0.1:8090/';
const relays = process.argv[3]?.split(',');
const shots = process.env.SHOTS;
const browser = await playwright[process.env.BROWSER ?? 'chromium'].launch();
const errors = [];
const phone = async (name) => {
  const { defaultBrowserType, ...device } = playwright.devices['iPhone 13'];
  const ctx = await browser.newContext(device);
  if (relays) await ctx.addInitScript((r) => { window.YZ_RELAYS = r; }, relays);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` });
  return page;
};
const a = await phone('Ann');
const b = await phone('Bo');
await a.goto(url);
await a.fill('#name', 'Ann');
await a.waitForTimeout(1300);
await a.shot('home');
const codeOf = async (p) => (await p.textContent('.mycode .code')).trim();
const annCode = await codeOf(a);
await b.goto(url);
await b.fill('#name', 'Bo');
const code = await codeOf(b);
await a.fill('#code', annCode);
await a.click('.join button');
await a.waitForSelector('text=your own code');
await a.fill('#code', code.toLowerCase());
await a.click('.join button');
await b.waitForSelector('text=Ann wants to play', { timeout: 30000 });
await b.shot('invite');
await b.click('.invite .big');
await b.waitForSelector('.game', { timeout: 30000 });
await a.waitForSelector('.game');
const [first, second] = annCode < code ? [a, b] : [b, a];

const roll = async (p) => {
  const before = await p.textContent('.buttons .big');
  await p.click('.buttons .big >> nth=0');
  await p.waitForFunction((t) => document.querySelector('.buttons .big').textContent !== t && document.querySelector('.cat.can'), before);
};
const turn = async (p, other, n) => {
  await p.waitForSelector('.tray[data-side=you]', { timeout: 45000 });
  await roll(p);
  if (n === 2) {
    await p.click('.die >> nth=1');
    await p.click('.die >> nth=3');
    const held = await p.getAttribute('.die >> nth=1', 'aria-label');
    await p.waitForTimeout(400);
    await p.shot('turn-you');
    await other.waitForSelector('.die.held');
    await other.waitForTimeout(400);
    await other.shot('turn-they');
    await roll(p);
    assert.equal(await p.getAttribute('.die >> nth=1', 'aria-label'), held, 'held die changed');
    await other.reload(); // phone closed and reopened mid-turn
    await other.waitForSelector('.tray[data-side=they]');
  }
  if (n === 4) { // connection restarted as after a spell in the background
    await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  }
  await p.click('.cat.can >> nth=0');
  await p.click('.buttons .alt');
};
for (let n = 0; n < 15; n++) { await turn(first, second, n); await turn(second, first, n); }
for (const p of [a, b]) await p.waitForSelector('text=Rematch', { timeout: 20000 });
await a.waitForTimeout(900); // totals count up
await a.shot('over');
const totals = (p) => p.$$eval('.player strong', (e) => e.map((x) => x.textContent));
const [ta, tb] = [await totals(a), await totals(b)];
assert.deepEqual(ta, [...tb].reverse(), 'phones disagree on the score');
assert.equal(await a.evaluate(() => JSON.parse(localStorage['yz.yatzy.best'])), Number(ta[0]));
await a.click('button:has-text("Rematch")');
await b.waitForSelector('text=wants a rematch');
await b.click('button:has-text("Rematch")');
await turn(second, first, 0); // the other player starts the second game
await first.waitForSelector('text=Your turn');
await a.goto(`${url}#past`);
await a.click('.row');
await a.waitForSelector('.turns li');
assert.equal(await a.locator('.turns li').count(), 30);
await a.shot('past');
await a.goto(`${url}#`);
assert.equal(await codeOf(a), annCode, 'player code changed');
await a.shot('home2');
// A third phone opens Ann's link: a separate game, Bo's is untouched.
const c = await phone('Cy');
await c.goto(`${url}#${annCode}`);
await c.fill('#name', 'Cy');
await c.click('button[type=submit]');
await a.waitForSelector('text=Cy wants to play', { timeout: 30000 });
await a.click('.invite .big');
await c.waitForSelector('.game', { timeout: 30000 });
assert.match(await a.textContent('.they .who'), /Cy/);
await a.goto(`${url}#code`);
await a.shot('code');
assert.deepEqual(errors, []);
console.log(`ok: full game ${ta.join(' to ')}, rematch, past game, second opponent`);
await browser.close();
