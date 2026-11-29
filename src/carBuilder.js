// Sculpted, multi-part realistic 3D supercar generator

import * as THREE from 'three';
import { PAINT_COLORS } from './config.js';
import { createContactShadowTexture } from './textures.js';

let sharedContactShadowTex = null;

function getContactShadowTexture() {
  if (!sharedContactShadowTex) {
    sharedContactShadowTex = createContactShadowTexture();
  }
  return sharedContactShadowTex;
}

// Builds a curved-sidewall realistic tire profile using LatheGeometry
function createTireGeometry(radius, width) {
  const hw = width * 0.5;
  const innerR = radius * 0.62;
  const shoulderR = radius * 0.96;
  const pts = [
    new THREE.Vector2(innerR, -hw * 0.90),
    new THREE.Vector2(radius * 0.86, -hw),
    new THREE.Vector2(shoulderR, -hw * 0.92),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(shoulderR, hw * 0.92),
    new THREE.Vector2(radius * 0.86, hw),
    new THREE.Vector2(innerR, hw * 0.90),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  // LatheGeometry revolves around Y; rotate Z by 90 deg so wheel axle is along X
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// Helper: Extrude a 2D side-profile Shape(z, y) symmetrically along X
function extrudeSideProfile(shape, totalWidth, bevelSize = 0.08, bevelThickness = 0.10, bevelSegments = 4) {
  const coreDepth = Math.max(0.05, totalWidth - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreDepth,
    bevelEnabled: true,
    bevelSegments,
    steps: 1,
    bevelSize,
    bevelThickness,
    curveSegments: 14,
  });
  geo.translate(0, 0, -coreDepth / 2);
  // Rotate so shape X -> +Z (forward), shape Y -> +Y (up), extrusion Z -> X (width)
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// Builds custom lower body profile per car archetype
function createBodyProfile(archetype, L, H) {
  const hl = L * 0.5;
  const s = new THREE.Shape();

  if (archetype === 'wedge') {
    // Lamborghini-style sharp low wedge
    s.moveTo(-hl, 0.30);
    s.lineTo(-hl + 0.08, 0.86);
    s.lineTo(-hl * 0.36, 0.90);
    s.lineTo(hl * 0.25, 0.80);
    s.lineTo(hl * 0.84, 0.58);
    s.lineTo(hl, 0.38);
    s.lineTo(hl - 0.06, 0.20);
    s.lineTo(-hl + 0.14, 0.22);
    s.closePath();
  } else if (archetype === 'gt_coupe') {
    // Porsche 911 curvy sloped nose and muscular rear haunch
    s.moveTo(-hl + 0.04, 0.28);
    s.quadraticCurveTo(-hl - 0.02, 0.62, -hl + 0.12, 0.86);
    s.quadraticCurveTo(-hl * 0.4, 0.94, 0.0, 0.86);
    s.quadraticCurveTo(hl * 0.52, 0.82, hl * 0.86, 0.62);
    s.quadraticCurveTo(hl + 0.03, 0.48, hl - 0.02, 0.24);
    s.lineTo(-hl + 0.16, 0.22);
    s.closePath();
  } else if (archetype === 'jdm_coupe') {
    // GT-R muscular long hood & tall aggressive beltline
    s.moveTo(-hl, 0.28);
    s.lineTo(-hl + 0.05, 0.92);
    s.lineTo(-hl * 0.45, 0.94);
    s.lineTo(hl * 0.28, 0.89);
    s.lineTo(hl * 0.90, 0.72);
    s.quadraticCurveTo(hl + 0.03, 0.52, hl - 0.03, 0.24);
    s.lineTo(-hl + 0.12, 0.23);
    s.closePath();
  } else if (archetype === 'hyper') {
    // Bugatti-style sculpted horseshoe nose & sweeping C-profile
    s.moveTo(-hl + 0.02, 0.26);
    s.quadraticCurveTo(-hl - 0.03, 0.58, -hl + 0.10, 0.84);
    s.quadraticCurveTo(-hl * 0.35, 0.91, hl * 0.15, 0.83);
    s.quadraticCurveTo(hl * 0.62, 0.78, hl * 0.90, 0.60);
    s.quadraticCurveTo(hl + 0.04, 0.42, hl - 0.05, 0.21);
    s.lineTo(-hl + 0.15, 0.21);
    s.closePath();
  } else {
    // Classic Italian mid-engine V12 coupe
    s.moveTo(-hl + 0.02, 0.28);
    s.quadraticCurveTo(-hl - 0.02, 0.58, -hl + 0.09, 0.86);
    s.quadraticCurveTo(-hl * 0.3, 0.90, hl * 0.24, 0.82);
    s.quadraticCurveTo(hl * 0.68, 0.76, hl * 0.92, 0.58);
    s.quadraticCurveTo(hl + 0.03, 0.42, hl - 0.04, 0.22);
    s.lineTo(-hl + 0.14, 0.22);
    s.closePath();
  }
  return s;
}

// Builds curved fastback cabin profile per archetype
function createCabinProfile(archetype, L, H) {
  const hl = L * 0.5;
  const s = new THREE.Shape();
  const roofY = H;

  if (archetype === 'jdm_coupe') {
    s.moveTo(-hl * 0.68, 0.84);
    s.quadraticCurveTo(-hl * 0.40, roofY + 0.02, -hl * 0.18, roofY);
    s.lineTo(hl * 0.16, roofY - 0.01);
    s.quadraticCurveTo(hl * 0.34, roofY - 0.08, hl * 0.48, 0.82);
    s.closePath();
  } else if (archetype === 'gt_coupe') {
    // Iconic 911 teardrop roofline sweeping to tail
    s.moveTo(-hl * 0.84, 0.78);
    s.quadraticCurveTo(-hl * 0.35, roofY + 0.04, 0.05, roofY);
    s.quadraticCurveTo(hl * 0.30, roofY - 0.05, hl * 0.50, 0.78);
    s.closePath();
  } else if (archetype === 'wedge') {
    // Low aggressive fighter-jet canopy
    s.moveTo(-hl * 0.76, 0.78);
    s.lineTo(-hl * 0.26, roofY);
    s.lineTo(hl * 0.10, roofY - 0.02);
    s.lineTo(hl * 0.56, 0.72);
    s.closePath();
  } else if (archetype === 'hyper') {
    // Rounded teardrop hypercar canopy
    s.moveTo(-hl * 0.78, 0.78);
    s.quadraticCurveTo(-hl * 0.28, roofY + 0.05, hl * 0.14, roofY - 0.01);
    s.quadraticCurveTo(hl * 0.42, roofY - 0.12, hl * 0.56, 0.74);
    s.closePath();
  } else {
    // Mid-engine Italian GT
    s.moveTo(-hl * 0.76, 0.78);
    s.quadraticCurveTo(-hl * 0.32, roofY + 0.03, hl * 0.12, roofY - 0.01);
    s.quadraticCurveTo(hl * 0.38, roofY - 0.09, hl * 0.54, 0.75);
    s.closePath();
  }
  return s;
}

// Sculpted wheel arch haunch flair
function createFenderShape(zCenter, archR, topH) {
  const s = new THREE.Shape();
  const r = archR * 1.18;
  s.moveTo(zCenter - r * 1.45, 0.28);
  s.quadraticCurveTo(zCenter - r * 0.9, topH, zCenter, topH + 0.06);
  s.quadraticCurveTo(zCenter + r * 0.9, topH, zCenter + r * 1.45, 0.28);
  s.lineTo(zCenter + r * 0.95, 0.28);
  s.absarc(zCenter, archR * 0.96, r * 0.88, 0, Math.PI, false);
  s.closePath();
  return s;
}

function buildWheelUnit(radius, width, rimMat, tireMat, rotorMat, caliperMat, isLeft) {
  const hub = new THREE.Group();
  const spinner = new THREE.Group();
  hub.add(spinner);

  // Curved rubber tire
  const tireGeo = createTireGeometry(radius, width);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinner.add(tireMesh);

  // Outer alloy barrel & lip
  const rimR = radius * 0.65;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR, rimR, width * 0.84, 24, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x16181f, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide })
  );
  barrel.rotation.z = Math.PI / 2;
  spinner.add(barrel);

  const sign = isLeft ? 1 : -1;
  const faceX = sign * (width * 0.40);

  // Outer polished rim lip ring
  const lipRing = new THREE.Mesh(
    new THREE.TorusGeometry(rimR * 0.97, 0.018, 8, 28),
    rimMat
  );
  lipRing.rotation.y = Math.PI / 2;
  lipRing.position.x = faceX;
  spinner.add(lipRing);

  // 5 Y-split motorsport alloy spokes
  const spokeCount = 5;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    for (const spread of [-0.14, 0.14]) {
      const spoke = new THREE.Mesh(
        new THREE.BoxGeometry(0.026, rimR * 0.88, 0.026),
        rimMat
      );
      const midR = rimR * 0.48;
      const sa = a + spread * 0.45;
      spoke.position.set(
        faceX - sign * 0.015,
        Math.cos(sa) * midR,
        Math.sin(sa) * midR
      );
      spoke.rotation.x = -(a + spread * 0.8);
      spinner.add(spoke);
    }
  }

  // Center cap
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR * 0.24, rimR * 0.24, 0.045, 16),
    rimMat
  );
  cap.rotation.z = Math.PI / 2;
  cap.position.x = faceX - sign * 0.01;
  spinner.add(cap);

  // Drilled metallic brake disc rotor (spins with wheel)
  const rotor = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.026, 20),
    rotorMat
  );
  rotor.rotation.z = Math.PI / 2;
  rotor.position.x = faceX - sign * 0.095;
  spinner.add(rotor);

  // Stationary painted brake caliper (attached to hub, NOT spinner!)
  const caliper = new THREE.Mesh(
    new THREE.BoxGeometry(0.065, rimR * 0.46, rimR * 0.30),
    caliperMat
  );
  caliper.position.set(faceX - sign * 0.095, rimR * 0.22, -rimR * 0.56);
  hub.add(caliper);

  return { hub, spinner };
}

