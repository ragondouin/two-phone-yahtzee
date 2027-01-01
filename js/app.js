import { LOWER, NAMES, UPPER, legal, score, sheet } from './rules.js';
import * as G from './game.js';
import { CODE_LENGTH, cleanCode, newCode, openLink } from './net.js';
import * as store from './store.js';
import { flatDie, makeDice } from './dice.js';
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
  if (at.startsWith('past/')) return pastGame(at.slice(5));
  const code = cleanCode(at);
  if (code.length === CODE_LENGTH) {
    const saved = store.getGame(code);
    return saved ? duo(code, saved) : join(code);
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

function home() {
  const { input, field } = nameField();
  const dice = makeDice(() => toss());
  const toss = () => dice.show([0, 0, 0, 0, 0].map(() => G.rollDie()), { tumble: [1, 1, 1, 1, 1], canHold: true });
  dice.root.setAttribute('aria-hidden', 'true');

  const code = h('input', {
    id: 'code', placeholder: 'Code', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, maxLength: 12, enterKeyHint: 'go', 'aria-label': 'Game code',
  });
  const joinForm = h('form.join', {
    onsubmit: (e) => {
      e.preventDefault();
      const c = cleanCode(code.value);
      if (c.length !== CODE_LENGTH) { code.classList.add('missing'); code.focus(); return; }
      if (needName(input)) go(c);
    },
  }, code, h('button.line', { type: 'submit' }, 'Join'));

  const open = store.openGames().filter(([key, g]) => key !== 'solo' && g.opp);
  const soloGame = store.getGame('solo');
  const soloOpen = soloGame && G.phase(soloGame.me, null) === 'mine' && (soloGame.me.turns.length || soloGame.me.cur.rolls.length);
  const history = store.getHistory();

  screen('home',
    h('header.hero', null, h('h1', null, 'Yahtzee for two phones'), dice.root),
    h('section.start', null,
      field,
      h('button.big', { onclick: () => needName(input) && host() }, 'Start a two-phone game'),
      joinForm,
      h('button.line', { onclick: () => go('solo') }, soloOpen ? 'Continue solo game' : 'Play solo')),
    open.length ? h('section', null, h('h2', null, 'Your games'),
      h('ul.list', null, open.map(([key, g]) => {
        const ph = G.phase(g.me, g.opp);
        const row = h('li', null,
          h('button.row', { onclick: () => go(key) },
            h('b', null, g.opp.name),
            h('span', null, { mine: 'Your turn', theirs: 'Their turn', over: 'Finished, play again?', waiting: 'Waiting for them' }[ph])),
          h('button.drop', {
            onclick: (e) => {
              const b = e.currentTarget;
              if (b.dataset.sure) { store.dropGame(key); home(); } else { b.dataset.sure = 1; b.textContent = 'Remove?'; }
            }, 'aria-label': `Remove game with ${g.opp.name}`,
          }, 'Remove'));
        return row;
      }))) : null,
    h('section.records', null,
      h('div', null, h('span', null, 'Your best score'), h('strong', null, store.getBest() || 'None yet')),
      h('button.line', { onclick: () => go('past') }, history.length ? `Past games (${history.length})` : 'Past games')));
  toss();
}

function host() {
  const code = newCode();
  store.saveGame(code, { me: G.newSide(crypto.randomUUID(), tidyName(store.getName()), 'h'), opp: null });
  go(code);
}

function join(code) {
  const start = () => {
    const game = { me: G.newSide(crypto.randomUUID(), tidyName(store.getName()), 'g'), opp: null };
    duo(code, game);
  };
  const { input, field } = nameField();
  screen('home', h('header.hero', null, h('h1', null, 'Join the game')),
    h('form.start', { onsubmit: (e) => { e.preventDefault(); if (needName(input)) start(); } },
      h('p', null, 'Code ', h('b.code', null, code)),
      field,
      h('button.big', { type: 'submit' }, 'Join game'),
      h('button.line', { type: 'button', onclick: () => go('') }, 'Home')));
  if (!store.getName()) input.focus();
}

// --- Waiting for the second phone ---

function lobby(code, me) {
  const url = `${location.origin}${location.pathname}#${code}`;
  const status = h('p.status', { role: 'status' });
  if (me.role === 'g') {
    screen('home', h('header.hero', null, h('h1', null, 'Joining the game')),
      h('section.start', null, h('p', null, 'Code ', h('b.code', null, code)), status,
        h('button.line', { onclick: () => go('') }, 'Home')));
    return status;
  }
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const pic = h('div.qr', { role: 'img', 'aria-label': 'QR code with the link to this game' });
  pic.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  const share = h('button.big', {
    onclick: async () => {
      if (navigator.share) {
        try { await navigator.share({ title: 'Yahtzee', text: `${me.name} invites you to Yahtzee`, url }); } catch { /* closed */ }
        return;
      }
      try { await navigator.clipboard.writeText(url); share.textContent = 'Link copied'; } catch { share.textContent = url; }
    },
  }, navigator.share ? 'Send the link' : 'Copy the link');
  screen('home lobby', h('header.hero', null, h('h1', null, 'Invite the other phone')),
    h('section.start', null,
      h('p', null, 'Scan this with the other phone’s camera, or send the link.'),
      pic, share,
      h('p', null, 'Or type this code on the other phone: ', h('b.code', null, code)),
      status,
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

function duo(code, game) {
  let table = null;
  let status = null;
  let link = { online: false, here: () => false };
  let tooLong = false;
  const save = () => store.saveGame(code, game);

  const net = openLink(code, {
    getState: () => game.me,
    onSide(got) {
      const out = G.receive(game.me, game.opp, got);
      if (out.full) return turnedAway();
      if (out.me === game.me && out.opp === game.opp) return;
      const answer = out.me !== game.me;
      Object.assign(game, { me: out.me, opp: out.opp });
      save();
      if (answer) net.send();
      draw();
    },
    onLink(l) { link = l; draw(); },
  });
  const timer = setTimeout(() => { tooLong = true; draw(); }, 9000);
  leave = () => { clearTimeout(timer); net.close(); table?.close(); };

  function turnedAway() {
    leave();
    leave = () => {};
    store.dropGame(code);
    screen('home', h('header.hero', null, h('h1', null, 'This game already has two players')),
      h('section.start', null, h('p', null, 'If you joined from another browser on this phone, go back to that one. Otherwise start a new game.'),
        h('button.big', { onclick: () => go('') }, 'Home')));
  }

  function draw() {
    if (!game.opp) {
      status ??= lobby(code, game.me);
      status.textContent = !link.online
        ? (tooLong ? 'Can’t connect. Check the internet on this phone. Still trying.' : 'Connecting')
        : game.me.role === 'h' ? 'Connected. Waiting for the other player to join.'
          : tooLong ? 'No game answers to this code yet. Check the code, or ask the other player to open the game.' : 'Looking for the game';
      return;
    }
    if (!table) {
      table = makeTable({
        game,
        act(next) { game.me = next; save(); net.send(); draw(); },
        finished: () => finish(`${code}:${game.me.joined}:${game.me.round}`, game),
      });
      screen('game', ...table.parts);
    }
    table.draw({ online: link.online, here: link.here(game.opp.id) });
  }
  if (game.me.role === 'h' || game.opp) save();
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
    h('div.col', null, UPPER.map(row), h('div.cat.bonus', null, h('span.label', null, h('span', null, 'Bonus at 63')), bonus.mine, bonus.theirs)),
    h('div.col', null, LOWER.map(row)));
  const fill = (who, s) => {
    for (const [cat, c] of Object.entries(cell)) {
      c[who].textContent = s.cells[cat] ?? '';
      if (cat === 'yahtzee' && s.extra) c[who].append(h('small', null, `+${s.extra}`));
    }
    bonus[who].textContent = s.bonus ? '+35' : s.upper;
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
    return d ? legal(sheet(game.me.turns).cells, d) : [];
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
      dice.show(roll.dice, { held: live.held.map((x, i) => x && roll.kept[i]), tumble }).then(() => {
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
      if (can) c.mine.textContent = score(mySheet.cells, roll.dice, cat);
      c.mine.classList.toggle('last', mark.mine === cat);
      c.theirs?.classList.toggle('last', mark.theirs === cat);
    }

    // Players
    you.name.textContent = isDuo ? me.name : 'Your score';
    you.total.textContent = mySheet.total;
    they.name.textContent = isDuo ? opp.name : 'Best';
    they.total.textContent = isDuo ? theirSheet.total : store.getBest() || '–';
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
        : busy ? ' ' : left ? 'Tap dice to hold, or pick a box.' : 'Pick a box above.';
      rollBtn.textContent = !live ? 'Roll' : left ? `Roll again (${left} left)` : 'No rolls left';
      rollBtn.disabled = busy || !G.canRoll(me);
      scoreBtn.hidden = !live;
      scoreBtn.disabled = busy || !picked;
      scoreBtn.textContent = picked ? `Score ${score(mySheet.cells, roll.dice, picked)}` : 'Score';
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
    const el = h('div.cheer', { role: 'status' }, 'Yahtzee!');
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

window.addEventListener('hashchange', route);
route();
