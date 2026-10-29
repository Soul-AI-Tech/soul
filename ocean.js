/*
 * Plain-JS port of stackedlol/ascii-sharks (MIT, see NOTICE).
 * World = fish schools + steering sharks on a follow-the-leader spine;
 * AsciiRenderer = cell rasteriser with supersampled edges. Adapted to a light page,
 * minus the red "eat" flashes and the seabed dots.
 */
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const randInt = (lo, hi) => Math.floor(rand(lo, hi + 1));
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
function angleDiff(a, b) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const K1 = 1 / 260, K2 = 1 / 310, K3 = 1 / 190, CURRENT_SCALE = 3400;
function current(x, y, t, out) {                      // divergence-free ocean current
  const a = x * K1 + t * 0.07, b = y * K2 - t * 0.05, c = (x + y) * K3 + t * 0.11;
  out.x = (-K2 * Math.sin(a) * Math.sin(b) + 0.5 * K3 * Math.cos(c)) * CURRENT_SCALE;
  out.y = (-K1 * Math.cos(a) * Math.cos(b) - 0.5 * K3 * Math.cos(c)) * CURRENT_SCALE;
  return out;
}

// ───────────────────────────── species (fish) ─────────────────────────────
const SPECIES = [
  { cruise: 36, maxSpeed: 64, minSpeed: 18, weight: 3, schoolSize: [18, 28], spacing: [1.8, 1.1], align: 1.6, cohesion: 1.6, jitter: 40, mill: 70, verticalDrag: 0.5 },
  { cruise: 46, maxSpeed: 78, minSpeed: 22, weight: 3, schoolSize: [20, 32], spacing: [1.5, 1], align: 3.2, cohesion: 0.45, jitter: 30, mill: 0, verticalDrag: 1.4 },
  { cruise: 40, maxSpeed: 70, minSpeed: 20, weight: 3, schoolSize: [12, 20], spacing: [2, 1.1], align: 2.4, cohesion: 1.1, jitter: 35, mill: 0, verticalDrag: 1.6 },
  { cruise: 32, maxSpeed: 60, minSpeed: 16, weight: 2, schoolSize: [5, 9], spacing: [2.6, 1.3], align: 2, cohesion: 0.9, jitter: 25, mill: 0, verticalDrag: 2 },
  { cruise: 26, maxSpeed: 56, minSpeed: 10, weight: 1, schoolSize: [8, 12], spacing: [1.4, 1.1], align: 0.35, cohesion: 1.4, jitter: 110, mill: 0, verticalDrag: 0.3 },
];
const TOTAL_WEIGHT = SPECIES.reduce((s, x) => s + x.weight, 0);
function pickSpecies() {
  let r = Math.random() * TOTAL_WEIGHT;
  for (let i = 0; i < SPECIES.length; i++) { r -= SPECIES[i].weight; if (r <= 0) return i; }
  return 0;
}

// ───────────────────────────── world ─────────────────────────────
const SHARK_NODES = 20;
const FISH_COUNT = 0;                                  // raise (e.g. 80) to bring the schools back
// kinds: classic | hammerhead | tiger | zebra | greathammer | mako | thresher | nurse
const DEFAULT_SHARKS = [
  { kind: 'hammerhead', size: 1 },
  { kind: 'classic', size: 0.7 },
  { kind: 'greathammer', size: 0.84 },
  { kind: 'tiger', size: 0.77 },
];
const FISH_SEPARATION_K = 420, FISH_ALIGN_K = 1.4, FISH_COHESION_K = 1, FISH_FLEE_K = 1100, BLIND_COS = -0.6;

