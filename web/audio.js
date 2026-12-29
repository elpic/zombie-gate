// Tiny procedural sound bank — no assets, all synthesized with WebAudio.
export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.noiseBuf = null;
    this.last = {};
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.32;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      this.ambience();
    } catch (e) { this.ctx = null; }
  }
  setEnabled(v) {
    this.enabled = v;
    if (this.master) this.master.gain.value = v ? 0.32 : 0.0;
  }
  _ok(name, minGap = 0.035) {
    if (!this.ctx || !this.enabled) return false;
    const t = this.ctx.currentTime;
    if (this.last[name] !== undefined && t - this.last[name] < minGap) return false;
    this.last[name] = t;
    return true;
  }
  tone(freq, dur, type = 'sine', vol = 0.35, slideTo = null, delay = 0) {
    const c = this.ctx, t0 = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  noise(dur, filterType = 'lowpass', freq = 600, vol = 0.4, freqEnd = null, q = 0.8, delay = 0) {
    const c = this.ctx, t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, t0);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
  }
  ambience() {
    // low dark drone + wind
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'sine'; o.frequency.value = 48;
    const g = c.createGain(); g.gain.value = 0.028;
    o.connect(g); g.connect(this.master); o.start();
    const o2 = c.createOscillator();
    o2.type = 'triangle'; o2.frequency.value = 72.5;
    const g2 = c.createGain(); g2.gain.value = 0.012;
    o2.connect(g2); g2.connect(this.master); o2.start();
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 320; f.Q.value = 0.5;
    const wg = c.createGain(); wg.gain.value = 0.022;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07;
    const lg = c.createGain(); lg.gain.value = 0.012;
    lfo.connect(lg); lg.connect(wg.gain); lfo.start();
    src.connect(f); f.connect(wg); wg.connect(this.master); src.start();
  }
  play(name, arg = 0) {
    if (!this._ok(name)) return;
    switch (name) {
      case 'arrow':
        this.noise(0.09, 'highpass', 1700, 0.16, 900, 0.7);
        this.tone(740, 0.07, 'triangle', 0.12, 320);
        break;
      case 'cannon':
        this.noise(0.32, 'lowpass', 520, 0.55, 90);
        this.tone(95, 0.3, 'sine', 0.5, 38);
        break;
      case 'frost':
        this.tone(1180, 0.16, 'sine', 0.16, 1900);
        this.tone(1760, 0.22, 'sine', 0.09, 2500, 0.03);
        this.noise(0.12, 'highpass', 2600, 0.08, 5000);
        break;
      case 'tesla':
        this.noise(0.16, 'bandpass', 2400, 0.28, 900, 1.5);
        this.tone(120, 0.18, 'sawtooth', 0.16, 60);
        break;
      case 'explosion':
        this.noise(0.55, 'lowpass', 760, 0.65, 60);
        this.tone(72, 0.5, 'sine', 0.55, 28);
        this.noise(0.25, 'highpass', 1800, 0.12, 600);
        break;
      case 'hit':
        this.noise(0.06, 'bandpass', 900, 0.12, 500, 1.2);
        break;
      case 'whack':
        this.noise(0.08, 'bandpass', 720, 0.16, 340, 1.1);
        this.tone(150 + Math.random() * 50, 0.09, 'triangle', 0.12, 70);
        break;
      case 'thud':
        this.noise(0.09, 'lowpass', 520, 0.2, 180);
        this.tone(110 + Math.random() * 40, 0.1, 'triangle', 0.14, 62);
        break;
      case 'stoneHit':
        this.noise(0.07, 'bandpass', 1500, 0.13, 700, 1.6);
        this.tone(180 + Math.random() * 60, 0.06, 'square', 0.05, 120);
        break;
      case 'crash':
        this.noise(0.6, 'lowpass', 820, 0.6, 70);
        this.tone(70, 0.5, 'sine', 0.45, 30);
        this.noise(0.3, 'bandpass', 1300, 0.2, 350, 1.2);
        this.tone(150, 0.22, 'triangle', 0.14, 55, 0.05);
        break;
      case 'scream':
        this.tone(640 + Math.random() * 220, 0.24, 'sawtooth', 0.05, 1150 + Math.random() * 260);
        this.noise(0.18, 'bandpass', 1600, 0.055, 2700, 2.2);
        break;
      case 'die':
        this.noise(0.22, 'lowpass', 420, 0.2, 130);
        this.tone(150 + Math.random() * 60, 0.2, 'sawtooth', 0.06, 60);
        break;
      case 'splat':
        this.noise(0.3, 'lowpass', 360, 0.3, 80);
        this.tone(110, 0.22, 'triangle', 0.16, 42);
        break;
      case 'gate':
        this.noise(0.4, 'lowpass', 260, 0.55, 55);
        this.tone(62, 0.45, 'sine', 0.5, 30);
        this.noise(0.14, 'bandpass', 1200, 0.14, 400);
        break;
      case 'build':
        this.tone(392, 0.14, 'triangle', 0.18, 392);
        this.tone(523, 0.18, 'triangle', 0.16, 523, 0.07);
        this.noise(0.25, 'lowpass', 500, 0.18, 120);
        break;
      case 'upgrade':
        this.tone(523, 0.12, 'triangle', 0.16);
        this.tone(659, 0.12, 'triangle', 0.16, null, 0.07);
        this.tone(784, 0.2, 'triangle', 0.18, null, 0.14);
        break;
      case 'sell':
        this.tone(988, 0.08, 'square', 0.07);
        this.tone(1318, 0.13, 'triangle', 0.1, null, 0.05);
        break;
      case 'wave':
        this.tone(98, 0.9, 'sawtooth', 0.16, 92);
        this.tone(147, 0.9, 'sawtooth', 0.11, 138, 0.05);
        this.noise(0.9, 'lowpass', 280, 0.16, 100);
        break;
      case 'clear':
        this.tone(392, 0.2, 'triangle', 0.14);
        this.tone(494, 0.2, 'triangle', 0.13, null, 0.1);
        this.tone(587, 0.35, 'triangle', 0.14, null, 0.2);
        break;
      case 'boss':
        this.tone(58, 1.4, 'sawtooth', 0.35, 40);
        this.tone(87, 1.3, 'sawtooth', 0.22, 62, 0.1);
        this.noise(1.3, 'lowpass', 240, 0.32, 60);
        break;
      case 'thunder':
        this.noise(1.6, 'lowpass', 200, 0.16, 50);
        break;
      case 'victory':
        [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.16, null, i * 0.13));
        break;
      case 'defeat':
        [220, 185, 147, 110].forEach((f, i) => this.tone(f, 0.6, 'sawtooth', 0.12, f * 0.9, i * 0.18));
        break;
      case 'click':
        this.tone(620, 0.05, 'triangle', 0.08);
        break;
      case 'error':
        this.tone(180, 0.14, 'square', 0.09, 120);
        break;
      case 'clink':
        this.tone(1568, 0.07, 'sine', 0.04);
        break;
    }
  }
}
