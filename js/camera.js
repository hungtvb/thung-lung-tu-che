// camera.js — Camera góc nhìn + FOV thích ứng tỉ lệ màn (tách từ main.js).
// baseFov do người chơi chỉnh bằng thanh trượt 70–95 trong pause menu.
// Màn dọc (aspect < 16:9) giữ FOV NGANG ~cố định theo mốc 16:9 bằng cách
// tăng FOV dọc (kẹp tối đa 100) để khung ngang không bị bóp.
import * as THREE from 'three';

export const FOV_DEFAULT = 82;
const FOV_REF_ASPECT = 16 / 9;
const FOV_PORTRAIT_MAX = 100;
const CAM_NEAR = 0.1;
const CAM_FAR = 1600;
const EYE_HEIGHT = 1.65;

export function effectiveFov(base, aspect) {
  if (aspect >= FOV_REF_ASPECT) return base;
  const hTan = Math.tan(THREE.MathUtils.degToRad(base) / 2) * FOV_REF_ASPECT;
  const vDeg = THREE.MathUtils.radToDeg(2 * Math.atan(hTan / aspect));
  return Math.min(FOV_PORTRAIT_MAX, Math.max(base, vDeg));
}

export class GameCamera {
  constructor(startPos) {
    this.baseFov = FOV_DEFAULT;
    this.speedBoost = 0; // PHYSICS: FOV noi nhe theo toc do xe (main dat moi tick)
    this.camera = new THREE.PerspectiveCamera(
      effectiveFov(this.baseFov, window.innerWidth / window.innerHeight),
      window.innerWidth / window.innerHeight, CAM_NEAR, CAM_FAR);
    this.camera.position.set(startPos.x, EYE_HEIGHT, startPos.z);
  }

  // PHYSICS: dat do noi FOV theo toc do (do, toi da +6) — applyFov giu
  // nguyen luat portrait (aspect doc van tang FOV doc, kep 100 nhu cu).
  setSpeedBoost(v) {
    const b = THREE.MathUtils.clamp(v, 0, 6);
    if (Math.abs(b - this.speedBoost) < 0.05) return;
    this.speedBoost = b;
    this.applyFov();
  }

  applyFov() {
    this.camera.fov = effectiveFov(this.baseFov + this.speedBoost, window.innerWidth / window.innerHeight);
    this.camera.updateProjectionMatrix();
  }

  setBaseFov(v) {
    this.baseFov = v;
    this.applyFov();
  }

  // Gọi khi cửa sổ đổi kích thước: cập nhật aspect rồi tính lại FOV dọc.
  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.applyFov();
  }

  // Số liệu cho hook test __TL_DEBUG__.fov()
  info() {
    return {
      base: this.baseFov,
      eff: Math.round(this.camera.fov * 10) / 10,
      aspect: Math.round(this.camera.aspect * 100) / 100,
    };
  }
}
