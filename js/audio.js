// audio.js — Nhac nen BGM loop cho Thung Lung Tu Che (V4, pha 2c).
// Phase 2c: doi sang "Binh Minh Thung Lung" (D truong, 76 BPM — Tony
// chot 20:17 24/10), file audio/bgm-valley-dawn.mp3. Ban cu bgm-chill.mp3
// van nam trong audio/ nhung khong con duoc phat.
//
// HOTFIX 25/10 — Tony nghe tren may that va phan "nhac nen ko hop":
// BGM BI TAT HOAN TOAN o tang player. start() / setEnabled() / swellTo()
// deu la no-op: KHONG tao Audio element, KHONG tai file, KHONG phat
// bat ky trang thai game nao (menu, choi, lai xe, finale, dem).
// File audio/bgm-valley-dawn.mp3 VAN GIU trong repo de quyet dinh nay
// dao nguoc duoc — chi can khoi phuc lai start() cu la nhac chay lai.
// SFX hoan toan doc lap (js/sfx.js) — nut am thanh chi con dieu khien SFX.

const BGM_SRC = './audio/bgm-valley-dawn.mp3';
const BGM_VOLUME = 0.35;

export class BgmPlayer {
  constructor() {
    this.el = null;       // HOTFIX: luon null — khong bao gio tao Audio
    this.enabled = true;  // co ghi nho, khong anh huong phat nhac (da tat)
    this.started = false; // da qua tuong tac dau tien chua (chi de debug)
    this.failed = false;
    this._volTarget = BGM_VOLUME;
    this._swellTimer = null;
    this.disabled = true; // HOTFIX 25/10: BGM tat theo phan cua Tony
  }

  // HOTFIX: no-op — khong tai, khong phat nhac nen.
  start() {
    this.started = true;
    return;
  }

  // Chi ghi nho muc dich (de debug / de dao nguoc sau nay).
  setVolume(v) {
    this._volTarget = v;
  }

  // HOTFIX: no-op — swell finale chi con la SFX (sfx.finale), khong
  // con ramp am luong nhac nen.
  swellTo(target, _ms = 2500) {
    this._volTarget = target;
  }

  // HOTFIX: chi ghi nho co, khong pause/play gi (khong co element).
  // Nut am thanh trong game gio chi dieu khien SFX (xem main.js).
  setEnabled(on) {
    this.enabled = !!on;
  }

  state() {
    return {
      hasElement: false,
      playing: false,
      audible: false,
      errorCode: null,
      readyState: 0,
      networkState: 0,
      enabled: this.enabled,
      started: this.started,
      failed: this.failed,
      src: BGM_SRC,
      volume: this._volTarget,
      loop: true,
      disabled: true,
    };
  }
}
