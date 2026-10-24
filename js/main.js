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
import { Character } from './character.js';
import { TreasureSystem, TREASURE_DEFS, TREASURE_BY_DISTRICT, FLAG_UNLOCK_COUNT } from './treasures.js';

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

let worldState, collect, vehicle, player, nav, character, treasures;
let sunset = 0, finale = false, driving = false;
let paused = false, started = false;
let playTime = 0, totalDistricts = 13;
let discovered = new Set();
let currentTarget = null;
let currentDistrictName = null;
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
    // V3 Wave 2: key các khu đã tìm được vật phẩm riêng.
    treasures: treasures ? [...treasures.found] : [],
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
  currentTarget = objectives.refresh(driving, finale, discovered, totalDistricts, currentDistrictName);
}

// V3 Wave 2: hàng Sổ khám phá — khu nhà + 12 khu có vật phẩm riêng.
function buildJournalRows() {
  const rows = [{
    district: 'Thung Lũng Nông Trại', treasure: 'Khu nhà — gara của bạn',
    paintColor: null, visited: discovered.has('Thung Lũng Nông Trại'), found: null,
  }];
  for (const t of TREASURE_DEFS) {
    rows.push({
      district: t.district, treasure: t.name, paintColor: t.paint.color,
      visited: discovered.has(t.district), found: treasures ? treasures.found.has(t.key) : false,
    });
  }
  return rows;
}

