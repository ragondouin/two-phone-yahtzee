import { BONUS, BONUS_AT, NAMES, UPPER, legal, score, sheet } from './rules.js';
import * as G from './game.js';
import { CODE_LENGTH, cleanCode, openInbox, openLink, sendInvite } from './net.js';
import * as store from './store.js';
import { calm, flatDie, makeDice } from './dice.js';
import qrcode from '../vendor/qrcode.mjs';

const app = document.getElementById('app');

/** h('button.big', {onclick}, 'text', child…). Text is always inserted as text, never as HTML. */
function h(tag, props, ...kids) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (k in el) el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

let leave = () => {}; // closes whatever the current screen has open
function screen(cls, ...kids) {
  app.className = cls;
  app.replaceChildren(...kids.filter(Boolean));
  scrollTo(0, 0);
}
function go(hash) {
  if (location.hash.slice(1) === hash) route(); else location.hash = hash;
}

function route() {
  leave();
  leave = () => {};
  const at = decodeURIComponent(location.hash.slice(1));
  if (at === 'solo') return solo();
  if (at === 'past') return past();
  if (at === 'code') return shareCode();
  if (at.startsWith('past/')) return pastGame(at.slice(5));
  const code = cleanCode(at);
  if (code.length === CODE_LENGTH) {
    if (code === store.myCode()) return home();
    const saved = store.getGame(code);
    return saved || store.getName() ? duo(code, saved) : askName(code);
  }
  home();
}

const tidyName = (s) => s.trim().slice(0, 16);

function nameField() {
  const input = h('input', { id: 'name', value: store.getName(), maxLength: 16, autocomplete: 'given-name', placeholder: 'Type your name', enterKeyHint: 'done' });
  input.addEventListener('input', () => store.setName(tidyName(input.value)));
  return { input, field: h('label.field', { htmlFor: 'name' }, h('span', null, 'Your name'), input) };
}
function needName(input) {
  if (tidyName(input.value)) return true;
  input.focus();
  input.classList.add('missing');
  return false;
}

// --- Home ---

const INVITE_MS = 7 * 24 * 3600 * 1000;

