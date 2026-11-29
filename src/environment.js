// Rich 3D Coastal & Alpine Environment: Sky Shader, Sculpted Terrain, Animated Ocean, Grandstands, Instanced Trees & Lamps

import * as THREE from 'three';
import { BARRIER_HALF_WIDTH, TRACK_SAMPLES } from './track.js';
import { createGrassTexture, createBannerTexture } from './textures.js';

// Simple deterministic pseudo-random & 2D value noise for organic terrain
function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function noise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x, z) {
  return (
    noise2D(x, z) * 0.55 +
    noise2D(x * 2.1 + 13.7, z * 2.1 + 5.3) * 0.28 +
    noise2D(x * 4.3 + 29.1, z * 4.3 + 17.9) * 0.17
  );
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function createEnvironment(track, envPreset, maxAniso = 8) {
  const group = new THREE.Group();

  // 1. Custom Atmospheric Sky Dome Shader (Gradient + Glowing Sun Disk + Twinkling Stars)
  const skyUniforms = {
    uTop: { value: new THREE.Color(envPreset.skyTop) },
    uMid: { value: new THREE.Color(envPreset.skyMid) },
    uHorizon: { value: new THREE.Color(envPreset.skyHorizon) },
    uSunColor: { value: new THREE.Color(envPreset.sunColor) },
    uSunDir: { value: new THREE.Vector3(...envPreset.sunDir).normalize() },
    uStars: { value: envPreset.stars },
    uTime: { value: 0 },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uStars;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float y = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, y));
        col = mix(col, uTop, smoothstep(0.22, 0.85, y));

        // Sun glow & crisp disk
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunDot, 12.0) * 0.36;
        col += uSunColor * pow(sunDot, 180.0) * 1.15;
        col += vec3(1.0, 0.98, 0.92) * smoothstep(0.9982, 0.9994, sunDot) * 1.3;

        // Subtle horizon warmth haze
        col = mix(col, uHorizon, pow(1.0 - y, 5.0) * 0.45);

        // Twinkling stars at sunset/night
        if (uStars > 0.01 && d.y > 0.05) {
          vec3 grid = floor(d * 210.0);
          float h = hash31(grid);
          if (h > 0.992) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.6 + h * 900.0);
            float fade = smoothstep(0.05, 0.35, d.y);
            col += vec3(0.85, 0.92, 1.0) * twinkle * fade * uStars * 0.9;
          }
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1450, 32, 20), skyMat);
  group.add(skyDome);

  // 2. Sculpted Coastal & Alpine Landscape Terrain (strictly never clips through track!)
  const terrainSize = 1750;
  const terrainSegs = 148;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
  terrainGeo.rotateX(-Math.PI / 2);

  // Center terrain around circuit midpoint (-215, 0, 10)
  const terrainCenterX = -215;
  const terrainCenterZ = 10;
  terrainGeo.translate(terrainCenterX, 0, terrainCenterZ);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cSand = new THREE.Color(0xcab68a);
  const cGrass = new THREE.Color(0x5d8c4a);
  const cAlpine = new THREE.Color(0x3b633c);
  const cRock = new THREE.Color(0x6d7076);
  const cSnow = new THREE.Color(0xe6edf5);
  const cTmp = new THREE.Color();

  // Helper to evaluate natural terrain elevation outside the road corridor
  function computeNaturalHeight(x, z) {
    // Ocean bay spans east (+X > 52) & far north (+Z > 405)
    const coastEast = smoothstep(32, 105, x);
    const coastNorth = smoothstep(375, 455, z);
    const coastFactor = Math.max(coastEast, coastNorth);

    // Alpine mountains rise dramatically to the west (-X < -460) and south (-Z < -360)
    const westMountain = smoothstep(-420, -760, x);
    const southMountain = smoothstep(-320, -680, z);
    const mountainFactor = Math.min(1.0, westMountain * 1.15 + southMountain * 0.95);

    const n1 = fbm(x * 0.0042, z * 0.0042);
    const n2 = fbm(x * 0.011 + 4.2, z * 0.011 - 3.1);

    // Base rolling meadow hills
    let h = 2.0 + n1 * 22.0 + (n2 - 0.5) * 6.0;
    // Alpine mountain peaks
    h += mountainFactor * (32.0 + n1 * 95.0 + n2 * 24.0);
    // Gentle slope down into sea bay
    h = h * (1 - coastFactor) + (-5.5) * coastFactor;
    return h;
  }

  const showroomCoords = { x: 34, y: 4.6, z: -26 };

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);

    const { dist, elev } = track.distanceToTrack(vx, vz);
    const natH = computeNaturalHeight(vx, vz);

    let finalY;
    if (dist < 14.5) {
      // Slightly below road bed so asphalt & kerbs sit cleanly above terrain
      finalY = elev - 0.24;
    } else if (dist < 42.0) {
      const blend = smoothstep(14.5, 42.0, dist);
      finalY = (elev - 0.24) * (1 - blend) + natH * blend;
    } else {
      finalY = natH;
    }

    // Smoothly grade Start/Finish Grandstand & Pit Lane Plaza so structures sit cleanly above turf
    if (vx > -52 && vx < 10 && vz > -92 && vz < 185) {
      const dxPlaza = Math.max(0, -38 - vx, vx - 2);
      const dzPlaza = Math.max(0, -76 - vz, vz - 168);
      const dPlaza = Math.hypot(dxPlaza, dzPlaza);
      const plazaBlend = 1 - smoothstep(0, 16, dPlaza);
      finalY = finalY * (1 - plazaBlend) + 1.78 * plazaBlend;
    }

    // Smoothly grade Coastal Overlook Showroom Terrace so turntable & garage camera have 100% clear view
    const dShowroom = Math.hypot(vx - showroomCoords.x, vz - showroomCoords.z);
    if (dShowroom < 24) {
      const sBlend = 1 - smoothstep(10, 24, dShowroom);
      finalY = finalY * (1 - sBlend) + 2.8 * sBlend;
    }

    // Strict guarantee: terrain never protrudes above the road or kerb bed
    if (dist < 14.5) {
      finalY = Math.min(finalY, elev - 0.24);
    }

    posAttr.setY(i, finalY);

    // Realistic altitude-based biome vertex coloring
    if (finalY < 1.35) {
      cTmp.copy(cSand);
    } else if (finalY < 16.0) {
      cTmp.copy(cSand).lerp(cGrass, smoothstep(1.35, 3.8, finalY));
    } else if (finalY < 36.0) {
      cTmp.copy(cGrass).lerp(cAlpine, smoothstep(16.0, 34.0, finalY));
    } else if (finalY < 66.0) {
      cTmp.copy(cAlpine).lerp(cRock, smoothstep(36.0, 58.0, finalY));
    } else {
      cTmp.copy(cRock).lerp(cSnow, smoothstep(64.0, 86.0, finalY));
    }

    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const grassTex = createGrassTexture(maxAniso);
  const terrainMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 3. Shimmering Animated Coastal Ocean Plane
  const waterUniforms = {
    uTime: { value: 0 },
    uWaterColor: { value: new THREE.Color(envPreset.waterColor) },
    uSpecColor: { value: new THREE.Color(envPreset.waterSpec) },
    uSunDir: { value: new THREE.Vector3(...envPreset.sunDir).normalize() },
    uFogColor: { value: new THREE.Color(envPreset.fogColor) },
    uFogDensity: { value: envPreset.fogDensity },
  };

  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += sin(wp.x * 0.045 + uTime * 1.4) * 0.16 + cos(wp.z * 0.055 + uTime * 1.1) * 0.14;
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uWaterColor;
      uniform vec3 uSpecColor;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        // Animated ripple normal approximation
        float w1 = sin(vWorldPos.x * 0.18 + uTime * 1.9) * cos(vWorldPos.z * 0.16 - uTime * 1.3);
        float w2 = sin((vWorldPos.x + vWorldPos.z) * 0.34 - uTime * 2.5);
        vec3 n = normalize(vec3(w1 * 0.12 + w2 * 0.06, 1.0, w2 * 0.10 - w1 * 0.08));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.2);

        vec3 refl = reflect(-normalize(uSunDir), n);
        float spec = pow(max(dot(viewDir, refl), 0.0), 54.0);

        vec3 col = mix(uWaterColor, uSpecColor * 0.55 + uWaterColor * 0.6, fresnel * 0.65);
        col += uSpecColor * spec * 1.25;

        // Exponential squared fog matching scene.fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const waterGeo = new THREE.PlaneGeometry(2400, 2400, 64, 64);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(250, 0.0, 220);
  group.add(waterMesh);

  // 4. Grandstands, Spectators, Pit Lane Garages & Control Tower along Start/Finish Straight
  const structGroup = new THREE.Group();
  group.add(structGroup);

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78, metalness: 0.15 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.38, metalness: 0.45 });
  const glassTowerMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e3a5f,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.25,
    metalness: 0.25,
    roughness: 0.1,
    clearcoat: 1.0,
  });

  function buildGrandstand(xPos, zCenter, length, faceSign) {
    const gs = new THREE.Group();
    gs.position.set(xPos, 2.0, zCenter);

    // Tiered seating decks
    const tiers = 6;
    for (let t = 0; t < tiers; t++) {
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.65, length),
        concreteMat
      );
      step.position.set(-faceSign * (t * 1.35), 0.7 + t * 0.72, 0);
      step.castShadow = true;
      step.receiveShadow = true;
      gs.add(step);
    }

    // Rear wall & cantilevered curved canopy roof
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6.2, length), concreteMat);
    backWall.position.set(-faceSign * 7.8, 3.1, 0);
    backWall.castShadow = true;
    gs.add(backWall);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.32, length + 2.0), roofMat);
    roof.position.set(-faceSign * 3.4, 6.6, 0);
    roof.rotation.z = faceSign * 0.11;
    roof.castShadow = true;
    gs.add(roof);

    // Front sponsor fascia banner
    const bTex = createBannerTexture('APEX GRAND PRIX', 'VIP GRANDSTAND', '#0f172a', '#ef4444');
    const fascia = new THREE.Mesh(
      new THREE.PlaneGeometry(length, 1.05),
      new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.4 })
    );
    fascia.position.set(faceSign * 1.1, 6.95, 0);
    fascia.rotation.y = faceSign > 0 ? Math.PI / 2 : -Math.PI / 2;
    gs.add(fascia);

    structGroup.add(gs);
  }

  // Two sleek Grandstands facing the Main Straight (on the -X inland side)
  buildGrandstand(-21, -28, 66, 1);
  buildGrandstand(-21, 56, 66, 1);

  // Colorful Instanced Spectators seated in the Grandstands!
  const specCount = 260;
  const specGeo = new THREE.BoxGeometry(0.45, 0.78, 0.42);
  const specMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  const spectators = new THREE.InstancedMesh(specGeo, specMat, specCount);
  const dummy = new THREE.Object3D();
  const palette = [0xef4444, 0x3b82f6, 0xfacc15, 0x22c55e, 0xf97316, 0xf8fafc, 0xa855f7];
  const colorTmp = new THREE.Color();
  for (let i = 0; i < specCount; i++) {
    const standIdx = i < 130 ? 0 : 1;
    const zBase = standIdx === 0 ? -28 : 56;
    const tier = i % 6;
    const zOff = (hash2(i * 1.3, tier) - 0.5) * 62;
    dummy.position.set(-21 - tier * 1.35 + 0.1, 2.0 + 1.35 + tier * 0.72, zBase + zOff);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 0.85 + hash2(i, 9) * 0.3, 1);
    dummy.updateMatrix();
    spectators.setMatrixAt(i, dummy.matrix);
    colorTmp.setHex(palette[i % palette.length]);
    spectators.setColorAt(i, colorTmp);
  }
  spectators.instanceMatrix.needsUpdate = true;
  if (spectators.instanceColor) spectators.instanceColor.needsUpdate = true;
  structGroup.add(spectators);

  // Race Control Glass Tower & Pit Garages near z = 115..155 on -X side
  const pitBuilding = new THREE.Mesh(new THREE.BoxGeometry(11, 5.2, 46), concreteMat);
  pitBuilding.position.set(-25, 4.6, 128);
  pitBuilding.castShadow = true;
  pitBuilding.receiveShadow = true;
  structGroup.add(pitBuilding);

  const pitTrim = new THREE.Mesh(
    new THREE.BoxGeometry(11.3, 0.45, 46.3),
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.35 })
  );
  pitTrim.position.set(-25, 7.2, 128);
  structGroup.add(pitTrim);

  // Control Tower rising above pit building
  const towerCore = new THREE.Mesh(new THREE.BoxGeometry(6.5, 16, 7.5), concreteMat);
  towerCore.position.set(-26, 10, 106);
  towerCore.castShadow = true;
  structGroup.add(towerCore);

  const towerGlass = new THREE.Mesh(new THREE.BoxGeometry(8.2, 4.5, 9.2), glassTowerMat);
  towerGlass.position.set(-26, 15.8, 106);
  structGroup.add(towerGlass);

  const towerRoof = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.5, 10.0), roofMat);
  towerRoof.position.set(-26, 18.2, 106);
  structGroup.add(towerRoof);

  // 5. Instanced Trackside Floodlight Poles (lit warmly at Sunset & Night!)
  const lampStep = 12; // ~60 lamps around the entire circuit
  const lampCount = Math.floor(TRACK_SAMPLES / lampStep);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.35 });
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe8b0,
    emissiveIntensity: envPreset.lampsOn ? 3.5 : 0.1,
    roughness: 0.2,
  });

  const poleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.10, 0.16, 8.5, 8), poleMat, lampCount);
  const armInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.14, 0.14), poleMat, lampCount);
  const bulbInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.95, 0.18, 0.42), lampHeadMat, lampCount);

  for (let i = 0; i < lampCount; i++) {
    const smp = track.samples[(i * lampStep) % TRACK_SAMPLES];
    const side = i % 2 === 0 ? 1 : -1;
    const base = smp.pos.clone().addScaledVector(smp.left, side * (BARRIER_HALF_WIDTH + 1.8));
    const yaw = Math.atan2(smp.tangent.x, smp.tangent.z);

    dummy.position.set(base.x, base.y + 4.25, base.z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    const armPos = base.clone().addScaledVector(smp.left, -side * 1.0);
    dummy.position.set(armPos.x, base.y + 8.35, armPos.z);
    dummy.updateMatrix();
    armInst.setMatrixAt(i, dummy.matrix);

    const headPos = base.clone().addScaledVector(smp.left, -side * 1.9);
    dummy.position.set(headPos.x, base.y + 8.20, headPos.z);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(i, dummy.matrix);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  armInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  group.add(poleInst, armInst, bulbInst);

  // Night/Sunset overhead track PointLights along Start Straight & key corners
  const trackSpotLights = [];
  const lightSampleIndices = [0, 60, 140, 260, 380, 500, 620];
  for (const sIdx of lightSampleIndices) {
    const smp = track.samples[sIdx % TRACK_SAMPLES];
    const pl = new THREE.PointLight(0xffdfb0, envPreset.lampsOn ? 45 : 0, 65, 1.45);
    pl.position.set(smp.pos.x, smp.pos.y + 11.5, smp.pos.z);
    group.add(pl);
    trackSpotLights.push(pl);
  }

  // 6. Instanced Scenic Alpine Pine Trees & Coastal Palm Trees
  const pinePositions = [];
  const palmPositions = [];
  for (let i = 0; i < 1150; i++) {
    const rx = -620 + hash2(i, 1.7) * 740;
    const rz = -480 + hash2(i, 9.3) * 920;
    const { dist } = track.distanceToTrack(rx, rz);
    if (dist < 21 || dist > 320) continue;
    // Keep clear of grandstands, pit lane & coastal showroom terrace
    if (rx > -46 && rx < 20 && rz > -88 && rz < 178) continue;
    if (Math.hypot(rx - showroomCoords.x, rz - showroomCoords.z) < 28) continue;

    const h = computeNaturalHeight(rx, rz);
    if (h < 1.8 || h > 42.0) continue;

    if (rx > -18 && h < 8.5) {
      if (palmPositions.length < 75) palmPositions.push({ x: rx, y: h, z: rz, s: 0.85 + hash2(i, 3.1) * 0.45, r: hash2(i, 5.5) * 6.28 });
    } else if (pinePositions.length < 340) {
      pinePositions.push({ x: rx, y: h, z: rz, s: 0.8 + hash2(i, 4.2) * 0.75, r: hash2(i, 7.1) * 6.28 });
    }
  }

  // Pine trees (1 trunk + 2 layered cone foliage InstancedMeshes -> 3 draw calls total!)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.92 });
  const pineLeafMat = new THREE.MeshStandardMaterial({ color: 0x22543d, roughness: 0.85 });
  const pineLeafMat2 = new THREE.MeshStandardMaterial({ color: 0x2f6b47, roughness: 0.84 });

  if (pinePositions.length > 0) {
    const pTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.36, 3.2, 6), trunkMat, pinePositions.length);
    const pCone1 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 5.8, 7), pineLeafMat, pinePositions.length);
    const pCone2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.75, 4.6, 7), pineLeafMat2, pinePositions.length);
    pCone1.castShadow = true;

    pinePositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 1.5 * p.s, p.z);
      dummy.rotation.set(0, p.r, 0);
      dummy.scale.set(p.s, p.s, p.s);
      dummy.updateMatrix();
      pTrunk.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 4.8 * p.s, p.z);
      dummy.updateMatrix();
      pCone1.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 7.6 * p.s, p.z);
      dummy.updateMatrix();
      pCone2.setMatrixAt(idx, dummy.matrix);
    });
    pTrunk.instanceMatrix.needsUpdate = true;
    pCone1.instanceMatrix.needsUpdate = true;
    pCone2.instanceMatrix.needsUpdate = true;
    group.add(pTrunk, pCone1, pCone2);
  }

  // Coastal Palm Trees along the Eastern Oceanfront
  if (palmPositions.length > 0) {
    const palmTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.30, 7.6, 7), trunkMat, palmPositions.length);
    const palmCrownMat = new THREE.MeshStandardMaterial({ color: 0x3b8c3e, roughness: 0.75 });
    const palmCrown = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(2.2, 0), palmCrownMat, palmPositions.length);
    palmCrown.castShadow = true;

    palmPositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 3.6 * p.s, p.z);
      dummy.rotation.set(0.08, p.r, 0.05);
      dummy.scale.set(p.s, p.s, p.s);
      dummy.updateMatrix();
      palmTrunk.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 7.4 * p.s, p.z);
      dummy.scale.set(p.s * 1.4, p.s * 0.55, p.s * 1.4);
      dummy.updateMatrix();
      palmCrown.setMatrixAt(idx, dummy.matrix);
    });
    palmTrunk.instanceMatrix.needsUpdate = true;
    palmCrown.instanceMatrix.needsUpdate = true;
    group.add(palmTrunk, palmCrown);
  }

  // 7. Distant Spinning Alpine Wind Turbines (adds wonderful motion to the horizon!)
  const turbineRotors = [];
  const turbineWhite = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 });
  const turbineCoords = [
    [-555, -180],
    [-580, -45],
    [-540, 110],
    [-460, -415],
    [-310, -450],
  ];
  for (const [tx, tz] of turbineCoords) {
    const ty = computeNaturalHeight(tx, tz);
    const tg = new THREE.Group();
    tg.position.set(tx, ty, tz);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.35, 34, 8), turbineWhite);
    mast.position.y = 17;
    tg.add(mast);

    const rotor = new THREE.Group();
    rotor.position.set(0, 34, 0.9);
    for (let b = 0; b < 3; b++) {
      const bladePivot = new THREE.Group();
      bladePivot.rotation.z = (b / 3) * Math.PI * 2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.75, 13.5, 0.22), turbineWhite);
      blade.position.y = 6.8;
      bladePivot.add(blade);
      rotor.add(bladePivot);
    }
    tg.add(rotor);
    tg.rotation.y = 0.85;
    group.add(tg);
    turbineRotors.push(rotor);
  }

  // 8. Scenic Floating Hot Air Balloons
  const balloons = [];
  const balloonConfigs = [
    { x: 165, y: 88, z: 220, col1: 0xef4444, col2: 0xfacc15, phase: 0.0 },
    { x: -160, y: 112, z: 420, col1: 0x3b82f6, col2: 0xf8fafc, phase: 1.7 },
    { x: -510, y: 124, z: -90, col1: 0x10b981, col2: 0xf97316, phase: 3.1 },
    { x: 140, y: 96, z: -180, col1: 0xa855f7, col2: 0x38bdf8, phase: 4.6 },
  ];
  for (const bc of balloonConfigs) {
    const bg = new THREE.Group();
    bg.position.set(bc.x, bc.y, bc.z);
    const envMesh = new THREE.Mesh(
      new THREE.SphereGeometry(8.5, 14, 12),
      new THREE.MeshStandardMaterial({ color: bc.col1, roughness: 0.55 })
    );
    envMesh.scale.set(1, 1.22, 1);
    bg.add(envMesh);

    const band = new THREE.Mesh(
      new THREE.TorusGeometry(8.4, 1.3, 8, 16),
      new THREE.MeshStandardMaterial({ color: bc.col2, roughness: 0.5 })
    );
    band.rotation.x = Math.PI / 2;
    bg.add(band);

    const basket = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 2.0, 2.4),
      trunkMat
    );
    basket.position.y = -13.2;
    bg.add(basket);

    group.add(bg);
    balloons.push({ group: bg, baseY: bc.y, phase: bc.phase });
  }

  // 9. Fluffy Stylized-Realistic Clouds drifting gently overhead
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({
    color: envPreset.id === 'night' ? 0x1e293b : (envPreset.id === 'sunset' ? 0xffcdb2 : 0xffffff),
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: envPreset.id === 'night' ? 0.35 : 0.86,
  });
  const clouds = [];
  for (let i = 0; i < 20; i++) {
    const cg = new THREE.Group();
    const cx = -750 + hash2(i, 12.4) * 1400;
    const cy = 155 + hash2(i, 19.2) * 85;
    const cz = -700 + hash2(i, 31.8) * 1400;
    cg.position.set(cx, cy, cz);
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const r = 14 + hash2(i * 5 + p, 2.1) * 16;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 9, 7), cloudMat);
      puff.position.set((p - 1.5) * 16, (p % 2) * 5, (hash2(p, i) - 0.5) * 12);
      puff.scale.set(1.4, 0.52, 1.0);
      cg.add(puff);
    }
    cloudGroup.add(cg);
    clouds.push({ group: cg, speed: 1.8 + hash2(i, 77) * 2.5 });
  }
  group.add(cloudGroup);

  // 10. Luxury 3D Garage Showroom Turntable Stage (positioned cleanly overlooking the main straight & sunset ocean!)
  const showroomPos = new THREE.Vector3(34, 4.6, -26);
  const showroomGroup = new THREE.Group();
  showroomGroup.position.copy(showroomPos);

  const stageMat = new THREE.MeshPhysicalMaterial({
    color: 0x11151d,
    metalness: 0.55,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const turntableBase = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.85, 0.42, 48), stageMat);
  turntableBase.position.y = -0.21;
  turntableBase.receiveShadow = true;
  showroomGroup.add(turntableBase);

  const neonRingMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  const neonRing = new THREE.Mesh(new THREE.TorusGeometry(4.42, 0.055, 10, 64), neonRingMat);
  neonRing.rotation.x = Math.PI / 2;
  neonRing.position.y = 0.01;
  showroomGroup.add(neonRing);

  const outerDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.6, 4.6, 36),
    concreteMat
  );
  outerDeck.position.y = -2.55;
  outerDeck.receiveShadow = true;
  showroomGroup.add(outerDeck);

  // Showroom Studio Rim Light so the car paint gleams dramatically in the garage
  const showroomSpot = new THREE.SpotLight(0xfff4e0, 85, 28, Math.PI / 3.2, 0.65, 1.4);
  showroomSpot.position.set(6, 9, 7);
  showroomSpot.target.position.set(0, 0.5, 0);
  showroomGroup.add(showroomSpot, showroomSpot.target);

  const showroomRim = new THREE.PointLight(0x38bdf8, 22, 16, 1.6);
  showroomRim.position.set(-5.5, 3.2, -4.5);
  showroomGroup.add(showroomRim);

  group.add(showroomGroup);

  function applyPreset(preset) {
    skyUniforms.uTop.value.setHex(preset.skyTop);
    skyUniforms.uMid.value.setHex(preset.skyMid);
    skyUniforms.uHorizon.value.setHex(preset.skyHorizon);
    skyUniforms.uSunColor.value.setHex(preset.sunColor);
    skyUniforms.uSunDir.value.set(...preset.sunDir).normalize();
    skyUniforms.uStars.value = preset.stars;

    waterUniforms.uWaterColor.value.setHex(preset.waterColor);
    waterUniforms.uSpecColor.value.setHex(preset.waterSpec);
    waterUniforms.uSunDir.value.set(...preset.sunDir).normalize();
    waterUniforms.uFogColor.value.setHex(preset.fogColor);
    waterUniforms.uFogDensity.value = preset.fogDensity;

    lampHeadMat.emissiveIntensity = preset.lampsOn ? 3.8 : 0.1;
    for (const pl of trackSpotLights) {
      pl.intensity = preset.lampsOn ? (preset.id === 'night' ? 75 : 35) : 0;
    }

    cloudMat.color.setHex(preset.id === 'night' ? 0x1e293b : (preset.id === 'sunset' ? 0xffcdb2 : 0xffffff));
    cloudMat.opacity = preset.id === 'night' ? 0.35 : 0.86;
  }

  function update(dt, elapsed) {
    skyUniforms.uTime.value = elapsed;
    waterUniforms.uTime.value = elapsed;

    // Spin wind turbines smoothly
    for (let i = 0; i < turbineRotors.length; i++) {
      turbineRotors[i].rotation.z -= dt * (0.9 + i * 0.12);
    }
    // Gentle hot air balloon bobbing
    for (const b of balloons) {
      b.group.position.y = b.baseY + Math.sin(elapsed * 0.55 + b.phase) * 3.8;
      b.group.rotation.y += dt * 0.08;
    }
    // Drifting clouds
    for (const c of clouds) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > 750) c.group.position.x = -750;
    }
  }

  return {
    group,
    showroomPos,
    showroomGroup,
    applyPreset,
    update,
  };
}
