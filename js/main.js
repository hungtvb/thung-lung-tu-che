// main.js — Khởi động game "Thung Lũng Tự Chế v4", nối các module lại với nhau.
// V2: luu tien trinh (save.js), chi dan duong (nav.js), menu bat dau/tam dung,
// quest tracker, HUD toc do, nhiem vu phu kham pha khu.
// Pha CODE SACH: camera/FOV -> camera.js, anh sang ngay/hoang hon -> daylight.js,
// tieng blip -> sfx.js, muc tieu + quest -> objectives.js, phim tat -> input.js.
// main chi con: khoi dong, vong tick, noi day cac he thong, luu game.
import * as THREE from 'three';
import { makeLoader, loadMaster, loadMasters, buildWorld, WORLD, colliderClearance, resolveOverlaps } from './world.js';
import { CollectSystem, NODE_DEFS, RES_LABEL, BACKPACK_CAP } from './collect.js';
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
import { AmbientManager } from './ambient.js';
import { TreasureSystem, TREASURE_DEFS, TREASURE_BY_DISTRICT, FLAG_UNLOCK_COUNT } from './treasures.js';

const ui = new UI();
const bgm = new BgmPlayer();
const sfx = new Sfx();
const ambient = new AmbientManager();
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
// ---- Phase 2b: ngày/đêm, cổng, mùa, tem ----
const DAY_LEN = 360, NIGHT_LEN = 180, CYCLE_LEN = DAY_LEN + NIGHT_LEN; // ngày ~6', đêm ~3'
let isNight = false, nightness = 0, lastDayNight = false;
let season = 1;
let keptPaintColors = new Set(); // màu sơn giữ lại qua "Mùa mới" (theo màu, không theo key)
let lanternLit = false, lanternLight = null; // đèn đồi hoàng hôn (nhiệm vụ đêm)
let tripTypes = new Set(); // loại vật liệu đã nhặt trong chuyến hiện tại (tem Bộ chuyến)
let tripStamp = false; // đã có tem Bộ chuyến (nhặt đủ 4 loại trong 1 chuyến)
let gateOpenPrev = null;
let finaleSweep = -1, finaleSweepFrom = null; // camera sweep 2.5s lúc qua cổng
let gazeSweep = -1, gazeSweepFrom = null; // Phase 2c (review L5): sweep ~3s khi ngam sao
let gateToastArmed = true;
// TEST-ONLY (Phase 2b): bỏ qua renderer.render trong tick để test logic chạy
// ở tốc độ JS thay vì bị kẹt ở 0.4 FPS trên SwiftShader. Mặc định false —
// người chơi không bao giờ chạm tới (chỉ __TL_DEBUG__.setSkipRender bật).
let skipRender = false;
let stepDist = 0, fireTimer = 0, brakeTimer = 0, thudTimer = 0;
// PHYSICS: xe do cua nguoi choi — khi khong lai, xe la vat can chan that
// (r 2.2, cung ban kinh nhu khi lai) de khong di xuyen xe cua minh. Khi
// dang lai thi r = 0 (nguoi choi dang ngoi tren xe, khong tu chan minh).
// Doi tuong nay song trong mang collider chung, main cap nhat moi tick.
// solidInside: xe do van dac ngay ca khi nguoi choi dang dung trong
// bien collider cua no (xuong xe o 2.2m < bien 2.65m) — xem player.js.
const carCollider = { x: 0, z: 0, r: 0, solidInside: true };
let lastTreasureKey = null; // để quest-complete không toast đè toast treasure vừa nhặt
const lastSavePos = new THREE.Vector3(1e9, 0, 1e9);
const clock = new THREE.Clock();

// ---------- SAVE ----------
function gatherSave() {
  if (!collect || !vehicle || !player) return null;
  return {
    inventory: { ...collect.inventory },
    storage: { ...collect.storage },
    takenNodeIndexes: collect.getTakenIndexes(),
    vehicle: vehicle.exportState(),
    // STAGE-1 MAJOR-1: đang lái thì player.update() không chạy nên
    // player.pos đóng băng ở điểm lên xe — ghi nó vào save là load lại
    // người chơi bị tách khỏi xe. Ghi vị trí THẬT (xe khi đang lái).
    // doSave() vốn đã dùng đúng vị trí này cho lastSavePos; chỉ
    // gatherSave() là quên. Format save vẫn v3, migration không đổi.
    player: (() => {
      const live = driving && vehicle ? vehicle.pos : player.pos;
      return { x: +live.x.toFixed(2), z: +live.z.toFixed(2), yaw: +player.yaw.toFixed(4) };
    })(),
    finale, sunset: +sunset.toFixed(3),
    discoveredDistricts: [...discovered],
    // V3 Wave 2: key các khu đã tìm được vật phẩm riêng.
    treasures: treasures ? [...treasures.found] : [],
    playTime: Math.round(playTime),
    soundOn: sfx.enabled,
    fov: gameCam.baseFov,
    // Phase 2b: nhiệm vụ/tem/kho/mùa/đèn.
    quests: objectives.exportState(),
    keptPaints: [...keptPaintColors],
    season,
    lanternLit,
    tripStamp,
  };
}
let saveFailToastAt = 0;
function doSave(reason = 'auto') {
  const data = gatherSave();
  if (!data) return null;
  const saved = writeSave(data);
  if (saved && reason !== 'auto') ui.flashSaved();
  // STAGE-2 perf MINOR-5: lưu hỏng trước đây chỉ warn trong console —
  // nay báo bằng toast không chặn gameplay. Autosave hỏng thì báo tối
  // đa 1 lần / 60s (không spam mỗi chu kỳ 5s); lưu tay thì báo ngay.
  if (!saved) {
    const now = Date.now();
    if (reason !== 'auto' || now - saveFailToastAt > 60000) {
      saveFailToastAt = now;
      ui.toast('Không lưu được tiến trình - bộ nhớ trình duyệt có thể đã đầy', 4500);
    }
  }
  lastSavePos.copy(driving && vehicle ? vehicle.pos : player.pos);
  return saved;
}
window.__TL_SAVE__ = () => doSave('manual');

