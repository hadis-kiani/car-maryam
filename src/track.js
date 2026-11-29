// Closed-loop 3D Coastal & Alpine Racing Circuit with banking, kerbs, guardrails, gantries & fast spatial queries

import * as THREE from 'three';
import {
  createAsphaltTextures,
  createKerbTexture,
  createStartFinishTexture,
  createBannerTexture,
  createChevronTexture,
} from './textures.js';

export const ROAD_HALF_WIDTH = 9.0;      // 18m total asphalt width
export const KERB_WIDTH = 1.15;          // Red/white 3D racing curbs
export const BARRIER_HALF_WIDTH = 12.8;  // Exact visual & physics guardrail offset
export const TRACK_SAMPLES = 720;

// Handcrafted closed-loop control points (x, y, z)
// Sample 0 sits near (0, 2, 0) heading along +Z (Start/Finish straight!)
// East (+X) & North (+Z) open to Coastal Ocean Bay; West (-X) climbs into Alpine Hills.
const RAW_CONTROL_POINTS = [
  [0,    2.0,    0],    // 0: Start / Finish line
  [0,    2.0,  165],    // 1: End of Main Coastal Straight
  [-45,  2.3,  300],    // 2: Turn 1 fast entry
  [-160, 3.2,  355],    // 3: Turn 2 sweeping coastal bay apex
  [-300, 5.5,  310],    // 4: Coastal exit climbing west
  [-395, 10.5, 200],    // 5: Uphill sweep into Alpine foothills
  [-345, 14.8,  75],    // 6: Alpine S-Curve Left
  [-420, 18.0, -55],    // 7: Alpine S-Curve Right
  [-445, 19.2, -205],   // 8: High Panoramic Ridge Straight
  [-355, 16.5, -325],   // 9: Alpine Ridge Sweeping Hairpin
  [-210, 11.2, -330],   // 10: Fast Downhill Descent
  [-95,   5.8, -285],   // 11: Fast Final Sweeper Entry
  [-12,   2.4, -215],   // 12: Final Corner exit onto Main Straight
  [0,     2.0, -110],   // 13: Flat Start Straight approach
];

