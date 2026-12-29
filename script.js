// Motion and interaction. Everything on the pages reads and works without this file.
(() => {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const isStill = () => motion.matches;
  const onMotionChange = (fn) => motion.addEventListener('change', fn);
  // Only pass static, trusted markup to html; never interpolate untrusted input.
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (html) e.innerHTML = html;
    e.setAttribute('aria-hidden', 'true');
    return e;
  };
  const S = 'M52 22H40a14 14 0 0 0 0 28h16a14 14 0 0 1 0 28H26';
  const visible = (node, run) => new IntersectionObserver(([e]) => run(e.isIntersecting)).observe(node);

  // Opening screen: framing lines and a count, once per visit.
  let introSeen = true;
  try { introSeen = sessionStorage.getItem('soul-intro'); sessionStorage.setItem('soul-intro', '1'); } catch {}
  if (!isStill() && !introSeen) {
    const load = el('div', 'loader', `<div class="box"><svg viewBox="14 10 72 80"><path d="${S}"/><circle cx="74" cy="22" r="8"/></svg></div><output>0%</output>`);
    const blocked = [...document.body.children].map((node) => [node, node.inert]);
    blocked.forEach(([node]) => { node.inert = true; });
    document.body.append(load);
    const n = load.querySelector('output');
    let t0 = 0;
    let raf = 0;
    let removed = false;
    let fallback = 0;
    const unblock = () => blocked.forEach(([node, prev]) => { node.inert = prev; });
    const remove = () => {
      if (removed) return;
      removed = true;
      cancelAnimationFrame(raf);
      clearTimeout(fallback);
      unblock();
      load.remove();
    };
    const finish = () => {
      if (removed || load.classList.contains('done')) return;
      unblock();
      if (isStill()) return remove();
      load.classList.add('done');
      load.addEventListener('transitionend', (e) => {
        if (e.target === load && e.propertyName === 'translate') remove();
      });
      fallback = setTimeout(remove, 1000);
    };
    const step = (now) => {
      if (removed) return;
      if (isStill()) return remove();
      t0 ||= now;
      const p = Math.max(0, Math.min(1, (now - t0) / 1100));
      n.textContent = Math.round(p * 100) + '%';
      if (p < 1) raf = requestAnimationFrame(step);
      else finish();
    };
    raf = requestAnimationFrame(step);
    onMotionChange(() => { if (isStill()) remove(); });
  }

  // The voice wave moves on its own and swells under the pointer.
  const waveFallback = document.querySelector('.wave');
  if (waveFallback) {
    const c = el('canvas', 'wave');
    const g = c.getContext('2d');
    if (g) {
      const hero = waveFallback.parentElement;
      waveFallback.replaceWith(c);
      const LINE_COUNT = 26;
      const VIEW_W = 1200;
      const VIEW_H = 600;
      let t = 0, at = 760, goal = 760, lift = 1, liftGoal = 1;
      let seen = true, raf = 0, last = 0;
      let scale = 1, ox = 0, rect = null, rectDirty = true;
      const readRect = () => { rect = hero.getBoundingClientRect(); rectDirty = false; };
      const draw = () => {
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, c.width, c.height);
        g.restore();
        g.beginPath();
        for (let i = 0; i < LINE_COUNT; i++) {
          const k = i / (LINE_COUNT - 1);
          const base = 300 + (k - .5) * 150;
          const amp = 1 - Math.abs(k - .5);
          const shift = at + 60 * Math.sin(k * 3);
          const phase = k * 3.4 - t;
          for (let x = 0; x <= VIEW_W; x += 10) {
            const swell = Math.exp(-(((x - shift) / 230) ** 2)) * 170 * lift;
            const y = base + swell * Math.sin(x / 48 + phase) * amp;
            if (x === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
        }
        g.stroke();
      };
      const resize = () => {
        readRect();
        const dpr = Math.min(devicePixelRatio || 1, 2);
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        scale = Math.max(w / VIEW_W, h / VIEW_H);
        ox = (w - VIEW_W * scale) / 2;
        const oy = (h - VIEW_H * scale) / 2;
        g.setTransform(scale * dpr, 0, 0, scale * dpr, ox * dpr, oy * dpr);
        g.strokeStyle = '#FF6A3D';
        g.lineWidth = 1;
        draw();
      };
      const tick = (now) => {
        const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 1 / 60;
        last = now;
        const step60 = dt * 60;
        const ease = 1 - Math.pow(0.95, step60);
        t += .018 * step60;
        at += (goal - at) * ease;
        lift += (liftGoal - lift) * ease;
        draw();
        raf = requestAnimationFrame(tick);
      };
      const sync = () => {
        cancelAnimationFrame(raf);
        raf = 0;
        last = 0;
        if (seen && !isStill()) raf = requestAnimationFrame(tick);
      };
      resize();
      if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(hero);
      else addEventListener('resize', resize);
      addEventListener('scroll', () => { rectDirty = true; }, { passive: true });
      hero.addEventListener('pointermove', (e) => {
        if (isStill()) return;
        if (rectDirty || !rect) readRect();
        goal = (e.clientX - rect.left - ox) / (scale || 1);
        liftGoal = 1.25;
      });
      hero.addEventListener('pointerleave', () => { goal = 760; liftGoal = 1; });
      visible(hero, (v) => { seen = v; sync(); });
      onMotionChange(sync);
    }
  }

  // Sections ease in as they are reached.
  const parts = document.querySelectorAll('.asks h2, .asks li, .asks > p, .card, details, .band p, .label > div');
  if (!isStill()) {
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px' });
    const revealNow = (node) => {
      io.unobserve(node);
      node.classList.remove('reveal', 'in');
    };
    parts.forEach((node) => {
      node.style.setProperty('--d', [...node.parentElement.children].indexOf(node) * 70 + 'ms');
      node.classList.add('reveal');
      node.addEventListener('focusin', () => revealNow(node), { once: true });
      io.observe(node);
    });
    // Once shown, hand the element back to its own hover styles.
    addEventListener('transitionend', (e) => {
      if (e.target.classList.contains('in') && e.propertyName === 'translate') {
        e.target.classList.remove('reveal', 'in');
      }
    });
    onMotionChange(() => {
      if (!isStill()) return;
      io.disconnect();
      parts.forEach((node) => node.classList.remove('reveal', 'in'));
    });
  }

  // Review card: try accepting or rejecting the example edit.
  const review = document.querySelector('[data-review]');
  if (review) {
    const say = review.querySelector('output');
    const undo = review.querySelector('[data-state=""]');
    const accept = review.querySelector('[data-state="yes"]');
    review.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const s = b.dataset.state;
      review.dataset.review = s;
      say.textContent = s === 'yes' ? 'Accepted. The plan would now say 10 March.' : s === 'no' ? 'Rejected. The plan stays at 3 March.' : 'Waiting for a person to review it.';
      review.querySelectorAll('button').forEach((x) => { x.hidden = x === undo ? !s : !!s; });
      if (s) undo?.focus();
      else accept?.focus();
    }));
  }

  // The Spark S as a solid object: stacked slices that turn toward the pointer.
  const hero = document.querySelector('.hero');
  if (hero) {
    const N = 12;
    const mark = el('div', 'mark3d', '<div class="spin">' + Array.from({ length: N }, (_, i) =>
      `<svg viewBox="14 10 72 80" class="${i === N - 1 ? 'face' : ''}" style="transform:translateZ(${(i - (N - 1) / 2) * 5}px)"><path d="${S}"/><circle cx="74" cy="22" r="8"/></svg>`).join('') + '</div>');
    hero.append(mark);
    const spin = mark.firstChild;
    let x = 0, y = 0, gx = 0, gy = 0, inView = true, raf = 0, last = 0;
    const tick = (t) => {
      const dt = last ? Math.min(0.05, Math.max(0, (t - last) / 1000)) : 1 / 60;
      last = t;
      const ease = 1 - Math.pow(0.94, dt * 60);
      x += (gx - x) * ease;
      y += (gy - y) * ease;
      spin.style.transform = `rotateX(${-y * 24}deg) rotateY(${Math.sin(t / 1600) * 28 + x * 36}deg)`;
      raf = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      if (isStill()) spin.style.transform = 'rotateY(-24deg)';
      else if (inView) raf = requestAnimationFrame(tick);
    };
    addEventListener('pointermove', (e) => {
      if (isStill()) return;
      gx = e.clientX / (innerWidth || 1) - .5;
      gy = e.clientY / (innerHeight || 1) - .5;
    });
    visible(hero, (v) => { inView = v; sync(); });
    onMotionChange(sync);
  }

  // The looped ring, turning in three dimensions.
  document.querySelectorAll('.split:not([data-scene]) .orb').forEach((old, n) => {
    const c = el('canvas', 'orb');
    c.width = c.height = 640;
    const g = c.getContext('2d');
    if (!g) return;
    old.replaceWith(c);
    let raf = 0, a = n * 1.7, inView = false, last = 0;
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
    const tick = (now) => {
      const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 1 / 60;
      last = now;
      a += 0.36 * dt;
      draw();
      raf = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      if (inView && !isStill()) raf = requestAnimationFrame(tick);
    };
    draw();
    visible(c, (v) => { inView = v; sync(); });
    onMotionChange(sync);
  });

  // A running band of what a meeting leaves behind.
  const words = ['Decisions', 'Action items', 'Open questions', 'Proposed edits'];
  const run = words.map((w) => `<span>${w}</span><i></i>`).join('');
  document.querySelector('.hero')?.after(el('div', 'marquee', `<div>${run.repeat(4)}</div>`));

  // A mosaic of shapes that turn over, one at a time.
  const anchor = document.querySelector('.split');
  if (anchor && document.querySelector('.asks')) {
    const shapes = ['sq', 'dot', 'tri', 'arch', 'dia', 'none'];
    const tones = ['#FF6A3D', '#F6F4EE', '#FFB08F', '#5C5A55', '#2C2C34'];
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const wall = el('div', 'mosaic', Array.from({ length: 36 }, () => `<b class="${pick(shapes)}" style="--c:${pick(tones)}"></b>`).join(''));
    anchor.before(wall);
    const tiles = [...wall.children];
    const flipping = new Set();
    const pending = new Set();
    let timer = 0, inView = false;
    const clearPending = () => {
      for (const id of pending) clearTimeout(id);
      pending.clear();
      flipping.clear();
      tiles.forEach((t) => t.classList.remove('turn'));
    };
    const flip = (t) => {
      if (!t || flipping.has(t) || isStill()) return;
      flipping.add(t);
      t.classList.add('turn');
      const id = setTimeout(() => {
        pending.delete(id);
        t.className = pick(shapes);
        t.style.setProperty('--c', pick(tones));
        flipping.delete(t);
      }, 300);
      pending.add(id);
    };
    const sync = () => {
      clearInterval(timer);
      timer = 0;
      if (inView && !isStill()) {
        timer = setInterval(() => {
          const shown = tiles.filter((t) => t.offsetParent !== null);
          if (shown.length) flip(pick(shown));
        }, 260);
      } else {
        clearPending();
      }
    };
    wall.addEventListener('pointerover', (e) => {
      if (e.target !== wall && e.target.parentElement === wall && !isStill()) flip(e.target);
    });
    visible(wall, (v) => { inView = v; sync(); });
    onMotionChange(sync);
  }

  // Cards lean toward the pointer.
  if (matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.card').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        if (isStill()) return;
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / (r.width || 1) - .5;
        const py = (e.clientY - r.top) / (r.height || 1) - .5;
        card.style.transform = `perspective(800px) rotateX(${-py * 9}deg) rotateY(${px * 11}deg)`;
        card.style.setProperty('--mx', (px + .5) * 100 + '%');
        card.style.setProperty('--my', (py + .5) * 100 + '%');
      });
      card.addEventListener('pointerleave', () => { card.style.transform = ''; });
      onMotionChange(() => { if (isStill()) card.style.transform = ''; });
    });
  }

  // Before, during and after a meeting each have their own animation.
  const TAU = Math.PI * 2;
  const ember = (a) => `rgba(255,106,61,${a})`;
  const paper = (a) => `rgba(246,244,238,${a})`;
  const trig = (turn, tilt) => ({ ct: Math.cos(turn), st: Math.sin(turn), cl: Math.cos(tilt), sl: Math.sin(tilt) });
  // tilt a 3D point and project it onto the 640px canvas using precomputed trig values
  const project = (x, y, z, { ct, st, cl, sl }) => {
    [x, z] = [x * ct - z * st, x * st + z * ct];
    [y, z] = [y * cl - z * sl, y * sl + z * cl];
    const k = 4 / (4 + z);
    return [320 + x * k * 200, 320 + y * k * 200, k];
  };
  const line = (g, pts, style, width = 1.5) => {
    g.beginPath();
    pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
    g.strokeStyle = style;
    g.lineWidth = width;
    g.stroke();
  };
  const dot = (g, [x, y, k], r, style) => { g.beginPath(); g.arc(x, y, r * k, 0, TAU); g.fillStyle = style; g.fill(); };
  const circle = (r, y, tr) => Array.from({ length: 73 }, (_, i) => project(Math.cos(i / 72 * TAU) * r, y, Math.sin(i / 72 * TAU) * r, tr));

  const scenes = {
    // Joining: the bot spirals in along its orbit and takes a seat in the call.
    before(g, t) {
      const tr = trig(t * .12, -.62);
      line(g, circle(.55, 0, tr), paper(.6), 2);
      [1, 1.35].forEach((r) => line(g, circle(r, 0, tr), ember(.25)));
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * TAU;
        dot(g, project(Math.cos(a) * .55, 0, Math.sin(a) * .55, tr), 17, paper(1));
      }
      const p = (t / 4) % 1;
      const ease = 1 - (1 - Math.min(1, p * 1.35)) ** 3;
      const at = (q) => {
        const r = 1.5 - .95 * q;
        const a = TAU * (.125 + 1.5 * (1 - q));
        return project(Math.cos(a) * r, 0, Math.sin(a) * r, tr);
      };
      line(g, Array.from({ length: 30 }, (_, i) => at(Math.max(0, ease - i * .012))), ember(.8), 4);
      dot(g, at(ease), 22, ember(1));
      if (p > .74) line(g, circle(.55 + (p - .74) * 2.6, 0, tr), ember(1 - (p - .74) / .26), 3);
    },
    // Listening: a globe of rings that ripples as people speak.
    during(g, t) {
      const tr = trig(t * .25, -.35);
      const speak = .5 + .5 * Math.sin(t * 2.3) * Math.sin(t * .9);
      for (let j = 1; j < 16; j++) {
        const lat = j / 16 * Math.PI;
        const sinLat = Math.sin(lat);
        const cosLat = Math.cos(lat);
        const latPhase = lat * 5 - t * 3;
        line(g, Array.from({ length: 91 }, (_, i) => {
          const a = i / 90 * TAU;
          const r = 1.15 * (1 + .2 * speak * Math.sin(a * 6 + t * 4) * Math.sin(latPhase));
          return project(sinLat * Math.cos(a) * r, cosLat * r, sinLat * Math.sin(a) * r, tr);
        }), ember(.2 + .6 * sinLat));
      }
    },
    // Sorting: scattered notes settle into a checklist and get ticked.
    after(g, t) {
      const tr = trig(Math.sin(t * .5) * .35, -.18);
      const p = (t / 7) % 1;
      const fade = Math.min(1, (1 - p) * 9, p * 9);
      for (let row = 0; row < 4; row++) {
        const q = Math.min(1, Math.max(0, p * 2.6 - row * .18));
        const e = q * q * (3 - 2 * q);
        const m = 1 - e;
        const ox = Math.sin(row * 7.3) * .9 * m;
        const oy = (row - 1.5) * .55 + Math.cos(row * 4.1) * .7 * m;
        const oz = Math.sin(row * 2.9) * 1.1 * m;
        const spin = (row % 2 ? 1 : -1) * 2.2 * m;
        const cs = Math.cos(spin), ss = Math.sin(spin);
        const at = (x, y) => project(ox + x * cs - y * ss, oy + x * ss + y * cs, oz, tr);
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

  document.querySelectorAll('[data-scene]').forEach((section) => {
    const id = section.dataset.scene;
    const scene = scenes[id];
    const old = section.querySelector('.orb');
    if (!scene || !old) return;
    const c = document.createElement('canvas');
    c.className = 'orb scene';
    c.width = c.height = 640;
    c.setAttribute('aria-hidden', 'true');
    const g = c.getContext('2d');
    if (!g) return;
    old.replaceWith(c);
    g.lineJoin = g.lineCap = 'round';
    const draw = (t) => { g.clearRect(0, 0, 640, 640); scene(g, t); };
    let raf = 0, t0 = 0, inView = false;
    const sync = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (isStill()) {
        draw(rest[id]);
        return;
      }
      if (!inView) return;
      const tick = (now) => { t0 ||= now; draw((now - t0) / 1000); raf = requestAnimationFrame(tick); };
      raf = requestAnimationFrame(tick);
    };
    if (isStill()) draw(rest[id]);
    visible(c, (v) => { inView = v; sync(); });
    onMotionChange(sync);
  });

  // Founder booking: paste the public booking page link here to show booking controls.
  const BOOKING_URL = 'https://calendar.app.google/Nbzjtdr2pnFAzxAaA';
  const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  const showBooking = Boolean(BOOKING_URL || local);
  document.querySelectorAll('[data-book]').forEach((a) => {
    if (BOOKING_URL) {
      a.href = BOOKING_URL;
      a.hidden = false;
      a.removeAttribute('aria-disabled');
    } else if (local && a.closest('.meet')) {
      a.removeAttribute('href');
      a.setAttribute('aria-disabled', 'true');
      a.textContent = 'Booking link goes here';
      a.hidden = false;
    } else {
      a.removeAttribute('href');
      a.hidden = true;
    }
  });
  document.querySelectorAll('.meet').forEach((m) => { m.hidden = !showBooking; });

  // Arriving from another same-origin page: start at the top and glide unless the user scrolls first.
  let userScrolled = false;
  const markScrolled = () => { userScrolled = true; };
  ['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach((evt) => {
    addEventListener(evt, markScrolled, { once: true, passive: true });
  });
  addEventListener('load', () => {
    const target = location.hash && document.getElementById(location.hash.slice(1));
    if (!target || isStill() || userScrolled) return;
    if (performance.getEntriesByType('navigation')[0]?.type !== 'navigate') return;
    if (!document.referrer) return;
    try {
      if (new URL(document.referrer).origin !== location.origin) return;
    } catch { return; }
    scrollTo({ top: 0, behavior: 'instant' });
    setTimeout(() => {
      if (!userScrolled && !isStill()) target.scrollIntoView({ behavior: 'smooth' });
    }, 350);
  });
})();