// ---------- MUC TIEU + CHI DUONG ----------
// Logic nam trong objectives.js; main chi truyen trang thai game hien tai.
function refreshObjective() {
  currentTarget = objectives.refresh(driving, finale, discovered, totalDistricts, currentDistrictName, isNight);
}

// Phase 2b: hàng Sổ = 13 nhiệm vụ khu + 3 nhiệm vụ đêm (objectives.questRows).
// Bấm hàng = chọn nhiệm vụ đang làm (cột sáng chỉ về nhiệm vụ đó).
function buildJournalRows() {
  return objectives.questRows();
}

function openJournal() {
  // STAGE-2 B4 (luật 1 overlay): mở Sổ thì đóng menu tạm dừng nếu đang
  // mở — trước đây Sổ vẽ đè lên pause, nút "Tiếp tục" bị che.
  if (paused) setPaused(false);
  const rows = buildJournalRows();
  const found = treasures ? treasures.count : 0;
  const trip = tripStamp ? ' - Tem Bộ chuyến: có' : '';
  ui.renderJournal(rows, `Vật phẩm khu: ${found}/12 - Đã tới ${discovered.size}/${totalDistricts} khu - Tem: ${objectives.stamps.size}/16${trip}`);
  ui.showJournal(true);
  sfx.journal();
}

// Phase 2b: "Mùa mới" — reset node/treasure/nhiệm vụ/khám phá về 0, GIỮ
// xe đã lắp + màu sơn đã mở + cờ xe. V4 release: GIỮ THÊM kho gara.
// Lưu rồi reload để khởi động sạch.
function startNewSeason() {
  if (!collect || !treasures || !vehicle) return;
  const kept = new Set(keptPaintColors);
  for (const k of treasures.found) {
    const t = TREASURE_DEFS.find((x) => x.key === k);
    if (t) kept.add(t.paint.color);
  }
  keptPaintColors = kept;
  collect.resetAll(true); // V4 release: Mùa mới giữ kho gara
  treasures.resetAll();
  objectives.resetAll();
  // Phase 2c (review L2): xe giu stage >= 1 thi tem farm duoc ghi lai
  // IM LANG nhu "giu theo xe" — khong toast, khong chay lai flow
  // quest-complete o tick dau mua moi (truoc day resetAll xoa tem roi
  // tick dau tu trao lai kem toast "Hoan thanh: Khung xe dau tien").
  if (vehicle.stage >= 1) objectives.stamps.add('farm');
  // Khu đã khám phá reset hẳn về rỗng — khu farm sẽ tự ghi nhận lại khi
  // người chơi xuất hiện ở spawn sau reload (không giữ khu đứng lúc bấm nút,
  // nếu không mùa mới vẫn tính 2/13 khu ngay từ đầu).
  discovered = new Set();
  tripTypes = new Set();
  tripStamp = false;
  lanternLit = false;
  if (lanternLight) lanternLight.intensity = 0;
  finale = false;
  sunset = 0;
  ui.setVignette(false);
  season++;
  // Về vị trí spawn để mùa mới bắt đầu sạch (xe giữ nguyên vị trí? Không —
  // xe là tài sản, giữ vị trí đỗ; chỉ người chơi về spawn).
  player.pos.set(WORLD.startPos.x, 0, WORLD.startPos.z);
  player.yaw = 0;
  doSave('season');
  try { sessionStorage.setItem('tl2-autostart', '1'); } catch (e) { /* bo qua */ }
  location.reload();
}

function setPaused(on) {
  if (!started) return;
  // STAGE-2 B4 (luật 1 overlay): mở pause thì đóng Sổ nếu đang mở.
  if (on && ui.journalOpen) ui.showJournal(false);
  paused = on;
  ui.showPause(on);
  if (on && document.pointerLockElement) document.exitPointerLock();
}

