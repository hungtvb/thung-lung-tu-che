// main.js — Khởi động game "Thung Lũng Tự Chế v1", nối các module lại với nhau.
import * as THREE from 'three';
import { makeLoader, loadMaster, buildWorld, WORLD } from './world.js';
import { CollectSystem, NODE_DEFS, RES_LABEL } from './collect.js';
import { Player } from './player.js';
import { Vehicle, STAGES } from './vehicle.js';
import { UI } from './ui.js';

const ui = new UI();
const container = document.getElementById('game');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8ec9e8);
scene.fog = new THREE.Fog(0x8ec9e8, 200, 780);

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 1600);
camera.position.set(WORLD.startPos.x, 1.65, WORLD.startPos.z);

// Ánh sáng ban ngày → hoàng hôn (lerp theo biến sunset 0..1)
// Beauty pass: nắng ấm hơn + thấp hơn cho bóng dài, khung bóng thu về ±85m
// quanh lõi farm (spawn/chuồng/hồ đều trong khung) để bóng đổ đọc rõ ở
// khung hình đầu tiên thay vì trải mỏng ±95m.
const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x63904a, 0.95);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe2ae, 2.7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -85; sun.shadow.camera.right = 85;
sun.shadow.camera.top = 85; sun.shadow.camera.bottom = -85;
sun.shadow.camera.far = 300;
sun.target.position.set(0, 0, 0);
scene.add(sun, sun.target);

const DAY = { sky: new THREE.Color(0x8ec9e8), sun: new THREE.Color(0xffe2ae), pos: new THREE.Vector3(58, 58, 22), sunI: 2.7, hemiI: 0.95 };
const DUSK = { sky: new THREE.Color(0xf0874f), sun: new THREE.Color(0xff8c42), pos: new THREE.Vector3(-70, 9, 30), sunI: 1.5, hemiI: 0.42 };
const _c = new THREE.Color();
function applyDaylight(s) {
  _c.lerpColors(DAY.sky, DUSK.sky, s);
  scene.background.copy(_c);
  scene.fog.color.copy(_c);
  sun.color.lerpColors(DAY.sun, DUSK.sun, s);
  sun.intensity = THREE.MathUtils.lerp(DAY.sunI, DUSK.sunI, s);
  sun.position.lerpVectors(DAY.pos, DUSK.pos, s);
  hemi.intensity = THREE.MathUtils.lerp(DAY.hemiI, DUSK.hemiI, s);
}
applyDaylight(0);

// Âm thanh: tiếng "blip" bằng WebAudio oscillator, không cần file nhạc
let audioCtx = null;
function blip(freq = 660, dur = 0.12, type = 'sine', delay = 0) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audioCtx.currentTime + delay;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  } catch (e) { /* không có audio cũng không sao */ }
}
const sndCollect = () => { blip(620, 0.1, 'sine'); blip(930, 0.14, 'sine', 0.07); };
const sndBuild = () => { blip(392, 0.12, 'triangle'); blip(523, 0.12, 'triangle', 0.09); blip(659, 0.2, 'triangle', 0.18); };
const sndFinale = () => { blip(523, 0.3, 'sine'); blip(659, 0.3, 'sine', 0.15); blip(784, 0.5, 'sine', 0.3); };

// ---------- Tải thế giới ----------
const manager = new THREE.LoadingManager();
manager.onProgress = (url, loaded, total) => ui.showLoading(total ? loaded / total : 0);
const loader = makeLoader(manager);

let worldState, collect, vehicle, player;
let sunset = 0, finale = false, driving = false;
const clock = new THREE.Clock();

async function init() {
  worldState = await buildWorld(scene, loader);

  // Nạp thêm master cho các điểm thu thập rồi gộp vào kho master chung
  const masters = worldState.masters;
  await Promise.all([...new Set(NODE_DEFS.map((n) => n.slug))].map(async (slug) => {
    if (!(slug in masters)) masters[slug] = await loadMaster(loader, slug);
  }));

  collect = new CollectSystem(scene, masters, worldState.colliders);
  collect.onChange = (inv, node) => {
    ui.setInventory(inv);
    ui.toast(`${node.amount} ${RES_LABEL[node.type]} — ${node.label}`, 2200);
    refreshObjective();
  };
  vehicle = new Vehicle(scene, masters);
  vehicle.setPaint(ui.selPaint);
  ui.onPaint = (p) => vehicle.setPaint(p);
  ui.onBuild = () => tryBuild();
  ui.onInteract = () => interact();

  player = new Player(camera, renderer.domElement, worldState.colliders);
  player.onLockChange = (locked) => { if (locked) ui.hideStartTip(); };
  if (player.isTouch) ui.enableTouch(player); else ui.showStartTip();

  const missing = Object.entries(masters).filter(([, v]) => !v).map(([k]) => k);
  ui.hideLoading();
  // Beauty pass: model thiếu chỉ ghi console cho dev — TUYỆT ĐỐI không hiện
  // banner cảnh báo lên mặt người chơi (bản cũ chiếm giữa màn hình ở spawn).
  if (missing.length) console.warn('[game] Các model còn thiếu (chỉ dev):', missing.join(', '));
  ui.toast('Chào mừng tới thung lũng! Đi dạo và nhặt gỗ ở bìa rừng phía bắc nhé 🌄', 5000);
  refreshObjective();
  renderer.setAnimationLoop(tick);
}

