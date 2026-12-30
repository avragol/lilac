/* Lilac drawings. A lilac flower has four petals, and a day has four rounds. */
(function () {
  'use strict';
  const PETAL = 'M0 -8C-34 -26 -66 -66 -58 -108C-52 -140 -22 -148 0 -134C22 -148 52 -140 58 -108C66 -66 34 -26 0 -8Z';
  const VEIN = 'M0 -30C-2 -60 -2 -90 0 -116';

  /* The flower of today. Petal 0 is at the top right, then clockwise. */
  function big(labels) {
    const petals = [0, 1, 2, 3].map((p) => {
      const angle = 45 + p * 90, a = (angle * Math.PI) / 180;
      const x = Math.sin(a) * 86, y = -Math.cos(a) * 86;
      return `<g class="petal" data-act="petal" data-petal="${p}" role="button" tabindex="0">
        <circle class="hit" cx="${x}" cy="${y}" r="64"/>
        <g transform="rotate(${angle})"><g class="leaf"><path class="blade" d="${PETAL}"/><path class="vein" d="${VEIN}"/></g></g>
        <text x="${x}" y="${y + 6}">${labels[p]}</text></g>`;
    }).join('');
    return `<svg id="flower" viewBox="-160 -160 320 320" role="group" aria-label="ארבעת הסבבים של היום">
      <defs>
        <radialGradient id="open" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="150">
          <stop offset="0" stop-color="#8E62C4"/><stop offset=".42" stop-color="#C6A6EA"/><stop offset="1" stop-color="#F1E7FC"/>
        </radialGradient>
        <radialGradient id="bud" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="150">
          <stop offset="0" stop-color="#4A2C74"/><stop offset="1" stop-color="#7D55AE"/>
        </radialGradient>
      </defs>
      <g class="sway">${petals}<g class="eye"><circle r="15"/><path d="M0 -8V8M-8 0H8"/></g></g>
      <g class="fall" aria-hidden="true"><path d="M0 -16C8 -4 12 2 12 9A12 12 0 0 1 -12 9C-12 2 -8 -4 0 -16Z"/></g>
    </svg>`;
  }

  function random(seed) {
    let a = seed;
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  /* n points in the shape of a lilac cluster, from the bottom (first days) to the tip. */
  function cluster(n) {
    const width = (u) => 128 * Math.pow(1 - u, 0.72) * Math.min(1, 0.62 + u * 3.2) + 6;
    const points = (s) => {
      const rnd = random(7), out = [];
      for (let y = 0, row = 0; y <= 300; y += s * 0.84, row++) {
        const w = width(y / 300);
        const count = Math.max(1, Math.round((w * 2) / s));
        for (let i = 0; i < count; i++) {
          const x = (i - (count - 1) / 2) * s;
          out.push({ x: x + (rnd() - 0.5) * s * 0.34, y: 300 - y + (rnd() - 0.5) * s * 0.4 + (Math.abs(x) / 128) * 10, turn: rnd() * 90, tint: Math.floor(rnd() * 4) });
        }
      }
      return out;
    };
    let lo = 8, hi = 80;
    for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (points(mid).length >= n) lo = mid; else hi = mid; }
    return { size: lo, points: points(lo).slice(0, n) };
  }

  /* days: [{ day, petals: ['done' | ...], lucky, today, future }] */
  function branch(days) {
    const { size, points } = cluster(days.length);
    const r = size * 0.0046;
    const flowers = days.map((d, i) => {
      const p = points[i];
      const count = d.lucky ? 5 : 4;
      const kind = (k) => (d.future ? 'f' : k >= 4 ? (d.petals.every((x) => x === 'done' || x === 'before') ? 'o' : 'c') : { done: 'o', before: 'p', half: 'h', due: 'h' }[d.petals[k]] || 'c');
      const petals = Array.from({ length: count }, (_, k) => `<use href="#mini" class="${kind(k)}" transform="rotate(${45 + (k * 360) / count})"/>`).join('');
      return `<g class="day t${p.tint}${d.today ? ' today' : ''}${d.future ? ' future' : ''}" data-day="${d.day}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.turn.toFixed(0)}) scale(${r.toFixed(4)})">${petals}<circle r="16"/></g>`;
    });
    return `<svg id="branch" viewBox="-160 -30 320 440" data-act="branch" role="img" aria-label="ענף הלילך: פרח לכל יום">
      <defs><path id="mini" d="${PETAL}"/></defs>
      <path class="stem" d="M4 408C-4 372 6 340 0 150"/>
      <path class="green" d="M2 372C40 330 104 330 132 356C108 392 48 404 2 372Z"/><path class="rib" d="M8 372C50 356 92 350 122 356"/>
      <path class="green" d="M0 390C-34 344 -98 338 -130 362C-104 402 -44 416 0 390Z"/><path class="rib" d="M-6 388C-46 368 -88 360 -120 363"/>
      ${flowers.join('')}</svg>`;
  }

  self.Flower = { big, branch };
})();