function home() {
  const me = store.myCode();
  const { input, field } = nameField();
  const dice = makeDice(() => toss());
  const toss = () => dice.show([0, 0, 0, 0, 0].map(() => G.rollDie()), { tumble: [1, 1, 1, 1, 1], canHold: true });
  dice.root.setAttribute('aria-hidden', 'true');

  const code = h('input', {
    id: 'code', placeholder: 'Their code', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, maxLength: 12, enterKeyHint: 'go', 'aria-label': 'The other player’s code',
  });
  const problem = h('p.problem', { role: 'alert', hidden: true });
  const playForm = h('form.join', {
    onsubmit: (e) => {
      e.preventDefault();
      const c = cleanCode(code.value);
      const wrong = c.length !== CODE_LENGTH ? `A player code has ${CODE_LENGTH} letters and numbers.`
        : c === me ? 'That is your own code. Enter the other player’s.' : '';
      problem.textContent = wrong;
      problem.hidden = !wrong;
      code.classList.toggle('missing', !!wrong);
      if (wrong) code.focus(); else if (needName(input)) go(c);
    },
  }, code, h('button.big', { type: 'submit' }, 'Play'));

  // Players who entered this player's code
  const invites = h('section.invites', { role: 'status', hidden: true });
  const waiting = new Map();
  const drawInvites = () => {
    invites.hidden = !waiting.size;
    invites.replaceChildren(...[...waiting.values()].map((v) => h('div.invite', null,
      h('b', null, `${v.name} wants to play`),
      h('button.big', { onclick: () => needName(input) && go(v.from) }, 'Play'),
      h('button.line', { onclick: () => { store.dismiss(v.from, v.at); waiting.delete(v.from); drawInvites(); } }, 'Not now'))));
  };
  const inbox = openInbox(me, (v) => {
    if (store.getGame(v.from) || store.isDismissed(v) || Date.now() - v.at > INVITE_MS) return;
    if ((waiting.get(v.from)?.at ?? 0) >= v.at) return;
    waiting.set(v.from, v);
    drawInvites();
  });
  leave = () => inbox.close();

  const open = store.openGames().filter(([key]) => key !== 'solo');
  const soloGame = store.getGame('solo');
  const soloOpen = soloGame && G.phase(soloGame.me, null) === 'mine' && (soloGame.me.turns.length || soloGame.me.cur.rolls.length);
  const history = store.getHistory();

  screen('home',
    h('header.hero', null, h('h1', null, 'Yatzy for two phones'), dice.root),
    invites,
    h('section.start', null,
      field,
      h('div.mycode', null, h('div', null, h('span', null, 'Your player code'), h('b.code', null, me)),
        h('button.line', { onclick: () => go('code') }, 'Share')),
      h('label', { htmlFor: 'code' }, 'Enter the other player’s code to play them'),
      playForm, problem,
      h('button.line', { onclick: () => go('solo') }, soloOpen ? 'Continue solo game' : 'Play solo')),
    open.length ? h('section', null, h('h2', null, 'Your games'),
      h('ul.list', null, open.map(([key, g]) => {
        const name = g.opp?.name ?? key;
        const ph = G.agreed(g.me, g.opp) ? G.phase(g.me, g.opp) : 'waiting';
        return h('li', null,
          h('button.row', { onclick: () => go(key) },
            h('b', null, name),
            h('span', null, { mine: 'Your turn', theirs: 'Their turn', over: 'Finished, play again?', waiting: 'Waiting for them' }[ph])),
          h('button.drop', {
            onclick: (e) => {
              const b = e.currentTarget;
              if (b.dataset.sure) { store.dropGame(key); store.dismiss(key); route(); } else { b.dataset.sure = 1; b.textContent = 'Remove?'; }
            }, 'aria-label': `Remove game with ${name}`,
          }, 'Remove'));
      }))) : null,
    h('section.records', null,
      h('div', null, h('span', null, 'Your best score'), h('strong', null, store.getBest() || 'None yet')),
      h('button.line', { onclick: () => go('past') }, history.length ? `Past games (${history.length})` : 'Past games')));
  toss();
}

/** Opened someone's link on a phone that has no name yet. */
function askName(code) {
  const { input, field } = nameField();
  screen('home', h('header.hero', null, h('h1', null, 'Join the game')),
    h('form.start', { onsubmit: (e) => { e.preventDefault(); if (needName(input)) route(); } },
      h('p', null, 'You are about to play ', h('b.code', null, code)),
      field,
      h('button.big', { type: 'submit' }, 'Play'),
      h('button.line', { type: 'button', onclick: () => go('') }, 'Home')));
  input.focus();
}

/** QR code, share button and the code itself. */
function shareParts() {
  const me = store.myCode();
  const url = `${location.origin}${location.pathname}#${me}`;
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const pic = h('div.qr', { role: 'img', 'aria-label': 'QR code with the link to play you' });
  pic.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  const share = h('button.big', {
    onclick: async () => {
      if (navigator.share) {
        try { await navigator.share({ title: 'Yatzy', text: `Play Yatzy with ${store.getName() || 'me'}. Player code: ${me}`, url }); } catch { /* closed */ }
        return;
      }
      try { await navigator.clipboard.writeText(url); share.textContent = 'Link copied'; } catch { share.textContent = url; }
    },
  }, navigator.share ? 'Send the link' : 'Copy the link');
  return [pic, h('p.mine-code', null, h('b.code', null, me)), share];
}

function shareCode() {
  screen('home', h('header.hero', null, h('h1', null, 'Your player code')),
    h('section.start', null,
      h('p', null, 'Others scan this, open your link or type your code to play you. The code stays the same on this phone.'),
      ...shareParts(),
      h('p', null, 'When someone does, go to Home to accept.'),
      h('button.line', { onclick: () => go('') }, 'Home')));
}

// --- Waiting for the second phone ---

function lobby(code) {
  const status = h('p.status', { role: 'status' });
  screen('home', h('header.hero', null, h('h1', null, 'Calling the other phone')),
    h('section.start', null, h('p', null, 'Playing ', h('b.code', null, code)), status,
      h('button.line', { onclick: () => go('') }, 'Home')));
  return status;
}