class World {
  constructor(sharkSpecs = DEFAULT_SHARKS) {
    this.sharkSpecs = sharkSpecs;
    this.width = 0; this.height = 0; this.time = 0;
    this.fish = []; this.sharks = []; this.events = [];
    this.pointer = { x: 0, y: 0, active: false };
    this.perception = 60; this.sepX = []; this.sepY = []; this.foreignSep = 40;
    this.bucketCols = 0; this.bucketRows = 0;
    this.bucketHead = new Int32Array(0); this.bucketCount = new Uint16Array(0); this.bucketNext = new Int32Array(0);
    this.lastSpawn = 0; this.tmp = { x: 0, y: 0 };
  }
  resize(width, height, cellW, cellH) {
    const first = this.width === 0;
    this.width = width; this.height = height;
    this.sepX = SPECIES.map(sp => sp.spacing[0] * cellW);
    this.sepY = SPECIES.map(sp => sp.spacing[1] * cellH);
    this.perception = Math.max(cellH * 3, cellW * 5.5);
    this.foreignSep = cellW * 3;
    if (first || this.fish.length === 0) { this.seed(); return; }
    for (const f of this.fish) { f.x = clamp(f.x, 0, width); f.y = clamp(f.y, 0, height); }
  }
  seed() {
    const W = this.width, H = this.height, minSide = Math.min(W, H);
    const baseLength = clamp(minSide * 0.52, 200, 560);
    const n = this.sharkSpecs.length;
    this.sharks = [];
    for (let i = 0; i < n; i++) {
      const { kind, size } = this.sharkSpecs[i];
      const length = baseLength * size;
      const orbitRadius = minSide * rand(0.28, 0.4);
      const a = (i / n) * TAU + rand(-0.4, 0.4);
      const orbitDir = i % 2 === 0 ? 1 : -1;
      const x = W / 2 + Math.cos(a) * orbitRadius * (W / minSide) * 0.9;
      const y = H / 2 + Math.sin(a) * orbitRadius;
      const heading = a + (orbitDir * Math.PI) / 2;
      const nodes = new Float32Array(SHARK_NODES * 2), seg = length / (SHARK_NODES - 1);
      for (let k = 0; k < SHARK_NODES; k++) { nodes[k * 2] = x - Math.cos(heading) * seg * k; nodes[k * 2 + 1] = y - Math.sin(heading) * seg * k; }
      this.sharks.push({ id: i + 1, kind, length, nodes, heading, speed: 30, phase: rand(0, TAU), turn: 0, hunger: rand(0.25, 0.75),
        wander: 0, orbitDir, orbitRadius, target: null, retargetAt: 0, depth: size });
    }
    this.sharks.sort((a, b) => a.length - b.length);     // far sharks draw first
    const total = FISH_COUNT;                            // 0: the reference has no fish, so sharks just patrol around the headline
    this.fish = [];
    while (this.fish.length < total) {
      const species = pickSpecies(), sp = SPECIES[species];
      const size = Math.min(randInt(sp.schoolSize[0], sp.schoolSize[1]), total - this.fish.length);
      const millDir = Math.random() < 0.5 ? 1 : -1;
      const cx = rand(W * 0.06, W * 0.94), cy = rand(H * 0.08, H * 0.92);
      const dir = (Math.random() < 0.5 ? 0 : Math.PI) + rand(-0.5, 0.5);
      for (let k = 0; k < size; k++) {
        this.fish.push({ x: cx + rand(-1, 1) * this.sepX[species] * Math.sqrt(size), y: cy + rand(-1, 1) * this.sepY[species] * Math.sqrt(size) * 0.6,
          vx: Math.cos(dir) * sp.cruise, vy: Math.sin(dir) * sp.cruise, species, alarm: 0, alive: true, respawnAt: 0,
          phase: rand(0, TAU), turn: 0, depth: rand(0.55, 1), millDir });
      }
    }
    this.bucketNext = new Int32Array(this.fish.length);
  }
  splash(x, y) {
    this.events.push({ kind: 'splash', x, y });
    const r = 240;
    for (const f of this.fish) {
      if (!f.alive) continue;
      const dx = f.x - x, dy = f.y - y, d = Math.hypot(dx, dy);
      if (d > r || d < 1e-3) continue;
      const k = (1 - d / r) * 260;
      f.vx += (dx / d) * k; f.vy += (dy / d) * k; f.alarm = 1;
    }
  }
  step(dt) { this.time += dt; this.rebuildHash(); this.stepFish(dt); this.stepSharks(dt); this.respawn(); }
  rebuildHash() {
    const size = this.perception, pad = 2;
    this.bucketCols = Math.ceil(this.width / size) + pad * 2;
    this.bucketRows = Math.ceil(this.height / size) + pad * 2;
    const n = this.bucketCols * this.bucketRows;
    if (this.bucketHead.length !== n) { this.bucketHead = new Int32Array(n); this.bucketCount = new Uint16Array(n); }
    this.bucketHead.fill(-1); this.bucketCount.fill(0);
    if (this.bucketNext.length !== this.fish.length) this.bucketNext = new Int32Array(this.fish.length);
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i]; if (!f.alive) continue;
      const b = this.bucketOf(f.x, f.y);
      this.bucketNext[i] = this.bucketHead[b]; this.bucketHead[b] = i; this.bucketCount[b]++;
    }
  }
  bucketOf(x, y) {
    const size = this.perception;
    return clamp(Math.floor(y / size) + 2, 0, this.bucketRows - 1) * this.bucketCols + clamp(Math.floor(x / size) + 2, 0, this.bucketCols - 1);
  }
  stepFish(dt) {
    const { fish, sharks, pointer, width: W, height: H, time } = this;
    const R = this.perception, R2 = R * R, foreignSep = this.foreignSep, size = R;
    const cols = this.bucketCols, rows = this.bucketRows, head = this.bucketHead, next = this.bucketNext, cur = this.tmp;
    const calmDecay = Math.exp(-dt * 0.7), contagion = Math.min(1, dt * 6);
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i]; if (!f.alive) continue;
      const sp = SPECIES[f.species], spread = 1 + 1.8 * f.alarm;
      const sepX = this.sepX[f.species] * spread, sepY = this.sepY[f.species] * spread;
      const speed = Math.hypot(f.vx, f.vy) || 1, hx = f.vx / speed, hy = f.vy / speed;
      let ax = 0, ay = 0, sx = 0, sy = 0, avx = 0, avy = 0, cx = 0, cy = 0, n = 0, neighbourAlarm = 0;
      const bc = clamp(Math.floor(f.x / size) + 2, 0, cols - 1), br = clamp(Math.floor(f.y / size) + 2, 0, rows - 1);
      for (let r = Math.max(0, br - 1); r <= Math.min(rows - 1, br + 1); r++) {
        for (let c = Math.max(0, bc - 1); c <= Math.min(cols - 1, bc + 1); c++) {
          let j = head[r * cols + c];
          while (j !== -1) {
            if (j !== i) {
              const o = fish[j], dx = o.x - f.x, dy = o.y - f.y, d2 = dx * dx + dy * dy;
              if (d2 < R2 && d2 > 1e-6) {
                const d = Math.sqrt(d2);
                if ((dx * hx + dy * hy) / d > BLIND_COS) {
                  const qx = dx / sepX, qy = dy / sepY, q2 = qx * qx + qy * qy;
                  if (q2 < 1) { const q = Math.sqrt(q2) || 1e-3, k = (1 - q) / q; sx -= qx * k; sy -= qy * k; }
                  if (o.species === f.species) { avx += o.vx; avy += o.vy; cx += dx; cy += dy; n++; }
                  else if (d < foreignSep) { const k = ((1 - d / foreignSep) / d) * 0.6; sx -= dx * k; sy -= dy * k; }
                  if (o.alarm > neighbourAlarm) neighbourAlarm = o.alarm;
                }
              }
            }
            j = next[j];
          }
        }
      }
      ax += sx * FISH_SEPARATION_K; ay += sy * FISH_SEPARATION_K;
      if (n > 0) {
        const alignK = FISH_ALIGN_K * sp.align, cohesionK = FISH_COHESION_K * sp.cohesion * (1 - 0.8 * f.alarm);
        ax += (avx / n - f.vx) * alignK + (cx / n) * cohesionK; ay += (avy / n - f.vy) * alignK + (cy / n) * cohesionK;
        if (sp.mill > 0) {
          const cl = Math.hypot(cx, cy) || 1;
          ax += (-cy / cl) * f.millDir * sp.mill * (1 - f.alarm); ay += (cx / cl) * f.millDir * sp.mill * (1 - f.alarm);
        }
      }
      let fear = 0;
      for (const sh of sharks) {
        const fearR = sh.length * 0.6 + 60;
        let best = Infinity, bx = 0, by = 0;
        for (let k = 0; k <= 12; k += 3) {
          const nx = sh.nodes[k * 2], ny = sh.nodes[k * 2 + 1], d2 = (f.x - nx) ** 2 + (f.y - ny) ** 2;
          if (d2 < best) { best = d2; bx = nx; by = ny; }
        }
        const d = Math.sqrt(best);
        if (d >= fearR || d < 1e-3) continue;
        let w = 1 - d / fearR; w *= w;
        const awayX = (f.x - bx) / d, awayY = (f.y - by) / d, shx = Math.cos(sh.heading), shy = Math.sin(sh.heading);
        const side = shx * (f.y - sh.nodes[1]) - shy * (f.x - sh.nodes[0]) >= 0 ? 1 : -1;
        ax += (awayX * 0.7 - shy * side * 0.9) * FISH_FLEE_K * w; ay += (awayY * 0.7 + shx * side * 0.9) * FISH_FLEE_K * w;
        fear = Math.max(fear, Math.sqrt(w));
      }
      if (pointer.active) {
        const pr = 130, dx = f.x - pointer.x, dy = f.y - pointer.y, d = Math.hypot(dx, dy);
        if (d < pr && d > 1e-3) { const w = (1 - d / pr) ** 2; ax += (dx / d) * FISH_FLEE_K * w; ay += (dy / d) * FISH_FLEE_K * w; fear = Math.max(fear, Math.sqrt(w) * 0.8); }
      }
      let alarm = Math.max(f.alarm * calmDecay, fear);
      const relayed = neighbourAlarm * 0.86;
      if (relayed > alarm) alarm += (relayed - alarm) * contagion;
      f.alarm = alarm;
      const m = 36;
      if (f.x < m) ax += (m - f.x) * 7; else if (f.x > W - m) ax -= (f.x - (W - m)) * 7;
      if (f.y < m) ay += (m - f.y) * 7; else if (f.y > H - m) ay -= (f.y - (H - m)) * 7;
      current(f.x, f.y, time, cur);
      ax += cur.x * 0.5 + (Math.random() - 0.5) * sp.jitter; ay += cur.y * 0.5 + (Math.random() - 0.5) * sp.jitter;
      ay -= f.vy * sp.verticalDrag * (1 - 0.7 * f.alarm);
      const preferred = sp.cruise * (1 + 1.3 * f.alarm);
      ax += (preferred - speed) * hx * 1.6; ay += (preferred - speed) * hy * 1.6;
      const before = Math.atan2(f.vy, f.vx);
      f.vx += ax * dt; f.vy += ay * dt;
      const maxSpeed = sp.maxSpeed * (1 + 1.8 * f.alarm), s = Math.hypot(f.vx, f.vy);
      if (s > maxSpeed) { f.vx *= maxSpeed / s; f.vy *= maxSpeed / s; }
      else if (s < sp.minSpeed && s > 1e-3) { f.vx *= sp.minSpeed / s; f.vy *= sp.minSpeed / s; }
      f.turn += (angleDiff(before, Math.atan2(f.vy, f.vx)) / dt - f.turn) * Math.min(1, dt * 8);
      f.phase += dt * (7 + Math.hypot(f.vx, f.vy) * 0.12);
      f.x = clamp(f.x + f.vx * dt, -60, W + 60); f.y = clamp(f.y + f.vy * dt, -60, H + 60);
    }
  }
  stepSharks(dt) {
    const { sharks, width: W, height: H, time } = this;
    const minSide = Math.min(W, H), cxW = W / 2, cyW = H / 2;
    for (const sh of sharks) {
      const L = sh.length, nodes = sh.nodes, hx = nodes[0], hy = nodes[1];
      sh.hunger = Math.min(1, sh.hunger + dt * 0.03);
      let dx = Math.cos(sh.heading), dy = Math.sin(sh.heading);
      sh.wander = clamp(sh.wander + (Math.random() - 0.5) * dt * 3.2, -1.1, 1.1);
      dx += Math.cos(sh.heading + sh.wander) * 0.45; dy += Math.sin(sh.heading + sh.wander) * 0.45;
      if (time >= sh.retargetAt) { sh.target = this.findPrey(sh); sh.retargetAt = time + 0.45; }
      const t = sh.target;
      let hunting = false, closing = 0;
      if (t && t.alive && sh.hunger > 0.3) {
        const tx = t.x + t.vx * 0.35 - hx, ty = t.y + t.vy * 0.35 - hy, d = Math.hypot(tx, ty) || 1, w = 1.4 + 2.6 * sh.hunger;
        dx += (tx / d) * w; dy += (ty / d) * w; hunting = true; closing = clamp(1 - d / (L * 0.9), 0, 1);
      } else {                                            // patrol: a lazy circuit around the headline
        const rx = (hx - cxW) / (W / minSide), ry = hy - cyW, r = Math.hypot(rx, ry) || 1;
        const radius = sh.orbitRadius * (1 + 0.15 * Math.sin(time * 0.05 + sh.id)), radial = clamp((radius - r) / radius, -1, 1);
        dx += ((-ry / r) * sh.orbitDir + (rx / r) * radial * 0.9) * 0.55; dy += ((rx / r) * sh.orbitDir + (ry / r) * radial * 0.9) * 0.55;
      }
      for (const other of sharks) {
        if (other === sh) continue;
        for (let k = 0; k < SHARK_NODES; k += 4) {
          const ox = hx - other.nodes[k * 2], oy = hy - other.nodes[k * 2 + 1], d = Math.hypot(ox, oy), range = (L + other.length) * 0.45;
          if (d < range && d > 1e-3) { const w = (1 - d / range) * 3; dx += (ox / d) * w; dy += (oy / d) * w; }
        }
      }
      const ex = (hx - cxW) / (W * 0.3), ey = (hy - cyW) / (H * 0.24), e2 = ex * ex + ey * ey;   // keep the headline clear
      if (e2 < 1) { const e = Math.sqrt(e2) || 1e-3, w = (1 - e) * (hunting ? 1 : 2.5); dx += (ex / e) * w; dy += (ey / e) * w; }
      const over = Math.max(-hx, hx - W, -hy, hy - H);
      if (over > -L * 0.05) {
        const w = clamp((over + L * 0.05) / (L * 0.35), 0, 1) * 3.5, toX = cxW - hx, toY = cyW - hy, d = Math.hypot(toX, toY) || 1;
        dx += (toX / d) * w; dy += (toY / d) * w;
      }
      const desired = Math.atan2(dy, dx);
      const agility = Math.min(hunting ? 1.7 + closing : 0.8, sh.speed / (L * 0.22));
      const maxTurn = agility * dt, turned = clamp(angleDiff(sh.heading, desired), -maxTurn, maxTurn);
      sh.heading += turned; sh.turn += (turned / dt - sh.turn) * Math.min(1, dt * 3);
      const cruise = 30 + L * 0.04, targetSpeed = hunting ? cruise * (1.45 + closing * 1.5) : cruise;
      sh.speed += (targetSpeed - sh.speed) * Math.min(1, dt * 1.1);
      sh.phase += dt * (2 + sh.speed / 24);
      nodes[0] += Math.cos(sh.heading) * sh.speed * dt; nodes[1] += Math.sin(sh.heading) * sh.speed * dt;
      const seg = L / (SHARK_NODES - 1), maxBend = 0.16;      // follow-the-leader spine, C-bend limit per joint
      let prevAngle = sh.heading + Math.PI;
      for (let k = 1; k < SHARK_NODES; k++) {
        const px = nodes[(k - 1) * 2], py = nodes[(k - 1) * 2 + 1];
        let angle = Math.atan2(nodes[k * 2 + 1] - py, nodes[k * 2] - px);
        angle = prevAngle + clamp(angleDiff(prevAngle, angle), -maxBend, maxBend);
        nodes[k * 2] = px + Math.cos(angle) * seg; nodes[k * 2 + 1] = py + Math.sin(angle) * seg; prevAngle = angle;
      }
      if (sh.hunger > 0.15) {
        const mouthR = L * 0.05 + 8, mx = nodes[0], my = nodes[1];
        for (const f of this.fish) {
          if (!f.alive) continue;
          if ((f.x - mx) ** 2 + (f.y - my) ** 2 < mouthR * mouthR) {
            f.alive = false; f.respawnAt = time + rand(3, 8); sh.hunger = Math.max(0, sh.hunger - 0.16);
            this.events.push({ kind: 'eat', x: f.x, y: f.y });
          }
        }
      }
    }
  }
  findPrey(sh) {
    const range = sh.length * 0.9 + 160, hx = sh.nodes[0], hy = sh.nodes[1], fx = Math.cos(sh.heading), fy = Math.sin(sh.heading);
    let best = null, bestScore = Infinity, currentScore = Infinity;
    for (const f of this.fish) {
      if (!f.alive) continue;
      const dx = f.x - hx, dy = f.y - hy, d = Math.hypot(dx, dy);
      if (d > range || d < 1e-3) continue;
      const cos = (dx * fx + dy * fy) / d; if (cos < 0.2) continue;
      const score = d * (1 + (1 - cos) * 0.8) * (1 + this.bucketCount[this.bucketOf(f.x, f.y)] * 0.07);
      if (score < bestScore) { bestScore = score; best = f; }
      if (f === sh.target) currentScore = score;
    }
    if (sh.target && currentScore < bestScore * 1.3) return sh.target;
    return best;
  }
  respawn() {
    const { time, width: W, height: H } = this, due = [];
    for (const f of this.fish) if (!f.alive && f.respawnAt <= time) due.push(f);
    if (due.length === 0) return;
    if (due.length < 6 && time - this.lastSpawn < 9) return;
    this.lastSpawn = time;
    const side = randInt(0, 3), along = rand(0.15, 0.85);
    const x = side === 0 ? -20 : side === 1 ? W + 20 : along * W, y = side === 2 ? -20 : side === 3 ? H + 20 : along * H;
    const inward = Math.atan2(H / 2 - y, W / 2 - x) + rand(-0.5, 0.5), species = pickSpecies(), sp = SPECIES[species];
    const millDir = Math.random() < 0.5 ? 1 : -1;
    for (const f of due.slice(0, sp.schoolSize[1])) {
      f.alive = true; f.species = species; f.alarm = 0; f.turn = 0; f.millDir = millDir;
      f.x = x + rand(-1, 1) * this.perception; f.y = y + rand(-1, 1) * this.perception;
      f.vx = Math.cos(inward) * sp.cruise * 1.4; f.vy = Math.sin(inward) * sp.cruise * 1.4;
    }
  }
}

