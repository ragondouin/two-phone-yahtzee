import test from 'node:test';
import assert from 'node:assert/strict';
import { legal, score, sheet } from '../js/rules.js';
import * as G from '../js/game.js';
import { cleanCode, deriveRoom, newCode, seal, unseal } from '../js/net.js';

const turn = (cat, ...dice) => ({ cat, rolls: [{ dice, kept: [false, false, false, false, false] }] });

test('box scores', () => {
  const is = (cat, dice, points) => assert.equal(score([...dice].map(Number), cat), points, `${cat} ${dice}`);
  is('threes', '33136', 9);
  is('pair', '56566', 12);
  is('pair', '12346', 0);
  is('pairs', '56566', 22);
  is('pairs', '33335', 0); // the pairs must differ
  is('pairs', '33455', 16);
  is('three', '56566', 18);
  is('three', '22356', 0);
  is('four', '22226', 8);
  is('four', '55555', 20);
  is('small', '53421', 15);
  is('small', '23455', 15);
  is('small', '36456', 15);
  is('small', '12356', 0);
  is('small', '11234', 15);
  is('large', '62345', 20);
  is('large', '12345', 20);
  is('large', '12346', 0);
  is('full', '56566', 28);
  is('full', '55566', 27);
  is('full', '55556', 0);
  is('full', '44444', 0);
  is('chance', '12346', 16);
  is('yatzy', '66666', 50);
  is('yatzy', '66665', 0);
});

test('boxes filled before the straights changed keep their points', () => {
  assert.equal(sheet([turn('small', 2, 3, 4, 5, 5), turn('large', 1, 2, 3, 4, 5)]).total, 0);
  const now = (t) => ({ ...t, edition: 2 });
  assert.equal(sheet([now(turn('small', 2, 3, 4, 5, 5)), now(turn('large', 1, 2, 3, 4, 5))]).total, 35);
});

test('bonus of 50 from 63; the best possible game is 374', () => {
  const upper = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'].map((c, i) => turn(c, ...Array(5).fill(i + 1)));
  const t = [...upper, turn('pair', 6, 6, 1, 1, 1), turn('pairs', 6, 6, 5, 5, 1), turn('three', 6, 6, 6, 1, 1), turn('four', 6, 6, 6, 6, 1),
    turn('small', 1, 2, 3, 4, 5), turn('large', 2, 3, 4, 5, 6), turn('full', 6, 6, 6, 5, 5), turn('chance', 6, 6, 6, 6, 6), turn('yatzy', 1, 1, 1, 1, 1)];
  assert.equal(sheet(t).total, 374);
  assert.equal(legal(sheet(t).cells).length, 0);
  const three = [1, 2, 3, 4, 5, 6].map((n, i) => turn(upper[i].cat, n, n, n, n % 6 + 1, n % 6 + 1));
  assert.deepEqual([sheet(three).upper, sheet(three).bonus], [63, 50]);
  assert.equal(sheet(three.slice(1)).bonus, 0);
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
          else s.me = G.place(s.me, legal(sheet(s.me.turns).cells)[0]);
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
