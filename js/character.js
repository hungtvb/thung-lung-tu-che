// character.js — Nhân vật chính v10: Lữ khách Thung Lũng v2, làm lại từ đầu
// bằng CharMorph base Vitruvian CC0 + stylize anime (Tony phán v1 "chỉ 30%,
// khối ghép", lệnh research rồi làm lại 06:15 26/10; v2 MATCH sau vòng sửa).
// File models/lu-khach-thung-lung-v2.glb (47 mesh, 188 xương DEF, 6 clip NATIVE:
// Idle/Walk/Run/PickUp/Walk_Carry/SitDown — tên khớp đúng CLIP_MAP, không map tạm).
// Scale QUA GROUP CHA (khong scale armature: scale cua armature bi
// animation key reset). Chieu cao chuan hoa ve 1.7m bang Box3 tu the bind
// (model đã đúng 1.7m thật nên hệ số ~1.0, như v1).
// Clip native, SitDown kiêm tư thế ngồi lái (brief cho phép).
// v1 (lu-khach-thung-lung.glb) và rifleman.glb giữ lại trong repo làm fallback.
import * as THREE from 'three';

const TARGET_HEIGHT = 1.7;
// Model quay mặt về +Z trong không gian GLB (giong Casual V3):
// hướng di chuyển (-sin yaw, -cos yaw) cần rotation.y = yaw + FACE_OFFSET.
// (Kiem chung bang anh chup goc thu ba o pha 2c: thay balo tu sau la dung.)
const FACE_OFFSET = Math.PI;
const SEAT_LOCAL = new THREE.Vector3(-0.9, 0.95, 0); // ghế xe, trùng bench-01 của vehicle.js
const PICK_DURATION = 1.1; // PickUp native đo lại 0.000→1.100s trong GLB
const CARRY_DURATION = 5;  // ôm vật liệu vài giây sau khi nhặt
const CLIP_MAP = {
  Idle: 'Idle', Walk: 'Walk', Run: 'Run',
  Walk_Carry: 'Walk_Carry', PickUp: 'PickUp', SitDown: 'SitDown',
};

export class Character {
  constructor(scene, loader) {
    this.scene = scene;
    this.loader = loader;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    // Nhom scale rieng: scale o day, model ben trong giu scale 1 — key
    // animation khong bao gio cham toi scale cua nhom cha.
    this.scaleGroup = new THREE.Group();
    this.group.add(this.scaleGroup);
    this.mixer = null;
    this.actions = {};
    this.current = null;
    this.loaded = false;
    this.loadError = null;
    this.time = 0;
    this.playRate = 1;
    this.firstPerson = false;
    this.onVehicle = false;
    this.pickUntil = 0;
    this.carryUntil = 0;
    // PHYSICS: xoay muot + chuyen tu the muot (khong nhay hinh).
    this.faceYaw = null;   // goc mat tuyet doi (atan2 cua huong di chuyen)
    this.mountAnim = null; // {t, dur, fromPos, fromRotY, toPos, toRotY}
    this.leanSm = 0;       // nghieng khi ngoi xe, lam muot
  }

  // Noi suy goc theo cung ngan nhat (tranh quay vong 360 do).
  _turnToward(cur, target, rate, dt) {
    let d = target - cur;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return cur + d * Math.min(1, rate * dt);
  }

  async load() {
    try {
      const gltf = await this.loader.loadAsync('./models/lu-khach-thung-lung-v2.glb');
      const model = gltf.scene;
      // Chuẩn hoá chiều cao về 1,7m theo Box3 tư thế bind.
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const h = box.max.y - box.min.y;
      if (h > 0) this.scaleGroup.scale.setScalar(TARGET_HEIGHT / h);
      // Căn chân về y=0, tâm x/z về 0 để group xoay quanh trục thân.
      // (Chi doi position cua model — khong scale model truc tiep.)
      model.updateMatrixWorld(true);
      const box2 = new THREE.Box3().setFromObject(model);
      model.position.set(
        -(box2.min.x + box2.max.x) / 2,
        -box2.min.y,
        -(box2.min.z + box2.max.z) / 2
      );
      model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scaleGroup.add(model);
      this.mixer = new THREE.AnimationMixer(model);
      for (const clip of gltf.animations) {
        this.actions[clip.name] = this.mixer.clipAction(clip);
      }
      this.loaded = true;
      this._play('Idle', true);
    } catch (e) {
      this.loadError = e;
      console.warn('[character] Không nạp được lu-khach-thung-lung-v2.glb — chơi tiếp góc thứ nhất.', e?.message || e);
    }
  }

