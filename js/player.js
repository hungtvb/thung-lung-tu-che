// player.js — Người chơi đi bộ.
// V3 Wave 1: mặc định góc nhìn THỨ BA sau lưng nhân vật; phím C đổi sang
// góc nhìn thứ nhất (hành vi cũ: eye 1,65, pointer-lock). Desktop: PointerLock
// + WASD. Mobile: joystick ảo trái + vuốt nhìn + nút E.
import * as THREE from 'three';
import { WORLD, colliderClearance, hardStepBlocked, resolveOverlaps } from './world.js';

export class Player {
  constructor(camera, dom, colliders) {
    this.camera = camera;
    this.dom = dom;
    this.colliders = colliders;
    this.pos = WORLD.startPos.clone();
    this.yaw = 1.47;   // beauty pass: quay mặt về phía tây — chuồng đỏ giữa khung, nhà lệch trái
    this.pitch = -0.03;
    this.eye = 1.65;
    this.speed = 5.2;
    // V3 Wave 3: chạy nhanh — giữ Shift (desktop) hoặc nút CHẠY (mobile).
    // runHeld do ui.js đặt; sprinting/effSpeed đọc được từ test hook.
    this.runHeld = false;
    this.sprinting = false;
    this.effSpeed = this.speed;
    // PHYSICS: van toc lam muot + huong di chuyen that (cho nhan vat xoay muot).
    this.vx = 0; this.vz = 0;
    this.moveDirX = 0; this.moveDirZ = 0;
    this.keys = {};
    this.locked = false;
    this.enabled = true;
    this.bobT = 0;
    this.viewMode = 'third'; // 'third' | 'first' — V3 Wave 1 mặc định thứ ba
    this.joy = { x: 0, y: 0, active: false };
    // STAGE-2 m4: cờ chạm tường khi đi bộ (main đọc rồi reset, như
    // vehicle.wallTouched) + throttle riêng để không kêu liên tục khi
    // đang tỳ vào tường.
    this.wallTouched = false;
    this.wallFbT = 0;
    this._wasHitWall = false; // STAGE-2 m4 tinh chỉnh: chỉ kêu khi VỪA chạm tường (cạnh lên), không kêu liên tục khi trượt dọc tường
    this.isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this._bind();
    this._applyCam(0);
  }

