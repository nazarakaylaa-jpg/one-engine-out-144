// ONE ENGINE OUT — deterministic mission data + flight simulation.
// Pure module: no DOM, no Math.random, no Date. The browser game and the
// Node playtest (test/playtest.mjs) import this exact file, so every number
// in the title is asserted against the same structures the player flies.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const AIRCRAFT = [
  { id: 'kestrel', name: 'Kestrel K-2', kind: 'light twin', stallKt: 58, glide: 11.5, power: 0.42, color: '#e8b33c', accent: '#20303e' },
  { id: 'albatross', name: 'Albatross A-9', kind: 'island freighter', stallKt: 66, glide: 9.8, power: 0.38, color: '#d95f43', accent: '#f2e7d5' },
  { id: 'petrel', name: 'Petrel P-4', kind: 'seaplane twin', stallKt: 54, glide: 12.6, power: 0.36, color: '#3fa7a0', accent: '#12333a' },
  { id: 'condor', name: 'Condor C-7', kind: 'mountain courier', stallKt: 62, glide: 10.7, power: 0.46, color: '#7d8fb0', accent: '#1c2433' },
];

export const FAILURES = [
  { id: 'seized', name: 'Right engine seized', drag: 0.16, yaw: 1.0, note: 'Prop windmilling, heavy drag, strong yaw pull.' },
  { id: 'fire', name: 'Right engine fire, shut down', drag: 0.10, yaw: 0.8, note: 'Feathered prop, smoke trail, yaw pull.' },
  { id: 'fuel', name: 'Fuel starvation, right tank dry', drag: 0.07, yaw: 0.65, note: 'Clean feather, mild yaw, glide is your friend.' },
  { id: 'oil', name: 'Oil pressure lost, right engine', drag: 0.12, yaw: 0.9, note: 'Rough running then silence. Watch the yaw.' },
  { id: 'bird', name: 'Bird strike, right prop bent', drag: 0.20, yaw: 1.15, note: 'Vibration and drag. Keep speed up.' },
  { id: 'gear', name: 'Engine out + gear stuck down', drag: 0.24, yaw: 0.85, note: 'Gear drag eats your glide. Aim close.' },
];

export const WEATHERS = [
  { id: 'dawn', name: 'Dawn calm', sky: ['#2b4a73', '#e8906a', '#ffd9a0'], sun: 0.16, fog: 0.000055, cloud: 0.25 },
  { id: 'noon', name: 'Trade-wind noon', sky: ['#1d5f9e', '#5fb2dd', '#cfeef7'], sun: 0.62, fog: 0.000035, cloud: 0.35 },
  { id: 'golden', name: 'Golden hour', sky: ['#33507e', '#e07840', '#ffc978'], sun: 0.10, fog: 0.00006, cloud: 0.3 },
  { id: 'dusk', name: 'Dusk squall line', sky: ['#232c4e', '#7a5a7e', '#e8a06a'], sun: 0.05, fog: 0.00009, cloud: 0.6 },
  { id: 'storm', name: 'Storm edge', sky: ['#2a3644', '#5d7183', '#a8bcc4'], sun: 0.3, fog: 0.00013, cloud: 0.85 },
];

const ISLAND_DEFS = [
  ['Tern Cay', 420], ['Mount Sable', 980], ['Palm Shoal', 260], ['Cinder Peak', 1240],
  ['Lagoon Rest', 180], ['Widow Rock', 760], ['Coral Crown', 340], ['Ashfall Isle', 1080],
  ['Gull Harbor', 300], ['Twin Sisters', 860], ['Salt Garden', 220], ['Ember Atoll', 560],
];

export const ISLANDS = ISLAND_DEFS.map(([name, peak], i) => {
  const rng = mulberry32(9100 + i * 733);
  const peaks = [];
  const nPeaks = 3 + Math.floor(rng() * 3);
  for (let p = 0; p < nPeaks; p++) {
    peaks.push({
      x: (rng() - 0.5) * 2400, z: (rng() - 0.5) * 2400,
      h: peak * (0.45 + rng() * 0.55), r: 650 + rng() * 950,
    });
  }
  const runwayHeading = Math.floor(rng() * 36) * 10; // degrees, multiple of 10
  return {
    index: i, name, peak, seed: 9100 + i * 733, peaks,
    radius: 1900 + rng() * 700,
    runway: {
      headingDeg: runwayHeading,
      length: 720 + Math.floor(rng() * 5) * 90, // 720..1080 m
      width: 34,
      x: (rng() - 0.5) * 700, z: (rng() - 0.5) * 700,
      elev: 14 + Math.floor(rng() * 30),
    },
    hue: Math.floor(rng() * 40) - 20,
  };
});