  // Gọi khi nhặt đồ: PickUp rồi ôm vật liệu một lúc khi di chuyển.
  notePickup() {
    this.pickUntil = this.time + PICK_DURATION;
    this.carryUntil = this.time + CARRY_DURATION;
  }

  setFirstPerson(on) { this.firstPerson = !!on; }

  setOnVehicle(vehicle) {
    if (!this.loaded || this.onVehicle || !vehicle) return;
    this.onVehicle = true;
    // PHYSICS: len xe muot — ghi tu the hien tai (doi sang toa do local
    // cua xe) roi noi suy 0.35s ve ghe, thay vi nhay hinh 1 frame.
    this.scene.updateMatrixWorld(true);
    const fromPos = vehicle.group.worldToLocal(this.group.position.clone());
    let fromRotY = this.group.rotation.y;
    const seatYaw = FACE_OFFSET - Math.PI / 2;
    let toRotY = fromRotY + Math.atan2(Math.sin(seatYaw - fromRotY), Math.cos(seatYaw - fromRotY));
    this.group.parent?.remove(this.group);
    vehicle.group.add(this.group);
    this.mountAnim = { t: 0, dur: 0.35, fromPos, fromRotY, toPos: SEAT_LOCAL.clone(), toRotY };
    this.group.position.copy(fromPos);
    this.group.rotation.set(0, fromRotY, 0);
  }

  setOnFoot() {
    if (!this.loaded || !this.onVehicle) return;
    this.onVehicle = false;
    // PHYSICS: xuong xe muot — ghi vi tri the gioi hien tai roi noi suy
    // 0.35s ve vi tri nguoi choi (lay o frame update dau tien).
    this.scene.updateMatrixWorld(true);
    const fromWorld = this.group.getWorldPosition(new THREE.Vector3());
    const fromRotY = this.group.rotation.y;
    this.group.parent?.remove(this.group);
    this.scene.add(this.group);
    this.mountAnim = { t: 0, dur: 0.35, fromPos: fromWorld, fromRotY, toPos: null, toRotY: null };
    this.group.position.copy(fromWorld);
    this.group.rotation.set(0, fromRotY, 0);
  }

  _play(name, loop) {
    const real = CLIP_MAP[name] || name;
    const a = this.actions[real] || this.actions['Idle'];
    if (!a || this.current === a) return;
    const prev = this.current;
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    a.clampWhenFinished = !loop;
    a.play();
    // PHYSICS: blend 0.25s (was 0.15) cho dung -> di -> chay khong nhay hinh.
    if (prev && prev !== a) prev.crossFadeTo(a, 0.25, false);
    this.current = a;
  }

  // Menu/pause: đứng Idle tại chỗ (hoặc ngồi yên nếu đang tạm dừng giữa lúc lái),
  // mixer vẫn chạy cho nhân vật "sống". Menu luôn tốc độ thường (không chạy nhanh).
  updateMenu(dt, pos, yaw) {
    if (!this.loaded) return;
    this.playRate = 1;
    this.mountAnim = null; // menu dat tu the truc tiep, khong tranh voi anim
    this.time += dt;
    if (!this.onVehicle) {
      this.group.position.set(pos.x, 0, pos.z);
      this.group.rotation.y = yaw + FACE_OFFSET;
    }
    this.group.visible = !this.firstPerson || this.onVehicle;
    this._play(this.onVehicle ? 'SitDown' : 'Idle', true);
    if (this.mixer) this.mixer.update(dt * this.playRate);
  }

