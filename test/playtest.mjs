// Playtest for ONE ENGINE OUT — run: node test/playtest.mjs
// Asserts the title number against the data structures, exercises the
// physics (glide, stall, asymmetric yaw, rings, landing, ditching), and
// flies a full mission on a simple autopilot to prove it is winnable.
import assert from 'node:assert';
import {
  AIRCRAFT, FAILURES, ISLANDS, MISSIONS, MISSIONS_PER_ISLAND, TOTAL_MISSIONS, WEATHERS,
  createFlight, stepFlight, terrainHeight, runwayFrame,
} from '../game/src/sim.js';

let checks = 0;
const ok = (cond, msg) => { assert(cond, msg); checks++; console.log('ok -', msg); };

// ---- the number in the title, computed from the structures ----
ok(ISLANDS.length === 12, `12 islands (got ${ISLANDS.length})`);
ok(MISSIONS_PER_ISLAND === 12, '12 seeded slots per island');
ok(MISSIONS.length === 144 && TOTAL_MISSIONS === 144, `12 x 12 = 144 missions (got ${MISSIONS.length})`);
ok(new Set(MISSIONS.map((m) => m.id)).size === 144, '144 unique mission ids');
ok(new Set(MISSIONS.map((m) => m.seed)).size === 144, '144 unique mission seeds');
ok(new Set(MISSIONS.map((m) => m.code)).size === 144, '144 unique mission codes');
for (const island of ISLANDS) {
  const mine = MISSIONS.filter((m) => m.island === island.index);
  assert(mine.length === 12, `${island.name} has 12 missions`);
}
checks++; console.log('ok - every island has exactly 12 missions');
ok(AIRCRAFT.length === 4 && FAILURES.length === 6 && WEATHERS.length === 5,
  '4 aircraft, 6 failure modes, 5 weathers');
for (const list of [AIRCRAFT, FAILURES, WEATHERS]) {
  const key = list === AIRCRAFT ? 'aircraft' : list === FAILURES ? 'failure' : 'weather';
  for (const item of list) {
    assert(MISSIONS.some((m) => m[key] === item.id), `${item.id} is used by at least one mission`);
  }
}
checks++; console.log('ok - every aircraft/failure/weather appears in real missions');
for (const m of MISSIONS) {
  assert(m.rings >= 4 && m.rings <= 7, `mission ${m.code} ring count in range`);
  assert(m.windKt >= 4 && m.windKt <= 26, `mission ${m.code} wind in range`);
  const f = createFlight(m);
  assert(f.rings.length === m.rings, `mission ${m.code} builds its rings`);
  assert(f.y > terrainHeight(f.island, f.x, f.z) + 300, `mission ${m.code} starts safely airborne`);
  const rw = f.island.runway;
  assert(Math.abs(terrainHeight(f.island, rw.x, rw.z) - rw.elev) < 1,
    `mission ${m.code} runway surface is flat at its elevation`);
}
checks++; console.log('ok - all 144 missions build, start airborne, runway flat');

// Determinism: same mission twice, identical world.
const a = createFlight(MISSIONS[42]), b = createFlight(MISSIONS[42]);
ok(JSON.stringify(a.rings) === JSON.stringify(b.rings) && a.x === b.x && a.y === b.y,
  'mission generation is deterministic');

