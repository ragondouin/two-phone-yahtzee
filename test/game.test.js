import test from 'node:test';
import assert from 'node:assert/strict';
import { CATS, legal, score, sheet } from '../js/rules.js';
import * as G from '../js/game.js';
import { cleanCode, deriveRoom, newCode, seal, unseal } from '../js/net.js';

const turn = (cat, ...dice) => ({ cat, rolls: [{ dice, kept: [false, false, false, false, false] }] });

test('box scores', () => {
  const s = (cat, ...d) => score({}, d, cat);
  assert.equal(s('threes', 3, 3, 1, 3, 6), 9);
  assert.equal(s('three', 2, 2, 2, 5, 6), 17);
  assert.equal(s('three', 2, 2, 3, 5, 6), 0);
  assert.equal(s('four', 2, 2, 2, 2, 6), 14);
  assert.equal(s('full', 2, 2, 3, 3, 3), 25);
  assert.equal(s('full', 2, 2, 3, 3, 4), 0);
  assert.equal(s('full', 4, 4, 4, 4, 4), 0);
  assert.equal(s('small', 3, 4, 5, 6, 3), 30);
  assert.equal(s('small', 1, 2, 3, 5, 6), 0);
  assert.equal(s('large', 2, 3, 4, 5, 6), 40);
  assert.equal(s('large', 1, 2, 3, 4, 6), 0);
  assert.equal(s('yahtzee', 6, 6, 6, 6, 6), 50);
  assert.equal(s('chance', 1, 2, 3, 4, 6), 16);
});

test('upper bonus at 63', () => {
  const t = [1, 2, 3, 4, 5, 6].map((n, i) => turn(CATS[i], n, n, n, n === 1 ? 2 : 1, n === 1 ? 3 : 1));
  // ones: 3, others 3 each => 63
  const s = sheet(t);
  assert.equal(s.upper, 63);
  assert.equal(s.bonus, 35);
  assert.equal(sheet(t.slice(1)).bonus, 0);
});

test('extra Yahtzee: +100, matching box first, then lower boxes as joker', () => {
  const first = [turn('yahtzee', 4, 4, 4, 4, 4)];
  assert.deepEqual(legal(sheet(first).cells, [4, 4, 4, 4, 4]), ['fours']);
  const second = [...first, turn('fours', 4, 4, 4, 4, 4)];
  assert.equal(sheet(second).total, 50 + 20 + 100);
  const open = legal(sheet(second).cells, [4, 4, 4, 4, 4]);
  assert.ok(open.includes('large') && !open.includes('ones'));
  assert.equal(sheet([...second, turn('large', 4, 4, 4, 4, 4)]).total, 50 + 20 + 40 + 200);
});

test('no bonus after a zero in Yahtzee, joker still applies', () => {
  const t = [turn('yahtzee', 1, 2, 3, 4, 6), turn('fives', 5, 5, 5, 5, 5), turn('full', 5, 5, 5, 5, 5)];
  assert.equal(sheet(t).total, 0 + 25 + 25);
});

test('perfect game is 1575', () => {
  const five = (n) => [n, n, n, n, n];
  const t = [turn('yahtzee', ...five(1)), ...[1, 2, 3, 4, 5, 6].map((n) => turn(CATS[n - 1], ...five(n))),
    ...['three', 'four', 'full', 'small', 'large', 'chance'].map((c) => turn(c, ...five(6)))];
  assert.equal(sheet(t).total, 1575);
});

test('held dice stay, three rolls at most', () => {
  let me = G.newSide('a', 'A', 's');
  me = G.roll(me, () => 2);
  me = G.toggleHold(me, 0);
  me = G.roll(me, () => 5);
  assert.deepEqual(me.cur.rolls[1].dice, [2, 5, 5, 5, 5]);
  me = G.roll(me, () => 6);
  assert.equal(G.roll(me), me);
  assert.equal(G.place(me, 'nope'), me);
});

