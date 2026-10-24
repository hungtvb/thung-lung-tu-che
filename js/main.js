// main.js — Khởi động game "Thung Lũng Tự Chế v2", nối các module lại với nhau.
// V2: luu tien trinh (save.js), chi dan duong (nav.js), menu bat dau/tam dung,
// quest tracker, HUD toc do, nhiem vu phu kham pha khu.
// Pha CODE SACH: camera/FOV -> camera.js, anh sang ngay/hoang hon -> daylight.js,
// tieng blip -> sfx.js, muc tieu + quest -> objectives.js, phim tat -> input.js.
// main chi con: khoi dong, vong tick, noi day cac he thong, luu game.
import * as THREE from 'three';
import { makeLoader, loadMaster, buildWorld, WORLD } from './world.js';
import { CollectSystem, NODE_DEFS, RES_LABEL } from './collect.js';
import { Player } from './player.js';
import { Vehicle, STAGES } from './vehicle.js';
import { UI } from './ui.js';
import { loadSave, writeSave, clearSave, hasSave } from './save.js';
import { NavGuide, bearingOf } from './nav.js';
import { HudVisibility } from './hud.js';
import { BgmPlayer } from './audio.js';
import { GameCamera } from './camera.js';
import { Daylight } from './daylight.js';
import { Sfx } from './sfx.js';
import { Objectives } from './objectives.js';
import { bindGlobalInput } from './input.js';

const ui = new UI();
const bgm = new BgmPlayer();
const sfx = new Sfx();
// HUD huong C (an/hien, thu gon quest) — logic nam het trong hud.js,
// main chi goi API: wake / noteQuest / setHold / setDriving / update / toggleManual.
const hud = new HudVisibility();
const objectives = new Objectives(ui);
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

const gameCam = new GameCamera(WORLD.startPos);
const camera = gameCam.camera;

const daylight = new Daylight(scene);

// ---------- Tai the gioi ----------
const manager = new THREE.LoadingManager();
manager.onProgress = (url, loaded, total) => ui.showLoading(total ? loaded / total : 0);
const loader = makeLoader(manager);

let worldState, collect, vehicle, player, nav;
let sunset = 0, finale = false, driving = false;
let paused = false, started = false;
let playTime = 0, totalDistricts = 13;
let discovered = new Set();
let currentTarget = null;
let saveTimer = 0, navTimer = 0;
const lastSavePos = new THREE.Vector3(1e9, 0, 1e9);
const clock = new THREE.Clock();

// ---------- SAVE ----------
function gatherSave() {
  if (!collect || !vehicle || !player) return null;
  return {
    inventory: { ...collect.inventory },
    takenNodeIndexes: collect.getTakenIndexes(),
    vehicle: vehicle.exportState(),
    player: { x: +player.pos.x.toFixed(2), z: +player.pos.z.toFixed(2), yaw: +player.yaw.toFixed(4) },
    finale, sunset: +sunset.toFixed(3),
    discoveredDistricts: [...discovered],
    playTime: Math.round(playTime),
    soundOn: sfx.enabled,
    fov: gameCam.baseFov,
  };
}
function doSave(reason = 'auto') {
  const data = gatherSave();
  if (!data) return null;
  const saved = writeSave(data);
  if (saved && reason !== 'auto') ui.flashSaved();
  lastSavePos.copy(driving && vehicle ? vehicle.pos : player.pos);
  return saved;
}
window.__TL_SAVE__ = () => doSave('manual');

// ---------- MUC TIEU + CHI DUONG ----------
// Logic nam trong objectives.js; main chi truyen trang thai game hien tai.
function refreshObjective() {
  currentTarget = objectives.refresh(driving, finale, discovered, totalDistricts);
}

function setPaused(on) {
  if (!started) return;
  paused = on;
  ui.showPause(on);
  if (on && document.pointerLockElement) document.exitPointerLock();
}

