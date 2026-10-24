// ui.js — HUD V2C: noi dung HUD (tui do sprite, quest, bang gara, toast,
// joystick, menu, HUD lai xe). Logic AN/HIEN HUD nam o hud.js (HudVisibility),
// ui.js chi phat su kien qua callback (onQuestChange / onBuildPanel).
import { RES_LABEL } from './collect.js';
import { STAGES, PAINTS } from './vehicle.js';
import { TREASURES } from './treasures.js';

const $ = (id) => document.getElementById(id);
// Icon tai nguyen = art PNG nen trong suot trong assets/icons/ (agent art giao).
// Moi noi dung icon trong HUD deu la the <img> cung 1 mau nay.
const RES_ICON = { wood: 'wood', scrap: 'scrap', tire: 'tire', apple: 'apple' };
export const iconImg = (name, cls = 'cost-ico') =>
  `<img class="${cls}" src="./assets/icons/${name}.png" alt="" width="19" height="19" onerror="this.style.visibility='hidden'">`;

export class UI {
  constructor() {
    this.invEls = { wood: $('inv-wood'), scrap: $('inv-scrap'), tire: $('inv-tire'), apple: $('inv-apple') };
    this._toastTimer = null;
    this._savedTimer = null;
    this.selPaint = PAINTS[0];
    this.journalOpen = false;
    // Bảng màu sơn: ủy quyền click trên #swatches (nút được vẽ lại mỗi khi
    // mở khóa màu mới — V3 Wave 2). Màu khóa: xám, bấm không ăn, title ghi
    // rõ phải tìm vật phẩm nào ở khu nào.
    const swWrap = $('swatches');
    if (swWrap) {
      swWrap.addEventListener('click', (e) => {
        const el = e.target.closest('.swatch');
        if (!el || el.disabled) return;
        document.querySelectorAll('.swatch').forEach((s) => s.classList.remove('sel'));
        el.classList.add('sel');
        const all = [...PAINTS, ...TREASURES.map((t) => t.paint)];
        this.selPaint = all.find((p) => p.color === Number(el.dataset.color)) || PAINTS[0];
        $('swatch-name').textContent = el.dataset.name;
        if (this.onPaint) this.onPaint(this.selPaint);
      });
    }
    this.renderPaints([], PAINTS[0].color);
    $('build-btn').addEventListener('click', () => { if (this.onBuild) this.onBuild(); });
    $('btn-interact').addEventListener('touchstart', (e) => { e.preventDefault(); if (this.onInteract) this.onInteract(); }, { passive: false });
    // Menu / pause / help
    const bind = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', () => fn && fn()); };
    bind('btn-continue', () => this.onContinue && this.onContinue());
    bind('btn-newgame', () => this.onNewGame && this.onNewGame());
    bind('btn-newgame2', () => this.onNewGame && this.onNewGame());
    bind('btn-pause', () => this.onPause && this.onPause());
    bind('btn-resume', () => this.onResume && this.onResume());
    bind('btn-help', () => this.showHelp(true));
    bind('btn-help2', () => this.showHelp(true));
    // V3 Wave 2: nút Sổ khám phá trong menu tạm dừng + nút đóng của sổ.
    bind('btn-journal', () => this.onJournal && this.onJournal());
    bind('btn-journal-close', () => this.showJournal(false));
    bind('btn-help-close', () => this.showHelp(false));
    bind('btn-sound', () => this.onToggleSound && this.onToggleSound());
    // Thanh truot FOV trong pause menu: 'input' ap dung ngay (khong luu),
    // 'change' (tha chuot) moi bao main luu vao save
    const fov = $('fov-slider');
    if (fov) {
      fov.addEventListener('input', () => { $('fov-val').textContent = fov.value; if (this.onFov) this.onFov(Number(fov.value), false); });
      fov.addEventListener('change', () => { if (this.onFov) this.onFov(Number(fov.value), true); });
    }
    // Nut lai xe mobile: GA = KeyW, PHANH = KeyS (phim ao cho vehicle)
    const vbind = (id, code) => {
      const el = $(id); if (!el) return;
      const on = (e) => { e.preventDefault(); if (this.onVirtualKey) this.onVirtualKey(code, true); };
      const off = (e) => { e.preventDefault(); if (this.onVirtualKey) this.onVirtualKey(code, false); };
      el.addEventListener('touchstart', on, { passive: false });
      el.addEventListener('touchend', off, { passive: false });
      el.addEventListener('touchcancel', off, { passive: false });
      el.addEventListener('mousedown', on); el.addEventListener('mouseup', off); el.addEventListener('mouseleave', off);
    };
    vbind('btn-gas', 'KeyW');
    vbind('btn-brake', 'KeyS');
    // V3 Wave 3: nút CHẠY mobile — giữ để chạy nhanh (tương đương giữ
    // Shift trên desktop), thả ra về tốc độ thường. _joyPlayer chỉ có sau
    // enableTouch nên handler phải guard null.
    const runBtn = $('btn-run');
    if (runBtn) {
      const on = (e) => { e.preventDefault(); if (this._joyPlayer) this._joyPlayer.runHeld = true; runBtn.classList.add('active'); };
      const off = (e) => { e.preventDefault(); if (this._joyPlayer) this._joyPlayer.runHeld = false; runBtn.classList.remove('active'); };
      runBtn.addEventListener('touchstart', on, { passive: false });
      runBtn.addEventListener('touchend', off, { passive: false });
      runBtn.addEventListener('touchcancel', off, { passive: false });
      runBtn.addEventListener('mousedown', on); runBtn.addEventListener('mouseup', off); runBtn.addEventListener('mouseleave', off);
    }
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

  // V3 Wave 2: vẽ lại bảng màu sơn — màu gốc luôn mở, màu vật phẩm khu
  // chỉ mở khi key khu đã tìm (unlockedKeys: mảng key). Màu đang chọn giữ
  // theo selectedColor (để đồng bộ sau khi load save).
  renderPaints(unlockedKeys, selectedColor) {
    const wrap = $('swatches');
    if (!wrap) return;
    const unlocked = new Set(unlockedKeys || []);
    wrap.querySelectorAll('.swatch').forEach((el) => el.remove());
    const label = wrap.querySelector('span');
    const mk = (paint, locked, hint) => {
      const b = document.createElement('button');
      b.className = 'swatch' + (locked ? ' locked' : '');
      b.dataset.color = String(paint.color);
      b.dataset.name = paint.name;
      b.style.background = locked ? '#888' : `#${paint.color.toString(16).padStart(6, '0')}`;
      b.title = locked ? hint : paint.name;
      b.disabled = !!locked;
      if (paint.color === selectedColor) b.classList.add('sel');
      return b;
    };
    const nameAnchor = $('swatch-name');
    for (const p of PAINTS) wrap.insertBefore(mk(p, false, ''), nameAnchor);
    for (const t of TREASURES) {
      wrap.insertBefore(mk(t.paint, !unlocked.has(t.key), `Tìm ${t.name} ở ${t.district} để mở màu này`), nameAnchor);
    }
    const nameEl = $('swatch-name');
    if (nameEl) {
      const all = [...PAINTS, ...TREASURES.map((t) => t.paint)];
      const sel = all.find((p) => p.color === selectedColor);
      if (sel) nameEl.textContent = sel.name;
    }
    void label; // nhãn "Chọn màu sơn:" giữ nguyên trong HTML
  }

  // Sổ khám phá (V3 Wave 2): overlay riêng ngoài #hud nên HUD tự ẩn không
  // chạm tới. rows: [{district, treasure, paintColor, visited, found}].
  showJournal(on) {
    this.journalOpen = !!on;
    $('journal-overlay').classList.toggle('hidden', !on);
    return this.journalOpen;
  }
  renderJournal(rows, summary) {
    const sum = $('journal-summary');
    if (sum) sum.textContent = summary || '';
    const list = $('journal-list');
    if (!list) return;
    list.innerHTML = rows.map((r) => {
      const dot = r.paintColor ? `<span class="j-dot" style="background:#${r.paintColor.toString(16).padStart(6, '0')}"></span>` : '<span class="j-dot j-dot-none"></span>';
      const state = r.found === null ? (r.visited ? 'Đã tới' : 'Chưa tới') : (r.found ? 'Đã tìm' : 'Chưa tìm');
      const cls = r.found === true || (r.found === null && r.visited) ? 'done' : 'todo';
      return `<div class="journal-row">${dot}<div class="j-main"><b>${r.district}</b><span class="j-sub">${r.treasure}</span></div><span class="j-state ${cls}">${state}</span></div>`;
    }).join('');
  }

  // Quest tracker: tieu de + tien do + 4 nac giai doan + kham pha khu.
  // Phat onQuestChange(sig, pillText) de hud.js mo rong/thu gon the quest.
  // V3 Wave 2: side = dòng quest phụ vật phẩm khu (hiện dưới tiến độ).
  setQuest({ title, progress, stage, discovered, totalDistricts, side }) {
    if (title) $('quest-title').textContent = title;
    if (progress !== undefined) $('quest-progress').textContent = progress || '';
    const sideEl = $('quest-side');
    if (sideEl) {
      sideEl.textContent = side || '';
      sideEl.classList.toggle('hidden', !side);
    }
    const dots = document.querySelectorAll('#stage-dots .dot');
    dots.forEach((d, i) => {
      d.classList.toggle('done', i < (stage || 0));
      d.classList.toggle('cur', i === (stage || 0) && (stage || 0) < 4);
    });
    if (discovered !== undefined && totalDistricts) {
      $('explore-count').textContent = `Khám phá: ${discovered}/${totalDistricts} khu`;
      const pe = $('pause-explore');
      if (pe) pe.textContent = `Đã khám phá ${discovered}/${totalDistricts} khu trong thung lũng.`;
    }
    if (this.onQuestChange) {
      const curTitle = $('quest-title').textContent;
      const curProg = $('quest-progress').textContent;
      const sig = `${curTitle}|${curProg}|${stage || 0}|${side || ''}`;
      const pill = curProg ? `${curTitle} · ${curProg}` : curTitle;
      this.onQuestChange(sig, pill);
    }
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

  flashSaved() {
    const el = $('saved-indicator');
    if (!el) return;
    el.classList.remove('hidden');
    clearTimeout(this._savedTimer);
    this._savedTimer = setTimeout(() => el.classList.add('hidden'), 1400);
  }

  setVignette(on) { $('vignette').style.opacity = on ? '1' : '0'; }

  showStartMenu(hasSaveData) {
    $('btn-continue').classList.toggle('hidden', !hasSaveData);
    // Khong co save thi "Choi moi" la nut chinh — to mau primary cho de thay
    $('btn-newgame').classList.toggle('primary', !hasSaveData);
    $('start-menu').classList.remove('hidden');
  }
  hideStartMenu() { $('start-menu').classList.add('hidden'); }
  showPause(on) { $('pause-menu').classList.toggle('hidden', !on); }
  showHelp(on) { $('help-overlay').classList.toggle('hidden', !on); }
  setSoundLabel(on) { const b = $('btn-sound'); if (b) b.textContent = `Âm thanh: ${on ? 'Bật' : 'Tắt'}`; }
  // Dong bo thanh truot FOV theo gia tri khoi phuc tu save (khong kich callback)
  setFov(v) {
    const fov = $('fov-slider');
    if (fov) fov.value = String(v);
    const val = $('fov-val');
    if (val) val.textContent = String(v);
  }

  setDriveHud(on, kmh = 0) {
    const el = $('drive-hud');
    el.classList.toggle('hidden', !on);
    const dt = $('drive-touch');
    if (dt) dt.classList.toggle('hidden', !on);
    if (on) {
      $('speed-val').textContent = String(Math.round(kmh));
      $('speed-fill').style.width = `${Math.min(100, Math.abs(kmh) / 43 * 100)}%`;
    }
  }

  // Bang lap rap: hien khi dung gan pad. vehicle.stage 0..4, inv = tui do hien tai
  showBuildPanel(vehicle, inv) {
    const panel = $('build-panel');
    if (panel.classList.contains('hidden') && this.onBuildPanel) this.onBuildPanel(true);
    panel.classList.remove('hidden');
    const stageEl = $('build-stage'), costEl = $('build-cost'), missEl = $('build-missing');
    if (vehicle.stage >= 4) {
      stageEl.textContent = 'Xe đã hoàn thiện';
      costEl.innerHTML = `Màu sơn: <b>${vehicle.paint.name}</b> - Bấm <b>E</b> gần xe để lên xe dạo một vòng hoàng hôn.`;
      missEl.textContent = '';
      $('swatches').classList.add('hidden');
      $('build-btn').disabled = true;
      $('build-btn').textContent = 'Đã lắp xong';
      return;
    }
    const st = STAGES[vehicle.stage];
    stageEl.textContent = `Giai đoạn ${vehicle.stage + 1}/4 - ${st.name}`;
    const chk = vehicle.canAfford(inv);
    costEl.innerHTML = `<i>${st.desc}</i><br>` + Object.entries(st.cost).map(([k, v]) => {
      const have = inv[k] || 0;
      const ok = have >= v;
      const ico = RES_ICON[k] ? iconImg(RES_ICON[k]) : '';
      return `<span class="${ok ? 'ok' : 'lack'}">${ico}<span class="cdot ${ok ? 'ok' : 'lack'}"></span>${RES_LABEL[k]}: ${have}/${v}${ok ? ' - Đủ' : ' - Thiếu'}</span>`;
    }).join('<br>');
    missEl.textContent = chk.ok ? '' : `Còn thiếu: ${chk.missing.join(' - ')}`;
    $('swatches').classList.toggle('hidden', vehicle.stage !== 3);
    const btn = $('build-btn');
    btn.disabled = !chk.ok;
    btn.textContent = chk.ok ? `Lắp ráp: ${st.name} (E)` : 'Chưa đủ vật liệu';
  }
  hideBuildPanel() {
    const panel = $('build-panel');
    if (!panel.classList.contains('hidden') && this.onBuildPanel) this.onBuildPanel(false);
    panel.classList.add('hidden');
  }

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
