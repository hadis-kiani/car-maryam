import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';

// Lightweight browser canvas & DOM shim so Three.js CanvasTextures & shaders run natively in Node
function makeMockCtx() {
  const grad = { addColorStop() {} };
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: '',
    lineJoin: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    fillRect() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    stroke() {},
    fillText() {},
    save() {},
    restore() {},
    scale() {},
    translate() {},
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
  };
}

globalThis.window = { devicePixelRatio: 1 };
globalThis.document = {
  createElement(tag) {
    if (tag === 'canvas') {
      return { width: 512, height: 512, getContext: () => makeMockCtx() };
    }
    return {};
  },
};

import { CARS, PAINT_COLORS, AI_DRIVERS, ENVIRONMENTS, I18N, RACE_LAPS } from '../src/config.js';
import { createRealisticCar } from '../src/carBuilder.js';
import { createTrack, BARRIER_HALF_WIDTH, ROAD_HALF_WIDTH, TRACK_SAMPLES } from '../src/track.js';
import { createEnvironment } from '../src/environment.js';
import { CarPhysics, resolveCarCollisions } from '../src/physics.js';
import { AIController } from '../src/ai.js';
import { ParticleSystem } from '../src/particles.js';

function assertNoNaNInSceneGraph(root, label) {
  let meshCount = 0;
  root.traverse((obj) => {
    if (obj.isMesh || obj.isPoints) {
      meshCount++;
      const pos = obj.geometry?.attributes?.position;
      if (pos) {
        for (let i = 0; i < pos.array.length; i++) {
          if (!Number.isFinite(pos.array[i])) {
            throw new Error(`NaN/Inf vertex found in ${label} (${obj.name || obj.type})`);
          }
        }
      }
      const norm = obj.geometry?.attributes?.normal;
      if (norm) {
        for (let i = 0; i < norm.array.length; i++) {
          if (!Number.isFinite(norm.array[i])) {
            throw new Error(`NaN/Inf normal found in ${label}`);
          }
        }
      }
    }
  });
  assert.ok(meshCount > 0, `${label} should contain meshes`);
  return meshCount;
}

console.log('1) Verifying all 5 3D supercar models & visual rigging...');
for (const car of CARS) {
  const rig = createRealisticCar(car, car.defaultPaint, { isPlayer: true });
  const meshes = assertNoNaNInSceneGraph(rig.root, `car:${car.id}`);
  assert.equal(rig.frontHubs.length, 2, `${car.id} must have 2 front steering hubs`);
  assert.equal(rig.wheelSpinners.length, 4, `${car.id} must have 4 spinning wheels`);

  // Check bounding box proportions (excluding light beams & hidden nitro flames)
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const isEffVisible = (o) => {
    let cur = o;
    while (cur) { if (!cur.visible) return false; cur = cur.parent; }
    return true;
  };
  rig.root.traverse((obj) => {
    if (obj.isMesh && isEffVisible(obj) && obj.name !== 'headlight_beam') {
      obj.geometry.computeBoundingBox();
      const b = obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld);
      box.union(b);
    }
  });
  const size = new THREE.Vector3();
  box.getSize(size);
  assert.ok(size.z > 4.4 && size.z < 5.8, `${car.id} length out of bounds: ${size.z.toFixed(2)}`);
  assert.ok(size.x > 1.8 && size.x < 2.8, `${car.id} width out of bounds: ${size.x.toFixed(2)}`);
  assert.ok(box.min.y > -0.15 && box.min.y < 0.15, `${car.id} tires must rest near y=0, got ${box.min.y.toFixed(3)}`);

  // Test paint change, headlights, and visual update
  for (const p of PAINT_COLORS) rig.setPaint(p.id);
  rig.setHeadlights(2.0);
  rig.updateVisuals(0.016, {
    speed: 45,
    steerAngle: 0.25,
    accelLong: 8.0,
    lateralG: 12.0,
    braking: true,
    reversing: false,
    nitroActive: true,
  });
  assert.ok(rig.wheelSpinners[0].rotation.x > 0, 'wheels must rotate forward (+X)');
  assert.ok(rig.frontHubs[0].rotation.y > 0, 'front wheels must steer left (+Y)');
  console.log(`   ✓ ${car.nameEn} (${meshes} meshes, ${size.x.toFixed(2)}m × ${size.y.toFixed(2)}m × ${size.z.toFixed(2)}m)`);
}