/** Two phones over a lossy, reordering, duplicating link, for two rounds. */
test('two phones agree despite lost, late and repeated messages', () => {
  for (let run = 0; run < 30; run++) {
    const p = { h: { me: G.newSide('H', 'Ann', 'h', 'G'), opp: null }, g: { me: { ...G.newSide('G', 'Bo', 'g', 'H'), epoch: run * 1e12, born: 7 }, opp: null } };
    const wire = [];
    const send = (r) => wire.push([r === 'h' ? 'g' : 'h', structuredClone(p[r].me)]);
    let steps = 0;
    let wiped = run % 3 > 0;
    while (!(p.h.me.round === 2 && G.agreed(p.h.me, p.h.opp) && G.agreed(p.g.me, p.g.opp) && G.phase(p.h.me, p.h.opp) === 'over' && G.phase(p.g.me, p.g.opp) === 'over')) {
      assert.ok(++steps < 20000, 'stuck');
      if (!wiped && p.g.me.turns.length === 4) { // the guest removes the game and comes back, with a slow clock
        wiped = true;
        p.g = { me: { ...G.newSide('G', 'Bo', 'g', 'H'), epoch: 5, born: 8 }, opp: null };
      }
      for (const r of ['h', 'g']) {
        const s = p[r];
        if (Math.random() < 0.3) send(r); // heartbeat
        const ph = G.agreed(s.me, s.opp) ? G.phase(s.me, s.opp) : 'waiting';
        const before = s.me;
        if (ph === 'mine') {
          if (!s.me.cur.rolls.length) s.me = G.roll(s.me);
          else s.me = G.place(s.me, legal(sheet(s.me.turns).cells, s.me.cur.rolls.at(-1).dice)[0]);
        } else if (ph === 'over' && s.me.round === 1) s.me = G.nextRound(s.me);
        if (before !== s.me) send(r);
      }
      if (G.agreed(p.h.me, p.h.opp) && G.agreed(p.g.me, p.g.opp)) assert.ok(!(G.phase(p.h.me, p.h.opp) === 'mine' && G.phase(p.g.me, p.g.opp) === 'mine'), 'both active');
      while (wire.length && Math.random() < 0.7) {
        const [to, msg] = wire.splice(Math.floor(Math.random() * wire.length), 1)[0];
        if (Math.random() < 0.3) continue;
        const out = G.receive(p[to].me, p[to].opp, msg);
        if (out.me !== p[to].me) { p[to].me = out.me; send(to); }
        p[to].opp = out.opp;
      }
    }
    assert.deepEqual(G.turnsInRound(p.h.opp, 2), p.g.me.turns);
    assert.deepEqual(G.turnsInRound(p.g.opp, 2), p.h.me.turns);
  }
});

test('only the chosen opponent is let in; junk is ignored', () => {
  const ann = G.newSide('H', 'Ann', 'h', 'G');
  const bo = { ...G.newSide('G', 'Bo', 'g', 'H'), epoch: ann.epoch };
  assert.equal(G.receive(ann, null, bo).opp, bo);
  for (const bad of [null, {}, { ...bo, id: 'C' }, { ...bo, opp: 'C' }, { ...bo, name: 5 },
    { ...bo, turns: [turn('ones', 1, 1, 1, 1, 9)] },
    { ...bo, turns: [turn('ones', 1, 1, 1, 1, 1), turn('ones', 1, 1, 1, 1, 1)] }]) {
    assert.equal(G.receive(ann, null, bad).opp, null);
  }
});

test('codes and encryption', async () => {
  const code = newCode();
  assert.equal(cleanCode(` ${code.toLowerCase()} `), code);
  const room = await deriveRoom(code);
  const box = await seal(room.key, { hi: 'é' });
  assert.deepEqual(await unseal(room.key, box), { hi: 'é' });
  await assert.rejects(unseal((await deriveRoom('AAAAAA')).key, box));
});
