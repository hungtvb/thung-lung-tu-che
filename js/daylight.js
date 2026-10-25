// daylight.js — Ánh sáng ngày → hoàng hôn (tách từ main.js).
// Tạo đèn hemisphere + mặt trời (có bóng) và nội suy màu/cường độ/vị trí
// theo tham số sunset 0..1 (0 = ban ngày, 1 = hoàng hôn).
import * as THREE from 'three';

const SKY_DAY = 0x8ec9e8;
const DAY = { sky: new THREE.Color(SKY_DAY), sun: new THREE.Color(0xffe2ae), pos: new THREE.Vector3(58, 58, 22), sunI: 2.7, hemiI: 0.95 };
const DUSK = { sky: new THREE.Color(0xf0874f), sun: new THREE.Color(0xff8c42), pos: new THREE.Vector3(-70, 9, 30), sunI: 1.5, hemiI: 0.42 };
const SHADOW_SPAN = 85;
const SHADOW_MAP = 2048;
const SHADOW_FAR = 300;

export class Daylight {
  constructor(scene) {
    this.scene = scene;
    this._c = new THREE.Color();

    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x63904a, DAY.hemiI);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffe2ae, DAY.sunI);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    this.sun.shadow.camera.left = -SHADOW_SPAN;
    this.sun.shadow.camera.right = SHADOW_SPAN;
    this.sun.shadow.camera.top = SHADOW_SPAN;
    this.sun.shadow.camera.bottom = -SHADOW_SPAN;
    this.sun.shadow.camera.far = SHADOW_FAR;
    this.sun.target.position.set(0, 0, 0);
    scene.add(this.sun, this.sun.target);

    this.apply(0);
  }

  apply(s) {
    this._c.lerpColors(DAY.sky, DUSK.sky, s);
    this.scene.background.copy(this._c);
    this.scene.fog.color.copy(this._c);
    this.sun.color.lerpColors(DAY.sun, DUSK.sun, s);
    this.sun.intensity = THREE.MathUtils.lerp(DAY.sunI, DUSK.sunI, s);
    this.sun.position.lerpVectors(DAY.pos, DUSK.pos, s);
    this.hemi.intensity = THREE.MathUtils.lerp(DAY.hemiI, DUSK.hemiI, s);
  }

  // Phase 2b: tối dần về đêm. Gọi SAU apply(sunset) mỗi frame — làm tối
  // trên nền màu/cường độ vừa nội suy (idempotent: apply() chạy trước nên
  // không cộng dồn). n = 0 (ngày) .. 1 (nửa đêm).
  applyNight(n) {
    if (n <= 0) return;
    this._night = this._night || new THREE.Color(0x0b1026);
    this.scene.background.lerp(this._night, n * 0.85);
    this.scene.fog.color.lerp(this._night, n * 0.85);
    this.sun.intensity *= (1 - 0.85 * n);
    this.hemi.intensity *= (1 - 0.7 * n);
  }
}