async function init() {
  worldState = await buildWorld(scene, loader);
  if (worldState.zones && worldState.zones.districts) {
    totalDistricts = Object.keys(worldState.zones.districts).length;
  }
  // V4 ambient: bed theo khu (cung nguon districtNameAt nhu HUD) + fallback
  // khu gan nhat / gio trung tinh khi giua cac khu (xem js/ambient.js).
  if (worldState.zones && worldState.zones.districts) {
    ambient.bind(worldState.districtNameAt,
      Object.values(worldState.zones.districts).map((d) => (
        { name: d.name, center: d.center, radius: d.radius })));
  }

  const masters = worldState.masters;
  // STAGE-2 perf MINOR-3: preload node/treasure cũng theo đợt 12 (đỡ flood).
  await loadMasters(loader,
    [...new Set([...NODE_DEFS, ...TREASURE_DEFS].map((n) => n.slug))].filter((slug) => !(slug in masters)),
    masters);
  // STAGE-1 MAJOR-3: node vật liệu/vật phẩm sống suốt phiên — master của
  // chúng không được evict khi gỡ khu (xem unloadDistrict).
  if (worldState.pinSlugs) worldState.pinSlugs([...new Set([...NODE_DEFS, ...TREASURE_DEFS].map((n) => n.slug))]);

  collect = new CollectSystem(scene, masters, worldState.colliders);
  // V3 Wave 2: vật phẩm riêng theo khu (hệ thống riêng, không lẫn túi vật liệu).
  treasures = new TreasureSystem(scene, masters);
  treasures.onTreasure = (node) => {
    if (character) character.notePickup();
    lastTreasureKey = node.key;
    // Phase 2b: gộp rương dungeon — nhặt treasure rương = nhận luôn 5 táo
    // của node táo rương cũ (node đó đã bị ẩn/gộp, xem mergeDungeonChest).
    if (node.key === 'dungeon') {
      const chest = collect.nodes.find((n) => n.slug === 'dun-treasure-chest');
      if (chest && !chest.taken) {
        chest.taken = true;
        if (chest.group) chest.group.visible = false;
        if (chest.ring) chest.ring.visible = false;
        const space = BACKPACK_CAP - collect.totalUnits();
        const toPack = Math.max(0, Math.min(5, space));
        collect.inventory.apple += toPack;
        collect.storage.apple += (5 - toPack);
        tripTypes.add('apple');
        ui.setInventory(collect.inventory);
        ui.setBackpack(collect.totalUnits(), BACKPACK_CAP);
      }
    }
    ui.renderPaints([...treasures.found], vehicle.paint.color, [...keptPaintColors]);
    sfx.treasure();
    // Gộp thông báo thành 1 toast (2 toast liên tiếp sẽ đè nhau, mất tin đầu).
    if (treasures.count === FLAG_UNLOCK_COUNT && !vehicle.flagUnlocked) {
      vehicle.setFlagVisible(true);
      ui.toast(`Tìm thấy ${node.name}! Mở khóa màu sơn ${node.paint.name} + cờ xe vàng`, 5000);
    } else if (node.key === 'dungeon') {
      ui.toast(`Tìm thấy ${node.name}! Mở khóa màu sơn ${node.paint.name} + 5 táo trong rương`, 5000);
    } else {
      ui.toast(`Tìm thấy ${node.name}! Mở khóa màu sơn ${node.paint.name}`, 4500);
    }
    refreshObjective();
    doSave('treasure');
  };
  collect.onChange = (inv, node) => {
    ui.setInventory(inv);
    ui.setBackpack(collect.totalUnits(), BACKPACK_CAP);
    tripTypes.add(node.type);
    sfx.pickup(node.type);
    ui.toast(`+${node.amount} ${RES_LABEL[node.type]} - ${node.label}`, 2200);
    hud.wake('collect');
    if (character) character.notePickup();
    refreshObjective();
    doSave('collect');
  };
  vehicle = new Vehicle(scene, masters, worldState.colliders);
  // PHYSICS: dang ky collider xe do vao mang chung (main cap nhat moi tick).
  worldState.colliders.push(carCollider);
  vehicle.setPaint(ui.selPaint);
  ui.onPaint = (p) => vehicle.setPaint(p);
  ui.onBuild = () => tryBuild();
  ui.onInteract = () => interact();
  ui.onVirtualKey = (code, on) => vehicle.setVirtualKey(code, on);
  ui.onQuestChange = (sig, pill) => hud.noteQuest(sig, pill);
  ui.onBuildPanel = (on) => hud.setHold(on);
  ui.onContinue = () => { started = true; ui.hideStartMenu(); bgm.start(); ambient.start(); };
  ui.onNewGame = () => {
    clearSave();
    try { sessionStorage.setItem('tl2-autostart', '1'); } catch (e) { /* bo qua */ }
    location.reload();
  };
  ui.onPause = () => setPaused(true);
  ui.onResume = () => setPaused(false);
  ui.onToggleSound = () => { sfx.setEnabled(!sfx.enabled); ambient.setEnabled(sfx.enabled); ui.setSoundLabel(sfx.enabled); doSave('sound'); };
  ui.onFov = (v, commit) => { gameCam.setBaseFov(v); if (commit) doSave('fov'); };
  ui.onUiClick = () => sfx.ui_click();
  ui.onToggleView = () => {
    if (!player) return;
    const m = player.toggleView();
    if (character) character.setFirstPerson(m === 'first');
  };
  ui.onJournal = () => openJournal();
  ui.onJournalClose = () => sfx.ui_back();
  ui.onQuestSelect = (id) => {
    objectives.selectQuest(id);
    const q = objectives.questById(id);
    ui.showJournal(false);
    if (q) {
      if (objectives.isQuestDone(q)) ui.toast(`Nhiệm vụ "${q.title}" đã xong - chọn nhiệm vụ khác trong Sổ nhé`, 3500);
      else ui.toast(`Đang làm: ${q.title} - đi theo cột sáng vàng`, 3500);
    }
    sfx.journal();
    refreshObjective();
    doSave('quest');
  };
  ui.onStore = () => storeAtGarage();
  ui.onSeason = () => startNewSeason();

  player = new Player(camera, renderer.domElement, worldState.colliders);
  // Phase 2b: tutorial không chữ — không còn start-tip (hướng dẫn chỉ còn
  // trong Help overlay tra cứu tự chọn; dẫn đường bằng cột sáng + vòng sáng).
  if (player.isTouch) ui.enableTouch(player);

  // V3 Wave 1: nhân vật chính Casual_Male (nạp trước khi tắt loading để
  // khung đầu tiên đã thấy nhân vật; nạp lỗi thì game vẫn chạy góc thứ nhất).
  character = new Character(scene, loader);
  await character.load();
  character.setFirstPerson(player.viewMode === 'first');

  nav = new NavGuide(scene, camera);
  nav.setDistricts(worldState.zones);
  objectives.bind(collect, vehicle, player, nav, treasures, worldState.zones);
  // Phase 2b: callback nhiệm vụ — bước nhiều mốc thì báo tiến độ, xong
  // nhiệm vụ thì đóng tem (trừ trường hợp vừa nhặt treasure: toast
  // treasure đã báo rồi, tránh đè nhau).
  objectives.onStepDone = (q, step, done, total) => {
    if (q.steps.length > 1) ui.toast(`${q.title}: ${step.label} (${done}/${total})`, 2800);
  };
  objectives.onQuestComplete = (q) => {
    if (q.treasureKey && q.treasureKey === lastTreasureKey) { lastTreasureKey = null; return; }
    ui.toast(`Hoàn thành: ${q.title} - Đóng tem hành trình!`, 4500);
    sfx.treasure();
    refreshObjective();
    doSave('quest-done');
  };
  // Phase 2b: gộp rương dungeon — xem mergeDungeonChest() (gọi sau restore
  // để xử lý đúng cả save cũ đã nhặt rương/treasure từ trước).
  // Phase 2b: đèn nhiệm vụ đêm tại đồi hoàng hôn — PointLight riêng,
  // tắt mặc định, sáng khi thắp (hoặc save cũ đã thắp).
  lanternLight = new THREE.PointLight(0xffb45c, 0, 14, 1.8);
  lanternLight.position.set(-40, 1.6, 438.2);
  scene.add(lanternLight);

  // --- Khoi phuc tien trinh da luu ---
  const save = loadSave();
  let restored = false;
  if (save) {
    collect.restore(save.takenNodeIndexes, save.inventory, save.storage);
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
    ambient.setEnabled(sfx.enabled); // ambient khoi dong sau, co da ghi nho
    ui.setSoundLabel(sfx.enabled);
    if (typeof save.fov === 'number') { gameCam.setBaseFov(save.fov); ui.setFov(gameCam.baseFov); }
    ui.setInventory(collect.inventory);
    // V3 Wave 2: khôi phục vật phẩm khu + màu sơn đã mở + cờ xe.
    treasures.restore(save.treasures);
    if (treasures.count >= FLAG_UNLOCK_COUNT) vehicle.setFlagVisible(true);
    // Phase 2b: khôi phục nhiệm vụ/tem/mùa/đèn (save v2 thiếu -> mặc định).
    objectives.restoreState(save.quests);
    keptPaintColors = new Set(save.keptPaints || []);
    season = save.season || 1;
    tripStamp = !!save.tripStamp;
    lanternLit = !!save.lanternLit;
    if (lanternLit && lanternLight) lanternLight.intensity = 14;
    ui.renderPaints([...treasures.found], vehicle.paint.color, [...keptPaintColors]);
    ui.setBackpack(collect.totalUnits(), BACKPACK_CAP);
    // Save cũ đã tìm treasure dungeon nhưng chưa nhặt node táo rương:
    // gộp hồi tố — cộng 5 táo vào kho, đánh dấu node đã lấy.
    if (treasures.found.has('dungeon')) {
      const chest = collect.nodes.find((n) => n.slug === 'dun-treasure-chest');
      if (chest && !chest.taken) {
        chest.taken = true;
        collect.storage.apple += 5;
        if (chest.group) chest.group.visible = false;
        if (chest.ring) chest.ring.visible = false;
      }
    }
    restored = true;
  }
  mergeDungeonChest();

  // Khu spawn tinh luon la da kham pha (khong toast)
  const dn0 = worldState.districtNameAt ? worldState.districtNameAt(player.pos.x, player.pos.z) : null;
  if (dn0) discovered.add(dn0);

  const missing = Object.entries(masters).filter(([, v]) => !v).map(([k]) => k);
  ui.hideLoading();
  if (missing.length) console.warn('[game] Cac model con thieu (chi dev):', missing.join(', '));
  let autoStart = false;
  try { autoStart = sessionStorage.getItem('tl2-autostart') === '1'; sessionStorage.removeItem('tl2-autostart'); } catch (e) { /* bo qua */ }
  if (autoStart) { started = true; ui.hideStartMenu(); ambient.start(); } else ui.showStartMenu(hasSave());
  refreshObjective();
  // Phase 2c (review L3): toast chao mung chi la loi chao, khong day
  // thao tac (chu quest trong quest-panel la noi dung nhiem vu, duoc giu).
  if (restored) ui.toast('Đã tải tiến trình đã lưu!', 3500);
  else ui.toast('Chào mừng tới thung lũng!', 3500);

  // Hooks cho test tu dong (vo hai voi nguoi choi)
  window.__TL_DEBUG__ = {
    collect, vehicle, player, ui, hud, bgm, character, treasures, objectives,
    treasureFound: () => (treasures ? [...treasures.found] : []),
    journalRows: () => buildJournalRows(),
    get stamps() { return [...objectives.stamps]; },
    get isNight() { return isNight; },
    get nightness() { return nightness; },
    get season() { return season; },
    get gateOpen() { return gateOpenPrev; },
    // TEST-ONLY (PHYSICS-FIX S4): toa do buildPad de kiem tra khoang ho
    // voi collider chuong sau khi doi pad.
    buildPad: () => [WORLD.buildPad.x, WORLD.buildPad.z],
    // Phase 2b: hook test — vị trí camera (kiểm tra camera lái ở phía sau xe)
    // và trạng thái rào cổng (đóng = rào hiện, mở = rào ẩn).
    get cameraPos() { return [camera.position.x, camera.position.y, camera.position.z]; },
    // TEST-ONLY (ROOF-RAISE v9): đặt trực tiếp camera cho ảnh kiểm tra
    // (chụp khi paused — vòng lặp paused chỉ render, không cập nhật gameplay,
    // nên camera giữ nguyên vị trí đã đặt). Không ảnh hưởng gameplay.
    setCamera: (x, y, z, tx, ty, tz) => { camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); },
    get gateBarrierVisible() { return !gateOpenPrev; },
    // TEST-ONLY (BEAUTY B1): cỡ shadow map mặt trời (2048 desktop /
    // 1024 cảm ứng) để kiểm fallback mobile.
    get shadowMapSize() { return daylight.sun.shadow.mapSize.x; },
    // TEST-ONLY: bật/tắt bỏ qua render (xem chú thích ở `skipRender`).
    setSkipRender(v) { skipRender = !!v; },
    get skipRender() { return skipRender; },
    // TEST-ONLY: đặt trực tiếp tập khu đã khám phá (dùng cho ảnh cổng mở —
    // logic khám phá thật đã verify ở T8 bằng teleport từng khu; hook này chỉ
    // tránh crash OOM khi stream 8 khu model thật cùng lúc trên SwiftShader).
    setDiscovered(names) { for (const n of names) discovered.add(n); },
    // TEST-ONLY (STAGE-2): thay toàn bộ tập khu đã khám phá (setDiscovered
    // chỉ cộng thêm nên không thể quay về trạng thái "cổng đóng" sau khi
    // đã đặt 8 khu — hook này cho phép test đóng/mở cổng trên cùng 1 page).
    resetDiscovered(names) { discovered = new Set(names || []); },
    get tripStamp() { return tripStamp; },
    setPlayTime: (v) => { playTime = v; },
    // TEST-ONLY (STAGE-2 focused re-probe): đọc nightness/sunset hiện tại
    // của tick — để phân biệt "code dim mây sai" với "lúc đo chưa phải đêm".
    get nightness() { return nightness; },
    get sunset() { return sunset; },
    viewMode: () => player.viewMode,
    toggleView: () => { const m = player.toggleView(); if (character) character.setFirstPerson(m === 'first'); return m; },
    // TEST-ONLY (Phase 2c L5): kich sweep ngam sao ma khong can dem that.
    gazeSweepTest: () => { if (started && !driving) { gazeSweep = 0; gazeSweepFrom = camera.position.clone(); } },
    get gazeSweep() { return gazeSweep; },
    hudState: () => hud.state(),
    bgmState: () => bgm.state(),
    ambientState: () => ambient.state(),
    // TEST-ONLY: giong nut am thanh (SFX + ambient cung tat/mo).
    setSoundEnabled: (v) => { sfx.setEnabled(v); ambient.setEnabled(v); ui.setSoundLabel(v); },
    // TEST-ONLY (STAGE-2): số liệu mây/đom đóm/vòm trời để verify V-1,
    // V-7, V-8, V-3 bằng số (màu vật liệu mây GLB theo khu, màu/opacity
    // sprite mây, số điểm + cỡ đom đóm, màu uniform vòm trời). Chỉ đọc,
    // không đổi gameplay.
    cloudInfo: () => {
      const out = { sprites: [], glb: {} };
      if (worldState && worldState.clouds) {
        for (const c of worldState.clouds) {
          out.sprites.push({ opacity: +c.sp.material.opacity.toFixed(3), color: '#' + c.sp.material.color.getHexString(), pos: [Math.round(c.sp.position.x), Math.round(c.sp.position.y), Math.round(c.sp.position.z)] });
        }
      }
      if (worldState && worldState.districts) {
        for (const [id, D] of Object.entries(worldState.districts)) {
          if (D.status === 'loaded' && D.cloudMats) {
            // STAGE-2 focused re-probe: kèm shade để tách base = lum/shade
            // (base đêm phải ≈0.275 nếu nightExtra chạy, ≈0.55 nếu không).
            out.glb[id] = D.cloudMats.map((m) => ({ hex: '#' + m.color.getHexString(), shade: +(m.userData.shade || 1).toFixed(3) }));
          }
        }
      }
      return out;
    },
    fireflyInfo: () => {
      const fp = worldState && worldState.fireflyPoints;
      if (!fp) return null;
      return {
        count: fp.geometry.attributes.position.count,
        size: fp.material.size,
        opacity: +fp.material.opacity.toFixed(3),
        visible: fp.visible,
      };
    },
    skyInfo: () => {
      const u = daylight.skyMat.uniforms;
      return {
        horizon: '#' + u.horizonColor.value.getHexString(),
        top: '#' + u.topColor.value.getHexString(),
      };
    },
    bgmSwell: (target, ms) => bgm.swellTo(target, ms),
    fov: () => gameCam.info(),
    // TEST-ONLY (VISUAL): dat truc tiep do hoang hon de chup troi 4 thoi
    // diem ma khong can lai xe; do perf renderer (draw call / tris).
    setSunset: (v) => { sunset = THREE.MathUtils.clamp(v, 0, 1); },
    perf: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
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
  if (vehicle.build(collect.inventory, () => {}, collect.storage)) {
    sfx.build();
    ui.setInventory(collect.inventory);
    ui.setBackpack(collect.totalUnits(), BACKPACK_CAP);
    hud.wake('build');
    ui.toast(`Đã lắp xong: ${STAGES[before].name} (${vehicle.stage}/4)`, 3200);
    if (vehicle.built) ui.toast('Chiếc xe hoàn thiện! Bấm E gần xe để lên xe thôi', 4500);
    refreshObjective();
    doSave('build');
  }
}