console.log('2) Verifying 3D racing circuit spline, clearance, triangle winding & spatial projection...');
const track = createTrack(8);
const trackMeshes = assertNoNaNInSceneGraph(track.group, 'track');
assert.ok(track.totalLength > 1700 && track.totalLength < 2800, `Unexpected track length: ${track.totalLength}`);

// Verify zero self-intersections with comfortable clearance
let minNonAdjDist = Infinity;
for (let i = 0; i < TRACK_SAMPLES; i += 2) {
  for (let j = i + 40; j < TRACK_SAMPLES; j += 2) {
    const wrapGap = Math.min(j - i, TRACK_SAMPLES - (j - i));
    if (wrapGap < 40) continue;
    const d = track.samples[i].pos.distanceTo(track.samples[j].pos);
    if (d < minNonAdjDist) minNonAdjDist = d;
  }
}
assert.ok(minNonAdjDist > BARRIER_HALF_WIDTH * 2 + 12, `Track too close to itself: ${minNonAdjDist.toFixed(1)}m`);

// Verify upward-facing triangle winding on main asphalt ribbon (child 0)
const asphaltGeo = track.group.children[0].geometry;
const aPos = asphaltGeo.attributes.position;
const aIdx = asphaltGeo.index;
const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3();
const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), faceN = new THREE.Vector3();
let minUpDot = 1;
for (let t = 0; t < aIdx.count; t += 3) {
  vA.fromBufferAttribute(aPos, aIdx.getX(t));
  vB.fromBufferAttribute(aPos, aIdx.getX(t + 1));
  vC.fromBufferAttribute(aPos, aIdx.getX(t + 2));
  e1.subVectors(vB, vA);
  e2.subVectors(vC, vA);
  faceN.crossVectors(e1, e2).normalize();
  if (faceN.y < minUpDot) minUpDot = faceN.y;
}
assert.ok(minUpDot > 0.90, `Asphalt triangle winding broken! min face normal Y = ${minUpDot.toFixed(3)}`);

// Verify projectPoint round-trip accuracy
for (let k = 0; k < 40; k++) {
  const s = k / 40;
  const lat = ((k % 5) - 2) * 3.5;
  const pose = track.getPoseAt(s, lat);
  const proj = track.projectPoint(pose.pos.x, pose.pos.z, pose.index);
  assert.ok(Math.abs(proj.signedLateral - lat) < 0.25, `Lateral mismatch: ${proj.signedLateral} vs ${lat}`);
  assert.ok(Math.abs(proj.elevation - pose.pos.y) < 0.25, `Elevation mismatch: ${proj.elevation} vs ${pose.pos.y}`);
}
console.log(`   ✓ Circuit OK (${track.totalLength.toFixed(0)}m, ${trackMeshes} meshes, min corridor gap ${minNonAdjDist.toFixed(1)}m, min face normal Y ${minUpDot.toFixed(3)})`);

console.log('3) Verifying 3D coastal & alpine environment + zero terrain-road clipping...');
const env = createEnvironment(track, ENVIRONMENTS.sunset, 8);
const envMeshes = assertNoNaNInSceneGraph(env.group, 'environment');

