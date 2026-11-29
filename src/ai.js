// Competitive, natural-feeling AI driver controller with corner lookahead, overtaking & fair pace balancing

import * as THREE from 'three';
import { ROAD_HALF_WIDTH, TRACK_SAMPLES } from './track.js';

export class AIController {
  constructor(driverProfile, track) {
    this.profile = driverProfile;
    this.track = track;
    this.currentLane = driverProfile.preferredLane;
    this.laneTimer = 1.5 + Math.random() * 2.5;
    this.stuckTimer = 0;
  }

  computeInput(dt, car, allCars, playerCar) {
    const samples = this.track.samples;
    const totalLen = this.track.totalLength;
    const speed = Math.max(0, car.speedLong);

    // Periodically vary racing line subtly & react to cars directly ahead
    this.laneTimer -= dt;
    let desiredLane = this.profile.preferredLane;

    // Look for any car directly ahead within 24m and shift to an overtaking lane!
    for (const other of allCars) {
      if (other === car) continue;
      let ds = other.trackS - car.trackS;
      if (ds < -0.5) ds += 1;
      if (ds > 0.5) ds -= 1;
      const distAhead = ds * totalLen;
      if (distAhead > 2.5 && distAhead < 26.0) {
        const latGap = Math.abs(other.signedLateral - this.currentLane);
        if (latGap < 3.4) {
          // Pick wider open side of the track to pass cleanly
          desiredLane = other.signedLateral > 0 ? -4.2 : 4.2;
          break;
        }
      }
    }

    // Subtle apex hugging on bends when clear
    const aheadIdxApex = (car.trackIndex + 12) % TRACK_SAMPLES;
    const apexKappa = samples[aheadIdxApex].curvature;
    if (Math.abs(apexKappa) > 0.0055 && desiredLane === this.profile.preferredLane) {
      desiredLane = Math.sign(apexKappa) * 4.4;
    }

    desiredLane = THREE.MathUtils.clamp(desiredLane, -(ROAD_HALF_WIDTH - 2.6), ROAD_HALF_WIDTH - 2.6);
    this.currentLane += (desiredLane - this.currentLane) * Math.min(1, dt * 2.2);

    // Pure-pursuit lookahead target on spline
    const lookMeters = THREE.MathUtils.clamp(16 + speed * 0.42, 16, 46);
    const targetS = (car.trackS + lookMeters / totalLen) % 1;
    const targetPose = this.track.getPoseAt(targetS, this.currentLane);

    const dx = targetPose.pos.x - car.x;
    const dz = targetPose.pos.z - car.z;
    const desiredYaw = Math.atan2(dx, dz);

    // Shortest signed angular error in [-PI, PI]
    let yawErr = desiredYaw - car.yaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;

    const steer = THREE.MathUtils.clamp(yawErr * 2.15, -1, 1);

    // Scan upcoming track curvature 25m..105m ahead to predict ideal corner speed
    let maxKappa = 0;
    for (let step = 6; step <= 34; step += 3) {
      const k = Math.abs(samples[(car.trackIndex + step) % TRACK_SAMPLES].curvature);
      if (k > maxKappa) maxKappa = k;
    }

    // Fair pace balancing relative to player so races remain intense & competitive
    let paceMult = this.profile.skill;
    if (playerCar && !playerCar.finished) {
      const gapMeters = (car.totalProgress - playerCar.totalProgress) * totalLen;
      if (gapMeters > 75) {
        // Gently ease off when far ahead so player can catch back up with good driving
        paceMult *= Math.max(0.84, 1.0 - (gapMeters - 75) * 0.0008);
      } else if (gapMeters < -70) {
        // Modest catch-up boost when far behind
        paceMult *= Math.min(1.06, 1.0 + (-gapMeters - 70) * 0.00045);
      }
    }

    const maxCarSpeedMs = (car.phys.maxSpeedKmh / 3.6) * paceMult;
    let targetSpeedMs = maxCarSpeedMs;
    if (maxKappa > 0.0022) {
      // Cornering physics limit: v = sqrt(a_lat / kappa)
      const cornerSpeed = Math.sqrt(18.5 / maxKappa) * paceMult;
      targetSpeedMs = Math.min(maxCarSpeedMs, Math.max(24, cornerSpeed));
    }

    // Reduce speed slightly when yaw error is large
    if (Math.abs(yawErr) > 0.45) {
      targetSpeedMs = Math.min(targetSpeedMs, 30);
    }

    let throttle = 1.0;
    let brake = 0.0;
    let nitro = false;

    if (speed > targetSpeedMs + 3.5) {
      throttle = 0.0;
      brake = THREE.MathUtils.clamp((speed - targetSpeedMs) / 22.0, 0.25, 1.0);
    } else if (speed > targetSpeedMs) {
      throttle = 0.35;
    } else {
      throttle = THREE.MathUtils.clamp((targetSpeedMs - speed) / 10.0 + 0.45, 0.45, 1.0);
      // Use nitro strategically on long straights!
      if (maxKappa < 0.0025 && Math.abs(yawErr) < 0.14 && speed > 36 && car.nitro > 55 && Math.random() < 0.04) {
        nitro = true;
      }
    }

    // Auto-recover if stuck
    if (speed < 2.2) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 3.0) {
        car.resetToRoad();
        this.stuckTimer = 0;
      }
    } else {
      this.stuckTimer = 0;
    }

    return {
      throttle,
      brake,
      steer,
      handbrake: false,
      nitro,
    };
  }
}
