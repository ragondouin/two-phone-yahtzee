// Everything kept on this phone.
import { sheet } from './rules.js';

const read = (k, fallback) => {
  try { return JSON.parse(localStorage.getItem('yz.' + k)) ?? fallback; } catch { return fallback; }
};
const write = (k, v) => {
  try { localStorage.setItem('yz.' + k, JSON.stringify(v)); } catch { /* storage full or blocked: play on */ }
};

export const getName = () => read('name', '');
export const setName = (n) => write('name', n);

// Open games: key is the game code, or "solo".
export const getGame = (key) => read('games', {})[key];
export function saveGame(key, game) {
  const all = read('games', {});
  all[key] = { ...game, at: Date.now() };
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
  write('games', Object.fromEntries(keep));
}
export function dropGame(key) {
  const all = read('games', {});
  delete all[key];
  write('games', all);
}
export const openGames = () => Object.entries(read('games', {})).sort((a, b) => b[1].at - a[1].at);

// Finished games, newest first.
export const getHistory = () => read('history', []);
export const getBest = () => read('best', 0);

/** Records a finished game once. Returns {isNew, best}: whether it was just added, and if it set a new best. */
export function record(entry) {
  const all = getHistory();
  if (all.some((g) => g.key === entry.key)) return { isNew: false, best: false };
  write('history', [entry, ...all].slice(0, 200));
  const total = sheet(entry.you.turns).total;
  const best = total > getBest();
  if (best) write('best', total);
  return { isNew: true, best };
}
