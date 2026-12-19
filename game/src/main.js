// ONE ENGINE OUT: 144 seeded island landings
// Your right engine just died over an island chain. Counter the yaw pull,
// thread the glowing rings to bleed altitude on purpose, and put the twin
// down on the one runway before the glide runs out.
// Canvas 2D software 3D: heightfield terrain, projected runway/rings,
// chase view with a lit instrument panel. No libraries, no network.
import {
  AIRCRAFT, FAILURES, ISLANDS, MISSIONS, TOTAL_MISSIONS, WEATHERS,
  byId, createFlight, stepFlight, terrainHeight, headingDeg, altitudeFt, aglFt, mulberry32,
} from './sim.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * DPR; canvas.height = H * DPR;
}
window.addEventListener('resize', resize); resize();

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
function mixColor(c1, c2, t) {
  const p = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const a = p(c1), b = p(c2);
  return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(',')})`;
}

// ---- state ---------------------------------------------------------------
let mode = 'menu'; // menu | fly | end
let selected = 0; // mission index in menu
let flight = null;
let paused = false, showHelp = false;
let camMode = 0; // 0 chase, 1 close cockpit-chase, 2 tower-ish orbit
let mouse = { x: 0, y: 0, active: false };
let keys = {};
let smoke = [];
let audio = null;
let menuT = 0;

function startMission(idx) {
  flight = createFlight(MISSIONS[idx]);
  selected = idx;
  mode = 'fly'; paused = false; smoke = [];
  initAudio();
}
function toMenu() { mode = 'menu'; flight = null; paused = false; }

// ---- audio (WebAudio, synthesized, starts on first gesture) --------------
function initAudio() {
  if (audio || SHOT) return;
  try {
    const AC = new (window.AudioContext || window.webkitAudioContext)();
    const osc = AC.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 72;
    const osc2 = AC.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 36;
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    const gain = AC.createGain(); gain.gain.value = 0.0;
    osc.connect(filt); osc2.connect(filt); filt.connect(gain); gain.connect(AC.destination);
    osc.start(); osc2.start();
    audio = { AC, osc, osc2, gain };
  } catch { audio = null; }
}
function beep(freq, dur, vol = 0.05) {
  if (!audio) return;
  const o = audio.AC.createOscillator(), g = audio.AC.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audio.AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.AC.currentTime + dur);
  o.connect(g); g.connect(audio.AC.destination); o.start(); o.stop(audio.AC.currentTime + dur);
}
let lastRingCount = 0, lastWarnBeep = 0;

// ---- input ---------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (audio && audio.AC.state === 'suspended') audio.AC.resume();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (mode === 'menu') {
    const col = selected % 12, row = Math.floor(selected / 12);
    if (e.code === 'ArrowRight') selected = row * 12 + Math.min(11, col + 1);
    if (e.code === 'ArrowLeft') selected = row * 12 + Math.max(0, col - 1);
    if (e.code === 'ArrowDown') selected = Math.min(11, row + 1) * 12 + col;
    if (e.code === 'ArrowUp') selected = Math.max(0, row - 1) * 12 + col;
    if (e.code === 'Enter' || e.code === 'Space') startMission(selected);
    if (e.code === 'KeyR') startMission(Math.floor(Math.random() * TOTAL_MISSIONS));
  } else if (mode === 'fly') {
    if (e.code === 'Escape') toMenu();
    if (e.code === 'KeyP') paused = !paused;
    if (e.code === 'KeyH') showHelp = !showHelp;
    if (e.code === 'KeyC') camMode = (camMode + 1) % 3;
    if (e.code === 'KeyR') startMission(selected);
    if (e.code === 'Enter' && flight && flight.status !== 'flying') toMenu();
  }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('mousemove', (e) => {
  mouse.x = (e.clientX / W) * 2 - 1; mouse.y = (e.clientY / H) * 2 - 1; mouse.active = true;
});
canvas.addEventListener('mousedown', (e) => {
  initAudio();
  if (audio && audio.AC.state === 'suspended') audio.AC.resume();
  if (mode === 'menu') {
    const hit = menuHit(e.clientX, e.clientY);
    if (hit !== null) { if (hit === selected) startMission(hit); else selected = hit; }
    if (e.clientY > H - 64 && e.clientX > W / 2 - 130 && e.clientX < W / 2 + 130) startMission(selected);
  } else if (mode === 'fly' && flight && flight.status !== 'flying') toMenu();
});
canvas.addEventListener('wheel', (e) => {
  if (flight && mode === 'fly') flight.throttle = clamp(flight.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: true });

function readInput() {
  let pitch = 0, roll = 0, rudder = 0, throttleDelta = 0;
  if (keys.ArrowUp || keys.KeyW) pitch -= 1;
  if (keys.ArrowDown || keys.KeyS) pitch += 1;
  if (keys.ArrowLeft || keys.KeyA) roll -= 1;
  if (keys.ArrowRight || keys.KeyD) roll += 1;
  if (keys.KeyQ) rudder -= 1;
  if (keys.KeyE) rudder += 1;
  if (keys.ShiftLeft || keys.ShiftRight || keys.Equal) throttleDelta += 0.55;
  if (keys.ControlLeft || keys.ControlRight || keys.Minus) throttleDelta -= 0.55;
  if (mouse.active && pitch === 0 && roll === 0 && !SHOT) {
    roll = clamp(mouse.x * 1.15, -1, 1);
    pitch = clamp(-mouse.y * 1.05, -1, 1);
  }
  return { pitch, roll, rudder, throttleDelta, brake: !!keys.Space };
}

// ---- 3D projection ---------------------------------------------------------
// Camera basis from heading/pitch/roll. World: x east, z north, y up.
function makeCamera(px, py, pz, heading, pitch, roll) {
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  let fwd = [sh * cp, sp, ch * cp];
  let right = [ch, 0, -sh];
  let up = [-sh * sp, cp, -ch * sp];
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const right2 = right.map((v, i) => v * cr + up[i] * sr);
  const up2 = up.map((v, i) => up[i] * cr - right[i] * sr);
  const focal = H * 0.92;
  return {
    pos: [px, py, pz], fwd,
    project(x, y, z) {
      const dx = x - px, dy = y - py, dz = z - pz;
      const cz = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
      if (cz < 4) return null;
      const cx = dx * right2[0] + dy * right2[1] + dz * right2[2];
      const cy = dx * up2[0] + dy * up2[1] + dz * up2[2];
      return { x: W / 2 + (cx / cz) * focal, y: H / 2 - (cy / cz) * focal, z: cz, s: focal / cz };
    },
  };
}

function drawSky(weather, heading, pitch, t) {
  const horizon = H / 2 + Math.tan(pitch) * H * 0.92;
  const g = ctx.createLinearGradient(0, 0, 0, Math.max(horizon, 1));
  g.addColorStop(0, weather.sky[0]); g.addColorStop(0.62, weather.sky[1]); g.addColorStop(1, weather.sky[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Sun disc + glow, fixed azimuth per weather.
  const sunAz = 2.2, sunEl = 0.12 + weather.sun * 0.55;
  let dAz = sunAz - heading; dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
  if (Math.abs(dAz) < 1.4) {
    const sx = W / 2 + Math.tan(dAz) * H * 0.92;
    const sy = horizon - Math.tan(sunEl - pitch) * H * 0.92;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 260);
    glow.addColorStop(0, 'rgba(255,240,200,0.95)'); glow.addColorStop(0.12, 'rgba(255,210,130,0.55)');
    glow.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = glow; ctx.fillRect(sx - 270, sy - 270, 540, 540);
    ctx.fillStyle = '#fff6da'; ctx.beginPath(); ctx.arc(sx, sy, 26, 0, 7); ctx.fill();
  }
  // Sea base below horizon.
  const sea = ctx.createLinearGradient(0, horizon, 0, H);
  sea.addColorStop(0, mixColor(weather.sky[1], '#0d4a6b', 0.72));
  sea.addColorStop(1, '#0a2e47');
  ctx.fillStyle = sea; ctx.fillRect(0, Math.max(0, horizon), W, H);
  // Clouds: deterministic billboards drifting with wind.
  const rng = mulberry32(4242);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 42; i++) {
    const az = rng() * Math.PI * 2, el = 0.06 + rng() * 0.42, dist = 1;
    let d = az - heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) > 1.25) continue;
    const cx = W / 2 + Math.tan(d) * H * 0.92 + Math.sin(t * 0.01 + i) * 6;
    const cy = horizon - Math.tan(el - pitch) * H * 0.92;
    const w = (60 + rng() * 150) * (1 - weather.cloud * 0.2);
    ctx.globalAlpha = 0.10 + weather.cloud * 0.22;
    for (let puff = 0; puff < 4; puff++) {
      ctx.beginPath();
      ctx.ellipse(cx + (puff - 1.5) * w * 0.26, cy + Math.sin(i + puff * 2) * 5, w * 0.3, w * 0.1, 0, 0, 7);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  return horizon;
}

function terrainColor(h, slope, island, weather) {
  const stops = [
    [1.5, '#1a6a8a'], [5, '#e6d29a'], [26, '#7fae56'], [95, '#4d8f4a'],
    [320, '#3c7440'], [640, '#6d7a52'], [920, '#7a6a5c'], [1250, '#e9edf2'],
  ];
  let c = stops[stops.length - 1][1];
  for (let i = 1; i < stops.length; i++) {
    if (h <= stops[i][0]) {
      const t = (h - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      c = mixColor(stops[i - 1][1], stops[i][1], clamp(t, 0, 1));
      break;
    }
  }
  const shade = clamp(1 - slope * 0.85, 0.48, 1.06);
  const warm = weather.id === 'golden' || weather.id === 'dawn' || weather.id === 'dusk' ? 0.15 : 0;
  const base = mixColor(toHex(c), '#000000', 1 - shade);
  return warm ? shadeColor(base, warm) : base;
}
function shadeColor(color, warm) {
  const hex = toHex(color);
  const m = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${Math.round(clamp(m[0] * (1 + warm), 0, 255))},${Math.round(clamp(m[1] * (1 + warm * 0.3), 0, 255))},${Math.round(clamp(m[2] * (1 - warm * 0.7), 0, 255))})`;
}