async function init() {
  worldState = await buildWorld(scene, loader);
  if (worldState.zones && worldState.zones.districts) {
    totalDistricts = Object.keys(worldState.zones.districts).length;
  }

  const masters = worldState.masters;
  await Promise.all([...new Set(NODE_DEFS.map((n) => n.slug))].map(async (slug) => {
    if (!(slug in masters)) masters[slug] = await loadMaster(loader, slug);
  }));

  collect = new CollectSystem(scene, masters, worldState.colliders);
  collect.onChange = (inv, node) => {
    ui.setInventory(inv);
    ui.toast(`+${node.amount} ${RES_LABEL[node.type]} - ${node.label}`, 2200);
    hud.wake('collect');
    refreshObjective();
    doSave('collect');
  };
  vehicle = new Vehicle(scene, masters);
  vehicle.setPaint(ui.selPaint);
  ui.onPaint = (p) => vehicle.setPaint(p);
  ui.onBuild = () => tryBuild();
  ui.onInteract = () => interact();
  ui.onVirtualKey = (code, on) => vehicle.setVirtualKey(code, on);
  ui.onQuestChange = (sig, pill) => hud.noteQuest(sig, pill);
  ui.onBuildPanel = (on) => hud.setHold(on);
  ui.onContinue = () => { started = true; ui.hideStartMenu(); bgm.start(); };
  ui.onNewGame = () => {
    clearSave();
    try { sessionStorage.setItem('tl2-autostart', '1'); } catch (e) { /* bo qua */ }
    location.reload();
  };
  ui.onPause = () => setPaused(true);
  ui.onResume = () => setPaused(false);
  ui.onToggleSound = () => { sfx.setEnabled(!sfx.enabled); ui.setSoundLabel(sfx.enabled); bgm.setEnabled(sfx.enabled); doSave('sound'); };
  ui.onFov = (v, commit) => { gameCam.setBaseFov(v); if (commit) doSave('fov'); };

  player = new Player(camera, renderer.domElement, worldState.colliders);
  player.onLockChange = (locked) => { if (locked) ui.hideStartTip(); };
  if (player.isTouch) ui.enableTouch(player); else ui.showStartTip();

  nav = new NavGuide(scene, camera);
  nav.setDistricts(worldState.zones);
  objectives.bind(collect, vehicle, player, nav);

  // --- Khoi phuc tien trinh da luu ---
  const save = loadSave();
  let restored = false;
  if (save) {
    collect.restore(save.takenNodeIndexes, save.inventory);
    if (save.vehicle) vehicle.restore(save.vehicle);
    ui.selPaint = vehicle.paint;
    if (save.player) {
      player.pos.set(
        THREE.MathUtils.clamp(save.player.x || 0, -WORLD.bound, WORLD.bound), 0,
        THREE.MathUtils.clamp(save.player.z || 10, -WORLD.bound, WORLD.bound));
      if (typeof save.player.yaw === 'number') player.yaw = save.player.yaw;
      player._applyCam(0);
    }
    finale = !!save.finale;
    sunset = save.sunset || 0;
    if (finale) ui.setVignette(true);
    discovered = new Set(save.discoveredDistricts || []);
    playTime = save.playTime || 0;
    sfx.setEnabled(save.soundOn !== false);
    ui.setSoundLabel(sfx.enabled);
    bgm.setEnabled(sfx.enabled);
    if (typeof save.fov === 'number') { gameCam.setBaseFov(save.fov); ui.setFov(gameCam.baseFov); }
    ui.setInventory(collect.inventory);
    restored = true;
  }

  // Khu spawn tinh luon la da kham pha (khong toast)
  const dn0 = worldState.districtNameAt ? worldState.districtNameAt(player.pos.x, player.pos.z) : null;
  if (dn0) discovered.add(dn0);

  const missing = Object.entries(masters).filter(([, v]) => !v).map(([k]) => k);
  ui.hideLoading();
  if (missing.length) console.warn('[game] Cac model con thieu (chi dev):', missing.join(', '));
  let autoStart = false;
  try { autoStart = sessionStorage.getItem('tl2-autostart') === '1'; sessionStorage.removeItem('tl2-autostart'); } catch (e) { /* bo qua */ }
  if (autoStart) { started = true; ui.hideStartMenu(); } else ui.showStartMenu(hasSave());
  refreshObjective();
  if (restored) ui.toast('Đã tải tiến trình đã lưu - bấm Chơi tiếp để đi tiếp nhé', 4500);
  else ui.toast('Chào mừng tới thung lũng! Đi theo cột sáng vàng để nhặt gỗ ở bìa rừng phía bắc', 5000);

  // Hooks cho test tu dong (vo hai voi nguoi choi)
  window.__TL_DEBUG__ = {
    collect, vehicle, player, ui, hud, bgm,
    hudState: () => hud.state(),
    bgmState: () => bgm.state(),
    fov: () => gameCam.info(),
    setBaseFov: (v) => { gameCam.setBaseFov(v); ui.setFov(v); },
    minimapMode: () => (nav ? nav.lastMapMode : null),
    get driving() { return driving; },
    get finale() { return finale; },
    get paused() { return paused; },
    get started() { return started; },
    get target() { return currentTarget; },
    get discovered() { return [...discovered]; },
    startGame: () => { started = true; ui.hideStartMenu(); },
    interact, doSave,
  };
  renderer.setAnimationLoop(tick);
}

