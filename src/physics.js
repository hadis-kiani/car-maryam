// Realistic, responsive arcade-sim vehicle physics, 6-speed gearbox, drifting, nitro & collision solver

import * as THREE from 'three';
import { ROAD_HALF_WIDTH, BARRIER_HALF_WIDTH } from './track.js';

const GEAR_SPEED_THRESHOLDS_KMH = [0, 62, 112, 165, 220, 276, 380];

export class CarPhysics {
  constructor(carSpec, track, isPlayer = false) {
    this.spec = carSpec;
    this.phys = carSpec.physics;
    this.track = track;
    this.isPlayer = isPlayer;

    // Spatial state
    this.x = 0;
    this.y = 2.0;
    this.z = 0;
    this.yaw = 0;

    // Velocity in world space
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;

    // Local derived metrics
    this.speedLong = 0;      // m/s forward (+ forward, - reverse)
    this.speedLat = 0;       // m/s sideways (+ left, - right)
    this.speedKmh = 0;
    this.accelLong = 0;      // m/s^2 for suspension pitch
    this.lateralG = 0;       // for suspension roll
    this.steerAngle = 0;     // smoothed wheel steer radians
    this.slipRatio = 0;      // 0..1 tire screech & smoke intensity

    // Drivetrain
    this.gear = 1;           // 1..6, or -1 for Reverse
    this.rpm = 1200;
    this.shiftTimer = 0;
    this.gearJustShifted = false;

    // Nitro & drift
    this.nitro = 100;
    this.nitroActive = false;
    this.drifting = false;
    this.driftTime = 0;
    this.braking = false;
    this.reversing = false;
    this.offRoad = false;

    // Track projection & race telemetry
    this.trackIndex = 0;
    this.trackS = 0;
    this.signedLateral = 0;
    this.roadNormal = new THREE.Vector3(0, 1, 0);
    this.smoothNormal = new THREE.Vector3(0, 1, 0);
    this.wrongWay = false;

    // Lap / Race Progress
    this.lap = 1;
    this.passedCheckpoints = new Set();
    this.crossedStart = false;
    this.totalProgress = 0;
    this.lapStartTime = 0;
    this.bestLapTime = Infinity;
    this.lastLapTime = 0;
    this.finished = false;
    this.finishTime = 0;
    this.maxSpeedReached = 0;
    this.lapJustCompleted = false;
    this.newBestLapJustSet = false;

    // Impact feedback
    this.lastImpact = 0;
    this.lastImpactPos = new THREE.Vector3();
  }

  placeOnTrack(s, lateral = 0, preStart = false) {
    const pose = this.track.getPoseAt(s, lateral);
    this.x = pose.pos.x;
    this.y = pose.pos.y;
    this.z = pose.pos.z;
    this.yaw = pose.yaw;
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.speedLong = 0;
    this.speedLat = 0;
    this.speedKmh = 0;
    this.accelLong = 0;
    this.lateralG = 0;
    this.steerAngle = 0;
    this.slipRatio = 0;
    this.gear = 1;
    this.rpm = 1250;
    this.nitro = 100;
    this.nitroActive = false;
    this.drifting = false;
    this.driftTime = 0;
    this.braking = false;
    this.reversing = false;
    this.trackIndex = pose.index;
    this.trackS = ((s % 1) + 1) % 1;
    this.signedLateral = lateral;
    this.roadNormal.copy(pose.normal);
    this.smoothNormal.copy(pose.normal);
    this.wrongWay = false;
    this.lap = 1;
    this.passedCheckpoints.clear();
    this.crossedStart = !preStart;
    this.totalProgress = preStart ? (this.trackS - 1.0) : this.trackS;
    this.lapStartTime = 0;
    this.bestLapTime = Infinity;
    this.lastLapTime = 0;
    this.finished = false;
    this.finishTime = 0;
    this.maxSpeedReached = 0;
    this.lastImpact = 0;
  }

  resetToRoad() {
    const proj = this.track.projectPoint(this.x, this.z, this.trackIndex);
    const pose = this.track.getPoseAt(proj.s, 0);
    this.x = pose.pos.x;
    this.y = pose.pos.y;
    this.z = pose.pos.z;
    this.yaw = pose.yaw;
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.speedLong = 0;
    this.speedLat = 0;
    this.speedKmh = 0;
    this.steerAngle = 0;
    this.wrongWay = false;
  }

