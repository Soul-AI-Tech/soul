// Motion and interaction. Everything on the pages reads and works without this file.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // The voice wave moves on its own and swells under the pointer.
  const wave = document.querySelector('.wave');
  if (wave) {
    const paths = [...wave.children];
    let t = 0, at = 760, goal = 760, lift = 1, liftGoal = 1, seen = true, raf = 0;
    const draw = () => paths.forEach((p, i) => {
      const k = i / (paths.length - 1);
      let d = '';
      for (let x = 0; x <= 1200; x += 10) {
        const swell = Math.exp(-(((x - at - 60 * Math.sin(k * 3)) / 230) ** 2)) * 170 * lift;
        const y = 300 + (k - .5) * 150 + swell * Math.sin(x / 48 + k * 3.4 - t) * (1 - Math.abs(k - .5));
        d += (x ? 'L' : 'M') + x + ' ' + y.toFixed(1);
      }
      p.setAttribute('d', d);
    });
    const tick = () => { t += .018; at += (goal - at) * .05; lift += (liftGoal - lift) * .05; draw(); raf = requestAnimationFrame(tick); };
    const sync = () => {
      cancelAnimationFrame(raf);
      if (seen && !still.matches) raf = requestAnimationFrame(tick);
    };
    const hero = wave.parentElement;
    hero.addEventListener('pointermove', e => {
      if (still.matches) return;
      goal = new DOMPoint(e.clientX, e.clientY).matrixTransform(wave.getScreenCTM().inverse()).x;
      liftGoal = 1.25;
    });
    hero.addEventListener('pointerleave', () => { goal = 760; liftGoal = 1; });
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }).observe(hero);
    still.addEventListener('change', sync);
  }

  // Sections ease in as they are reached.
  const parts = document.querySelectorAll('.asks h2, .asks li, .asks > p, .card, details, .band p, .label > div');
  if (!still.matches) {
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px' });
    parts.forEach(el => {
      el.style.setProperty('--d', [...el.parentElement.children].indexOf(el) * 70 + 'ms');
      el.classList.add('reveal');
      io.observe(el);
    });
    // Once shown, hand the element back to its own hover styles.
    addEventListener('transitionend', e => { if (e.target.classList.contains('in') && e.propertyName === 'translate') e.target.classList.remove('reveal', 'in'); });
  }

  // Review card: try accepting or rejecting the example edit.
  const review = document.querySelector('[data-review]');
  if (review) {
    const say = review.querySelector('output'), undo = review.querySelector('[data-state=""]');
    review.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const s = b.dataset.state;
      review.dataset.review = s;
      say.textContent = s === 'yes' ? 'Accepted. The plan would now say 10 March.' : s === 'no' ? 'Rejected. The plan stays at 3 March.' : 'Waiting for a person to review it.';
      review.querySelectorAll('button').forEach(x => x.hidden = x === undo ? !s : !!s);
    }));
  }
})();

