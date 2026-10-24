// player.js — Người chơi đi bộ góc nhìn thứ nhất.
// Desktop: PointerLock + WASD. Mobile: joystick ảo trái + vuốt nhìn + nút E.
import * as THREE from 'three';
import { WORLD } from './world.js';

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
    this.keys = {};
    this.locked = false;
    this.enabled = true;
    this.bobT = 0;
    this.joy = { x: 0, y: 0, active: false };
    this.isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this._bind();
    this._applyCam(0);
  }

  _bind() {
    document.addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    document.addEventListener('keyup', (e) => { this.keys[e.code] = false; });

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

  _applyCam(dt) {
    const bobY = this._moving ? Math.sin(this.bobT * 9) * 0.045 : 0;
    this.camera.position.set(this.pos.x, this.eye + bobY, this.pos.z);
    const dir = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch)
    );
    this.camera.lookAt(this.camera.position.clone().add(dir));
  }

  update(dt) {
    if (!this.enabled) return;
    let f = 0, r = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) f += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) f -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) r += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) r -= 1;
    if (this.joy.active || Math.abs(this.joy.x) > 0.05 || Math.abs(this.joy.y) > 0.05) {
      r += this.joy.x; f += -this.joy.y;
    }
    const len = Math.hypot(f, r);
    this._moving = len > 0.1;
    if (this._moving) {
      f /= Math.max(1, len); r /= Math.max(1, len);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      const vx = (-sin * f + cos * r) * this.speed;
      const vz = (-cos * f - sin * r) * this.speed;
      this.pos.x += vx * dt;
      this.pos.z += vz * dt;
      this.bobT += dt;
    }
    // Va chạm vòng tròn với công trình/cây/prop + biên thế giới
    for (const c of this.colliders) {
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
      const d2 = dx * dx + dz * dz, min = c.r + 0.45;
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        this.pos.x = c.x + (dx / d) * min;
        this.pos.z = c.z + (dz / d) * min;
      }
    }
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -WORLD.bound, WORLD.bound);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -WORLD.bound, WORLD.bound);
    this._applyCam(dt);
  }
}
