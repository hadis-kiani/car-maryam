// Procedural high-detail CanvasTextures & PMREM glossy reflection map

import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Deterministic pseudo-random for consistent crisp textures
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createAsphaltTextures(maxAniso = 8) {
  const size = 512;
  const colorCanvas = makeCanvas(size, size);
  const ctx = colorCanvas.getContext('2d');
  const roughCanvas = makeCanvas(size, size);
  const rctx = roughCanvas.getContext('2d');
  const rand = mulberry32(4201);

  // Base dark asphalt slate
  ctx.fillStyle = '#25282f';
  ctx.fillRect(0, 0, size, size);

  rctx.fillStyle = '#b8b8b8';
  rctx.fillRect(0, 0, size, size);

  // Subtle worn racing grooves (slightly darker & smoother)
  const drawGroove = (cx, width) => {
    const g = ctx.createLinearGradient(cx - width, 0, cx + width, 0);
    g.addColorStop(0, 'rgba(15,17,22,0)');
    g.addColorStop(0.5, 'rgba(14,16,21,0.34)');
    g.addColorStop(1, 'rgba(15,17,22,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - width, 0, width * 2, size);

    const rg = rctx.createLinearGradient(cx - width, 0, cx + width, 0);
    rg.addColorStop(0, 'rgba(110,110,110,0)');
    rg.addColorStop(0.5, 'rgba(105,105,105,0.45)');
    rg.addColorStop(1, 'rgba(110,110,110,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(cx - width, 0, width * 2, size);
  };
  drawGroove(size * 0.28, size * 0.13);
  drawGroove(size * 0.72, size * 0.13);

  // Fine mineral aggregate speckles
  for (let i = 0; i < 24000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 26 + Math.floor(rand() * 38);
    const s = rand() < 0.7 ? 1 : 2;
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    ctx.fillRect(x, y, s, s);
    const rv = 140 + Math.floor(rand() * 90);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x, y, s, s);
  }

  // Subtle longitudinal tarmac streaks
  for (let i = 0; i < 48; i++) {
    const x = rand() * size;
    const w = 1 + rand() * 3;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, 0, w, size);
  }

  // Crisp solid white road edge lines
  ctx.fillStyle = 'rgba(240, 244, 248, 0.9)';
  ctx.fillRect(size * 0.035, 0, size * 0.022, size);
  ctx.fillRect(size * 0.943, 0, size * 0.022, size);

  // Subtle motorsport center dashed line
  ctx.fillStyle = 'rgba(235, 240, 245, 0.42)';
  const dashLen = size * 0.36;
  ctx.fillRect(size * 0.494, size * 0.10, size * 0.012, dashLen);
  ctx.fillRect(size * 0.494, size * 0.60, size * 0.012, dashLen);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  return { map, roughnessMap };
}

