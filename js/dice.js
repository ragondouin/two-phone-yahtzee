// The five 3D dice and the small flat ones used in lists.

const PIPS = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[29, 24], [71, 24], [29, 50], [71, 50], [29, 76], [71, 76]],
};
const pips = (n) => PIPS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9.5"/>`).join('');

export function flatDie(n, kept = false) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="flat${kept ? ' kept' : ''}" viewBox="0 0 100 100" aria-hidden="true"><rect x="3" y="3" width="94" height="94" rx="22"/>${pips(n)}</svg>`;
  return t.content.firstChild;
}

// Cube rotation [x, y] that brings each number to the front.
const SHOW = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const turn = (x, y) => `rotateX(${x}deg) rotateY(${y}deg)`;

export function makeDice(onTap) {
  const root = document.createElement('div');
  root.className = 'dice';
  const dice = [0, 1, 2, 3, 4].map((i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'die';
    el.innerHTML = '<span class="shadow"></span><span class="toss"><span class="tilt"><span class="cube">'
      + [1, 2, 3, 4, 5, 6].map((n) => `<svg class="face f${n}" viewBox="0 0 100 100"><rect width="100" height="100" rx="17"/>${pips(n)}</svg>`).join('')
      + '</span></span></span>';
    el.addEventListener('click', () => onTap?.(i));
    root.append(el);
    return { el, toss: el.querySelector('.toss'), cube: el.querySelector('.cube'), shadow: el.querySelector('.shadow'), rest: '' };
  });

  return {
    root,
    /** Shows values; dice flagged in `tumble` are thrown in. Resolves when they have landed. */
    async show(values, { held = [], tumble = [], canHold = false } = {}) {
      const moves = [];
      dice.forEach((d, i) => {
        const [x, y] = SHOW[values[i]];
        d.el.classList.toggle('held', !!held[i]);
        d.el.disabled = !canHold;
        d.el.setAttribute('aria-pressed', String(!!held[i]));
        d.el.setAttribute('aria-label', `Die ${i + 1}: ${values[i]}${held[i] ? ', held' : ''}`);
        d.cube.style.transform = turn(x, y);
        if (!tumble[i] || calm.matches) return;
        for (const e of [d.toss, d.cube, d.shadow]) e.getAnimations().forEach((a) => a.cancel());
        const opts = { duration: rand(750, 1050), delay: i * 45, fill: 'backwards' };
        const spin = (lo, hi) => 360 * Math.round(rand(lo, hi)) * (Math.random() < 0.5 ? -1 : 1);
        moves.push(d.cube.animate(
          [{ transform: turn(x + spin(1, 3) + rand(-40, 40), y + spin(1, 3)) }, { transform: turn(x, y) }],
          { ...opts, easing: 'cubic-bezier(.15,.6,.3,1)' }));
        const dx = rand(-50, 50);
        const lean = rand(-50, 50);
        moves.push(d.toss.animate([
          { transform: `translate(${dx}px, 150px) rotate(${lean}deg) scale(1.1)`, easing: 'cubic-bezier(.2,.7,.4,1)' },
          { transform: `translate(${dx * 0.4}px, -46px) rotate(${lean * 0.5}deg) scale(1.22)`, offset: 0.4, easing: 'cubic-bezier(.6,0,.9,.5)' },
          { transform: `translate(${dx * 0.1}px, 0) rotate(${lean * 0.15}deg) scale(1)`, offset: 0.68, easing: 'ease-out' },
          { transform: 'translate(0, -11px) rotate(0) scale(1.03)', offset: 0.82, easing: 'ease-in' },
          { transform: 'none' },
        ], opts));
        moves.push(d.shadow.animate([
          { opacity: 0, transform: 'scale(1.5)' }, { opacity: 0.25, transform: 'scale(1.5)', offset: 0.4 },
          { opacity: 1, transform: 'none', offset: 0.68 }, { opacity: 1, transform: 'none' },
        ], opts));
      });
      await Promise.allSettled(moves.map((m) => m.finished));
    },
  };
}
