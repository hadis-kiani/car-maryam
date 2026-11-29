// Master 3D Racing Game Orchestrator: Renderer, Showroom, Physics Loop, AI Pack, Dynamic Cameras & FX

import * as THREE from 'three';
import { CARS, PAINT_COLORS, AI_DRIVERS, ENVIRONMENTS, RACE_LAPS } from './config.js';
import { createCarEnvMap } from './textures.js';
import { createRealisticCar } from './carBuilder.js';
import { createTrack } from './track.js';
import { createEnvironment } from './environment.js';
import { CarPhysics, resolveCarCollisions } from './physics.js';
import { AIController } from './ai.js';
import { ParticleSystem } from './particles.js';
import { SoundEngine } from './audio.js';
import { UIController } from './ui.js';

export class RacingGame {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = 'GARAGE'; // 'GARAGE' | 'COUNTDOWN' | 'RACING' | 'PAUSED' | 'FINISHED'
    this.mode = 'race';    // 'race' | 'free'
    this.envId = 'sunset';
    this.quality = 'high';
    this.camMode = 0;      // 0: Chase, 1: Hood, 2: Far Cinematic

    this.selectedCarId = CARS[0].id;
    this.selectedPaintId = CARS[0].defaultPaint;

    this.keys = {};
    this.racers = [];
    this.playerRacer = null;
    this.showroomCar = null;
    this.showroomYaw = 0.55;
    this.isDraggingShowroom = false;
    this.lastPointerX = 0;

    this.elapsed = 0;
    this.raceTime = 0;
    this.countdownTimer = 0;
    this.lastCountdownStep = -1;
    this.cameraShake = 0;
    this.lastFrameTime = performance.now();

    // Smooth camera state
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camInitialized = false;

    // Reusable math temporaries (zero per-frame GC allocations)
    this._matBasis = new THREE.Matrix4();
    this._vUp = new THREE.Vector3();
    this._vFwd = new THREE.Vector3();
    this._vLeft = new THREE.Vector3();
    this._vTargetCam = new THREE.Vector3();
    this._vTargetLook = new THREE.Vector3();

    this.initRenderer();
    this.initScene();
    this.sound = new SoundEngine();

    this.ui = new UIController({
      onSelectCar: (carId, paintId) => this.selectGarageCar(carId, paintId),
      onSelectPaint: (paintId) => this.selectGaragePaint(paintId),
      onEnvChange: (envId) => this.applyEnvironment(envId),
      onQualityChange: (q) => this.applyQuality(q),
      onToggleMute: (m) => {
        this.sound.init();
        this.sound.setMuted(m);
      },
      onStartGame: (opts) => this.startGame(opts),
      onCycleCamera: () => this.cycleCamera(),
      onResetCar: () => this.resetPlayerCar(),
      onPauseToggle: () => this.togglePause(),
      onRestart: () => this.restartRace(),
      onBackToGarage: () => this.enterGarage(),
    });