// ───────────────────────────── shark shapes ─────────────────────────────
const SKIN_RAMP = ':;t%SX8#@', FIN_GLYPHS = '%;tS:', RIDGE_GLYPHS = '@8%', EDGE_HEAVY = ':;', EDGE_LIGHT = ".',`", MARK_GLYPHS = '#%@';
const ACCENTS = ['#e0892c', '#e03a32', '#b44ae0', '#33c8cc', '#3cb54a', '#3150e8', '#d9c14a'];
const FLAG_BODY = 1, FLAG_EDGE = 2, FLAG_FIN = 3, FLAG_RIDGE = 4, FLAG_EYE = 5, FLAG_MARK = 6;
const SUBSAMPLES = [0.25, 0.3, 0.75, 0.3, 0.25, 0.72, 0.75, 0.72];
function classicHalfWidth(s) {
  if (s < 0.13) return 0.09 * Math.pow(Math.sin(((s / 0.13) * Math.PI) / 2), 0.95);
  if (s < 0.3) return 0.09 + 0.016 * smoothstep(0.13, 0.3, s);
  if (s < 0.84) return 0.019 + 0.087 * Math.pow(1 - (s - 0.3) / 0.54, 1.25);
  const k = (s - 0.84) / 0.16; return 0.019 * (1 - k) + 0.012 * Math.sin(k * Math.PI);
}
const SHAPES = {
  classic: { halfWidth: classicHalfWidth, pectoral: [0.15, 0.43, 0.55, 0.26], falcate: true, pelvic: [0.57, 0.65, 0.69, 0.085], caudal: 0.085, dorsal: [0.33, 0.47], secondDorsal: [0.71, 0.76], eye: [0.1, 0.14], gills: [0.19, 0.29], tint: [0.92, 0.97, 1.05] },
  hammerhead: {
    halfWidth: s => (s < 0.06 ? 0.045 : s < 0.3 ? 0.045 + 0.061 * smoothstep(0.06, 0.3, s) : classicHalfWidth(s) * 0.92),
    head: { span: 0.17, sweep: 0.035, depth: 0.09, notch: 0 }, pectoral: [0.17, 0.4, 0.5, 0.22], falcate: true, pelvic: [0.56, 0.63, 0.67, 0.075], caudal: 0.11,
    dorsal: [0.28, 0.44], secondDorsal: [0.7, 0.74], eye: null, gills: [0.16, 0.26], tint: [0.96, 0.98, 0.9] },
  tiger: {
    halfWidth: s => {
      if (s < 0.13) return 0.1 * Math.pow(Math.sin(((s / 0.13) * Math.PI) / 2), 0.45);
      if (s < 0.3) return 0.1 + 0.014 * smoothstep(0.13, 0.3, s);
      if (s < 0.84) return 0.019 + 0.095 * Math.pow(1 - (s - 0.3) / 0.54, 1.2);
      const k = (s - 0.84) / 0.16; return 0.019 * (1 - k) + 0.012 * Math.sin(k * Math.PI);
    },
    pectoral: [0.15, 0.42, 0.53, 0.25], falcate: true, pelvic: [0.57, 0.65, 0.69, 0.085], caudal: 0.095, dorsal: [0.33, 0.46], secondDorsal: [0.71, 0.75], eye: [0.08, 0.12], gills: [0.19, 0.28], tint: [1.02, 0.95, 0.84] },
  zebra: {
    halfWidth: s => {
      if (s < 0.1) return 0.075 * Math.pow(Math.sin(((s / 0.1) * Math.PI) / 2), 0.7);
      if (s < 0.28) return 0.075 + 0.025 * smoothstep(0.1, 0.28, s);
      if (s < 0.55) return 0.022 + 0.078 * Math.pow(1 - (s - 0.28) / 0.27, 1.1);
      const k = (s - 0.55) / 0.45; return 0.022 * (1 - k * k) + 0.012 * Math.sin(k * Math.PI);
    },
    pectoral: [0.12, 0.3, 0.36, 0.19], falcate: false, pelvic: [0.42, 0.48, 0.51, 0.065], caudal: 0, dorsal: [0.36, 0.44], secondDorsal: [0.49, 0.53], eye: [0.06, 0.09], gills: [0.13, 0.2], tint: [1.08, 0.97, 0.74] },
  greathammer: {
    halfWidth: s => (s < 0.05 ? 0.04 : s < 0.3 ? 0.04 + 0.07 * smoothstep(0.05, 0.3, s) : classicHalfWidth(s) * 0.95),
    head: { span: 0.21, sweep: 0.006, depth: 0.085, notch: 0.014 }, pectoral: [0.16, 0.38, 0.49, 0.24], falcate: true, pelvic: [0.55, 0.62, 0.67, 0.085], caudal: 0.13,
    dorsal: [0.24, 0.45], secondDorsal: [0.68, 0.74], eye: null, gills: [0.15, 0.25], tint: [0.86, 0.93, 1.02] },
  mako: {
    halfWidth: s => {
      if (s < 0.17) return 0.088 * Math.pow(Math.sin(((s / 0.17) * Math.PI) / 2), 1.5);
      if (s < 0.32) return 0.088 + 0.012 * smoothstep(0.17, 0.32, s);
      if (s < 0.86) return 0.014 + 0.086 * Math.pow(1 - (s - 0.32) / 0.54, 1.45);
      const k = (s - 0.86) / 0.14; return 0.014 * (1 - k) + 0.01 * Math.sin(k * Math.PI);
    },
    pectoral: [0.18, 0.4, 0.5, 0.21], falcate: true, pelvic: [0.58, 0.64, 0.68, 0.06], caudal: 0.13, dorsal: [0.34, 0.45], secondDorsal: [0.76, 0.79], eye: [0.11, 0.15], gills: [0.2, 0.3], tint: [0.78, 0.9, 1.2] },
  thresher: {
    halfWidth: s => {
      if (s < 0.08) return 0.07 * Math.pow(Math.sin(((s / 0.08) * Math.PI) / 2), 0.75);
      if (s < 0.2) return 0.07 + 0.02 * smoothstep(0.08, 0.2, s);
      if (s < 0.48) return 0.012 + 0.078 * Math.pow(1 - (s - 0.2) / 0.28, 1.3);
      const k = (s - 0.48) / 0.52; return 0.012 * (1 - k) + 0.006 * Math.sin(k * Math.PI * 0.9) + 0.002;
    },
    pectoral: [0.12, 0.27, 0.36, 0.2], falcate: true, pelvic: [0.37, 0.41, 0.44, 0.045], caudal: 0, dorsal: [0.24, 0.32], secondDorsal: [0.45, 0.47], eye: [0.05, 0.1], gills: [0.11, 0.18], tint: [1.0, 0.9, 1.08] },
  nurse: {
    halfWidth: s => {
      if (s < 0.08) return 0.085 * Math.pow(Math.sin(((s / 0.08) * Math.PI) / 2), 0.4);
      if (s < 0.3) return 0.085 + 0.02 * smoothstep(0.08, 0.3, s);
      if (s < 0.72) return 0.022 + 0.083 * Math.pow(1 - (s - 0.3) / 0.42, 1.1);
      const k = (s - 0.72) / 0.28; return 0.022 * (1 - k * k) + 0.014 * Math.sin(k * Math.PI);
    },
    pectoral: [0.16, 0.34, 0.4, 0.17], falcate: false, pelvic: [0.45, 0.52, 0.55, 0.075], caudal: 0, dorsal: [0.5, 0.58], secondDorsal: [0.63, 0.69], eye: [0.05, 0.075], gills: [0.14, 0.22], tint: [1.1, 0.96, 0.76] },
};
const KINDS = Object.keys(SHAPES);
function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by), d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy), d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

