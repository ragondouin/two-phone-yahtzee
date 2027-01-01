// Scandinavian Yatzy rules. Pure functions, no DOM, no network.

export const UPPER = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
export const LOWER = ['pair', 'pairs', 'three', 'four', 'small', 'large', 'full', 'chance', 'yatzy'];
export const CATS = [...UPPER, ...LOWER];
export const NAMES = {
  ones: 'Ones', twos: 'Twos', threes: 'Threes', fours: 'Fours', fives: 'Fives', sixes: 'Sixes',
  pair: 'One pair', pairs: 'Two pairs', three: '3 of a kind', four: '4 of a kind',
  small: 'Small straight', large: 'Large straight', full: 'Full house', chance: 'Chance', yatzy: 'Yatzy',
};
export const BONUS_AT = 63;
export const BONUS = 50;

// Each turn remembers the scoring it was played under, so a change here never alters
// boxes that are already filled. Turns without a number are from edition 1, where small
// straight was exactly 1-5 and large straight exactly 2-6.
export const EDITION = 2;

const sum = (d) => d.reduce((a, b) => a + b, 0);

/** Boxes that may still be filled. `cells` maps filled box -> score. */
export const legal = (cells) => CATS.filter((c) => cells[c] === undefined);

/** Points the dice give in a box. Only the dice that form the pattern count. */
export function score(dice, cat, edition = EDITION) {
  const upper = UPPER.indexOf(cat);
  if (upper >= 0) return sum(dice.filter((d) => d === upper + 1));
  const count = (v) => dice.filter((d) => d === v).length;
  // Numbers that appear at least n times, highest first.
  const atLeast = (n) => [6, 5, 4, 3, 2, 1].filter((v) => count(v) >= n);
  const faces = [...new Set(dice)].sort().join('');
  const has = (...runs) => runs.some((r) => faces.includes(r));
  switch (cat) {
    case 'pair': return 2 * (atLeast(2)[0] ?? 0);
    case 'pairs': return atLeast(2).length === 2 ? 2 * sum(atLeast(2)) : 0;
    case 'three': return 3 * (atLeast(3)[0] ?? 0);
    case 'four': return 4 * (atLeast(4)[0] ?? 0);
    case 'small': return (edition === 1 ? has('12345') : has('1234', '2345', '3456')) ? 15 : 0;
    case 'large': return (edition === 1 ? has('23456') : has('12345', '23456')) ? 20 : 0;
    case 'full': return atLeast(3).length === 1 && atLeast(2).length === 2 ? sum(dice) : 0;
    case 'chance': return sum(dice);
    case 'yatzy': return atLeast(5).length ? 50 : 0;
  }
  throw new Error(`Unknown box ${cat}`);
}

/** Replays turns [{cat, rolls:[{dice}]}] into a score sheet. */
export function sheet(turns) {
  const cells = {};
  for (const t of turns) cells[t.cat] = score(t.rolls.at(-1).dice, t.cat, t.edition ?? 1);
  const upper = UPPER.reduce((a, c) => a + (cells[c] ?? 0), 0);
  const lower = LOWER.reduce((a, c) => a + (cells[c] ?? 0), 0);
  const bonus = upper >= BONUS_AT ? BONUS : 0;
  return { cells, upper, bonus, total: upper + lower + bonus };
}
