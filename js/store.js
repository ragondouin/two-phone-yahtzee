// Everything kept on this phone.
import { newCode } from './net.js';
import { sheet } from './rules.js';

const read = (k, fallback) => {
  try { return JSON.parse(localStorage.getItem('yz.' + k)) ?? fallback; } catch { return fallback; }
};
const write = (k, v) => {
  try { localStorage.setItem('yz.' + k, JSON.stringify(v)); } catch { /* storage full or blocked: play on */ }
};

export const getName = () => read('name', '');
export const setName = (n) => write('name', n);

/** This player's lasting code. */
export function myCode() {
  let code = read('code', '');
  if (!code) {
    code = newCode();
    write('code', code);
    navigator.storage?.persist?.(); // ask the browser not to clear it
  }
  return code;
}

// Invitations the player waved away: {code: time of the invitation}.
export const isDismissed = ({ from, at }) => (read('dismissed', {})[from] ?? 0) >= at;
export const dismiss = (from, at = Date.now()) => write('dismissed', { ...read('dismissed', {}), [from]: at });

// Open games: key is the other player's code, or "solo".
export const getGame = (key) => read('yatzy.games', {})[key];
export function saveGame(key, game) {
  const all = read('yatzy.games', {});
  all[key] = { ...game, at: Date.now() };
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
  write('yatzy.games', Object.fromEntries(keep));
}
export function dropGame(key) {
  const all = read('yatzy.games', {});
  delete all[key];
  write('yatzy.games', all);
}
export const openGames = () => Object.entries(read('yatzy.games', {})).sort((a, b) => b[1].at - a[1].at);

// Finished games, newest first.
export const getHistory = () => read('yatzy.history', []);
export const getBest = () => read('yatzy.best', 0);

/** Records a finished game once. Returns {isNew, best}: whether it was just added, and if it set a new best. */
export function record(entry) {
  const all = getHistory();
  if (all.some((g) => g.key === entry.key)) return { isNew: false, best: false };
  write('yatzy.history', [entry, ...all].slice(0, 200));
  const total = sheet(entry.you.turns).total;
  const best = total > getBest();
  if (best) write('yatzy.best', total);
  return { isNew: true, best };
}
