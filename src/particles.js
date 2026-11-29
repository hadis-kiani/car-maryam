// Zero-GC GPU-friendly Particle System (Tire Smoke, Collision Sparks & Nitro Embers)

import * as THREE from 'three';
import { createSoftSmokeTexture } from './textures.js';

export class ParticleSystem {
  constructor(maxParticles = 320) {
    this.max = maxParticles;
    this.cursor = 0;

    this.positions = new Float32Array(maxParticles * 3);
    this.velocities = new Float32Array(maxParticles * 3);
    this.colors = new Float32Array(maxParticles * 3);
    this.sizes = new Float32Array(maxParticles);
    this.alphas = new Float32Array(maxParticles);
    this.ages = new Float32Array(maxParticles);
    this.lifetimes = new Float32Array(maxParticles);
    this.growRates = new Float32Array(maxParticles);
    this.gravities = new Float32Array(maxParticles);

    for (let i = 0; i < maxParticles; i++) {
      this.ages[i] = 999;
      this.lifetimes[i] = 1;
      this.alphas[i] = 0;
      this.sizes[i] = 0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: createSoftSmokeTexture() },
        uPixelRatio: { value: Math.min(2, window.devicePixelRatio || 1) },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(1.0, aSize * uPixelRatio * (260.0 / max(1.0, -mvPos.z)));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.005) discard;
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor, tex.a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  emit(x, y, z, vx, vy, vz, r, g, b, size, life, growRate = 2.5, gravity = 0.0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;

    this.positions[i * 3] = x;
    this.positions[i * 3 + 1] = y;
    this.positions[i * 3 + 2] = z;

    this.velocities[i * 3] = vx;
    this.velocities[i * 3 + 1] = vy;
    this.velocities[i * 3 + 2] = vz;

    this.colors[i * 3] = r;
    this.colors[i * 3 + 1] = g;
    this.colors[i * 3 + 2] = b;

    this.sizes[i] = size;
    this.ages[i] = 0;
    this.lifetimes[i] = life;
    this.growRates[i] = growRate;
    this.gravities[i] = gravity;
    this.alphas[i] = 0.72;
  }

  emitTireSmoke(x, y, z, intensity = 0.6) {
    const spread = 0.75;
    this.emit(
      x + (Math.random() - 0.5) * 0.35,
      y + 0.14,
      z + (Math.random() - 0.5) * 0.35,
      (Math.random() - 0.5) * spread,
      0.8 + Math.random() * 0.9,
      (Math.random() - 0.5) * spread,
      0.86, 0.88, 0.91,
      0.55 + intensity * 0.55,
      0.55 + Math.random() * 0.38,
      2.6,
      -0.35
    );
  }

  emitSparks(pos, count = 12) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 11;
      this.emit(
        pos.x, pos.y, pos.z,
        Math.cos(a) * spd,
        2.5 + Math.random() * 6.5,
        Math.sin(a) * spd,
        1.0, 0.72 + Math.random() * 0.25, 0.22,
        0.32 + Math.random() * 0.22,
        0.24 + Math.random() * 0.22,
        -0.5,
        18.0
      );
    }
  }

  emitNitroEmber(x, y, z, fwdX, fwdZ) {
    this.emit(
      x + (Math.random() - 0.5) * 0.22,
      y,
      z + (Math.random() - 0.5) * 0.22,
      -fwdX * (12 + Math.random() * 8) + (Math.random() - 0.5) * 1.5,
      (Math.random() - 0.5) * 0.8,
      -fwdZ * (12 + Math.random() * 8) + (Math.random() - 0.5) * 1.5,
      0.28, 0.82, 1.0,
      0.42 + Math.random() * 0.28,
      0.16 + Math.random() * 0.14,
      -1.2,
      0.0
    );
  }

  update(dt) {
    let anyAlive = false;
    for (let i = 0; i < this.max; i++) {
      if (this.ages[i] >= this.lifetimes[i]) {
        this.alphas[i] = 0;
        continue;
      }
      anyAlive = true;
      this.ages[i] += dt;
      const t = this.ages[i] / this.lifetimes[i];
      if (t >= 1) {
        this.alphas[i] = 0;
        continue;
      }

      this.velocities[i * 3 + 1] -= this.gravities[i] * dt;
      this.positions[i * 3] += this.velocities[i * 3] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;

      this.sizes[i] = Math.max(0.05, this.sizes[i] + this.growRates[i] * dt);
      this.alphas[i] = (1.0 - t) * (1.0 - t) * 0.68;
    }

    if (anyAlive) {
      const geo = this.points.geometry;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aColor.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
    }
  }
}