export const MISSIONS_PER_ISLAND = 12;

// 12 islands x 12 seeded slots = 144 playable landings. Every slot varies
// aircraft, failure, weather, wind, start altitude and ring count, all
// derived from its seed — nothing here is decorative.
export function buildMissions() {
  const missions = [];
  for (const island of ISLANDS) {
    for (let slot = 0; slot < MISSIONS_PER_ISLAND; slot++) {
      const seed = island.seed * 31 + slot * 1013 + 7;
      const rng = mulberry32(seed);
      const aircraft = AIRCRAFT[(island.index + slot) % AIRCRAFT.length];
      const failure = FAILURES[(island.index * 2 + slot) % FAILURES.length];
      const weather = WEATHERS[(island.index + slot * 2) % WEATHERS.length];
      missions.push({
        id: island.index * MISSIONS_PER_ISLAND + slot,
        code: `${String(island.index + 1).padStart(2, '0')}-${String(slot + 1).padStart(2, '0')}`,
        island: island.index, slot, seed,
        aircraft: aircraft.id, failure: failure.id, weather: weather.id,
        windKt: Math.round(4 + rng() * 22),
        windFromDeg: Math.floor(rng() * 36) * 10,
        startAltFt: Math.round((2400 + rng() * 2600) / 100) * 100,
        startDistM: Math.round(5800 + rng() * 2800),
        rings: 4 + Math.floor(rng() * 4), // 4..7
        parSec: Math.round(150 + rng() * 120),
      });
    }
  }
  return missions;
}

export const MISSIONS = buildMissions();
export const TOTAL_MISSIONS = ISLANDS.length * MISSIONS_PER_ISLAND;

export const byId = (list, id) => list.find((x) => x.id === id);

// ---- terrain -------------------------------------------------------------
// Height in metres at world (x,z); sea level is 0. Runway strip is flattened
// to runway elevation so a landing surface really exists in the heightfield.
export function terrainHeight(island, x, z) {
  const dCenter = Math.hypot(x, z);
  let h = -24 + 78 * Math.exp(-((dCenter / (island.radius * 0.92)) ** 2));
  // Peaks are suppressed near the runway so the approach corridor is
  // always flyable: full height only beyond ~1.7 km from the strip.
  const dRunway = Math.hypot(x - island.runway.x, z - island.runway.z);
  let peakScale = Math.max(0, Math.min(1, (dRunway - 620) / 1100));
  // Carve the approach corridor: no peak may block extended final.
  const rhd = (island.runway.headingDeg * Math.PI) / 180;
  const rdx = x - island.runway.x, rdz = z - island.runway.z;
  const rAlong = rdx * Math.sin(rhd) + rdz * Math.cos(rhd);
  const rAcross = rdx * Math.cos(rhd) - rdz * Math.sin(rhd);
  if (rAlong > -5200 && rAlong < island.runway.length / 2 + 1600) {
    peakScale = Math.min(peakScale, Math.max(0, Math.min(1, (Math.abs(rAcross) - 300) / 1000)));
  }
  for (const p of island.peaks) {
    const d = Math.hypot(x - p.x, z - p.z);
    h += p.h * peakScale * peakScale * Math.exp(-((d / p.r) ** 2));
  }
  // Deterministic detail so slopes are not billiard-smooth.
  h += 9 * Math.sin(x * 0.004 + island.seed) * Math.cos(z * 0.0034 - island.seed * 0.7)
     + 4 * Math.sin((x + z) * 0.011 + island.seed * 2.1);
  if (h < 2) h = Math.min(h, -2 + h * 0.2); // seabed shelves away
  const rw = island.runway;
  const hd = (rw.headingDeg * Math.PI) / 180;
  const dx = x - rw.x, dz = z - rw.z;
  const along = dx * Math.sin(hd) + dz * Math.cos(hd);
  const across = dx * Math.cos(hd) - dz * Math.sin(hd);
  const halfL = rw.length / 2 + 130, halfW = rw.width / 2 + 95;
  if (Math.abs(along) < halfL && Math.abs(across) < halfW) {
    const fx = 1 - Math.max(0, (Math.abs(along) - rw.length / 2) / 130);
    const fz = 1 - Math.max(0, (Math.abs(across) - rw.width / 2) / 95);
    const f = Math.min(1, Math.min(fx, fz) * 1.6);
    h = h * (1 - f) + rw.elev * f;
  }
  return h;
}