function openJournal() {
  const rows = buildJournalRows();
  const found = treasures ? treasures.count : 0;
  ui.renderJournal(rows, `Vật phẩm khu: ${found}/12 - Đã tới ${discovered.size}/${totalDistricts} khu`);
  ui.showJournal(true);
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
  await Promise.all([...new Set([...NODE_DEFS, ...TREASURE_DEFS].map((n) => n.slug))].map(async (slug) => {
    if (!(slug in masters)) masters[slug] = await loadMaster(loader, slug);
  }));

  collect = new CollectSystem(scene, masters, worldState.colliders);
  // V3 Wave 2: vật phẩm riêng theo khu (hệ thống riêng, không lẫn túi vật liệu).
  treasures = new TreasureSystem(scene, masters);
  treasures.onTreasure = (node) => {
    if (character) character.notePickup();
    ui.renderPaints([...treasures.found], vehicle.paint.color);
    // Gộp thông báo thành 1 toast (2 toast liên tiếp sẽ đè nhau, mất tin đầu).
    if (treasures.count === FLAG_UNLOCK_COUNT && !vehicle.flagUnlocked) {
      vehicle.setFlagVisible(true);
      ui.toast(`Tìm thấy ${node.name}! Mở khóa màu sơn ${node.paint.name} + cờ xe vàng`, 5000);
    } else {
      ui.toast(`Tìm thấy ${node.name}! Mở khóa màu sơn ${node.paint.name}`, 4500);
    }
    refreshObjective();
    doSave('treasure');
  };
  collect.onChange = (inv, node) => {
    ui.setInventory(inv);
    ui.toast(`+${node.amount} ${RES_LABEL[node.type]} - ${node.label}`, 2200);
    hud.wake('collect');
    if (character) character.notePickup();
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
  ui.onJournal = () => openJournal();

  player = new Player(camera, renderer.domElement, worldState.colliders);
  player.onLockChange = (locked) => { if (locked) ui.hideStartTip(); };
  if (player.isTouch) ui.enableTouch(player); else ui.showStartTip();

  // V3 Wave 1: nhân vật chính Casual_Male (nạp trước khi tắt loading để
  // khung đầu tiên đã thấy nhân vật; nạp lỗi thì game vẫn chạy góc thứ nhất).
  character = new Character(scene, loader);
  await character.load();
  character.setFirstPerson(player.viewMode === 'first');

  nav = new NavGuide(scene, camera);
  nav.setDistricts(worldState.zones);
  objectives.bind(collect, vehicle, player, nav, treasures);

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
    // V3 Wave 2: khôi phục vật phẩm khu + màu sơn đã mở + cờ xe.
    treasures.restore(save.treasures);
    if (treasures.count >= FLAG_UNLOCK_COUNT) vehicle.setFlagVisible(true);
    ui.renderPaints([...treasures.found], vehicle.paint.color);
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
    collect, vehicle, player, ui, hud, bgm, character, treasures,
    treasureFound: () => (treasures ? [...treasures.found] : []),
    journalRows: () => buildJournalRows(),
    viewMode: () => player.viewMode,
    toggleView: () => { const m = player.toggleView(); if (character) character.setFirstPerson(m === 'first'); return m; },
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
    if (character) character.setOnFoot();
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
  // V3 Wave 2: vật phẩm khu ưu tiên trước vật liệu (không bao giờ chồng vị trí,
  // nhưng thứ tự này tránh nhầm khi 2 vòng sáng kề nhau).
  const tnode = treasures ? treasures.nearest(player.pos, 2.2) : null;
  if (tnode) { treasures.collect(tnode); sfx.collect(); return; }
  const node = collect.nearest(player.pos, 2.2);
  if (node) { collect.collect(node); sfx.collect(); return; }
  if (vehicle.built && player.pos.distanceTo(vehicle.pos) < 3.4) {
    driving = true;
    vehicle.startDriving();
    if (character) character.setOnVehicle(vehicle);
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

// Phim tat toan cuc + danh thuc BGM: input.js (H/Tab, P, Esc, E, C)
// C đổi góc nhìn — player/character chỉ tồn tại sau init nên guard null.
bindGlobalInput({
  hud, bgm, interact, setPaused,
  getState: () => ({ started, paused }),
  onToggleJournal: () => { if (ui.journalOpen) ui.showJournal(false); else openJournal(); },
  onToggleView: () => {
    if (!player) return;
    const m = player.toggleView();
    if (character) character.setFirstPerson(m === 'first');
  },
});

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  // Menu bat dau / tam dung: chi render, khong cap nhat gameplay
  // (nhan vat van Idle tai cho cho khung hinh "song").
  if (!started || paused) {
    if (character && player) character.updateMenu(dt, player.pos, player.yaw);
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
  currentDistrictName = dn;
  if (dn !== tick._lastDistrict) {
    if (dn && tick._lastDistrict !== undefined) {
      const tr = TREASURE_BY_DISTRICT[dn];
      const trUnfound = tr && treasures && !treasures.found.has(tr.key);
      if (!discovered.has(dn)) {
        discovered.add(dn);
        ui.toast(trUnfound ? `Khu mới: ${dn} - Ở đây có ${tr.name}!` : `Khu mới: ${dn} - Đã khám phá ${discovered.size}/${totalDistricts} khu`, trUnfound ? 4000 : 2800);
        hud.wake('district');
        doSave('district');
      } else if (trUnfound) {
        ui.toast(`Ở ${dn} có ${tr.name} chưa tìm - theo cột sáng vàng`, 3500);
      } else {
        ui.toast(dn, 2000);
      }
      refreshObjective();
    }
    tick._lastDistrict = dn;
  }
  collect.update(t);
  if (treasures) treasures.update(t);
  vehicle.update(dt, camera, t, sunset);
  if (!driving) player.update(dt);
  // V3 Wave 1: nhân vật theo người chơi (đi bộ) hoặc ngồi trên xe (lái).
  // V3 Wave 3: truyền sprinting để Walk/Walk_Carry phát nhanh 1,5× khi chạy.
  if (character) {
    if (driving) character.update(dt, { driving: true });
    else character.update(dt, { pos: player.pos, yaw: player.yaw, moving: !!player._moving, driving: false, sprinting: !!player.sprinting });
  }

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
  if (navTimer <= 0) { navTimer = 0.4; currentTarget = objectives.computeTarget(driving, finale, currentDistrictName); if (nav) nav.setTarget(currentTarget); }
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
    const tnode2 = treasures ? treasures.nearest(player.pos, 2.2) : null;
    const node = collect.nearest(player.pos, 2.2);
    const nearPad = player.pos.distanceTo(WORLD.buildPad) < 5;
    if (tnode2) ui.setPrompt(`E - Nhặt ${tnode2.name} - mở khóa màu sơn ${tnode2.paint.name}`);
    else if (node) ui.setPrompt(`E - Nhặt ${node.label} (+${node.amount} ${RES_LABEL[node.type]})`);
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