function drawTerrain(cam, island, weather, centerX, centerZ) {
  // Coarse grid spans plane-to-island so the island is always in frame;
  // a fine grid around the aircraft gives landing detail. Fine draws last.
  drawTerrainGrid(cam, island, weather, centerX * 0.3, centerZ * 0.3, 620, 17);
  drawTerrainGrid(cam, island, weather, centerX * 0.35, centerZ * 0.35, 210, 23);
  drawTerrainGrid(cam, island, weather, centerX, centerZ, 62, 15);
}
function drawTerrainGrid(cam, island, weather, centerX, centerZ, STEP, HALF) {
  const gx = Math.round(centerX / STEP) * STEP, gz = Math.round(centerZ / STEP) * STEP;
  const pts = [];
  for (let j = -HALF; j <= HALF; j++) {
    pts.push([]);
    for (let i = -HALF; i <= HALF; i++) {
      const x = gx + i * STEP, z = gz + j * STEP;
      const y = terrainHeight(island, x, z);
      pts[j + HALF].push({ x, y, z, p: cam.project(x, Math.max(y, -3), z) });
    }
  }
  const quads = [];
  for (let j = 0; j < HALF * 2; j++) for (let i = 0; i < HALF * 2; i++) {
    const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i + 1], d = pts[j + 1][i];
    if (!a.p || !b.p || !c.p || !d.p) continue;
    const depth = (a.p.z + b.p.z + c.p.z + d.p.z) / 4;
    if (depth > 14000) continue;
    const h = (a.y + b.y + c.y + d.y) / 4;
    const slope = Math.abs(b.y - a.y) / STEP + Math.abs(d.y - a.y) / STEP;
    quads.push({ a, b, c, d, depth, h, slope });
  }
  quads.sort((p, q) => q.depth - p.depth);
  for (const q of quads) {
    ctx.fillStyle = q.h < 1.5
      ? mixColor('#155a78', weather.sky[1], clamp(0.34 - q.depth / 22000, 0.04, 0.3))
      : terrainColor(q.h, q.slope, island, weather);
    const fogT = clamp(1 - Math.exp(-weather.fog * q.depth * 1.15), 0, 0.6);
    if (fogT > 0.03) ctx.fillStyle = mixColor(toHex(ctx.fillStyle), weather.sky[1], fogT * 0.55);
    ctx.beginPath();
    ctx.moveTo(q.a.p.x, q.a.p.y); ctx.lineTo(q.b.p.x, q.b.p.y);
    ctx.lineTo(q.c.p.x, q.c.p.y); ctx.lineTo(q.d.p.x, q.d.p.y);
    ctx.closePath(); ctx.fill();
  }
}
function toHex(rgb) {
  if (rgb.startsWith('#')) return rgb;
  const m = rgb.match(/\d+/g).map(Number);
  return '#' + m.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');
}

