// daylight.js — Ánh sáng ngày → hoàng hôn (tách từ main.js).
// Tạo đèn hemisphere + mặt trời (có bóng) và nội suy màu/cường độ/vị trí
// theo tham số sunset 0..1 (0 = ban ngày, 1 = hoàng hôn).
// VISUAL V4: bầu trời không còn là 1 màu phẳng — vòm shader gradient
// (BackSide, bán kính 900, fog:false, +1 draw call) + đĩa mặt trời bám
// đèn directional + mặt trăng/sao theo đêm. KHÔNG dùng lại dome model
// GLB (đã bị loại vì nhìn như "đĩa bay thủy tinh" — xem world.js).
import * as THREE from 'three';

const SKY_DAY = 0x8ec9e8;
const DAY = { sky: new THREE.Color(SKY_DAY), sun: new THREE.Color(0xffe2ae), pos: new THREE.Vector3(58, 58, 22), sunI: 2.7, hemiI: 0.95 };
const DUSK = { sky: new THREE.Color(0xf0874f), sun: new THREE.Color(0xff8c42), pos: new THREE.Vector3(-70, 9, 30), sunI: 1.5, hemiI: 0.42 };
const SHADOW_SPAN = 85;
const SHADOW_FAR = 300;
// BEAUTY B1: shadow map theo thiết bị (định nghĩa tại startup, không đổi
// giữa chừng): cảm ứng / màn hẹp → 1024, còn lại 2048.
const TOUCH_LIKE = (typeof window !== 'undefined')
  && (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
const SHADOW_MAP = TOUCH_LIKE ? 1024 : 2048;
// BEAUTY B2: màu đất hemi theo thời gian + ánh trăng.
const HEMI_GROUND_DAY = new THREE.Color(0x63904a);
const HEMI_GROUND_DUSK = new THREE.Color(0x7a5a3a);
const HEMI_GROUND_NIGHT = new THREE.Color(0x1a2430);

// Cặp màu trời: chân trời (fog bám màu này) / thiên đỉnh, cho 3 mốc.
const SKY = {
  day: { horizon: new THREE.Color(0x8ec9e8), top: new THREE.Color(0x4a90d9) },
  dusk: { horizon: new THREE.Color(0xf0874f), top: new THREE.Color(0x6a5a9e) },
  night: { horizon: new THREE.Color(0x1a2440), top: new THREE.Color(0x050914) },
};
const MOON_DIR = new THREE.Vector3(-0.4, 0.75, -0.55).normalize();

function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color() },
      horizonColor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color() },
      sunI: { value: 1 },
      moonDir: { value: MOON_DIR.clone() },
      moonI: { value: 0 },
      starI: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 topColor, horizonColor, sunColor, sunDir, moonDir;
      uniform float sunI, moonI, starI;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.6));
        // Mat troi: dia + quang (bam huong den directional)
        float sd = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (pow(sd, 350.0) * 1.2 * sunI);
        col += sunColor * (pow(sd, 8.0) * 0.35 * sunI);
        // Mat trang: dia + quang mo
        float md = max(dot(d, normalize(moonDir)), 0.0);
        col += vec3(0.9, 0.93, 1.0) * (pow(md, 800.0) * 1.0 * moonI);
        col += vec3(0.7, 0.75, 0.9) * (pow(md, 24.0) * 0.12 * moonI);
        // Sao: cell hash theo GOC (azimuth/elevation), cham tron 2D.
        // (Ban cu dung cell 3D + ban kinh 0.10: mat cau chi cat qua cell o
        // diem lech tam nen hau nhu khong co sao nao hien — anh night
        // chup sau V4 khong thay sao nao.)
        if (d.y > 0.05 && starI > 0.01) {
          vec2 ang = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 180.0;
          vec2 cell2 = floor(ang);
          float s = hash(vec3(cell2, 0.0));
          if (s > 0.997) {
            vec2 g = fract(ang) - 0.5;
            float dot_ = smoothstep(0.35, 0.05, length(g));
            col += vec3(0.9, 0.92, 1.0) * dot_ * (0.35 + (s - 0.997) * 200.0) * starI;
          }
        }
        gl_FragColor = vec4(col, 1.0);
        // STAGE-2 V-3: vòm trời trước đây gán thẳng gl_FragColor nên màu
        // bỏ qua output transform của renderer (ACES + sRGB) trong khi
        // mọi vật khác đều đi qua nó — trời ngày đọc tối hơn palette
        // thiết kế (chân trời 0x8ec9e8, đỉnh 0x4a90d9). Hai include này
        // là chunk chuẩn của three r160 (đã kiểm: prefix của
        // ShaderMaterial vẫn định nghĩa toneMapping()/linearToOutputTexel
        // và setProgram vẫn set toneMappingExposure cho mọi material).
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export class Daylight {
  constructor(scene) {
    this.scene = scene;
    this._c = new THREE.Color();
    this._top = new THREE.Color();
    this._sunset = 0;
    this._night = 0;

    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x63904a, DAY.hemiI);
    scene.add(this.hemi);

    // BEAUTY B2: ánh trăng — directional xanh lạnh, KHÔNG castShadow
    // (rẻ), chỉ sáng khi nightness > 0. Không bóng nên vị trí tuyệt đối
    // cũng được (chỉ hướng mới quan trọng).
    this.moon = new THREE.DirectionalLight(0x8fa8d0, 0);
    this.moon.position.copy(MOON_DIR).multiplyScalar(150);
    scene.add(this.moon);

    this._sunDir = new THREE.Vector3(0, 1, 0);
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

    // V4: vòm trời shader thay scene.background màu phẳng. Vòm ở gốc
    // tọa độ, bán kính 900 < far 1600 của camera, nên không cần bám camera.
    this.skyMat = makeSkyMaterial();
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), this.skyMat);
    this.skyDome.frustumCulled = false;
    scene.add(this.skyDome);
    scene.background = null;

    this.apply(0);
  }

  _updateSky() {
    const s = this._sunset, n = this._night;
    // Chân trời + thiên đỉnh: ngày → hoàng hôn (sunset), rồi → đêm.
    this._c.lerpColors(SKY.day.horizon, SKY.dusk.horizon, s);
    this._top.lerpColors(SKY.day.top, SKY.dusk.top, s);
    if (n > 0) {
      this._c.lerp(SKY.night.horizon, n * 0.85);
      this._top.lerp(SKY.night.top, n * 0.85);
    }
    const u = this.skyMat.uniforms;
    u.horizonColor.value.copy(this._c);
    u.topColor.value.copy(this._top);
    // Luật cũ giữ nguyên: fog bám màu chân trời (đất xa không cắt khỏi trời).
    this.scene.fog.color.copy(this._c);
    // BEAUTY B3: fog near/far theo thời gian (ngày 200/780 → hoàng hôn
    // 170/700 → đêm 130/600). Guardrail cứng: far đêm KHÔNG dưới 550m
    // để cột sáng kho báu + biển chỉ đường không bị fog nuốt.
    this.scene.fog.near = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(200, 170, s), 130, n);
    this.scene.fog.far = Math.max(550,
      THREE.MathUtils.lerp(THREE.MathUtils.lerp(780, 700, s), 600, n));
    u.sunDir.value.copy(this.sun.position).normalize();
    u.sunColor.value.copy(this.sun.color);
    u.sunI.value = 1 - n;
    u.moonI.value = n;
    u.starI.value = n;
  }

  apply(s) {
    this._sunset = s;
    this.sun.color.lerpColors(DAY.sun, DUSK.sun, s);
    this.sun.intensity = THREE.MathUtils.lerp(DAY.sunI, DUSK.sunI, s);
    this.sun.position.lerpVectors(DAY.pos, DUSK.pos, s);
    // BEAUTY B1: giữ hướng nắng gốc (chuẩn hóa) để followFocus() đặt lại
    // gốc sáng quanh focus mà không làm lệch hướng (áp dụng sau apply mỗi
    // frame nên hướng này luôn là hướng ngày/hoàng hôn thuần, không cộng
    // dồn với focus của frame trước).
    this._sunDir.copy(this.sun.position).normalize();
    this.hemi.intensity = THREE.MathUtils.lerp(DAY.hemiI, DUSK.hemiI, s);
    // BEAUTY B2: màu đất hemi ngày → hoàng hôn (đêm xử lý ở applyNight).
    this.hemi.groundColor.lerpColors(HEMI_GROUND_DAY, HEMI_GROUND_DUSK, s);
    this._updateSky();
  }

  // BEAUTY B1: bóng đổ bám theo focus (người đi bộ / xe). Đặt target và
  // gốc sáng quanh focus, giữ nguyên hướng nắng: hộp bóng ±85m di chuyển
  // theo người chơi thay vì chết ở gốc tọa độ. Gọi SAU apply()/applyNight()
  // mỗi frame (apply đặt lại vị trí tuyệt đối nên follow không cộng dồn).
  // Không snap theo lưới texel: shadow camera di chuyển mượt theo focus,
  // texel ~8cm (2048/170m) nên shimmer nếu có cũng nhỏ — kiểm bằng mắt
  // trên máy thật (ảnh tĩnh không thấy shimmer).
  followFocus(focus) {
    this.sun.target.position.set(focus.x, 0, focus.z);
    this.sun.position.copy(this._sunDir).multiplyScalar(150);
    this.sun.position.x += focus.x;
    this.sun.position.z += focus.z;
    this.sun.target.updateMatrixWorld();
  }

  // BEAUTY B2: exposure grading theo thời gian (ACES giữ nguyên):
  // ngày 1,0 → hoàng hôn 1,05 (ấm nổi, không cháy) → đêm 0,95.
  // main.js gán renderer.toneMappingExposure = daylight.exposure().
  exposure() {
    const base = THREE.MathUtils.lerp(1.0, 1.05, this._sunset);
    return THREE.MathUtils.lerp(base, 0.95, this._night);
  }

  // Phase 2b: tối dần về đêm. Gọi SAU apply(sunset) mỗi frame — làm tối
  // trên nền màu/cường độ vừa nội suy (idempotent: apply() chạy trước nên
  // không cộng dồn). n = 0 (ngày) .. 1 (nửa đêm).
  applyNight(n) {
    this._night = n;
    if (n > 0) {
      this.sun.intensity *= (1 - 0.85 * n);
      this.hemi.intensity *= (1 - 0.7 * n);
      // BEAUTY B2: màu đất hemi về đêm lạnh + ánh trăng theo nightness.
      // apply() chạy trước mỗi frame nên lerp này không cộng dồn.
      this.hemi.groundColor.lerp(HEMI_GROUND_NIGHT, n);
    }
    this.moon.intensity = 0.25 * n;
    this._updateSky();
  }
}