// 3D pieces and larger animations. Drawn here, no libraries.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; e.setAttribute('aria-hidden', 'true'); return e; };
  const S = 'M52 22H40a14 14 0 0 0 0 28h16a14 14 0 0 1 0 28H26';
  const visible = (node, run) => new IntersectionObserver(([e]) => run(e.isIntersecting)).observe(node);

  // Opening screen: framing lines and a count, once per visit.
  let seen = true;
  try { seen = sessionStorage.getItem('soul-intro'); sessionStorage.setItem('soul-intro', '1'); } catch (e) {}
  if (!still && !seen) {
    const load = el('div', 'loader', `<div class="box"><svg viewBox="14 10 72 80"><path d="${S}"/><circle cx="74" cy="22" r="8"/></svg></div><output>0%</output>`);
    document.body.append(load);
    const n = load.querySelector('output'), t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / 1100);
      n.textContent = Math.round(p * 100) + '%';
      if (p < 1) requestAnimationFrame(step); else load.classList.add('done');
    };
    requestAnimationFrame(step);
    setTimeout(() => load.remove(), 2000);
  }

  // The Spark S as a solid object: stacked slices that turn toward the pointer.
  const hero = document.querySelector('.hero');
  if (hero) {
    const N = 22;
    const mark = el('div', 'mark3d', '<div class="spin">' + Array.from({ length: N }, (_, i) =>
      `<svg viewBox="14 10 72 80" class="${i === N - 1 ? 'face' : ''}" style="transform:translateZ(${(i - N / 2) * 3}px)"><path d="${S}"/><circle cx="74" cy="22" r="8"/></svg>`).join('') + '</div>');
    hero.append(mark);
    const spin = mark.firstChild;
    let x = 0, y = 0, gx = 0, gy = 0, on = true, raf = 0;
    const tick = t => {
      x += (gx - x) * .06; y += (gy - y) * .06;
      spin.style.transform = `rotateX(${-y * 24}deg) rotateY(${Math.sin(t / 1600) * 28 + x * 36}deg)`;
      raf = requestAnimationFrame(tick);
    };
    if (still) spin.style.transform = 'rotateY(-24deg)';
    else {
      addEventListener('pointermove', e => { gx = e.clientX / innerWidth - .5; gy = e.clientY / innerHeight - .5; });
      visible(hero, v => { if (v === on && raf) return; on = v; cancelAnimationFrame(raf); raf = v ? requestAnimationFrame(tick) : 0; });
    }
  }

  // The looped ring, turning in three dimensions.
  document.querySelectorAll('.split:not(#before):not(#during):not(#after) svg.orb').forEach((old, n) => {
    const c = el('canvas', 'orb'); c.width = c.height = 640;
    old.replaceWith(c);
    const g = c.getContext('2d');
    let raf = 0, a = n * 1.7;
    const draw = () => {
      g.clearRect(0, 0, 640, 640);
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(a * .6 + .5), sb = Math.sin(a * .6 + .5);
      for (let j = 0; j < 22; j++) {
        const v = j / 22 * Math.PI * 2;
        g.beginPath();
        for (let i = 0; i <= 120; i++) {
          const u = i / 120 * Math.PI * 2;
          const r = 1 + .42 * Math.cos(v + u * 3);
          let px = r * Math.cos(u), py = r * Math.sin(u), pz = .42 * Math.sin(v + u * 3);
          [px, pz] = [px * ca - pz * sa, px * sa + pz * ca];
          [py, pz] = [py * cb - pz * sb, py * sb + pz * cb];
          const k = 190 * 4 / (4 + pz);
          g[i ? 'lineTo' : 'moveTo'](320 + px * k, 320 + py * k);
        }
        g.strokeStyle = `rgba(255,106,61,${.25 + .5 * (j / 22)})`;
        g.stroke();
      }
    };
    const tick = () => { a += .006; draw(); raf = requestAnimationFrame(tick); };
    draw();
    if (!still) visible(c, v => { cancelAnimationFrame(raf); if (v) raf = requestAnimationFrame(tick); });
  });

  // A running band of what a meeting leaves behind.
  const words = ['Decisions', 'Action items', 'Open questions', 'Proposed edits'];
  const run = words.map(w => `<span>${w}</span><i></i>`).join('');
  document.querySelector('.hero')?.after(el('div', 'marquee', `<div>${run.repeat(4)}</div>`));

  // A mosaic of shapes that turn over, one at a time.
  const anchor = document.querySelector('.split');
  if (anchor && document.querySelector('.asks')) {
    const shapes = ['sq', 'dot', 'tri', 'arch', 'dia', 'none'], tones = ['#FF6A3D', '#F6F4EE', '#FFB08F', '#5C5A55', '#2C2C34'];
    const pick = a => a[Math.floor(Math.random() * a.length)];
    const wall = el('div', 'mosaic', Array.from({ length: 36 }, () => `<b class="${pick(shapes)}" style="--c:${pick(tones)}"></b>`).join(''));
    anchor.before(wall);
    const tiles = [...wall.children];
    const flip = t => { t.classList.add('turn'); setTimeout(() => { t.className = pick(shapes); t.style.setProperty('--c', pick(tones)); }, 300); };
    let timer = 0;
    wall.addEventListener('pointerover', e => { if (e.target !== wall && !still) flip(e.target); });
    if (!still) visible(wall, v => { clearInterval(timer); if (v) timer = setInterval(() => flip(pick(tiles)), 260); });
  }

  // Cards lean toward the pointer.
  if (!still && matchMedia('(hover: hover)').matches) document.querySelectorAll('.card').forEach(card => {
    card.addEventListener('pointermove', e => {
      const r = card.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5;
      card.style.transform = `perspective(800px) rotateX(${-py * 9}deg) rotateY(${px * 11}deg)`;
      card.style.setProperty('--mx', (px + .5) * 100 + '%'); card.style.setProperty('--my', (py + .5) * 100 + '%');
    });
    card.addEventListener('pointerleave', () => card.style.transform = '');
  });
})();

