// ui.js — HUD: túi đồ, mục tiêu, prompt, bảng lắp ráp, toast, joystick mobile.
import { RES_LABEL } from './collect.js';
import { STAGES, PAINTS } from './vehicle.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.invEls = { wood: $('inv-wood'), scrap: $('inv-scrap'), tire: $('inv-tire'), apple: $('inv-apple') };
    this._toastTimer = null;
    this.selPaint = PAINTS[0];
    document.querySelectorAll('.swatch').forEach((el) => {
      el.addEventListener('click', () => {
        document.querySelectorAll('.swatch').forEach((s) => s.classList.remove('sel'));
        el.classList.add('sel');
        this.selPaint = PAINTS.find((p) => p.color === Number(el.dataset.color)) || PAINTS[0];
        $('swatch-name').textContent = el.dataset.name;
        if (this.onPaint) this.onPaint(this.selPaint);
      });
    });
    document.querySelector('.swatch')?.classList.add('sel');
    $('build-btn').addEventListener('click', () => { if (this.onBuild) this.onBuild(); });
    $('btn-interact').addEventListener('touchstart', (e) => { e.preventDefault(); if (this.onInteract) this.onInteract(); }, { passive: false });
    this._bindJoystick();
  }

  showLoading(pct, note) {
    $('load-fill').style.width = `${Math.round(pct * 100)}%`;
    $('load-pct').textContent = `${Math.round(pct * 100)}%`;
    if (note) $('load-note').textContent = note;
  }
  hideLoading() {
    $('loading').classList.add('hidden');
    $('hud').classList.remove('hidden');
  }

  setInventory(inv) {
    for (const k of Object.keys(this.invEls)) {
      const el = this.invEls[k];
      if (el.textContent !== String(inv[k])) {
        el.textContent = inv[k];
        const row = el.closest('.inv-row');
        row.classList.remove('bump'); void row.offsetWidth; row.classList.add('bump');
      }
    }
  }

  setObjective(text) {
    const el = $('objective');
    if (el.textContent !== text) el.textContent = text;
  }

  setPrompt(text) {
    const el = $('prompt');
    if (!text) { el.classList.add('hidden'); return; }
    el.textContent = text;
    el.classList.remove('hidden');
  }

  toast(text, ms = 4200) {
    const el = $('toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  setVignette(on) { $('vignette').style.opacity = on ? '1' : '0'; }

  // Bảng lắp ráp: hiện khi đứng gần pad. vehicle.stage 0..4, inv = túi đồ hiện tại
  showBuildPanel(vehicle, inv) {
    const panel = $('build-panel');
    panel.classList.remove('hidden');
    const stageEl = $('build-stage'), costEl = $('build-cost'), missEl = $('build-missing');
    if (vehicle.stage >= 4) {
      stageEl.textContent = '🎉 Xe đã hoàn thiện!';
      costEl.innerHTML = `Màu sơn: <b>${vehicle.paint.name}</b> · Bấm <b>E</b> gần xe để lên xe dạo một vòng hoàng hôn.`;
      missEl.textContent = '';
      $('swatches').classList.add('hidden');
      $('build-btn').disabled = true;
      $('build-btn').textContent = 'Đã lắp xong ✓';
      return;
    }
    const st = STAGES[vehicle.stage];
    stageEl.textContent = `Giai đoạn ${vehicle.stage + 1}/4 — ${st.name}`;
    const chk = vehicle.canAfford(inv);
    costEl.innerHTML = `<i>${st.desc}</i><br>` + Object.entries(st.cost).map(([k, v]) => {
      const have = inv[k] || 0;
      return `<span class="${have >= v ? 'ok' : 'lack'}">${have >= v ? '✓' : '✗'} ${RES_LABEL[k]}: ${have}/${v}</span>`;
    }).join('<br>');
    missEl.textContent = chk.ok ? '' : `Còn thiếu: ${chk.missing.join(' · ')}`;
    $('swatches').classList.toggle('hidden', vehicle.stage !== 3);
    const btn = $('build-btn');
    btn.disabled = !chk.ok;
    btn.textContent = chk.ok ? `Lắp ráp: ${st.name} (E)` : 'Chưa đủ vật liệu';
  }
  hideBuildPanel() { $('build-panel').classList.add('hidden'); }

  enableTouch(player) {
    $('touch-ui').classList.remove('hidden');
    this._joyPlayer = player;
    $('start-tip').classList.add('hidden');
  }
  showStartTip() { if (!this._joyPlayer) $('start-tip').classList.remove('hidden'); }
  hideStartTip() { $('start-tip').classList.add('hidden'); }

  _bindJoystick() {
    const joy = $('joystick'), knob = $('joy-knob');
    if (!joy) return;
    let id = null;
    const setKnob = (dx, dy) => { knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; };
    const handle = (t) => {
      const r = joy.getBoundingClientRect();
      let dx = t.clientX - (r.left + r.width / 2);
      let dy = t.clientY - (r.top + r.height / 2);
      const max = r.width / 2 - 8;
      const d = Math.hypot(dx, dy);
      if (d > max) { dx = dx / d * max; dy = dy / d * max; }
      setKnob(dx, dy);
      if (this._joyPlayer) { this._joyPlayer.setJoystick(dx / max, dy / max); this._joyPlayer.joy.active = true; }
    };
    joy.addEventListener('touchstart', (e) => { e.preventDefault(); const t = e.changedTouches[0]; id = t.identifier; handle(t); }, { passive: false });
    joy.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === id) handle(t);
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) if (t.identifier === id) {
        id = null; setKnob(0, 0);
        if (this._joyPlayer) { this._joyPlayer.setJoystick(0, 0); this._joyPlayer.joy.active = false; }
      }
    };
    joy.addEventListener('touchend', end); joy.addEventListener('touchcancel', end);
  }
}