// Phase 2b: gộp rương dungeon — node táo rương cũ (315,-435) và treasure
// rương (370,-365) cùng slug thành 1 tương tác: ẩn node táo khỏi thế
// giới (suppressed: nearest() bỏ qua), nhặt treasure sẽ nhận luôn 5 táo
// (xem treasures.onTreasure). Node đã nhặt từ trước thì giữ nguyên.
function mergeDungeonChest() {
  if (!collect) return;
  const chest = collect.nodes.find((n) => n.slug === 'dun-treasure-chest');
  if (!chest || chest.taken) return;
  chest.suppressed = true;
  if (chest.group) chest.group.visible = false;
  if (chest.ring) chest.ring.visible = false;
}

// Phase 2b: cất toàn bộ balo vào kho gara + xét tem Bộ chuyến (đủ 4 loại
// trong 1 chuyến, không timer). Chỉ dùng được khi đang đứng gần gara.
function storeAtGarage() {
  if (!collect || !player || paused || !started) return;
  if (player.pos.distanceTo(WORLD.buildPad) > 5) return;
  const moved = collect.storeAll();
  if (moved <= 0) { ui.toast('Balo đang trống - không có gì để cất', 2500); return; }
  let msg = `Đã cất ${moved} đơn vị vào kho gara`;
  if (!tripStamp && ['wood', 'scrap', 'tire', 'apple'].every((t) => tripTypes.has(t))) {
    tripStamp = true;
    msg += ' - Đủ 4 loại trong 1 chuyến: đóng tem Bộ chuyến!';
    sfx.treasure();
  } else {
    sfx.ui_click();
  }
  tripTypes = new Set();
  ui.setInventory(collect.inventory);
  ui.setBackpack(collect.totalUnits(), BACKPACK_CAP);
  ui.toast(msg, 4200);
  refreshObjective();
  doSave('store');
}

