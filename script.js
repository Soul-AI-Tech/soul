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
  document.querySelectorAll('svg.orb').forEach((old, n) => {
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