// ───────────────────────────── renderer ─────────────────────────────
const THEMES = {
  light: { bg: '#f7f7f6', grid: 'rgba(0,0,0,0.055)', skin: [150, 85], fin: [170, 55], ridge: 222, eye: 70, mark: [105, 30], edge: [190, -70],
           eyeGlyph: '#f2f3f6', markGlyph: '#d8d8dc', glyphHi: '#55565e', glyphLo: '#2c2d34', accent: 0.04, edgeAccent: 0.025, tintK: 0.45, wake: '90,110,125', wakeA: 0.3, dimK: 0.78 },
  dark:  { bg: '#000', grid: 'rgba(255,255,255,0.055)', skin: [46, 160], fin: [40, 120], ridge: 226, eye: 12, mark: [24, 22], edge: [70, 80],
           eyeGlyph: '#9aa0ad', markGlyph: '#464646', glyphHi: '#0e0f13', glyphLo: '#1b1d24', accent: 0.09, edgeAccent: 0.07, tintK: 1, wake: '110,230,255', wakeA: 0.55, dimK: 0.7 },
};
let T = THEMES[document.documentElement.dataset.theme] || THEMES.light;
const wakeStyle = l => `rgba(${T.wake},${((l + 1) / 6 * T.wakeA).toFixed(2)})`;
const FISH_ALPHAS = [0.28, 0.42, 0.58, 0.74, 0.9];