  // V4: sprinting -> clip Run that (gobkit co Run), khong tua Walk 1.5x nua.
  // PickUp/Idle luon toc do thuong.
  // PHYSICS: xoay muot theo huong di chuyen that (moveX/moveZ tu player),
  // toc do animation khop toc do di chuyen that (chan buoc khop nhip buoc
  // chan o main — buoc chan tinh theo quang duong, khong theo gio).
  update(dt, { pos, yaw, moving, driving, sprinting, moveX, moveZ, speed, lean }) {
    if (!this.loaded) return;
    this.time += dt;
    this.group.visible = !this.firstPerson || driving;
    if (driving) {
      // Ngồi trên xe: anim len/xuong xe (neu co) hoac ghe + nghieng nhe theo cua.
      if (this.mountAnim) {
        const a = this.mountAnim;
        a.t += dt / a.dur;
        const k = Math.min(1, a.t);
        const e = k * k * (3 - 2 * k); // smoothstep
        this.group.position.lerpVectors(a.fromPos, a.toPos, e);
        this.group.rotation.set(0, a.fromRotY + (a.toRotY - a.fromRotY) * e, 0);
        if (a.t >= 1) this.mountAnim = null;
      } else {
        this.group.position.copy(SEAT_LOCAL);
        const leanTarget = THREE.MathUtils.clamp((lean || 0) * 0.06, -0.06, 0.06);
        this.leanSm += (leanTarget - this.leanSm) * Math.min(1, dt * 6);
        this.group.rotation.set(0, FACE_OFFSET - Math.PI / 2, this.leanSm);
      }
      this.playRate = 1;
      this._play('SitDown', true);
    } else {
      if (this.onVehicle) this.setOnFoot();
      if (this.mountAnim) {
        // XUONG XE: frame dau lay dich (vi tri + huong nguoi choi hien tai).
        const a = this.mountAnim;
        if (!a.toPos) {
          a.toPos = new THREE.Vector3(pos.x, 0, pos.z);
          const face = (moveX || moveZ) ? Math.atan2(moveX || 0, moveZ || 0) : yaw + FACE_OFFSET;
          a.toRotY = a.fromRotY + Math.atan2(Math.sin(face - a.fromRotY), Math.cos(face - a.fromRotY));
          this.faceYaw = face;
        } else {
          // M4 FIX: nguoi choi van di duoc trong 0.35s anim (player.enabled
          // = true ngay khi xuong xe) — dich cu dong bang o frame dau se
          // gay nhay hinh o cuoi anim. Chi cap nhat DIC moi frame theo vi
          // tri that (het anim nhan vat dung dung cho nguoi choi); huong
          // mat GIU NGUYEN toRotY frame dau — duoi theo huong di that o
          // day se lam toRotY nhay khi doi huong (moveDir lat qua 0) va
          // keo theo rendered rotation nhay theo (e x Delta). Het anim,
          // nhanh thuong xoay muot 10/s ve huong di hien tai.
          a.toPos.set(pos.x, 0, pos.z);
        }
        a.t += dt / a.dur;
        const k = Math.min(1, a.t);
        const e = k * k * (3 - 2 * k);
        this.group.position.lerpVectors(a.fromPos, a.toPos, e);
        this.group.rotation.set(0, a.fromRotY + (a.toRotY - a.fromRotY) * e, 0);
        if (a.t >= 1) { this.mountAnim = null; this.faceYaw = a.toRotY; }
      } else {
        this.group.position.set(pos.x, 0, pos.z);
        if (moveX !== undefined && moveZ !== undefined && (moveX !== 0 || moveZ !== 0) && moving) {
          // Dang di chuyen: mat theo huong di chuyen, xoay muot 10/s (khong
          // ngoat, nhat la khi doi huong dot ngot bang joystick mobile).
          const target = Math.atan2(moveX, moveZ);
          this.faceYaw = this.faceYaw === null ? target : this._turnToward(this.faceYaw, target, 10, dt);
          this.group.rotation.y = this.faceYaw;
        } else if (moveX !== undefined) {
          // Dung yen: xoay cham (4/s) ve huong camera, khong bat ve ngay.
          const target = yaw + FACE_OFFSET;
          this.faceYaw = this.faceYaw === null ? target : this._turnToward(this.faceYaw, target, 4, dt);
          this.group.rotation.y = this.faceYaw;
        } else {
          this.group.rotation.y = yaw + FACE_OFFSET; // fallback (khong co moveDir)
        }
      }
      if (this.time < this.pickUntil) { this.playRate = 1; this._play('PickUp', false); }
      else if (moving) {
        // Toc do animation khop toc do that: Walk ~5.2 m/s, Run ~8.32 m/s.
        const spd = speed || 0;
        this.playRate = sprinting
          ? THREE.MathUtils.clamp(spd / 8.32, 0.8, 1.3)
          : THREE.MathUtils.clamp(spd / 5.2, 0.7, 1.3);
        if (sprinting) this._play('Run', true);
        else this._play(this.time < this.carryUntil ? 'Walk_Carry' : 'Walk', true);
      } else { this.playRate = 1; this._play('Idle', true); }
    }
    if (this.mixer) this.mixer.update(dt * this.playRate);
  }
}
