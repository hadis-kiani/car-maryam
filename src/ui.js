// UI Controller: Garage Showroom Overlay, Live Motorsport HUD, 2D Minimap, SVG Tachometer, Touch Controls & Modals

import { I18N, CARS, PAINT_COLORS, RACE_LAPS } from './config.js';

export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class UIController {
  constructor(callbacks) {
    this.cb = callbacks;
    this.lang = 'fa';
    this.selectedCarId = CARS[0].id;
    this.selectedPaintId = CARS[0].defaultPaint;
    this.selectedEnv = 'sunset';
    this.selectedMode = 'race'; // 'race' | 'free'
    this.quality = 'high';
    this.muted = false;
    this.touchEnabled = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

    this.touchState = { left: false, right: false, gas: false, brake: false, drift: false, nitro: false };
    this.toastTimer = 0;
    this.camToastTimer = 0;
    this.lastCountdownText = '';

    this.cacheElements();
    this.bindEvents();
    this.applyLanguage();
    this.renderCarList();
    this.renderPaintSwatches();
    this.updateStatsDisplay();
    this.updateSettingsButtons();
  }

  t(key) {
    return (I18N[this.lang] && I18N[this.lang][key]) || key;
  }

  cacheElements() {
    this.el = {
      garage: document.getElementById('garage-ui'),
      hud: document.getElementById('race-hud'),
      pauseModal: document.getElementById('pause-modal'),
      resultsModal: document.getElementById('results-modal'),
      touchControls: document.getElementById('touch-controls'),
      speedFx: document.getElementById('speed-fx'),

      // Garage elements
      brandTitle: document.getElementById('brand-title'),
      brandSub: document.getElementById('brand-sub'),
      btnLang: document.getElementById('btn-lang'),
      btnGarageMute: document.getElementById('btn-garage-mute'),
      btnQuality: document.getElementById('btn-quality'),
      carList: document.getElementById('car-list'),
      paintRow: document.getElementById('paint-row'),
      statTopVal: document.getElementById('stat-top-val'),
      statTopBar: document.getElementById('stat-top-bar'),
      statAccVal: document.getElementById('stat-acc-val'),
      statAccBar: document.getElementById('stat-acc-bar'),
      statHanVal: document.getElementById('stat-han-val'),
      statHanBar: document.getElementById('stat-han-bar'),
      statBrkVal: document.getElementById('stat-brk-val'),
      statBrkBar: document.getElementById('stat-brk-bar'),
      btnStart: document.getElementById('btn-start-race'),
      envBtns: Array.from(document.querySelectorAll('[data-env]')),
      modeBtns: Array.from(document.querySelectorAll('[data-mode]')),

      // HUD elements
      posCard: document.getElementById('hud-pos-card'),
      hudPos: document.getElementById('hud-pos'),
      hudLap: document.getElementById('hud-lap'),
      hudLapTime: document.getElementById('hud-lap-time'),
      hudBestTime: document.getElementById('hud-best-time'),
      countdownEl: document.getElementById('hud-countdown'),
      toastEl: document.getElementById('hud-toast'),
      wrongWayEl: document.getElementById('hud-wrong-way'),
      driftEl: document.getElementById('hud-drift'),
      camToastEl: document.getElementById('hud-cam-toast'),
      speedNum: document.getElementById('hud-speed'),
      gearPill: document.getElementById('hud-gear'),
      rpmArc: document.getElementById('hud-rpm-arc'),
      nitroFill: document.getElementById('hud-nitro-fill'),
      minimap: document.getElementById('minimap-canvas'),

      btnHudCam: document.getElementById('btn-hud-cam'),
      btnHudReset: document.getElementById('btn-hud-reset'),
      btnHudMute: document.getElementById('btn-hud-mute'),
      btnHudTouch: document.getElementById('btn-hud-touch'),
      btnHudPause: document.getElementById('btn-hud-pause'),

      // Pause modal
      btnResume: document.getElementById('btn-resume'),
      btnRestart: document.getElementById('btn-restart'),
      btnPauseMute: document.getElementById('btn-pause-mute'),
      btnPauseTouch: document.getElementById('btn-pause-touch'),
      btnPauseGarage: document.getElementById('btn-pause-garage'),

      // Results modal
      resSubtitle: document.getElementById('results-subtitle'),
      resPosVal: document.getElementById('res-pos-val'),
      resBestVal: document.getElementById('res-best-val'),
      resTopSpeedVal: document.getElementById('res-topspeed-val'),
      resTableBody: document.getElementById('results-tbody'),
      btnResRestart: document.getElementById('btn-res-restart'),
      btnResGarage: document.getElementById('btn-res-garage'),
    };
    this.minimapCtx = this.el.minimap ? this.el.minimap.getContext('2d') : null;
  }

  bindEvents() {
    this.el.btnLang.addEventListener('click', () => {
      this.lang = this.lang === 'fa' ? 'en' : 'fa';
      this.applyLanguage();
      this.renderCarList();
      this.updateStatsDisplay();
      this.updateSettingsButtons();
    });

    const toggleMute = () => {
      this.muted = !this.muted;
      this.updateSettingsButtons();
      this.cb.onToggleMute(this.muted);
    };
    this.el.btnGarageMute.addEventListener('click', toggleMute);
    this.el.btnHudMute.addEventListener('click', toggleMute);
    this.el.btnPauseMute.addEventListener('click', toggleMute);

    this.el.btnQuality.addEventListener('click', () => {
      this.quality = this.quality === 'high' ? 'med' : 'high';
      this.updateSettingsButtons();
      this.cb.onQualityChange(this.quality);
    });

    this.el.envBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        this.selectedEnv = btn.dataset.env;
        this.el.envBtns.forEach(b => b.classList.toggle('selected', b.dataset.env === this.selectedEnv));
        this.cb.onEnvChange(this.selectedEnv);
      });
    });

    this.el.modeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        this.selectedMode = btn.dataset.mode;
        this.el.modeBtns.forEach(b => b.classList.toggle('selected', b.dataset.mode === this.selectedMode));
        this.el.btnStart.textContent = this.selectedMode === 'free' ? this.t('startFreeDrive') : this.t('startRace');
      });
    });

    this.el.btnStart.addEventListener('click', () => {
      this.cb.onStartGame({
        carId: this.selectedCarId,
        paintId: this.selectedPaintId,
        envId: this.selectedEnv,
        mode: this.selectedMode,
      });
    });

    this.el.btnHudCam.addEventListener('click', () => this.cb.onCycleCamera());
    this.el.btnHudReset.addEventListener('click', () => this.cb.onResetCar());
    this.el.btnHudPause.addEventListener('click', () => this.cb.onPauseToggle());

    const toggleTouch = () => {
      this.touchEnabled = !this.touchEnabled;
      this.updateTouchVisibility();
      this.updateSettingsButtons();
    };
    this.el.btnHudTouch.addEventListener('click', toggleTouch);
    this.el.btnPauseTouch.addEventListener('click', toggleTouch);

    this.el.btnResume.addEventListener('click', () => this.cb.onPauseToggle());
    this.el.btnRestart.addEventListener('click', () => this.cb.onRestart());
    this.el.btnPauseGarage.addEventListener('click', () => this.cb.onBackToGarage());

    this.el.btnResRestart.addEventListener('click', () => this.cb.onRestart());
    this.el.btnResGarage.addEventListener('click', () => this.cb.onBackToGarage());

    // Bind pointer/touch buttons cleanly with multi-pointer support
    const bindHold = (id, field) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      const set = (v) => {
        this.touchState[field] = v;
        btn.classList.toggle('pressed', v);
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture?.(e.pointerId);
        set(true);
      });
      btn.addEventListener('pointerup', (e) => { e.preventDefault(); set(false); });
      btn.addEventListener('pointercancel', () => set(false));
      btn.addEventListener('lostpointercapture', () => set(false));
    };
    bindHold('t-left', 'left');
    bindHold('t-right', 'right');
    bindHold('t-gas', 'gas');
    bindHold('t-brake', 'brake');
    bindHold('t-drift', 'drift');
    bindHold('t-nitro', 'nitro');
  }

  applyLanguage() {
    document.documentElement.dir = this.t('dir');
    document.documentElement.lang = this.lang;

    document.querySelectorAll('[data-i18n]').forEach(node => {
      const key = node.dataset.i18n;
      if (key) node.textContent = this.t(key);
    });

    this.el.btnLang.textContent = this.t('langToggle');
    this.el.btnStart.textContent = this.selectedMode === 'free' ? this.t('startFreeDrive') : this.t('startRace');
  }

  updateSettingsButtons() {
    const muteTxt = this.muted ? this.t('soundOff') : this.t('soundOn');
    this.el.btnGarageMute.textContent = muteTxt;
    this.el.btnPauseMute.textContent = muteTxt;
    this.el.btnHudMute.textContent = this.muted ? '🔇' : '🔊';

    this.el.btnQuality.textContent = `${this.t('graphics')}: ${this.quality === 'high' ? this.t('qualityHigh') : this.t('qualityMed')}`;
    this.el.btnPauseTouch.textContent = this.touchEnabled ? this.t('touchOn') : this.t('touchOff');
  }

  renderCarList() {
    this.el.carList.innerHTML = '';
    for (const car of CARS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'car-card' + (car.id === this.selectedCarId ? ' selected' : '');
      const name = this.lang === 'fa' ? car.nameFa : car.nameEn;
      const tag = this.lang === 'fa' ? car.tagFa : car.tagEn;
      btn.innerHTML = `
        <div>
          <div class="car-card-name">${name}</div>
          <div class="car-card-tag">${tag}</div>
        </div>
        <div class="car-speed-badge tabular">${car.physics.maxSpeedKmh} km/h</div>
      `;
      btn.addEventListener('click', () => {
        this.selectedCarId = car.id;
        this.selectedPaintId = car.defaultPaint;
        this.renderCarList();
        this.renderPaintSwatches();
        this.updateStatsDisplay();
        this.cb.onSelectCar(car.id, this.selectedPaintId);
      });
      this.el.carList.appendChild(btn);
    }
  }

  renderPaintSwatches() {
    this.el.paintRow.innerHTML = '';
    for (const paint of PAINT_COLORS) {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'paint-swatch' + (paint.id === this.selectedPaintId ? ' selected' : '');
      sw.style.background = paint.css;
      sw.title = this.lang === 'fa' ? paint.nameFa : paint.nameEn;
      sw.addEventListener('click', () => {
        this.selectedPaintId = paint.id;
        this.renderPaintSwatches();
        this.cb.onSelectPaint(paint.id);
      });
      this.el.paintRow.appendChild(sw);
    }
  }

  updateStatsDisplay() {
    const car = CARS.find(c => c.id === this.selectedCarId) || CARS[0];
    this.el.statTopVal.textContent = car.stats.topSpeed;
    this.el.statTopBar.style.width = `${car.stats.topSpeed}%`;
    this.el.statAccVal.textContent = car.stats.accel;
    this.el.statAccBar.style.width = `${car.stats.accel}%`;
    this.el.statHanVal.textContent = car.stats.handling;
    this.el.statHanBar.style.width = `${car.stats.handling}%`;
    this.el.statBrkVal.textContent = car.stats.braking;
    this.el.statBrkBar.style.width = `${car.stats.braking}%`;
  }

  setScreen(screen) {
    // screen: 'GARAGE' | 'RACING' | 'PAUSED' | 'FINISHED'
    this.currentScreen = screen;
    this.el.garage.classList.toggle('hidden', screen !== 'GARAGE');
    this.el.hud.classList.toggle('hidden', screen === 'GARAGE');
    this.el.pauseModal.classList.toggle('hidden', screen !== 'PAUSED');
    this.el.resultsModal.classList.toggle('hidden', screen !== 'FINISHED');

    if (screen !== 'RACING') {
      this.el.speedFx.style.opacity = '0';
      // Clear held touch state when pausing/finishing
      Object.keys(this.touchState).forEach(k => (this.touchState[k] = false));
    }
    this.updateTouchVisibility();
  }

  updateTouchVisibility() {
    const show = this.touchEnabled && this.currentScreen === 'RACING';
    this.el.touchControls.classList.toggle('hidden', !show);
  }

  showToast(text, duration = 2.4) {
    this.el.toastEl.textContent = text;
    this.el.toastEl.classList.remove('hidden');
    this.toastTimer = duration;
  }

  showCameraToast(camIndex) {
    const keys = ['camChase', 'camHood', 'camFar'];
    this.el.camToastEl.textContent = this.t(keys[camIndex] || 'camChase');
    this.el.camToastEl.classList.remove('hidden');
    this.camToastTimer = 1.6;
  }

  setCountdown(text, isGo = false) {
    if (!text) {
      this.el.countdownEl.classList.add('hidden');
      this.lastCountdownText = '';
      return;
    }
    if (text !== this.lastCountdownText) {
      this.lastCountdownText = text;
      this.el.countdownEl.textContent = text;
      this.el.countdownEl.classList.toggle('go', isGo);
      this.el.countdownEl.classList.remove('hidden');
      // Retrigger pop animation
      this.el.countdownEl.style.animation = 'none';
      void this.el.countdownEl.offsetWidth;
      this.el.countdownEl.style.animation = '';
    }
  }

  updateHUD(dt, data) {
    const {
      player,
      allRacers,
      playerRank,
      totalRacers,
      raceTime,
      isFreeDrive,
      track,
    } = data;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toastEl.classList.add('hidden');
    }
    if (this.camToastTimer > 0) {
      this.camToastTimer -= dt;
      if (this.camToastTimer <= 0) this.el.camToastEl.classList.add('hidden');
    }

    // Position & Lap
    this.el.posCard.classList.toggle('hidden', isFreeDrive);
    this.el.hudPos.innerHTML = `${playerRank} <small>/ ${totalRacers}</small>`;
    if (isFreeDrive) {
      this.el.hudLap.innerHTML = `${player.lap}`;
    } else {
      const displayLap = Math.min(RACE_LAPS, player.lap);
      this.el.hudLap.innerHTML = `${displayLap} <small>/ ${RACE_LAPS}</small>`;
    }

    // Lap timers
    const currentLapSec = player.crossedStart ? Math.max(0, raceTime - player.lapStartTime) : 0;
    this.el.hudLapTime.textContent = formatTime(currentLapSec);
    this.el.hudBestTime.textContent = formatTime(player.bestLapTime);

    // Alerts
    this.el.wrongWayEl.classList.toggle('hidden', !player.wrongWay);
    this.el.driftEl.classList.toggle('hidden', !(player.drifting && player.driftTime > 0.35));

    // Speedometer & RPM Arc
    const kmh = Math.round(player.speedKmh);
    this.el.speedNum.textContent = String(kmh);
    this.el.gearPill.textContent = player.gear < 0 ? 'R' : String(player.gear);

    // SVG Arc: full arc length is 264 (r=70, ~216deg sweep)
    const rpmFrac = Math.max(0.04, Math.min(1, (player.rpm - 1000) / 7600));
    const arcLen = 264;
    this.el.rpmArc.style.strokeDashoffset = String(arcLen * (1 - rpmFrac));
    if (rpmFrac > 0.86) {
      this.el.rpmArc.setAttribute('stroke', '#ef4444');
    } else if (rpmFrac > 0.65) {
      this.el.rpmArc.setAttribute('stroke', '#f59e0b');
    } else {
      this.el.rpmArc.setAttribute('stroke', '#38bdf8');
    }

    // Nitro bar
    this.el.nitroFill.style.width = `${Math.round(player.nitro)}%`;

    // High-speed / Nitro peripheral speed vignette
    const speedIntensity = Math.max(
      player.nitroActive ? 0.85 : 0,
      Math.max(0, (player.speedKmh - 210) / 140) * 0.75
    );
    this.el.speedFx.style.opacity = String(Math.min(1, speedIntensity));

    // 2D Live Minimap
    this.drawMinimap(track, allRacers, player);
  }

  drawMinimap(track, allRacers, player) {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const canvas = this.el.minimap;
    const w = canvas.width;
    const h = canvas.height;
    const pad = 12;

    ctx.clearRect(0, 0, w, h);

    // Track road ribbon outline
    const path = track.minimapPath;
    if (path.length > 2) {
      ctx.beginPath();
      for (let i = 0; i < path.length; i++) {
        const px = pad + path[i].u * (w - pad * 2);
        const py = pad + path[i].v * (h - pad * 2);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.stroke();

      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.stroke();

      // Start/Finish marker dot
      const s0 = path[0];
      const sx = pad + s0.u * (w - pad * 2);
      const sy = pad + s0.v * (h - pad * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(sx - 4, sy - 2.5, 8, 5);
    }

    // Draw AI racers
    for (const r of allRacers) {
      if (r.isPlayer) continue;
      const mp = track.worldToMinimap(r.phys.x, r.phys.z);
      const x = pad + mp.u * (w - pad * 2);
      const y = pad + mp.v * (h - pad * 2);
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = r.minimapColor || '#f97316';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();
    }

    // Draw Player glowing marker on top
    const pp = track.worldToMinimap(player.x, player.z);
    const px = pad + pp.u * (w - pad * 2);
    const py = pad + pp.v * (h - pad * 2);
    ctx.beginPath();
    ctx.arc(px, py, 6.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  showResults(standings, playerRacer) {
    const rank = standings.findIndex(s => s.isPlayer) + 1;
    const subKey = rank === 1 ? 'podium1' : rank === 2 ? 'podium2' : rank === 3 ? 'podium3' : 'podiumOther';
    this.el.resSubtitle.textContent = this.t(subKey);
    this.el.resPosVal.textContent = `#${rank}`;
    this.el.resBestVal.textContent = formatTime(playerRacer.phys.bestLapTime);
    this.el.resTopSpeedVal.textContent = `${Math.round(playerRacer.phys.maxSpeedReached)} km/h`;

    this.el.resTableBody.innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];
    standings.forEach((r, idx) => {
      const tr = document.createElement('tr');
      if (r.isPlayer) tr.className = 'is-player';
      const driverName = r.isPlayer
        ? this.t('youLabel')
        : (this.lang === 'fa' ? r.driver.nameFa : r.driver.nameEn);
      const carName = this.lang === 'fa' ? r.carSpec.nameFa : r.carSpec.nameEn;
      const timeStr = r.phys.finished ? formatTime(r.phys.finishTime) : formatTime(r.estimatedTime);
      tr.innerHTML = `
        <td class="tabular">${medals[idx] || (idx + 1)}</td>
        <td>${driverName}</td>
        <td>${carName}</td>
        <td class="tabular">${timeStr}</td>
      `;
      this.el.resTableBody.appendChild(tr);
    });
    this.setScreen('FINISHED');
  }
}
