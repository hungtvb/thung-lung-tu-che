// ambient.js — Ambient theo khu vuc cho Thung Lung Tu Che (V4, thay nhac nen).
// Tony duyet 10:13 25/10: bo nhac nen, dung SFX tao nen cho tung khu.
// 10 bed goc tong hop (hidden_files/audio-new/make_ambient.py, khong sample
// ngoai, khong van de ban quyen) — moi bed loop 40s, noi khop khong click.
// Luat: bed theo khu hien tai (cung nguon districtNameAt nhu HUD), chuyen khu
// crossfade ~2s, dem phu de len tren moi bed, am luong THAP de SFX noi tren.
// Nut am thanh dieu khien chung ambient + SFX (xem main.js onToggleSound).
// Khong lien quan BGM (js/audio.js da no-op tu hotfix 25/10).

const AMB_DIR = './audio/';
const BED_FILE = {
  meadow: 'amb-meadow.mp3', forest: 'amb-forest.mp3', bayou: 'amb-bayou.mp3',
  beach: 'amb-beach.mp3', city: 'amb-city.mp3', arctic: 'amb-arctic.mp3',
  dungeon: 'amb-dungeon.mp3', ruins: 'amb-ruins.mp3', wind: 'amb-wind.mp3',
  crickets: 'amb-crickets.mp3',
};
// Gain bed (tuong doi master): city co tinh thap nhat — pho xa mo, khong on.
const BED_GAIN = {
  meadow: 0.50, forest: 0.50, bayou: 0.45, beach: 0.50, city: 0.32,
  arctic: 0.45, dungeon: 0.45, ruins: 0.40, wind: 0.40, crickets: 0.35,
};
// Ten khu (zones.json) -> bed. Khu khong co bed rieng dung bed gan nhat:
// lang = meadow (chim + gio), sieu thi = city (pho nhe), duong sat +
// hoang mac = wind (gio khoang).
const DISTRICT_BED = {
  'Thung Lũng Nông Trại': 'meadow',
  'Làng & Cộng Đồng': 'meadow',
  'Rừng & Trại': 'forest',
  'Đầm Lầy & Bến Thuyền': 'bayou',
  'Bờ Biển Ván Gỗ': 'beach',
  'Trung Tâm Thành Phố': 'city',
  'Khu Paris': 'city',
  'Thị Trấn Siêu Thị': 'city',
  'Vùng Bắc Cực': 'arctic',
  'Hầm Ngục Cổ': 'dungeon',
  'Di Tích & Agora': 'ruins',
  'Khu Đường Sắt': 'wind',
  'Hoang Mạc Phế Liệu': 'wind',
};
const FALLBACK_MARGIN = 150; // giua cac khu: khu gan nhat trong ban kinh + 150m
const XFADE = 2.0;           // crossfade chuyen khu (giay)
const EVAL_EVERY = 0.5;      // danh gia lai khu moi 0.5s (tranh flip lien tuc)