class AsciiRenderer {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false });
    this.bg = document.createElement('canvas');
    this.dpr = 1; this.width = 0; this.height = 0; this.cw = 12; this.ch = 18; this.cols = 0; this.rows = 0;
    this.fontFamily = 'ui-monospace, "SF Mono", Menlo, monospace';
    this.spine = new Float32Array(SHARK_NODES * 2); this.arc = new Float32Array(SHARK_NODES); this.arcTotal = 1;
    this.shape = SHAPES.classic; this.sharkId = 0; this.finTipLeft = 0; this.finTipRight = 0;
    this.hitFlag = 0; this.hitShade = 0; this.hitS = 0; this.hitV = 0; this.hitDist = 0;
    this.frameId = 0; this.fishBuckets = FISH_ALPHAS.map(() => []);
    this.fishStyles = FISH_ALPHAS.map(a => `rgba(52,58,72,${(a * 0.85).toFixed(2)})`);
  }
  resize(width, height, dpr) {
    const pc = this.cols, pr = this.rows;
    this.width = width; this.height = height; this.dpr = dpr;
    this.cw = clamp(Math.round(width / 124), 8, 13); this.ch = Math.round(this.cw * 1.45);
    this.cols = Math.ceil(width / this.cw); this.rows = Math.ceil(height / this.ch);
    this.canvas.width = Math.round(width * dpr); this.canvas.height = Math.round(height * dpr);
    this.bg.width = this.canvas.width; this.bg.height = this.canvas.height;
    const n = this.cols * this.rows;
    if (this.cols !== pc || this.rows !== pr) {
      this.energy = new Float32Array(n); this.energyTmp = new Float32Array(n);
      this.sharkFlag = new Uint8Array(n); this.sharkShade = new Float32Array(n); this.sharkKey = new Uint32Array(n);
      this.sharkDepth = new Float32Array(n); this.sharkKind = new Uint8Array(n); this.fishStamp = new Uint32Array(n);
    }
    const g = this.bg.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = T.bg; g.fillRect(0, 0, width, height);
    g.setTransform(1, 0, 0, 1, 0, 0); g.strokeStyle = T.grid; g.lineWidth = 1; g.beginPath();
    for (let c = 0; c <= Math.ceil(width / this.cw); c++) { const x = Math.round(c * this.cw * dpr) + 0.5; g.moveTo(x, 0); g.lineTo(x, height * dpr); }
    for (let r = 0; r <= Math.ceil(height / this.ch); r++) { const y = Math.round(r * this.ch * dpr) + 0.5; g.moveTo(0, y); g.lineTo(width * dpr, y); }
    g.stroke();
  }
  render(world, dt) {
    const { ctx, dpr, cols, ch } = this; if (cols === 0) return;
    const t = world.time;
    this.consumeEvents(world); this.rasterizeSharks(world.sharks, t); this.depositWake(world); this.diffuse(dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.bg, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.markFish(world); this.drawWake();
    ctx.font = `600 ${Math.round(ch * 0.74)}px ${this.fontFamily}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    this.drawFish(); this.drawSharks(t);
  }
  cellIndex(x, y) { const c = Math.floor(x / this.cw), r = Math.floor(y / this.ch); return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? -1 : r * this.cols + c; }
  stamp(field, x, y, radius, amount) {
    const c0 = Math.floor(x / this.cw), r0 = Math.floor(y / this.ch);
    for (let r = r0 - radius; r <= r0 + radius; r++) for (let c = c0 - radius; c <= c0 + radius; c++) {
      if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
      const d = Math.hypot(c - c0, (r - r0) * 1.4); if (d > radius + 0.5) continue;
      const i = r * this.cols + c; field[i] = Math.min(1.6, field[i] + amount * (1 - d / (radius + 1)));
    }
  }
  consumeEvents(world) {
    for (const e of world.events) this.stamp(this.energy, e.x, e.y, e.kind === 'eat' ? 3 : 6, e.kind === 'eat' ? 0.9 : 1.4);
    world.events.length = 0;
  }
  depositWake(world) {
    const e = this.energy;
    for (const f of world.fish) { if (!f.alive) continue; const i = this.cellIndex(f.x, f.y); if (i >= 0) e[i] = Math.min(1.6, e[i] + 0.012 + f.alarm * 0.03); }
    for (const sh of world.sharks) for (let k = SHARK_NODES - 6; k < SHARK_NODES; k++) {
      const i = this.cellIndex(sh.nodes[k * 2], sh.nodes[k * 2 + 1]); if (i >= 0) e[i] = Math.min(1.6, e[i] + 0.05 + sh.speed * 0.0012);
    }
    if (world.pointer.active) this.stamp(e, world.pointer.x, world.pointer.y, 1, 0.08);
  }
  diffuse(dt) {
    const { cols, rows, energy, energyTmp: tmp } = this, decay = Math.exp(-dt * 1.5);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, l = c > 0 ? energy[i - 1] : energy[i], rt = c < cols - 1 ? energy[i + 1] : energy[i];
      const u = r > 0 ? energy[i - cols] : energy[i], d = r < rows - 1 ? energy[i + cols] : energy[i];
      tmp[i] = (energy[i] * 4 + l + rt + u + d) * 0.125 * decay;
    }
    this.energy = tmp; this.energyTmp = energy;
  }
  sampleShark(px, py, L) {
    const { spine, arc } = this, N = SHARK_NODES;
    let best = Infinity, bestS = 0, bestSign = 1, bestNx = 0, bestNy = 0;
    for (let k = 0; k < N - 1; k++) {
      const ax = spine[k * 2], ay = spine[k * 2 + 1], sx = spine[(k + 1) * 2] - ax, sy = spine[(k + 1) * 2 + 1] - ay, len2 = sx * sx + sy * sy || 1;
      const u = clamp(((px - ax) * sx + (py - ay) * sy) / len2, 0, 1), qx = ax + sx * u, qy = ay + sy * u, d2 = (px - qx) ** 2 + (py - qy) ** 2;
      if (d2 < best) {
        best = d2; const len = Math.sqrt(len2);
        bestS = (arc[k] + u * len) / this.arcTotal; bestSign = sx * (py - ay) - sy * (px - ax) >= 0 ? 1 : -1;
        bestNx = (-sy / len) * bestSign; bestNy = (sx / len) * bestSign;
      }
    }
    const a = Math.sqrt(best), s = bestS, u = s * L, shape = this.shape, w = shape.halfWidth(s) * L;
    this.hitDist = a; this.hitS = s; this.hitV = a * bestSign;
    const head = shape.head;
    if (head && u < L * (head.sweep + head.depth + head.notch)) {          // cephalofoil (hammer)
      const span = L * head.span, r = a / span;
      const front = L * head.sweep * r * r + L * head.notch * Math.max(0, 1 - r / 0.14), depth = L * head.depth * (1 - 0.2 * r * r * r * r);
      if (r <= 1 && u >= front && u <= front + depth) {
        this.hitFlag = r > 0.84 ? FLAG_EYE : FLAG_BODY; this.hitShade = r > 0.84 ? 0 : 0.62 - 0.2 * r + (u < front + L * 0.012 ? 0.1 : 0); return true;
      }
    }
    if (a <= w) {
      const across = a / (w || 1), facing = (bestNx * -0.6 + bestNy * -0.8) * across;
      let shade = 0.58 - across * across * 0.42 + facing * 0.26, flag = FLAG_BODY;
      if (s > shape.dorsal[0] && s < shape.dorsal[1] && across < 0.3) { flag = FLAG_RIDGE; shade = 1; }
      else if (s > shape.secondDorsal[0] && s < shape.secondDorsal[1] && across < 0.4) shade = Math.max(shade, 0.82);
      else if (shape.eye && s > shape.eye[0] && s < shape.eye[1] && across > 0.6) { flag = FLAG_EYE; shade = 0; }
      else if (s > shape.gills[0] && s < shape.gills[1] && across > 0.58) { if (Math.floor(((s - shape.gills[0]) / (shape.gills[1] - shape.gills[0])) * 5) % 2 === 0) shade *= 0.45; }
      else if (s < 0.05) shade = Math.max(shade, 0.7);
      else if (shape === SHAPES.zebra && s > 0.08 && s < 0.55 && (across < 0.1 || Math.abs(across - 0.6) < 0.08)) shade = Math.max(shade, 0.8);
      else if (this.marked(s, a * bestSign, L, across)) flag = FLAG_MARK;
      this.hitFlag = flag; this.hitShade = shade; return true;
    }
    const tip = bestSign > 0 ? this.finTipRight : this.finTipLeft, [p0, p1, p2] = shape.pectoral;
    if (inTriangle(u, a, L * p0, 0, L * p1, 0, L * p2, tip) && !(shape.falcate && inTriangle(u, a, L * p1, 0, L * (p1 + (p2 - p1) * 0.33), tip * 0.55, L * p2, tip))) {
      this.hitFlag = this.marked(s, a * bestSign, L, 0) ? FLAG_MARK : FLAG_FIN; this.hitShade = 0.38 + 0.22 * (1 - clamp(a / tip, 0, 1)); return true;
    }
    const [v0, v1, v2, vr] = shape.pelvic;
    if (inTriangle(u, a, L * v0, 0, L * v1, 0, L * v2, L * vr) || (shape.caudal > 0 && inTriangle(u, a, L * 0.86, 0, L * 0.95, 0, L, L * shape.caudal))) {
      this.hitFlag = FLAG_FIN; this.hitShade = 0.36; return true;
    }
    return false;
  }
  marked(s, v, L, across) {
    if (this.shape === SHAPES.tiger) {
      if (s < 0.2 || s > 0.9 || across > 0.85) return false;
      const wobble = 0.35 * Math.sin((v / L) * 25 + s * 5), bar = Math.sin(s * Math.PI * 2 * 9 + wobble);
      return bar > 0.65 - 0.5 * smoothstep(0.2, 0.42, s) + 0.4 * smoothstep(0.8, 0.9, s);
    }
    if (this.shape === SHAPES.zebra) {
      if (s < 0.07) return false;
      const gu = (s * L) / (L * 0.06), gv = v / (L * 0.045), cu = Math.floor(gu), cv = Math.floor(gv);
      const jx = hash3(cu, cv, this.sharkId) * 0.5 + 0.25, jy = hash3(cu, cv, this.sharkId + 11) * 0.5 + 0.25;
      return (gu - cu - jx) ** 2 + (gv - cv - jy) ** 2 < 0.08;
    }
    return false;
  }
  rasterizeSharks(sharks, t) {
    const { sharkFlag, sharkShade, sharkKey, sharkDepth, sharkKind, spine, arc, cw, ch, cols, rows } = this;
    sharkFlag.fill(0);
    for (const sh of sharks) {
      const L = sh.length, N = SHARK_NODES, n = sh.nodes, swim = clamp(sh.speed / 60, 0.4, 1.4);
      this.shape = SHAPES[sh.kind]; this.sharkId = sh.id;
      const kindIndex = KINDS.indexOf(sh.kind);
      for (let k = 0; k < N; k++) {                        // travelling body wave, growing toward the tail
        const s = k / (N - 1), a = Math.max(0, k - 1), b = Math.min(N - 1, k + 1);
        let tx = n[a * 2] - n[b * 2], ty = n[a * 2 + 1] - n[b * 2 + 1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const off = L * 0.05 * (0.1 + 0.9 * Math.pow(s, 1.8)) * swim * Math.sin(sh.phase - s * 5.2);
        spine[k * 2] = n[k * 2] - ty * off; spine[k * 2 + 1] = n[k * 2 + 1] + tx * off;
      }
      arc[0] = 0;
      for (let k = 1; k < N; k++) arc[k] = arc[k - 1] + Math.hypot(spine[k * 2] - spine[(k - 1) * 2], spine[k * 2 + 1] - spine[(k - 1) * 2 + 1]);
      this.arcTotal = arc[N - 1] || 1;
      const bank = clamp(sh.turn * 0.45, -0.35, 0.35), flex = 1 + 0.06 * Math.sin(sh.phase * 0.5), reachFin = this.shape.pectoral[3];
      this.finTipRight = L * reachFin * flex * (1 - bank); this.finTipLeft = L * reachFin * flex * (1 + bank);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let k = 0; k < N; k++) { minX = Math.min(minX, spine[k * 2]); maxX = Math.max(maxX, spine[k * 2]); minY = Math.min(minY, spine[k * 2 + 1]); maxY = Math.max(maxY, spine[k * 2 + 1]); }
      const reach = L * 0.36;
      const c0 = Math.max(0, Math.floor((minX - reach) / cw)), c1 = Math.min(cols - 1, Math.floor((maxX + reach) / cw));
      const r0 = Math.max(0, Math.floor((minY - reach) / ch)), r1 = Math.min(rows - 1, Math.floor((maxY + reach) / ch));
      if (c0 > c1 || r0 > r1) continue;
      const skipBeyond = reach + Math.hypot(cw, ch);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const x = c * cw, y = r * ch, centerHit = this.sampleShark(x + cw / 2, y + ch / 2, L);
        if (!centerHit && this.hitDist > skipBeyond) continue;
        const flag = this.hitFlag, shade = this.hitShade, s = this.hitS, v = this.hitV;
        let hits = centerHit ? 1 : 0;
        for (let k = 0; k < SUBSAMPLES.length; k += 2) if (this.sampleShark(x + SUBSAMPLES[k] * cw, y + SUBSAMPLES[k + 1] * ch, L)) hits++;
        if (hits === 0) continue;
        const coverage = hits / 5, i = r * cols + c;
        sharkKey[i] = (hash3(Math.round(s * 52), Math.round(v / (cw * 0.9)), sh.id) * 4294967295) >>> 0;
        sharkDepth[i] = sh.depth; sharkKind[i] = kindIndex;
        if (centerHit && coverage >= 0.6) { sharkFlag[i] = flag; sharkShade[i] = clamp(shade + (hash3(c, r, Math.floor(t * 6)) - 0.5) * 0.06, 0, 1); }
        else { sharkFlag[i] = FLAG_EDGE; sharkShade[i] = coverage; }
      }
    }
  }
  drawSharks(t) {
    const { ctx, cols, rows, cw, ch, sharkFlag, sharkShade, sharkKey, sharkDepth, sharkKind } = this, n = cols * rows;
    for (let i = 0; i < n; i++) {
      const flag = sharkFlag[i]; if (!flag) continue;
      const x = (i % cols) * cw, y = ((i / cols) | 0) * ch, key = sharkKey[i], shade = sharkShade[i], dim = T.dimK + (1 - T.dimK) * sharkDepth[i];
      const tn = SHAPES[KINDS[sharkKind[i]]].tint, tr = 1 + (tn[0] - 1) * T.tintK, tg = 1 + (tn[1] - 1) * T.tintK, tb = 1 + (tn[2] - 1) * T.tintK;
      // fade tiles near the headline/card, like the fog in the reference
      const zx = (x + cw / 2 - this.width / 2) / Math.min(this.width * 0.4, 460), zy = (y + ch / 2 - this.height * 0.5) / (this.height * 0.32);
      ctx.globalAlpha = 0.12 + 0.88 * smoothstep(0.55, 1.15, Math.hypot(zx, zy));
      const roll = hash3(key, Math.floor(t * 2.4 + (key % 997) / 97), 7);   // colours re-roll on a staggered clock: the hide shimmers
      if (flag === FLAG_EDGE) {                            // soft silhouette: a light glyph, no tile
        const set = shade >= 0.5 ? EDGE_HEAVY : EDGE_LIGHT, g = T.edge[0] + shade * T.edge[1];
        ctx.fillStyle = roll < T.edgeAccent ? ACCENTS[key % ACCENTS.length] : `rgb(${Math.round(g * tr)},${Math.round(g * tg)},${Math.min(255, Math.round(g * tb))})`;
        ctx.fillText(set[(key >>> 8) % set.length], x + cw / 2, y + ch / 2 + 1); continue;
      }
      let level, glyph;
      if (flag === FLAG_RIDGE) { level = T.ridge; glyph = RIDGE_GLYPHS[(key >>> 8) % RIDGE_GLYPHS.length]; }
      else if (flag === FLAG_EYE) { level = T.eye; glyph = 'o'; }
      else if (flag === FLAG_MARK) { level = T.mark[0] + shade * T.mark[1]; glyph = MARK_GLYPHS[(key >>> 8) % MARK_GLYPHS.length]; }
      else if (flag === FLAG_FIN) { level = T.fin[0] + shade * T.fin[1]; glyph = FIN_GLYPHS[(key >>> 8) % FIN_GLYPHS.length]; }
      else { level = T.skin[0] + shade * T.skin[1]; glyph = SKIN_RAMP[clamp(Math.floor((1 - shade) * 8.99) + (((key >>> 4) % 3) - 1), 0, SKIN_RAMP.length - 1)]; }
      level *= dim;
      ctx.fillStyle = `rgb(${Math.min(255, Math.round(level * tr))},${Math.min(255, Math.round(level * tg))},${Math.min(255, Math.round(level * tb))})`;
      ctx.fillRect(x + 1, y + 1, cw - 1, ch - 1);
      let color;
      if (flag === FLAG_EYE) color = T.eyeGlyph;
      else if (flag === FLAG_MARK) color = T.markGlyph;
      else if (roll < T.accent) color = ACCENTS[key % ACCENTS.length];
      else color = shade > 0.55 ? T.glyphHi : T.glyphLo;
      ctx.fillStyle = color; ctx.fillText(glyph, x + cw / 2, y + ch / 2 + 1);
    }
    ctx.globalAlpha = 1;
  }
  markFish(world) {                                        // bucket fish by brightness: far = dim, near / turning / alarmed = brighter
    const { fishBuckets, sharkFlag } = this, frame = ++this.frameId;
    for (const b of fishBuckets) b.length = 0;
    for (const f of world.fish) {
      if (!f.alive) continue;
      const i = this.cellIndex(f.x, f.y); if (i < 0 || sharkFlag[i]) continue;
      const v = 0.3 + (0.4 * (f.depth - 0.55)) / 0.45 + 0.3 * Math.max(clamp(Math.abs(f.turn) / 3.5, 0, 1), f.alarm);
      fishBuckets[clamp(Math.floor(v * FISH_ALPHAS.length), 0, FISH_ALPHAS.length - 1)].push(f);
    }
  }
  drawFish() {                                             // tiny fish: oriented body, wagging tail, silver glint on hard turns
    const { ctx, cw, dpr, fishBuckets } = this;
    for (let b = 0; b < fishBuckets.length; b++) {
      const bucket = fishBuckets[b]; if (!bucket.length) continue;
      ctx.fillStyle = this.fishStyles[b];
      for (const f of bucket) {
        const ang = Math.atan2(f.vy, f.vx), c = Math.cos(ang) * dpr, s = Math.sin(ang) * dpr;
        const len = cw * (0.8 + 0.4 * f.depth), wag = Math.sin(f.phase) * 0.28;
        ctx.setTransform(c, s, -s, c, f.x * dpr, f.y * dpr);
        ctx.beginPath();
        ctx.ellipse(0, 0, len * 0.5, len * 0.17, 0, 0, TAU);                         // body
        ctx.moveTo(-len * 0.38, 0); ctx.lineTo(-len * 0.8, len * (wag - 0.24)); ctx.lineTo(-len * 0.8, len * (wag + 0.24)); ctx.closePath();   // tail
        ctx.fill();
        if (f.alarm > 0.5 || Math.abs(f.turn) > 2.5) {                               // glint
          ctx.fillStyle = 'rgba(150,170,195,0.85)'; ctx.fillRect(len * 0.1, -len * 0.06, len * 0.25, len * 0.12); ctx.fillStyle = this.fishStyles[b];
        }
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  drawWake() {                                             // faint blue dots where things swim
    const { ctx, energy, cols, cw, ch, sharkFlag } = this, size = Math.max(2, Math.round(cw * 0.22));
    for (let i = 0; i < energy.length; i++) {
      const e = energy[i]; if (e < 0.45 || sharkFlag[i]) continue;
      ctx.fillStyle = wakeStyle(clamp(Math.floor((e - 0.45) * 5), 0, 5));
      ctx.fillRect(Math.round((i % cols) * cw + cw * 0.66 - size / 2), Math.round(((i / cols) | 0) * ch + ch * 0.64 - size / 2), size, size);
    }
  }
}

// ───────────────────────────── engine ─────────────────────────────
const STEP = 1 / 60, MAX_STEPS = 4;
(function () {
  const canvas = document.getElementById('c'), world = new World(), renderer = new AsciiRenderer(canvas);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let raf = 0, last = 0, acc = 0, frames = 0, fpsT = 0;
  function resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    renderer.resize(w, h, dpr); world.resize(w, h, renderer.cw, renderer.ch);
    if (reduce.matches) drawStill();
  }
  function drawStill() { if (world.time < 4) for (let i = 0; i < 240; i++) world.step(STEP); renderer.render(world, STEP); }
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt;
    let steps = 0; while (acc >= STEP && steps < MAX_STEPS) { world.step(STEP); acc -= STEP; steps++; }
    if (steps === MAX_STEPS) acc = 0;
    renderer.render(world, dt);
    raf = requestAnimationFrame(frame);
  }
  function schedule() { cancelAnimationFrame(raf); if (reduce.matches || document.hidden) return; last = performance.now(); raf = requestAnimationFrame(frame); }
  addEventListener('resize', resize);
  addEventListener('pointermove', e => { world.pointer.x = e.clientX; world.pointer.y = e.clientY; world.pointer.active = e.pointerType !== 'touch'; }, { passive: true });
  addEventListener('pointerdown', e => { if (!reduce.matches) world.splash(e.clientX, e.clientY); }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { world.pointer.active = false; });
  addEventListener('blur', () => { world.pointer.active = false; });
  document.addEventListener('visibilitychange', schedule);
  reduce.addEventListener('change', () => { if (reduce.matches) { cancelAnimationFrame(raf); drawStill(); } else schedule(); });
  window.setSoulTheme = mode => { T = THEMES[mode] || THEMES.light; resize(); if (reduce.matches) drawStill(); };
  resize(); schedule();
})();