// --- Playing ---

function solo() {
  const saved = store.getGame('solo');
  const game = saved ?? { me: G.newSide(crypto.randomUUID(), tidyName(store.getName()) || 'You', 's'), opp: null };
  const save = () => store.saveGame('solo', game);
  const table = makeTable({
    game,
    act(next) { game.me = next; save(); table.draw(); },
    finished: () => finish(`solo:${game.me.id}:${game.me.round}`, game),
  });
  leave = table.close;
  screen('game solo', ...table.parts);
  table.draw();
}

function duo(code, saved) {
  const mine = store.myCode();
  const game = saved ?? { me: G.newSide(mine, tidyName(store.getName()), mine < code ? 'h' : 'g', code), opp: null };
  let table = null;
  let status = null;
  let link = { online: false, here: false };
  let invite = null;
  const save = () => store.saveGame(code, game);

  const net = openLink([mine, code], {
    getState: () => game.me,
    onSide(got) {
      const out = G.receive(game.me, game.opp, got);
      if (out.me === game.me && out.opp === game.opp) return;
      const answer = out.me !== game.me;
      Object.assign(game, { me: out.me, opp: out.opp });
      save();
      if (answer) net.send();
      draw();
    },
    onLink(l) { link = l; draw(); },
  });
  if (!game.opp) invite = sendInvite(code, { from: mine, name: game.me.name, at: Date.now() });
  leave = () => { net.close(); invite?.close(); table?.close(); };

  function draw() {
    if (!G.agreed(game.me, game.opp)) {
      if (table) { table.close(); table = null; }
      if (!status?.isConnected) status = lobby(code);
      status.textContent = !link.online ? 'Connecting. Check the internet on this phone if this takes long.'
        : `Connected. The game starts when the other player opens Yatzy and taps Play${game.opp ? '' : ' next to your name'}.`;
      return;
    }
    if (!table) {
      table = makeTable({
        game,
        act(next) { game.me = next; save(); net.send(); draw(); },
        finished: () => finish(`${code}:${game.me.epoch}:${game.me.round}`, game),
      });
      screen('game', ...table.parts);
    }
    table.draw(link);
  }
  save();
  draw();
}

/** Writes a finished game to the history. Returns whether it set a new best. */
function finish(key, { me, opp }) {
  return store.record({
    key, at: Date.now(), round: me.round,
    you: { name: me.name, turns: me.turns, role: me.role },
    them: opp && { name: opp.name, turns: G.turnsInRound(opp, me.round) },
  }).best;
}

