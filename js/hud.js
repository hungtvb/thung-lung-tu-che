// hud.js — HUD huong C (V2C): toi gian dam chim, an/hien theo nhip choi.
// Module rieng biet: main.js chi goi cac API gon (wake, noteQuest, setHold,
// setDriving, update, toggleManual, state).
//
// SUA LOI 1 (FINAL-REPORT muc 6): ban cu co 3 nguon su that chay song song —
// co JS `visible`, class CSS `hud-off` (transition 0.6s) va timer idle chay
// wall-clock trong khi viec gia han timer lai phu thuoc vao frame (rAF).
// O FPS thap, timer idle ban TRONG luc dang giu phim di chuyen (frame chua
// kip gia han) va co/opacity lech nhau tai moi diem lay mau.
// Ban nay dung MOT state machine duy nhat lam nguon su that:
//
//     shown <-> fading-in -> shown ; shown -> fading-out -> hidden
//
// - Chi _setState() duoc cham vao class hud-off + pill; moi chuyen trang
//   thai deu huy timer fade dang chay (this._fadeTimer) truoc khi dat cai moi.
// - Dem idle KHONG con la setTimeout tu do: update() moi frame chi bat dau
//   fade-out khi (a) khong con phim/cham nao dang GIU (theo doi bang
//   keydown/keyup, pointerdown/up), (b) khong di chuyen, (c) da qua
//   IDLE_MS ke tu hoat dong cuoi (_lastActivity). Frame bi doi thi fade
//   chi CHAM di, khong bao gio som hon hoat dong thuc.
// - The quest dang mo rong thi chua fade (nhu cau loi 4b): khi the thu gon
//   thanh pill, _lastActivity duoc dat lai -> pill co tron IDLE_MS de doc.
//
// Phim H / Tab: bat/tat HUD thu cong (manual). Su kien quan trong (quest doi,
// nhat do, vao khu moi, mo bang gara, lai xe) tu danh thuc ke ca khi manual off.

const IDLE_MS = 4000;
const QUEST_EXPAND_MS = 3500;
const FADE_MS = 700; // CSS transition 0.6s + bien an toan de trang thai on dinh

const $ = (id) => document.getElementById(id);

export class HudVisibility {
  constructor() {
    // Cac phan tu thuoc nhom chrome se an/hien cung nhip.
    // Phase 2c (audit F2): cum nut pause/?/goc-nhin/so KHONG thuoc nhom
    // tu an — luon bam duoc ngay ca khi HUD dang an (truoc day cham dau
    // chi danh thuc HUD, phai cham lan 2 moi mo menu).
    // Dong version khoi HUD (mockup) nen cung khong con trong nhom nay.
    this.fadeEls = ['inv', 'quest-panel', 'minimap-wrap']
      .map($).filter(Boolean);
    this.fadeEls.forEach((el) => el.classList.add('hud-fade'));
    this.pillEl = $('quest-pill');
    this.panelEl = $('quest-panel');
    this.pillTextEl = $('quest-pill-text');

    this._state = 'shown';      // shown | fading-in | fading-out | hidden
    this.manualOff = false;     // nguoi choi tat thu cong bang H/Tab
    this.hold = false;          // dang mo bang gara / menu con -> treo an
    this.driving = false;
    this._fadeTimer = null;     // timer settle cua chuyen fade dang chay
    this._questTimer = null;
    this._questSig = null;
    this._questExpanded = true;
    this._lastActivity = performance.now();
    this._heldKeys = new Set(); // phim dang bi giu (keydown chua keyup)
    this._pointersHeld = 0;     // so diem cham/chuot dang giu

    this._bindGlobalWake();
    this._syncChrome();
    this.wake('init');
  }

  // Tuong thich nguoc cho code/test cu doc hud.visible
  get visible() { return this._state === 'shown' || this._state === 'fading-in'; }

  _bindGlobalWake() {
    document.addEventListener('keydown', (e) => {
      if (e.code === 'KeyH' || e.code === 'Tab') return; // phim toggle rieng
      this._heldKeys.add(e.code);
      this.wake('key');
    });
    document.addEventListener('keyup', (e) => {
      this._heldKeys.delete(e.code);
      this._lastActivity = performance.now();
    });
    document.addEventListener('pointerdown', () => { this._pointersHeld++; this.wake('pointer'); });
    const release = () => {
      this._pointersHeld = Math.max(0, this._pointersHeld - 1);
      this._lastActivity = performance.now();
    };
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
    document.addEventListener('touchstart', () => this.wake('touch'), { passive: true });
    document.addEventListener('touchend', () => { this._lastActivity = performance.now(); }, { passive: true });
    document.addEventListener('wheel', () => this.wake('wheel'), { passive: true });
  }

  _inputsHeld() {
    return this._heldKeys.size > 0 || this._pointersHeld > 0;
  }