export class AmbientManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.buffers = {};   // bed -> AudioBuffer (cache sau decode)
    this.playing = {};   // bed -> { src, gain }
    this.current = null; // bed dang nghe (sau crossfade)
    this.target = null;  // bed dang huong toi
    this.cricketGain = null;
    this.cricketLevel = 0;
    this.enabled = true;
    this.started = false;
    this.districtNameAt = null;
    this.districts = []; // [{ name, center:[x,z], radius }]
    this._evalTimer = 0;
    this._resumeBound = false;
  }

  bind(districtNameAt, districts) {
    this.districtNameAt = districtNameAt || null;
    this.districts = districts || [];
  }

  bedFor(x, z) {
    const name = this.districtNameAt ? this.districtNameAt(x, z) : null;
    if (name && DISTRICT_BED[name]) return DISTRICT_BED[name];
    // Giua cac khu: khu gan nhat trong (ban kinh + margin) thi lay bed cua no,
    // xa hon thi gio trung tinh — tranh truong hop giu bed cu suot doan duong dai.
    let best = null, bestD = 1e9;
    for (const d of this.districts) {
      const dd = Math.hypot(x - d.center[0], z - d.center[1]) - d.radius;
      if (dd < bestD) { bestD = dd; best = d; }
    }
    if (best && bestD <= FALLBACK_MARGIN && DISTRICT_BED[best.name]) {
      return DISTRICT_BED[best.name];
    }
    return 'wind';
  }

  // Goi sau tuong tac dau tien cua nguoi choi (nut Choi tiep / autoStart /
  // tick khi started). Tao AudioContext muon cung duoc: resume lai o moi
  // pointerdown/keydown cho toi khi ctx chay that (luat autoplay trinh duyet).
  start() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      console.warn('[ambient] Khong tao duoc AudioContext.', e);
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 1 : 0;
    this.master.connect(this.ctx.destination);
    this.started = true;
    if (!this._resumeBound) {
      this._resumeBound = true;
      const kick = () => { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); };
      window.addEventListener('pointerdown', kick);
      window.addEventListener('keydown', kick);
    }
    // STAGE-2 perf MINOR-4: tab ẩn thì TẠM DỪNG bed (cùng mẫu sự kiện
    // với stage-1: player/vehicle xóa phím ở visibilitychange/pagehide).
    // Ẩn → ctx.suspend (bed ngừng phát, không tốn CPU/audio); hiện lại
    // → resume. Không đụng enabled/master gain nên tắt tiếng vẫn tắt.
    if (!this._visBound) {
      this._visBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) this.ctx.suspend().catch(() => {});
        else this.ctx.resume().catch(() => {});
      });
      window.addEventListener('pagehide', () => {
        if (this.ctx) this.ctx.suspend().catch(() => {});
      });
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    // De: lop rieng, gain theo nightness (0 ban ngay, len toi BED_GAIN dem).
    this._ensureLoop('crickets').then(() => {
      if (!this.playing.crickets) return;
      this.playing.crickets.gain.gain.value = 0;
    });
  }

  async _load(bed) {
    if (this.buffers[bed]) return this.buffers[bed];
    const res = await fetch(AMB_DIR + BED_FILE[bed]);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
    this.buffers[bed] = buf;
    return buf;
  }

  // Dam bao bed co source loop dang chay; tra ve entry hoac null khi loi.
  async _ensureLoop(bed) {
    if (!this.ctx || this.playing[bed]) return this.playing[bed] || null;
    let buf;
    try {
      buf = await this._load(bed);
    } catch (e) {
      console.warn(`[ambient] Khong tai duoc bed "${bed}".`, e?.message || e);
      return null;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(this.master);
    src.start();
    this.playing[bed] = { src, gain };
    return this.playing[bed];
  }

  _ramp(gainNode, target, seconds) {
    const t = this.ctx.currentTime;
    gainNode.gain.cancelScheduledValues(t);
    gainNode.gain.setValueAtTime(gainNode.gain.value, t);
    gainNode.gain.linearRampToValueAtTime(target, t + seconds);
  }

  async _switchTo(bed) {
    if (!this.ctx || bed === this.target) return;
    this.target = bed;
    const entry = await this._ensureLoop(bed);
    if (!entry || bed !== this.target) return; // tai loi hoac da doi bed khac
    const prev = this.current;
    this._ramp(entry.gain, BED_GAIN[bed], XFADE);
    this.current = bed;
    if (prev && prev !== bed && this.playing[prev]) {
      const old = this.playing[prev];
      this._ramp(old.gain, 0, XFADE);
      const stopAt = this.ctx.currentTime + XFADE + 0.3;
      try { old.src.stop(stopAt); } catch (e) { /* da dung */ }
      setTimeout(() => { if (this.playing[prev] === old) delete this.playing[prev]; },
        (XFADE + 0.5) * 1000);
    }
  }

  // Goi moi frame tu main.tick (khi started). dt: giay ke tu frame truoc.
  update(dt, x, z, nightness) {
    if (!this.started || !this.ctx) return;
    this._evalTimer -= dt;
    if (this._evalTimer <= 0) {
      this._evalTimer = EVAL_EVERY;
      const bed = this.bedFor(x, z);
      if (bed !== this.target) this._switchTo(bed);
    }
    // De dem: phu len tren bed hien tai, ramp theo nightness (0..1).
    if (this.playing.crickets) {
      const target = Math.max(0, Math.min(1, nightness || 0)) * BED_GAIN.crickets;
      if (Math.abs(target - this.cricketLevel) > 0.01) {
        this.cricketLevel = target;
        this._ramp(this.playing.crickets.gain, target, 1.0);
      }
    } else if (nightness > 0.05) {
      // De chua load xong ma troi da toi: khoi dong vong de (gain ramp sau).
      this._ensureLoop('crickets');
    }
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (this.ctx && this.master) {
      this._ramp(this.master, this.enabled ? 1 : 0, 0.3);
    }
  }

  state() {
    const gains = {};
    for (const [bed, e] of Object.entries(this.playing)) {
      gains[bed] = +e.gain.gain.value.toFixed(3);
    }
    return {
      started: this.started,
      enabled: this.enabled,
      ctxState: this.ctx ? this.ctx.state : null,
      masterGain: this.master ? +this.master.gain.value.toFixed(3) : null,
      currentBed: this.current,
      targetBed: this.target,
      cricketLevel: +this.cricketLevel.toFixed(3),
      gains,
    };
  }
}
