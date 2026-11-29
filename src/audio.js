// Pure Web Audio API Procedural Motorsport Sound Engine (Engine Growl, Turbo Whine, Tire Screech, Nitro & SFX)

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.initialized = false;
    this.muted = false;
    this.running = false;
    this.profile = { baseFreq: 55, maxFreq: 245, harmonic: 2.0, grit: 0.55, turboWhine: 0.2 };
  }

  init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      const ctx = this.ctx;

      // Master gain
      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.42;
      this.masterGain.connect(ctx.destination);

      // Engine sub-mix
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0.0;

      // Warm waveshaper for realistic exhaust harmonic growl
      this.shaper = ctx.createWaveShaper();
      const curve = new Float32Array(512);
      for (let i = 0; i < 512; i++) {
        const x = (i * 2) / 512 - 1;
        curve[i] = Math.tanh(x * 2.4);
      }
      this.shaper.curve = curve;

      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 320;
      this.engineFilter.Q.value = 2.6;

      this.osc1 = ctx.createOscillator();
      this.osc1.type = 'sawtooth';
      this.osc1.frequency.value = 55;

      this.osc2 = ctx.createOscillator();
      this.osc2.type = 'triangle';
      this.osc2.frequency.value = 110;

      this.subOsc = ctx.createOscillator();
      this.subOsc.type = 'sine';
      this.subOsc.frequency.value = 27.5;

      this.turboOsc = ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 600;
      this.turboGain = ctx.createGain();
      this.turboGain.gain.value = 0.0;

      this.osc1.connect(this.shaper);
      this.osc2.connect(this.shaper);
      this.subOsc.connect(this.engineFilter);
      this.shaper.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);

      this.turboOsc.connect(this.turboGain);
      this.turboGain.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.osc1.start();
      this.osc2.start();
      this.subOsc.start();
      this.turboOsc.start();

      // Shared white noise buffer for tire screech & nitro roar
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Tire screech chain
      this.screechSrc = ctx.createBufferSource();
      this.screechSrc.buffer = noiseBuf;
      this.screechSrc.loop = true;
      this.screechFilter = ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1450;
      this.screechFilter.Q.value = 5.5;
      this.screechGain = ctx.createGain();
      this.screechGain.gain.value = 0.0;
      this.screechSrc.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      this.screechSrc.start();

      // Nitro jet chain
      this.nitroSrc = ctx.createBufferSource();
      this.nitroSrc.buffer = noiseBuf;
      this.nitroSrc.loop = true;
      this.nitroFilter = ctx.createBiquadFilter();
      this.nitroFilter.type = 'bandpass';
      this.nitroFilter.frequency.value = 520;
      this.nitroFilter.Q.value = 1.1;
      this.nitroGain = ctx.createGain();
      this.nitroGain.gain.value = 0.0;
      this.nitroSrc.connect(this.nitroFilter);
      this.nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.masterGain);
      this.nitroSrc.start();

      this.initialized = true;
    } catch {
      this.initialized = false;
    }
  }

  setProfile(soundProfile) {
    if (soundProfile) this.profile = soundProfile;
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.initialized && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  setActive(active) {
    this.running = !!active;
    if (!this.initialized) return;
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.screechGain.gain.setTargetAtTime(0.0, now, 0.05);
      this.nitroGain.gain.setTargetAtTime(0.0, now, 0.05);
    }
  }

  update(rpm, throttle, slipRatio, nitroActive) {
    if (!this.initialized || !this.running || this.muted) return;
    if (this.ctx.state === 'suspended') return;

    const now = this.ctx.currentTime;
    const rpmNorm = Math.max(0, Math.min(1, (rpm - 1100) / 7500));
    const freq = this.profile.baseFreq + rpmNorm * (this.profile.maxFreq - this.profile.baseFreq);

    this.osc1.frequency.setTargetAtTime(freq, now, 0.03);
    this.osc2.frequency.setTargetAtTime(freq * this.profile.harmonic, now, 0.03);
    this.subOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.03);

    const filterCutoff = 260 + rpmNorm * 1450 + throttle * 650 + (nitroActive ? 550 : 0);
    this.engineFilter.frequency.setTargetAtTime(filterCutoff, now, 0.04);

    const engVol = 0.16 + throttle * 0.15 + rpmNorm * 0.12;
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.04);

    // Subtle turbocharger spool whine
    const turboFreq = 750 + rpmNorm * 1950;
    this.turboOsc.frequency.setTargetAtTime(turboFreq, now, 0.05);
    this.turboGain.gain.setTargetAtTime(
      this.profile.turboWhine * Math.max(0, rpmNorm - 0.3) * (0.2 + throttle * 0.25) * 0.14,
      now,
      0.06
    );

    // Tire screech
    this.screechFilter.frequency.setTargetAtTime(1250 + slipRatio * 680, now, 0.04);
    this.screechGain.gain.setTargetAtTime(slipRatio * 0.18, now, 0.04);

    // Nitro roar
    this.nitroGain.gain.setTargetAtTime(nitroActive ? 0.26 : 0.0, now, 0.05);
    this.nitroFilter.frequency.setTargetAtTime(nitroActive ? 680 + rpmNorm * 400 : 400, now, 0.06);
  }

  playBeep(freq = 440, duration = 0.14, gainLevel = 0.22, type = 'sine') {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(gainLevel, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playCountdown(isGo = false) {
    if (isGo) {
      this.playBeep(880, 0.38, 0.28, 'triangle');
      this.playBeep(1320, 0.35, 0.18, 'sine');
    } else {
      this.playBeep(440, 0.16, 0.22, 'triangle');
    }
  }

  playGearShift() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.075);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playCollision(strength = 0.5) {
    if (!this.initialized || this.muted || strength < 0.1) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115 + strength * 40, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    g.gain.setValueAtTime(Math.min(0.45, strength * 0.42), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playLapChime(isFinish = false) {
    if (!this.initialized || this.muted) return;
    const notes = isFinish ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playBeep(n, isFinish ? 0.32 : 0.18, 0.22, 'triangle'), idx * 95);
    });
  }
}
