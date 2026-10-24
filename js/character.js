// character.js — Nhân vật chính V3 (Wave 1): Casual_Male, Quaternius CC0.
// Nạp GLB models/casual-male.glb (convert từ FBX bằng Blender, ép Alpha = 1,
// 11 clip animation nhúng: Idle/Walk/Walk_Carry/PickUp/SitDown/StandUp...).
// State machine: đứng yên -> Idle, di chuyển -> Walk, di chuyển ngay sau khi
// nhặt -> Walk_Carry, đang nhặt -> PickUp, lên xe -> SitDown.
// playRate chuẩn bị cho chạy nhanh Wave 2 (Walk phát 1,5×) — Wave 1 giữ 1.
import * as THREE from 'three';

const TARGET_HEIGHT = 1.7;
// Model quay mặt về +Z trong không gian GLB (kiểm chứng bằng ảnh chụp V3W1):
// hướng di chuyển (-sin yaw, -cos yaw) cần rotation.y = yaw + FACE_OFFSET.
const FACE_OFFSET = Math.PI;
const SEAT_LOCAL = new THREE.Vector3(-0.9, 0.95, 0); // ghế xe, trùng bench-01 của vehicle.js
const PICK_DURATION = 1.1; // PickUp 31 frame @30fps
const CARRY_DURATION = 5;  // ôm vật liệu vài giây sau khi nhặt

export class Character {
  constructor(scene, loader) {
    this.scene = scene;
    this.loader = loader;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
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
      const gltf = await this.loader.loadAsync('./models/casual-male.glb');
      const model = gltf.scene;
      // Chuẩn hoá chiều cao về 1,7m theo Box3 tư thế bind (bất kể export lệch).
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const h = box.max.y - box.min.y;
      if (h > 0) model.scale.setScalar(TARGET_HEIGHT / h);
      // Căn chân về y=0, tâm x/z về 0 để group xoay quanh trục thân.
      model.updateMatrixWorld(true);
      const box2 = new THREE.Box3().setFromObject(model);
      model.position.set(
        -(box2.min.x + box2.max.x) / 2,
        -box2.min.y,
        -(box2.min.z + box2.max.z) / 2
      );
      model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(model);
      this.mixer = new THREE.AnimationMixer(model);
      for (const clip of gltf.animations) {
        const short = clip.name.split('|').pop();
        this.actions[short] = this.mixer.clipAction(clip);
      }
      this.loaded = true;
      this._play('Idle', true);
    } catch (e) {
      this.loadError = e;
      console.warn('[character] Không nạp được casual-male.glb — chơi tiếp góc thứ nhất.', e?.message || e);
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
    const a = this.actions[name] || this.actions['Idle'];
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

  // V3 Wave 3: sprinting (giữ Shift / nút CHẠY) -> Walk/Walk_Carry phát
  // 1,5×. PickUp/SitDown/Idle luôn tốc độ thường: PickUp phát nhanh sẽ
  // kẹt khung cuối clip trong lúc state machine còn chờ hết pickUntil.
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
        this.playRate = sprinting ? 1.5 : 1;
        this._play(this.time < this.carryUntil ? 'Walk_Carry' : 'Walk', true);
      } else { this.playRate = 1; this._play('Idle', true); }
    }
    if (this.mixer) this.mixer.update(dt * this.playRate);
  }
}
