// Yahtzee rules. Pure functions, no DOM, no network.

export const UPPER = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
export const LOWER = ['three', 'four', 'full', 'small', 'large', 'yahtzee', 'chance'];
export const CATS = [...UPPER, ...LOWER];
export const NAMES = {
  ones: 'Ones', twos: 'Twos', threes: 'Threes', fours: 'Fours', fives: 'Fives', sixes: 'Sixes',
  three: '3 of a kind', four: '4 of a kind', full: 'Full house',
  small: 'Small straight', large: 'Large straight', yahtzee: 'Yahtzee', chance: 'Chance',
};

const sum = (d) => d.reduce((a, b) => a + b, 0);
const counts = (d) => [1, 2, 3, 4, 5, 6].map((n) => d.filter((x) => x === n).length);
const isYahtzee = (d) => d.every((x) => x === d[0]);

function longestRun(dice) {
  let best = 0;
  let run = 0;
  for (const c of counts(dice)) {
    run = c ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** A Yahtzee rolled after the Yahtzee box is used is a joker. */
const isJoker = (cells, dice) => isYahtzee(dice) && cells.yahtzee !== undefined;

/** Boxes that may be filled with these dice. `cells` maps filled category -> score. */
export function legal(cells, dice) {
  const open = CATS.filter((c) => cells[c] === undefined);
  if (!isJoker(cells, dice)) return open;
  const match = UPPER[dice[0] - 1];
  if (cells[match] === undefined) return [match];
  const lower = open.filter((c) => LOWER.includes(c));
  return lower.length ? lower : open;
}

/** Points the dice give in a box, without the +100 extra-Yahtzee bonus. */
export function score(cells, dice, cat) {
  const upper = UPPER.indexOf(cat);
  if (upper >= 0) return sum(dice.filter((d) => d === upper + 1));
  const c = counts(dice);
  const joker = isJoker(cells, dice);
  switch (cat) {
    case 'three': return Math.max(...c) >= 3 ? sum(dice) : 0;
    case 'four': return Math.max(...c) >= 4 ? sum(dice) : 0;
    case 'full': return joker || (c.includes(3) && c.includes(2)) ? 25 : 0;
    case 'small': return joker || longestRun(dice) >= 4 ? 30 : 0;
    case 'large': return joker || longestRun(dice) >= 5 ? 40 : 0;
    case 'yahtzee': return isYahtzee(dice) ? 50 : 0;
    case 'chance': return sum(dice);
  }
  throw new Error(`Unknown box ${cat}`);
}

/** Replays turns [{cat, rolls:[{dice}]}] into a score sheet. */
export function sheet(turns) {
  const cells = {};
  let extra = 0;
  for (const t of turns) {
    const dice = t.rolls.at(-1).dice;
    const points = score(cells, dice, t.cat);
    if (isJoker(cells, dice) && cells.yahtzee === 50) extra += 100;
    cells[t.cat] = points;
  }
  const upper = UPPER.reduce((a, c) => a + (cells[c] ?? 0), 0);
  const lower = LOWER.reduce((a, c) => a + (cells[c] ?? 0), 0);
  const bonus = upper >= 63 ? 35 : 0;
  return { cells, upper, bonus, extra, total: upper + lower + bonus + extra };
}
