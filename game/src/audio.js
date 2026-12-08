// WebAudio sounds only — no audio files, no network. Everything is guarded:
// if the browser blocks audio (no user gesture yet) every call is a no-op.
export class AudioSys {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.ambGain = null;
  }

  // Call from the first user gesture (Enter / click to start).
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.35;
      this.master.connect(this.ctx.destination);
      this._startAmbience();
    } catch {
      this.ctx = null;
    }
  }

  // Crowd ambience: a looped, low-passed noise bed that runs under the
  // whole match. Its level is driven by the game (setAmbience): quiet at
  // kick-off, swelling when the ball gets near a goal or after a goal.
  _startAmbience() {
    try {
      const len = Math.floor(this.ctx.sampleRate * 2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        // Brown-ish noise: integrate white noise so it rumbles, not hisses.
        last = (last + (Math.random() * 2 - 1) * 0.02) * 0.985;
        data[i] = last * 3.5;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 320;
      const g = this.ctx.createGain();
      g.gain.value = 0.0;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      this.ambGain = g;
    } catch { /* ambience is decoration, never fatal */ }
  }

  // Target ambience level (0..~0.2). Smooths toward it so swells are gradual.
  setAmbience(level) {
    if (!this.ctx || !this.ambGain) return;
    try {
      this.ambGain.gain.setTargetAtTime(
        Math.max(0, Math.min(0.2, level)), this.ctx.currentTime, 0.4);
    } catch { /* ignore */ }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) {
      try { this.master.gain.value = this.muted ? 0 : 0.35; } catch { /* ignore */ }
    }
    return this.muted;
  }

  _tone(freq, dur, type, vol, when = 0, slideTo = null) {
    if (!this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g).connect(this.master);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    } catch { /* audio is decoration, never fatal */ }
  }

  _noise(dur, vol, filterFreq, when = 0) {
    if (!this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = filterFreq;
      f.Q.value = 0.8;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(f).connect(g).connect(this.master);
      src.start(t0);
    } catch { /* audio is decoration, never fatal */ }
  }

  // A short low thump when a foot meets the ball; louder for harder shots.
  thump(power = 0.5) {
    this._tone(110, 0.12, 'sine', 0.5 + 0.5 * power, 0, 55);
    this._noise(0.08, 0.25 + 0.35 * power, 300);
  }

  // A soft tick when the ball is passed or bounces off a post.
  tick() {
    this._tone(520, 0.06, 'triangle', 0.25);
  }

  // Two-blast whistle for kick-off, three for full time, one long for a goal.
  whistle(kind) {
    const blast = (start, dur) => {
      // A pea whistle: a high square wave wobbling around 2.2 kHz.
      if (!this.ctx) return;
      try {
        const t0 = this.ctx.currentTime + start;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const lfo = this.ctx.createOscillator();
        const lg = this.ctx.createGain();
        o.type = 'square';
        o.frequency.value = 2250;
        lfo.type = 'sine';
        lfo.frequency.value = 32;
        lg.gain.value = 180;
        lfo.connect(lg).connect(o.frequency);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.22, t0 + 0.03);
        g.gain.setValueAtTime(0.22, t0 + dur - 0.05);
        g.gain.linearRampToValueAtTime(0, t0 + dur);
        o.connect(g).connect(this.master);
        o.start(t0);
        lfo.start(t0);
        o.stop(t0 + dur + 0.02);
        lfo.stop(t0 + dur + 0.02);
      } catch { /* ignore */ }
    };
    if (kind === 'goal') blast(0, 0.9);
    else if (kind === 'full') { blast(0, 0.35); blast(0.45, 0.35); blast(0.9, 0.8); }
    else { blast(0, 0.4); blast(0.55, 0.4); }
  }

  // Crowd swell after a goal: filtered noise rising then falling.
  cheer() {
    this._noise(1.6, 0.5, 900);
    this._noise(1.2, 0.3, 1400, 0.15);
  }
}