export function runwayFrame(island, x, z) {
  const rw = island.runway;
  const hd = (rw.headingDeg * Math.PI) / 180;
  const dx = x - rw.x, dz = z - rw.z;
  return {
    along: dx * Math.sin(hd) + dz * Math.cos(hd),
    across: dx * Math.cos(hd) - dz * Math.sin(hd),
    headingDeg: rw.headingDeg,
  };
}

// ---- flight --------------------------------------------------------------
const KT = 0.514444; // m/s per knot
const FT = 0.3048;   // m per foot

export function ringPositions(mission) {
  const island = ISLANDS[mission.island];
  const rw = island.runway;
  const rng = mulberry32(mission.seed ^ 0x51ab);
  const start = startPose(mission);
  const rings = [];
  for (let i = 0; i < mission.rings; i++) {
    const t = (i + 1) / (mission.rings + 1);
    const x = start.x + (rw.x - start.x) * t + (rng() - 0.5) * 620 * Math.sin(t * Math.PI);
    const z = start.z + (rw.z - start.z) * t + (rng() - 0.5) * 620 * Math.sin(t * Math.PI);
    // Convex altitude profile: descend early, flatten onto final, so the
    // last ring leaves a landable slope instead of a dive at the runway.
    const target = rw.elev + 115;
    const alt = target + (start.y - target) * Math.pow(1 - t, 1.45) + (rng() - 0.5) * 50;
    rings.push({ x, z, y: Math.max(alt, terrainHeight(island, x, z) + 130), r: 62, hit: false });
  }
  return rings;
}

export function startPose(mission) {
  const island = ISLANDS[mission.island];
  const rw = island.runway;
  // Start on extended final, offset sideways so the player must manoeuvre.
  const hd = (rw.headingDeg * Math.PI) / 180;
  const rng = mulberry32(mission.seed ^ 0x9e37);
  const side = (rng() - 0.5) * 1600;
  const x = rw.x - Math.sin(hd) * mission.startDistM + Math.cos(hd) * side;
  const z = rw.z - Math.cos(hd) * mission.startDistM - Math.sin(hd) * side;
  return { x, z, y: mission.startAltFt * FT, heading: hd + (rng() - 0.5) * 0.35 };
}