// Verify terrain mesh never protrudes above road surface, grandstand plaza, or showroom terrace
const terrainMesh = env.group.children[1];
const tPos = terrainMesh.geometry.attributes.position;
let roadClipCount = 0;
let showroomClipCount = 0;
for (let i = 0; i < tPos.count; i++) {
  const vx = tPos.getX(i);
  const vy = tPos.getY(i);
  const vz = tPos.getZ(i);
  const { dist, elev } = track.distanceToTrack(vx, vz);
  if (dist < ROAD_HALF_WIDTH + 1.0 && vy > elev - 0.02) {
    roadClipCount++;
  }
  const dShow = Math.hypot(vx - env.showroomPos.x, vz - env.showroomPos.z);
  if (dShow < 12 && vy > env.showroomPos.y - 0.5) {
    showroomClipCount++;
  }
}
assert.equal(roadClipCount, 0, `Terrain clips through road at ${roadClipCount} vertices!`);
assert.equal(showroomClipCount, 0, `Terrain clips through showroom at ${showroomClipCount} vertices!`);

for (const preset of Object.values(ENVIRONMENTS)) {
  env.applyPreset(preset);
}
env.update(0.016, 4.2);
console.log(`   ✓ Environment OK (${envMeshes} scene objects, 0 terrain/road clips, all 3 presets verified)`);

console.log('4) Verifying vehicle physics: acceleration, top speed, nitro, braking, reverse, steering & drift...');
const testCar = new CarPhysics(CARS[0], track, true);
// Place at the start of the long straight (z ~ -140 -> +165 = 305m dead straight)
testCar.placeOnTrack(0.93, 0, false);

// Full throttle acceleration test (4 seconds)
let timeTo100 = null;
for (let i = 0; i < 240; i++) {
  testCar.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false }, i / 60, true, 3, true);
  if (timeTo100 === null && testCar.speedKmh >= 100) timeTo100 = i / 60;
}
assert.ok(timeTo100 !== null && timeTo100 > 1.8 && timeTo100 < 5.0, `Unrealistic 0-100 time: ${timeTo100}s`);
assert.ok(testCar.gear >= 3, `Expected upshift >= gear 3, got ${testCar.gear}`);
const speedNoNitro = testCar.speedKmh;

// Nitro burst test (1.5 seconds straight)
for (let i = 0; i < 90; i++) {
  testCar.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: true }, 4 + i / 60, true, 3, true);
}
const speedWithNitro = testCar.speedKmh;
assert.ok(speedWithNitro > speedNoNitro + 20, `Nitro should boost speed noticeably (${speedNoNitro.toFixed(0)} -> ${speedWithNitro.toFixed(0)})`);
assert.ok(testCar.nitro < 80, 'Nitro should drain while boosting');

// Full brake -> stop -> reverse test
for (let i = 0; i < 300; i++) {
  testCar.step(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: false, nitro: false }, 6 + i / 60, true, 3, true);
}
assert.equal(testCar.gear, -1, 'Holding brake after stopping must engage Reverse gear');
assert.ok(testCar.speedLong < -4, `Car should reverse, speedLong = ${testCar.speedLong.toFixed(2)}`);

// Steering & handbrake drift test
testCar.placeOnTrack(0.0, 0, false);
for (let i = 0; i < 120; i++) {
  testCar.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false }, i / 60, true, 3, true);
}
const yawBefore = testCar.yaw;
let sawDrift = false;
for (let i = 0; i < 50; i++) {
  testCar.step(1 / 60, { throttle: 0.7, brake: 0, steer: 1, handbrake: true, nitro: false }, 2 + i / 60, true, 3, true);
  if (testCar.drifting || testCar.slipRatio > 0.25) sawDrift = true;
}
assert.ok(testCar.yaw > yawBefore + 0.15, 'Steer +1 (LEFT) must increase yaw');
assert.ok(sawDrift, 'Handbrake turn at speed must engage drift/tire slip');
console.log(`   ✓ Physics OK (0-100 km/h in ${timeTo100.toFixed(2)}s, 4s->5.5s Nitro ${speedNoNitro.toFixed(0)}->${speedWithNitro.toFixed(0)} km/h, Brake/Reverse/Drift verified)`);

console.log('5) Running full 3-lap AI race simulation & multi-car collision test...');
const aiCars = AI_DRIVERS.map((drv, idx) => {
  const phys = new CarPhysics(CARS[idx % CARS.length], track, false);
  phys.placeOnTrack(1.0 - (12 + idx * 8) / track.totalLength, idx % 2 === 0 ? 3.0 : -3.0, true);
  return { phys, ai: new AIController(drv, track) };
});