  _bind() {
    document.addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    document.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    // STAGE-1 MAJOR-2: phím kẹt sau khi chuyển tab — keyup không bao giờ
    // tới khi cửa sổ mất focus, nên W còn true là người chơi cứ đi mãi.
    // Xóa sạch phím ở cả 3 sự kiện (blur + visibilitychange + pagehide).
    const clearKeys = () => { this.keys = {}; this.joy = { x: 0, y: 0, active: false }; };
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearKeys(); });
    window.addEventListener('pagehide', clearKeys);

    if (!this.isTouch) {
      this.dom.addEventListener('click', () => {
        if (this.enabled && !this.locked) this.dom.requestPointerLock?.();
      });
      document.addEventListener('pointerlockchange', () => {
        this.locked = document.pointerLockElement === this.dom;
        if (this.onLockChange) this.onLockChange(this.locked);
      });
      document.addEventListener('mousemove', (e) => {
        if (!this.locked || !this.enabled) return;
        this.yaw -= e.movementX * 0.0022;
        this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.35, 1.35);
      });
    } else {
      // Vuốt nửa phải màn hình để nhìn quanh
      let lookId = null, lx = 0, ly = 0;
      this.dom.addEventListener('touchstart', (e) => {
        for (const t of e.changedTouches) {
          if (t.clientX > window.innerWidth * 0.4 && lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; }
        }
      }, { passive: true });
      this.dom.addEventListener('touchmove', (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === lookId) {
            this.yaw -= (t.clientX - lx) * 0.005;
            this.pitch = THREE.MathUtils.clamp(this.pitch - (t.clientY - ly) * 0.005, -1.35, 1.35);
            lx = t.clientX; ly = t.clientY;
          }
        }
      }, { passive: true });
      const end = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
      this.dom.addEventListener('touchend', end, { passive: true });
      this.dom.addEventListener('touchcancel', end, { passive: true });
    }
  }

  // Joystick ảo: ui.js gọi hàm này với vector -1..1
  setJoystick(x, y) { this.joy.x = x; this.joy.y = y; }

  // C: đổi góc nhìn thứ ba <-> thứ nhất. Trả về mode mới.
  toggleView() {
    this.viewMode = this.viewMode === 'third' ? 'first' : 'third';
    this._applyCam(0);
    return this.viewMode;
  }

  _applyCam(dt) {
    if (this.viewMode === 'first') {
      const bobY = this._moving ? Math.sin(this.bobT * 9) * 0.045 : 0;
      this.camera.position.set(this.pos.x, this.eye + bobY, this.pos.z);
      const dir = new THREE.Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch)
      );
      this.camera.lookAt(this.camera.position.clone().add(dir));
      return;
    }
    // Thứ ba: camera sau lưng nhân vật, cách ~4,5m, cao ~2,2m, nhìn về
    // phía trước nhân vật (có tính pitch). Thu khoảng cách khi tia camera
    // bị công trình/cây chắn (va chạm 2D theo vòng tròn collider).
    const fwd = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch)
    );
    const back = new THREE.Vector3(-fwd.x, 0, -fwd.z);
    if (back.lengthSq() < 1e-6) back.set(0, 0, 1);
    back.normalize();
    let dist = 4.5;
    const px = this.pos.x, pz = this.pos.z;
    const cx = px + back.x * dist, cz = pz + back.z * dist;
    for (const c of this.colliders) {
      const dx = cx - px, dz = cz - pz;
      const len2 = dx * dx + dz * dz;
      if (len2 < 1e-6) continue;
      let t = ((c.x - px) * dx + (c.z - pz) * dz) / len2;
      t = THREE.MathUtils.clamp(t, 0, 1);
      const qx = px + dx * t, qz = pz + dz * t;
      const d = Math.hypot(c.x - qx, c.z - qz);
      if (d < c.r + 0.4) {
        const entry = Math.max(0, t * Math.sqrt(len2) - Math.sqrt(Math.max(0, (c.r + 0.4) * (c.r + 0.4) - d * d)));
        // BEAUTY B5: bỏ sàn cứng 1,2m — khi segment cắt collider, camera
        // dừng ở entry − 0,2m KỂ CẢ khi nhỏ hơn sàn cũ (sàn tuyệt đối chỉ
        // 0,5m để camera không ngồi lên đầu người chơi). Sàn cũ đẩy camera
        // VÀO TRONG vật khi người chơi đứng sát vật đặc (vd cách tâm chuồng
        // 7,21m < 6,4m + 1,2m) dù segment đã tính đúng điểm vào.
        dist = Math.min(dist, Math.max(0.5, entry - 0.2));
      }
    }
    const tx = px + back.x * dist, tz = pz + back.z * dist;
    if (dt > 0) {
      // BEAUTY B5: camera đi bộ trở về chậm kiểu Zelda (lerp 7/s) thay vì
      // position.set tức thời — hết chắn không còn nhảy 1 frame về 4,5m.
      // 7/s (không phải 8/s) để bước đầu lớn nhất ở 60fps < 0,5m theo
      // tiêu chí plan (khe hở tối đa 4,0m × 7/60 ≈ 0,47m). dt = 0 (khởi
      // tạo / đổi góc nhìn) thì snap như cũ.
      const k = Math.min(1, dt * 7);
      this.camera.position.x += (tx - this.camera.position.x) * k;
      this.camera.position.y += (2.2 - this.camera.position.y) * k;
      this.camera.position.z += (tz - this.camera.position.z) * k;
    } else {
      this.camera.position.set(tx, 2.2, tz);
    }
    this.camera.lookAt(px + fwd.x * 3, 1.45 + fwd.y * 3, pz + fwd.z * 3);
  }

  update(dt) {
    if (!this.enabled) { this.sprinting = false; this.vx = 0; this.vz = 0; this.effSpeed = 0; this._moving = false; return; }
    let f = 0, r = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) f += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) f -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) r += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) r -= 1;
    if (this.joy.active || Math.abs(this.joy.x) > 0.05 || Math.abs(this.joy.y) > 0.05) {
      r += this.joy.x; f += -this.joy.y;
    }
    const len = Math.hypot(f, r);
    const inputMoving = len > 0.1;
    // Chạy nhanh chỉ khi đang di chuyển (giữ Shift mà đứng yên thì không
    // tính) và không tốn stamina — đúng chất chill của game.
    this.sprinting = inputMoving && (this.keys['ShiftLeft'] || this.keys['ShiftRight'] || this.runHeld);
    const targetSpeed = this.speed * (this.sprinting ? 1.6 : 1);
    let tvx = 0, tvz = 0;
    if (inputMoving) {
      f /= Math.max(1, len); r /= Math.max(1, len);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      tvx = (-sin * f + cos * r) * targetSpeed;
      tvz = (-cos * f - sin * r) * targetSpeed;
    }
    // PHYSICS: da ngan — van toc duoi theo van toc muc tieu (tau ~0.125s),
    // dung khong khung. Giu nguyen toc do toi da 5.2 / chay nhanh 8.32.
    const k = Math.min(1, dt * 8);
    this.vx += (tvx - this.vx) * k;
    this.vz += (tvz - this.vz) * k;
    const spd = Math.hypot(this.vx, this.vz);
    this.effSpeed = spd;
    // _moving = dang co input HOAC dang truot theo da (de animation + tieng
    // buoc chan khong ngat dot ngot khi vua nha phim).
    this._moving = inputMoving || spd > 0.5;
    if (spd > 0.5) {
      this.moveDirX = this.vx / spd;
      this.moveDirZ = this.vz / spd;
      this.bobT += dt;
    }
    // PHYSICS: truot doc tuong theo tung truc (nhu xe), thay day ra cung:
    // truc nao tien gan collider hon thi giu nguyen, truc kia van di — di
    // doc tuong khong dinh/khung.
    // STAGE-1 M2: luật cũ "đã ở trong collider thì bỏ qua collider hoàn
    // toàn" là lỗ xuyên tường: xuống xe lọt vào biên chuồng rồi đi bộ
    // thẳng xuyên qua chuồng sang phía xa (blocker B1). Luật mới, dùng
    // clearance có dấu (world.js):
    //  - Bước làm GIẢM clearance (tiến vào, hoặc đi ngang qua tâm vật từ
    //    phía trong) thì CHẶN — kể cả khi đang ở trong vật.
    //  - Bước làm TĂNG clearance thì cho qua — thoát ra phía GẦN nhất,
    //    không bao giờ đi xuyên qua tâm sang phía xa.
    //  - Người chơi lỡ kẹt trong vật được đẩy ra biên gần nhất ngay đầu
    //    tick (resolveOverlaps) — đó là đường thoát an toàn, thay cho
    //    luật bỏ-qua-collider cũ. Xe đỗ của mình (solidInside) được miễn
    //    đẩy-ra vì xuống xe ở 2.2m < biên 2.65m là trạng thái cố tình.
    // STAGE-1 M5: cửa chặn (hard) thì bước tổng xuyên vào là HỦY CẢ BƯỚC
    // (không trượt theo trục) — nếu không bước ngang giữ khoảng cách
    // >= biên vẫn lọt, người chơi "orbit" quanh vòng tròn 0.9m và đi
    // xuyên cửa dù collider vẫn sống.
    const R = 0.45;
    resolveOverlaps(this.colliders, this.pos, R);
    const blocked = (nx, nz, ox, oz) => {
      for (const c of this.colliders) {
        const dNew = colliderClearance(c, nx, nz);
        if (dNew >= R) continue;
        const dOld = colliderClearance(c, ox, oz);
        if (dNew < dOld) return true;
      }
      return false;
    };
    const hardStop = hardStepBlocked(this.colliders,
      this.pos.x + this.vx * dt, this.pos.z + this.vz * dt, this.pos.x, this.pos.z, R);
    // STAGE-2 m4: ghi nhận "đang tỳ vào tường" — chỉ khi thực sự có
    // input di chuyển (đứng yên tỳ tường không kêu), chỉ ở cạnh lên
    // (vừa chạm) + debounce 0.8s — trượt dọc tường không kêu liên tục.
    let hitWall = !!hardStop;
    if (!hardStop) {
      const nx = this.pos.x + this.vx * dt;
      if (!blocked(nx, this.pos.z, this.pos.x, this.pos.z)) this.pos.x = nx; else hitWall = true;
      const nz = this.pos.z + this.vz * dt;
      if (!blocked(this.pos.x, nz, this.pos.x, this.pos.z)) this.pos.z = nz; else hitWall = true;
    }
    this.wallFbT -= dt;
    if (hitWall && inputMoving && !this._wasHitWall && this.wallFbT <= 0) { this.wallFbT = 0.8; this.wallTouched = true; }
    this._wasHitWall = hitWall;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -WORLD.bound, WORLD.bound);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -WORLD.bound, WORLD.bound);
    // Phase 2b: biển chặn hẳn — tâm người không qua 489.5 (thân 0.45 +
    // biên 0.05) để khỏi lội xuống nước; cổng finale (0,485) vẫn đi được.
    if (this.pos.z > 489.5) this.pos.z = 489.5;
    this._applyCam(dt);
  }
}