// Before, during and after a meeting each have their own animation.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2, ember = a => `rgba(255,106,61,${a})`, paper = a => `rgba(246,244,238,${a})`;
  // tilt a 3D point and project it onto the 640px canvas
  const project = (x, y, z, turn, tilt) => {
    [x, z] = [x * Math.cos(turn) - z * Math.sin(turn), x * Math.sin(turn) + z * Math.cos(turn)];
    [y, z] = [y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)];
    const k = 4 / (4 + z);
    return [320 + x * k * 200, 320 + y * k * 200, k];
  };
  const line = (g, pts, style, width = 1.5) => {
    g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
    g.strokeStyle = style; g.lineWidth = width; g.stroke();
  };
  const dot = (g, [x, y, k], r, style) => { g.beginPath(); g.arc(x, y, r * k, 0, TAU); g.fillStyle = style; g.fill(); };
  const circle = (r, y, turn, tilt) => Array.from({ length: 73 }, (_, i) => project(Math.cos(i / 72 * TAU) * r, y, Math.sin(i / 72 * TAU) * r, turn, tilt));

  const scenes = {
    // Joining: the bot spirals in along its orbit and takes a seat in the call.
    before(g, t) {
      const turn = t * .12, tilt = -.62;
      line(g, circle(.55, 0, turn, tilt), paper(.6), 2);
      [1, 1.35].forEach(r => line(g, circle(r, 0, turn, tilt), ember(.25)));
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * TAU;
        dot(g, project(Math.cos(a) * .55, 0, Math.sin(a) * .55, turn, tilt), 17, paper(1));
      }
      const p = (t / 4) % 1, ease = 1 - (1 - Math.min(1, p * 1.35)) ** 3;
      const at = q => { const r = 1.5 - .95 * q, a = TAU * (.125 + 1.5 * (1 - q)); return project(Math.cos(a) * r, 0, Math.sin(a) * r, turn, tilt); };
      line(g, Array.from({ length: 30 }, (_, i) => at(Math.max(0, ease - i * .012))), ember(.8), 4);
      dot(g, at(ease), 22, ember(1));
      if (p > .74) line(g, circle(.55 + (p - .74) * 2.6, 0, turn, tilt), ember(1 - (p - .74) / .26), 3);
    },
    // Listening: a globe of rings that ripples as people speak.
    during(g, t) {
      const speak = .5 + .5 * Math.sin(t * 2.3) * Math.sin(t * .9);
      for (let j = 1; j < 16; j++) {
        const lat = j / 16 * Math.PI;
        line(g, Array.from({ length: 91 }, (_, i) => {
          const a = i / 90 * TAU, r = 1.15 * (1 + .2 * speak * Math.sin(a * 6 + t * 4) * Math.sin(lat * 5 - t * 3));
          return project(Math.sin(lat) * Math.cos(a) * r, Math.cos(lat) * r, Math.sin(lat) * Math.sin(a) * r, t * .25, -.35);
        }), ember(.2 + .6 * Math.sin(lat)));
      }
    },
    // Sorting: scattered notes settle into a checklist and get ticked.
    after(g, t) {
      const p = (t / 7) % 1, fade = Math.min(1, (1 - p) * 9, p * 9);
      const turn = Math.sin(t * .5) * .35;
      for (let row = 0; row < 4; row++) {
        const q = Math.min(1, Math.max(0, p * 2.6 - row * .18)), e = q * q * (3 - 2 * q), m = 1 - e;
        const ox = Math.sin(row * 7.3) * .9 * m, oy = (row - 1.5) * .55 + Math.cos(row * 4.1) * .7 * m, oz = Math.sin(row * 2.9) * 1.1 * m, spin = (row % 2 ? 1 : -1) * 2.2 * m;
        const at = (x, y) => project(ox + x * Math.cos(spin) - y * Math.sin(spin), oy + x * Math.sin(spin) + y * Math.cos(spin), oz, turn, -.18);
        line(g, [at(-1.2, -.2), at(1.2, -.2), at(1.2, .2), at(-1.2, .2), at(-1.2, -.2)], paper(.45 * fade), 2);
        line(g, [at(-.6, 0), at(.95 - row % 2 * .35, 0)], paper(.8 * fade), 6);
        const done = p > .5 + row * .08;
        if (done) line(g, [at(-1.05, 0), at(-.95, .09), at(-.78, -.1)], ember(fade), 7);
        else dot(g, at(-.92, 0), 8, ember(.5 * fade));
      }
    }
  };
  // the moment each shows when motion is turned off
  const rest = { before: 3.4, during: 1, after: 6 };

  Object.entries(scenes).forEach(([id, scene]) => {
    const old = document.querySelector(`#${id} svg.orb`);
    if (!old) return;
    const c = document.createElement('canvas');
    c.className = 'orb scene'; c.width = c.height = 640; c.setAttribute('aria-hidden', 'true');
    old.replaceWith(c);
    const g = c.getContext('2d');
    g.lineJoin = g.lineCap = 'round';
    const draw = t => { g.clearRect(0, 0, 640, 640); scene(g, t); };
    if (still) return draw(rest[id]);
    let raf = 0, t0 = 0;
    new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf);
      if (!e.isIntersecting) return;
      const tick = now => { t0 ||= now; draw((now - t0) / 1000); raf = requestAnimationFrame(tick); };
      raf = requestAnimationFrame(tick);
    }).observe(c);
  });
})();

// Founder booking: paste the public booking page link here to show the section.
(() => {
  const BOOKING_URL = 'https://calendar.app.google/Nbzjtdr2pnFAzxAaA';
  const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  document.querySelectorAll('.meet').forEach(m => {
    const a = m.querySelector('[data-book]');
    if (BOOKING_URL) a.href = BOOKING_URL;
    else if (local) a.textContent = 'Booking link goes here';
    m.hidden = !BOOKING_URL && !local;
  });
})();

// Arriving from the other page: start at the top and glide to the section.
addEventListener('load', () => {
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (!target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (performance.getEntriesByType('navigation')[0]?.type !== 'navigate') return;
  scrollTo({ top: 0, behavior: 'instant' });
  setTimeout(() => target.scrollIntoView({ behavior: 'smooth' }), 350);
});