let simTime = 0;
const dt = 1 / 30;
let maxSteps = 30 * 240; // up to 4 minutes simulated race time
let finishedCount = 0;
for (let step = 0; step < maxSteps; step++) {
  simTime += dt;
  const allPhys = aiCars.map(c => c.phys);
  for (const c of aiCars) {
    const inp = c.ai.computeInput(dt, c.phys, allPhys, null);
    c.phys.step(dt, inp, simTime, true, RACE_LAPS, false);
    assert.ok(Number.isFinite(c.phys.x) && Number.isFinite(c.phys.z), 'Car position became NaN!');
    assert.ok(Math.abs(c.phys.signedLateral) <= BARRIER_HALF_WIDTH + 0.5, 'Car escaped guardrail!');
  }
  resolveCarCollisions(allPhys);
  finishedCount = aiCars.filter(c => c.phys.finished).length;
  if (finishedCount === aiCars.length) break;
}
assert.equal(finishedCount, aiCars.length, `All 5 AI racers should finish ${RACE_LAPS} laps, only ${finishedCount} finished`);
const fastestFinish = Math.min(...aiCars.map(c => c.phys.finishTime));
const bestAiLap = Math.min(...aiCars.map(c => c.phys.bestLapTime));
console.log(`   ✓ Full ${RACE_LAPS}-lap pack race completed! Winner: ${fastestFinish.toFixed(1)}s, Fastest lap: ${bestAiLap.toFixed(1)}s`);

console.log('6) Verifying particle system...');
const ps = new ParticleSystem(64);
ps.emitTireSmoke(0, 2, 0, 0.8);
ps.emitSparks(new THREE.Vector3(0, 2, 0), 10);
ps.emitNitroEmber(0, 2, 0, 0, 1);
ps.update(0.016);
assertNoNaNInSceneGraph(ps.points, 'particles');
console.log('   ✓ Particle system OK');

console.log('7) Auditing standalone index.html DOM IDs, i18n keys & zero external dependencies...');
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
assert.ok(!html.includes('/*__INLINE_CSS__*/'), 'Unreplaced CSS placeholder');
assert.ok(!html.includes('/*__INLINE_JS__*/'), 'Unreplaced JS placeholder');
assert.ok(!/<script[^>]+src=/i.test(html), 'index.html must not depend on external <script src>');
assert.ok(!/<link[^>]+href=["']https?:/i.test(html), 'index.html must not depend on external CDN <link>');

// Check all getElementById calls in src/ui.js and src/main.js exist in index.html
const uiSrc = readFileSync(resolve(process.cwd(), 'src/ui.js'), 'utf8');
const mainSrc = readFileSync(resolve(process.cwd(), 'src/main.js'), 'utf8');
const idRegex = /getElementById\(['"]([^'"]+)['"]\)|bindHold\(['"]([^'"]+)['"]/g;
const referencedIds = new Set();
for (const src of [uiSrc, mainSrc]) {
  let m;
  while ((m = idRegex.exec(src)) !== null) {
    referencedIds.add(m[1] || m[2]);
  }
}
for (const id of referencedIds) {
  assert.ok(html.includes(`id="${id}"`), `Missing DOM element id="${id}" in index.html!`);
}

// Check all data-i18n keys exist in both fa and en
const i18nRegex = /data-i18n="([^"]+)"/g;
let im;
let i18nChecked = 0;
while ((im = i18nRegex.exec(html)) !== null) {
  const key = im[1];
  assert.ok(key in I18N.fa, `Missing Persian i18n key: ${key}`);
  assert.ok(key in I18N.en, `Missing English i18n key: ${key}`);
  i18nChecked++;
}
console.log(`   ✓ Standalone index.html audit passed (${referencedIds.size} DOM IDs matched, ${i18nChecked} bilingual keys verified, 0 external deps)`);
console.log('\nALL VERIFICATION CHECKS PASSED!');