export function createFlight(mission) {
  const start = startPose(mission);
  return {
    mission, island: ISLANDS[mission.island],
    aircraft: byId(AIRCRAFT, mission.aircraft),
    failure: byId(FAILURES, mission.failure),
    weather: byId(WEATHERS, mission.weather),
    x: start.x, z: start.z, y: start.y,
    heading: start.heading, pitch: -0.02, roll: 0,
    speedKt: 118, throttle: 0.55, vsiFpm: -620,
    rings: ringPositions(mission), nextRing: 0, score: 0,
    time: 0, status: 'flying', stall: false, warning: 'ENGINE OUT',
    touchdown: null,
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// input: {pitch:-1..1 (pull +), roll:-1..1 (right +), rudder:-1..1, throttleDelta, brake}
export function stepFlight(s, input, dt) {
  if (s.status !== 'flying') return s;
  dt = clamp(dt, 0, 0.05);
  s.time += dt;
  const ac = s.aircraft, fail = s.failure;

  s.throttle = clamp(s.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  const speedFactor = clamp(s.speedKt / 110, 0.45, 1.25);

  // Attitude: stick moves pitch/roll toward commanded bank; stall drops nose.
  s.stall = s.speedKt < ac.stallKt;
  const targetRoll = (input.roll || 0) * 0.85;
  s.roll += (targetRoll - s.roll) * Math.min(1, dt * 3.2);
  const pitchRate = (input.pitch || 0) * 0.55 * speedFactor - (s.stall ? 0.5 : 0);
  s.pitch = clamp(s.pitch + pitchRate * dt - s.pitch * dt * 0.12, -0.62, 0.5);

  // Turn from bank, plus asymmetric-thrust yaw toward the dead (right)
  // engine, countered by rudder. This pull IS the mechanic.
  const turnRate = (9.81 * Math.tan(s.roll)) / Math.max(28, s.speedKt * KT);
  const yawPull = fail.yaw * (0.018 + s.throttle * 0.052) * (95 / Math.max(55, s.speedKt));
  s.heading += (turnRate + yawPull - (input.rudder || 0) * 0.09) * dt;
  s.heading = wrapPi(s.heading);

  // Energy: one engine at partial power vs drag, gravity along flight path.
  const thrust = s.throttle * ac.power * 3.4;            // m/s^2-ish, one engine only
  const drag = 0.55 + fail.drag * 3.2 + (s.speedKt / 150) ** 2 * 1.15
    + Math.abs(s.roll) * 0.35 + (input.brake ? 1.5 : 0);
  const gravityAlong = -9.81 * Math.sin(s.pitch);
  const accelKt = (thrust - drag + gravityAlong * 0.55) / KT * 0.32;
  s.speedKt = clamp(s.speedKt + accelKt * dt, 28, 215);

  // Vertical: flight-path angle minus glide sink at current speed.
  // Flight path = attitude (trimmed ~2.5 deg nose-down for best glide)
  // minus glide sink, plus what the one live engine can still give.
  const sinkMs = (s.speedKt * KT) / ac.glide * (1 + fail.drag * 1.3)
    + (s.stall ? 7.5 : 0) + Math.abs(s.roll) * 1.2;
  const climbMs = Math.sin(s.pitch) * s.speedKt * KT
    - sinkMs * 0.45 + s.throttle * ac.power * 6.0;
  s.vsiFpm = climbMs / FT * 60;
  s.y += climbMs * dt;

  // Ground track: heading + wind drift.
  const windRad = (s.mission.windFromDeg * Math.PI) / 180;
  const windMs = s.mission.windKt * KT;
  const vx = Math.sin(s.heading) * s.speedKt * KT - Math.sin(windRad) * windMs;
  const vz = Math.cos(s.heading) * s.speedKt * KT - Math.cos(windRad) * windMs;
  s.x += vx * dt; s.z += vz * dt;

  // Rings, in order.
  const ring = s.rings[s.nextRing];
  if (ring) {
    const d = Math.hypot(s.x - ring.x, s.y - ring.y, s.z - ring.z);
    if (d < ring.r) {
      ring.hit = true; s.nextRing++;
      s.score += 250;
      s.warning = s.nextRing >= s.rings.length ? 'RUNWAY IN SIGHT — LAND IT' : `RING ${s.nextRing}/${s.rings.length}`;
    }
  }

  // Ground contact.
  const ground = terrainHeight(s.island, s.x, s.z);
  if (s.y <= ground + 2.2) {
    s.y = ground + 2.2;
    const frame = runwayFrame(s.island, s.x, s.z);
    const rw = s.island.runway;
    const headErr = Math.abs(((s.heading * 180 / Math.PI - rw.headingDeg + 540) % 360) - 180);
    const onRunway = Math.abs(frame.along) <= rw.length / 2 && Math.abs(frame.across) <= rw.width / 2;
    s.touchdown = { onRunway, headErr, speedKt: s.speedKt, vsiFpm: s.vsiFpm, roll: s.roll };
    if (onRunway && headErr < 22 && s.speedKt < 112 && s.vsiFpm > -950 && Math.abs(s.roll) < 0.35) {
      s.status = 'landed';
      const centerBonus = Math.round(400 * (1 - Math.abs(frame.across) / (rw.width / 2)));
      const softBonus = Math.round(clamp(300 + s.vsiFpm * 0.3, 0, 300));
      s.score += 1000 + centerBonus + softBonus;
      s.warning = 'TOUCHDOWN — YOU MADE IT';
    } else {
      s.status = 'crashed';
      s.warning = onRunway ? 'HARD ARRIVAL — AIRFRAME BENT' : (ground < 1 ? 'DITCHED IN THE SEA' : 'TERRAIN IMPACT');
    }
  }
  if (s.status === 'flying') {
    if (s.stall) s.warning = 'STALL — NOSE DOWN';
    else if (s.y - ground < 120 && s.vsiFpm < -1100) s.warning = 'SINK RATE — PULL UP';
    else if (!s.warning.startsWith('RING') && !s.warning.startsWith('RUNWAY')) s.warning = 'ENGINE OUT';
  }
  return s;
}

export function headingDeg(s) {
  return ((s.heading * 180 / Math.PI) % 360 + 360) % 360;
}
export function altitudeFt(s) { return s.y / FT; }
export function aglFt(s) { return (s.y - Math.max(0, terrainHeight(s.island, s.x, s.z))) / FT; }