  step(dt, input, raceTime, raceActive = true, totalLaps = 3, isFreeDrive = false) {
    this.gearJustShifted = false;
    this.lapJustCompleted = false;
    this.newBestLapJustSet = false;
    this.lastImpact = 0;

    // During 3-2-1 countdown, allow engine revving without launching!
    if (!raceActive) {
      const targetRpm = 1250 + (input.throttle || 0) * 5600;
      this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 8);
      this.steerAngle += ((input.steer || 0) * 0.42 - this.steerAngle) * Math.min(1, dt * 10);
      this.braking = !!(input.brake > 0.1);
      return;
    }

    const throttle = Math.max(0, Math.min(1, input.throttle || 0));
    const brakeIn = Math.max(0, Math.min(1, input.brake || 0));
    const steerIn = Math.max(-1, Math.min(1, input.steer || 0));
    const handbrake = !!input.handbrake;
    const nitroPressed = !!input.nitro;

    // Forward (+Z local) and Left (+X local) unit vectors in X-Z plane
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const leftX = Math.cos(this.yaw);
    const leftZ = -Math.sin(this.yaw);

    // Decompose current velocity into local forward & lateral components
    let vLong = this.vx * fwdX + this.vz * fwdZ;
    let vLat = this.vx * leftX + this.vz * leftZ;
    const prevVLong = vLong;

    // Nitro system
    const canNitro = nitroPressed && this.nitro > 1.5 && throttle > 0.1 && vLong > 6;
    this.nitroActive = canNitro;
    if (canNitro) {
      this.nitro = Math.max(0, this.nitro - dt * 23.0);
    } else {
      // Gentle passive recharge + fast drift recharge
      const driftRecharge = this.drifting ? 17.5 : 0;
      this.nitro = Math.min(100, this.nitro + (4.2 + driftRecharge) * dt);
    }

    // Dynamic max speed (in m/s)
    const baseMaxMs = this.phys.maxSpeedKmh / 3.6;
    const maxSpeedMs = canNitro ? baseMaxMs * 1.18 : baseMaxMs;

    // Longitudinal acceleration, braking & reverse
    let aLong = 0;
    this.braking = false;
    this.reversing = false;

    if (throttle > 0.01) {
      if (vLong < -1.0) {
        // Braking while reversing
        aLong += this.phys.brakeForce * throttle;
        this.braking = true;
      } else {
        // Realistic speed-dependent torque curve (strong launch, tapers smoothly near top speed)
        const speedRatio = Math.max(0, vLong / maxSpeedMs);
        const torqueCurve = Math.max(0.18, 1.18 - speedRatio * 0.85);
        // Brief shift torque cut feels crisp & authentic
        const shiftMult = this.shiftTimer > 0 ? 0.55 : 1.0;
        aLong += this.phys.engineForce * throttle * torqueCurve * shiftMult;
        if (canNitro) {
          aLong += this.phys.nitroBoost;
        }
      }
    }

    if (brakeIn > 0.01) {
      if (vLong > 1.2) {
        // Hydraulic ABS braking
        aLong -= this.phys.brakeForce * brakeIn;
        this.braking = true;
      } else {
        // Reverse gear
        this.reversing = true;
        if (vLong > -16.5) {
          aLong -= 15.5 * brakeIn;
        }
      }
    }

    if (handbrake && Math.abs(vLong) > 2.0) {
      aLong -= Math.sign(vLong) * 14.5;
      this.braking = true;
    }

    // Aerodynamic drag + rolling resistance + mild off-road turf drag
    const offRoadDrag = this.offRoad ? 0.55 : 0.0;
    const dragAccel = (this.phys.dragCoeff * vLong * Math.abs(vLong) * 1.15) + vLong * (0.011 + offRoadDrag);
    aLong -= dragAccel;

    // Engine braking when coasting
    if (throttle < 0.05 && brakeIn < 0.05 && Math.abs(vLong) > 0.4) {
      aLong -= Math.sign(vLong) * 2.4;
    }

    vLong += aLong * dt;
    if (vLong > maxSpeedMs) {
      vLong += (maxSpeedMs - vLong) * Math.min(1, dt * 4.0);
    }
    if (Math.abs(vLong) < 0.12 && throttle < 0.05 && brakeIn < 0.05) {
      vLong = 0;
    }