export function createKerbTexture(maxAniso = 8) {
  const c = makeCanvas(128, 512);
  const ctx = c.getContext('2d');
  const stripes = 4;
  const h = c.height / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d92128' : '#f1f3f5';
    ctx.fillRect(0, i * h, c.width, h);
    // Subtle dark rubber scuffs on racing curb
    ctx.fillStyle = 'rgba(20, 20, 25, 0.14)';
    ctx.fillRect(0, i * h, c.width * 0.16, h);
    ctx.fillRect(c.width * 0.88, i * h, c.width * 0.12, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createStartFinishTexture(maxAniso = 8) {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  const cols = 16;
  const rows = 4;
  const cw = c.width / cols;
  const rh = c.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#f4f6f8' : '#16181e';
      ctx.fillRect(col * cw, r * rh, cw, rh);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createGrassTexture(maxAniso = 8) {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rand = mulberry32(9917);

  ctx.fillStyle = '#3c6e37';
  ctx.fillRect(0, 0, size, size);

  // Organic dappled meadow patches
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 10 + rand() * 34;
    const g = ctx.createRadialGradient(x, y, 1, x, y, rad);
    const tone = rand();
    if (tone < 0.45) {
      g.addColorStop(0, 'rgba(78, 134, 60, 0.25)');
    } else if (tone < 0.8) {
      g.addColorStop(0, 'rgba(42, 86, 44, 0.28)');
    } else {
      g.addColorStop(0, 'rgba(128, 146, 68, 0.18)');
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // Fine blades texture
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(98, 152, 72, 0.28)' : 'rgba(30, 62, 32, 0.25)';
    ctx.fillRect(x, y, 2, 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createBannerTexture(title, subtitle, bgHex = '#0f172a', accentHex = '#ef4444') {
  const c = makeCanvas(1024, 256);
  const ctx = c.getContext('2d');

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, c.width, 0);
  grad.addColorStop(0, bgHex);
  grad.addColorStop(0.5, '#1e293b');
  grad.addColorStop(1, bgHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);

  // Motorsport racing accent stripes
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, c.width, 18);
  ctx.fillRect(0, c.height - 18, c.width, 18);

  // Diagonal speed slashes on ends
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(40 + i * 36, 18);
    ctx.lineTo(62 + i * 36, 18);
    ctx.lineTo(24 + i * 36, c.height - 18);
    ctx.lineTo(2 + i * 36, c.height - 18);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(c.width - 40 - i * 36, 18);
    ctx.lineTo(c.width - 62 - i * 36, 18);
    ctx.lineTo(c.width - 24 - i * 36, c.height - 18);
    ctx.lineTo(c.width - 2 - i * 36, c.height - 18);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 84px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, c.width / 2, subtitle ? 105 : 128);

  if (subtitle) {
    ctx.fillStyle = accentHex;
    ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle, c.width / 2, 182);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createChevronTexture() {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const ox of [75, 165]) {
    ctx.beginPath();
    ctx.moveTo(ox - 28, 24);
    ctx.lineTo(ox + 26, 64);
    ctx.lineTo(ox - 28, 104);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoftSmokeTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.45, 'rgba(235,240,245,0.45)');
  g.addColorStop(1, 'rgba(220,225,230,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture() {
  const c = makeCanvas(256, 512);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 256, 40, 128, 256, 210);
  g.addColorStop(0, 'rgba(0,0,0,0.78)');
  g.addColorStop(0.65, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.scale(0.62, 1.0);
  ctx.translate(78, 0);
  ctx.fillStyle = g;
  ctx.fillRect(-100, 0, 500, 512);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

// Builds a procedural HDR-like reflection environment map for glossy car paint & chrome
export function createCarEnvMap(renderer, envPreset) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Gradient sky sphere
  const skyGeo = new THREE.SphereGeometry(50, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTop: { value: new THREE.Color(envPreset.skyTop) },
      uMid: { value: new THREE.Color(envPreset.skyMid) },
      uHorizon: { value: new THREE.Color(envPreset.skyHorizon) },
      uGround: { value: new THREE.Color(envPreset.hemiGround) },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      varying vec3 vPos;
      void main() {
        float y = vPos.y;
        vec3 col;
        if (y >= 0.0) {
          float t1 = smoothstep(0.0, 0.35, y);
          float t2 = smoothstep(0.3, 0.95, y);
          col = mix(uHorizon, uMid, t1);
          col = mix(col, uTop, t2);
        } else {
          col = mix(uHorizon * 0.45, uGround, smoothstep(0.0, -0.5, y));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Studio-like bright specular reflection strips (makes car clearcoat pop!)
  const sunStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 8),
    new THREE.MeshBasicMaterial({ color: envPreset.sunColor, side: THREE.DoubleSide })
  );
  sunStrip.position.set(envPreset.sunDir[0] * 35, Math.max(8, envPreset.sunDir[1] * 35), envPreset.sunDir[2] * 35);
  sunStrip.lookAt(0, 0, 0);
  envScene.add(sunStrip);

  const overheadSoftbox = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 6),
    new THREE.MeshBasicMaterial({ color: envPreset.id === 'night' ? 0x9ec5ff : 0xffffff, side: THREE.DoubleSide })
  );
  overheadSoftbox.position.set(0, 34, 0);
  overheadSoftbox.rotation.x = Math.PI / 2;
  envScene.add(overheadSoftbox);

  const rimStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 4),
    new THREE.MeshBasicMaterial({ color: envPreset.id === 'night' ? 0x38bdf8 : 0xffe4c4, side: THREE.DoubleSide })
  );
  rimStrip.position.set(-30, 12, -20);
  rimStrip.lookAt(0, 0, 0);
  envScene.add(rimStrip);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  skyGeo.dispose();
  skyMat.dispose();
  return rt.texture;
}
