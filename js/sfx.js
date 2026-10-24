// sfx.js — Tiếng blip WebAudio ngắn: nhặt đồ / lắp ráp / finale (tách từ main.js).
// Độc lập với nhạc nền BGM (audio.js). Cờ `enabled` chính là soundOn trong
// save + pause menu: tắt thì im lặng hoàn toàn.
export class Sfx {
  constructor() {
    this.ctx = null; // AudioContext tạo lười ở tiếng đầu tiên
    this.enabled = true;
  }

  setEnabled(on) {
    this.enabled = !!on;
  }

  blip(freq = 660, dur = 0.12, type = 'sine', delay = 0) {
    if (!this.enabled) return;
    try {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    } catch (e) { /* khong co audio cung khong sao */ }
  }

  collect() { this.blip(620, 0.1, 'sine'); this.blip(930, 0.14, 'sine', 0.07); }
  build() { this.blip(392, 0.12, 'triangle'); this.blip(523, 0.12, 'triangle', 0.09); this.blip(659, 0.2, 'triangle', 0.18); }
  finale() { this.blip(523, 0.3, 'sine'); this.blip(659, 0.3, 'sine', 0.15); this.blip(784, 0.5, 'sine', 0.3); }
}