    this.bindInputEvents();
    this.enterGarage();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = ENVIRONMENTS[this.envId].exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
  }

  initScene() {
    const preset = ENVIRONMENTS[this.envId];
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.25, 2200);

    // Lighting
    this.hemiLight = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, preset.hemiIntensity);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 150;
    const d = 32;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Glossy procedural environment map for realistic metallic car reflections
    this.envMapTex = createCarEnvMap(this.renderer, preset);
    this.scene.environment = this.envMapTex;

    // Build Circuit Track & World Environment
    this.track = createTrack(this.maxAniso);
    this.scene.add(this.track.group);

    this.environment = createEnvironment(this.track, preset, this.maxAniso);
    this.scene.add(this.environment.group);

    // Pooled GPU particle system
    this.particles = new ParticleSystem(320);
    this.scene.add(this.particles.points);

    // Dedicated container for active race cars
    this.racersGroup = new THREE.Group();
    this.scene.add(this.racersGroup);
  }

  applyEnvironment(envId) {
    const preset = ENVIRONMENTS[envId];
    if (!preset) return;
    this.envId = envId;

    this.scene.fog.color.setHex(preset.fogColor);
    this.scene.fog.density = preset.fogDensity;

    this.hemiLight.color.setHex(preset.hemiSky);
    this.hemiLight.groundColor.setHex(preset.hemiGround);
    this.hemiLight.intensity = preset.hemiIntensity;

    this.sunLight.color.setHex(preset.sunColor);
    this.sunLight.intensity = preset.sunIntensity;
    this.renderer.toneMappingExposure = preset.exposure;

    if (this.envMapTex) this.envMapTex.dispose();
    this.envMapTex = createCarEnvMap(this.renderer, preset);
    this.scene.environment = this.envMapTex;

    this.environment.applyPreset(preset);

    if (this.showroomCar) this.showroomCar.setHeadlights(preset.headlights);
    for (const r of this.racers) {
      r.visual.setHeadlights(preset.headlights);
    }
  }

  applyQuality(q) {
    this.quality = q;
    const dpr = q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1.0;
    this.renderer.setPixelRatio(dpr);
    const shadowSize = q === 'high' ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.width !== shadowSize) {
      this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  bindInputEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys[e.code] = true;

      if (e.repeat) return;

      if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
        if (e.code === 'KeyC') this.cycleCamera();
        else if (e.code === 'KeyR') this.resetPlayerCar();
        else if (e.code === 'KeyM') {
          this.ui.muted = !this.ui.muted;
          this.ui.updateSettingsButtons();
          this.sound.init();
          this.sound.setMuted(this.ui.muted);
        } else if (e.code === 'Escape' || e.code === 'KeyP') {
          this.togglePause();
        }
      } else if (this.state === 'PAUSED') {
        if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    window.addEventListener('blur', () => {
      this.keys = {};
    });

    // Click & drag on canvas in Garage mode to rotate the 3D showcase car!
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.state !== 'GARAGE') return;
      this.isDraggingShowroom = true;
      this.lastPointerX = e.clientX;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.isDraggingShowroom || this.state !== 'GARAGE') return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.showroomYaw += dx * 0.0085;
    });
    window.addEventListener('pointerup', () => {
      this.isDraggingShowroom = false;
    });
  }

  // ==================== GARAGE SHOWROOM ====================
  enterGarage() {
    this.state = 'GARAGE';
    this.sound.setActive(false);
    this.clearRacers();
    this.environment.showroomGroup.visible = true;
    this.track.setStartLights(0, false);
    this.selectGarageCar(this.selectedCarId, this.selectedPaintId);
    this.garageCamSnap = true;
    this.ui.setScreen('GARAGE');
    this.ui.setCountdown('');
  }

  selectGarageCar(carId, paintId) {
    this.selectedCarId = carId;
    this.selectedPaintId = paintId;
    const spec = CARS.find(c => c.id === carId) || CARS[0];

    if (this.showroomCar) {
      this.environment.showroomGroup.remove(this.showroomCar.root);
    }
    this.showroomCar = createRealisticCar(spec, paintId, { isPlayer: false });
    this.showroomCar.setHeadlights(ENVIRONMENTS[this.envId].headlights);
    this.showroomCar.root.position.set(0, 0.02, 0);
    // Heroic showroom pose: slight front-wheel turn revealing alloy rims & calipers
    for (const hub of this.showroomCar.frontHubs) hub.rotation.y = 0.24;
    this.showroomYaw = 0.62;
    this.showroomCar.root.rotation.y = this.showroomYaw;
    this.environment.showroomGroup.add(this.showroomCar.root);
  }

  selectGaragePaint(paintId) {
    this.selectedPaintId = paintId;
    if (this.showroomCar) {
      this.showroomCar.setPaint(paintId);
    }
  }

  // ==================== RACE LIFECYCLE ====================
  clearRacers() {
    while (this.racersGroup.children.length > 0) {
      this.racersGroup.remove(this.racersGroup.children[0]);
    }
    this.racers = [];
    this.playerRacer = null;
  }

  startGame({ carId, paintId, envId, mode }) {
    this.sound.init();
    this.selectedCarId = carId;
    this.selectedPaintId = paintId;
    this.mode = mode || 'race';
    if (envId && envId !== this.envId) this.applyEnvironment(envId);

    this.setupRaceGrid();
  }

  restartRace() {
    this.sound.init();
    this.setupRaceGrid();
  }

  setupRaceGrid() {
    this.clearRacers();
    if (this.showroomCar) {
      this.environment.showroomGroup.remove(this.showroomCar.root);
      this.showroomCar = null;
    }
    this.environment.showroomGroup.visible = false;

    const playerSpec = CARS.find(c => c.id === this.selectedCarId) || CARS[0];
    const preset = ENVIRONMENTS[this.envId];
    const isFree = this.mode === 'free';

    // Starting grid positions behind start line (s = 0.0) in 2x3 F1 staggered formation
    const gridSlots = [
      { distBack: 11, lat:  3.1 }, // P1
      { distBack: 19, lat: -3.1 }, // P2
      { distBack: 27, lat:  3.1 }, // P3
      { distBack: 35, lat: -3.1 }, // P4 -> Player starts right in the action!
      { distBack: 43, lat:  3.1 }, // P5
      { distBack: 51, lat: -3.1 }, // P6
    ];

    const otherCars = CARS.filter(c => c.id !== playerSpec.id);
    const totalLen = this.track.totalLength;

    if (isFree) {
      // Solo player on pole position
      const playerPhys = new CarPhysics(playerSpec, this.track, true);
      playerPhys.placeOnTrack(1.0 - 12 / totalLen, 0, true);
      const playerVis = createRealisticCar(playerSpec, this.selectedPaintId, { isPlayer: true });
      playerVis.setHeadlights(preset.headlights);
      this.racersGroup.add(playerVis.root);
      this.playerRacer = {
        isPlayer: true,
        carSpec: playerSpec,
        phys: playerPhys,
        visual: playerVis,
        ai: null,
        driver: null,
      };
      this.racers.push(this.playerRacer);
    } else {
      // Full 6-car Grand Prix grid
      let aiIdx = 0;
      for (let slotIdx = 0; slotIdx < 6; slotIdx++) {
        const slot = gridSlots[slotIdx];
        const sPos = 1.0 - slot.distBack / totalLen;
        if (slotIdx === 3) {
          // Player car in P4
          const pPhys = new CarPhysics(playerSpec, this.track, true);
          pPhys.placeOnTrack(sPos, slot.lat, true);
          const pVis = createRealisticCar(playerSpec, this.selectedPaintId, { isPlayer: true });
          pVis.setHeadlights(preset.headlights);
          this.racersGroup.add(pVis.root);
          this.playerRacer = {
            isPlayer: true,
            carSpec: playerSpec,
            phys: pPhys,
            visual: pVis,
            ai: null,
            driver: null,
          };
          this.racers.push(this.playerRacer);
        } else {
          const driver = AI_DRIVERS[aiIdx % AI_DRIVERS.length];
          const aiCarSpec = otherCars[aiIdx % otherCars.length] || CARS[aiIdx % CARS.length];
          const aiPaint = driver.paint === this.selectedPaintId
            ? PAINT_COLORS[(aiIdx + 2) % PAINT_COLORS.length].id
            : driver.paint;
          const paintCss = (PAINT_COLORS.find(p => p.id === aiPaint) || PAINT_COLORS[0]).css;

          const aiPhys = new CarPhysics(aiCarSpec, this.track, false);
          aiPhys.placeOnTrack(sPos, slot.lat, true);
          const aiVis = createRealisticCar(aiCarSpec, aiPaint, { isPlayer: false });
          aiVis.setHeadlights(preset.headlights);
          this.racersGroup.add(aiVis.root);

          this.racers.push({
            isPlayer: false,
            carSpec: aiCarSpec,
            phys: aiPhys,
            visual: aiVis,
            ai: new AIController(driver, this.track),
            driver,
            minimapColor: paintCss,
          });
          aiIdx++;
        }
      }
    }

    // Sync initial 3D meshes right away
    for (const r of this.racers) this.syncCarMesh(r, 0);

    // Sound setup
    this.sound.setProfile(playerSpec.sound);
    this.sound.setActive(true);

    // Snap camera behind player car
    this.camInitialized = false;
    this.cameraShake = 0;
    this.raceTime = 0;
    this.ui.setScreen('RACING');

    if (isFree) {
      this.state = 'RACING';
      this.track.setStartLights(5, true);
      this.ui.setCountdown('');
      this.ui.showToast(this.ui.t('freeDriveHint'), 3.2);
    } else {
      this.state = 'COUNTDOWN';
      this.countdownTimer = 3.6;
      this.lastCountdownStep = -1;
      this.track.setStartLights(0, false);
    }
  }

  togglePause() {
    if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
      this.prevStateBeforePause = this.state;
      this.state = 'PAUSED';
      this.sound.setActive(false);
      this.ui.setScreen('PAUSED');
    } else if (this.state === 'PAUSED') {
      this.state = this.prevStateBeforePause || 'RACING';
      this.sound.setActive(true);
      this.ui.setScreen('RACING');
      this.lastFrameTime = performance.now();
    }
  }

  cycleCamera() {
    this.camMode = (this.camMode + 1) % 3;
    this.ui.showCameraToast(this.camMode);
  }

  resetPlayerCar() {
    if (!this.playerRacer || this.state !== 'RACING') return;
    this.playerRacer.phys.resetToRoad();
    this.syncCarMesh(this.playerRacer, 0);
  }

  getPlayerInput() {
    const k = this.keys;
    const t = this.ui.touchState;
    const throttle = (k.KeyW || k.ArrowUp || t.gas) ? 1 : 0;
    const brake = (k.KeyS || k.ArrowDown || t.brake) ? 1 : 0;
    let steer = 0;
    if (k.KeyA || k.ArrowLeft || t.left) steer += 1;
    if (k.KeyD || k.ArrowRight || t.right) steer -= 1;
    const handbrake = !!(k.Space || t.drift);
    const nitro = !!(k.ShiftLeft || k.ShiftRight || k.KeyN || t.nitro);
    return { throttle, brake, steer, handbrake, nitro };
  }

  // Aligns 3D car root cleanly with track elevation, heading & banked surface normal
  syncCarMesh(racer, dt) {
    const p = racer.phys;
    const root = racer.visual.root;
    root.position.set(p.x, p.y, p.z);

    this._vUp.copy(p.smoothNormal).normalize();
    this._vFwd.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    // Project flat forward onto the road plane perpendicular to smoothNormal
    const dot = this._vFwd.dot(this._vUp);
    this._vFwd.addScaledVector(this._vUp, -dot).normalize();
    // Right-handed basis: X = left = up × fwd, Y = up, Z = fwd
    this._vLeft.crossVectors(this._vUp, this._vFwd).normalize();

    this._matBasis.makeBasis(this._vLeft, this._vUp, this._vFwd);
    root.quaternion.setFromRotationMatrix(this._matBasis);

    if (dt > 0) {
      racer.visual.updateVisuals(dt, {
        speed: p.speedLong,
        steerAngle: p.steerAngle,
        accelLong: p.accelLong,
        lateralG: p.lateralG,
        braking: p.braking,
        reversing: p.reversing,
        nitroActive: p.nitroActive,
      });
    }
  }

  updateSunShadowAnchor(targetPos) {
    const dir = ENVIRONMENTS[this.envId].sunDir;
    const dist = 62;
    this.sunLight.target.position.set(targetPos.x, targetPos.y, targetPos.z);
    this.sunLight.position.set(
      targetPos.x + dir[0] * dist,
      targetPos.y + Math.max(22, dir[1] * dist),
      targetPos.z + dir[2] * dist
    );
    this.sunLight.target.updateMatrixWorld();
  }

  emitCarParticles(racer) {
    const p = racer.phys;
    const vis = racer.visual;
    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);
    const leftX = Math.cos(p.yaw);
    const leftZ = -Math.sin(p.yaw);

    // Tire drift / hard brake smoke from both rear wheels
    if (p.slipRatio > 0.24 && p.speedKmh > 25) {
      const chance = racer.isPlayer ? 0.85 : 0.45;
      if (Math.random() < chance) {
        const rearDist = -vis.halfLength * 0.60;
        const trackHalf = vis.halfWidth * 0.78;
        for (const side of [-1, 1]) {
          const wx = p.x + fwdX * rearDist + leftX * (side * trackHalf);
          const wz = p.z + fwdZ * rearDist + leftZ * (side * trackHalf);
          this.particles.emitTireSmoke(wx, p.y + 0.08, wz, p.slipRatio);
        }
      }
    }

    // Nitro exhaust ember trail
    if (p.nitroActive) {
      const exX = p.x - fwdX * (vis.halfLength + 0.25);
      const exZ = p.z - fwdZ * (vis.halfLength + 0.25);
      this.particles.emitNitroEmber(exX, p.y + 0.34, exZ, fwdX, fwdZ);
    }

    // Guardrail collision sparks
    if (p.lastImpact > 0.14) {
      this.particles.emitSparks(p.lastImpactPos, Math.floor(6 + p.lastImpact * 14));
      if (racer.isPlayer) {
        this.cameraShake = Math.max(this.cameraShake, p.lastImpact * 0.45);
        this.sound.playCollision(p.lastImpact);
      }
    }
  }

  updateCamera(dt) {
    if (this.state === 'GARAGE') {
      const stage = this.environment.showroomPos;
      // Frame the car heroically in the open viewport area away from the side panel
      const isRtl = this.ui.lang === 'fa';
      const camX = stage.x + (isRtl ? -4.4 : 4.4);
      const camY = stage.y + 2.35;
      const camZ = stage.z + 6.9;
      this._vTargetCam.set(camX, camY, camZ);
      if (this.garageCamSnap) {
        this.camera.position.copy(this._vTargetCam);
        this.garageCamSnap = false;
      } else {
        this.camera.position.lerp(this._vTargetCam, Math.min(1, dt * 4.5));
      }
      const lookX = stage.x + (isRtl ? 1.25 : -1.25);
      this.camera.lookAt(lookX, stage.y + 0.78, stage.z);
      this.camera.fov += (46 - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
      this.updateSunShadowAnchor(stage);
      return;
    }

    if (!this.playerRacer) return;
    const p = this.playerRacer.phys;
    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);
    const leftX = Math.cos(p.yaw);
    const leftZ = -Math.sin(p.yaw);

    // Subtle speed-based & nitro FOV punch!
    const speedFrac = Math.min(1, p.speedKmh / 320);
    const targetFov = (this.camMode === 1 ? 66 : 58) + speedFrac * 13 + (p.nitroActive ? 6.5 : 0);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6.5);
    this.camera.updateProjectionMatrix();

    if (this.camMode === 1) {
      // Hood / Bonnet Camera (visceral cockpit-level view over glossy hood!)
      this._vTargetCam.set(
        p.x + fwdX * 0.48,
        p.y + 1.24,
        p.z + fwdZ * 0.48
      );
      this._vTargetLook.set(
        p.x + fwdX * 26.0,
        p.y + 1.05,
        p.z + fwdZ * 26.0
      );
      this.camPos.copy(this._vTargetCam);
      this.camLook.copy(this._vTargetLook);
    } else {
      // Mode 0: Dynamic Chase Cam | Mode 2: Cinematic Wide Cam
      const dist = this.camMode === 2 ? 11.4 : (6.8 + speedFrac * 0.85 + (p.nitroActive ? 0.55 : 0));
      const height = this.camMode === 2 ? 4.65 : 2.38;
      const sideSwing = -p.steerAngle * 1.15;

      this._vTargetCam.set(
        p.x - fwdX * dist + leftX * sideSwing,
        p.y + height,
        p.z - fwdZ * dist + leftZ * sideSwing
      );
      this._vTargetLook.set(
        p.x + fwdX * 8.5,
        p.y + 1.12,
        p.z + fwdZ * 8.5
      );

      if (!this.camInitialized) {
        this.camPos.copy(this._vTargetCam);
        this.camLook.copy(this._vTargetLook);
        this.camInitialized = true;
      } else {
        const posEase = 1 - Math.exp(-(this.camMode === 2 ? 6.5 : 10.5) * dt);
        const lookEase = 1 - Math.exp(-14.0 * dt);
        this.camPos.lerp(this._vTargetCam, posEase);
        this.camLook.lerp(this._vTargetLook, lookEase);
      }
    }

    // Apply brief impact shake if any
    this.camera.position.copy(this.camPos);
    if (this.cameraShake > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.7;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 1.8);
    }
    this.camera.lookAt(this.camLook);
    this.updateSunShadowAnchor(p);
  }

  computeStandings() {
    const list = [...this.racers].sort((a, b) => {
      if (a.phys.finished && b.phys.finished) return a.phys.finishTime - b.phys.finishTime;
      if (a.phys.finished) return -1;
      if (b.phys.finished) return 1;
      return b.phys.totalProgress - a.phys.totalProgress;
    });
    return list;
  }

  finishRace() {
    this.state = 'FINISHED';
    this.sound.playLapChime(true);
    this.sound.setActive(false);

    const standings = this.computeStandings();
    const pTime = this.playerRacer.phys.finishTime || this.raceTime;
    const avgLapSec = Math.max(30, pTime / RACE_LAPS);

    // Estimate finish times cleanly for AI cars still completing the final sector
    for (const r of standings) {
      if (!r.phys.finished) {
        const remLaps = Math.max(0.02, RACE_LAPS - r.phys.totalProgress);
        r.estimatedTime = this.raceTime + remLaps * avgLapSec;
      }
    }
    this.ui.showResults(standings, this.playerRacer);
  }

  stepSimulation(dt) {
    this.elapsed += dt;
    this.environment.update(dt, this.elapsed);

    if (this.state === 'GARAGE') {
      if (this.showroomCar) {
        if (!this.isDraggingShowroom) {
          this.showroomYaw += dt * 0.34;
        }
        this.showroomCar.root.rotation.y = this.showroomYaw;
      }
      this.updateCamera(dt);
      return;
    }

    if (this.state === 'PAUSED' || this.state === 'FINISHED') {
      return;
    }

    const isFree = this.mode === 'free';
    const playerInput = this.getPlayerInput();

    // Handle 3-2-1-GO! Countdown
    if (this.state === 'COUNTDOWN') {
      this.countdownTimer -= dt;
      let step;
      if (this.countdownTimer > 2.6) step = 3;
      else if (this.countdownTimer > 1.6) step = 2;
      else if (this.countdownTimer > 0.6) step = 1;
      else step = 0;

      if (step !== this.lastCountdownStep) {
        this.lastCountdownStep = step;
        if (step === 3) {
          this.track.setStartLights(2, false);
          this.ui.setCountdown('3', false);
          this.sound.playCountdown(false);
        } else if (step === 2) {
          this.track.setStartLights(4, false);
          this.ui.setCountdown('2', false);
          this.sound.playCountdown(false);
        } else if (step === 1) {
          this.track.setStartLights(5, false);
          this.ui.setCountdown('1', false);
          this.sound.playCountdown(false);
        } else if (step === 0) {
          this.track.setStartLights(5, true);
          this.ui.setCountdown(this.ui.t('go'), true);
          this.sound.playCountdown(true);
          this.state = 'RACING';
          setTimeout(() => {
            if (this.state === 'RACING') this.ui.setCountdown('');
          }, 900);
        }
      }

      // Let player rev engine on grid
      this.playerRacer.phys.step(dt, playerInput, 0, false, RACE_LAPS, isFree);
      this.syncCarMesh(this.playerRacer, dt);
      this.sound.update(this.playerRacer.phys.rpm, playerInput.throttle, 0, false);
      this.updateCamera(dt);
      const standings = this.computeStandings();
      const playerRank = standings.findIndex(r => r.isPlayer) + 1;
      this.ui.updateHUD(dt, {
        player: this.playerRacer.phys,
        allRacers: this.racers,
        playerRank,
        totalRacers: this.racers.length,
        raceTime: 0,
        isFreeDrive: isFree,
        track: this.track,
      });
      return;
    }

    // Active Racing Step
    this.raceTime += dt;
    const allPhys = this.racers.map(r => r.phys);

    for (const r of this.racers) {
      const input = r.isPlayer
        ? playerInput
        : r.ai.computeInput(dt, r.phys, allPhys, this.playerRacer.phys);
      r.phys.step(dt, input, this.raceTime, true, RACE_LAPS, isFree);
    }

    // Resolve wheel-to-wheel collisions between cars
    const carImpacts = resolveCarCollisions(allPhys);
    for (const imp of carImpacts) {
      this.particles.emitSparks(imp.pos, Math.floor(8 + imp.strength * 12));
      if (imp.a.isPlayer || imp.b.isPlayer) {
        this.cameraShake = Math.max(this.cameraShake, imp.strength * 0.42);
        this.sound.playCollision(imp.strength);
      }
    }

    // Sync visuals & emit particles
    for (const r of this.racers) {
      this.syncCarMesh(r, dt);
      this.emitCarParticles(r);
    }
    this.particles.update(dt);

    // Player feedback cues (gear shift pop, lap completion, best lap, finish!)
    const pp = this.playerRacer.phys;
    if (pp.gearJustShifted) this.sound.playGearShift();

    if (pp.lapJustCompleted) {
      if (pp.finished && !isFree) {
        this.finishRace();
        return;
      }
      this.sound.playLapChime(false);
      if (!isFree && pp.lap === RACE_LAPS) {
        this.ui.showToast(this.ui.t('finalLap'), 2.8);
      } else if (pp.newBestLapJustSet) {
        this.ui.showToast(this.ui.t('newBestLap'), 2.5);
      }
    }

    // Update sound engine
    this.sound.update(pp.rpm, playerInput.throttle, pp.slipRatio, pp.nitroActive);

    // Update Camera & HUD
    this.updateCamera(dt);
    const standings = this.computeStandings();
    const playerRank = standings.findIndex(r => r.isPlayer) + 1;
    this.ui.updateHUD(dt, {
      player: pp,
      allRacers: this.racers,
      playerRank,
      totalRacers: this.racers.length,
      raceTime: this.raceTime,
      isFreeDrive: isFree,
      track: this.track,
    });
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    // Clamp dt to prevent physics spikes on tab switches
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    // Sub-step physics at max 1/60s for ultra-consistent high-speed stability
    if (dt > 0.022 && this.state === 'RACING') {
      this.stepSimulation(dt * 0.5);
      this.stepSimulation(dt * 0.5);
    } else {
      this.stepSimulation(dt);
    }

    this.renderer.render(this.scene, this.camera);
  }
}