function interact() {
  if (!player || !vehicle || paused || !started) return;
  if (driving) {
    driving = false;
    vehicle.stopDriving();
    sfx.engineStop();
    if (character) character.setOnFoot();
    ui.setDriveHud(false);
    hud.setDriving(false);
    const h = vehicle.heading;
    // STAGE-1 M1: xuống xe ở 2.2m KHÔNG kiểm collider là đường vào của
    // blocker B1 (đáp xuống trong biên chuồng rồi đi xuyên chuồng). Nay
    // thử phía hiện tại trước, rồi phía đối diện; mỗi ứng viên đều được
    // đẩy ra khỏi mọi collider (trừ xe đỗ của mình — resolveOverlaps đã
    // miễn solidInside) sao cho clearance >= 0.45m mới nhận. Ứng viên
    // vẫn kẹt sau khi đẩy thì thử phía kia; hết cách mới nhận ứng viên
    // đã đẩy (tick đi bộ sau đó sẽ đẩy tiếp ra biên gần nhất).
    const R = 0.45;
    const sx = -Math.sin(h), sz = -Math.cos(h);
    let spot = null;
    for (const side of [1, -1]) {
      const cand = { x: vehicle.pos.x + sx * 2.2 * side, z: vehicle.pos.z + sz * 2.2 * side };
      resolveOverlaps(player.colliders, cand, R);
      cand.x = THREE.MathUtils.clamp(cand.x, -WORLD.bound, WORLD.bound);
      cand.z = Math.min(THREE.MathUtils.clamp(cand.z, -WORLD.bound, WORLD.bound), 489.5);
      const inside = player.colliders.some((c) => !c.solidInside && colliderClearance(c, cand.x, cand.z) < R);
      if (!inside) { spot = cand; break; }
      if (!spot) spot = cand;
    }
    player.pos.set(spot.x, 0, spot.z);
    player.yaw = Math.atan2(-Math.cos(h), Math.sin(h));
    player.enabled = true;
    refreshObjective();
    doSave('exit-car');
    return;
  }
  // V3 Wave 2: vật phẩm khu ưu tiên trước vật liệu (không bao giờ chồng vị trí,
  // nhưng thứ tự này tránh nhầm khi 2 vòng sáng kề nhau).
  const tnode = treasures ? treasures.nearest(player.pos, 2.2) : null;
  if (tnode) { treasures.collect(tnode); return; }
  // Phase 2b: tương tác nhiệm vụ (tặng táo / thắp đèn / ngắm sao).
  const qi = objectives.interactQuest(player.pos, isNight, collect.inventory.apple);
  if (qi) {
    if (!qi.ready) { ui.toast(qi.reason, 2800); return; }
    if (qi.step.kind === 'gift') {
      collect.inventory.apple -= 3;
      ui.setInventory(collect.inventory);
      ui.setBackpack(collect.totalUnits(), BACKPACK_CAP);
      ui.toast('Đã tặng 3 táo cho làng!', 3200);
      sfx.gift();
    } else if (qi.step.kind === 'light') {
      lanternLit = true;
      if (lanternLight) lanternLight.intensity = 14;
      ui.toast('Đã thắp đèn đồi hoàng hôn!', 3200);
      sfx.lantern();
    } else if (qi.step.kind === 'gaze') {
      ui.toast('Ngắm sao trên đồi bình minh...', 3200);
      sfx.viewpoint();
      // Phase 2c (review L5): dong tu Ngam co sweep camera ~3s nhu design
      // (giong co che sweep finale, doc lap — khong dung chung bien).
      gazeSweep = 0;
      gazeSweepFrom = camera.position.clone();
    }
    objectives.completeStep(qi.quest.id, qi.stepIndex);
    refreshObjective();
    doSave('quest-step');
    return;
  }
  const node = collect.nearest(player.pos, 2.2);
  if (node) {
    const got = collect.collect(node);
    if (!got && collect.lastRefusal === 'full') {
      // STAGE-2 MINOR-1: nhắn đúng lý do thật — đầy hẳn thì giữ câu cũ,
      // còn chỗ nhưng không đủ cho vật này thì nói rõ số chỗ còn lại.
      const info = collect.refusalInfo(node);
      ui.toast(info.full
        ? 'Balo đầy (12/12) - về gara cất vào kho rồi nhặt tiếp nhé'
        : `Balo còn ${info.remaining} chỗ - chưa đủ cho ${node.label} (+${info.need})`, 3500);
      sfx.denied();
    }
    return;
  }
  if (vehicle.built && player.pos.distanceTo(vehicle.pos) < 3.4) {
    driving = true;
    vehicle.startDriving();
    sfx.car_start();
    sfx.engineStart();
    if (character) character.setOnVehicle(vehicle);
    hud.setDriving(true);
    player.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    ui.toast('Lên xe!', 2500);
    refreshObjective();
    return;
  }
  if (player.pos.distanceTo(WORLD.buildPad) < 5) {
    // Gần gara: đủ vật liệu thì lắp, không thì cất balo vào kho.
    if (vehicle.canAfford(collect.inventory, collect.storage).ok) tryBuild();
    else if (collect.totalUnits() > 0) storeAtGarage();
  }
}

