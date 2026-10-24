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
    this._anims = [];            // hiệu ứng scale-in khi lắp
    this.lights = [];
    this.keys = {};
    document.addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    document.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
  }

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
    const s = this.stage;

    if (s === 0) {
      // Model wagon trục dài nằm trên Z (raw 1.27×0.98×3.63) trong khi xe thiết kế
      // mũi hướng +X (đèn x=+2.25, lốp ±1.55/±1.05) → xoay 90° cho trục dài về +X.
      const wagon = this._addLocal('flatbed-wagon', { size: 4.6, mode: 'footprint', rotY: Math.PI / 2 });
      if (wagon) { this.wagon = wagon; this._animateIn(wagon); }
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
        this._animateIn(t);
      }
    } else if (s === 2) {
      const seat = this._addLocal('bench-01', { size: 1.7, mode: 'footprint', x: -0.9, y: 0.95, z: 0, rotY: Math.PI / 2 });
      if (seat) this._animateIn(seat);
      for (const zz of [-0.85, 0.85]) {
        const lamp = this._addLocal('harvest-lantern', { size: 0.55, mode: 'height', x: 2.25, y: 0.75, z: zz });
        if (lamp) this._animateIn(lamp);
        const l = new THREE.PointLight(0xffb45c, 0, 10, 1.8);
        l.position.set(2.35, 1.05, zz);
        this.group.add(l);
        this.lights.push(l);
      }
    } else if (s === 3) {
      const tank = this._addLocal('barrel', { size: 1.0, mode: 'height', x: 0.9, y: 0.95, z: -0.75 });
      if (tank) this._animateIn(tank);
      const cargo = this._addLocal('crate-01', { size: 0.95, mode: 'footprint', x: 1.15, y: 0.95, z: 0.55 });
      if (cargo) this._animateIn(cargo);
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
      this._animateIn(canopy);
    }

    this.stage++;
    if (onBlip) onBlip(this.stage);
    return true;
  }

  setPaint(paint) {
    this.paint = paint;
    if (this.canopyMat) this.canopyMat.color.setHex(paint.color);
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
    if (this.keys['KeyW'] || this.keys['ArrowUp']) this.speed += accel * dt;
    else if (this.keys['KeyS'] || this.keys['ArrowDown']) this.speed -= (this.speed > 0.5 ? brake : accel) * dt;
    else this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 2.2 * dt); // trôi dần
    this.speed = THREE.MathUtils.clamp(this.speed, maxR, maxF);

    const steerIn = (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0) + (this.keys['KeyD'] || this.keys['ArrowRight'] ? -1 : 0);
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