function drawRunway(cam, island, t) {
  const rw = island.runway, hd = (rw.headingDeg * Math.PI) / 180;
  const fx = Math.sin(hd), fz = Math.cos(hd), rx = Math.cos(hd), rz = -Math.sin(hd);
  const corner = (along, across, lift = 0.6) =>
    cam.project(rw.x + fx * along + rx * across, rw.elev + lift, rw.z + fz * along + rz * across);
  const hl = rw.length / 2, hw = rw.width / 2;
  const c = [corner(-hl, -hw), corner(-hl, hw), corner(hl, hw), corner(hl, -hw)];
  if (c.some((p) => !p)) return;
  ctx.fillStyle = '#2e3238';
  ctx.beginPath(); c.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2; ctx.stroke();
  // Apron + threshold stripes + centreline dashes + edge lights.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  for (let i = -3; i <= 3; i++) {
    const a = corner(-hl + 8, i * hw * 0.24), b = corner(-hl + 52, i * hw * 0.24);
    if (a && b) { ctx.lineWidth = Math.max(1, a.s * 2.4); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  }
  for (let d = -hl + 90; d < hl - 40; d += 78) {
    const a = corner(d, 0), b = corner(d + 38, 0);
    if (a && b) { ctx.lineWidth = Math.max(1, a.s * 1.6); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  }
  for (let d = -hl; d <= hl; d += 90) {
    for (const side of [-hw - 3, hw + 3]) {
      const p = corner(d, side, 1.4);
      if (p) {
        ctx.fillStyle = (Math.floor(t * 2 + d) % 2 === 0) ? '#ffe9a8' : '#ffb84d';
        ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 1.1, 1, 5), 0, 7); ctx.fill();
      }
    }
  }
  // PAPI-style approach lights + hangars beside the strip.
  for (let i = 0; i < 4; i++) {
    const p = corner(-hl + 30, -hw - 14 - i * 7, 1.2);
    if (p) { ctx.fillStyle = i < 2 ? '#ff5545' : '#ffffff'; ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 1.3, 1.2, 6), 0, 7); ctx.fill(); }
  }
  const rng = mulberry32(island.seed + 55);
  for (let i = 0; i < 9; i++) {
    const along = -hl + rng() * rw.length, side = (rng() > 0.5 ? 1 : -1) * (hw + 55 + rng() * 90);
    const bx = rw.x + fx * along + rx * side, bz = rw.z + fz * along + rz * side;
    const by = terrainHeight(island, bx, bz);
    const bw = 16 + rng() * 22, bh = 7 + rng() * 9;
    const p0 = cam.project(bx - bw / 2, by, bz), p1 = cam.project(bx + bw / 2, by, bz);
    const p2 = cam.project(bx + bw / 2, by + bh, bz), p3 = cam.project(bx - bw / 2, by + bh, bz);
    if (p0 && p1 && p2 && p3) {
      ctx.fillStyle = ['#c8b490', '#a8b4bc', '#c47a52', '#e2d8c4'][i % 4];
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(60,40,30,0.55)';
      ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p2.x, p2.y);
      ctx.lineTo((p2.x + p3.x) / 2, Math.min(p2.y, p3.y) - bh * p2.s * 0.4); ctx.closePath(); ctx.fill();
    }
  }
}

function drawTrees(cam, island) {
  const rng = mulberry32(island.seed + 99);
  const trees = [];
  for (let i = 0; i < 520; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * island.radius * 1.05;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const y = terrainHeight(island, x, z);
    if (y < 8 || y > 420) continue;
    const p = cam.project(x, y, z);
    if (!p || p.z > 5200 || p.z < 220) continue;
    trees.push({ p, y, s: 11 + rng() * 13 });
  }
  trees.sort((a, b) => b.p.z - a.p.z);
  for (const tr of trees) {
    const hPx = Math.min(46, tr.s * tr.p.s);
    if (hPx < 2) continue;
    ctx.fillStyle = tr.y > 240 ? '#2c5a38' : '#35704a';
    ctx.beginPath();
    ctx.moveTo(tr.p.x, tr.p.y - hPx);
    ctx.lineTo(tr.p.x - hPx * 0.34, tr.p.y);
    ctx.lineTo(tr.p.x + hPx * 0.34, tr.p.y);
    ctx.closePath(); ctx.fill();
  }
}

function drawRings(cam, s, t) {
  s.rings.forEach((ring, idx) => {
    if (ring.hit) return; // threaded rings vanish; score already banked
    const isNext = idx === s.nextRing;
    const done = ring.hit;
    const col = done ? 'rgba(90,230,140,0.16)' : isNext ? '#ffd23c' : 'rgba(80,210,255,0.75)';
    const pulse = isNext ? 1 + Math.sin(t * 5) * 0.05 : 1;
    ctx.strokeStyle = col;
    ctx.shadowColor = col; ctx.shadowBlur = isNext ? 22 : done ? 0 : 8;
    ctx.beginPath();
    let started = false, center = null;
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      // Ring plane faces the approach: circle in the plane normal to heading-to-runway.
      const rw = s.island.runway;
      const hd = Math.atan2(rw.x - ring.x, rw.z - ring.z);
      const rxv = Math.cos(hd), rzv = -Math.sin(hd);
      const px = ring.x + Math.cos(a) * ring.r * pulse * rxv;
      const pz = ring.z + Math.cos(a) * ring.r * pulse * rzv;
      const py = ring.y + Math.sin(a) * ring.r * pulse;
      const p = cam.project(px, py, pz);
      if (!p) { started = false; continue; }
      if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      if (i === 0) center = cam.project(ring.x, ring.y, ring.z);
    }
    const cp = cam.project(ring.x, ring.y, ring.z);
    ctx.lineWidth = cp ? clamp(cp.s * 3.2, 1.5, 13) : 2;
    ctx.stroke(); ctx.shadowBlur = 0;
    if (isNext && cp) {
      ctx.fillStyle = '#ffd23c'; ctx.font = `700 ${clamp(cp.s * 9, 11, 30)}px system-ui`;
      ctx.textAlign = 'center';
      ctx.fillText(`RING ${idx + 1}`, cp.x, cp.y - ring.r * cp.s - 12);
    }
  });
}