function refreshObjective() {
  if (!vehicle || !collect) return;
  const inv = collect.inventory;
  let text;
  if (finale) text = 'Tự do dạo chơi — hoàng hôn này là của anh 🌅 ghé đống lửa bên hồ nhé';
  else if (driving) text = 'Lái xe qua Cổng trại ở phía nam để đón hoàng hôn…';
  else if (vehicle.stage === 0) text = `Mục tiêu: Nhặt Gỗ quanh bìa rừng phía bắc — Gỗ ${inv.wood}/6 rồi về gara ở chuồng đỏ`;
  else if (vehicle.stage === 1) text = `Mục tiêu: Tìm Lốp + Sắt vụn ở bãi phế liệu phía đông — Lốp ${inv.tire}/4 · Sắt vụn ${inv.scrap}/2`;
  else if (vehicle.stage === 2) text = `Mục tiêu: Lắp Ghế & đèn — cần Sắt vụn ${Math.min(inv.scrap, 3)}/3 + Gỗ ${Math.min(inv.wood, 2)}/2`;
  else if (vehicle.stage === 3) text = `Mục tiêu: Lắp Thùng xăng & sơn — cần Sắt vụn ${Math.min(inv.scrap, 3)}/3, về gara chọn màu sơn`;
  else text = 'Mục tiêu: Xe xong rồi! Tới gara, bấm E để lên xe lái một vòng';
  ui.setObjective(text);
}

function tryBuild() {
  if (!vehicle || !collect) return;
  const before = vehicle.stage;
  if (vehicle.build(collect.inventory, () => {})) {
    sndBuild();
    ui.setInventory(collect.inventory);
    ui.toast(`🔧 Đã lắp xong: ${STAGES[before].name} (${vehicle.stage}/4)`, 3200);
    if (vehicle.built) ui.toast('🎉 Chiếc xe hoàn thiện! Bấm E gần xe để lên xe thôi', 4500);
    refreshObjective();
  }
}

function interact() {
  if (!player || !vehicle) return;
  if (driving) {
    // Xuống xe: đứng cạnh xe, nhìn theo hướng xe
    driving = false;
    vehicle.stopDriving();
    const h = vehicle.heading;
    player.pos.set(
      THREE.MathUtils.clamp(vehicle.pos.x - Math.sin(h) * 2.2, -WORLD.bound, WORLD.bound),
      0,
      THREE.MathUtils.clamp(vehicle.pos.z - Math.cos(h) * 2.2, -WORLD.bound, WORLD.bound)
    );
    player.yaw = Math.atan2(-Math.cos(h), Math.sin(h));
    player.enabled = true;
    refreshObjective();
    return;
  }
  const node = collect.nearest(player.pos, 2.2);
  if (node) { collect.collect(node); sndCollect(); return; }
  if (vehicle.built && player.pos.distanceTo(vehicle.pos) < 3.4) {
    driving = true;
    vehicle.startDriving();
    player.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    ui.toast('Lên xe! W — ga · S — phanh/lùi · A/D — lái · E — xuống xe', 4000);
    refreshObjective();
    return;
  }
  if (player.pos.distanceTo(WORLD.buildPad) < 5) tryBuild();
}

document.addEventListener('keydown', (e) => {
  if (e.code === 'KeyE' && !e.repeat) interact();
});

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  // Hoàng hôn buông dần trong lúc lái; sau khi qua cổng thì buông nhanh tới trọn vẹn
  if (driving) sunset = Math.min(1, sunset + dt / 80);
  if (finale) sunset = Math.min(1, sunset + dt / 18);
  applyDaylight(sunset);

  const focus = driving ? vehicle.pos : player.pos;
  worldState.update(dt, t, sunset, focus);
  // Chào khi bước vào khu mới của mega-world
  const dn = worldState.districtNameAt ? worldState.districtNameAt(focus.x, focus.z) : null;
  if (dn !== tick._lastDistrict) {
    if (dn && tick._lastDistrict !== undefined) ui.toast(`📍 ${dn}`, 2600);
    tick._lastDistrict = dn;
  }
  collect.update(t);
  vehicle.update(dt, camera, t, sunset);
  if (!driving) player.update(dt);

  // Qua cổng trại khi đang lái → cảnh kết hoàng hôn
  if (driving && !finale && vehicle.pos.distanceTo(WORLD.gatePos) < 4.2) {
    finale = true;
    ui.toast('🌅 Hoàng hôn trên thung lũng… Chiếc xe tự lắp đầu tiên đã lăn bánh!', 6000);
    ui.setVignette(true);
    sndFinale();
    refreshObjective();
  }

  // Prompt + bảng lắp ráp theo ngữ cảnh
  if (driving) {
    ui.setPrompt('E — Xuống xe');
    ui.hideBuildPanel();
  } else {
    const node = collect.nearest(player.pos, 2.2);
    const nearPad = player.pos.distanceTo(WORLD.buildPad) < 5;
    if (node) ui.setPrompt(`E — Nhặt ${node.label} (+${node.amount} ${RES_LABEL[node.type]})`);
    else if (vehicle.built && player.pos.distanceTo(vehicle.pos) < 3.4) ui.setPrompt('E — Lên xe 🚗');
    else if (nearPad && vehicle.stage < 4) {
      const chk = vehicle.canAfford(collect.inventory);
      ui.setPrompt(chk.ok ? `E — Lắp ráp: ${STAGES[vehicle.stage].name}` : 'Gara: chưa đủ vật liệu — xem bảng bên phải');
    } else ui.setPrompt(null);
    if (nearPad) ui.showBuildPanel(vehicle, collect.inventory); else ui.hideBuildPanel();
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

init().catch((e) => {
  console.error('[game] Lỗi khởi động:', e);
  ui.showLoading(1, 'Có lỗi khi khởi động — xem console. Game vẫn thử chạy với những gì đã nạp.');
  ui.hideLoading();
});