function tryBuild() {
  if (!vehicle || !collect || paused || !started) return;
  const before = vehicle.stage;
  if (vehicle.build(collect.inventory, () => {})) {
    sfx.build();
    ui.setInventory(collect.inventory);
    hud.wake('build');
    ui.toast(`Đã lắp xong: ${STAGES[before].name} (${vehicle.stage}/4)`, 3200);
    if (vehicle.built) ui.toast('Chiếc xe hoàn thiện! Bấm E gần xe để lên xe thôi', 4500);
    refreshObjective();
    doSave('build');
  }
}

function interact() {
  if (!player || !vehicle || paused || !started) return;
  if (driving) {
    driving = false;
    vehicle.stopDriving();
    ui.setDriveHud(false);
    hud.setDriving(false);
    const h = vehicle.heading;
    player.pos.set(
      THREE.MathUtils.clamp(vehicle.pos.x - Math.sin(h) * 2.2, -WORLD.bound, WORLD.bound),
      0,
      THREE.MathUtils.clamp(vehicle.pos.z - Math.cos(h) * 2.2, -WORLD.bound, WORLD.bound)
    );
    player.yaw = Math.atan2(-Math.cos(h), Math.sin(h));
    player.enabled = true;
    refreshObjective();
    doSave('exit-car');
    return;
  }
  const node = collect.nearest(player.pos, 2.2);
  if (node) { collect.collect(node); sfx.collect(); return; }
  if (vehicle.built && player.pos.distanceTo(vehicle.pos) < 3.4) {
    driving = true;
    vehicle.startDriving();
    hud.setDriving(true);
    player.enabled = false;
    ui.hideStartTip();
    if (document.pointerLockElement) document.exitPointerLock();
    ui.toast('Lên xe! W - ga, S - phanh/lùi, A/D - lái, E - xuống xe', 4000);
    refreshObjective();
    return;
  }
  if (player.pos.distanceTo(WORLD.buildPad) < 5) tryBuild();
}

