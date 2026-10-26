// sfx.js — Tieng hieu ung cho Thung Lung Tu Che (V4, pha 2c).
// Phase 2c: 11 file SFX goc (Music Engine, Tony duyet cung BGM) thay blip
// WebAudio o cac hook chinh — GIU NGUYEN ten ham (pha 2b da noi hook san).
// Gain theo AUDIO-REPORT.md: file SFX chuan hoa -18 LUFS nhu BGM nen
// KHONG phat o volume 1.0 (se at nhac): journal ~0.5, footstep ~0.3,
// con lai ~0.6-0.7 trong khi BGM o 0.35.
// Cac hook KHONG co file duyet (phanh, de, ngam, ambient dem/lua) giu
// blip cu — khong tu che them file ngoai pham vi.
// Ton trong co `enabled` (soundOn): tat la im toan bo, ke ca loop xe.

const SFX_DIR = './audio/';
const SFX_FILE = {
  pickup: 'sfx-pickup.mp3', treasure: 'sfx-treasure.mp3', build: 'sfx-build.mp3',
  engineStart: 'sfx-engine-start.mp3', carDrive: 'sfx-car-drive.mp3',
  uiClick: 'sfx-ui-click.mp3', uiBack: 'sfx-ui-back.mp3', journal: 'sfx-journal.mp3',
  finale: 'sfx-finale.mp3', footstep: 'sfx-footstep.mp3', denied: 'sfx-denied.mp3',
};
// Gain tuyet doi tren Audio element (xem ghi chu dau file).
const SFX_GAIN = {
  pickup: 0.7, treasure: 0.7, build: 0.7, engineStart: 0.7, carDrive: 0.6,
  uiClick: 0.7, uiBack: 0.7, journal: 0.5, finale: 0.7, footstep: 0.3, denied: 0.7,
};

export class Sfx {
  constructor() {
    this.ctx = null; // AudioContext cho blip du phong (phanh/ambient)
    this.enabled = true;
    this._driveEl = null; // element loop tieng xe chay
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!on) this.engineStop();
  }

  // Phat 1 file MP3 ngan (moi lan phat 1 element moi — file ngan, khong
  // can pool; loi tai thi im lang, game van chay).
  _play(key) {
    if (!this.enabled) return;
    try {
      const el = new Audio(SFX_DIR + SFX_FILE[key]);
      el.volume = SFX_GAIN[key];
      const p = el.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* khong co audio cung khong sao */ }
  }

  // Blip WebAudio du phong — chi cho hook khong co file duyet.
  // peak: đỉnh gain (mặc định 0.16 như cũ; tiếng đi bộ chạm tường dùng
  // peak thấp hơn để giữ chất chill, không thành còi báo động).
  blip(freq = 660, dur = 0.12, type = 'sine', delay = 0, peak = 0.16) {
    if (!this.enabled) return;
    try {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    } catch (e) { /* khong co audio cung khong sao */ }
  }

  // ---- Hook chinh (MP3) — tach treasure khoi pickup (AUDIO-REPORT §3.3):
  // nhặt vat lieu -> pickup, tim kho bau khu -> treasure (khac nhau). ----
  collect() { this._play('pickup'); }
  pickup(_type) { this._play('pickup'); } // 1 file pickup chung cho 4 loai
  treasure() { this._play('treasure'); }
  build() { this._play('build'); }
  finale() { this._play('finale'); }
  gate_chime() { this._play('finale'); } // cung file finale; main chi goi 1 trong 2
  car_start() { this._play('engineStart'); }
  footstep() { this._play('footstep'); } // main throttle theo buoc chan
  ui_click() { this._play('uiClick'); }
  ui_back() { this._play('uiBack'); }
  journal() { this._play('journal'); }
  denied() { this._play('denied'); } // Phase 2c: thao tac bi tu choi (balo day)
  gift() { this._play('treasure'); } // tang qua: harp arp hop khong khi tang

  // ---- Hook khong co file duyet: giu blip cu ----
  brake() { this.blip(300, 0.18, 'sawtooth'); }
  // PHYSICS: tieng "cup" nhe khi cham tuong (blip tram, ngan — khong co
  // file duyet rieng, theo dung tien le hook khong file o sfx.js).
  thud() { this.blip(120, 0.12, 'sine'); }
  // STAGE-2 m4: tiếng chạm tường khi ĐI BỘ — trầm hơn + nhỏ hơn thud
  // của xe (90Hz, 0.09s, peak 0.08), chỉ là gợi ý nhẹ, không báo động.
  softThud() { this.blip(90, 0.09, 'sine', 0, 0.08); }
  lantern() { this.blip(980, 0.2, 'sine'); this.blip(1470, 0.3, 'sine', 0.12); }
  viewpoint() { this.blip(587, 0.2, 'sine'); this.blip(880, 0.3, 'sine', 0.15); }
  cricket() { this.blip(4200, 0.05, 'sine'); }
  campfire() { this.blip(220 + Math.random() * 180, 0.06, 'sawtooth'); }

  // Vong tieng may: file car-drive loop kin 4s (da kiem tra diem noi).
  // main goi engineStart() khi len xe, engineSetSpeed(|v|) moi tick,
  // engineStop() khi xuong xe. Ton trong co enabled (tat tieng → dung).
  engineStart() {
    if (!this.enabled) return;
    try {
      if (!this._driveEl) {
        this._driveEl = new Audio(SFX_DIR + SFX_FILE.carDrive);
        this._driveEl.loop = true;
        this._driveEl.volume = SFX_GAIN.carDrive;
      }
      if (this._driveEl.paused) {
        const p = this._driveEl.play();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) { /* noop */ }
  }
  engineSetSpeed(v) {
    if (!this._driveEl || !this.enabled) return;
    try { this._driveEl.playbackRate = 0.95 + Math.min(0.25, Math.abs(v) / 12 * 0.25); } catch (e) { /* noop */ }
  }
  engineStop() {
    if (!this._driveEl) return;
    try { this._driveEl.pause(); this._driveEl.currentTime = 0; } catch (e) { /* noop */ }
  }
}