// ---- physics ----
function fly(state, input, seconds) {
  for (let t = 0; t < seconds; t += 1 / 60) stepFlight(state, input, 1 / 60);
  return state;
}
// Glide: throttle idle, nose level-ish -> descends but stays flying.
{
  const s = createFlight(MISSIONS[15]); s.throttle = 0;
  const y0 = s.y;
  fly(s, { pitch: 0, roll: 0, rudder: 0.4 }, 20);
  ok(s.status === 'flying' && s.y < y0 - 35, `idle glide descends (${Math.round(y0 - s.y)} m in 20 s)`);
}
// Asymmetric yaw: no rudder -> heading pulled toward dead right engine.
{
  const s = createFlight(MISSIONS[15]); s.throttle = 1;
  const h0 = s.heading;
  fly(s, { pitch: 0, roll: 0, rudder: 0 }, 10);
  let dh = s.heading - h0; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  ok(dh > 0.08, `dead-engine yaw pull turns right (${(dh * 180 / Math.PI).toFixed(1)} deg in 10 s, no rudder)`);
  const s2 = createFlight(MISSIONS[15]); s2.throttle = 1;
  fly(s2, { pitch: 0, roll: 0, rudder: 1 }, 10);
  let dh2 = s2.heading - h0; dh2 = Math.atan2(Math.sin(dh2), Math.cos(dh2));
  ok(dh2 < dh - 0.15, 'left rudder (Q) counters the yaw pull');
}
// Stall: haul the nose up at low speed -> stall flag + sink.
{
  const s = createFlight(MISSIONS[15]); s.speedKt = 62; s.throttle = 0.2;
  fly(s, { pitch: 1, roll: 0, rudder: 0.4 }, 6);
  ok(s.stall || s.speedKt < s.aircraft.stallKt + 6, `stall develops when slow and nose-high (${Math.round(s.speedKt)} kt)`);
}
// Ring hit: fly straight at ring 1 from 400 m out.
{
  const s = createFlight(MISSIONS[15]);
  const ring = s.rings[0];
  s.heading = Math.atan2(ring.x - s.x, ring.z - s.z);
  s.x = ring.x - Math.sin(s.heading) * 420; s.z = ring.z - Math.cos(s.heading) * 420;
  s.y = ring.y; s.pitch = 0; s.speedKt = 110;
  fly(s, { pitch: 0, roll: 0, rudder: 0.45 }, 14);
  ok(s.nextRing >= 1 && s.score >= 250, `ring 1 threaded for +250 (score ${s.score})`);
}
// Landing: stabilised short final touches down on the runway.
{
  const s = createFlight(MISSIONS[15]);
  const rw = s.island.runway, hd = (rw.headingDeg * Math.PI) / 180;
  s.x = rw.x - Math.sin(hd) * 1500; s.z = rw.z - Math.cos(hd) * 1500;
  s.y = rw.elev + 150; s.heading = hd; s.pitch = -0.06; s.speedKt = 86; s.throttle = 0.3;
  s.rings.forEach((r) => { r.hit = true; }); s.nextRing = s.rings.length;
  for (let t = 0; t < 90 && s.status === 'flying'; t += 1 / 60) {
    // Gentle autopilot: hold centreline, flare as the strip nears.
    const frame = runwayFrame(s.island, s.x, s.z);
    const target = hd - Math.atan2(frame.across, 150); // crab into wind, kill cross-track
    let err = target - s.heading; err = Math.atan2(Math.sin(err), Math.cos(err));
    const dist = Math.hypot(rw.x - s.x, rw.z - s.z);
    const wantY = rw.elev + Math.max(0, dist - 350) * 0.075;
    stepFlight(s, {
      pitch: Math.max(-1, Math.min(1, (Math.max(-0.09, Math.min(0.08, (wantY - s.y) * 0.0006 + (s.speedKt - 84) * 0.004)) - s.pitch) * 3)),
      roll: Math.max(-0.85, Math.min(0.85, err * 2.8)),
      rudder: 0.45, brake: dist < 400 && s.speedKt > 92,
      throttleDelta: s.y > wantY + 28 ? -0.6 : s.speedKt < 80 ? 0.5 : s.speedKt > 92 ? -0.5 : 0,
    }, 1 / 60);
  }
  ok(s.status === 'landed', `stabilised final lands (status ${s.status}, score ${s.score})`);
}
// Ditching: descend into the sea far from the island.
{
  const s = createFlight(MISSIONS[15]);
  s.x = 9000; s.z = 9000; s.y = 120; s.pitch = -0.3; s.speedKt = 90; s.throttle = 0;
  fly(s, { pitch: -0.25, roll: 0, rudder: 0 }, 30);
  ok(s.status === 'crashed' && s.warning.includes('SEA'), `sea ditching ends the mission (${s.warning})`);
}
// Full-mission autopilot: rings in order, then the runway. Proves winnable.
{
  const s = createFlight(MISSIONS[15]);
  for (let t = 0; t < 600 && s.status === 'flying'; t += 1 / 60) {
    const rw = s.island.runway;
    const target = s.rings[s.nextRing] || { x: rw.x, z: rw.z, y: rw.elev };
    const dist = Math.hypot(target.x - s.x, target.z - s.z);
    const frame = runwayFrame(s.island, s.x, s.z);
    const wantHeading = (s.nextRing >= s.rings.length && dist < 2600)
      ? (rw.headingDeg * Math.PI / 180) - Math.atan2(frame.across, 150)
      : Math.atan2(target.x - s.x, target.z - s.z);
    let err = wantHeading - s.heading; err = Math.atan2(Math.sin(err), Math.cos(err));
    const finalPhase = s.nextRing >= s.rings.length;
    const wantY = finalPhase ? rw.elev + Math.max(0, dist - 350) * 0.075 : target.y;
    const wantSpeed = finalPhase && dist < 2600 ? 84 : 104;
    stepFlight(s, {
      pitch: Math.max(-1, Math.min(1, (Math.max(-0.14, Math.min(0.09, (wantY - s.y) * 0.001 + (s.speedKt - wantSpeed) * 0.002)) - s.pitch) * 3)),
      roll: Math.max(-0.85, Math.min(0.85, err * 2.6)),
      rudder: 0.45,
      throttleDelta: finalPhase && s.y > wantY + 28 ? -0.6 : s.speedKt < wantSpeed - 2 ? 0.6 : s.speedKt > wantSpeed + 8 ? -0.5 : 0,
      brake: finalPhase && ((dist < 400 && s.speedKt > 92) || s.y > wantY + 45),
    }, 1 / 60);
  }
  console.log(`autopilot: status=${s.status} rings=${s.nextRing}/${s.rings.length} score=${s.score} time=${Math.round(s.time)}s warning=${s.warning}`);
  ok(s.nextRing >= 4, `autopilot threads at least 4 rings (${s.nextRing}/${s.rings.length})`);
  ok(s.status === 'landed', `autopilot lands mission 02-04 (status ${s.status}, score ${s.score})`);
}

console.log(`\nALL ${checks} CHECKS PASSED — 144 = 12 islands x 12 seeded missions`);