// Phim tat toan cuc + danh thuc BGM: input.js (H/Tab, P, Esc, E)
bindGlobalInput({ hud, bgm, interact, setPaused, getState: () => ({ started, paused }) });

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  // Menu bat dau / tam dung: chi render, khong cap nhat gameplay
  if (!started || paused) {
    renderer.render(scene, camera);
    return;
  }
  playTime += dt;

  if (driving) sunset = Math.min(1, sunset + dt / 80);
  if (finale) sunset = Math.min(1, sunset + dt / 18);
  daylight.apply(sunset);

  const focus = driving ? vehicle.pos : player.pos;
  worldState.update(dt, t, sunset, focus);
  const dn = worldState.districtNameAt ? worldState.districtNameAt(focus.x, focus.z) : null;
  if (dn !== tick._lastDistrict) {
    if (dn && tick._lastDistrict !== undefined) {
      if (!discovered.has(dn)) {
        discovered.add(dn);
        ui.toast(`Khu mới: ${dn} - Đã khám phá ${discovered.size}/${totalDistricts} khu`, 2800);
        hud.wake('district');
        doSave('district');
      } else {
        ui.toast(dn, 2000);
      }
      refreshObjective();
    }
    tick._lastDistrict = dn;
  }
  collect.update(t);
  vehicle.update(dt, camera, t, sunset);
  if (!driving) player.update(dt);

  // HUD huong C: dang di chuyen/lai xe thi giu giao dien thuc (hud.js tu dem 4s)
  hud.update(driving ? Math.abs(vehicle.speed) > 0.3 : !!(player._moving || (player.joy && player.joy.active)));

  if (driving && !finale && vehicle.pos.distanceTo(WORLD.gatePos) < 4.2) {
    finale = true;
    ui.toast('Hoàng hôn trên thung lũng... Chiếc xe tự lắp đầu tiên đã lăn bánh!', 6000);
    ui.setVignette(true);
    sfx.finale();
    refreshObjective();
    doSave('finale');
  }

  // Chi dan duong: tinh lai muc tieu dinh ky + cap nhat compass/minimap/waypoint
  navTimer -= dt;
  if (navTimer <= 0) { navTimer = 0.4; currentTarget = objectives.computeTarget(driving, finale); if (nav) nav.setTarget(currentTarget); }
  if (nav) {
    const bearing = driving ? bearingOf(Math.cos(vehicle.heading), -Math.sin(vehicle.heading)) : -player.yaw;
    nav.vehiclePos = vehicle.pos;
    nav.update(dt, t, focus, bearing);
  }

  // HUD toc do khi lai
  ui.setDriveHud(driving, driving ? vehicle.speed * 3.6 : 0);

  // Tu luu moi 5s neu da di chuyen
  saveTimer += dt;
  if (saveTimer >= 5) {
    saveTimer = 0;
    if (focus.distanceTo(lastSavePos) > 1.5) doSave('auto');
  }

  // Prompt + bang lap rap theo ngu canh
  if (driving) {
    ui.setPrompt('E - Xuống xe');
    ui.hideBuildPanel();
  } else {
    const node = collect.nearest(player.pos, 2.2);
    const nearPad = player.pos.distanceTo(WORLD.buildPad) < 5;
    if (node) ui.setPrompt(`E - Nhặt ${node.label} (+${node.amount} ${RES_LABEL[node.type]})`);
    else if (vehicle.built && player.pos.distanceTo(vehicle.pos) < 3.4) ui.setPrompt('E - Lên xe');
    else if (nearPad && vehicle.stage < 4) {
      const chk = vehicle.canAfford(collect.inventory);
      ui.setPrompt(chk.ok ? `E - Lắp ráp: ${STAGES[vehicle.stage].name}` : 'Gara: chưa đủ vật liệu - xem bảng bên phải');
    } else ui.setPrompt(null);
    if (nearPad) ui.showBuildPanel(vehicle, collect.inventory); else ui.hideBuildPanel();
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  gameCam.resize(); // tinh lai aspect + FOV doc theo ti le man moi
  renderer.setSize(window.innerWidth, window.innerHeight);
});

init().catch((e) => {
  console.error('[game] Loi khoi dong:', e);
  ui.showLoading(1, 'Có lỗi khi khởi động - xem console. Game vẫn thử chạy với những gì đã nạp.');
  ui.hideLoading();
});
