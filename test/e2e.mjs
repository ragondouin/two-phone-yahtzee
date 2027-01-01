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
await a.click('text=Start a two-phone game');
await a.waitForSelector('text=Connected.', { timeout: 30000 });
await a.shot('lobby');
const code = (await a.textContent('.code')).trim();
await b.goto(`${url}#${code}`);
await b.fill('#name', 'Bo');
await b.click('text=Join game');
await b.waitForSelector('.game', { timeout: 30000 });
await a.waitForSelector('.game');

const roll = async (p) => {
  const before = await p.textContent('.buttons .big');
  await p.click('.buttons .big >> nth=0');
  await p.waitForFunction((t) => document.querySelector('.buttons .big').textContent !== t && document.querySelector('.cat.can'), before);
};
const turn = async (p, other, n) => {
  await p.waitForSelector('.tray[data-side=you]', { timeout: 20000 });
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
for (let n = 0; n < 13; n++) { await turn(a, b, n); await turn(b, a, n); }
for (const p of [a, b]) await p.waitForSelector('text=Rematch', { timeout: 20000 });
await a.shot('over');
const totals = (p) => p.$$eval('.player strong', (e) => e.map((x) => x.textContent));
const [ta, tb] = [await totals(a), await totals(b)];
assert.deepEqual(ta, [...tb].reverse(), 'phones disagree on the score');
assert.equal(await a.evaluate(() => JSON.parse(localStorage['yz.best'])), Number(ta[0]));
await a.click('button:has-text("Rematch")');
await b.waitForSelector('text=wants a rematch');
await b.click('button:has-text("Rematch")');
await turn(b, a, 0); // the guest starts the second game
await a.waitForSelector('text=Your turn');
await a.goto(`${url}#past`);
await a.click('.row');
await a.waitForSelector('.turns li');
assert.equal(await a.locator('.turns li').count(), 26);
await a.shot('past');
const c = await phone('Cy');
await c.goto(`${url}#${code}`);
await c.fill('#name', 'Cy');
await c.click('text=Join game');
await c.waitForSelector('text=already has two players', { timeout: 30000 });
assert.deepEqual(errors, []);
console.log(`ok: full game ${ta.join(' to ')}, rematch, past game, third player turned away`);
await browser.close();