export function createRealisticCar(carSpec, paintId = null, options = {}) {
  const { style } = carSpec;
  const paintSpec = PAINT_COLORS.find(p => p.id === (paintId || carSpec.defaultPaint)) || PAINT_COLORS[0];
  const isPlayer = !!options.isPlayer;

  const L = style.length;
  const W = style.width;
  const H = style.height;
  const hl = L * 0.5;
  const hw = W * 0.5;
  const wheelR = style.wheelRadius;
  const wheelW = style.wheelWidth;
  const wheelTrackHalf = hw - wheelW * 0.44;
  const frontZ = hl * 0.61;
  const rearZ = -hl * 0.60;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Materials
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: paintSpec.hex,
    metalness: paintSpec.metalness,
    roughness: paintSpec.roughness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.055,
    envMapIntensity: 1.35,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: style.accentHex,
    metalness: 0.45,
    roughness: 0.32,
    clearcoat: 0.65,
    clearcoatRoughness: 0.14,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    metalness: 0.35,
    roughness: 0.48,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    metalness: 0.15,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    transmission: 0.0,
    opacity: 0.90,
    transparent: true,
    envMapIntensity: 1.8,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.96,
    roughness: 0.12,
    envMapIntensity: 1.5,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: style.archetype === 'hyper' ? 0xdbeafe : 0xd8dee6,
    metalness: 0.92,
    roughness: 0.18,
    envMapIntensity: 1.4,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15171c,
    metalness: 0.06,
    roughness: 0.84,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0xaab2bd,
    metalness: 0.88,
    roughness: 0.32,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: paintSpec.caliper,
    metalness: 0.45,
    roughness: 0.25,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe6f4ff,
    emissiveIntensity: 2.2,
    roughness: 0.08,
    metalness: 0.1,
  });

  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xbfe8ff,
    emissiveIntensity: 2.8,
    roughness: 0.1,
  });

  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0x990008,
    emissive: 0xff111e,
    emissiveIntensity: 1.35,
    roughness: 0.12,
  });

  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: 0xffffff,
    emissiveIntensity: 0.0,
    roughness: 0.15,
  });

  // 1. Main Sculpted Center Monocoque Body (narrower than inner tire edge -> zero wheel clipping!)
  const innerWheelClearanceWidth = Math.max(1.18, (wheelTrackHalf - wheelW * 0.55) * 2);
  const bodyProfile = createBodyProfile(style.archetype, L, H);
  const bodyGeo = extrudeSideProfile(bodyProfile, innerWheelClearanceWidth, 0.06, 0.10, 4);
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  // Full-width sculpted Sidepods between front and rear wheel arches
  const sidepodLen = (frontZ - rearZ) - wheelR * 2.38;
  const sidepodShape = new THREE.Shape();
  const spHalf = sidepodLen * 0.5;
  sidepodShape.moveTo(-spHalf, 0.23);
  sidepodShape.lineTo(-spHalf + 0.08, 0.78);
  sidepodShape.quadraticCurveTo(0, 0.79, spHalf - 0.06, 0.73);
  sidepodShape.lineTo(spHalf, 0.23);
  sidepodShape.closePath();
  const sidepodGeo = extrudeSideProfile(sidepodShape, W * 0.95, 0.045, 0.09, 3);
  const sidepodMesh = new THREE.Mesh(sidepodGeo, paintMat);
  sidepodMesh.position.z = (frontZ + rearZ) * 0.5;
  sidepodMesh.castShadow = true;
  sidepodMesh.receiveShadow = true;
  bodyGroup.add(sidepodMesh);

  // Full-width Sculpted Front Nose Fascia (ahead of front wheel arch)
  const frontOverhangStart = frontZ + wheelR * 1.12;
  const frontNoseShape = new THREE.Shape();
  frontNoseShape.moveTo(frontOverhangStart, 0.23);
  frontNoseShape.lineTo(frontOverhangStart, 0.68);
  frontNoseShape.quadraticCurveTo(hl * 0.90, 0.60, hl, 0.39);
  frontNoseShape.lineTo(hl - 0.04, 0.22);
  frontNoseShape.closePath();
  const frontNoseGeo = extrudeSideProfile(frontNoseShape, W * 0.93, 0.045, 0.08, 3);
  const frontNoseMesh = new THREE.Mesh(frontNoseGeo, paintMat);
  frontNoseMesh.castShadow = true;
  frontNoseMesh.receiveShadow = true;
  bodyGroup.add(frontNoseMesh);

  // Full-width Sculpted Rear Haunch Fascia (behind rear wheel arch)
  const rearOverhangEnd = rearZ - wheelR * 1.14;
  const rearFasciaShape = new THREE.Shape();
  rearFasciaShape.moveTo(-hl + 0.03, 0.28);
  rearFasciaShape.quadraticCurveTo(-hl - 0.01, 0.58, -hl + 0.09, 0.85);
  rearFasciaShape.lineTo(rearOverhangEnd, 0.87);
  rearFasciaShape.lineTo(rearOverhangEnd, 0.26);
  rearFasciaShape.closePath();
  const rearFasciaGeo = extrudeSideProfile(rearFasciaShape, W * 0.96, 0.045, 0.08, 3);
  const rearFasciaMesh = new THREE.Mesh(rearFasciaGeo, paintMat);
  rearFasciaMesh.castShadow = true;
  rearFasciaMesh.receiveShadow = true;
  bodyGroup.add(rearFasciaMesh);

  // 2. Sculpted Flared Fender Haunches wrapping cleanly OVER front & rear tires
  const frontFenderGeo = extrudeSideProfile(createFenderShape(frontZ, wheelR, 0.78), 0.34, 0.035, 0.05, 3);
  const rearFenderGeo = extrudeSideProfile(createFenderShape(rearZ, wheelR, 0.86), 0.38, 0.04, 0.055, 3);
  for (const side of [-1, 1]) {
    const ff = new THREE.Mesh(frontFenderGeo, paintMat);
    ff.position.x = side * (hw - 0.17);
    ff.castShadow = true;
    ff.receiveShadow = true;
    bodyGroup.add(ff);

    const rf = new THREE.Mesh(rearFenderGeo, paintMat);
    rf.position.x = side * (hw - 0.18);
    rf.castShadow = true;
    rf.receiveShadow = true;
    bodyGroup.add(rf);

    // Dark recessed wheel well liners
    for (const wz of [frontZ, rearZ]) {
      const liner = new THREE.Mesh(
        new THREE.CylinderGeometry(wheelR * 1.13, wheelR * 1.13, 0.38, 18, 1, false, 0, Math.PI),
        carbonMat
      );
      liner.rotation.z = Math.PI / 2;
      liner.rotation.x = Math.PI / 2;
      liner.position.set(side * (hw - 0.20), wheelR * 0.98, wz);
      bodyGroup.add(liner);
    }

    // Side air intake scoop (between front & rear wheels)
    const scoop = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.32, 0.76),
      carbonMat
    );
    scoop.position.set(side * (hw - 0.055), 0.54, -0.18);
    scoop.rotation.y = side * 0.06;
    bodyGroup.add(scoop);

    // Accent aero side blade / C-curve trim
    if (style.archetype === 'hyper' || style.archetype === 'wedge') {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.38, 0.14),
        accentMat
      );
      blade.position.set(side * (hw - 0.025), 0.56, 0.18);
      blade.rotation.x = -0.35;
      bodyGroup.add(blade);
    }
  }

  // 3. Sculpted Upper Cabin / Greenhouse + Painted Roof Spine
  const cabinProfile = createCabinProfile(style.archetype, L, H);
  const cabinGlassGeo = extrudeSideProfile(cabinProfile, W * 0.66, 0.04, 0.13, 4);
  const cabinGlass = new THREE.Mesh(cabinGlassGeo, glassMat);
  cabinGlass.castShadow = true;
  bodyGroup.add(cabinGlass);

  // Painted Roof Panel slightly inset over cabin crown
  const roofGeo = new THREE.BoxGeometry(W * 0.50, 0.065, L * 0.26);
  const roofMesh = new THREE.Mesh(roofGeo, style.archetype === 'hyper' ? carbonMat : paintMat);
  roofMesh.position.set(0, H + 0.012, -0.12);
  roofMesh.castShadow = true;
  bodyGroup.add(roofMesh);

  // Subtle dark interior cockpit (seats & steering wheel visible through tinted glass)
  const seatGeo = new THREE.BoxGeometry(0.32, 0.36, 0.28);
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x1b1e26, roughness: 0.85 });
  for (const sx of [-0.30, 0.30]) {
    const seat = new THREE.Mesh(seatGeo, seatMat);
    seat.position.set(sx, 0.80, -0.08);
    seat.rotation.x = -0.22;
    bodyGroup.add(seat);
  }

  // Rear engine bay dark louvered glass / cooling deck
  const engineDeck = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.44, 0.04, L * 0.26),
    carbonMat
  );
  engineDeck.position.set(0, 0.88, -hl * 0.52);
  engineDeck.rotation.x = 0.10;
  bodyGroup.add(engineDeck);

  for (let i = 0; i < 4; i++) {
    const louver = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.40, 0.018, 0.08),
      accentMat
    );
    louver.position.set(0, 0.905 - i * 0.015, -hl * 0.38 - i * 0.14);
    louver.rotation.x = 0.18;
    bodyGroup.add(louver);
  }

  // 4. Carbon Fiber Aero Kit: Front Splitter, Side Skirts, Rear Diffuser
  const frontSplitter = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.96, 0.055, 0.52),
    carbonMat
  );
  frontSplitter.position.set(0, 0.19, hl - 0.14);
  frontSplitter.castShadow = true;
  bodyGroup.add(frontSplitter);

  const underTray = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.86, 0.07, L * 0.84),
    carbonMat
  );
  underTray.position.set(0, 0.20, 0);
  bodyGroup.add(underTray);

  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.09, L * 0.50),
      carbonMat
    );
    skirt.position.set(side * (hw - 0.06), 0.21, 0.0);
    bodyGroup.add(skirt);
  }

  // Front air intake grille mesh
  const frontGrille = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.64, 0.22, 0.12),
    carbonMat
  );
  frontGrille.position.set(0, 0.34, hl - 0.03);
  bodyGroup.add(frontGrille);

  // Rear aggressive diffuser + vertical aero fins
  const diffuser = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.86, 0.24, 0.32),
    carbonMat
  );
  diffuser.position.set(0, 0.27, -hl + 0.08);
  bodyGroup.add(diffuser);

  for (const fx of [-0.52, -0.26, 0, 0.26, 0.52]) {
    const fin = new THREE.Mesh(
      new THREE.BoxGeometry(0.028, 0.20, 0.26),
      accentMat
    );
    fin.position.set(fx, 0.24, -hl + 0.03);
    bodyGroup.add(fin);
  }

  // 5. Metallic Exhaust Pipes + Glowing Nitro Flame Cones
  const nitroFlames = [];
  const flameMatOuter = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameMatInner = new THREE.MeshBasicMaterial({
    color: 0xfff7ed,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  let exhaustPositions = [-0.48, -0.34, 0.34, 0.48];
  let exhaustY = 0.28;
  if (style.exhaust === 'center_dual') {
    exhaustPositions = [-0.14, 0.14];
    exhaustY = 0.30;
  } else if (style.exhaust === 'high_dual') {
    exhaustPositions = [-0.26, 0.26];
    exhaustY = 0.48;
  } else if (style.exhaust === 'center_quad') {
    exhaustPositions = [-0.24, -0.08, 0.08, 0.24];
    exhaustY = 0.31;
  }

  for (const ex of exhaustPositions) {
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.056, 0.18, 12),
      chromeMat
    );
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(ex, exhaustY, -hl - 0.01);
    bodyGroup.add(pipe);

    const flameGroup = new THREE.Group();
    flameGroup.position.set(ex, exhaustY, -hl - 0.08);
    const outerCone = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.95, 10), flameMatOuter);
    outerCone.rotation.x = -Math.PI / 2;
    outerCone.position.z = -0.45;
    flameGroup.add(outerCone);

    const innerCone = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.55, 8), flameMatInner);
    innerCone.rotation.x = -Math.PI / 2;
    innerCone.position.z = -0.26;
    flameGroup.add(innerCone);

    flameGroup.visible = false;
    bodyGroup.add(flameGroup);
    nitroFlames.push(flameGroup);
  }

  // 6. Model-Specific Aerodynamic Rear Wing / Spoiler
  const spoilerGroup = new THREE.Group();
  bodyGroup.add(spoilerGroup);

  if (style.spoiler === 'swan_gt') {
    // Tall Porsche GT3 RS Swan-neck wing
    const blade = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, 0.05, 0.32), carbonMat);
    blade.position.set(0, 1.18, -hl + 0.12);
    blade.rotation.x = 0.12;
    blade.castShadow = true;
    spoilerGroup.add(blade);
    for (const sx of [-1, 1]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.38), paintMat);
      endplate.position.set(sx * (W * 0.47), 1.15, -hl + 0.12);
      spoilerGroup.add(endplate);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.34, 0.12), carbonMat);
      strut.position.set(sx * 0.32, 1.00, -hl + 0.18);
      strut.rotation.x = -0.18;
      spoilerGroup.add(strut);
    }
  } else if (style.spoiler === 'aero_wing') {
    // Angular Lamborghini GT wing
    const blade = new THREE.Mesh(new THREE.BoxGeometry(W * 0.90, 0.045, 0.28), carbonMat);
    blade.position.set(0, 1.08, -hl + 0.16);
    blade.rotation.x = 0.09;
    blade.castShadow = true;
    spoilerGroup.add(blade);
    for (const sx of [-1, 1]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.34), carbonMat);
      endplate.position.set(sx * (W * 0.45), 1.06, -hl + 0.16);
      spoilerGroup.add(endplate);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.14), carbonMat);
      strut.position.set(sx * 0.42, 0.94, -hl + 0.22);
      spoilerGroup.add(strut);
    }
  } else if (style.spoiler === 'street_gt') {
    // GT-R body-colored deck wing
    const blade = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, 0.055, 0.25), paintMat);
    blade.position.set(0, 1.14, -hl + 0.16);
    blade.castShadow = true;
    spoilerGroup.add(blade);
    for (const sx of [-1, 1]) {
      const sideMount = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.26), paintMat);
      sideMount.position.set(sx * (W * 0.42), 1.02, -hl + 0.18);
      spoilerGroup.add(sideMount);
    }
  } else if (style.spoiler === 'active_hyper') {
    // Hypercar wide raised active airbrake wing with cyan accent edge
    const blade = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.048, 0.34), carbonMat);
    blade.position.set(0, 1.08, -hl + 0.14);
    blade.rotation.x = 0.14;
    blade.castShadow = true;
    spoilerGroup.add(blade);
    const edgeStrip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.02, 0.04), accentMat);
    edgeStrip.position.set(0, 1.10, -hl - 0.02);
    spoilerGroup.add(edgeStrip);
    for (const sx of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.28, 8), chromeMat);
      strut.position.set(sx * 0.48, 0.94, -hl + 0.20);
      spoilerGroup.add(strut);
    }
  } else {
    // Sleek low Italian carbon lip spoiler
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.80, 0.045, 0.20), carbonMat);
    lip.position.set(0, 0.92, -hl + 0.12);
    lip.rotation.x = 0.16;
    spoilerGroup.add(lip);
  }

  // 7. Aerodynamic Side Mirrors
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.06), carbonMat);
    stalk.position.set(side * (hw * 0.72), 0.86, 0.42);
    bodyGroup.add(stalk);

    const mirrorCap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.085, 0.14), paintMat);
    mirrorCap.position.set(side * (hw * 0.82), 0.89, 0.39);
    mirrorCap.rotation.y = side * -0.22;
    bodyGroup.add(mirrorCap);
  }

  // 8. Signature LED Headlights
  for (const side of [-1, 1]) {
    const hx = side * (hw * 0.64);
    const hz = hl - 0.24;
    if (style.headlight === 'oval') {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), headlightMat);
      lamp.scale.set(0.9, 0.55, 1.4);
      lamp.position.set(hx, 0.64, hz);
      bodyGroup.add(lamp);
    } else if (style.headlight === 'y_blade') {
      const bar1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.038, 0.22), drlMat);
      bar1.position.set(hx, 0.56, hz + 0.04);
      bar1.rotation.y = side * -0.35;
      bar1.rotation.z = side * 0.18;
      bodyGroup.add(bar1);
      const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.14), headlightMat);
      bar2.position.set(hx + side * 0.08, 0.61, hz - 0.04);
      bodyGroup.add(bar2);
    } else if (style.headlight === 'quad_led') {
      for (let q = 0; q < 4; q++) {
        const dot = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 0.05), drlMat);
        dot.position.set(hx - side * 0.12 + side * q * 0.08, 0.55, hl - 0.10 - q * 0.02);
        bodyGroup.add(dot);
      }
    } else {
      // Swept supercar LED strip + projector lens
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.34), carbonMat);
      housing.position.set(hx, 0.58, hz);
      housing.rotation.y = side * -0.22;
      housing.rotation.x = 0.22;
      bodyGroup.add(housing);

      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.032, 0.30), drlMat);
      drl.position.set(hx, 0.60, hz + 0.03);
      drl.rotation.y = side * -0.22;
      drl.rotation.x = 0.22;
      bodyGroup.add(drl);
    }
  }

  // Volumetric headlight floor beams (visible especially at sunset/night!)
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xdbeeff,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const headlightBeams = [];
  for (const side of [-1, 1]) {
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1.45, 11.5, 14, 1, true), beamMat);
    beam.name = 'headlight_beam';
    beam.rotation.x = -Math.PI / 2 + 0.025;
    beam.position.set(side * (hw * 0.58), 0.56, hl + 5.6);
    bodyGroup.add(beam);
    headlightBeams.push(beam);
  }

  // Real dynamic headlight SpotLight for player car only (keeps GPU ultra-fast!)
  let playerSpotLight = null;
  if (isPlayer) {
    playerSpotLight = new THREE.SpotLight(0xeef6ff, 0, 55, Math.PI / 4.2, 0.55, 1.3);
    playerSpotLight.position.set(0, 0.72, hl - 0.1);
    const target = new THREE.Object3D();
    target.position.set(0, 0.1, hl + 26);
    bodyGroup.add(target);
    playerSpotLight.target = target;
    bodyGroup.add(playerSpotLight);
  }

  // 9. Signature LED Tail Lights & Reverse Lights
  const rearZFace = -hl + 0.01;
  if (style.taillight === 'full_bar' || style.taillight === 'razor_bar') {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 0.065, 0.06), tailLightMat);
    bar.position.set(0, 0.72, rearZFace);
    bodyGroup.add(bar);
  } else if (style.taillight === 'quad_ring') {
    for (const tx of [-0.62, -0.36, 0.36, 0.62]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.026, 8, 18), tailLightMat);
      ring.position.set(tx, 0.76, rearZFace - 0.01);
      bodyGroup.add(ring);
    }
  } else if (style.taillight === 'twin_round') {
    for (const tx of [-0.64, -0.40, 0.40, 0.64]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 16), tailLightMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(tx, 0.74, rearZFace);
      bodyGroup.add(lamp);
    }
  } else {
    // Y-bar / aggressive dual blades
    for (const side of [-1, 1]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.07), tailLightMat);
      blade.position.set(side * 0.54, 0.74, rearZFace);
      bodyGroup.add(blade);
    }
  }

  // Center rear brake strip + subtle reverse lamps + racing license plate
  const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.04), tailLightMat);
  thirdBrake.position.set(0, 0.86, -hl + 0.16);
  bodyGroup.add(thirdBrake);

  for (const rx of [-0.20, 0.20]) {
    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.04), reverseLightMat);
    rev.position.set(rx, 0.64, rearZFace);
    bodyGroup.add(rev);
  }

  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.11, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.15 })
  );
  plate.position.set(0, 0.48, rearZFace - 0.01);
  bodyGroup.add(plate);

  // Brake light glow point light for player car
  let brakePointLight = null;
  if (isPlayer) {
    brakePointLight = new THREE.PointLight(0xff1a24, 0, 6.5, 2.0);
    brakePointLight.position.set(0, 0.72, -hl - 0.35);
    bodyGroup.add(brakePointLight);
  }

  // 10. Four Independent Sculpted Wheels
  const wheelConfigs = [
    { name: 'fl', x: wheelTrackHalf, z: frontZ, front: true, left: true },
    { name: 'fr', x: -wheelTrackHalf, z: frontZ, front: true, left: false },
    { name: 'rl', x: wheelTrackHalf, z: rearZ, front: false, left: true },
    { name: 'rr', x: -wheelTrackHalf, z: rearZ, front: false, left: false },
  ];

  const frontHubs = [];
  const wheelSpinners = [];

  for (const wc of wheelConfigs) {
    const { hub, spinner } = buildWheelUnit(
      wheelR,
      wheelW,
      rimMat,
      tireMat,
      rotorMat,
      caliperMat,
      wc.left
    );
    hub.position.set(wc.x, wheelR, wc.z);
    root.add(hub);
    if (wc.front) frontHubs.push(hub);
    wheelSpinners.push(spinner);
  }

  // 11. Soft Ground Contact Shadow beneath the car
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.24, L * 1.18),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.75,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.035;
  root.add(shadowPlane);

  // Suspension spring state
  let smoothPitch = 0;
  let smoothRoll = 0;
  let flameTimer = 0;

  return {
    root,
    bodyGroup,
    frontHubs,
    wheelSpinners,
    wheelRadius: wheelR,
    halfWidth: hw,
    halfLength: hl,
    rearZ,
    setPaint(newPaintId) {
      const p = PAINT_COLORS.find(c => c.id === newPaintId);
      if (!p) return;
      paintMat.color.setHex(p.hex);
      paintMat.metalness = p.metalness;
      paintMat.roughness = p.roughness;
      caliperMat.color.setHex(p.caliper);
    },
    setHeadlights(intensity) {
      const beamOp = Math.min(0.32, Math.max(0.0, (intensity - 0.25) * 0.15));
      beamMat.opacity = beamOp;
      for (const b of headlightBeams) b.visible = beamOp > 0.01;
      headlightMat.emissiveIntensity = 1.4 + intensity * 1.4;
      drlMat.emissiveIntensity = 1.8 + intensity * 1.5;
      if (playerSpotLight) {
        playerSpotLight.intensity = intensity > 0.35 ? intensity * 26 : 0;
      }
    },
    updateVisuals(dt, state) {
      // Wheel rolling rotation (forward = +Z -> positive rotation.x)
      const angularDist = (state.speed * dt) / wheelR;
      for (const sp of wheelSpinners) {
        sp.rotation.x += angularDist;
      }
      // Front wheel visual steer (+steerAngle rotates front toward +X = LEFT)
      const visualSteer = state.steerAngle * 0.92;
      for (const hub of frontHubs) {
        hub.rotation.y = visualSteer;
      }

      // Realistic chassis pitch (squat under accel, dive under braking) & roll in turns
      const targetPitch = THREE.MathUtils.clamp(-state.accelLong * 0.0022, -0.055, 0.065);
      const targetRoll = THREE.MathUtils.clamp(state.lateralG * 0.0045, -0.075, 0.075);
      const spring = 1 - Math.exp(-10 * dt);
      smoothPitch += (targetPitch - smoothPitch) * spring;
      smoothRoll += (targetRoll - smoothRoll) * spring;

      bodyGroup.rotation.x = smoothPitch;
      bodyGroup.rotation.z = smoothRoll;
      // Subtle high-speed engine/road micro-vibration
      const vib = Math.min(1, Math.abs(state.speed) / 55) * 0.004 * Math.sin(performance.now() * 0.045);
      bodyGroup.position.y = vib;

      // Brake & reverse lights
      const brakeAmt = state.braking ? 1.0 : 0.0;
      tailLightMat.emissiveIntensity = 1.2 + brakeAmt * 5.2;
      if (brakePointLight) {
        brakePointLight.intensity = brakeAmt * 3.8;
      }
      reverseLightMat.emissiveIntensity = state.reversing ? 3.5 : 0.0;

      // Nitro exhaust flames
      flameTimer += dt * 48;
      for (let i = 0; i < nitroFlames.length; i++) {
        const fg = nitroFlames[i];
        fg.visible = !!state.nitroActive;
        if (state.nitroActive) {
          const pulse = 0.78 + 0.38 * Math.sin(flameTimer + i * 1.9);
          fg.scale.set(0.9 + pulse * 0.2, 0.9 + pulse * 0.2, pulse * 1.25);
        }
      }
    }
  };
}