// ---- aircraft (chase view, drawn detailed, dead right prop + smoke) -------
function drawAircraft(s, t, scaleMul = 1) {
  // Rear chase view: viewer behind and slightly above the twin. Wing spans
  // the frame, fin rises over the fuselage, left prop is a spinning blur,
  // right prop is feathered still with a smoke trail — the mechanic itself.
  const cx = W / 2, cy = H * 0.575;
  const u = Math.min(W, H) / 760 * scaleMul;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-s.roll * 0.8);
  const ac = s.aircraft;
  for (const p of smoke) {
    ctx.fillStyle = `rgba(50,50,56,${p.a})`;
    ctx.beginPath(); ctx.arc(p.x * u, p.y * u, p.r * u, 0, 7); ctx.fill();
  }
  // Vertical fin (tallest part in rear view) + rudder hinge line.
  ctx.fillStyle = ac.accent;
  ctx.beginPath();
  ctx.moveTo(-16 * u, 34 * u); ctx.lineTo(16 * u, 34 * u);
  ctx.lineTo(22 * u, -128 * u); ctx.quadraticCurveTo(0, -144 * u, -22 * u, -128 * u);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = ac.color;
  ctx.beginPath();
  ctx.moveTo(-22 * u, -128 * u); ctx.quadraticCurveTo(0, -144 * u, 22 * u, -128 * u);
  ctx.lineTo(19 * u, -90 * u); ctx.lineTo(-19 * u, -90 * u); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.6 * u;
  ctx.beginPath(); ctx.moveTo(0, -126 * u); ctx.lineTo(0, 30 * u); ctx.stroke();
  // Tailplane low, tips clear of the fuselage.
  const tail = ctx.createLinearGradient(-168 * u, 0, 168 * u, 0);
  tail.addColorStop(0, shadeColor(ac.accent, -0.1)); tail.addColorStop(0.5, ac.accent); tail.addColorStop(1, shadeColor(ac.accent, -0.25));
  ctx.fillStyle = tail;
  ctx.beginPath();
  ctx.moveTo(-172 * u, 58 * u); ctx.lineTo(172 * u, 58 * u); ctx.lineTo(140 * u, 84 * u); ctx.lineTo(-140 * u, 84 * u);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = ac.color;
  ctx.fillRect(-172 * u, 58 * u, 34 * u, 15 * u); ctx.fillRect(138 * u, 58 * u, 34 * u, 15 * u);
  // Main wing with dihedral, behind fuselage.
  const wing = ctx.createLinearGradient(-352 * u, 0, 352 * u, 0);
  wing.addColorStop(0, shadeColor(ac.color, -0.16)); wing.addColorStop(0.5, ac.color); wing.addColorStop(1, shadeColor(ac.color, -0.3));
  ctx.fillStyle = wing;
  ctx.beginPath();
  ctx.moveTo(-356 * u, -46 * u); ctx.lineTo(-40 * u, -2 * u); ctx.lineTo(40 * u, -2 * u); ctx.lineTo(356 * u, -46 * u);
  ctx.lineTo(348 * u, -16 * u); ctx.lineTo(42 * u, 26 * u); ctx.lineTo(-42 * u, 26 * u); ctx.lineTo(-348 * u, -16 * u);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(20,26,34,0.45)'; ctx.lineWidth = 1.6 * u; ctx.stroke();
  // Aileron lines + wing stripes + nav lights.
  ctx.strokeStyle = 'rgba(20,26,34,0.35)';
  ctx.beginPath(); ctx.moveTo(-348 * u, -30 * u); ctx.lineTo(-210 * u, -12 * u); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(348 * u, -30 * u); ctx.lineTo(210 * u, -12 * u); ctx.stroke();
  ctx.fillStyle = ac.accent;
  ctx.fillRect(-316 * u, -42 * u, 48 * u, 19 * u); ctx.fillRect(268 * u, -42 * u, 48 * u, 19 * u);
  ctx.fillStyle = '#ff4040'; ctx.shadowColor = '#ff4040'; ctx.shadowBlur = 14;
  ctx.beginPath(); ctx.arc(-354 * u, -34 * u, 5 * u, 0, 7); ctx.fill();
  ctx.fillStyle = '#35e065'; ctx.shadowColor = '#35e065';
  ctx.beginPath(); ctx.arc(354 * u, -34 * u, 5 * u, 0, 7); ctx.fill();
  ctx.shadowBlur = 0;
  // Engines on the wing: left alive, right dead.
  for (const side of [-1, 1]) {
    const ex = side * 146 * u, ey = -14 * u;
    const nac = ctx.createLinearGradient(ex - 28 * u, ey, ex + 28 * u, ey);
    nac.addColorStop(0, '#39434e'); nac.addColorStop(0.5, '#74808e'); nac.addColorStop(1, '#2c333c');
    ctx.fillStyle = nac;
    ctx.beginPath(); ctx.ellipse(ex, ey, 29 * u, 24 * u, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(16,22,30,0.6)'; ctx.lineWidth = 1.6 * u; ctx.stroke();
    ctx.fillStyle = '#161c24';
    ctx.beginPath(); ctx.ellipse(ex, ey - 3 * u, 16 * u, 13 * u, 0, 0, 7); ctx.fill();
    if (side < 0) {
      ctx.fillStyle = 'rgba(215,226,236,0.13)';
      ctx.beginPath(); ctx.arc(ex, ey - 4 * u, 50 * u, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(238,245,250,0.55)'; ctx.lineWidth = 5 * u;
      for (let b = 0; b < 3; b++) {
        const a = t * 46 + b * 2.09;
        ctx.beginPath(); ctx.arc(ex, ey - 4 * u, 43 * u, a, a + 0.85); ctx.stroke();
      }
      ctx.fillStyle = '#d7dee6'; ctx.beginPath(); ctx.arc(ex, ey - 4 * u, 7.5 * u, 0, 7); ctx.fill();
    } else {
      ctx.strokeStyle = '#12181f'; ctx.lineWidth = 7.5 * u; ctx.lineCap = 'round';
      for (let b = 0; b < 3; b++) {
        const a = 0.7 + b * 2.09;
        ctx.beginPath(); ctx.moveTo(ex, ey - 4 * u);
        ctx.lineTo(ex + Math.cos(a) * 48 * u, ey - 4 * u + Math.sin(a) * 48 * u); ctx.stroke();
      }
      ctx.fillStyle = '#8a4a34'; ctx.beginPath(); ctx.arc(ex, ey - 4 * u, 7.5 * u, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(24,20,18,0.65)';
      ctx.beginPath(); ctx.ellipse(ex + 13 * u, ey - 13 * u, 17 * u, 9 * u, 0.5, 0, 7); ctx.fill();
    }
  }
  // Fuselage: broad rear oval, tapering up to the cockpit hump.
  const fus = ctx.createLinearGradient(-64 * u, 0, 64 * u, 0);
  fus.addColorStop(0, shadeColor(ac.color, -0.2)); fus.addColorStop(0.42, '#f6f8fa'); fus.addColorStop(1, shadeColor(ac.color, -0.32));
  ctx.fillStyle = fus;
  ctx.beginPath();
  ctx.moveTo(0, -88 * u);
  ctx.bezierCurveTo(38 * u, -84 * u, 62 * u, -38 * u, 60 * u, 18 * u);
  ctx.bezierCurveTo(58 * u, 66 * u, 32 * u, 96 * u, 0, 100 * u);
  ctx.bezierCurveTo(-32 * u, 96 * u, -58 * u, 66 * u, -60 * u, 18 * u);
  ctx.bezierCurveTo(-62 * u, -38 * u, -38 * u, -84 * u, 0, -88 * u);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,26,34,0.42)'; ctx.lineWidth = 1.7 * u; ctx.stroke();
  // Cockpit glass (lit) + cabin windows down both sides.
  const glass = ctx.createLinearGradient(0, -88 * u, 0, -44 * u);
  glass.addColorStop(0, '#c4e9f7'); glass.addColorStop(0.55, '#3d6d8c'); glass.addColorStop(1, '#1d3547');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(-34 * u, -46 * u); ctx.quadraticCurveTo(0, -90 * u, 34 * u, -46 * u);
  ctx.quadraticCurveTo(0, -34 * u, -34 * u, -46 * u); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2.2 * u;
  ctx.beginPath(); ctx.moveTo(-20 * u, -76 * u); ctx.quadraticCurveTo(-8 * u, -58 * u, -18 * u, -44 * u); ctx.stroke();
  ctx.fillStyle = '#ffe9a8'; ctx.shadowColor = '#ffcf6e'; ctx.shadowBlur = 6;
  for (let i = 0; i < 4; i++) {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * (46 - i * 3) * u, (-16 + i * 21) * u, 6 * u, 7.5 * u, 0, 0, 7);
      ctx.fill();
    }
  }
  ctx.shadowBlur = 0;
  // Cheatline, registration, beacon, gear legs.
  ctx.fillStyle = ac.color;
  ctx.beginPath();
  ctx.moveTo(-59 * u, 34 * u); ctx.quadraticCurveTo(0, 46 * u, 59 * u, 34 * u);
  ctx.lineTo(57 * u, 48 * u); ctx.quadraticCurveTo(0, 60 * u, -57 * u, 48 * u);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = ac.accent; ctx.font = `800 ${13.5 * u}px system-ui`; ctx.textAlign = 'center';
  ctx.fillText(ac.name.toUpperCase(), 0, 80 * u);
  ctx.strokeStyle = '#2a333e'; ctx.lineWidth = 6 * u; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 34 * u, 88 * u); ctx.lineTo(side * 40 * u, 116 * u); ctx.stroke();
    ctx.fillStyle = '#141a20';
    ctx.beginPath(); ctx.ellipse(side * 41 * u, 122 * u, 10 * u, 13 * u, 0, 0, 7); ctx.fill();
  }
  if (Math.floor(t * 1.6) % 2 === 0) {
    ctx.fillStyle = '#ff3344'; ctx.shadowColor = '#ff3344'; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.arc(0, -30 * u, 5 * u, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  }
  ctx.restore();
}

