// vehicle.js — Lắp xe 4 giai đoạn trên khung flatbed-wagon + lái xe arcade.
// Phụ kiện bolt-on (lốp chunky, khung mui) là primitive — ngoại lệ duy nhất được phép;
// còn lại (wagon, ghế, đèn, thùng xăng, thùng hàng) đều là model GLB thật.
import * as THREE from 'three';
import { place, WORLD } from './world.js';
import { RES_LABEL } from './collect.js';

export const STAGES = [
  { name: 'Khung xe', cost: { wood: 6 }, desc: 'Dựng khung sàn xe tải nhỏ từ gỗ rừng.' },
  { name: 'Bánh xe', cost: { tire: 4, scrap: 2 }, desc: 'Lắp 4 bánh lốp chunky + trục sắt vụn.' },
  { name: 'Ghế & đèn', cost: { scrap: 3, wood: 2 }, desc: 'Ghế ngồi, 2 đèn lồng trước — sẵn sàng chạy tối.' },
  { name: 'Thùng xăng & sơn', cost: { scrap: 3 }, desc: 'Thùng xăng phuy, thùng hàng và mui sơn màu tự chọn.' },
];

export const PAINTS = [
  { color: 0xc0392b, name: 'Đỏ táo' },
  { color: 0xe67e22, name: 'Vàng bí ngô' },
  { color: 0x8e44ad, name: 'Tím hoa' },
];

export class Vehicle {
  constructor(scene, masters) {
    this.scene = scene;
    this.masters = masters;
    this.stage = 0;              // 0..4 (4 = xong)
    this.group = new THREE.Group();
    this.group.position.copy(WORLD.buildPad);
    this.group.rotation.y = 0;   // mũi xe (local +X, nơi gắn đèn) hướng đông, sẵn sàng ra đường
    scene.add(this.group);
    this.driving = false;
    this.speed = 0;
    this.heading = 0;
    this.paint = PAINTS[0];
    // V3 Wave 2: cờ xe — phụ kiện bolt-on (primitive), mở khóa khi đủ
    // FLAG_UNLOCK_COUNT vật phẩm khu. Chỉ hiện khi xe đã có khung (stage>=1).
    this.flagUnlocked = false;
    this.flagGroup = null;
    this._anims = [];            // hiệu ứng scale-in khi lắp
    this.lights = [];
    this.keys = {};
    this.vkeys = {};   // phím ảo mobile (nút GA/PHANH trên màn hình)
    document.addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    document.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
  }

  // Nút chạm mobile: ui.js gọi để giả lập phím lái
  setVirtualKey(code, on) { this.vkeys[code] = !!on; }
  _key(code) { return !!(this.keys[code] || this.vkeys[code]); }

  canAfford(inv) {
    if (this.stage >= 4) return { ok: false, missing: [] };
    const cost = STAGES[this.stage].cost;
    const missing = [];
    for (const [k, v] of Object.entries(cost)) {
      if ((inv[k] || 0) < v) missing.push(`${RES_LABEL[k]}: cần ${v}, đang có ${inv[k] || 0}`);
    }
    return { ok: missing.length === 0, missing, cost };
  }

  _animateIn(obj) {
    obj.userData._grow = 0;
    obj.scale.setScalar(0.01);
    this._anims.push(obj);
  }

  _addLocal(slug, cfg) {
    const g = place(this.masters[slug], { slug, x: 0, z: 0, ...cfg });
    if (!g) return null;
    g.position.set(cfg.x || 0, cfg.y || 0, cfg.z || 0);
    g.rotation.y = cfg.rotY || 0;
    this.group.add(g);
    return g;
  }

  // Lắp giai đoạn kế tiếp. Trả về true nếu lắp được.
  build(inv, onBlip) {
    const chk = this.canAfford(inv);
    if (!chk.ok) return false;
    for (const [k, v] of Object.entries(chk.cost)) inv[k] -= v;
    this._applyStageVisual(this.stage, true);
    this.stage++;
    this._refreshFlag();
    if (onBlip) onBlip(this.stage);
    return true;
  }

