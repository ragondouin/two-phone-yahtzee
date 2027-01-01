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
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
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
    /**
     * Shows values; dice flagged in `tumble` are thrown in, from the far side of the
     * table when `across`. Resolves when they have landed.
     */
    async show(values, { held = [], tumble = [], canHold = false, across = false } = {}) {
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
        const opts = { duration: rand(950, 1250), delay: i * 55, fill: 'backwards' };
        const spin = () => 360 * (Math.random() < 0.5 ? 1 : 2) * (Math.random() < 0.5 ? -1 : 1);
        // Spin fast in the air, then ease through the last quarter turn as the die settles.
        const [sx, sy] = [spin(), spin()];
        moves.push(d.cube.animate([
          { transform: turn(x + sx, y + sy), easing: 'linear' },
          { transform: turn(x + sx * 0.3, y + sy * 0.3), offset: 0.48, easing: 'cubic-bezier(.25,.6,.35,1)' },
          { transform: turn(x, y) },
        ], opts));
        const from = across ? -170 : 170;
        const dx = rand(-60, 60);
        const lean = rand(-45, 45);
        moves.push(d.toss.animate([
          { transform: `translate(${dx}px, ${from}px) rotate(${lean}deg) scale(1.12)`, easing: 'cubic-bezier(.2,.6,.45,1)' },
          { transform: `translate(${dx * 0.45}px, -34px) rotate(${lean * 0.55}deg) scale(1.2)`, offset: 0.34, easing: 'cubic-bezier(.55,0,.85,.6)' },
          { transform: `translate(${dx * 0.18}px, 0) rotate(${lean * 0.25}deg) scale(1)`, offset: 0.56, easing: 'cubic-bezier(.2,.6,.5,1)' },
          { transform: `translate(${dx * 0.07}px, -12px) rotate(${lean * 0.1}deg) scale(1.04)`, offset: 0.7, easing: 'cubic-bezier(.5,0,.8,.5)' },
          { transform: `translate(${dx * 0.02}px, 0) rotate(0) scale(1)`, offset: 0.84, easing: 'ease-out' },
          { transform: 'none' },
        ], opts));
        moves.push(d.shadow.animate([
          { opacity: 0, transform: `translate(${dx}px, ${from * 0.4}px) scale(1.5)` },
          { opacity: 0.3, transform: `translate(${dx * 0.45}px, 10px) scale(1.4)`, offset: 0.34 },
          { opacity: 1, transform: `translateX(${dx * 0.18}px)`, offset: 0.56 },
          { opacity: 0.7, transform: `translate(${dx * 0.07}px, 4px) scale(1.1)`, offset: 0.7 },
          { opacity: 1, transform: 'none', offset: 0.84 }, { opacity: 1, transform: 'none' },
        ], opts));
      });
      await Promise.allSettled(moves.map((m) => m.finished));
    },
  };
}
