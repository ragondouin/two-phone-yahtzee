// Game state. Each phone owns exactly one "side" object and only ever writes its own;
// whose turn it is and the scores are worked out from the two sides together. That way
// messages can be lost, repeated or arrive late without the phones disagreeing.

import { CATS, legal, sheet } from './rules.js';

export const MAX_ROLLS = 3;
export const TURNS = CATS.length;

export function rollDie() {
  const b = new Uint8Array(1);
  do crypto.getRandomValues(b); while (b[0] >= 252);
  return (b[0] % 6) + 1;
}

const freshTurn = () => ({ rolls: [], held: [false, false, false, false, false] });

export function newSide(id, name, role) {
  return { id, name, role, seq: 1, joined: Date.now(), round: 1, turns: [], cur: freshTurn(), prev: null, opp: null };
}

/** The opponent's turns in the round I am playing. They may already have asked for the next one. */
export function turnsInRound(side, round) {
  if (!side) return [];
  if (side.round === round) return side.turns;
  if (side.prev && side.prev.round === round) return side.prev.turns;
  return [];
}

/** 'h' or 'g': whose turn it is. The host starts odd rounds, the guest even ones. */
export function activeRole(round, hostTurns, guestTurns) {
  const first = round % 2 ? 'h' : 'g';
  const [a, b] = first === 'h' ? [hostTurns, guestTurns] : [guestTurns, hostTurns];
  return a.length <= b.length ? first : first === 'h' ? 'g' : 'h';
}

/** me.role is 's' in a solo game. Returns waiting | mine | theirs | over. */
export function phase(me, opp) {
  if (me.role === 's') return me.turns.length === TURNS ? 'over' : 'mine';
  if (!opp) return 'waiting';
  const theirs = turnsInRound(opp, me.round);
  if (me.turns.length === TURNS && theirs.length === TURNS) return 'over';
  if (opp.round < me.round) return 'waiting';
  const active = me.role === 'h'
    ? activeRole(me.round, me.turns, theirs)
    : activeRole(me.round, theirs, me.turns);
  return active === me.role ? 'mine' : 'theirs';
}

const bump = (me, change) => ({ ...me, ...change, seq: me.seq + 1 });

export function canRoll(me) {
  const { rolls, held } = me.cur;
  return rolls.length < MAX_ROLLS && !(rolls.length && held.every(Boolean));
}

export function roll(me, die = rollDie) {
  if (!canRoll(me)) return me;
  const { rolls, held } = me.cur;
  const last = rolls.at(-1)?.dice;
  const dice = held.map((h, i) => (h && last ? last[i] : die()));
  return bump(me, { cur: { rolls: [...rolls, { dice, kept: [...held] }], held } });
}

export function toggleHold(me, i) {
  const { rolls, held } = me.cur;
  if (!rolls.length || rolls.length >= MAX_ROLLS) return me;
  return bump(me, { cur: { rolls, held: held.map((h, j) => (j === i ? !h : h)) } });
}

export function place(me, cat) {
  const dice = me.cur.rolls.at(-1)?.dice;
  if (!dice || !legal(sheet(me.turns).cells, dice).includes(cat)) return me;
  return bump(me, { turns: [...me.turns, { cat, rolls: me.cur.rolls }], cur: freshTurn() });
}

export function nextRound(me) {
  return bump(me, { round: me.round + 1, prev: { round: me.round, turns: me.turns }, turns: [], cur: freshTurn() });
}

// --- Checking what arrives from the other phone ---

const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const isBools = (a) => Array.isArray(a) && a.length === 5 && a.every((x) => typeof x === 'boolean');
const isRoll = (r) => r && Array.isArray(r.dice) && r.dice.length === 5 && r.dice.every((d) => isInt(d, 1, 6)) && isBools(r.kept);
const isRolls = (a, min) => Array.isArray(a) && a.length >= min && a.length <= MAX_ROLLS && a.every(isRoll);

function isTurns(turns) {
  if (!Array.isArray(turns) || turns.length > TURNS) return false;
  return turns.every((t, i) => t && isRolls(t.rolls, 1)
    && legal(sheet(turns.slice(0, i)).cells, t.rolls.at(-1).dice).includes(t.cat));
}

export function validSide(s) {
  return !!s && typeof s.id === 'string' && s.id.length <= 40
    && typeof s.name === 'string' && s.name.length <= 20
    && (s.role === 'h' || s.role === 'g')
    && isInt(s.seq, 1, 1e9) && isInt(s.joined, 0, 1e15) && isInt(s.round, 1, 1e6)
    && isTurns(s.turns) && !!s.cur && isRolls(s.cur.rolls, 0) && isBools(s.cur.held)
    && (s.prev === null || (!!s.prev && isInt(s.prev.round, 1, 1e6) && isTurns(s.prev.turns)))
    && (s.opp === null || typeof s.opp === 'string');
}

/**
 * Takes in a side received from the network.
 * Returns {me, opp, full}; the same objects back when nothing changed.
 */
export function receive(me, opp, got) {
  const same = { me, opp, full: false };
  if (!validSide(got) || got.id === me.id || got.role === me.role) return same;
  if (me.role === 'g') {
    // Only the host decides who the second player is.
    if (got.opp !== null && got.opp !== me.id) return { me, opp, full: true };
  } else if (me.opp !== got.id) {
    // The same person may reopen the link in another browser before their first score.
    const replaces = opp && !opp.turns.length && opp.round === 1 && got.joined > opp.joined;
    if (me.opp !== null && !replaces) return same;
    return { me: bump(me, { opp: got.id }), opp: got, full: false };
  }
  if (opp && opp.id === got.id && got.seq <= opp.seq) return same;
  return { me: me.role === 'g' && me.opp !== got.id ? bump(me, { opp: got.id }) : me, opp: got, full: false };
}