  // Dựng hình của 1 giai đoạn (0..3). animate=true thì có hiệu ứng phồng lên;
  // restore dùng animate=false để hiện ngay. KHÔNG trừ vật liệu ở đây.
  _applyStageVisual(s, animate = true) {
    const anim = (o) => { if (o && animate) this._animateIn(o); };

    if (s === 0) {
      // Model wagon trục dài nằm trên Z (raw 1.27×0.98×3.63) trong khi xe thiết kế
      // mũi hướng +X (đèn x=+2.25, lốp ±1.55/±1.05) → xoay 90° cho trục dài về +X.
      const wagon = this._addLocal('flatbed-wagon', { size: 4.6, mode: 'footprint', rotY: Math.PI / 2 });
      if (wagon) { this.wagon = wagon; anim(wagon); }
    } else if (s === 1) {
      // 4 lốp chunky: torus + trụ, bolt vào 4 góc sàn xe
      const tireGeo = new THREE.TorusGeometry(0.42, 0.17, 10, 20);
      const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.36, 12);
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.95 });
      const hubMat = new THREE.MeshStandardMaterial({ color: 0xb9a06a, roughness: 0.6, metalness: 0.4 });
      this.tires = [];
      for (const [x, z] of [[-1.55, -1.05], [1.55, -1.05], [-1.55, 1.05], [1.55, 1.05]]) {
        const t = new THREE.Group();
        const ring = new THREE.Mesh(tireGeo, tireMat);
        const hub = new THREE.Mesh(hubGeo, hubMat);
        hub.rotation.x = Math.PI / 2;
        ring.castShadow = hub.castShadow = true;
        t.add(ring, hub);
        t.position.set(x, 0.56, z);
        this.group.add(t);
        this.tires.push(t);
        anim(t);
      }
    } else if (s === 2) {
      const seat = this._addLocal('bench-01', { size: 1.7, mode: 'footprint', x: -0.9, y: 0.95, z: 0, rotY: Math.PI / 2 });
      if (seat) anim(seat);
      for (const zz of [-0.85, 0.85]) {
        const lamp = this._addLocal('harvest-lantern', { size: 0.55, mode: 'height', x: 2.25, y: 0.75, z: zz });
        if (lamp) anim(lamp);
        const l = new THREE.PointLight(0xffb45c, 0, 10, 1.8);
        l.position.set(2.35, 1.05, zz);
        this.group.add(l);
        this.lights.push(l);
      }
    } else if (s === 3) {
      const tank = this._addLocal('barrel', { size: 1.0, mode: 'height', x: 0.9, y: 0.95, z: -0.75 });
      if (tank) anim(tank);
      const cargo = this._addLocal('crate-01', { size: 0.95, mode: 'footprint', x: 1.15, y: 0.95, z: 0.55 });
      if (cargo) anim(cargo);
      // Mui xe: 4 cột mảnh + tấm vải sơn màu người chơi chọn (primitive — phụ kiện bolt-on)
      const canopy = new THREE.Group();
      const postGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.05, 8);
      const postMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 });
      for (const [x, z] of [[-1.5, -0.95], [-1.5, 0.95], [0.1, -0.95], [0.1, 0.95]]) {
        const p = new THREE.Mesh(postGeo, postMat);
        p.position.set(x, 1.5, z);
        p.castShadow = true;
        canopy.add(p);
      }
      this.canopyMat = new THREE.MeshStandardMaterial({ color: this.paint.color, roughness: 0.65, side: THREE.DoubleSide });
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.07, 2.25), this.canopyMat);
      roof.position.set(-0.7, 2.05, 0);
      roof.castShadow = true;
      canopy.add(roof);
      this.group.add(canopy);
      anim(canopy);
    }
  }

  setPaint(paint) {
    this.paint = paint;
    if (this.canopyMat) this.canopyMat.color.setHex(paint.color);
  }

  // V3 Wave 2: cờ xe gắn đuôi (mũi xe local +X nên đuôi là -X).
  setFlagVisible(on) {
    this.flagUnlocked = !!on;
    this._refreshFlag();
  }

  _refreshFlag() {
    if (!this.flagGroup) {
      const g = new THREE.Group();
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 });
      // Cột cao để cờ vượt lên trên mui sơn (mui ở y ~2.05) VÀ trên đầu
      // nhân vật ngồi (đỉnh đầu ~2,65): camera lái thấp, cờ thấp hơn sẽ bị
      // nhân vật + thùng xe che gần hết (đã đo bằng ảnh crop).
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 8), poleMat);
      pole.position.y = 1.3;
      pole.castShadow = true;
      const flagMat = new THREE.MeshStandardMaterial({ color: 0xffcf4d, roughness: 0.7, side: THREE.DoubleSide });
      // Cờ ngang theo Z (không phải dọc theo X): nhìn dọc trục xe thấy
      // nguyên mặt cờ; để dọc X thì chỉ thấy mép cờ 0,03.
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.6, 1.0), flagMat);
      flag.position.set(0, 2.2, 0);
      flag.castShadow = true;
      g.add(pole, flag);
      // Góc đuôi-phải (local z +1,2): xe đỗ ở buildPad (-58,8) hướng đông
      // thì đuôi chính giữa (z=8) nằm TRONG bbox chuồng đỏ (x -69,7..-58,3,
      // z -4,5..8,5) nên cờ bị tường đầu hồi che khuất; lệch sang z=9,2 thì
      // nằm ngoài mặt nam chuồng, nhìn thấy được (đã đo bbox thật).
      g.position.set(-2.0, 1.0, 1.2);
      this.group.add(g);
      this.flagGroup = g;
    }
    this.flagGroup.visible = this.flagUnlocked && this.stage >= 1;
  }

  // V2 save: xuat trang thai xe (+ cờ xe V3 Wave 2)
  exportState() {
    return {
      stage: this.stage,
      flagUnlocked: this.flagUnlocked,
      paint: { color: this.paint.color, name: this.paint.name },
      pos: { x: +this.group.position.x.toFixed(2), z: +this.group.position.z.toFixed(2) },
      heading: +this.heading.toFixed(4),
    };
  }

  // V2 save: khoi phuc xe — dung lai cac giai doan da lap ma KHONG tru vat lieu
  restore(data) {
    if (!data) return;
    const target = Math.max(0, Math.min(4, data.stage || 0));
    if (data.paint) {
      const p = PAINTS.find((x) => x.color === data.paint.color) || { color: data.paint.color, name: data.paint.name || 'Mau tuy chon' };
      this.paint = p;
    }
    while (this.stage < target) {
      this._applyStageVisual(this.stage, false);
      this.stage++;
    }
    if (data.flagUnlocked) this.setFlagVisible(true);
    else this._refreshFlag();
    if (data.pos) {
      this.group.position.set(data.pos.x || 0, 0, data.pos.z || 0);
    }
    if (typeof data.heading === 'number') {
      this.heading = data.heading;
      this.group.rotation.y = this.heading;
    }
  }

  get pos() { return this.group.position; }
  get built() { return this.stage >= 4; }

  startDriving() { this.driving = true; this.speed = 0; }
  stopDriving() { this.driving = false; this.speed = 0; }

  // Lái arcade + camera đuổi. Trả về vị trí xe để main xử lý sự kiện (qua cổng…).
  update(dt, camera, t, sunset) {
    // hiệu ứng lắp: phồng lên mượt
    for (let i = this._anims.length - 1; i >= 0; i--) {
      const o = this._anims[i];
      o.userData._grow = Math.min(1, o.userData._grow + dt * 2.2);
      const g = o.userData._grow;
      const s = 0.01 + (1 - 0.01) * (1 - Math.pow(1 - g, 3));
      o.scale.setScalar(Math.max(0.01, s));
      if (g >= 1) { o.scale.setScalar(1); this._anims.splice(i, 1); }
    }
    for (const l of this.lights) l.intensity = sunset * 16;

    if (!this.driving) return;
    const accel = 7, brake = 11, maxF = 12, maxR = -4;
    if (this._key('KeyW') || this._key('ArrowUp')) this.speed += accel * dt;
    else if (this._key('KeyS') || this._key('ArrowDown')) this.speed -= (this.speed > 0.5 ? brake : accel) * dt;
    else this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 2.2 * dt); // trôi dần
    this.speed = THREE.MathUtils.clamp(this.speed, maxR, maxF);

    const steerIn = (this._key('KeyA') || this._key('ArrowLeft') ? 1 : 0) + (this._key('KeyD') || this._key('ArrowRight') ? -1 : 0);
    if (Math.abs(this.speed) > 0.1 && steerIn !== 0) {
      this.heading += steerIn * dt * 1.15 * Math.sign(this.speed) * Math.min(1, Math.abs(this.speed) / 5);
    }
    const p = this.group.position;
    // Hướng tiến = local +X sau khi xoay heading quanh Y: (cos h, 0, -sin h)
    p.x += Math.cos(this.heading) * this.speed * dt;
    p.z += -Math.sin(this.heading) * this.speed * dt;
    p.x = THREE.MathUtils.clamp(p.x, -WORLD.bound, WORLD.bound);
    p.z = THREE.MathUtils.clamp(p.z, -WORLD.bound, WORLD.bound);
    p.y = 0;
    this.group.rotation.y = this.heading;
    // bánh xe lăn
    if (this.tires) for (const t of this.tires) t.rotation.z -= (this.speed * dt) / 0.55;
    // rung nhẹ theo tốc độ
    this.group.position.y = Math.abs(this.speed) > 0.5 ? Math.sin(t * 26) * 0.012 * Math.abs(this.speed) / 12 : 0;

    // Camera đuổi mềm phía sau xe
    const back = new THREE.Vector3(-Math.cos(this.heading), 0, Math.sin(this.heading));
    const camTarget = p.clone().addScaledVector(back, -8.5).add(new THREE.Vector3(0, 3.6, 0));
    camera.position.lerp(camTarget, Math.min(1, dt * 3.2));
    camera.lookAt(p.x, p.y + 1.3, p.z);
  }
}
