// audio.js — Nhac nen BGM chill loop cho Thung Lung Tu Che (V2C).
// File nhac do agent rieng sang tac va giao tai audio/bgm-chill.mp3.
// Module nay chi lo phat/dung + am luong + ton trong co soundOn:
// - Chi tao Audio SAU tuong tac dau tien cua nguoi choi (luat autoplay).
// - loop = true, volume thap 0.35.
// - Thieu file / loi tai: im lang tat nhac (try/catch + su kien error),
//   game van chay binh thuong, blip van doc lap.

const BGM_SRC = './audio/bgm-chill.mp3';
const BGM_VOLUME = 0.35;

export class BgmPlayer {
  constructor() {
    this.el = null;       // HTMLAudioElement, tao luoi khi start()
    this.enabled = true;  // khop co soundOn (save / pause menu)
    this.started = false; // da qua tuong tac dau tien chua
    this.failed = false;  // file thieu/loi -> khong thu lai lien tuc
  }

  // Goi tu tuong tac dau tien (Choi tiep / Choi moi / phim dau tien)
  start() {
    this.started = true;
    if (!this.enabled || this.failed) return;
    if (!this.el) {
      try {
        this.el = new Audio(BGM_SRC);
        this.el.loop = true;
        this.el.volume = BGM_VOLUME;
        this.el.preload = 'auto';
        this.el.addEventListener('error', () => {
          // Thieu file nhac: tat im lang, khong lam phien nguoi choi
          this.failed = true;
          this.el = null;
        });
      } catch (e) {
        this.failed = true;
        return;
      }
    }
    const p = this.el.play();
    if (p && p.catch) p.catch(() => { /* chua du dieu kien phat: se thu lai o tuong tac sau */ });
  }

  // Dong bo voi co soundOn: tat = pause nhac, bat = phat tiep (neu da start)
  setEnabled(on) {
    this.enabled = !!on;
    if (!this.el) return;
    if (this.enabled) {
      if (this.started && !this.failed) {
        const p = this.el.play();
        if (p && p.catch) p.catch(() => {});
      }
    } else {
      this.el.pause();
    }
  }

  state() {
    const el = this.el;
    // 'audible' tinh chat: chi true khi media da tai duoc du lieu va dang phat.
    // (!paused mot minh se lat ngay sau lenh play() ke ca khi file 404 —
    // khong dung no lam bang chung nhac dang phat.)
    const audible = !!(el && !el.paused && !el.error && el.readyState >= 2);
    if (el && el.error && !this.failed) this.failed = true;
    return {
      hasElement: !!el,
      playing: !!(el && !el.paused),
      audible,
      errorCode: el && el.error ? el.error.code : null,
      readyState: el ? el.readyState : 0,
      networkState: el ? el.networkState : 0,
      enabled: this.enabled,
      started: this.started,
      failed: this.failed,
      src: BGM_SRC,
      volume: el ? el.volume : BGM_VOLUME,
      loop: el ? el.loop : true,
    };
  }
}
