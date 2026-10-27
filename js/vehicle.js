// vehicle.js — Lắp xe 4 giai đoạn trên khung flatbed-wagon + lái xe arcade.
// Phụ kiện bolt-on (lốp chunky, khung mui) là primitive — ngoại lệ duy nhất được phép;
// còn lại (wagon, ghế, đèn, thùng xăng, thùng hàng) đều là model GLB thật.
import * as THREE from 'three';
import { place, WORLD, distToRoad, colliderClearance, hardStepBlocked } from './world.js';
import { RES_LABEL } from './collect.js';

// Phase 2b: bán kính thân xe (1 vòng tròn tại tâm) + luật chặn "mềm":
// chỉ chặn khi bước mới TIẾN GẦN collider hơn (cho phép thoát ra nếu đã
// lỡ chồng lấn — ví dụ cũ: xe đỗ tại buildPad cũ (-58,8) nằm trong vùng
// collider chuồng 6.4m (7.21m < 6.4+2.2), chặn cứng sẽ kẹt xe tại chỗ.
// S4 đã dời pad sang (-55,8), cách chuồng 9.85m > 8.6m nên không còn
// chồng lấn ở gameplay thường; luật thoát tự do giữ lại cho trường hợp
// spawn/teleport chồng lấn).
export const VEHICLE_RADIUS = 2.2;
export function axisBlocked(colliders, nx, nz, ox, oz, R) {
  for (const c of colliders) {
    const dNew = colliderClearance(c, nx, nz);
    if (dNew >= R) continue;
    const dOld = colliderClearance(c, ox, oz);
    // STAGE-1 M2 (như player.js): xe ĐÃ ở trong collider thì KHÔNG còn
    // được bỏ qua collider — bước làm giảm clearance thì chặn, chỉ bước
    // làm tăng clearance (thoát ra phía gần) mới được qua. Nhờ vậy xe
    // không bao giờ lái xuyên qua tâm vật sang phía xa.
    if (dNew < dOld) return true;
  }
  return false;
}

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
  constructor(scene, masters, colliders) {
    this.scene = scene;
    this.masters = masters;
    this.colliders = colliders || [];
    this.steerJoy = 0; // Phase 2b: joystick X mobile (-1..1), main gán mỗi tick khi đang lái
    this.braking = false; // Phase 2b: main đọc để phát tiếng phanh (throttle bên main)
    this.stage = 0;              // 0..4 (4 = xong)
    this.group = new THREE.Group();
    this.group.position.copy(WORLD.buildPad);
    this.group.rotation.y = 0;   // mũi xe (local +X, nơi gắn đèn) hướng đông, sẵn sàng ra đường
    scene.add(this.group);
    this.driving = false;
    this.speed = 0;
    this.heading = 0;
    // PHYSICS (plan duyet 11:08): trang thai cam giac lai — khong phai luat choi.
    this.velAngle = 0;    // huong co so cua van toc: displacement = velAngle * speed (speed mang dau) — velAngle KHONG cong PI khi lui, xem block motionHeading.
    this.slipAngle = 0;   // goc truot = velAngle - huong chuyen dong (do duoc o test)
    this.steerSm = 0;     // goc lai lam muot (main doc de nghieng nhan vat ngoi)
    this.rollSm = 0;      // nghieng than lam muot
    this.pitchSm = 0;     // chui than lam muot
    this.accelSm = 0;     // gia toc lam muot (cho pitch)
    this.shakeT = 0;      // thoi gian rung camera con lai sau va cham
    this.wallTouched = false; // main doc roi reset — phat tieng "cup" throttle
    this.wallFbT = 0;     // M1 FIX: throttle phan hoi cham tuong (0.35s)
    this.reverseDelay = 0;    // tre ngan khi doi chieu tien<->lui
    this._prevSpeed = 0;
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
    // STAGE-1 MAJOR-2 (như player.js): chuyển tab thì keyup không tới —
    // xóa phím lái + phím ảo để xe không tự chạy tiếp khi quay lại.
    const clearKeys = () => { this.keys = {}; this.vkeys = {}; this.steerJoy = 0; };
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearKeys(); });
    window.addEventListener('pagehide', clearKeys);
  }

  // Nút chạm mobile: ui.js gọi để giả lập phím lái
  setVirtualKey(code, on) { this.vkeys[code] = !!on; }
  _key(code) { return !!(this.keys[code] || this.vkeys[code]); }

  // Phase 2b: lắp xe dùng vật liệu balo + kho cộng lại (kho ở gara không giới hạn).
  canAfford(inv, store) {
    if (this.stage >= 4) return { ok: false, missing: [] };
    const cost = STAGES[this.stage].cost;
    const missing = [];
    for (const [k, v] of Object.entries(cost)) {
      const have = (inv[k] || 0) + ((store && store[k]) || 0);
      if (have < v) missing.push(`${RES_LABEL[k]}: cần ${v}, đang có ${have}`);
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
  // Trừ balo trước, thiếu bao nhiêu trừ tiếp vào kho.
  build(inv, onBlip, store) {
    const chk = this.canAfford(inv, store);
    if (!chk.ok) return false;
    for (const [k, v] of Object.entries(chk.cost)) {
      const fromInv = Math.min(inv[k] || 0, v);
      inv[k] = (inv[k] || 0) - fromInv;
      const rest = v - fromInv;
      if (rest > 0 && store) store[k] = (store[k] || 0) - rest;
    }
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
      // V9 ROOF-RAISE (Tony chọn nâng trần, 06:10 26/10): trần cũ y=2.05
      // (đỉnh 2.085) thấp hơn đầu ngồi 2.347 + mũ 2.65 → nâng 0.65m để
      // đỉnh trần 2.735, cao hơn mũ 0.085m; cột kéo dài theo cho khớp trần.
      const canopy = new THREE.Group();
      const postGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.70, 8);
      const postMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 });
      for (const [x, z] of [[-1.5, -0.95], [-1.5, 0.95], [0.1, -0.95], [0.1, 0.95]]) {
        const p = new THREE.Mesh(postGeo, postMat);
        p.position.set(x, 1.825, z);
        p.castShadow = true;
        canopy.add(p);
      }
      this.canopyMat = new THREE.MeshStandardMaterial({ color: this.paint.color, roughness: 0.65, side: THREE.DoubleSide });
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.07, 2.25), this.canopyMat);
      roof.position.set(-0.7, 2.70, 0);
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
      // Cột cao để cờ vượt lên trên mui sơn (mui ở y ~2.70 từ v9) VÀ trên đầu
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
      // Góc đuôi-phải (local z +1,2): xe đỗ ở buildPad (-55,8) hướng đông
      // (S4: pad doi 3m ve dong khoi bien chuong) thi đuôi xe nam o
      // x≈-57, phia dong tuong dau hoi chuong (bbox chuong x -69,7..-58,3)
      // nen co khong bi tuong che; lech them sang z=9,2 thi cang chac nam
      // ngoai mat nam chuong (bbox z -4,5..8,5), nhìn thấy được.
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

  startDriving() {
    this.driving = true; this.speed = 0;
    this.velAngle = this.heading; this.slipAngle = 0;
    this.steerSm = 0; this.reverseDelay = 0; this.shakeT = 0;
    this.wallTouched = false; this.wallFbT = 0; this._prevSpeed = 0;
  }
  stopDriving() { this.driving = false; this.speed = 0; }

  // Lái arcade + camera đuổi. Trả về vị trí xe để main xử lý sự kiện (qua cổng…).
  // Phase 2c (review L1): den xe sang theo max(sunset, nightness) — truoc
  // day chi theo sunset nen dem that (sunset=0) den tat ngom.
  update(dt, camera, t, sunset, nightness = 0) {
    // hiệu ứng lắp: phồng lên mượt
    for (let i = this._anims.length - 1; i >= 0; i--) {
      const o = this._anims[i];
      o.userData._grow = Math.min(1, o.userData._grow + dt * 2.2);
      const g = o.userData._grow;
      const s = 0.01 + (1 - 0.01) * (1 - Math.pow(1 - g, 3));
      o.scale.setScalar(Math.max(0.01, s));
      if (g >= 1) { o.scale.setScalar(1); this._anims.splice(i, 1); }
    }
    for (const l of this.lights) l.intensity = Math.max(sunset, nightness) * 16;

    if (!this.driving) return;
    // Phase 2b: tốc độ theo mặt đất (đo từ polyline đường, ≤5.5m là trên đường).
    const p0 = this.group.position;
    const onRoad = distToRoad(p0.x, p0.z) <= 5.5;
    const onSand = !onRoad && p0.z >= 470 && p0.z < 490;
    const onSnow = !onRoad && p0.z < -450;
    const maxF = onRoad ? 12 : onSand ? 10.5 : 10;
    const accel = 7, brake = 11, maxR = -4;
    const decay = onSnow ? 1.2 : 2.2; // tuyết trượt: trôi lâu hơn
    const steerScale = onSnow ? 0.85 : onSand ? 0.95 : 1;
    const gas = this._key('KeyW') || this._key('ArrowUp');
    const rev = this._key('KeyS') || this._key('ArrowDown');
    this.braking = rev && this.speed > 0.5;
    // PHYSICS: tang toc theo duong cong + phanh em doan cuoi + tre doi chieu.
    // - Tang toc: manh luc khoi hanh, diu dan khi gan max: a = 8*(1-0.55*v/max)
    //   -> 0->12 m/s tren duong mat ~2.2s (do bang Playwright, khong doan).
    // - Phanh: giam toc 11, em dan duoi 1.5 m/s (he so 0.4..1) de dung khong khug.
    // - Doi chieu tien<->lui: ve gan 0 (<=0.25 m/s) roi tre 0.25s moi dao chieu
    //   — khong dao chieu tuc thoi. Nha phim thi xoa tre (khong giu).
    if (gas) {
      if (this.speed < -0.25) this.speed = Math.min(0, this.speed + brake * dt); // W khi dang lui = phanh
      else if (this.reverseDelay > 0) this.reverseDelay -= dt;
      else if (this.speed < 0) { this.speed = 0; this.reverseDelay = 0.25; }
      else this.speed += 8 * (1 - this.speed / maxF * 0.55) * dt;
    } else if (rev) {
      if (this.speed > 1.5) this.speed -= brake * dt;
      else if (this.speed > 0.25) this.speed -= brake * THREE.MathUtils.clamp(0.4 + 0.6 * (this.speed / 1.5), 0.4, 1) * dt;
      else if (this.reverseDelay > 0) this.reverseDelay -= dt;
      else if (this.speed > 0) { this.speed = 0; this.reverseDelay = 0.25; }
      else this.speed -= accel * dt; // lui
    } else {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), decay * dt); // trôi dần
      this.reverseDelay = 0;
    }
    this.speed = THREE.MathUtils.clamp(this.speed, maxR, maxF);
    // Gia toc lam muot cho pitch than xe.
    if (dt > 0) {
      const aNow = THREE.MathUtils.clamp((this.speed - this._prevSpeed) / dt, -12, 12);
      this.accelSm += (aNow - this.accelSm) * Math.min(1, dt * 8);
    }
    this._prevSpeed = this.speed;

    // PHYSICS: lai theo toc do + lam muot goc lai (mobile joystick huong
    // cung duong cong — steerJoy hoa chung vao steerIn nhu phim).
    // Toc do goc: 1.5 rad/s khi cham -> 0.55 rad/s khi 12 m/s: o 5 m/s ban
    // kinh cua ~4.5m, o 12 m/s ~21.8m (SPOKE-3 hep chi thua 0.55m).
    let joySteer = 0;
    if (Math.abs(this.steerJoy) > 0.2) joySteer = (Math.abs(this.steerJoy) - 0.2) / 0.8 * Math.sign(this.steerJoy);
    const steerIn = THREE.MathUtils.clamp(
      (this._key('KeyA') || this._key('ArrowLeft') ? 1 : 0) + (this._key('KeyD') || this._key('ArrowRight') ? -1 : 0) + joySteer, -1, 1);
    this.steerSm += (steerIn - this.steerSm) * Math.min(1, dt * 7);
    const spAbs = Math.abs(this.speed);
    if (spAbs > 0.1 && this.steerSm !== 0) {
      const rate = THREE.MathUtils.lerp(1.5, 0.55, THREE.MathUtils.clamp(spAbs / 12, 0, 1))
        * steerScale * Math.min(1, spAbs / 2);
      this.heading += this.steerSm * dt * rate * Math.sign(this.speed);
    }

    // PHYSICS: truot theo mat dat — huong van toc (velAngle) duoi theo huong
    // than xe voi toc do hoi phu thuoc do bam: co = bam (8/s), cat = it (4/s),
    // tuyet = nhieu (2.2/s). Than xe lech huong van toc 1 goc nho roi tu hoi
    // lai, khong bao gio mat kiem soat. Dung yen thi snap ve (khong truot ao).
    // FIX LUI v14: motionHeading KHONG cong PI khi lui. Ban cu: velAngle duoi
    // theo heading + PI roi nhan voi speed am = dao dau 2 lan -> lui thanh tien
    // (S -> phanh -> dung -> chay tiep ve truoc 4 m/s). Nay velAngle duoi theo
    // heading, displacement = velAngle * speed (speed mang dau) -> lui dung
    // huong nguoc heading. Tien khong doi (motionHeading = heading ca 2 ban).
    const motionHeading = this.heading;
    if (spAbs < 0.3) {
      this.velAngle = motionHeading;
      this.slipAngle = 0;
    } else {
      const grip = onSnow ? 2.2 : onSand ? 4.0 : 8.0;
      let dA = motionHeading - this.velAngle;
      dA = Math.atan2(Math.sin(dA), Math.cos(dA));
      this.velAngle += dA * Math.min(1, grip * dt);
      this.slipAngle = Math.atan2(Math.sin(this.velAngle - motionHeading), Math.cos(this.velAngle - motionHeading));
    }

    const p = this.group.position;
    // Phase 2b: thân xe = 1 vòng tròn r 2.2 tại tâm, trượt dọc tường theo
    // từng trục (X rồi Z, trục bị chặn thì giữ nguyên, trục kia vẫn đi).
    // PHYSICS: cham tuong gio co phan hoi (khong hu xe, khong tru gi):
    // giam toc 15% + rung camera 0.15s + co wallTouched de main phat "cup".
    const dx = Math.cos(this.velAngle) * this.speed * dt;
    const dz = -Math.sin(this.velAngle) * this.speed * dt;
    const R = VEHICLE_RADIUS;
    let blocked = false;
    // STAGE-1 M5: cửa chặn (hard) thì bước tổng xuyên vào là hủy cả bước
    // (xe không được trượt quanh cửa như người đi bộ) — vẫn giữ nguyên
    // luật trượt-mềm cho mọi collider khác (wall-slide chuồng đã kiểm).
    if (hardStepBlocked(this.colliders, p.x + dx, p.z + dz, p.x, p.z, R)) {
      blocked = true;
    } else {
      if (!axisBlocked(this.colliders, p.x + dx, p.z, p.x, p.z, R)) p.x += dx; else blocked = true;
      if (!axisBlocked(this.colliders, p.x, p.z + dz, p.x, p.z, R)) p.z += dz; else blocked = true;
    }
    // M1 FIX: phan hoi cham tuong CHI theo throttle 0.35s (nhu tieng thud),
    // khong phai moi tick — neu khong o 60fps xe mai tuong rot xuong
    // ~3 km/h + rung lien tuc. Giua cac nhip, xe ga lai binh thuong.
    if (this.wallFbT > 0) this.wallFbT -= dt;
    if (blocked && spAbs > 3 && this.wallFbT <= 0) {
      this.speed *= 0.85;
      this.shakeT = 0.15;
      this.wallTouched = true;
      this.wallFbT = 0.35;
    }
    p.x = THREE.MathUtils.clamp(p.x, -WORLD.bound, WORLD.bound);
    p.z = THREE.MathUtils.clamp(p.z, -WORLD.bound, WORLD.bound);
    // Biển chặn hẳn: tâm xe không qua 487.8 (= 490 - thân 2.2) để thân khỏi chìm xuống nước.
    if (p.z > 487.8) p.z = 487.8;
    p.y = 0;
    // PHYSICS: than xe song — nghieng khi cua (theo goc lai x toc do),
    // chui khi tang toc/phanh (theo gia toc lam muot). Goc nho, khong say.
    const rollTarget = THREE.MathUtils.clamp(this.steerSm * (spAbs / 12) * 0.09, -0.09, 0.09);
    this.rollSm += (rollTarget - this.rollSm) * Math.min(1, dt * 6);
    const pitchTarget = THREE.MathUtils.clamp(this.accelSm * 0.004, -0.05, 0.05);
    this.pitchSm += (pitchTarget - this.pitchSm) * Math.min(1, dt * 6);
    this.group.rotation.set(this.rollSm, this.heading, this.pitchSm);
    // Banh xe lan + banh truoc xoay theo goc lai (visual). Thu tu tires:
    // [sau-trai, TRUOC-trai, sau-phai, TRUOC-phai] (x=+1.55 la mui xe).
    if (this.tires) this.tires.forEach((t, i) => {
      t.rotation.z -= (this.speed * dt) / 0.55;
      // BEAUTY B7.2: góc bánh trước HIỂN THỊ giảm dần theo tốc độ (kiểu
      // Forza: bánh quay ít ở tốc độ cao) — CHỈ dòng visual này đổi,
      // mọi giá trị vật lý (yaw rate, trượt, tốc độ) giữ nguyên tuyệt đối.
      if (i === 1 || i === 3) t.rotation.y = this.steerSm * 0.45 * (1 - 0.4 * Math.min(1, spAbs / 12));
    });
    // Nay nhe theo toc do (mo rong rung cu, cat/tuyet hoi gap hon).
    const rough = (onSand || onSnow) ? 1.25 : 1;
    this.group.position.y = spAbs > 0.5 ? Math.sin(t * 26) * 0.012 * rough * (0.5 + 0.5 * spAbs / 12) : 0;

    // Camera đuổi mềm phía sau xe. BUG CŨ (sửa ở 2b): bản trước dùng
    // addScaledVector(back, -8.5) = đặt camera TRƯỚC mũi xe (nhìn xe chạy
    // về phía mình, không thấy đường phía trước) trong khi comment ghi
    // "phía sau xe". Bản này đặt đúng phía sau (+8.5) và kéo gần khi
    // bị tường chắn (tối thiểu 3m, cùng cách tính segment-circle như
    // player._applyCam).
    const back = new THREE.Vector3(-Math.cos(this.heading), 0, Math.sin(this.heading));
    let camDist = 8.5;
    for (const c of this.colliders) {
      const segX = back.x * 8.5, segZ = back.z * 8.5;
      const len2 = segX * segX + segZ * segZ;
      let tt = len2 ? ((c.x - p.x) * segX + (c.z - p.z) * segZ) / len2 : 0;
      tt = Math.max(0, Math.min(1, tt));
      const cx = p.x + segX * tt, cz = p.z + segZ * tt;
      const d = Math.hypot(c.x - cx, c.z - cz);
      if (d < c.r + 0.4) {
        // BEAUTY B5: như camera đi bộ — dùng entry (điểm vào collider)
        // thay vì điểm gần nhất trừ 0,3m, và bỏ sàn cứng 3m: camera dừng
        // ở entry − 0,2m, sàn tuyệt đối 0,5m. Cách cũ vẫn đẩy camera vào
        // vật khi xe đỗ sát vật đặc (điểm gần nhất có thể nằm trong
        // collider). Camera lái đã lerp mềm (dt×3,2) nên không cần thêm
        // lerp trở về như camera đi bộ.
        const entry = Math.max(0, tt * 8.5 - Math.sqrt(Math.max(0, (c.r + 0.4) * (c.r + 0.4) - d * d)));
        camDist = Math.min(camDist, Math.max(0.5, entry - 0.2));
      }
    }
    const camTarget = p.clone().addScaledVector(back, camDist).add(new THREE.Vector3(0, 3.6, 0));
    // PHYSICS: rung camera 0.15s khi cham tuong (bien do nho, giam dan).
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const s = 0.12 * Math.max(0, this.shakeT / 0.15);
      camTarget.x += (Math.random() - 0.5) * s;
      camTarget.y += (Math.random() - 0.5) * s;
    }
    camera.position.lerp(camTarget, Math.min(1, dt * 3.2));
    camera.lookAt(p.x, p.y + 1.3, p.z);
  }
}