// Phim tat toan cuc + danh thuc BGM: input.js (H/Tab, P, Esc, E, C)
// C đổi góc nhìn — player/character chỉ tồn tại sau init nên guard null.
// STAGE-2 B1: hideStartMenu reset HUD qua callback này (xem ui.js).
ui.onHudReset = () => hud.resetManual();
bindGlobalInput({
  hud, bgm, interact, setPaused,
  getState: () => ({ started, paused, journalOpen: ui.journalOpen }),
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
    if (!skipRender) renderer.render(scene, camera);
    return;
  }
  playTime += dt;

  if (driving) sunset = Math.min(1, sunset + dt / 80);
  if (finale) sunset = Math.min(1, sunset + dt / 18);
  // Phase 2b: chu kỳ ngày/đêm thật theo thời gian chơi (ngày ~6', đêm ~3').
  // Đêm tối dần (ramp 30s ở 2 đầu), không chặn nhiệm vụ ngày.
  const cycleT = playTime % CYCLE_LEN;
  isNight = cycleT >= DAY_LEN;
  if (isNight) {
    const tN = cycleT - DAY_LEN;
    nightness = tN < 30 ? tN / 30 : (tN > 150 ? (180 - tN) / 30 : 1);
  } else nightness = 0;
  if (isNight !== lastDayNight) { lastDayNight = isNight; ui.setDayNight(isNight); }
  daylight.apply(sunset);
  daylight.applyNight(nightness);
  // VISUAL FIX M1: vòm trời phải bám camera — shader tính hướng mặt trời /
  // mặt trăng / sao từ gốc tọa độ của vòm, nên vòm đứng yên ở gốc sẽ lệch
  // hướng khi người chơi đi xa spawn (tới ~35° ở biên map). Vòm r=900,
  // camera far 1600 nên bám camera vẫn bao quanh, chỉ sửa hướng.
  daylight.skyDome.position.copy(camera.position);

  const focus = driving ? vehicle.pos : player.pos;
  // BEAUTY B1: bóng đổ bám theo focus (người/xe) thay vì chết ở gốc tọa
  // độ — city/boardwalk/village xa spawn mới có bóng thật. B2: exposure
  // grading theo thời gian (ngày 1,0 → hoàng hôn 1,05 → đêm 0,95).
  daylight.followFocus(focus);
  renderer.toneMappingExposure = daylight.exposure();
  // VISUAL V5: update nhận sunset + nightness riêng (mây + đèn tự gộp).
  worldState.update(dt, t, sunset, nightness, focus);
  // V4 ambient: bed theo khu + de dem phu tren (de blip cu da bo, xem duoi).
  if (started && !ambient.started) ambient.start();
  if (started) ambient.update(dt, focus.x, focus.z, nightness);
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
  // Phase 2b: joystick X lái xe khi đang lái (main chuyển joy sang vehicle).
  vehicle.steerJoy = (driving && player.joy) ? (player.joy.x || 0) : 0;
  vehicle.update(dt, camera, t, sunset, nightness); // Phase 2c L1: den xe theo dem that
  if (!driving) player.update(dt);
  // PHYSICS: FOV noi nhe theo toc do xe (toi da +6) + tieng "cup" khi
  // cham tuong (throttle 0.35s) + cap nhat collider xe do.
  gameCam.setSpeedBoost(driving ? Math.abs(vehicle.speed) * 0.5 : 0);
  // Throttle tieng "cup": giam moi tick, chi phat khi da het 0.35s.
  thudTimer -= dt;
  if (vehicle.wallTouched) {
    vehicle.wallTouched = false;
    if (thudTimer <= 0) { thudTimer = 0.35; sfx.thud(); }
  }
  // STAGE-2 m4: tiếng chạm tường khi ĐI BỘ (player tự throttle 0.8s,
  // main chỉ phát + reset cờ — cùng mẫu với vehicle.wallTouched).
  if (!driving && player.wallTouched) {
    player.wallTouched = false;
    sfx.softThud();
  }
  // Xe do: chi chan khi dang do (khong lai + da co khung xe). Khi dang lai
  // hoac chua lap xe thi "cat" collider ra xa (1e6) thay vi de r=0 tai cho
  // — r=0 tai tam xe se khien camera lai keo ve 3m (doan camera bat dau
  // ngay tam xe, cach collider 0 < 0.4).
  if (!driving && vehicle.stage >= 1) {
    carCollider.x = vehicle.pos.x; carCollider.z = vehicle.pos.z; carCollider.r = 2.2;
  } else {
    carCollider.x = 1e6; carCollider.z = 1e6; carCollider.r = 0;
  }
  // Phase 2b: tiến độ nhiệm vụ (bước đi qua/lái qua/lửa đêm) + trạng thái cổng.
  objectives.updateQuestProgress(focus, driving, isNight);
  const go = objectives.gateOpen(discovered);
  if (go !== gateOpenPrev) {
    gateOpenPrev = go;
    if (worldState.gateVisual) worldState.gateVisual.setOpen(go);
  }
  // Phase 2b: juice âm thanh theo nhịp (throttle ở main, blip ở sfx.js).
  // PHYSICS: nhip buoc chan theo quang duong THAT (effSpeed lam muot) —
  // dung toc do co dinh 5.2/8.32 cu se lech nhip khi vua khoi dong/dung.
  if (!driving && player._moving) {
    stepDist += player.effSpeed * dt;
    if (stepDist > 2.4) { stepDist = 0; sfx.footstep(); }
  } else stepDist = 0;
  // V4 ambient: de dem gio la bed loop amb-crickets (gain theo nightness
  // trong ambient.update) — bo blip de roi rac cu (sfx.cricket) de khoi
  // chong 2 lop de. Lua trai van la SFX cuc bo (sfx.campfire) ben duoi.
  if (Math.hypot(focus.x - 44, focus.z - 62) < 6) {
    fireTimer -= dt;
    if (fireTimer <= 0) { fireTimer = 0.6 + Math.random() * 0.4; sfx.campfire(); }
  }
  if (driving) {
    sfx.engineSetSpeed(vehicle.speed);
    if (vehicle.braking) {
      brakeTimer -= dt;
      if (brakeTimer <= 0) { brakeTimer = 0.6; sfx.brake(); }
    }
  }
  // V3 Wave 1: nhân vật theo người chơi (đi bộ) hoặc ngồi trên xe (lái).
  // V3 Wave 3: truyền sprinting để Walk/Walk_Carry phát nhanh 1,5× khi chạy.
  if (character) {
    if (driving) character.update(dt, { driving: true, lean: vehicle.steerSm });
    else character.update(dt, {
      pos: player.pos, yaw: player.yaw, moving: !!player._moving, driving: false,
      sprinting: !!player.sprinting, moveX: player.moveDirX, moveZ: player.moveDirZ,
      speed: player.effSpeed,
    });
  }

  // HUD huong C: dang di chuyen/lai xe thi giu giao dien thuc (hud.js tu dem 4s)
  hud.update(driving ? Math.abs(vehicle.speed) > 0.3 : !!(player._moving || (player.joy && player.joy.active)));

  // Phase 2b: finale chỉ khi cổng đã mở (xe xong + ≥8/13 khu) và lái
  // xuyên cổng trong 6m. Chưa đủ điều kiện mà lái tới gần cổng → báo
  // rõ còn thiếu gì (1 lần mỗi lần tiếp cận).
  const gateDist = vehicle.pos.distanceTo(WORLD.gatePos);
  if (driving && !finale && gateDist < 6 && gateOpenPrev) {
    finale = true;
    finaleSweep = 0;
    finaleSweepFrom = camera.position.clone();
    ui.toast('Hoàng hôn trên thung lũng... Chiếc xe tự lắp đầu tiên đã lăn bánh!', 6000);
    ui.setVignette(true);
    // Phase 2c: swell nhac nen THAT trong sweep finale (0.35 -> 0.55
    // trong 2.5s); gate_chime khong goi rieng nua vi cung file finale
    // voi sfx.finale() (goi ca 2 se phat chong 2 lop).
    sfx.finale();
    bgm.swellTo(0.55, 2500);
    refreshObjective();
    doSave('finale');
  } else if (driving && !finale && !gateOpenPrev && gateDist < 30 && gateToastArmed) {
    gateToastArmed = false;
    const need = Math.max(0, 8 - objectives.countExploredExclFarm(discovered)); // V4: farm không tính vào cổng
    ui.toast(vehicle.built
      ? `Cổng chưa mở - khám phá thêm ${need} khu nữa rồi quay lại`
      : 'Cổng chưa mở - cần lắp xong xe và khám phá 8/13 khu', 4500);
  } else if (gateDist > 60) {
    gateToastArmed = true;
  }

  // Chi dan duong: tinh lai muc tieu dinh ky + cap nhat compass/minimap/waypoint
  navTimer -= dt;
  if (navTimer <= 0) { navTimer = 0.4; currentTarget = objectives.computeTarget(driving, finale, currentDistrictName, discovered); if (nav) nav.setTarget(currentTarget); }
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

  // Prompt + bang lap rap theo ngu canh (nhãn nút E theo ngữ cảnh được giữ;
  // không còn dòng chữ hướng dẫn thao tác — thay bằng pulse nút E).
  let inRangeAction = false;
  if (driving) {
    // Phase 2c (audit 3.3): tren cam ung, nut E tu noi "xuong xe" nen
    // khong can prompt; desktop giu prompt vi khong co nut E tren man hinh.
    ui.setPrompt(player.isTouch ? null : 'E - Xuống xe');
    ui.hideBuildPanel();
  } else {
    const tnode2 = treasures ? treasures.nearest(player.pos, 2.2) : null;
    const qi2 = objectives.interactQuest(player.pos, isNight, collect.inventory.apple);
    const node = collect.nearest(player.pos, 2.2);
    const nearPad = player.pos.distanceTo(WORLD.buildPad) < 5;
    if (tnode2) { ui.setPrompt(`E - Nhặt ${tnode2.name} - mở khóa màu sơn ${tnode2.paint.name}`); inRangeAction = true; }
    else if (qi2) {
      if (qi2.ready) {
        const verb = qi2.step.kind === 'gift' ? 'Tặng 3 táo cho làng' : (qi2.step.kind === 'light' ? 'Thắp đèn' : 'Ngắm sao');
        ui.setPrompt(`E - ${verb}`);
        inRangeAction = true;
      } else ui.setPrompt(qi2.reason);
    }
    else if (node) {
      if (!collect.canCarry(node)) {
        // STAGE-2 MINOR-1: prompt nói đúng trạng thái thật (xem toast
        // ở interact() — cùng một lý do, không hardcode "12/12" nữa
        // khi balo mới 11/12 mà vật cần 2 đơn vị).
        const info = collect.refusalInfo(node);
        ui.setPrompt(info.full
          ? 'Balo đầy (12/12) - về gara cất vào kho'
          : `Balo còn ${info.remaining} chỗ - chưa đủ cho ${node.label} (+${info.need})`);
      }
      else { ui.setPrompt(`E - Nhặt ${node.label} (+${node.amount} ${RES_LABEL[node.type]})`); inRangeAction = true; }
    }
    else if (vehicle.built && player.pos.distanceTo(vehicle.pos) < 3.4) { ui.setPrompt('E - Lên xe'); inRangeAction = true; }
    else if (nearPad && vehicle.stage < 4) {
      const chk = vehicle.canAfford(collect.inventory, collect.storage);
      if (chk.ok) { ui.setPrompt(`E - Lắp ráp: ${STAGES[vehicle.stage].name}`); inRangeAction = true; }
      else if (collect.totalUnits() > 0) { ui.setPrompt('E - Cất vào kho'); inRangeAction = true; }
      else ui.setPrompt('Gara: chưa đủ vật liệu - xem bảng bên phải');
    } else ui.setPrompt(null);
    // Phase 2c (mockup + audit O4): khi bang Gara mo thi AN prompt —
    // truoc day prompt de len bang (22px o mobile).
    if (nearPad) { ui.showBuildPanel(vehicle, collect.inventory, collect.storage); ui.setPrompt(null); }
    else ui.hideBuildPanel();
  }
  ui.setInteractPulse(inRangeAction);

  // Phase 2b: camera sweep 2.5s lúc qua cổng — từ góc lái lên cao nhìn
  // về cổng, rồi trả lại camera đuổi bình thường.
  if (finaleSweep >= 0) {
    finaleSweep += dt;
    if (finaleSweep >= 2.5) {
      finaleSweep = -1;
      bgm.swellTo(0.45, 1500); // Phase 2c: het sweep thi ha ve muc nen
    } else {
      const k = finaleSweep / 2.5;
      const ease = 1 - (1 - k) * (1 - k);
      camera.position.lerpVectors(finaleSweepFrom, new THREE.Vector3(0, 12, 452), ease);
      camera.lookAt(0, 1, 485);
    }
  }

  // Phase 2c (review L5): sweep ngam sao ~3s — camera dâng cao sau lung
  // nguoi choi, nhin ve huong dong (binh minh), roi tra lai camera thuong.
  // Dat SAU moi cap nhat camera khac (nhu sweep finale) nen khong tranh chap.
  if (gazeSweep >= 0) {
    gazeSweep += dt;
    if (gazeSweep >= 3) gazeSweep = -1;
    else {
      const k = gazeSweep / 3;
      const ease = 1 - (1 - k) * (1 - k);
      const to = new THREE.Vector3(player.pos.x - 4, 6, player.pos.z + 6);
      camera.position.lerpVectors(gazeSweepFrom, to, ease);
      camera.lookAt(player.pos.x + 40, 3, player.pos.z);
    }
  }

  if (!skipRender) renderer.render(scene, camera);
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
