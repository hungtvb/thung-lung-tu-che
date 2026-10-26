// nav.js — Chi dan duong di V2: compass + waypoint 3D + mui ten mep + minimap.
// Nhe: waypoint la 1 cot sang + 1 vong, minimap canvas 2D cap nhat ~10fps.
import * as THREE from 'three';
import { WORLD } from './world.js';

const $ = (id) => document.getElementById(id);

function normAng(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
// Bearing la ban: 0 = Bac (-Z), tang theo chieu kim dong ho ve Dong (+X)
export function bearingOf(dx, dz) { return Math.atan2(dx, -dz); }

export class NavGuide {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.target = null; // {x, z, label}
    this.districts = []; // [{name, center:[x,z], radius}]
    this.vehiclePos = null;
    this.lastMapMode = 'near'; // 'near' 320m | 'wide' toan canh 1200m
    this._mapTimer = 0;

    // --- Waypoint 3D: cot sang + vong chan ---
    // SUA LOI 2b: ban cu dung AdditiveBlending tren nen troi sang -> mau vang
    // bi cong sang thanh TRANG. Ban nay 2 lop, blending THUONG:
    // lop ngoai vang am 0xffb52e opacity ~0.32, lop loi 0xffd76a ~0.55.
    // STAGE-1 V-2: cột sáng phải đọc được ở 100-400m, cả đêm. Hai thứ
    // làm nó biến mất ở xa: (1) sương mù (fog near 130/far 600) nuốt cột
    // vào nền trời đêm — tắt fog riêng cho vật liệu cột; (2) bề rộng góc
    // quá nhỏ — scale cột theo khoảng cách ở update() (giữ nguyên ở
    // <50m để không chói mắt khi đứng gần).
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffb52e, transparent: true, opacity: 0.32,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 18, 20, 1, true), beamMat);
    this.beam.position.y = 9;
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffd76a, transparent: true, opacity: 0.55,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.4, 18, 14, 1, true), coreMat);
    this.beamCore.position.y = 9;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.9, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.08;
    this.group = new THREE.Group();
    this.group.add(this.beam, this.beamCore, this.ring);
    this.group.visible = false;
    scene.add(this.group);

    // --- DOM ---
    this.labelEl = $('waypoint-label');
    this.arrowEl = $('edge-arrow');
    this.compass = $('compass');
    this.cctx = this.compass ? this.compass.getContext('2d') : null;
    this.minimap = $('minimap');
    this.mctx = this.minimap ? this.minimap.getContext('2d') : null;
    this._v = new THREE.Vector3();
    // Trang thai hysteresis cua nhan waypoint (loi 2a)
    this._labelShown = false;
    this._labelBad = 0;
  }

  setDistricts(zones) {
    if (!zones || !zones.districts) return;
    // Nhan ngan rieng cho minimap (ten day du cat chu dau ra vo nghia,
    // vd "Thung" tu "Thung Lung Nong Trai")
    const SHORT = {
      farm: 'Nông Trại', city: 'Thành Phố', paris: 'Paris', ruins: 'Di Tích',
      dungeon: 'Hầm Ngục', arctic: 'Bắc Cực', bayou: 'Đầm Lầy', railway: 'Đường Sắt',
      grocery: 'Siêu Thị', wasteland: 'Hoang Mạc', forest: 'Rừng',
      boardwalk: 'Bờ Biển', village: 'Làng',
    };
    this.districts = Object.entries(zones.districts).map(([key, d]) => ({
      name: d.name, short: SHORT[key] || d.name.split(' ')[0], center: d.center, radius: d.radius,
    }));
  }

  setTarget(t) {
    const changed = !this.target || !t || this.target.x !== t.x || this.target.z !== t.z || this.target.label !== t.label;
    this.target = t;
    if (!t) { this.group.visible = false; this._hideDom(); return; }
    this.group.visible = true;
    this.group.position.set(t.x, 0, t.z);
    if (changed && this.labelEl) this.labelEl.textContent = t.label;
  }

  _hideDom() {
    if (this.labelEl) this.labelEl.classList.add('hidden');
    if (this.arrowEl) this.arrowEl.classList.add('hidden');
    this._labelShown = false;
    this._labelBad = 0;
  }

  // bearing: huong nhin hien tai (rad, la ban). focusPos: vi tri nguoi/xe.
  update(dt, t, focusPos, bearing) {
    if (!this.target || !focusPos) { this._drawCompass(bearing, null); return; }
    const dx = this.target.x - focusPos.x;
    const dz = this.target.z - focusPos.z;
    const dist = Math.hypot(dx, dz);
    const tBearing = bearingOf(dx, dz);
    const rel = normAng(tBearing - bearing);

    // Nhip pulse nhe cho cot sang (2 lop, xem constructor) + vong chan
    const pulse01 = Math.sin(t * 3) * 0.5 + 0.5;
    this.beam.material.opacity = 0.27 + pulse01 * 0.10;      // ~0.32 trung binh
    if (this.beamCore) this.beamCore.material.opacity = 0.48 + pulse01 * 0.14; // ~0.55
    // STAGE-1 V-2: scale bề rộng theo khoảng cách — dưới 50m giữ nguyên
    // (không thành cột khổng lồ trước mặt), 50->400m nở dần tới 3.5×
    // (ở 233m ~2.3×: cột ngoài ~4.1m, đọc được cả đêm khi đã tắt fog).
    // Chỉ scale X/Z (bán kính), chiều cao 18m giữ nguyên.
    const bs = dist < 50 ? 1 : 1 + (Math.min(dist, 400) - 50) / 350 * 2.5;
    this.beam.scale.set(bs, 1, bs);
    if (this.beamCore) this.beamCore.scale.set(bs, 1, bs);
    const rs = 1 + pulse01 * 0.15;
    this.ring.scale.set(rs * bs, rs * bs, rs); // vòng nằm ngang: X/Y local là mặt đất

    this._drawCompass(bearing, tBearing);

    // Chieu waypoint len man hinh — SUA LOI 2a (nhan nhap nhay o bien):
    // dung HYSTERESIS 2 nguong: nguong HIEN hep (dieu kien chat nhu cu),
    // nguong AN rong hon nhieu, va chi an sau 10 frame lien tiep "xau".
    // Dang hien ma frame chi "xau nhe" thi giu nguyen + kep vi tri nhan
    // vao trong khung hinh cho khoi nhay bien.
    const W = window.innerWidth, H = window.innerHeight;
    this._v.set(this.target.x, 5.2, this.target.z).project(this.camera);
    const inFront = this._v.z < 1;
    const sx = (this._v.x * 0.5 + 0.5) * W;
    const sy = (-this._v.y * 0.5 + 0.5) * H;
    const goodFrame = dist > 3 && Math.abs(rel) < 1.05 && inFront &&
      sx > 30 && sx < W - 30 && sy > 60 && sy < H - 40;
    const badFrame = dist <= 2.5 || Math.abs(rel) > 1.30 || !inFront ||
      sx < -50 || sx > W + 50 || sy < 10 || sy > H + 40;
    if (!this._labelShown) {
      if (goodFrame && this.labelEl) {
        this._labelShown = true;
        this._labelBad = 0;
        this.labelEl.textContent = `${this.target.label} - ${Math.round(dist)}m`;
        this.labelEl.style.left = `${sx}px`;
        this.labelEl.style.top = `${sy}px`;
        this.labelEl.classList.remove('hidden');
      }
    } else if (badFrame) {
      this._labelBad++;
      if (this._labelBad >= 10) {
        this._labelShown = false;
        this._labelBad = 0;
        if (this.labelEl) this.labelEl.classList.add('hidden');
      }
    } else {
      this._labelBad = 0;
      if (this.labelEl) {
        this.labelEl.textContent = `${this.target.label} - ${Math.round(dist)}m`;
        this.labelEl.style.left = `${Math.max(60, Math.min(W - 60, sx))}px`;
        this.labelEl.style.top = `${Math.max(70, Math.min(H - 50, sy))}px`;
      }
    }
    const showLabel = this._labelShown;

    // Mui ten mep man hinh khi muc tieu ngoai khung / qua gan khong can
    if (this.arrowEl) {
      if (!showLabel && dist > 6) {
        const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
        const R = Math.min(window.innerWidth, window.innerHeight) / 2 - 56;
        const ax = cx + Math.sin(rel) * R;
        const ay = cy - Math.cos(rel) * R;
        this.arrowEl.style.left = `${ax}px`;
        this.arrowEl.style.top = `${ay}px`;
        this.arrowEl.style.transform = `translate(-50%,-50%) rotate(${rel}rad)`;
        this.arrowEl.classList.remove('hidden');
      } else {
        this.arrowEl.classList.add('hidden');
      }
    }

    // Minimap ~10fps
    this._mapTimer -= dt;
    if (this._mapTimer <= 0) {
      this._mapTimer = 0.1;
      this._drawMinimap(focusPos, bearing, dist);
    }
  }

  _drawCompass(bearing, tBearing) {
    const c = this.cctx; if (!c || !this.compass) return;
    const W = this.compass.width, H = this.compass.height;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(43,29,18,0.92)'; // Phase 2c: dai la ban go toi, gan duoi banner
    c.fillRect(0, 0, W, H);
    const pxPerRad = 90; // ~1.57px/deg
    const cx = W / 2;
    const dirs = [[0, 'B'], [Math.PI / 2, 'D'], [Math.PI, 'N'], [-Math.PI / 2, 'T']];
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let deg = -180; deg <= 540; deg += 15) {
      const rad = deg * Math.PI / 180;
      const rel = normAng(rad - bearing);
      if (Math.abs(rel) > 1.25) continue;
      const x = cx + rel * pxPerRad;
      const major = deg % 90 === 0;
      c.fillStyle = major ? '#ffd76a' : 'rgba(255,255,255,0.5)';
      c.fillRect(x - 0.5, H - 10, 1, major ? 8 : 5);
    }
    for (const [rad, ch] of dirs) {
      const rel = normAng(rad - bearing);
      if (Math.abs(rel) > 1.25) continue;
      const x = cx + rel * pxPerRad;
      c.fillStyle = ch === 'B' ? '#ff9d8a' : '#ffffff';
      c.font = '700 13px "ThungLung", sans-serif';
      c.fillText(ch, x, 11);
    }
    if (tBearing !== null && tBearing !== undefined) {
      const rel = normAng(tBearing - bearing);
      if (Math.abs(rel) <= 1.25) {
        const x = cx + rel * pxPerRad;
        c.fillStyle = '#ffd76a';
        c.beginPath();
        c.moveTo(x, H - 2); c.lineTo(x - 5, H - 11); c.lineTo(x + 5, H - 11);
        c.closePath(); c.fill();
      }
    }
    // Vach trung tam
    c.fillStyle = '#ffffff';
    c.fillRect(cx - 0.5, 0, 1, 6);
  }

  // Minimap V2C — ve theo HINH HAI THUNG LUNG THAT (zones.json + world.js):
  // 2 lop zoom tu dong:
  //  - 'near' (ban kinh 320m, nguoi choi o tam) khi dang o quanh Farm.
  //  - 'wide' (toan canh 1200m, tam la tam the gioi) khi di xa Farm > 260m —
  //    nhin la doc ra vi tri tuong doi that cua 13 khu, vanh dai va dai lo.
  // Duong phase 2a: vanh dai noi tam 11 khu + 5 nhanh tu farm + ven bien
  // qua cong (0,485), vong duong Farm chu nhat (-48,-40)-(48,40). Ho
  // (58,54), gara buildPad (WORLD.buildPad, hien -55,8) cham do, cong nam (0,485). Nhan chi
  // hien cho khu dang o + khu chua muc tieu (het roi/cat nhu ban truoc).
  _drawMinimap(focusPos, bearing, distToTarget) {
    const c = this.mctx; if (!c || !this.minimap) return;
    const S = this.minimap.width, C = S / 2;
    const FARM_C = [0, 0]; // Phase 2a: tâm farm mới
    const wide = Math.hypot(focusPos.x - FARM_C[0], focusPos.z - FARM_C[1]) > 260;
    this.lastMapMode = wide ? 'wide' : 'near';
    const worldR = wide ? 600 : 320;
    const origin = wide ? [0, 0] : [focusPos.x, focusPos.z];
    const scale = (C - 5) / worldR;
    const w2m = (x, z) => [C + (x - origin[0]) * scale, C + (z - origin[1]) * scale];
    const inView = (x, y, m = 0) => x >= -m && x <= S + m && y >= -m && y <= S + m;
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath(); c.arc(C, C, C - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = 'rgba(46,58,32,0.94)'; c.fillRect(0, 0, S, S);

    // Khu nao chua nguoi choi / chua muc tieu (de chi ve 2 nhan do)
    const inDistrict = (px, pz) => {
      let best = null, bd = 1e9;
      for (const d of this.districts) {
        const dd = Math.hypot(px - d.center[0], pz - d.center[1]);
        if (dd < d.radius && dd < bd) { bd = dd; best = d; }
      }
      return best;
    };
    const curD = inDistrict(focusPos.x, focusPos.z);
    const tarD = this.target ? inDistrict(this.target.x, this.target.z) : null;

    // -- 13 khu: vung mau tai vi tri tuong doi that --
    const PALETTE = ['#7fbf5a', '#e8b64c', '#6db9e8', '#e88ca0', '#b39ddb', '#8fd0c5', '#d9a05b', '#a5c98f', '#f2a65a', '#90caf9', '#c5e1a5', '#ffcc80', '#ce93d8'];
    this.districts.forEach((d, i) => {
      const [x, y] = w2m(d.center[0], d.center[1]);
      const r = Math.max(2.5, d.radius * scale);
      if (!inView(x, y, r)) return;
      c.globalAlpha = (d === curD || d === tarD) ? 0.5 : 0.28;
      c.fillStyle = PALETTE[i % PALETTE.length];
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = 'rgba(255,247,230,0.18)'; c.stroke();
    });

    // -- Duong that --
    c.strokeStyle = 'rgba(238,205,150,0.85)';
    c.lineWidth = wide ? 1 : 1.6;
    const line = (x1, z1, x2, z2) => {
      const [ax, ay] = w2m(x1, z1), [bx, by] = w2m(x2, z2);
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
    };
    // Vanh dai phase 2a (noi tam 11 khu, dong vong ve ruins)
    const RING = [[0, -440], [330, -400], [445, -170], [445, 70], [380, 300], [120, 455], [-170, 400], [-400, 250], [-450, 20], [-440, -200], [-370, -420]];
    for (let i = 0; i < RING.length; i++) {
      const a = RING[i], b = RING[(i + 1) % RING.length];
      line(a[0], a[1], b[0], b[1]);
    }
    // 5 nhanh tu farm (0,0) + ven bien qua cong (0,485)
    for (const p of [[0, -440], [445, 70], [120, 455], [-450, 20], [180, 190]]) line(0, 0, p[0], p[1]);
    line(-170, 400, 0, 485); line(0, 485, 120, 455);
    // Vong duong Farm (chu nhat quanh tam farm)
    c.strokeStyle = 'rgba(238,205,150,0.95)';
    const [rx1, ry1] = w2m(-48, -40), [rx2, ry2] = w2m(48, 40);
    c.strokeRect(rx1, ry1, rx2 - rx1, ry2 - ry1);
    c.lineWidth = 1;

    // -- Ho nuoc (58,54), gara do (-58,8), cong nam (0,485) --
    {
      const [hx, hy] = w2m(58, 54);
      if (inView(hx, hy)) {
        c.fillStyle = '#57b6e8';
        c.beginPath(); c.arc(hx, hy, Math.max(2.4, 8 * scale), 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.5)'; c.stroke();
      }
      // S4 FIX: dung WORLD.buildPad thay vi hardcode (-58,8) — pad doi
      // sang (-55,8), cham do minimap phai theo pad that.
      const [gx, gy] = w2m(WORLD.buildPad.x, WORLD.buildPad.z);
      if (inView(gx, gy)) {
        c.fillStyle = '#e5483f';
        c.beginPath(); c.arc(gx, gy, wide ? 2.6 : 3.4, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#fff'; c.stroke();
      }
      const [cx2, cy2] = w2m(0, 485);
      if (inView(cx2, cy2)) {
        c.fillStyle = '#ffffff';
        c.beginPath(); c.arc(cx2, cy2, 2.2, 0, Math.PI * 2); c.fill();
      }
    }
    // -- Xe --
    if (this.vehiclePos) {
      const [x, y] = w2m(this.vehiclePos.x, this.vehiclePos.z);
      if (inView(x, y)) {
        c.fillStyle = '#ffb84d'; c.fillRect(x - 2.5, y - 2.5, 5, 5);
        c.strokeStyle = 'rgba(62,39,35,0.7)'; c.strokeRect(x - 2.5, y - 2.5, 5, 5);
      }
    }
    // -- Muc tieu: kep vao mep kem huong khi ngoai tam nhin --
    if (this.target) {
      const [x, y] = w2m(this.target.x, this.target.z);
      const ccx = Math.max(7, Math.min(S - 7, x)), ccy = Math.max(7, Math.min(S - 7, y));
      c.fillStyle = '#ffcf4d';
      c.beginPath(); c.arc(ccx, ccy, 4, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#fff2c4'; c.beginPath(); c.arc(ccx, ccy, 6.5, 0, Math.PI * 2); c.stroke();
    }
    // -- Nhan khu: CHI tinh vi tri o day, VE SAU CUNG (loi 3) --
    // Ban cu ve nhan truoc marker nguoi choi -> marker de len mat chu
    // ("Trang Trai" mat chu "a"). Nay: moi marker/POI ve truoc, nhan ve
    // sau tat ca voi halo toi, va tam nhan bi kep trong ban kinh 0.92
    // cua vong tron nen khong con bi cat o mep.
    c.font = '700 8.5px "ThungLung", sans-serif'; c.textAlign = 'center';
    const pendingLabels = [];
    for (const d of [curD, tarD]) {
      if (!d || pendingLabels.some((p) => p.d === d)) continue;
      let [lx, ly] = w2m(d.center[0], d.center[1]);
      const label = d.short || d.name.split(' ')[0];
      const tw = c.measureText(label).width + 8;
      // Ne nhau khi 2 tam gan nhau o che do toan canh
      for (const p of pendingLabels) {
        if (Math.abs(lx - p.x) < 46 && Math.abs(ly - p.y) < 15) ly = p.y + 15;
      }
      // Kep tam nhan vao ban kinh 0.92 cua vong (tru them nua chieu rong
      // chu de ca pill khong cham mep), dich ve phia tam khi sat mep
      const maxOff = (C - 2) * 0.92 - Math.min(14, tw / 4);
      const vx = lx - C, vy = ly - C, vl = Math.hypot(vx, vy);
      if (vl > maxOff && vl > 0) { lx = C + vx / vl * maxOff; ly = C + vy / vl * maxOff; }
      lx = Math.max(tw / 2 + 2, Math.min(S - tw / 2 - 2, lx));
      pendingLabels.push({ d, x: lx, y: ly, label, tw });
    }
    c.restore();

    // -- Nguoi choi + non huong nhin (Bac len tren ca 2 che do) --
    // Marker nho lai mot chut de bot cho nhan (loi 3)
    const [px, py] = w2m(focusPos.x, focusPos.z);
    const dirX = Math.sin(bearing), dirY = -Math.cos(bearing);
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.beginPath();
    c.moveTo(px, py);
    c.arc(px, py, 10.5, Math.atan2(dirY, dirX) - 0.42, Math.atan2(dirY, dirX) + 0.42);
    c.closePath(); c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath(); c.arc(px, py, 2.9, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#3E2723'; c.lineWidth = 1.2;
    c.beginPath(); c.arc(px, py, 2.9, 0, Math.PI * 2); c.stroke(); c.lineWidth = 1;
    // Vien vong minimap
    c.strokeStyle = 'rgba(255,207,77,0.65)'; c.lineWidth = 2;
    c.beginPath(); c.arc(C, C, C - 2, 0, Math.PI * 2); c.stroke(); c.lineWidth = 1;

    // -- VE NHAN SAU CUNG voi halo toi (tren moi marker) --
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const p of pendingLabels) {
      c.fillStyle = 'rgba(30,22,12,0.62)';
      c.beginPath(); c.roundRect(p.x - p.tw / 2, p.y - 7, p.tw, 14, 6); c.fill();
      c.font = '700 8.5px "ThungLung", sans-serif';
      c.lineWidth = 3; c.strokeStyle = 'rgba(24,16,8,0.85)';
      c.strokeText(p.label, p.x, p.y + 0.5);
      c.fillStyle = '#fff7e6';
      c.fillText(p.label, p.x, p.y + 0.5);
      c.lineWidth = 1;
    }
    // Chu Bac + nhan che do zoom: cung kep trong 0.92 ban kinh + halo
    c.fillStyle = '#ffcf4d'; c.font = '700 9px "ThungLung", sans-serif';
    c.lineWidth = 3; c.strokeStyle = 'rgba(24,16,8,0.8)';
    c.strokeText('B', C, 10);
    c.fillText('B', C, 10);
    c.fillStyle = 'rgba(255,247,230,0.9)'; c.font = '700 7.5px "ThungLung", sans-serif';
    const modeLabel = wide ? 'Toàn cảnh' : '320m';
    c.strokeText(modeLabel, C, S - 9);
    c.fillText(modeLabel, C, S - 9);
    c.lineWidth = 1; c.textBaseline = 'alphabetic';
  }
}