/** Counts a total up to its new value. */
function countTo(el, to) {
  if (el.goal === to) return;
  const from = el.goal;
  el.goal = to;
  if (from === undefined || calm.matches || document.hidden) { el.textContent = to; return; }
  const start = performance.now();
  const step = (now) => {
    if (el.goal !== to) return; // a newer value took over
    const t = Math.min(1, Math.max(0, now - start) / 600);
    el.textContent = Math.round(from + (to - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** The score pad. Used live and for past games. */
function makePad(duoGame, onPick) {
  const cell = {};
  const row = (cat) => {
    const c = {
      mine: h('span.mine'), theirs: duoGame ? h('span.theirs') : null,
    };
    const upper = UPPER.indexOf(cat);
    c.el = h('button.cat', { type: 'button', onclick: () => onPick?.(cat) },
      h('span.label', null, upper >= 0 ? flatDie(upper + 1) : null, h('span', null, NAMES[cat])), c.mine, c.theirs);
    cell[cat] = c;
    return c.el;
  };
  const bonus = { mine: h('span.mine'), theirs: duoGame ? h('span.theirs') : null };
  const el = h('section.pad', null,
    // Chance sits under the bonus so both columns have eight rows.
    h('div.col', null, UPPER.map(row), h('div.cat.bonus', null, h('span.label', null, h('span', null, `Bonus at ${BONUS_AT}`)), bonus.mine, bonus.theirs), row('chance')),
    h('div.col', null, ['pair', 'pairs', 'three', 'four', 'small', 'large', 'full', 'yatzy'].map(row)));
  const fill = (who, s) => {
    for (const [cat, c] of Object.entries(cell)) {
      c[who].textContent = s.cells[cat] ?? '';
    }
    bonus[who].textContent = s.bonus ? `+${BONUS}` : s.upper;
    bonus[who].classList.toggle('got', !!s.bonus);
  };
  return { el, cell, fill };
}

function makeTable({ game, act, finished }) {
  const isDuo = !!game.opp;
  let picked = null;
  let busy = false; // dice in the air
  let shown = null; // which roll the dice show
  let newBest = null;
  let lock = null;

  const pad = makePad(isDuo, (cat) => {
    if (busy || G.phase(game.me, game.opp) !== 'mine' || !options().includes(cat)) return;
    picked = picked === cat ? null : cat;
    draw();
  });
  const dice = makeDice((i) => { if (!busy) act(G.toggleHold(game.me, i)); });
  const you = { total: h('strong'), name: h('span.who') };
  const they = { total: h('strong'), name: h('span.who') };
  const youBox = h('div.player.you', null, you.name, you.total);
  const theyBox = h('div.player.they', null, they.name, they.total);
  const say = h('p.say', { role: 'status' });
  const net = h('p.net');
  const rollBtn = h('button.big', { onclick: () => { if (!busy) { picked = null; act(G.roll(game.me)); } } });
  const scoreBtn = h('button.big.alt', {
    onclick: () => {
      if (busy || !picked) return;
      const cat = picked;
      picked = null;
      act(G.place(game.me, cat));
    },
  });
  const buttons = h('div.buttons', null, rollBtn, scoreBtn);
  const tray = h('section.tray', null, say, dice.root, buttons);
  const again = h('button.big', { onclick: () => { newBest = null; act(G.nextRound(game.me)); } });
  const overBox = h('div.buttons', { hidden: true }, again, h('button.big.alt', { onclick: () => go('') }, 'Home'));
  tray.append(overBox);

  const options = () => {
    const d = game.me.cur.rolls.at(-1)?.dice;
    return d ? legal(sheet(game.me.turns).cells) : [];
  };

  // Keep the screen on while waiting for the other player.
  const stayAwake = async () => {
    if (document.visibilityState !== 'visible') return;
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* low battery or not supported */ }
  };
  document.addEventListener('visibilitychange', stayAwake);
  stayAwake();

  const lastMove = (turns) => {
    const t = turns.at(-1);
    return t && { name: NAMES[t.cat], cat: t.cat, points: sheet(turns).total - sheet(turns.slice(0, -1)).total };
  };

  function draw(link = { online: true, here: true }) {
    draw.link = link;
    const { me, opp } = game;
    const theirTurns = G.turnsInRound(opp, me.round);
    const ph = G.phase(me, opp);
    const mySheet = sheet(me.turns);
    const theirSheet = sheet(theirTurns);
    if (ph === 'over') {
      newBest ??= finished();
    }

    // Dice: follow whoever is playing; between turns keep the last roll on the table.
    const side = ph === 'theirs' ? opp : me;
    const live = (ph === 'mine' || ph === 'theirs') && side.cur.rolls.length ? side.cur : null;
    const roll = live?.rolls.at(-1);
    const key = live ? `${side.id}/${side.round}/${side.turns.length}/${live.rolls.length}` : 'rest';
    const first = shown === null;
    if (live && shown !== key) {
      shown = key;
      const tumble = first ? [] : roll.kept.map((k) => !k);
      busy = !first;
      dice.show(roll.dice, { held: live.held.map((x, i) => x && roll.kept[i]), tumble, across: side === opp }).then(() => {
        if (shown !== key) return;
        busy = false;
        if (!first && roll.dice.every((d) => d === roll.dice[0])) cheer();
        draw(draw.link);
      });
    } else if (live && !busy) {
      dice.show(roll.dice, { held: live.held, canHold: ph === 'mine' && live.rolls.length < G.MAX_ROLLS });
    } else if (!live) {
      // A new roll may have been skipped while this phone was away: show the last one that counted.
      busy = false;
      const waitingFor = ph === 'mine' ? theirTurns : me.turns;
      const rest = (ph === 'over' ? null : waitingFor.at(-1) ?? me.turns.at(-1))?.rolls.at(-1).dice;
      if (rest || first) dice.show(rest ?? [1, 2, 3, 4, 5]);
      shown = 'rest';
    }

    // Score pad
    pad.fill('mine', mySheet);
    if (isDuo) pad.fill('theirs', theirSheet);
    const opts = ph === 'mine' && !busy ? options() : [];
    const mark = { mine: lastMove(me.turns)?.cat, theirs: lastMove(theirTurns)?.cat };
    for (const [cat, c] of Object.entries(pad.cell)) {
      const can = opts.includes(cat);
      c.el.disabled = !can;
      c.el.classList.toggle('can', can);
      c.el.classList.toggle('picked', picked === cat);
      c.el.setAttribute('aria-pressed', String(picked === cat));
      if (can) c.mine.textContent = score(roll.dice, cat);
      c.mine.classList.toggle('last', mark.mine === cat);
      c.theirs?.classList.toggle('last', mark.theirs === cat);
    }

    // Players
    you.name.textContent = isDuo ? me.name : 'Your score';
    countTo(you.total, mySheet.total);
    they.name.textContent = isDuo ? opp.name : 'Best';
    if (isDuo) countTo(they.total, theirSheet.total);
    else they.total.textContent = store.getBest() || '–';
    youBox.classList.toggle('on', ph === 'mine');
    theyBox.classList.toggle('on', ph === 'theirs');

    // Tray
    tray.dataset.side = ph === 'theirs' ? 'they' : ph === 'mine' ? 'you' : 'none';
    tray.classList.toggle('resting', !live);
    const left = G.MAX_ROLLS - me.cur.rolls.length;
    const round = `Turn ${Math.min(me.turns.length + 1, G.TURNS)} of ${G.TURNS}`;
    buttons.hidden = ph !== 'mine';
    overBox.hidden = ph !== 'over';
    if (ph === 'mine') {
      const theirs = isDuo && lastMove(theirTurns);
      say.textContent = !live
        ? (theirs ? `${opp.name} took ${theirs.name} for ${theirs.points}. Your turn.` : `${round}. Roll to start.`)
        : busy ? ' ' : G.canRoll(me) ? 'Tap dice to hold, or pick a box.' : left ? 'All dice held. Pick a box above.' : 'Pick a box above.';
      rollBtn.textContent = !live ? 'Roll' : left ? `Roll again (${left} left)` : 'No rolls left';
      rollBtn.disabled = busy || !G.canRoll(me);
      scoreBtn.hidden = !live;
      scoreBtn.disabled = busy || !picked;
      scoreBtn.textContent = picked ? `Score ${score(roll.dice, picked)}` : 'Score';
    } else if (ph === 'theirs') {
      const n = opp.cur.rolls.length;
      say.textContent = n ? `${opp.name}, roll ${n} of ${G.MAX_ROLLS}` : `${opp.name}’s turn`;
    } else if (ph === 'waiting') {
      say.textContent = `Waiting for ${opp.name} to start the next game`;
    } else {
      const [a, b] = [mySheet.total, theirSheet.total];
      const result = !isDuo ? `You scored ${a}.` : a > b ? `You win, ${a} to ${b}.` : a < b ? `${opp.name} wins, ${b} to ${a}.` : `A draw at ${a}.`;
      const asked = isDuo && opp.round > me.round;
      say.textContent = result + (newBest ? ' New best score!' : '') + (asked ? ` ${opp.name} wants a rematch.` : '');
      again.textContent = isDuo ? 'Rematch' : 'Play again';
    }
    net.textContent = !isDuo ? round
      : !link.online ? 'No connection, trying again'
        : link.here ? round : `${opp.name}’s phone is away`;
    net.classList.toggle('bad', isDuo && !(link.online && link.here));
  }

  function cheer() {
    const el = h('div.cheer', { role: 'status' }, 'Yatzy!');
    tray.append(el);
    setTimeout(() => el.remove(), 1900);
  }

  return {
    parts: [
      h('header.bar', null, h('button.home-btn', { onclick: () => go('') }, 'Home'), net),
      h('section.players', null, youBox, theyBox),
      pad.el, tray,
    ],
    draw,
    close() {
      document.removeEventListener('visibilitychange', stayAwake);
      lock?.release().catch(() => {});
    },
  };
}

// --- Past games ---

const when = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
function outcome(g) {
  const you = sheet(g.you.turns).total;
  const them = g.them && sheet(g.them.turns).total;
  const text = !g.them ? `Solo, ${you}` : you > them ? `You beat ${g.them.name}` : you < them ? `${g.them.name} won` : `Draw with ${g.them.name}`;
  return { you, them, text };
}

function past() {
  const all = store.getHistory();
  const duels = all.filter((g) => g.them).map(outcome);
  const won = duels.filter((o) => o.you > o.them).length;
  screen('home', h('header.hero', null, h('h1', null, 'Past games')),
    h('section.start', null,
      all.length
        ? h('p', null, `Best score ${store.getBest()}.`, duels.length ? ` ${won} won out of ${duels.length} against others.` : '')
        : h('p', null, 'Finished games are kept here, roll by roll.'),
      h('ul.list', null, all.map((g) => {
        const o = outcome(g);
        return h('li', null, h('button.row', { onclick: () => go('past/' + g.key) },
          h('b', null, o.text), h('span', null, g.them ? `${o.you} to ${o.them}, ${when(g.at)}` : when(g.at))));
      })),
      h('button.line', { onclick: () => go('') }, 'Home')));
}

function pastGame(key) {
  const g = store.getHistory().find((x) => x.key === key);
  if (!g) return go('past');
  const o = outcome(g);
  const pad = makePad(!!g.them);
  pad.fill('mine', sheet(g.you.turns));
  if (g.them) pad.fill('theirs', sheet(g.them.turns));
  for (const c of Object.values(pad.cell)) c.el.disabled = true;

  const youFirst = !g.them || (g.round % 2 === 1) === (g.you.role === 'h');
  const order = youFirst ? [g.you, g.them] : [g.them, g.you];
  const turns = [];
  for (let i = 0; i < G.TURNS; i++) {
    for (const p of order) {
      if (!p) continue;
      const t = p.turns[i];
      const pts = sheet(p.turns.slice(0, i + 1)).total - sheet(p.turns.slice(0, i)).total;
      turns.push(h(p === g.you ? 'li.you' : 'li.they', null,
        h('p', null, h('b', null, p.name), ` took ${NAMES[t.cat]} for ${pts}`),
        h('div.rolls', null, t.rolls.map((r, n) => h('span', { role: 'img', 'aria-label': `Roll ${n + 1}: ${r.dice.join(', ')}` },
          r.dice.map((d, k) => flatDie(d, r.kept[k])))))));
    }
  }
  screen('home', h('header.hero', null, h('h1', null, o.text), h('p', null, g.them ? `${o.you} to ${o.them}, ${when(g.at)}` : when(g.at))),
    pad.el,
    h('section', null, h('h2', null, 'Roll by roll'), h('p', null, 'Shaded dice were held from the roll before.'), h('ol.turns', null, turns)),
    h('section', null, h('button.line', { onclick: () => go('past') }, 'Past games')));
}

// A Home Screen app can stay open for days. When a newer version is online, load it;
// games are saved after every tap, so nothing is lost.
async function update() {
  if (document.visibilityState !== 'visible') return;
  const mine = new URL(import.meta.url).searchParams.get('v');
  try {
    const page = await (await fetch('./', { cache: 'no-store' })).text();
    const latest = page.match(/app\.js\?v=(\d+)/)?.[1];
    if (!latest || latest === mine || sessionStorage.getItem('yz.tried') === latest) return;
    sessionStorage.setItem('yz.tried', latest); // once per version, never in a loop
    location.reload();
  } catch { /* offline */ }
}
document.addEventListener('visibilitychange', update);
update();

window.addEventListener('hashchange', route);
route();