export function createTrack(maxAniso = 8) {
  const controlPts = RAW_CONTROL_POINTS.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(controlPts, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();

  // Sample spline evenly by arc-length
  const worldUp = new THREE.Vector3(0, 1, 0);
  const samples = [];
  const rawPos = [];
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const u = i / TRACK_SAMPLES;
    rawPos.push(curve.getPointAt(u));
  }

  // First pass: positions, tangents, horizontal left vector, raw curvature
  const rawCurvature = new Float32Array(TRACK_SAMPLES);
  const tangents = [];
  const lefts = [];

  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const prev = rawPos[(i - 1 + TRACK_SAMPLES) % TRACK_SAMPLES];
    const next = rawPos[(i + 1) % TRACK_SAMPLES];
    const tan = new THREE.Vector3().subVectors(next, prev).normalize();
    tangents.push(tan);
    // Left = up × tangent (matches our +X = Left convention when tangent = +Z)
    const left = new THREE.Vector3().crossVectors(worldUp, tan).normalize();
    lefts.push(left);
  }

  const segLen = totalLength / TRACK_SAMPLES;
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const tPrev = tangents[(i - 2 + TRACK_SAMPLES) % TRACK_SAMPLES];
    const tNext = tangents[(i + 2) % TRACK_SAMPLES];
    const dTan = new THREE.Vector3().subVectors(tNext, tPrev);
    // Positive curvature = road bends LEFT
    rawCurvature[i] = dTan.dot(lefts[i]) / (4 * segLen);
  }

  // Smooth curvature for silky banking transitions
  const smoothCurvature = new Float32Array(TRACK_SAMPLES);
  const bankSmoothR = 10;
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    let sum = 0;
    for (let k = -bankSmoothR; k <= bankSmoothR; k++) {
      sum += rawCurvature[(i + k + TRACK_SAMPLES) % TRACK_SAMPLES];
    }
    smoothCurvature[i] = sum / (bankSmoothR * 2 + 1);
  }

  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const pos = rawPos[i];
    const tangent = tangents[i];
    const flatLeft = lefts[i];
    const kappa = smoothCurvature[i];
    // Gentle realistic banking up to ~7 degrees on tighter curves
    const bankAngle = THREE.MathUtils.clamp(kappa * 8.5, -0.12, 0.12);
    const cosB = Math.cos(bankAngle);
    const sinB = Math.sin(bankAngle);

    // When curving left (kappa > 0), inner (+left) dips slightly & outer (-left) lifts
    const bankedLeft = new THREE.Vector3(
      flatLeft.x * cosB,
      flatLeft.y * cosB - sinB,
      flatLeft.z * cosB
    ).normalize();

    // Up normal = tangent × bankedLeft (verified: (0,0,1) × (1,0,0) = (0,1,0))
    const normal = new THREE.Vector3().crossVectors(tangent, bankedLeft).normalize();

    samples.push({
      index: i,
      s: i / TRACK_SAMPLES,
      dist: (i / TRACK_SAMPLES) * totalLength,
      pos,
      tangent,
      left: bankedLeft,
      flatLeft,
      normal,
      bankAngle,
      curvature: kappa,
    });
  }

  // Minimap bounding box & normalized 2D polyline
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const smp of samples) {
    if (smp.pos.x < minX) minX = smp.pos.x;
    if (smp.pos.x > maxX) maxX = smp.pos.x;
    if (smp.pos.z < minZ) minZ = smp.pos.z;
    if (smp.pos.z > maxZ) maxZ = smp.pos.z;
  }
  const mapSpan = Math.max(maxX - minX, maxZ - minZ) + 40;
  const mapMidX = (minX + maxX) * 0.5;
  const mapMidZ = (minZ + maxZ) * 0.5;

  function worldToMinimap(x, z) {
    // Flip X so looking +Z has right on right side of minimap (like standard top-down map)
    return {
      u: 0.5 - (x - mapMidX) / mapSpan,
      v: 0.5 - (z - mapMidZ) / mapSpan,
    };
  }

  const minimapPath = [];
  for (let i = 0; i < TRACK_SAMPLES; i += 4) {
    minimapPath.push(worldToMinimap(samples[i].pos.x, samples[i].pos.z));
  }

  // Build 3D Track Visual Group
  const group = new THREE.Group();

  // Helper to construct a continuous closed ribbon mesh along the track
  function buildTrackRibbon(leftLat, rightLat, leftYOff, rightYOff, uLeft, uRight, vRepeatPerMeter) {
    const vertCount = (TRACK_SAMPLES + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = [];

    for (let i = 0; i <= TRACK_SAMPLES; i++) {
      const smp = samples[i % TRACK_SAMPLES];
      const dist = i * segLen;

      const pL = smp.pos.clone()
        .addScaledVector(smp.left, leftLat)
        .addScaledVector(smp.normal, leftYOff);
      const pR = smp.pos.clone()
        .addScaledVector(smp.left, rightLat)
        .addScaledVector(smp.normal, rightYOff);

      const vi = i * 2;
      positions[vi * 3]     = pL.x;
      positions[vi * 3 + 1] = pL.y;
      positions[vi * 3 + 2] = pL.z;

      positions[(vi + 1) * 3]     = pR.x;
      positions[(vi + 1) * 3 + 1] = pR.y;
      positions[(vi + 1) * 3 + 2] = pR.z;

      normals[vi * 3]     = smp.normal.x;
      normals[vi * 3 + 1] = smp.normal.y;
      normals[vi * 3 + 2] = smp.normal.z;

      normals[(vi + 1) * 3]     = smp.normal.x;
      normals[(vi + 1) * 3 + 1] = smp.normal.y;
      normals[(vi + 1) * 3 + 2] = smp.normal.z;

      uvs[vi * 2]     = uLeft;
      uvs[vi * 2 + 1] = dist * vRepeatPerMeter;
      uvs[(vi + 1) * 2]     = uRight;
      uvs[(vi + 1) * 2 + 1] = dist * vRepeatPerMeter;

      if (i < TRACK_SAMPLES) {
        const a = vi;
        const b = vi + 1;
        const c = vi + 2;
        const d = vi + 3;
        // Ensure upward-facing triangle winding (CCW viewed from +Y)
        // Left is +X, forward is +Z: (pL0, pL1, pR0) has cross (0,0,1) x (-1,0,0) = (0,-1,0)
        // So (a, b, c) -> (pL0 -> pR0) x (pL0 -> pL1) = (-1,0,0) x (0,0,1) = (0,+1,0) UP!
        indices.push(a, b, c);
        indices.push(b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  // 1. Main Asphalt Surface
  const { map: asphaltMap, roughnessMap: asphaltRough } = createAsphaltTextures(maxAniso);
  const asphaltGeo = buildTrackRibbon(
    ROAD_HALF_WIDTH, -ROAD_HALF_WIDTH,
    0.0, 0.0,
    0, 1,
    1 / 16
  );
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: asphaltMap,
    roughnessMap: asphaltRough,
    roughness: 0.85,
    metalness: 0.06,
  });
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  group.add(asphaltMesh);

  // 2. Sculpted 3D Red/White Racing Kerbs (Left & Right)
  const kerbTex = createKerbTexture(maxAniso);
  const kerbMat = new THREE.MeshStandardMaterial({
    map: kerbTex,
    roughness: 0.72,
    metalness: 0.05,
  });

  const leftKerbGeo = buildTrackRibbon(
    ROAD_HALF_WIDTH + KERB_WIDTH, ROAD_HALF_WIDTH - 0.05,
    0.09, 0.015,
    0, 1,
    1 / 6.0
  );
  const rightKerbGeo = buildTrackRibbon(
    -(ROAD_HALF_WIDTH - 0.05), -(ROAD_HALF_WIDTH + KERB_WIDTH),
    0.015, 0.09,
    0, 1,
    1 / 6.0
  );
  const leftKerb = new THREE.Mesh(leftKerbGeo, kerbMat);
  const rightKerb = new THREE.Mesh(rightKerbGeo, kerbMat);
  leftKerb.receiveShadow = true;
  rightKerb.receiveShadow = true;
  group.add(leftKerb, rightKerb);

  // 3. Runoff Shoulder Aprons (tarmac/gravel verge out to guardrail)
  const shoulderMat = new THREE.MeshStandardMaterial({
    color: 0x454a42,
    roughness: 0.95,
    metalness: 0.02,
  });
  const leftShoulder = new THREE.Mesh(
    buildTrackRibbon(BARRIER_HALF_WIDTH + 0.6, ROAD_HALF_WIDTH + KERB_WIDTH - 0.05, -0.02, 0.05, 0, 1, 0.1),
    shoulderMat
  );
  const rightShoulder = new THREE.Mesh(
    buildTrackRibbon(-(ROAD_HALF_WIDTH + KERB_WIDTH - 0.05), -(BARRIER_HALF_WIDTH + 0.6), 0.05, -0.02, 0, 1, 0.1),
    shoulderMat
  );
  leftShoulder.receiveShadow = true;
  rightShoulder.receiveShadow = true;
  group.add(leftShoulder, rightShoulder);

  // 4. Continuous Metallic Armco Guardrails (Left & Right) + Instanced Support Posts
  function buildGuardrailRibbon(latSign) {
    const lat = latSign * (BARRIER_HALF_WIDTH + 0.25);
    const vertCount = (TRACK_SAMPLES + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const indices = [];

    for (let i = 0; i <= TRACK_SAMPLES; i++) {
      const smp = samples[i % TRACK_SAMPLES];
      const base = smp.pos.clone().addScaledVector(smp.left, lat);
      const pBot = base.clone().addScaledVector(smp.normal, 0.42);
      const pTop = base.clone().addScaledVector(smp.normal, 0.96);

      const vi = i * 2;
      positions[vi * 3] = pBot.x;
      positions[vi * 3 + 1] = pBot.y;
      positions[vi * 3 + 2] = pBot.z;
      positions[(vi + 1) * 3] = pTop.x;
      positions[(vi + 1) * 3 + 1] = pTop.y;
      positions[(vi + 1) * 3 + 2] = pTop.z;

      if (i < TRACK_SAMPLES) {
        const a = vi, b = vi + 1, c = vi + 2, d = vi + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  const railMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.72,
    roughness: 0.34,
    side: THREE.DoubleSide,
  });
  const leftRail = new THREE.Mesh(buildGuardrailRibbon(1), railMat);
  const rightRail = new THREE.Mesh(buildGuardrailRibbon(-1), railMat);
  leftRail.castShadow = true;
  rightRail.castShadow = true;
  leftRail.receiveShadow = true;
  rightRail.receiveShadow = true;
  group.add(leftRail, rightRail);

  // Guardrail posts (InstancedMesh for ultra-low draw calls)
  const postStep = 3;
  const postPairs = Math.floor(TRACK_SAMPLES / postStep);
  const postGeo = new THREE.BoxGeometry(0.14, 1.05, 0.14);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.45 });
  const postsInst = new THREE.InstancedMesh(postGeo, postMat, postPairs * 2);
  const dummy = new THREE.Object3D();
  let pIdx = 0;
  for (let i = 0; i < TRACK_SAMPLES; i += postStep) {
    if (pIdx >= postPairs * 2) break;
    const smp = samples[i];
    for (const side of [-1, 1]) {
      const p = smp.pos.clone()
        .addScaledVector(smp.left, side * (BARRIER_HALF_WIDTH + 0.38))
        .addScaledVector(smp.normal, 0.48);
      dummy.position.copy(p);
      dummy.rotation.set(0, Math.atan2(smp.tangent.x, smp.tangent.z), 0);
      dummy.updateMatrix();
      postsInst.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  postsInst.instanceMatrix.needsUpdate = true;
  group.add(postsInst);

  // 5. Checkered Start/Finish Line Strip
  const startSmp = samples[0];
  const sfMat = new THREE.MeshStandardMaterial({
    map: createStartFinishTexture(maxAniso),
    roughness: 0.75,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const sfMesh = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 1.94, 4.2), sfMat);
  sfMesh.rotation.x = -Math.PI / 2;
  sfMesh.rotation.z = -Math.atan2(startSmp.tangent.x, startSmp.tangent.z);
  sfMesh.position.copy(startSmp.pos).add(new THREE.Vector3(0, 0.04, 0));
  sfMesh.receiveShadow = true;
  group.add(sfMesh);

  // 6. Grand Start/Finish Gantry + 5 Working F1-Style Countdown Lights
  const gantryLights = [];
  function buildGantry(sampleIdx, title, subtitle, bgHex, accentHex, withStartLights = false) {
    const smp = samples[sampleIdx % TRACK_SAMPLES];
    const g = new THREE.Group();
    g.position.copy(smp.pos);
    g.rotation.y = Math.atan2(smp.tangent.x, smp.tangent.z);

    const span = BARRIER_HALF_WIDTH * 2 + 1.8;
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.35 });
    const trimMat = new THREE.MeshStandardMaterial({ color: accentHex, metalness: 0.4, roughness: 0.3 });

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.8, 1.1), pillarMat);
      pillar.position.set(side * (span * 0.5), 4.4, 0);
      pillar.castShadow = true;
      g.add(pillar);

      const accent = new THREE.Mesh(new THREE.BoxGeometry(0.96, 8.8, 0.16), trimMat);
      accent.position.set(side * (span * 0.5), 4.4, -0.52);
      g.add(accent);
    }

    // Overhead bridge beam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 1.2, 2.2, 1.4), pillarMat);
    beam.position.set(0, 8.2, 0);
    beam.castShadow = true;
    g.add(beam);

    // Front & Back Motorsport Banner Signage
    const bannerTex = createBannerTexture(title, subtitle, bgHex, accentHex);
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissive: 0xffffff,
      emissiveMap: bannerTex,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const frontBanner = new THREE.Mesh(new THREE.PlaneGeometry(span - 1.5, 2.0), bannerMat);
    frontBanner.position.set(0, 8.2, -0.73);
    frontBanner.rotation.y = Math.PI;
    g.add(frontBanner);

    const backBanner = new THREE.Mesh(new THREE.PlaneGeometry(span - 1.5, 2.0), bannerMat);
    backBanner.position.set(0, 8.2, 0.73);
    g.add(backBanner);

    // 5 F1 Countdown Light Pods facing oncoming drivers (-Z)
    if (withStartLights) {
      const podHousing = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 1.05, 0.65),
        new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.4, metalness: 0.5 })
      );
      podHousing.position.set(0, 6.55, -0.65);
      g.add(podHousing);

      for (let i = 0; i < 5; i++) {
        const bulbMat = new THREE.MeshStandardMaterial({
          color: 0x222630,
          emissive: 0x000000,
          emissiveIntensity: 0.0,
          roughness: 0.2,
        });
        const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16), bulbMat);
        bulb.rotation.x = Math.PI / 2;
        // Facing -Z (approaching grid cars look along +Z at the back face)
        bulb.position.set(-2.4 + i * 1.2, 6.55, -0.96);
        g.add(bulb);
        gantryLights.push(bulbMat);
      }
    }

    group.add(g);
  }

  buildGantry(0, 'APEX TURBO GP', 'START  •  FINISH', '#0f172a', '#ef4444', true);
  buildGantry(190, 'COASTAL BAY', 'APEX CIRCUIT', '#0c2340', '#0ea5e9', false);
  buildGantry(425, 'ALPINE RIDGE', 'FULL THROTTLE', '#1a1528', '#f59e0b', false);
  buildGantry(610, 'FINAL SECTOR', 'TURBO ZONE', '#0f2419', '#10b981', false);

  // 7. Automatic Corner Warning Chevron Boards on outside of tight turns
  const chevronTex = createChevronTexture();
  const chevronMat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    emissive: 0xfacc15,
    emissiveMap: chevronTex,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const chevronBackMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7 });
  const chevronGeo = new THREE.BoxGeometry(3.2, 1.35, 0.16);

  for (let i = 0; i < TRACK_SAMPLES; i += 10) {
    const smp = samples[i];
    if (Math.abs(smp.curvature) > 0.0068) {
      // Outside of turn: if bending LEFT (curvature > 0), outside is RIGHT (-1)
      const outsideSign = smp.curvature > 0 ? -1 : 1;
      const pos = smp.pos.clone()
        .addScaledVector(smp.left, outsideSign * (BARRIER_HALF_WIDTH + 1.15))
        .addScaledVector(smp.normal, 1.75);

      const board = new THREE.Mesh(chevronGeo, [
        chevronBackMat, chevronBackMat, chevronBackMat, chevronBackMat,
        chevronMat, chevronMat
      ]);
      board.position.copy(pos);
      // Orient facing oncoming traffic along tangent
      const yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
      board.rotation.y = yaw + (smp.curvature > 0 ? -0.35 : 0.35);
      // Flip arrow direction if bending left vs right
      if (smp.curvature > 0) board.scale.x = -1;
      group.add(board);

      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 1.7, 6),
        postMat
      );
      post.position.copy(pos).add(new THREE.Vector3(0, -0.95, 0));
      group.add(post);
    }
  }

  // Fast spatial projection onto the track
  const tmpDiff = new THREE.Vector3();
  function projectPoint(x, z, hintIndex = -1) {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex >= 0 && hintIndex < TRACK_SAMPLES) {
      // Search tight local window first (super fast O(1)!)
      const win = 26;
      for (let off = -win; off <= win; off++) {
        const idx = (hintIndex + off + TRACK_SAMPLES) % TRACK_SAMPLES;
        const p = samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
      // If car teleported or is far away (> 35m), do full search
      if (bestDistSq > 1225) {
        bestDistSq = Infinity;
        for (let i = 0; i < TRACK_SAMPLES; i++) {
          const p = samples[i].pos;
          const dx = x - p.x;
          const dz = z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < TRACK_SAMPLES; i++) {
        const p = samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const smp = samples[bestIdx];
    const nextIdx = (bestIdx + 1) % TRACK_SAMPLES;
    const prevIdx = (bestIdx - 1 + TRACK_SAMPLES) % TRACK_SAMPLES;

    tmpDiff.set(x - smp.pos.x, 0, z - smp.pos.z);
    const along = tmpDiff.x * smp.tangent.x + tmpDiff.z * smp.tangent.z;

    // Linearly interpolate between neighboring samples for silky-smooth elevation & banking!
    let a = smp;
    let b = samples[along >= 0 ? nextIdx : prevIdx];
    let t = Math.min(1, Math.abs(along) / segLen);
    if (along < 0) {
      // Swap so s interpolation is always forward
      a = samples[prevIdx];
      b = smp;
      t = 1 - t;
    }

    const cx = a.pos.x + (b.pos.x - a.pos.x) * t;
    const cy = a.pos.y + (b.pos.y - a.pos.y) * t;
    const cz = a.pos.z + (b.pos.z - a.pos.z) * t;

    const lx = a.left.x + (b.left.x - a.left.x) * t;
    const ly = a.left.y + (b.left.y - a.left.y) * t;
    const lz = a.left.z + (b.left.z - a.left.z) * t;

    const tx = a.tangent.x + (b.tangent.x - a.tangent.x) * t;
    const ty = a.tangent.y + (b.tangent.y - a.tangent.y) * t;
    const tz = a.tangent.z + (b.tangent.z - a.tangent.z) * t;

    const nx = a.normal.x + (b.normal.x - a.normal.x) * t;
    const ny = a.normal.y + (b.normal.y - a.normal.y) * t;
    const nz = a.normal.z + (b.normal.z - a.normal.z) * t;

    const signedLateral = (x - cx) * lx + (z - cz) * lz;
    const elevation = cy + signedLateral * ly;
    const s = ((a.index + t) % TRACK_SAMPLES) / TRACK_SAMPLES;

    return {
      index: bestIdx,
      s,
      signedLateral,
      elevation,
      distFromCenter: Math.abs(signedLateral),
      centerPos: { x: cx, y: cy, z: cz },
      tangent: { x: tx, y: ty, z: tz },
      left: { x: lx, y: ly, z: lz },
      normal: { x: nx, y: ny, z: nz },
      curvature: a.curvature + (b.curvature - a.curvature) * t,
    };
  }

  // Get exact world pose at normalized spline progress s in [0, 1) and lateral offset
  function getPoseAt(s, lateral = 0) {
    const wrapped = ((s % 1) + 1) % 1;
    const fIdx = wrapped * TRACK_SAMPLES;
    const i0 = Math.floor(fIdx) % TRACK_SAMPLES;
    const i1 = (i0 + 1) % TRACK_SAMPLES;
    const t = fIdx - Math.floor(fIdx);
    const a = samples[i0];
    const b = samples[i1];

    const pos = new THREE.Vector3().lerpVectors(a.pos, b.pos, t);
    const left = new THREE.Vector3().lerpVectors(a.left, b.left, t).normalize();
    const tangent = new THREE.Vector3().lerpVectors(a.tangent, b.tangent, t).normalize();
    const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, t).normalize();
    pos.addScaledVector(left, lateral);

    return {
      pos,
      tangent,
      left,
      normal,
      yaw: Math.atan2(tangent.x, tangent.z),
      index: i0,
    };
  }

  // Distance to closest track sample (used by environment builder so hills/trees NEVER clip the road!)
  function distanceToTrack(x, z) {
    let minD2 = Infinity;
    let nearestElev = 2.0;
    for (let i = 0; i < TRACK_SAMPLES; i += 2) {
      const p = samples[i].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearestElev = p.y;
      }
    }
    return { dist: Math.sqrt(minD2), elev: nearestElev };
  }

  function setStartLights(redCount, isGreen = false) {
    for (let i = 0; i < gantryLights.length; i++) {
      const m = gantryLights[i];
      if (isGreen) {
        m.color.setHex(0x22c55e);
        m.emissive.setHex(0x22c55e);
        m.emissiveIntensity = 4.5;
      } else if (i < redCount) {
        m.color.setHex(0xef4444);
        m.emissive.setHex(0xff1e27);
        m.emissiveIntensity = 4.2;
      } else {
        m.color.setHex(0x222630);
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0.0;
      }
    }
  }

  return {
    group,
    samples,
    totalLength,
    segLen,
    minimapPath,
    worldToMinimap,
    projectPoint,
    getPoseAt,
    distanceToTrack,
    setStartLights,
  };
}