function updateSmoke(dt) {
  if (!flight || flight.status !== 'flying') return;
  if (Math.random() < 0.85) {
    smoke.push({ x: 148 + (Math.random() - 0.5) * 10, y: -20, r: 5 + Math.random() * 6, a: 0.34, vx: 16 + Math.random() * 18, vy: -30 - Math.random() * 20 });
  }
  for (const p of smoke) { p.x += p.vx * dt; p.y += p.vy * dt; p.r += 15 * dt; p.a -= 0.3 * dt; }
  smoke = smoke.filter((p) => p.a > 0.02);
}

// ---- instrument panel + HUD ----------------------------------------------
function gauge(cx, cy, r, label, valueText, frac, color, ticks = 9) {
  ctx.fillStyle = '#10151c';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#3d4a59'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,233,168,0.85)';
  for (let i = 0; i < ticks; i++) {
    const a = Math.PI * 0.75 + (i / (ticks - 1)) * Math.PI * 1.5;
    ctx.lineWidth = i % 2 ? 1.4 : 2.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = color; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.shadowColor = color; ctx.shadowBlur = 7;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#e8eef4'; ctx.beginPath(); ctx.arc(cx, cy, r * 0.1, 0, 7); ctx.fill();
  ctx.fillStyle = '#9fb4c6'; ctx.font = `600 ${Math.max(9, r * 0.24)}px system-ui`; ctx.textAlign = 'center';
  ctx.fillText(label, cx, cy + r * 0.52);
  ctx.fillStyle = '#ffe9a8'; ctx.font = `700 ${Math.max(11, r * 0.34)}px system-ui`;
  ctx.fillText(valueText, cx, cy + r * 0.84);
}

function drawPanel(s, t) {
  const panelH = clamp(H * 0.185, 104, 168);
  const y0 = H - panelH;
  const g = ctx.createLinearGradient(0, y0, 0, H);
  g.addColorStop(0, '#232c38'); g.addColorStop(0.12, '#161d27'); g.addColorStop(1, '#0c1118');
  ctx.fillStyle = g; ctx.fillRect(0, y0, W, panelH);
  ctx.fillStyle = '#39485c'; ctx.fillRect(0, y0, W, 3);
  // Screws + backlight strip.
  ctx.fillStyle = 'rgba(255,205,110,0.14)'; ctx.fillRect(0, y0 + 5, W, 12);
  const r = panelH * 0.36, cy = y0 + panelH * 0.52;
  const cx0 = W / 2;
  const gap = r * 2.28;
  gauge(cx0 - gap * 2, cy, r, 'AIRSPEED KT', String(Math.round(s.speedKt)), s.speedKt / 200, s.stall ? '#ff5545' : '#7ee2a0');
  gauge(cx0 - gap, cy, r, 'ALTITUDE FT', String(Math.round(altitudeFt(s))), (altitudeFt(s) % 10000) / 10000, '#ffd23c');
  // Artificial horizon centre.
  ctx.save();
  ctx.beginPath(); ctx.arc(cx0, cy, r, 0, 7); ctx.clip();
  ctx.translate(cx0, cy); ctx.rotate(-s.roll);
  const pitchPx = s.pitch * r * 1.7;
  ctx.fillStyle = '#2e6da8'; ctx.fillRect(-r * 1.5, -r * 1.5 + pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#7a5230'; ctx.fillRect(-r * 1.5, pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-r * 1.5, pitchPx - 1.5, r * 3, 3);
  ctx.restore();
  ctx.strokeStyle = '#3d4a59'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(cx0, cy, r, 0, 7); ctx.stroke();
  ctx.strokeStyle = '#ffd23c'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx0 - r * 0.55, cy); ctx.lineTo(cx0 - r * 0.18, cy); ctx.lineTo(cx0, cy + r * 0.14);
  ctx.lineTo(cx0 + r * 0.18, cy); ctx.lineTo(cx0 + r * 0.55, cy); ctx.stroke();
  ctx.fillStyle = '#9fb4c6'; ctx.font = `600 ${Math.max(9, r * 0.24)}px system-ui`; ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', cx0, cy + r * 0.84);
  gauge(cx0 + gap, cy, r, 'HEADING', String(Math.round(headingDeg(s))).padStart(3, '0') + '°', headingDeg(s) / 360, '#7ec8e2', 13);
  gauge(cx0 + gap * 2, cy, r, 'VERT FT/MIN', String(Math.round(s.vsiFpm / 10) * 10), 0.5 + s.vsiFpm / 4000, s.vsiFpm < -1100 ? '#ff5545' : '#c9a8ff');
  // Annunciators left: ENGINE OUT flashing, STALL, GEAR.
  const ann = [
    ['R ENG OUT', '#ff4438', Math.floor(t * 2.4) % 2 === 0],
    ['STALL', '#ffaa22', s.stall],
    ['GEAR DOWN', '#37d067', true],
  ];
  ann.forEach(([label, col, lit], i) => {
    const ax = 18, ay = y0 + 16 + i * (panelH * 0.27);
    ctx.fillStyle = lit ? col : '#202832';
    ctx.shadowColor = col; ctx.shadowBlur = lit ? 13 : 0;
    roundRect(ax, ay, 118, panelH * 0.21, 5); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = lit ? '#14100c' : '#5a6a7a';
    ctx.font = '800 13px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(label, ax + 59, ay + panelH * 0.145);
  });
  // Throttle quadrant right.
  const tx = W - 92, ty = y0 + 14, th = panelH - 28;
  ctx.fillStyle = '#10151c'; roundRect(tx, ty, 74, th, 8); ctx.fill();
  ctx.strokeStyle = '#3d4a59'; ctx.stroke();
  ctx.fillStyle = '#2a3646'; ctx.fillRect(tx + 33, ty + 12, 8, th - 34);
  const leverY = ty + 12 + (1 - s.throttle) * (th - 34);
  ctx.fillStyle = '#e8b33c'; ctx.shadowColor = '#e8b33c'; ctx.shadowBlur = 8;
  roundRect(tx + 16, leverY - 8, 42, 16, 6); ctx.fill(); ctx.shadowBlur = 0;
  ctx.fillStyle = '#9fb4c6'; ctx.font = '600 10px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('THR L', tx + 37, ty + th - 4);
  ctx.fillStyle = '#5a6a7a'; ctx.fillText('R ———', tx + 37, ty + 22);
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawHUD(s, t) {
  // Top bar: ALT / SPD / HDG big and unmissable.
  ctx.fillStyle = 'rgba(8,14,22,0.62)'; roundRect(W / 2 - 330, 14, 660, 58, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,60,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
  const items = [
    ['ALT', `${Math.round(altitudeFt(s)).toLocaleString('en-US')} FT`],
    ['SPD', `${Math.round(s.speedKt)} KT`],
    ['HDG', `${String(Math.round(headingDeg(s))).padStart(3, '0')}°`],
    ['AGL', `${Math.max(0, Math.round(aglFt(s))).toLocaleString('en-US')} FT`],
  ];
  items.forEach(([label, val], i) => {
    const x = W / 2 - 248 + i * 166;
    ctx.fillStyle = '#8fb8d8'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(label, x, 36);
    ctx.fillStyle = '#ffffff'; ctx.font = '800 25px system-ui';
    ctx.fillText(val, x, 64);
  });
  // Mission card top-left.
  const m = s.mission, island = s.island;
  ctx.fillStyle = 'rgba(8,14,22,0.62)'; roundRect(14, 14, 308, 108, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,230,0.4)'; ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd23c'; ctx.font = '800 17px system-ui';
  ctx.fillText(`MISSION ${m.code} — ${island.name}`, 28, 40);
  ctx.fillStyle = '#dcebf7'; ctx.font = '600 13.5px system-ui';
  ctx.fillText(`${s.aircraft.name} · ${s.failure.name}`, 28, 62);
  ctx.fillText(`Wind ${m.windKt} kt from ${String(m.windFromDeg).padStart(3, '0')}° · ${s.weather.name}`, 28, 82);
  ctx.fillText(`Rings ${s.nextRing}/${s.rings.length}   Score ${s.score}   ${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}`, 28, 104);
  // Warning banner.
  const warnCol = s.warning.includes('STALL') || s.warning.includes('SINK') ? '#ff4438'
    : s.warning.includes('TOUCHDOWN') ? '#37d067' : '#ffb020';
  if (Math.floor(t * 2.2) % 2 === 0 || s.warning.includes('TOUCHDOWN')) {
    ctx.fillStyle = 'rgba(20,8,6,0.72)'; roundRect(W / 2 - 230, 84, 460, 40, 9); ctx.fill();
    ctx.strokeStyle = warnCol; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = warnCol; ctx.font = '800 20px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('! ' + s.warning, W / 2, 111);
  }
  // Next-ring / runway direction arrow + distance.
  const target = s.rings[s.nextRing] || { x: island.runway.x, z: island.runway.z, y: island.runway.elev };
  const dist = Math.hypot(target.x - s.x, target.z - s.z);
  let rel = Math.atan2(target.x - s.x, target.z - s.z) - s.heading;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  const ax = W - 86, ay = 76;
  ctx.fillStyle = 'rgba(8,14,22,0.62)'; ctx.beginPath(); ctx.arc(ax, ay, 52, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,60,0.55)'; ctx.stroke();
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(rel);
  ctx.fillStyle = s.nextRing < s.rings.length ? '#ffd23c' : '#37d067';
  ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(13, 12); ctx.lineTo(0, 4); ctx.lineTo(-13, 12); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff'; ctx.font = '700 13px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(s.nextRing < s.rings.length ? `RING ${s.nextRing + 1}` : 'RUNWAY', ax, ay + 44);
  ctx.fillStyle = '#9fd0f2'; ctx.font = '600 12px system-ui';
  ctx.fillText(`${(dist / 1000).toFixed(1)} km`, ax, ay + 60);
  // Energy / glide bar bottom-left above panel.
  const panelH = clamp(H * 0.185, 104, 168);
  const glideRange = aglFt(s) * 0.3048 * s.aircraft.glide / 1000;
  ctx.fillStyle = 'rgba(8,14,22,0.6)'; roundRect(14, H - panelH - 52, 352, 40, 9); ctx.fill();
  ctx.fillStyle = '#9fd0f2'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'left';
  ctx.fillText(`GLIDE RANGE ≈ ${glideRange.toFixed(1)} km   ·   Q/E rudder vs yaw pull`, 26, H - panelH - 27);
}

// ---- scene -----------------------------------------------------------------
function renderFlight(s, t, camOverride = null) {
  let camPos, camHeading = s.heading, camPitch = s.pitch * 0.72, camRoll = s.roll * 0.55;
  const back = camMode === 1 ? 24 : 46, up = camMode === 1 ? 7 : 13;
  if (camOverride) { camPos = camOverride.pos; camHeading = camOverride.heading; camPitch = camOverride.pitch; camRoll = camOverride.roll || 0; }
  else {
    camPos = [
      s.x - Math.sin(s.heading) * back,
      s.y + up,
      s.z - Math.cos(s.heading) * back,
    ];
  }
  const cam = makeCamera(camPos[0], camPos[1], camPos[2], camHeading, camPitch, camRoll);
  drawSky(s.weather, camHeading, camPitch, t);
  drawTerrain(cam, s.island, s.weather, s.x, s.z);
  drawTrees(cam, s.island);
  drawRunway(cam, s.island, t);
  drawRings(cam, s, t);
  // Glide-path chevrons toward next target when low.
  drawAircraft(s, t, camMode === 1 ? 1.28 : 1);
  drawPanel(s, t);
  drawHUD(s, t);
  if (s.status !== 'flying') drawEndCard(s);
  if (paused) overlayText('PAUSED', 'P to resume · Esc for mission map');
  if (showHelp) drawHelp();
}

function overlayText(title, sub) {
  ctx.fillStyle = 'rgba(6,10,16,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff'; ctx.font = '800 52px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(title, W / 2, H / 2 - 8);
  ctx.fillStyle = '#bcd6ea'; ctx.font = '600 18px system-ui';
  ctx.fillText(sub, W / 2, H / 2 + 30);
}

function drawHelp() {
  ctx.fillStyle = 'rgba(6,10,16,0.78)'; roundRect(W / 2 - 330, H / 2 - 230, 660, 460, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,60,0.6)'; ctx.stroke();
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffd23c'; ctx.font = '800 26px system-ui';
  ctx.fillText('HOW TO FLY ON ONE ENGINE', W / 2 - 292, H / 2 - 182);
  const lines = [
    'Mouse or Arrow keys / WASD — stick (pitch + roll). Pull gently: stall kills glide.',
    'Q / E — rudder. The dead right engine yaws you right; hold left rudder (Q).',
    'Shift / Ctrl or mouse wheel — throttle on the ONE live engine. More power = more yaw.',
    'Space — air brake. C — camera. P — pause. R — restart mission. Esc — mission map.',
    '',
    'Thread every gold ring in order (+250 each), then land on the runway:',
    'aligned within 22°, under 112 kt, sink gentler than 950 ft/min, wings near level.',
    'Centreline and soft touchdowns pay bonus. Terrain, sea and hard arrivals end it.',
    '',
    '144 missions = 12 islands × 12 seeded slots. Every slot changes aircraft,',
    'failure, weather, wind, start altitude and ring count. Pick any tile on the map.',
  ];
  ctx.fillStyle = '#dcebf7'; ctx.font = '600 16.5px system-ui';
  lines.forEach((l, i) => ctx.fillText(l, W / 2 - 292, H / 2 - 140 + i * 30));
}

function drawEndCard(s) {
  const landed = s.status === 'landed';
  ctx.fillStyle = 'rgba(6,10,16,0.58)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(10,18,28,0.92)'; roundRect(W / 2 - 300, H / 2 - 190, 600, 360, 18); ctx.fill();
  ctx.strokeStyle = landed ? '#37d067' : '#ff5545'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = landed ? '#37d067' : '#ff5545'; ctx.font = '800 40px system-ui';
  ctx.fillText(landed ? 'YOU LANDED IT' : 'MISSION LOST', W / 2, H / 2 - 118);
  ctx.fillStyle = '#dcebf7'; ctx.font = '600 18px system-ui';
  ctx.fillText(s.warning, W / 2, H / 2 - 84);
  const td = s.touchdown || {};
  const rows = [
    ['Rings threaded', `${s.nextRing} / ${s.rings.length}`],
    ['Touchdown speed', `${Math.round(td.speedKt || 0)} kt`],
    ['Sink at touchdown', `${Math.round(td.vsiFpm || 0)} ft/min`],
    ['Time aloft', `${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}`],
    ['FINAL SCORE', String(s.score)],
  ];
  rows.forEach(([k, v], i) => {
    const y = H / 2 - 36 + i * 40;
    ctx.textAlign = 'left'; ctx.fillStyle = '#8fb8d8'; ctx.font = '600 17px system-ui';
    ctx.fillText(k, W / 2 - 210, y);
    ctx.textAlign = 'right'; ctx.fillStyle = i === 4 ? '#ffd23c' : '#fff';
    ctx.font = i === 4 ? '800 26px system-ui' : '700 18px system-ui';
    ctx.fillText(v, W / 2 + 210, y);
  });
  ctx.textAlign = 'center'; ctx.fillStyle = '#bcd6ea'; ctx.font = '600 16px system-ui';
  ctx.fillText('Enter / click — mission map      R — fly it again', W / 2, H / 2 + 140);
}

// ---- menu ------------------------------------------------------------------
function menuLayout() {
  const gridW = Math.min(W * 0.56, 760), gridH = Math.min(H * 0.52, 430);
  const gx = W / 2 - gridW / 2 - 130, gy = H * 0.30;
  return { gx, gy, gridW, gridH, cw: gridW / 12, ch: gridH / 12 };
}
function menuHit(mx, my) {
  const { gx, gy, cw, ch } = menuLayout();
  const col = Math.floor((mx - gx) / cw), row = Math.floor((my - gy) / ch);
  if (col >= 0 && col < 12 && row >= 0 && row < 12) return row * 12 + col;
  return null;
}

function renderMenu(t) {
  // Live backdrop: orbit a dawn island with the twin in frame.
  const preview = createFlight(MISSIONS[selected]);
  preview.roll = Math.sin(t * 0.4) * 0.22;
  preview.pitch = -0.03;
  const cam = makeCamera(
    preview.x - Math.sin(preview.heading) * 46, preview.y + 14,
    preview.z - Math.cos(preview.heading) * 46,
    preview.heading, -0.02, preview.roll * 0.5);
  drawSky(preview.weather, preview.heading, -0.02, t);
  drawTerrain(cam, preview.island, preview.weather, preview.x, preview.z);
  drawTrees(cam, preview.island);
  drawRunway(cam, preview.island, t);
  drawRings(cam, preview, t);
  drawAircraft(preview, t, 0.92);
  ctx.fillStyle = 'rgba(5,10,18,0.44)'; ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23c'; ctx.font = `800 ${clamp(W * 0.045, 34, 64)}px system-ui`;
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12;
  ctx.fillText('ONE ENGINE OUT', W / 2, H * 0.115);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff'; ctx.font = `700 ${clamp(W * 0.018, 16, 25)}px system-ui`;
  ctx.fillText('144 seeded island landings — your right engine just died. Glide the rings. Land the twin.', W / 2, H * 0.115 + 40);
  ctx.fillStyle = '#bcd6ea'; ctx.font = '600 15px system-ui';
  ctx.fillText('12 islands × 12 missions · 4 aircraft · 6 failure modes · 5 weathers · every tile below is a real, flyable landing', W / 2, H * 0.115 + 66);

  const { gx, gy, gridW, gridH, cw, ch } = menuLayout();
  ctx.fillStyle = 'rgba(8,14,22,0.78)'; roundRect(gx - 14, gy - 34, gridW + 28, gridH + 52, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,230,0.45)'; ctx.stroke();
  ctx.fillStyle = '#8fb8d8'; ctx.font = '700 13px system-ui'; ctx.textAlign = 'left';
  ctx.fillText('MISSION MAP — rows are islands, columns are seeded slots. Click a tile, click again (or Enter) to fly.', gx, gy - 12);
  const weatherHue = { dawn: '#e8906a', noon: '#5fb2dd', golden: '#e07840', dusk: '#9a6a9e', storm: '#7d93a5' };
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 12; col++) {
      const idx = row * 12 + col, m = MISSIONS[idx];
      const x = gx + col * cw + 2, y = gy + row * ch + 2;
      ctx.fillStyle = weatherHue[m.weather];
      ctx.globalAlpha = idx === selected ? 1 : 0.55;
      roundRect(x, y, cw - 4, ch - 4, 5); ctx.fill();
      ctx.globalAlpha = 1;
      if (idx === selected) {
        ctx.strokeStyle = '#ffd23c'; ctx.lineWidth = 3;
        roundRect(x - 1.5, y - 1.5, cw - 1, ch - 1, 6); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(8,14,22,0.88)'; ctx.font = `800 ${clamp(cw * 0.3, 10, 16)}px system-ui`; ctx.textAlign = 'center';
      ctx.fillText(m.code, x + cw / 2 - 2, y + ch / 2 + 2);
      ctx.font = `600 ${clamp(cw * 0.2, 8, 11)}px system-ui`;
      ctx.fillText(`${m.rings} rings`, x + cw / 2 - 2, y + ch / 2 + 15);
    }
  }
  // Detail card right of grid.
  const m = MISSIONS[selected], island = ISLANDS[m.island];
  const ac = byId(AIRCRAFT, m.aircraft), fail = byId(FAILURES, m.failure), wx = byId(WEATHERS, m.weather);
  const dx = gx + gridW + 34, dy = gy - 34, dw = Math.min(330, W - dx - 18);
  ctx.fillStyle = 'rgba(8,14,22,0.85)'; roundRect(dx, dy, dw, gridH + 52, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,60,0.55)'; ctx.stroke();
  ctx.textAlign = 'left';
  let ly = dy + 36;
  const line = (txt, font, col, dyStep = 26) => { ctx.font = font; ctx.fillStyle = col; ctx.fillText(txt, dx + 20, ly, dw - 36); ly += dyStep; };
  line(`MISSION ${m.code}`, '800 24px system-ui', '#ffd23c', 32);
  line(`${island.name} · peak ${island.peak} m`, '700 17px system-ui', '#ffffff');
  line(`Runway ${String(island.runway.headingDeg).padStart(3, '0')}° · ${island.runway.length} m`, '600 15px system-ui', '#bcd6ea');
  ly += 8;
  line(ac.name, '800 18px system-ui', ac.color);
  line(`${ac.kind} · stall ${ac.stallKt} kt · glide ${ac.glide}:1`, '600 14px system-ui', '#bcd6ea');
  ly += 8;
  line(fail.name, '800 16px system-ui', '#ff7a5c');
  line(fail.note, '600 13.5px system-ui', '#dcebf7', 22);
  ly += 8;
  line(`${wx.name} · wind ${m.windKt} kt / ${String(m.windFromDeg).padStart(3, '0')}°`, '700 15px system-ui', '#ffffff');
  line(`Start ${m.startAltFt.toLocaleString('en-US')} ft · ${(m.startDistM / 1000).toFixed(1)} km out · ${m.rings} rings`, '600 14px system-ui', '#bcd6ea');
  ly += 10;
  line('Counter the yaw with Q. Thread the', '600 14px system-ui', '#9fd0f2', 21);
  line('rings, then land aligned, slow, soft.', '600 14px system-ui', '#9fd0f2', 21);

  // Fly button + controls footer.
  const bw = 280, bx = W / 2 - bw / 2, by = H - 92;
  ctx.fillStyle = '#e8a81c'; ctx.shadowColor = '#e8a81c'; ctx.shadowBlur = 16;
  roundRect(bx, by, bw, 52, 13); ctx.fill(); ctx.shadowBlur = 0;
  ctx.fillStyle = '#1c1406'; ctx.font = '800 21px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(`FLY MISSION ${m.code}`, W / 2, by + 34);
  ctx.fillStyle = 'rgba(220,235,247,0.92)'; ctx.font = '600 14px system-ui';
  ctx.fillText('Arrows choose · Enter flies · R random mission · In flight: mouse/WASD stick · Q/E rudder · Shift/Ctrl throttle · Space brake · H help', W / 2, H - 18);
}

// ---- shot staging (deterministic frames for screenshots) -------------------
function stageShot(n) {
  if (n === '2') { selected = 37; mode = 'menu'; return; }
  const idx = n === '4' ? 15 : n === '3' ? 40 : 15;
  flight = createFlight(MISSIONS[idx]);
  selected = idx; mode = 'fly';
  const s = flight;
  if (n === '1') {
    // Just after failure, 850 m short of ring 1 with the island beyond it.
    const ring = s.rings[3];
    s.rings.slice(0, 3).forEach((r) => { r.hit = true; }); s.nextRing = 3;
    s.heading = Math.atan2(ring.x - s.x, ring.z - s.z);
    s.x = ring.x - Math.sin(s.heading) * 780 + Math.cos(s.heading) * 300; s.z = ring.z - Math.cos(s.heading) * 780 - Math.sin(s.heading) * 300; s.heading = Math.atan2(ring.x - s.x, ring.z - s.z);
    s.heading += 0.21; s.y = ring.y + 22; s.time = 148; s.score = 750; s.warning = 'ENGINE OUT';
    s.roll = 0.14; s.pitch = -0.05; s.speedKt = 116; s.throttle = 0.62; s.vsiFpm = -740;
    for (let i = 0; i < 22; i++) smoke.push({ x: 148 + i * 4.6, y: -16 - i * 2.2, r: 6 + i * 0.95, a: 0.36 - i * 0.013, vx: 0, vy: 0 });
  } else if (n === '3') {
    camMode = 1;
    const ring = s.rings[2];
    s.heading = Math.atan2(ring.x - s.x, ring.z - s.z);
    s.x = ring.x - Math.sin(s.heading) * 1050 - Math.cos(s.heading) * 240; s.z = ring.z - Math.cos(s.heading) * 1050 + Math.sin(s.heading) * 240; s.heading = Math.atan2(ring.x - s.x, ring.z - s.z);
    s.heading -= 0.23; s.y = ring.y + 60; s.time = 132;
    s.roll = -0.24; s.pitch = 0.02; s.speedKt = 98; s.throttle = 0.8; s.vsiFpm = -310;
    s.nextRing = 2; s.rings[0].hit = true; s.rings[1].hit = true; s.score = 500;
    s.warning = 'RING 2/' + s.rings.length;
    for (let i = 0; i < 18; i++) smoke.push({ x: 148 + i * 4.2, y: -16 - i * 2, r: 6 + i * 0.9, a: 0.34 - i * 0.015, vx: 0, vy: 0 });
  } else if (n === '4') {
    // Short final: place on extended centreline, low, runway filling frame.
    const rw = s.island.runway, hd = (rw.headingDeg * Math.PI) / 180;
    s.x = rw.x - Math.sin(hd) * 820 + Math.cos(hd) * 150; s.z = rw.z - Math.cos(hd) * 820 - Math.sin(hd) * 150;
    s.y = rw.elev + 96; s.time = 214; s.heading = Math.atan2(rw.x - s.x, rw.z - s.z); s.pitch = -0.075; s.roll = 0.05;
    s.speedKt = 84; s.throttle = 0.34; s.vsiFpm = -560;
    s.rings.forEach((r) => { r.hit = true; }); s.nextRing = s.rings.length; s.score = s.rings.length * 250;
    s.warning = 'RUNWAY IN SIGHT — LAND IT';
    for (let i = 0; i < 15; i++) smoke.push({ x: 148 + i * 4, y: -16 - i * 1.8, r: 5 + i * 0.8, a: 0.32 - i * 0.017, vx: 0, vy: 0 });
  }
}
if (SHOT) stageShot(SHOT);
else if (params.get('mission')) startMission(clamp(parseInt(params.get('mission'), 10) || 0, 0, TOTAL_MISSIONS - 1));

// ---- main loop ---------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = SHOT ? 12.0 : now / 1000;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (mode === 'menu') { menuT += dt; renderMenu(SHOT ? 4.2 : t); }
  else if (flight) {
    if (!SHOT && !paused && flight.status === 'flying') {
      stepFlight(flight, readInput(), dt);
      updateSmoke(dt);
      if (flight.nextRing !== lastRingCount) { lastRingCount = flight.nextRing; beep(880, 0.16); setTimeout(() => beep(1320, 0.2), 110); }
      if ((flight.stall || flight.warning.includes('SINK')) && now - lastWarnBeep > 650) { lastWarnBeep = now; beep(1180, 0.12, 0.035); }
      if (audio) {
        audio.osc.frequency.value = 46 + flight.throttle * 62;
        audio.osc2.frequency.value = 23 + flight.throttle * 31;
        audio.gain.gain.value = 0.018 + flight.throttle * 0.03;
      }
    }
    renderFlight(flight, t);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Exposed for the headless playtest / debugging; harmless in play.
window.__oneEngineOut = { MISSIONS, TOTAL_MISSIONS, get mode() { return mode; }, get flight() { return flight; }, startMission };