  // Diem DUY NHAT thay doi trang thai + class. Huy moi fade dang chay.
  _setState(next) {
    clearTimeout(this._fadeTimer);
    this._fadeTimer = null;
    this._state = next;
    this._syncChrome();
    if (next === 'fading-in') {
      this._fadeTimer = setTimeout(() => { this._fadeTimer = null; this._setState('shown'); }, FADE_MS);
    } else if (next === 'fading-out') {
      this._fadeTimer = setTimeout(() => { this._fadeTimer = null; this._setState('hidden'); }, FADE_MS);
    }
  }

  _syncChrome() {
    const show = this.visible;
    for (const el of this.fadeEls) el.classList.toggle('hud-off', !show);
    this._syncPill();
  }

  _syncPill() {
    if (!this.pillEl) return;
    // Pill chi song khi quest da thu gon + chrome dang hien + khong manual off
    const pillOn = this.visible && !this.manualOff && !this._questExpanded;
    this.pillEl.classList.toggle('hidden', !pillOn);
  }

  // STAGE-2 B1: reset trạng thái HUD về "đang hiện" — hideStartMenu()
  // gọi qua ui.onHudReset mỗi khi vào game, để phím H/Tab bấm nhầm ở
  // menu bắt đầu (trước khi có guard ở input.js) cũng không rò vào game.
  resetManual() {
    this.manualOff = false;
    this._lastActivity = performance.now();
    if (!this.visible) this._setState('fading-in');
    else this._syncChrome();
  }

  // Bat/tat thu cong (main.js goi khi nhan H/Tab)
  toggleManual() {
    this.manualOff = !this.manualOff;
    if (this.manualOff) this._setState('fading-out');
    else { this._lastActivity = performance.now(); this._setState('fading-in'); }
    return !this.manualOff;
  }
  get manual() { return this.manualOff; }

  // Treo an tu dong khi dang tuong tac voi bang gara
  setHold(on) {
    this.hold = !!on;
    if (this.hold) {
      this.manualOff = false;
      this._lastActivity = performance.now();
      if (!this.visible) this._setState('fading-in');
      else this._syncChrome();
    } else {
      // Vua dong bang: cho tron mot cua so idle moi truoc khi mo
      this._lastActivity = performance.now();
    }
  }

  setDriving(on) {
    this.driving = !!on;
    if (this.driving) this.wake('driving');
  }

  // Danh thuc HUD: hien chrome + lam moi cua so idle (va cua so mo rong
  // quest neu the dang mo) — moi dem nguoc deu tinh lai tu cu wake nay.
  wake(reason = 'wake') {
    if (this.manualOff && reason !== 'manual' && !this._isVital(reason)) return;
    if (this._isVital(reason)) this.manualOff = false;
    this._lastActivity = performance.now();
    if (this._state === 'hidden' || this._state === 'fading-out') this._setState('fading-in');
    else this._syncChrome();
    if (this._questExpanded) this._armQuestTimer();
  }

  _isVital(reason) {
    return ['quest', 'collect', 'district', 'build', 'driving', 'init'].includes(reason);
  }

  // Goi moi frame tu main: dang di chuyen = hoat dong lien tuc.
  // Fade-out CHI quyet dinh o day (frame-driven), khong con timer tu do.
  update(isMoving) {
    if (isMoving && !this.manualOff) {
      this._lastActivity = performance.now();
      if (this._state === 'hidden' || this._state === 'fading-out') this._setState('fading-in');
    }
    if (this._state !== 'shown' && this._state !== 'fading-in') return;
    if (this.hold || this.manualOff || this._questExpanded) return;
    if (this._inputsHeld() || isMoving) return;
    if (performance.now() - this._lastActivity >= IDLE_MS) this._setState('fading-out');
  }

  // UI.setQuest da cap nhat noi dung; neu chu ky quest thay doi thi mo rong the
  noteQuest(sig, pillText) {
    if (this.pillTextEl && pillText) this.pillTextEl.textContent = pillText;
    if (sig === this._questSig) return;
    this._questSig = sig;
    this._expandQuest();
    this.wake('quest');
  }

  _armQuestTimer() {
    clearTimeout(this._questTimer);
    this._questTimer = setTimeout(() => this._collapseQuest(), QUEST_EXPAND_MS);
  }

  _expandQuest() {
    this._questExpanded = true;
    if (this.panelEl) this.panelEl.classList.remove('quest-collapsed');
    this._syncPill();
    this._armQuestTimer();
  }

  _collapseQuest() {
    this._questExpanded = false;
    if (this.panelEl) this.panelEl.classList.add('quest-collapsed');
    this._syncPill();
    // Pill vua xuat hien: cho no tron mot cua so idle de nguoi choi kip doc
    this._lastActivity = performance.now();
  }

  // Trang thai phuc vu test/verify
  state() {
    const inv = $('inv');
    return {
      visible: this.visible,
      state: this._state,
      manualOff: this.manualOff,
      questExpanded: this._questExpanded,
      invOpacity: inv ? getComputedStyle(inv).opacity : null,
      pillVisible: this.pillEl ? !this.pillEl.classList.contains('hidden') : false,
      panelCollapsed: this.panelEl ? this.panelEl.classList.contains('quest-collapsed') : false,
    };
  }
}