    // Speed-sensitive steering (crisp at slow speeds, calm & stable at 300+ km/h)
    const absSpeed = Math.abs(vLong);
    const speedNorm = Math.min(1.0, absSpeed / 72.0);
    const maxSteerAngle = THREE.MathUtils.lerp(0.56, 0.19, Math.pow(speedNorm, 0.72));
    const targetSteer = steerIn * maxSteerAngle;
    const steerLerp = steerIn !== 0 ? 11.5 : 14.5;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * steerLerp);

    // Yaw rate & controlled drift dynamics
    const reverseSign = vLong >= -0.2 ? 1 : -1;
    const speedTurnScale = Math.min(1.0, absSpeed / 5.5);
    const driftActive = (handbrake && absSpeed > 13.0) || (Math.abs(vLat) > 4.2 && absSpeed > 16.0);
    this.drifting = driftActive && Math.abs(vLat) > 2.1;
    this.driftTime = this.drifting ? (this.driftTime + dt) : Math.max(0, this.driftTime - dt * 2.5);

    const turnBoost = handbrake ? 1.32 : (this.drifting ? 1.12 : 1.0);
    const targetYawRate =
      this.steerAngle *
      this.phys.steerRate *
      speedTurnScale *
      reverseSign *
      turnBoost *
      (1.0 - speedNorm * 0.24);

    const yawResponsiveness = handbrake ? 7.5 : 11.5;
    this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, dt * yawResponsiveness);
    this.yaw += this.yawRate * dt;

    // Lateral tire grip (Pacejka-inspired): transfers centrifugal force into subtle controllable slide!
    const centrifugalLat = -vLong * this.yawRate * 0.42;
    vLat += centrifugalLat * dt;

    let latGrip = handbrake ? this.phys.driftGrip * 0.65 : (this.drifting ? this.phys.driftGrip : this.phys.gripLateral);
    if (this.offRoad) latGrip *= 0.72;
    const latDecay = Math.exp(-latGrip * dt);
    vLat *= latDecay;

    // Mild yaw stability assist prevents uncontrollable 360 spinouts while preserving fun slides
    if (Math.abs(vLat) > 16.0) {
      vLat = Math.sign(vLat) * 16.0;
    }

    // Reconstruct world velocity from updated yaw + local speeds
    const nFwdX = Math.sin(this.yaw);
    const nFwdZ = Math.cos(this.yaw);
    const nLeftX = Math.cos(this.yaw);
    const nLeftZ = -Math.sin(this.yaw);

    this.vx = nFwdX * vLong + nLeftX * vLat;
    this.vz = nFwdZ * vLong + nLeftZ * vLat;

    // Integrate world position
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Project onto track spline for elevation, banking, off-road & guardrail collision
    const prevS = this.trackS;
    const proj = this.track.projectPoint(this.x, this.z, this.trackIndex);
    this.trackIndex = proj.index;
    this.trackS = proj.s;
    this.signedLateral = proj.signedLateral;
    this.offRoad = proj.distFromCenter > (ROAD_HALF_WIDTH + 0.9);

    // Guardrail barrier boundary (matches visual Armco railing!)
    const wallLimit = BARRIER_HALF_WIDTH - 1.15;
    if (Math.abs(proj.signedLateral) > wallLimit) {
      const side = Math.sign(proj.signedLateral); // +1 left wall, -1 right wall
      const excess = Math.abs(proj.signedLateral) - wallLimit;

      // Push car cleanly back inside rail
      this.x -= proj.left.x * side * excess;
      this.z -= proj.left.z * side * excess;
      this.signedLateral = side * wallLimit;

      // Velocity component hitting the wall (in direction of side * proj.left)
      const vIntoWall = (this.vx * proj.left.x + this.vz * proj.left.z) * side;
      if (vIntoWall > 0) {
        this.lastImpact = Math.min(1.0, vIntoWall / 18.0);
        this.lastImpactPos.set(
          this.x + proj.left.x * side * 0.95,
          proj.elevation + 0.55,
          this.z + proj.left.z * side * 0.95
        );
        // Deflect cleanly along rail with slight bounce & friction
        this.vx -= proj.left.x * side * vIntoWall * 1.28;
        this.vz -= proj.left.z * side * vIntoWall * 1.28;
        // Mild scraping friction along guardrail
        this.vx *= 0.92;
        this.vz *= 0.92;
        this.yawRate *= 0.4;
      }
      // Re-sample elevation at clamped position
      this.y = proj.centerPos.y + this.signedLateral * proj.left.y;
    } else {
      this.y = proj.elevation;
    }

    // Smooth road surface normal for natural pitch & banking visual alignment
    this.roadNormal.set(proj.normal.x, proj.normal.y, proj.normal.z).normalize();
    this.smoothNormal.lerp(this.roadNormal, Math.min(1, dt * 12)).normalize();

    // Update derived telemetry
    this.speedLong = this.vx * nFwdX + this.vz * nFwdZ;
    this.speedLat = this.vx * nLeftX + this.vz * nLeftZ;
    this.speedKmh = Math.abs(this.speedLong) * 3.6;
    if (this.speedKmh > this.maxSpeedReached) this.maxSpeedReached = this.speedKmh;

    this.accelLong = (this.speedLong - prevVLong) / Math.max(0.001, dt);
    this.lateralG = this.speedLong * this.yawRate;

    // Tire slip ratio (drives smoke particles & tire screech sound)
    const latSlip = Math.min(1, Math.max(0, (Math.abs(this.speedLat) - 2.3) / 7.5));
    const brakeSlip = (this.braking && this.speedKmh > 65 && handbrake) ? 0.85 : 0;
    this.slipRatio = Math.max(latSlip, brakeSlip);

    // 6-Speed Automatic Gearbox & realistic RPM tracking
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (this.speedLong < -0.5) {
      this.gear = -1;
      this.rpm = 1600 + Math.min(1, Math.abs(this.speedLong) / 16) * 5200;
    } else {
      let targetGear = 1;
      for (let g = 1; g <= 6; g++) {
        if (this.speedKmh >= GEAR_SPEED_THRESHOLDS_KMH[g - 1]) targetGear = g;
      }
      if (targetGear !== this.gear && this.gear > 0) {
        if (targetGear > this.gear) {
          this.shiftTimer = 0.085;
          this.gearJustShifted = true;
        }
        this.gear = targetGear;
      } else if (this.gear < 1) {
        this.gear = 1;
      }
      const gMin = GEAR_SPEED_THRESHOLDS_KMH[this.gear - 1];
      const gMax = GEAR_SPEED_THRESHOLDS_KMH[this.gear];
      const gearFrac = THREE.MathUtils.clamp((this.speedKmh - gMin) / Math.max(1, gMax - gMin), 0, 1);
      const targetRpm = 1350 + (this.gear === 1 ? gearFrac * 6950 : 2800 + gearFrac * 5500) + (canNitro ? 450 : 0);
      this.rpm += (Math.min(8600, targetRpm) - this.rpm) * Math.min(1, dt * 14);
    }

    // Wrong-way detection
    const dotForward = nFwdX * proj.tangent.x + nFwdZ * proj.tangent.z;
    this.wrongWay = dotForward < -0.42 && this.speedLong > 3.5;

    // Checkpoint & Lap progression
    const s = this.trackS;
    if (!this.crossedStart) {
      // Car started behind start/finish line (s ~ 0.97..0.99); detect crossing 0.0 forward
      if (prevS > 0.85 && s < 0.20) {
        this.crossedStart = true;
        this.lapStartTime = raceTime;
      }
      this.totalProgress = this.crossedStart ? s : (s - 1.0);
    } else {
      if (s > 0.18 && s < 0.38) this.passedCheckpoints.add(1);
      if (s > 0.42 && s < 0.62) this.passedCheckpoints.add(2);
      if (s > 0.68 && s < 0.88) this.passedCheckpoints.add(3);

      // Detect valid forward crossing of Start/Finish line
      if (prevS > 0.85 && s < 0.18 && this.passedCheckpoints.size >= 3) {
        const lapTime = Math.max(1.0, raceTime - this.lapStartTime);
        this.lastLapTime = lapTime;
        if (lapTime < this.bestLapTime) {
          this.bestLapTime = lapTime;
          this.newBestLapJustSet = true;
        }
        this.lapStartTime = raceTime;
        this.passedCheckpoints.clear();
        this.lapJustCompleted = true;

        if (!isFreeDrive && this.lap >= totalLaps && !this.finished) {
          this.finished = true;
          this.finishTime = raceTime;
        } else {
          this.lap += 1;
        }
      }
      this.totalProgress = (this.finished ? totalLaps + s * 0.01 : (this.lap - 1) + s);
    }
  }
}

// Elastic car-to-car collision solver (separates overlapping cars & transfers momentum)
export function resolveCarCollisions(cars) {
  const impacts = [];
  const minDist = 2.45; // effective bounding radius sum for realistic door-to-door racing
  const minDistSq = minDist * minDist;

  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDistSq && d2 > 0.0001) {
        const dist = Math.sqrt(d2);
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = (minDist - dist) * 0.52;

        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        // Relative velocity along collision normal
        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;
        if (velAlongNormal < 0) {
          const restitution = 0.45;
          const jImp = -(1 + restitution) * velAlongNormal * 0.5;
          a.vx -= nx * jImp;
          a.vz -= nz * jImp;
          b.vx += nx * jImp;
          b.vz += nz * jImp;

          const strength = Math.min(1.0, Math.abs(velAlongNormal) / 14.0);
          if (strength > 0.12) {
            impacts.push({
              a,
              b,
              strength,
              pos: new THREE.Vector3((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + 0.55, (a.z + b.z) * 0.5),
            });
          }
        }
      }
    }
  }
  return impacts;
}
