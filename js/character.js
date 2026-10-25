// character.js — Nhân vật chính V4 (pha 2c): Rifleman, Gobkit CC0.
// Tony chot 20:14 24/10 (balo quan dung nau, thay Casual_Male).
// File models/rifleman.glb (1 mesh, 13 xuong, 7 clip: Idle/Walk/Run/
// Attack/Hit/Death/Special). Scale QUA GROUP CHA (khong scale armature:
// scale cua armature bi animation key reset — xem REPORT nhan vat).
// Chieu cao chuan hoa ve 1.7m bang Box3 tu the bind (do duoc ~0.137-0.143
// don vi → he so ~12x, khop bao cao ~12.4).
// Anh xa clip (gobkit khong co Walk_Carry/PickUp/SitDown rieng):
//   Walk_Carry -> Walk, PickUp -> Special, SitDown (ngoi xe) -> Idle,
//   chay nhanh -> Run that (khong tua nhanh Walk nhu V3 nua).
import * as THREE from 'three';

const TARGET_HEIGHT = 1.7;
// Model quay mặt về +Z trong không gian GLB (giong Casual V3):
// hướng di chuyển (-sin yaw, -cos yaw) cần rotation.y = yaw + FACE_OFFSET.
// (Kiem chung bang anh chup goc thu ba o pha 2c: thay balo tu sau la dung.)
const FACE_OFFSET = Math.PI;
const SEAT_LOCAL = new THREE.Vector3(-0.9, 0.95, 0); // ghế xe, trùng bench-01 của vehicle.js
const PICK_DURATION = 1.1; // Special ~1.1s (tuong duong PickUp cu 31 frame @30fps)
const CARRY_DURATION = 5;  // ôm vật liệu vài giây sau khi nhặt
const CLIP_MAP = {
  Idle: 'Idle', Walk: 'Walk', Run: 'Run',
  Walk_Carry: 'Walk', PickUp: 'Special', SitDown: 'Idle',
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
  }

  async load() {
    try {
      const gltf = await this.loader.loadAsync('./models/rifleman.glb');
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
      console.warn('[character] Không nạp được rifleman.glb — chơi tiếp góc thứ nhất.', e?.message || e);
    }
  }

  // Gọi khi nhặt đồ: Special rồi ôm vật liệu một lúc khi di chuyển.
  notePickup() {
    this.pickUntil = this.time + PICK_DURATION;
    this.carryUntil = this.time + CARRY_DURATION;
  }

  setFirstPerson(on) { this.firstPerson = !!on; }

  setOnVehicle(vehicle) {
    if (!this.loaded || this.onVehicle || !vehicle) return;
    this.onVehicle = true;
    this.group.parent?.remove(this.group);
    vehicle.group.add(this.group);
    this.group.position.copy(SEAT_LOCAL);
    // Mặt hướng mũi xe (local +X): model +Z xoay FACE_OFFSET - PI/2.
    this.group.rotation.set(0, FACE_OFFSET - Math.PI / 2, 0);
  }

  setOnFoot() {
    if (!this.loaded || !this.onVehicle) return;
    this.onVehicle = false;
    this.group.parent?.remove(this.group);
    this.scene.add(this.group);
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
    if (prev && prev !== a) prev.crossFadeTo(a, 0.15, false);
    this.current = a;
  }

  // Menu/pause: đứng Idle tại chỗ (hoặc ngồi yên nếu đang tạm dừng giữa lúc lái),
  // mixer vẫn chạy cho nhân vật "sống". Menu luôn tốc độ thường (không chạy nhanh).
  updateMenu(dt, pos, yaw) {
    if (!this.loaded) return;
    this.playRate = 1;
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
  // Special/Idle luon toc do thuong.
  update(dt, { pos, yaw, moving, driving, sprinting }) {
    if (!this.loaded) return;
    this.time += dt;
    this.group.visible = !this.firstPerson || driving;
    if (driving) {
      this.playRate = 1;
      this._play('SitDown', true);
    } else {
      if (this.onVehicle) this.setOnFoot();
      this.group.position.set(pos.x, 0, pos.z);
      this.group.rotation.y = yaw + FACE_OFFSET;
      if (this.time < this.pickUntil) { this.playRate = 1; this._play('PickUp', false); }
      else if (moving) {
        this.playRate = 1;
        if (sprinting) this._play('Run', true);
        else this._play(this.time < this.carryUntil ? 'Walk_Carry' : 'Walk', true);
      } else { this.playRate = 1; this._play('Idle', true); }
    }
    if (this.mixer) this.mixer.update(dt * this.playRate);
  }
}
