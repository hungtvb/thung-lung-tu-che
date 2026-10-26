// world.js — Mega-world 1200×1200m: Farm Valley làm tay (luôn nạp) + 12 khu chủ đề
// stream theo khoảng cách người chơi (nạp < ~200m, gỡ > ~300m, GLB đã parse được cache).
// Phân khu & vị trí plot nằm trong zones.json (gen bằng hidden_files/gen_zones.py từ
// hidden_files/all-free-assets.json — đủ 937/937 slug). Plot xếp hàng theo construction
// nên không chồng lấn và không nằm trên đường.
// Mọi model qua auto-normalize: đo Box3, scale về kích thước đích, đáy chạm y=0, tâm x/z = 0.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

export const WORLD = {
  size: 1200,
  bound: 560,
  roadX: 48, roadZ: 40, tile: 8,           // vòng đường đất riêng của Farm Valley
  // S4 FIX: pad cu (-58,8) cach tam chuong (-64,12) 7.21m < 6.4+2.2=8.6m
  // nen xe do CHONG bien chuong 1.4m ngay tu dau — duong vao trang thai
  // "trong collider" duy nhat o gameplay thuong. Doi 3m ve dong: cach
  // chuong 9.85m > 8.6m, xe do thoat han bien chuong, van doc la do canh
  // chuong (xem anh f-buildpad.png).
  buildPad: new THREE.Vector3(-55, 0, 8),
  gatePos: new THREE.Vector3(0, 0, 485), // Phase 2a: cổng finale dời ra dải cát phía nam (cũ 0,40 nằm giữa farm)
  // Spawn mới (beauty pass): đứng giữa thung lũng nhìn về phía tây — chuồng đỏ
  // là tiêu điểm giữa khung, nhà nông trại lệch trái, đường vòng cắt ngang,
  // cừu + rào + luống hoa ở trung cảnh. Điểm cũ (-43,25) quay lưng lại chuồng
  // và mở ra ~55% khung cỏ trống.
  startPos: new THREE.Vector3(0, 0, 10),
};

const cache = new Map(); // slug -> master đã parse (giữ suốt phiên chơi)

export function makeLoader(manager) {
  const draco = new DRACOLoader(manager);
  draco.setDecoderPath('https://unpkg.com/three@0.160.0/examples/jsm/libs/draco/');
  const loader = new GLTFLoader(manager);
  loader.setDRACOLoader(draco);
  return loader;
}

function countTris(root) {
  let tris = 0;
  root.traverse((o) => {
    if (o.isMesh && o.geometry) {
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    }
  });
  return Math.round(tris);
}

export async function loadMaster(loader, slug) {
  if (cache.has(slug)) return cache.get(slug);
  // STAGE-2 perf MINOR-3: model hỏng trước đây bị cache null VĨNH VIỄN
  // (mạng chập chờn 1 lần là mất model cả phiên, không báo gì). Nay:
  // thử lại 1 lần sau 250ms, và nếu vẫn hỏng thì KHÔNG cache null —
  // lần vào khu sau sẽ thử lại (HTTP cache lo phần tải, không spam).
  // 235 lỗi quan sát ở v9 là artefact starvation của sandbox (logic-run
  // sạch: 0 lỗi), nhưng khoảng trống "hỏng là mất cả phiên" là thật.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const gltf = await loader.loadAsync(`./models/${slug}.glb`);
      const scene = gltf.scene;
      scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      const box = new THREE.Box3().setFromObject(scene);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const tris = countTris(scene);
      if (tris > 30000) console.warn(`[model] ${slug}: model nặng ${tris} tris — chỉ đặt ít instance.`);
      else console.log(`[model] ${slug}: gốc ${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)}m, ${tris} tris`);
      const entry = { scene, size, center, minY: box.min.y, tris };
      cache.set(slug, entry);
      return entry;
    } catch (e) {
      if (attempt === 0) { await new Promise((r) => setTimeout(r, 250)); continue; }
      console.warn(`[model] Không nạp được "${slug}.glb" sau 2 lần thử — bỏ qua model này (lần vào khu sau sẽ thử lại).`, e?.message || e);
      return null;
    }
  }
  return null;
}

// STAGE-2 perf MINOR-3 (tiếp): nạp model theo đợt, tối đa 12 fetch song
// song — cơn flood ~600 fetch cùng lúc ở boot là một phần nguyên nhân
// starvation ở v9. Dùng cho farm (slugsNeeded), từng khu (loadDistrict)
// và preload node/treasure ở main.js. `into` là object đích (state.masters
// hoặc masters cục bộ của main) — gán từng slug khi nạp xong.
export async function loadMasters(loader, slugs, into) {
  const CONCURRENCY = 12;
  const list = [...slugs];
  let next = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, list.length) }, async () => {
    while (next < list.length) {
      const slug = list[next++];
      into[slug] = await loadMaster(loader, slug);
    }
  });
  await Promise.all(workers);
}

export function place(master, cfg) {
  if (!master) return null;
  const inner = master.scene.clone(true);
  const denom = cfg.mode === 'height' ? master.size.y : Math.max(master.size.x, master.size.z);
  const s = denom > 0 ? cfg.size / denom : 1;
  inner.scale.setScalar(s);
  inner.position.set(-master.center.x * s, -master.minY * s, -master.center.z * s);
  const wrap = new THREE.Group();
  wrap.add(inner);
  // topY: căn mặt TRÊN của model về cao độ này (dùng cho tile đường/hồ dạng
  // slab dày — chôn thân slab xuống đất, mặt trên phẳng với mặt đất y≈0).
  const wy = cfg.topY !== undefined ? cfg.topY - master.size.y * s : (cfg.y || 0);
  wrap.position.set(cfg.x, wy, cfg.z);
  wrap.rotation.y = cfg.rotY || 0;
  wrap.userData.slug = cfg.slug;
  return wrap;
}

// ================= FARM VALLEY (khu lõi, làm tay) =================
function roadPlacements() {
  // Tile đường là slab dày (raw 4×0.55×4 → đặt 8m thì cao 1.1m): phải chôn slab
  // bằng topY để MẶT ĐƯỜNG phẳng với mặt đất — người/xe đi ở y=0 không bị chìm.
  const list = [];
  const { roadX, roadZ, tile } = WORLD;
  // topY 0.40 (không phải 0.04): đo phân bố đỉnh của tile đường — mặt đất
  // chính nằm ở p90 ≈ 0.086 local, tức THẤP HƠN đỉnh bbox (đá nhô) 0.37m ở
  // scale ×2. Căn bbox-top về 0.04 sẽ chôn mặt đường xuống −0.33, bị plane
  // cỏ (−0.05) phủ mất — đường "biến mất" dù tile vẫn ở đó (đã gặp thật).
  const T = { size: tile, mode: 'footprint', topY: 0.40 };
  for (let x = -roadX + tile; x <= roadX - tile; x += tile) {
    list.push({ slug: x === 0 ? 'road-dirt-4way' : 'road-dirt-straight', x, z: -roadZ, rotY: Math.PI / 2, ...T });
    list.push({ slug: 'road-dirt-straight', x, z: roadZ, rotY: Math.PI / 2, ...T });
  }
  for (let z = -roadZ + tile; z <= roadZ - tile; z += tile) {
    list.push({ slug: 'road-dirt-straight', x: -roadX, z, rotY: 0, ...T });
    list.push({ slug: z === 0 ? 'road-dirt-t' : 'road-dirt-straight', x: roadX, z, rotY: -Math.PI / 2, ...T });
  }
  list.push({ slug: 'road-dirt-corner', x: -roadX, z: -roadZ, rotY: 0, ...T });
  list.push({ slug: 'road-dirt-corner', x: roadX, z: -roadZ, rotY: Math.PI / 2, ...T });
  list.push({ slug: 'road-dirt-corner', x: roadX, z: roadZ, rotY: Math.PI, ...T });
  list.push({ slug: 'road-dirt-corner', x: -roadX, z: roadZ, rotY: -Math.PI / 2, ...T });
  return list;
}

export const PLACEMENTS = [
  // VISUAL V6: barn + farmhouse dùng bản bevel (vuốt cạnh) — cùng vị trí,
  // cùng size/collider, chỉ mềm cạnh (xem models/*-sm.glb, tỉ lệ tris ≤1.5×).
  // STAGE-1 M3: chuồng dùng OBB thay vòng tròn 6.4 — footprint GLB đo thật
  // 8.92×7.8, scale 13/8.92=1.457 -> nửa cạnh local (6.5, 5.68), rotY π/2 cho
  // nửa cạnh world (5.68, 6.5). Vòng tròn cũ dừng ở 6.85m trong khi mặt
  // theo tia NE ở 8.03m, góc 8.63m (lẹm 1.07m). collider 6.4 giữ lại chỉ để
  // tham chiếu; gameplay + camera dùng OBB (r bao = 8.63).
  { slug: 'big-red-barn-sm', x: -64, z: 12, rotY: Math.PI / 2, size: 13, mode: 'footprint', collider: 6.4, colliderRect: { hx: 6.5, hz: 5.68 } },
  { slug: 'farmhouse-sm', x: -63, z: 46, rotY: Math.PI / 3, size: 11, mode: 'footprint', collider: 5.4 },
  { slug: 'farm-stand', x: 4.8, z: 53.9, rotY: Math.PI, size: 5, mode: 'footprint', collider: 2.2 },
  { slug: 'chicken-coop', x: -54, z: 56, rotY: 0.4, size: 3.5, mode: 'footprint', collider: 1.7 },
  { slug: 'car-sedan-01', x: -56, z: 38, rotY: 1.1, size: 4.4, mode: 'footprint', collider: 2.2 },
  // Pond là tile địa hình có lòng chảo: mặt nước nằm ở ~47% chiều cao model
  // (đo vertex-color thật). size 14 + topY 1.15 → mặt nước ≈ -0.13 (sát mặt
  // đất), vành cỏ +1.15 — hồ trên gò thấp, không phải tháp 3.8m như bản đầu.
  // FIX Phase 2a: cụm hồ dời (+10,-9) để thoát nhánh đường ĐB; campfire/
  // bench/lantern giữ nguyên thành khu lửa trại riêng (xem PHASE2A-REPORT §6).
  { slug: 'water-pond-01', x: 68, z: 45, size: 14, mode: 'footprint', topY: 1.15 },
  // Beauty pass hồ: cầu thu nhỏ (6.5) và dời vào ôm mép tây của hồ — đầu cầu
  // phía đông chạm vành hồ/mặt nước, không còn đứng chơ vơ trên cỏ như "tháp
  // cứu hộ" (audit R6). Dock dời sát mép nam của hồ, ngồi thấp ở y 0.03.
  { slug: 'footbridge-span', x: 61.5, z: 45, rotY: Math.PI / 2, size: 6.5, mode: 'footprint' },
  { slug: 'fishing-dock-tile', x: 68, z: 54.8, size: 6, mode: 'footprint', y: 0.03 },
  { slug: 'campfire', x: 44, z: 62, size: 1.6, mode: 'footprint', collider: 1.0 },
  { slug: 'bench-01', x: 42, z: 58, rotY: -2.2, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'oil-lantern', x: 43.2, z: 63.5, size: 1.1, mode: 'height' },
  { slug: 'birch-tree', x: -30, z: -56, size: 7, mode: 'height', collider: 0.7 },
  { slug: 'birch-tree', x: 18, z: -60, size: 7.5, mode: 'height', collider: 0.7 },
  { slug: 'cypress-tree', x: -8, z: -64, size: 7.5, mode: 'height', collider: 0.6 },
  { slug: 'cypress-tree', x: 38, z: -56, size: 8, mode: 'height', collider: 0.6 },
  { slug: 'autumn-maple', x: -44, z: -62, size: 6.5, mode: 'height', collider: 0.8 },
  { slug: 'autumn-maple', x: 52, z: -60, size: 6, mode: 'height', collider: 0.8 },
  { slug: 'bare-tree-01', x: 9, z: -54, size: 6, mode: 'height', collider: 0.6 },
  { slug: 'flowering-tree', x: -18, z: -66, size: 5.5, mode: 'height', collider: 0.8 },
  { slug: 'olive-tree', x: 28, z: -68, size: 5, mode: 'height', collider: 0.8 },
  { slug: 'boulder', x: -52, z: -54, size: 2.4, mode: 'footprint', collider: 1.3 },
  { slug: 'mossy-boulder', x: 46, z: -66, size: 1.8, mode: 'footprint', collider: 1.0 },
  { slug: 'flowering-tree', x: -24, z: -24, size: 5.5, mode: 'height', collider: 0.8 },
  { slug: 'birch-tree', x: 26, z: -22, size: 7, mode: 'height', collider: 0.7 },
  { slug: 'autumn-maple', x: 30, z: 18, size: 6.5, mode: 'height', collider: 0.8 },
  { slug: 'olive-tree', x: -30, z: 22, size: 5, mode: 'height', collider: 0.8 },
  { slug: 'apple-tree', x: -16, z: 58, size: 4.5, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: -4, z: 64, size: 4.8, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: 7.2, z: 62.9, size: 4.5, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: 26.5, z: 64, size: 4.6, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: 30, z: 56, size: 4.4, mode: 'height', collider: 0.7 },
  { slug: 'pumpkin-pile-01', x: 22.8, z: 50.7, size: 1.8, mode: 'footprint' },
  { slug: 'scarecrow', x: 2, z: 56, size: 2.2, mode: 'height', collider: 0.5 },
  { slug: 'hay-bale', x: -10, z: 52, size: 1.6, mode: 'footprint', collider: 0.8 },
  { slug: 'hay-bale', x: 36, z: 62, size: 1.6, mode: 'footprint', collider: 0.8 },
  { slug: 'flower-bed', x: -38, z: 31, rotY: 0.5, size: 3, mode: 'footprint' },
  { slug: 'flower-bed', x: -12, z: -14, size: 3.4, mode: 'footprint' },
  { slug: 'bush-round-01', x: -39, z: -20, size: 1.6, mode: 'footprint', collider: 0.8 },
  { slug: 'bush-round-01', x: 40, z: -26, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'bush-round-01', x: 14, z: 26, size: 1.5, mode: 'footprint', collider: 0.75 },
  { slug: 'bench-01', x: -12, z: -24, rotY: 2.6, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -60, z: -6, size: 1.6, mode: 'height' },
  { slug: 'grass-meadow-tile', x: -20, z: -58, size: 16, mode: 'footprint', y: 0.01 },
  { slug: 'grass-meadow-tile', x: 6, z: 60, size: 16, mode: 'footprint', y: 0.01 },
  { slug: 'farm-gate', x: 5.6, z: 41.5, rotY: 0.5, size: 1.6, mode: 'height' },
  // ===== Beauty pass: cụm sinh hoạt + trang trí tiền cảnh spawn =====
  // Cụm cây tây-bắc trong vòng đường (điểm neo phải-trung khi nhìn từ spawn)
  { slug: 'birch-tree', x: -36, z: -28, size: 6.5, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: -33, z: -23.5, size: 1.4, mode: 'footprint', collider: 0.7 },
  { slug: 'bush-round-01', x: -27.5, z: -28.5, size: 1.2, mode: 'footprint', collider: 0.6 },
  // Cụm cây đông-bắc trong vòng đường
  { slug: 'cypress-tree', x: 34, z: -32, size: 7, mode: 'height', collider: 0.6 },
  { slug: 'bush-round-01', x: 28, z: -31, size: 1.5, mode: 'footprint', collider: 0.75 },
  { slug: 'bush-round-01', x: 36.5, z: -27, size: 1.25, mode: 'footprint', collider: 0.65 },
  // Cụm rìa tây, phía bắc chuồng
  { slug: 'bare-tree-01', x: -57, z: -26, size: 5.5, mode: 'height', collider: 0.6 },
  { slug: 'bush-round-01', x: -57, z: -21.5, size: 1.3, mode: 'footprint', collider: 0.65 },
  // Góc vườn nhỏ quanh băng ghế sẵn có (0,-12): cây hoa + bụi + luống đi kèm
  { slug: 'flowering-tree', x: -20, z: -24, size: 5, mode: 'height', collider: 0.8 },
  { slug: 'bush-round-01', x: 12, z: -14, size: 1.2, mode: 'footprint', collider: 0.6 },
  // Cây táo đóng khung phía bắc của tầm nhìn spawn (bên phải khung hình)
  { slug: 'apple-tree', x: -24, z: -10, size: 4.6, mode: 'height', collider: 0.7 },
  // Bụi cây tiền cảnh phía đông của spawn (lấp góc phải-dưới còn thưa ở B1)
  { slug: 'bush-round-01', x: 11, z: -7.5, size: 1.4, mode: 'footprint', collider: 0.7 },
  // Luống hoa dọc lối mòn spawn → chuồng (dẫn mắt theo đường đi)
  { slug: 'flower-bed', x: -18, z: 12, rotY: 0.3, size: 3, mode: 'footprint' },
  { slug: 'flower-bed', x: -28, z: 12.8, rotY: -0.2, size: 3, mode: 'footprint' },
  { slug: 'flower-bed', x: -38.2, z: 11.1, rotY: 0.4, size: 3.2, mode: 'footprint' },
  // Đèn lồng cắm dọc lối mòn (phát sáng khi hoàng hôn theo lanternLights sẵn có ở chuồng/hồ)
  { slug: 'harvest-lantern', x: -10, z: 10, size: 1.45, mode: 'height' },
  { slug: 'harvest-lantern', x: -34, z: 10.5, size: 1.45, mode: 'height' },
  // Tiền cảnh spawn 5–15m: cuộn rơm + thùng gỗ/phuy ven lối mòn
  { slug: 'hay-bale', x: -6, z: 14, size: 1.6, mode: 'footprint', collider: 0.8 },
  { slug: 'hay-bale', x: -10.5, z: 15.8, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'crate-01', x: -24, z: 13.2, size: 0.9, mode: 'footprint', collider: 0.6 },
  { slug: 'barrel', x: -23.1, z: 11.3, size: 1.0, mode: 'height', collider: 0.6 },
  // Sân gara quanh pad: rơm, thùng, xe cút kít, bụi cây — hết cảnh pad trơ giữa cỏ
  { slug: 'hay-bale', x: -58, z: -10, size: 1.6, mode: 'footprint', collider: 0.8 },
  { slug: 'crate-01', x: -57, z: 14.5, size: 0.95, mode: 'footprint', collider: 0.6 },
  { slug: 'barrel-01', x: -64, z: 22, size: 1.0, mode: 'height', collider: 0.6 },
  { slug: 'autumn-wheelbarrow', x: -60, z: 20, rotY: -0.6, size: 1.35, mode: 'footprint', collider: 0.6 },
  { slug: 'bush-round-01', x: -58, z: -14, size: 1.35, mode: 'footprint', collider: 0.7 },
  // Luống hoa trước mặt nhà nông trại
  { slug: 'flower-bed', x: -57, z: 40, rotY: 0.8, size: 3, mode: 'footprint' },
  // Bụi + đá ôm các góc hồ (đi cùng bờ cát ở buildGroundDressing)
  { slug: 'bush-round-01', x: 49, z: 64, size: 1.3, mode: 'footprint', collider: 0.65 },
  { slug: 'mossy-boulder', x: 76, z: 52, size: 1.4, mode: 'footprint', collider: 0.8 },
  { slug: 'boulder', x: 62, z: 38, size: 1.1, mode: 'footprint', collider: 0.7 },
];

export function fencePlacements() {
  // Model picket-fence: trục dài nằm trên X (raw 2.06×1.18×0.17). Hàng chạy dọc X
  // thì rotY=0, hàng chạy dọc Z thì rotY=π/2 — bản cũ gán ngược cả 3 hàng nên
  // rào thành từng "fin" vuông góc với hàng. Chuẩn hoá theo CHIỀU CAO 1.18m
  // (bản cũ footprint 4.6m thổi rào cao thành 2.62m), bước = dài đoạn 2.06m.
  const list = [];
  // S2 FIX: moi doan rao co collider 0.8 (khop luat WALL_RE 'fence') — truoc
  // day rao farm khong co collider nen di xuyen duoc het, trong khi rao cac
  // khu khac lai chan (mau thuan, ung vien so 1 cho phan nan cua Tony).
  const F = { size: 1.18, mode: 'height', collider: 0.8 };
  const step = 2.02;
  for (let x = -22; x <= 24; x += step) list.push({ slug: 'picket-fence', x, z: 48.5, rotY: 0, ...F });
  for (let x = 12; x <= 28; x += step) list.push({ slug: 'picket-fence', x, z: -30, rotY: 0, ...F });
  for (let z = -30; z <= -18; z += step) list.push({ slug: 'picket-fence', x: 12, z, rotY: Math.PI / 2, ...F });
  // Beauty pass: rào bãi cừu ngay tiền cảnh spawn (z=19.5, phía nam điểm spawn)
  for (let x = -18; x <= -2; x += step) list.push({ slug: 'picket-fence', x, z: 19.5, rotY: 0, ...F });
  // Rào sau sân gara — đóng khung phía nam của pad chuồng đỏ
  for (let x = -70; x <= -56; x += step) list.push({ slug: 'picket-fence', x, z: 16, rotY: 0, ...F });
  // S2 (tiep): nhanh duong farm→boardwalk (0,0)→(120,455) cat ngang hang rao
  // z=48.5 tai x≈12.8 — neu giu doan rao o do thi xe di duong se bi chan.
  // Bo HAN cac doan trong 4m cua tim duong (khong ve + khong collider):
  // hang rao co khoang ho that tai cho duong di qua, doc dung nhu cong rao.
  const spokeLen = Math.hypot(120, 455);
  const distToSpoke = (x, z) => Math.abs(x * 455 - z * 120) / spokeLen;
  return list.filter((c) => distToSpoke(c.x, c.z) >= 4);
}

export const GAP_PLACEMENTS = [
  { slug: 'autumn-maple', x: 120.3, z: -435.5, rotY: 5.5, size: 6.0, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: 147.7, z: -412.0, rotY: 2.03, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'cypress-tree', x: 207.3, z: -404.8, rotY: 3.86, size: 7.0, mode: 'height', collider: 0.7 },
  { slug: 'autumn-maple', x: 282.0, z: 370.0, rotY: 2.37, size: 7.5, mode: 'height', collider: 0.7 },
  { slug: 'birch-tree', x: 230.5, z: 400.8, rotY: 0.73, size: 6.0, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: 4.0, z: 422.8, rotY: 2.3, size: 6.5, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: -55.0, z: 411.6, rotY: 0.11, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'cypress-tree', x: -249.6, z: -416.5, rotY: 5.58, size: 7.5, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: -220.8, z: -438.1, rotY: 3.19, size: 6.0, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: -160.8, z: -441.3, rotY: 3.85, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'birch-tree', x: -129.8, z: -423.0, rotY: 0.55, size: 7.0, mode: 'height', collider: 0.7 },
  { slug: 'autumn-maple', x: 10.0, z: -150.0, rotY: 2.79, size: 7.5, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: -10.0, z: -180.0, rotY: 0.87, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'birch-tree', x: 10.0, z: -210.0, rotY: 1.75, size: 6.5, mode: 'height', collider: 0.7 },
  { slug: 'cypress-tree', x: -10.0, z: -240.0, rotY: 6.11, size: 7.0, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: 10.0, z: -270.0, rotY: 0.7, size: 7.5, mode: 'height', collider: 0.7 },
  { slug: 'autumn-maple', x: -10.0, z: -300.0, rotY: 5.06, size: 6.0, mode: 'height', collider: 0.7 },
  { slug: 'cypress-tree', x: 149.7, z: 13.4, rotY: 4.19, size: 6.5, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: 176.3, z: 37.8, rotY: 0.64, size: 7.0, mode: 'height', collider: 0.7 },
  { slug: 'autumn-maple', x: 209.0, z: 22.8, rotY: 6.22, size: 7.5, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: 235.5, z: 47.2, rotY: 2.65, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'birch-tree', x: 268.3, z: 32.1, rotY: 1.97, size: 6.5, mode: 'height', collider: 0.7 },
  { slug: 'cypress-tree', x: 294.8, z: 56.5, rotY: 4.68, size: 7.0, mode: 'height', collider: 0.7 },
  { slug: 'birch-tree', x: 47.9, z: 142.5, rotY: 3.15, size: 7.5, mode: 'height', collider: 0.7 },
  { slug: 'cypress-tree', x: 36.2, z: 176.6, rotY: 4.66, size: 6.0, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: 63.2, z: 200.5, rotY: 1.14, size: 6.5, mode: 'height', collider: 0.7 },
  { slug: 'autumn-maple', x: 51.5, z: 234.6, rotY: 2.65, size: 7.0, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: 78.5, z: 258.5, rotY: 5.41, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'birch-tree', x: 66.8, z: 292.6, rotY: 0.64, size: 6.0, mode: 'height', collider: 0.7 },
  { slug: 'cypress-tree', x: 93.8, z: 316.5, rotY: 3.4, size: 6.5, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: -149.4, z: 16.7, rotY: 5.84, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'birch-tree', x: -180.3, z: -2.0, rotY: 2.83, size: 7.5, mode: 'height', collider: 0.7 },
  { slug: 'cypress-tree', x: -209.3, z: 19.3, rotY: 5.13, size: 6.0, mode: 'height', collider: 0.7 },
  { slug: 'apple-tree', x: -240.2, z: 0.7, rotY: 2.13, size: 6.5, mode: 'height', collider: 0.7 },
  { slug: 'autumn-maple', x: -269.3, z: 22.0, rotY: 4.42, size: 7.0, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: -300.1, z: 3.3, rotY: 1.43, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'birch-tree', x: -329.2, z: 24.6, rotY: 3.71, size: 6.0, mode: 'height', collider: 0.7 },
  { slug: 'bush-round-01', x: -58.2, z: 444.7, rotY: 3.43, size: 1.5, mode: 'footprint', collider: 0.8 },
  { slug: 'bench-01', x: 169.0, z: -430.2, rotY: 4.64, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: 170.4, z: -429.2, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: 167.6, z: -429.2, rotY: 4.64, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: 396.4, z: -291.5, rotY: 4.06, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: 397.79999999999995, z: -290.5, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: 395.0, z: -290.5, rotY: 4.06, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: 455.9, z: -51.2, rotY: 2.94, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: 457.29999999999995, z: -50.2, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: 454.5, z: -50.2, rotY: 2.94, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: 422.5, z: 189.5, rotY: 5.92, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: 423.9, z: 190.5, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: 421.1, z: 190.5, rotY: 5.92, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: 256.1, z: 386.7, rotY: 4.82, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: 257.5, z: 387.7, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: 254.70000000000002, z: 387.7, rotY: 4.82, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: -25.6, z: 438.5, rotY: 3.78, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -24.200000000000003, z: 439.5, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: -27.0, z: 439.5, rotY: 3.78, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: -292.3, z: 333.3, rotY: 5.82, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -290.90000000000003, z: 334.3, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: -293.7, z: 334.3, rotY: 5.82, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: -435.5, z: 138.3, rotY: 6.05, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -434.1, z: 139.3, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: -436.9, z: 139.3, rotY: 6.05, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: -455.8, z: -92.2, rotY: 4.7, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -454.40000000000003, z: -91.2, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: -457.2, z: -91.2, rotY: 4.7, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: -413.7, z: -316.7, rotY: 5.67, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -412.3, z: -315.7, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: -415.09999999999997, z: -315.7, rotY: 5.67, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: -189.3, z: -440.1, rotY: 3.81, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -187.9, z: -439.1, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: -190.70000000000002, z: -439.1, rotY: 3.81, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: 248.2, z: -250, rotY: 1.05, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'bench-01', x: 251.8, z: -250, rotY: 1.05, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: 250, z: -251.8, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: 250, z: -248.2, rotY: 1.05, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: -41.8, z: 440, rotY: 0.7, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'bench-01', x: -38.2, z: 440, rotY: 0.7, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -40, z: 438.2, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: -40, z: 441.8, rotY: 0.7, size: 1.1, mode: 'footprint', collider: 0.5 },
  { slug: 'bench-01', x: -281.8, z: 40, rotY: 4.19, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'bench-01', x: -278.2, z: 40, rotY: 4.19, size: 1.8, mode: 'footprint', collider: 0.9 },
  { slug: 'harvest-lantern', x: -280, z: 38.2, size: 1.6, mode: 'height' },
  { slug: 'waypost', x: -280, z: 41.8, rotY: 4.19, size: 1.1, mode: 'footprint', collider: 0.5 },
];

const ANIMAL_DEFS = [
  { slug: 'chicken', x: -52, z: 53, size: 0.6, mode: 'height', wander: 4, speed: 0.55 },
  { slug: 'chicken', x: -57, z: 58, size: 0.55, mode: 'height', wander: 4, speed: 0.5 },
  { slug: 'cow', x: 20, z: -22, size: 2.3, mode: 'footprint', wander: 5, speed: 0.35 },
  { slug: 'sheep', x: -18, z: 12, size: 1.35, mode: 'footprint', wander: 6, speed: 0.45 },
  { slug: 'sheep', x: -13, z: 17, size: 1.25, mode: 'footprint', wander: 5, speed: 0.4 },
  { slug: 'black-cat-01', x: -58, z: 40, size: 0.5, mode: 'height', wander: 5, speed: 0.7 },
];

// ================= MEGA-WORLD =================
// Đường lớn: vòng chữ nhật ±500 + các đại lộ nối khu (mặt phẳng màu đất/asphalt,
// xe chạy trên đó; tile đường model nằm trong từng khu theo zones.json).
// V2 beauty: texture dat thu tuc bang canvas (hat soi + vet banh xe mo).
// Khong anh ngoai, 256px, repeat theo mat phang.
function makeDirtTexture(withTracks = false) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#96754e'; g.fillRect(0, 0, 256, 256);
  let seed = withTracks ? 987654 : 24680;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // Cham dat sang/toi
  for (let i = 0; i < 900; i++) {
    const r = 1 + rnd() * 3.2;
    g.fillStyle = rnd() > 0.5 ? 'rgba(70,48,24,0.20)' : 'rgba(214,182,130,0.20)';
    g.beginPath(); g.arc(rnd() * 256, rnd() * 256, r, 0, Math.PI * 2); g.fill();
  }
  // Hạt sỏi
  for (let i = 0; i < 260; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(60,40,20,0.5)' : 'rgba(230,210,170,0.55)';
    g.fillRect(rnd() * 256, rnd() * 256, 1.6, 1.6);
  }
  if (withTracks) {
    // Hai vệt bánh xe mờ chạy dọc theo chiều dài texture (trục U)
    for (const v of [0.30, 0.70]) {
      const grad = g.createLinearGradient(0, 256 * (v - 0.09), 0, 256 * (v + 0.09));
      grad.addColorStop(0, 'rgba(62,42,20,0)');
      grad.addColorStop(0.5, 'rgba(62,42,20,0.42)');
      grad.addColorStop(1, 'rgba(62,42,20,0)');
      g.fillStyle = grad;
      g.fillRect(0, 256 * (v - 0.09), 256, 256 * 0.18);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ================= VISUAL (v5+) — kết cấu mặt đất =================
// V1: texture cỏ procedural 2 tầng trong 1 canvas 512: mảng loang lớn
// (mềm, không đều) + hạt mịn/sợi cỏ. Nền GẦN TRẮNG để màu material nhân
// (multiply) giữ đúng tông từng khu (farm xanh non, forest xanh đậm,
// city xám, tuyết trắng…) mà vẫn có ≥3 tông loang — không nhuộm xanh
// lên khu phi-cỏ. withStrokes=false: bản trơn cho dải cát/tuyết/biển
// (sợi cỏ trên cát/biển sẽ đọc sai chất liệu).
function makeMottleTexture(withStrokes = true) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 512);
  let seed = withStrokes ? 13579 : 24680;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // Mảng loang lớn (tầng 1): gradient xuyên tâm mềm, 2 họ xám-xanh / ấm
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 512, y = rnd() * 512, r = 30 + rnd() * 90;
    const col = rnd() > 0.5 ? '206,226,210' : '214,222,200';
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${col},0.30)`);
    grad.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // Mảng tối (tầng 1b): chỗ trũng, bóng cây
  for (let i = 0; i < 60; i++) {
    const x = rnd() * 512, y = rnd() * 512, r = 20 + rnd() * 60;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(120,140,110,0.20)');
    grad.addColorStop(1, 'rgba(120,140,110,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // Hạt mịn (tầng 2): 512px/40m ≈ 13px/m → hạt 1.5px ≈ 12cm
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(90,110,80,0.25)' : 'rgba(255,255,255,0.35)';
    g.fillRect(rnd() * 512, rnd() * 512, 1.5, 1.5);
  }
  if (withStrokes) {
    // Sợi cỏ mảnh, góc ngẫu nhiên, thưa (không thành râu đều)
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * 512, y = rnd() * 512, a = rnd() * Math.PI, l = 2 + rnd() * 4;
      g.strokeStyle = rnd() > 0.5 ? 'rgba(100,130,90,0.30)' : 'rgba(140,160,120,0.30)';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
let _grassTex = null, _plainTex = null;
function grassTexture(repeat) {
  if (!_grassTex) _grassTex = makeMottleTexture(true);
  const t = _grassTex.clone();
  t.needsUpdate = true;
  t.repeat.set(repeat, repeat);
  return t;
}
function plainTexture(rx, ry) {
  if (!_plainTex) _plainTex = makeMottleTexture(false);
  const t = _plainTex.clone();
  t.needsUpdate = true;
  t.repeat.set(rx, ry);
  return t;
}

// Phase 2b: hình học đường dùng chung cho cả vẽ lẫn vật lý (tốc độ xe
// theo mặt đường). Tọa độ Y HỆT bản vẽ 2a — chỉ tách ra hằng số để
// distToRoad() tính đúng trên cùng polyline.
export const ROAD_RING = [[0, -440], [330, -400], [445, -170], [445, 70], [380, 300], [120, 455], [-170, 400], [-400, 250], [-450, 20], [-440, -200], [-370, -420]];
export const ROAD_SPOKES = [[[0, 0], [0, -440]], [[0, 0], [445, 70]], [[0, 0], [120, 455]], [[0, 0], [-450, 20]], [[0, 0], [180, 190]]];
export const ROAD_COAST = [[[-170, 400], [0, 485]], [[0, 485], [120, 455]]];
export const ROAD_FARM_LOOP = [[[-48, -40], [48, -40]], [[48, -40], [48, 40]], [[48, 40], [-48, 40]], [[-48, 40], [-48, -40]]];
const _segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
};
export function distToRoad(x, z) {
  let best = 1e9;
  const segs = [];
  for (let i = 0; i < ROAD_RING.length; i++) segs.push([ROAD_RING[i], ROAD_RING[(i + 1) % ROAD_RING.length]]);
  for (const s of ROAD_SPOKES) segs.push(s);
  for (const s of ROAD_COAST) segs.push(s);
  for (const s of ROAD_FARM_LOOP) segs.push(s);
  for (const [a, b] of segs) best = Math.min(best, _segDist(x, z, a[0], a[1], b[0], b[1]));
  return best;
}

// ================= VISUAL V2 — blob hữu cơ thay tile vuông ================
// 84 vật layer 'flat' (farm 8, bayou 31, forest 33, wasteland 5, boardwalk
// 4, ruins 1, arctic 2) vốn là slab GLB vuông 15–17m: thay bằng blob
// CircleGeometry viền nhiễu (±20% bán kính, seed theo vị trí — không
// nhấp nháy) + alpha mờ dần ở viền. zones.json GIỮ NGUYÊN (sửa trong
// code, đảo ngược được); flat vốn không collider nên gameplay không đổi.
let _blobAlpha = null;
function blobAlphaMap() {
  if (_blobAlpha) return _blobAlpha;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.7, '#ffffff');
  grad.addColorStop(1, '#000000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  _blobAlpha = new THREE.CanvasTexture(c);
  return _blobAlpha;
}
// Chất mặt theo slug (thứ tự quan trọng: nước/bờ/tuyết/dune trước đá/cát).
function blobSurface(slug) {
  if (/(pool|puddle|canal|river|stream|water|swimming|melt|surf|foam)/.test(slug))
    return { color: 0x3a7fb5, kind: 'water' };
  if (slug.includes('shore')) return { color: 0xb5a67e, kind: 'shore' };
  if (/(snow|ice|glacier|pack)/.test(slug)) return { color: 0xeef4f8, kind: 'snow' };
  if (slug.includes('dune')) return { color: 0xd9b878, kind: 'sand' };
  if (/(cobble|flagstone|concrete|plaza|paving|terrazzo|sidewalk|platform|station|ballast|cinder|gravel|ash|rubble|slab|yard|embankment|slope|tunnel)/.test(slug))
    return { color: 0x8d8578, kind: 'stone' };
  if (/(sand|beach)/.test(slug)) return { color: 0xc9b083, kind: 'sand' };
  if (/(dirt|mud|mulch|plough|stubble|harvest|path)/.test(slug)) return { color: 0x8a6a44, kind: 'dirt' };
  return { color: null, kind: 'grass' }; // cỏ/ruộng: lấy màu nền khu
}
const _blobMats = new Map();
function makeTerrainBlob(it, groundColor) {
  const r = ((it.size || 15) / 2) * 0.98;
  const geo = new THREE.CircleGeometry(r, 30);
  // Nhiễu viền: seed cố định theo vị trí (hash x/z) — mọi frame giống nhau.
  let seed = Math.abs(Math.round(it.x * 73.7 + it.z * 149.3)) + 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pos = geo.attributes.position;
  for (let i = 1; i < pos.count; i++) {
    const f = 1 + (rnd() - 0.5) * 0.4;
    pos.setX(i, pos.getX(i) * f);
    pos.setY(i, pos.getY(i) * f);
  }
  const s = blobSurface(it.slug);
  const key = `${s.kind}:${s.color ?? groundColor}`;
  let mat = _blobMats.get(key);
  if (!mat) {
    const isWater = s.kind === 'water';
    mat = new THREE.MeshStandardMaterial({
      color: s.color ?? groundColor,
      roughness: isWater ? 0.15 : 1,
      metalness: isWater ? 0.05 : 0,
      map: isWater ? plainTexture(1, 1) : grassTexture(1),
      transparent: true,
      opacity: isWater ? 0.92 : 1,
      alphaMap: blobAlphaMap(),
      depthWrite: false,
    });
    _blobMats.set(key, mat);
  }
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(it.x, -0.02, it.z);
  m.receiveShadow = true;
  m.userData.slug = it.slug;
  return m;
}

// Phase 2b: luật collider theo LOẠI vật, thay luật mù size>=5.5 (xem
// PHYSICS-DESIGN.md §3). Trả về bán kính va chạm (m), 0 = đi xuyên.
// Thứ tự quan trọng: vật không chặn → cửa/vòm → tường nội thất →
// từng nhóm theo slug. Farm và gap giữ collider tay, không qua đây.
const NO_COLLIDE_SUBSTR = ['tile', 'road', 'street', 'sidewalk', 'deck', 'platform', 'track', 'floor', 'rug', 'carpet', 'puddle', 'pool', 'canal', 'river', 'shore', 'grass', 'tuft', 'weed', 'scatter', 'reed', 'flower', 'moss', 'ground', 'dirt', 'path', 'snow', 'sand', 'rocky'];
const HOUSE_RE = /(house|building|store|shop|tower|shed|station|barn|hut|cottage|villa|apartment|office|hotel|condo|bungalow|dwelling|forge|smithy|boathouse|depot|church|chapel|temple|shrine|school|market|library|factory|warehouse|mill|workshop|stable|tavern|bakery|castle|fort|keep|manor|lodge|garage|hall|signal-box|habitat-module|lab-module|shack)/;
const WALL_RE = /(fence|palisade|pillar|column|stela|monument|barrier|barricade|buffer|railing|hedge)/;
const TREE_RE = /(tree|palm|conifer|oak|pine|maple|birch|cypress|willow|mangrove|baobab|spruce|fir|cedar|elm|ash|poplar)/;
const ROCK_RE = /(boulder|rock|statue|monolith|iceberg|ridge|menhir|obelisk|totem|growler|capital|chunks)/;
const VEHICLE_RE = /(wagon|coach|locomotive|tender|van|cart|boat|ship|carriage|chariot|sled|sleigh|truck|sedan|taxi|convertible|excavator|tractor|bulldozer|forklift|pirogue|canoe|kayak|mixer|drill-rig)/;
// PHYSICS (audit va cham 25/10): noi that cung chan — ban/ghe/tu/ke/giuong
// trong cac phong city/paris/grocery truoc day di xuyen duoc het (chi co
// bench/table duoc chan). Pattern 'bed'/'tub' dung bien (-|$) de khong keo
// theo 'bedroom-pendant-light' (den treo) hay 'tube'.
// Chu y substring trap (audit 25/10): 'street' CHUA 'tree' (s-t-r-e-e-t) nen
// luat cay phai tru 'street' — neu khong duong pho city se bi chan het!
// Tuong tu: 'wheelchair' chua 'chair', 'farm-stand-sign' chua 'stand',
// 'dun-standing-brazier' chua 'stand', 'desk-mat'/'desk-plant' chua 'desk'
// — cac pattern duoi dung bien/lookahead de khong keo theo cac truong
// hop do (wheelchair/brazier co luat prop rieng, sign/mat/plant thi 0).
const FURNITURE_RE = /(desk(-(?!mat|plant)|$)|armchair|bookshelf|bookcase|shelving|dresser|sideboard|cabinet|wardrobe|sofa|couch|nightstand|ottoman|footstool|shelf|gondola|(?<!sign-)checkout|vanity|media-unit|bedding|(^|-)chair(-|$)|(^|-)bed(-|$)|(^|-)tub(-|$))/;
const PROP_RE = /(crate|barrel|mailbox|planter|trough|chest|coffer|pallet|drum|container|tank|bin|hay|wheelbarrow|trolley|mower|milestone|hearth|brazier|wheelchair|(^|-)rack(-|$))/;
export function colliderFor(it) {
  const slug = it.slug || '';
  if (it.layer === 'sky' || it.layer === 'flat') return 0;
  // PHYSICS (audit): ngoai le phai xet TRUOC luat substr — neu khong se bi
  // nuot mat: cay duong pho (chua 'street'), xe tuyet (chua 'snow'), cot
  // den duong (chua 'street'/'lamp'), chau cay (chua 'flower'), ramp xe
  // (chua 'van' trong 'van-wav-ramp-01' — ramp la mat di duoc, phai 0).
  if (slug.includes('street-tree')) return 0.7;
  if (slug.includes('tree') && !slug.includes('street')) return 0.7;
  if (slug.includes('planter') && !slug.includes('platform')) return 0.6;
  if (slug.includes('snowmobile') || slug.includes('snowplough')) return it.size * 0.38;
  if (slug.includes('streetlamp') || slug.includes('street-lamp') || slug.includes('streetlight')
    || slug.includes('lamp-post') || slug.includes('traffic-light') || slug.includes('floodlight-pole')) return 0.5;
  if (slug.includes('ramp')) return 0;
  for (const s of NO_COLLIDE_SUBSTR) if (slug.includes(s)) return 0;
  if (slug.includes('lantern') || slug.includes('lamp') || slug.includes('torch')) return 0;
  // portaloo la hop kin (khong phai cong) — phai chan, xet truoc luat door.
  if (slug.includes('portaloo')) return 0.9;
  // Tony 25/10 (quyet chinh thuc): cua gan TRONG TUONG thi CHAN 0.9 nhu
  // cac manh tuong khac — chung doc nhu canh cua dac, khong phai loi di
  // mo. Da kiem tra truoc khi chan: khong co quest/kho bau/node nao nam
  // sau 4 cua nay (gan nhat: node dun-treasure-chest cach dun-heavy-door
  // 19.2m, toi duoc tu hanh lang qua cau thang, khong qua cua; kho bau
  // dungeon (370,-365) toi duoc tu phia nam khong qua hanh lang; kho bau
  // paris (410,-140) cach cua >90m). gs-wall-entrance GIU XUYEN theo
  // lenh (quyet bang mat sau, khong phai dot nay); cac loi vao lon
  // (metro/tomb/tunnel/subway) GIU XUYEN, khong dung toi.
  if (slug === 'bedroom-wall-door' || slug === 'dun-cell-bar-door' || slug === 'dun-heavy-door' || slug === 'blast-door') return 0.9;
  if (slug.includes('door') || slug.includes('arch') || slug.includes('entrance') || slug.includes('opening') || slug.includes('gateway') || slug.includes('portal')) return 0;
  // Tường nội thất dungeon/paris/grocery (slug wall, size 3): chặn nhẹ 0.9
  // — đủ để không đi xuyên tường hầm, không quá dày nuốt lối đi.
  if (slug.includes('wall')) return 0.9;
  if (FURNITURE_RE.test(slug)) return 0.9;
  if (HOUSE_RE.test(slug)) return it.size * 0.38;
  if (WALL_RE.test(slug)) return Math.max(0.8, it.size * 0.30);
  if (TREE_RE.test(slug)) return 0.7;
  // M2 FIX: cau/cau thang la cong trinh DI LEN duoc — 'bridge' chua 'ridge'
  // nen ROCK_RE nuot mat (footbridge-stairs bi chan 3.85m oan). Xet truoc ROCK.
  if (slug.includes('bridge')) return 0;
  if (ROCK_RE.test(slug)) return Math.max(0.8, it.size * 0.35);
  if (VEHICLE_RE.test(slug)) return it.size * 0.38;
  // Phase 2c (review L4): nhom xe thieu 'car' — paris-car-01 va
  // realistic-car-sedan-01 (size 5 < 5.5) truoc day khong collider nen
  // di xuyen duoc. Pattern hep (^|-)car- chi khop dung 2 slug xe do,
  // KHONG keo theo scarecrow / card-catalogue / carrel (khong chua '-car-').
  if (/(^|-)car-/.test(slug)) return it.size * 0.38;
  if (/(bench|table|stall|(^|-)stand(-(?!sign)|$)|counter|kiosk|booth)/.test(slug)) return 0.9;
  if (PROP_RE.test(slug)) return 0.6;
  // Dong vat tinh (khong di chuyen nhu ga/bo farm): lac da, cao hon 0.9.
  if (/(camel|alligator|crocodile)/.test(slug)) return Math.max(0.9, it.size * 0.35);
  // Coc/bien bao/cot tin hieu doc lap (khong phai bien gan tuong) + cot
  // rong ro (basketball-hoop: cot + bang ro, chan nhe o chan cot).
  if (/(signal|post|hoop)/.test(slug)) return 0.4;
  if (it.size >= 5.5) return it.size * 0.35;
  return 0;
}

// ================= STAGE-1 (bug hunt 26/10): collider hình học ============
// Collider cũ chỉ là vòng tròn {x, z, r}. Hai dạng mới:
//  - OBB: {x, z, r, hx, hz, rotY} — hộp chữ nhật xoay (chuồng, nhà khu).
//    hx/hz là NỬA cạnh theo hệ tọa độ LOCAL (trước khi xoay rotY); r là
//    vòng tròn bao (dùng cho camera, vốn chỉ hiểu r) = hypot(hx, hz).
//  - hard: cửa chặn trong tường (4 cửa exact-slug) — bước đi/xe mà xuyên
//    vào hard collider thì HỦY CẢ BƯỚC (không trượt theo trục), nếu không
//    luật trượt-mềm cho phép "orbit" quanh vòng tròn nhỏ và đi xuyên cửa.
// Khoảng trống (clearance) có dấu: ngoài vật = khoảng cách tới biên (>0),
// trong vật = ÂM (trừ khoảng cách tới mặt gần nhất). Nhờ dấu này mà luật
// chặn mới phân biệt được "đang tiến vào" (clearance giảm) với "đang thoát
// ra" (clearance tăng) — kể cả khi người chơi đã ở trong vật.
export function colliderClearance(c, x, z) {
  if (c.hx !== undefined && c.hz !== undefined) {
    const dx = x - c.x, dz = z - c.z;
    const cos = Math.cos(c.rotY || 0), sin = Math.sin(c.rotY || 0);
    // world -> local (nghịch đảo của rotation.y: worldX = cos*lx + sin*lz,
    // worldZ = -sin*lx + cos*lz).
    const lx = cos * dx - sin * dz, lz = sin * dx + cos * dz;
    const qx = Math.abs(lx) - c.hx, qz = Math.abs(lz) - c.hz;
    if (qx <= 0 && qz <= 0) return -Math.min(c.hx - Math.abs(lx), c.hz - Math.abs(lz));
    return Math.hypot(Math.max(qx, 0), Math.max(qz, 0));
  }
  return Math.hypot(x - c.x, z - c.z) - c.r;
}

// Đẩy một điểm ra khỏi collider sao cho clearance >= R (điểm đích nằm
// NGAY NGOÀI biên, phía mặt gần nhất — không bao giờ xuyên sang phía xa).
export function colliderPushOut(c, x, z, R) {
  if (c.hx !== undefined && c.hz !== undefined) {
    const dx = x - c.x, dz = z - c.z;
    const cos = Math.cos(c.rotY || 0), sin = Math.sin(c.rotY || 0);
    const lx = cos * dx - sin * dz, lz = sin * dx + cos * dz;
    const ax = Math.abs(lx), az = Math.abs(lz);
    let ox, oz;
    if (ax <= c.hx && az <= c.hz) {
      // Đang trong hộp: thoát qua mặt gần nhất.
      const ex = c.hx - ax, ez = c.hz - az;
      if (ex <= ez) { ox = Math.sign(lx || 1) * (c.hx + R); oz = lz; }
      else { ox = lx; oz = Math.sign(lz || 1) * (c.hz + R); }
    } else {
      const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
      let vx = lx - qx, vz = lz - qz;
      const vl = Math.hypot(vx, vz);
      if (vl < 1e-6) {
        const ex = c.hx - ax, ez = c.hz - az;
        if (ex <= ez) { vx = Math.sign(lx || 1); vz = 0; } else { vx = 0; vz = Math.sign(lz || 1); }
        ox = qx + vx * R; oz = qz + vz * R;
      } else { ox = qx + (vx / vl) * R; oz = qz + (vz / vl) * R; }
    }
    // local -> world.
    return [c.x + cos * ox + sin * oz, c.z - sin * ox + cos * oz];
  }
  let dx = x - c.x, dz = z - c.z;
  let d = Math.hypot(dx, dz);
  if (d < 1e-6) { dx = 1; dz = 0; d = 1; }
  const t = (c.r + R) / d;
  return [c.x + dx * t, c.z + dz * t];
}

// Bước tổng (cả 2 trục) mà xuyên vào hard collider đang tiến gần -> chặn
// toàn bộ bước. Dùng cho cửa (player + xe); collider mềm giữ luật trượt.
export function hardStepBlocked(colliders, nx, nz, ox, oz, R) {
  for (const c of colliders) {
    if (!c.hard) continue;
    const dNew = colliderClearance(c, nx, nz);
    if (dNew < R && dNew < colliderClearance(c, ox, oz)) return true;
  }
  return false;
}

// Đẩy vị trí ra khỏi mọi collider đang chồng lấn (đường thoát an toàn cho
// người chơi lỡ kẹt trong vật). Bỏ qua collider solidInside (xe đỗ của
// mình — người chơi cố tình đứng trong biên xe khi xuống xe ở 2.2m).
// pos là {x, z}, sửa tại chỗ.
export function resolveOverlaps(colliders, pos, R) {
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const c of colliders) {
      if (c.solidInside) continue;
      if (colliderClearance(c, pos.x, pos.z) < R) {
        const [nx, nz] = colliderPushOut(c, pos.x, pos.z, R);
        pos.x = nx; pos.z = nz; moved = true;
      }
    }
    if (!moved) break;
  }
}

// 4 cửa chặn trong tường (khớp exact-slug với luật 0.9 trong colliderFor).
const BLOCKED_DOOR_SLUGS = new Set(['bedroom-wall-door', 'dun-cell-bar-door', 'dun-heavy-door', 'blast-door']);
export function colliderHard(it) { return BLOCKED_DOOR_SLUGS.has(it.slug || ''); }

// OBB cho nhà khu từ GLB master: place() scale footprint = size / max(x, z)
// (hoặc size / y cho mode height) rồi xoay rotY — hộp này chính là footprint
// mesh, không phải vòng tròn size*0.38 nuốt góc. Trả null nếu không phải nhà.
// STAGE-2 24b: mở rộng cho đúng 1 slug 'dun-room-wall' — ĐÃ CHỨNG MINH
// xuyên mesh thật: tường dài 4.0m raw, scale size 3 → nửa dài 1.5m, trong
// khi collider tròn 0.9 chỉ dừng người ở 1.35m từ tâm → đi dọc trục tường
// là đứng lọt vào đầu tường (mesh dày 0.5m, nửa dày 0.25m). OBB dừng
// đúng mặt mesh + 0.45m. Các decor tường khác (manacles/torch) nhỏ hơn
// vòng 0.9 nên không đụng tới.
export function colliderRectFor(it, master) {
  if (!master || (!HOUSE_RE.test(it.slug || '') && it.slug !== 'dun-room-wall')) return null;
  const denom = it.mode === 'height' ? master.size.y : Math.max(master.size.x, master.size.z);
  if (!denom) return null;
  const s = it.size / denom;
  return { hx: master.size.x * s / 2, hz: master.size.z * s / 2, rotY: it.rotY || 0 };
}

// STAGE-1 MAJOR-3: giải phóng master đã parse khỏi cache (kèm dispose GPU).
// Chỉ gọi cho slug độc quyền của khu đã gỡ (xem unloadDistrict) — slug còn
// dùng bởi farm/khu khác KHÔNG được gọi hàm này.
export function disposeMaster(slug) {
  const entry = cache.get(slug);
  cache.delete(slug);
  if (!entry || !entry.scene) return;
  const geos = new Set(), mats = new Set();
  entry.scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry) geos.add(o.geometry);
    const list = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of list) if (m) mats.add(m);
  });
  for (const g of geos) g.dispose();
  for (const m of mats) {
    for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
    m.dispose();
  }
}

function buildMegaRoads(scene) {
  // Phase 2a: đường mới theo bản đồ đã duyệt — vành đai nối tâm 11 khu,
  // 5 nhánh từ farm, đường ven biển qua cổng (0,485). Vẽ bằng đúng cách
  // cũ: dải đất phẳng (PlaneGeometry + texture đất thủ tục, y=-0.01, rộng
  // 9.5m); chỉ khác hình học: thêm đoạn chéo qua stripSeg (rotation.z
  // tính từ hướng đoạn: đông (1,0) -> -PI/2, nam (0,1) -> PI, đã kiểm).
  // Vòng đất farm giữ nguyên ở roadPlacements + buildGroundDressing.
  const megaTex = makeDirtTexture(false);
  megaTex.repeat.set(24, 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0xa8845c, roughness: 1, map: megaTex });
  const W = 9.5;
  const stripSeg = (x1, z1, x2, z2) => {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, len + W), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.atan2(-dx, -dz);
    m.position.set((x1 + x2) / 2, -0.01, (z1 + z2) / 2);
    m.receiveShadow = true;
    scene.add(m);
  };
  // Vành đai: ruins→dungeon→paris→city→bayou→boardwalk→village→railway→
  // wasteland→forest→arctic→ruins (tâm khu mới, zones.json).
  for (let i = 0; i < ROAD_RING.length; i++) {
    const a = ROAD_RING[i], b = ROAD_RING[(i + 1) % ROAD_RING.length];
    stripSeg(a[0], a[1], b[0], b[1]);
  }
  // 5 nhánh từ farm (0,0): ruins/city/boardwalk/wasteland + grocery.
  for (const [a, b] of ROAD_SPOKES) stripSeg(a[0], a[1], b[0], b[1]);
  // Ven biển: village→cổng (0,485)→boardwalk.
  for (const [a, b] of ROAD_COAST) stripSeg(a[0], a[1], b[0], b[1]);
}

// VISUAL V3: mép biển/mép tuyết lượn sóng thay vì thẳng như kẻ thước.
// Sóng = tổng 3 sin (biên độ tổng ≤ ~5.3m, bước sóng 24–41m) + seed pha
// riêng cho cát và tuyết, để dải cát lấn vào cỏ và tuyết lấn vào rừng
// theo đường lượn. Cùng hàm này dùng cho dải cát, dải tuyết, dải bọt
// sóng và vị trí đồ trang trí ven bờ (không lệch nhau).
function edgeWave(x, phase) {
  return 2.6 * Math.sin((x * Math.PI * 2) / 34 + phase)
    + 1.7 * Math.sin((x * Math.PI * 2) / 24 + phase * 2.1)
    + 1.0 * Math.sin((x * Math.PI * 2) / 41 + phase * 0.7);
}

// Dải đất lượn: vành đai dọc X, biên bắc zN(x) / biên nam zS(x) là hàm.
function wavyStrip(x0, x1, step, zN, zS, y, mat) {
  const cols = Math.floor((x1 - x0) / step) + 1;
  const pos = new Float32Array(cols * 2 * 3);
  const uv = new Float32Array(cols * 2 * 2);
  const idx = [];
  for (let i = 0; i < cols; i++) {
    const x = x0 + i * step;
    pos.set([x, y, zN(x)], i * 6);
    pos.set([x, y, zS(x)], i * 6 + 3);
    uv.set([x / 40, 0], i * 4);
    uv.set([x / 40, 1], i * 4 + 2);
    if (i > 0) {
      const a = (i - 1) * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  return m;
}

// Phase 2a: dải địa hình đè lên đĩa khu — y cao hơn đĩa (-0.05) nhưng thấp
// hơn dải đường (-0.01) để đường vẫn đọc được trên cát/tuyết.
// VISUAL V3: biển / cát / tuyết / bọt sóng đều là dải lượn (ribbon) theo
// edgeWave — biển chia sẻ đúng đường cong mép nam cát (phase 4.7) nên
// ranh cát/biển lượn, không còn đường thẳng 1300m. Bọt sóng trắng mờ
// chạy dọc mép nước.
function buildTerrainBands(scene) {
  // Biển: mép bắc LƯỢN CÙNG đường cong với mép nam của cát (cùng hàm
  // edgeWave phase 4.7) để ranh cát/biển là đường lượn, không còn thẳng
  // ở z=490 — dải cát chìm dưới biển (y thấp hơn) sẽ không che được.
  const seaMat = new THREE.MeshStandardMaterial({ color: 0x3a8fc0, roughness: 0.6, map: plainTexture(1, 1) });
  scene.add(wavyStrip(-650, 650, 5,
    (x) => 490 + edgeWave(x, 4.7), (x) => 650, -0.03, seaMat));
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xc9b083, roughness: 1, map: plainTexture(1, 1) });
  // Cát: biên bắc ~470, biên nam ~490, cả hai lượn (cát lấn cỏ + lấn biển).
  scene.add(wavyStrip(-650, 650, 5,
    (x) => 470 + edgeWave(x, 1.3), (x) => 490 + edgeWave(x, 4.7), -0.035, sandMat));
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xeef4f8, roughness: 1, map: plainTexture(1, 1) });
  // Tuyết: biên nam ~-450 lượn, biên bắc xa -650 thẳng (ngoài tầm nhìn).
  scene.add(wavyStrip(-650, 650, 5,
    (x) => -650, (x) => -450 + edgeWave(x, 2.9), -0.04, snowMat));
  // STAGE-2 V-4: bọt sóng cũ mờ khó đọc ở tầm mắt (opacity 0.4, rộng
  // 3m, chỉ cao hơn mặt biển 2mm). Tăng độ đọc mà không đụng renderer:
  // opacity 0.7, rộng 5m, cao hơn mặt biển 6mm (vẫn dưới ngưỡng gây
  // z-fight ở tầm nhìn thường sau khi V-5 nâng near lên 0.5).
  const foamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false });
  // Bọt sóng: dải hẹp ôm mép nam của cát (mép nước), lượn cùng sóng cát.
  scene.add(wavyStrip(-650, 650, 5,
    (x) => 490 + edgeWave(x, 4.7) - 3, (x) => 490 + edgeWave(x, 4.7) + 2, -0.024, foamMat));
}

// ================= TRANG ĐIỂM MẶT ĐẤT (beauty pass) =================
// Tile đường model có mặt trên là CỎ với 2 rãnh đất — ở tầm mắt người chơi
// đường gần như vô hình (audit R10, khuyết điểm nặng nhất). Lớp dirt underlay
// nâu liên tục chạy DƯỚI tile (y=0.0, mặt tile ≈ +0.03) thò ra 0.8m mỗi bên
// làm vai đường → vòng đường đọc thành đường thật ở mọi góc nhìn.
function buildGroundDressing(farm) {
  // V2: underlay + loi mon dung texture dat thu tuc (soi + vet banh xe)
  const dirtTex = makeDirtTexture(false); dirtTex.repeat.set(10, 2);
  const dirtMat = new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 1, map: dirtTex });
  const flat = (w, l, x, z, y, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    farm.add(m);
    return m;
  };
  const { roadX, roadZ } = WORLD;
  const W = 9.6; // tile 8m + vai 0.8m mỗi bên
  flat(roadX * 2 + W, W, 0, -roadZ, 0.0, dirtMat);   // đường bắc
  flat(roadX * 2 + W, W, 0, roadZ, 0.0, dirtMat);    // đường nam
  flat(W, roadZ * 2 + W, -roadX, 0, 0.0, dirtMat);   // đường tây
  flat(W, roadZ * 2 + W, roadX, 0, 0.0, dirtMat);    // đường đông

  // Lối mòn đất từ điểm spawn (0,10) tới sân gara/chuồng đỏ (-54,8.5):
  // sợi dây dẫn mắt + dẫn đường đầu tiên của người chơi.
  const pathTex = makeDirtTexture(true); pathTex.repeat.set(10, 1);
  const pathMat = new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 1, map: pathTex });
  flat(57, 3.2, -26, 8.7, 0.006, pathMat);

  // Bờ hồ: đĩa cát quanh hồ (68,45 — hồ đã dời khỏi (58,54) ở pha 2a,
  // đĩa cát + mặt nước + lau sậy phải dời theo, nếu không hồ mới trơ
  // còn chỗ cũ thành "vũng nước ma") + mặt nước bổ sung. Model hồ là bồn
  // vuông lòng chảo, mặt nước gốc nằm sâu -0.13 dưới vành +1.15 nên từ tầm
  // mắt hồ đọc như "bồn khô" (audit R6). Đĩa cát r=11 ôm chân gò hồ; mặt
  // nước phẳng 10.8×10.8 ở y=+0.30 nằm trong lòng bồn, dưới vành 0.85m.
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xc9b083, roughness: 1 });
  const sand = new THREE.Mesh(new THREE.CircleGeometry(11, 44), sandMat);
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(68, 0.006, 45);
  sand.receiveShadow = true;
  farm.add(sand);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x2e6da8, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.94,
  });
  // STAGE-2 V-6 (phần hồ): mặt nước cũ là hình vuông 10.8×10.8 nên nhìn
  // từ trên cao đọc thành "hình chữ nhật xanh cạnh thẳng". Đổi sang
  // hình chữ nhật bo góc (r=2.5m, cùng kích thước/y/chất liệu) — vẫn
  // nằm trong lòng bồn, chỉ mất 4 góc nhọn.
  {
    const hw = 5.4, hh = 5.4, cr = 2.5;
    const sh = new THREE.Shape();
    sh.moveTo(-hw + cr, -hh);
    sh.lineTo(hw - cr, -hh); sh.absarc(hw - cr, -hh + cr, cr, -Math.PI / 2, 0, false);
    sh.lineTo(hw, hh - cr); sh.absarc(hw - cr, hh - cr, cr, 0, Math.PI / 2, false);
    sh.lineTo(-hw + cr, hh); sh.absarc(-hw + cr, hh - cr, cr, Math.PI / 2, Math.PI, false);
    sh.lineTo(-hw, -hh + cr); sh.absarc(-hw + cr, -hh + cr, cr, Math.PI, Math.PI * 1.5, false);
    const pond = new THREE.Mesh(new THREE.ShapeGeometry(sh, 24), waterMat);
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(68, 0.30, 45);
    pond.receiveShadow = true;
    farm.add(pond);
  }
}

// ================= BEAUTY V13 — nối dây 13 gói làm đẹp theo khu ============
// Nguyên tắc: props đi qua zones.json (D.items) để load/unload/dispose y hệt
// item sẵn có; cỏ/cụm vegetation đi qua InstancedMesh (scatterGroup) để
// không phình draw call; hide là filter lúc dựng district (zones.json giữ
// nguyên item gốc, đảo ngược được bằng cách xóa entry khỏi bảng dưới).
// Farm là ngoại lệ: lõi farm làm tay trong buildWorld nên pack farm nối
// bằng FARM_BEAUTY_V13 + scatterInstanced cục bộ (xem trong buildWorld).
// KHÔNG bundle lén: (1) 2 ván boardwalk sẵn có mang collider 2.8m — giữ
// nguyên; (2) mound trắng arctic là base-game — giữ nguyên; (3) dải đất
// tối ngoài mép disc ruins — out of scope; (4) resize đèn/ghế sẵn có của
// grocery — giữ nguyên, chỉ flag trong wiring notes.
// Các lệch spec đã chứng minh từ code (xem BEAUTY-V13-WIRING-NOTES.md):
//  - colliderFor('palm') = 0.7 qua TREE_RE (không phải 0 như boardwalk
//    REPORT viết) nên 6 thân cọ boardwalk đã có collider từ vòng items —
//    chỉ append thêm tháp (xem DISTRICT_EXTRA_COLLIDERS).
//  - colliderFor('fire-hydrant' size 13) = 0.7 qua 'fir'⊂TREE_RE (không
//    phải 4.55 như city REPORT viết) — không đụng tới, avenue đã tránh
//    rộng hơn mức cần.
//  - 'moss'/'sand' trong NO_COLLIDE_SUBSTR làm mossy-boulder và
//    sandstone-boulder về 0 qua colliderFor; pack ghi 0.8 nên item
//    `collider` dưới đây đóng vai trò SÀN (max), không phải giảm.
const BEAUTY_V13_HIDE = {
  // slug + tọa độ số (so khớp với tolerance 0.01, không so chuỗi).
  city: [{ slug: 'bedroom-pendant-light', x: 494.46, z: -15.54 }],
  forest: [
    { slug: 'iceberg', x: -463.6, z: -120.1 },
    { slug: 'pressure-ridge-ice', x: -352.1, z: -195.6 },
    { slug: 'coconut-palm', x: -500, z: -246.6 },
    { slug: 'date-palm', x: -490.8, z: -264.1 },
    { slug: 'royal-palm', x: -498.6, z: -164.2 },
    { slug: 'mangrove-cluster', x: -372.4, z: -197.7 },
  ],
  // Khớp cả 3: index zones.json #50/#51 + slug + tọa độ (pack ghi đủ cả 3).
  boardwalk: [
    { slug: 'toilet', x: 248, z: 482 },
    { slug: 'tv-flatscreen', x: 254, z: 482 },
  ],
};
// Collider bổ sung sau vòng items (mọi entry khác đã có từ colliderFor).
// Boardwalk: chỉ tháp — 6 thân cọ đã 0.7 từ vòng items (TREE_RE 'palm').
const DISTRICT_EXTRA_COLLIDERS = {
  boardwalk: [{ x: 268, z: 472, r: 1.2 }],
};
// Scatter theo khu: mỗi spec = 1 InstancedMesh (1 draw call / sub-mesh),
// collider 0, sống/chết cùng D.group. `count` là số instance đích;
// `seed` cố định để unload/reload cho cùng vị trí (không nhảy hình).
// shape: 'disc' (cx/cz/r), 'ring' (cx/cz/rMin/rMax), 'rect' (xMin/xMax/
// zMin/zMax), 'list' (placements verbatim của pack).
// mode/size: đúng pack (grass-tuft farm-style = height 0.35–0.9; dune
// tuft = height 0.5–0.8 theo boardwalk spec; railway bush = footprint).
const DISTRICT_SCATTER = {
  village: [{
    slug: 'grass-tuft', mode: 'footprint', shape: 'list', list: [
      { x: -182.7, z: 427.0, rotY: 5.0, size: 1.0 },
      { x: -181.4, z: 429.0, rotY: 4.72, size: 1.0 },
      { x: -186.0, z: 424.7, rotY: 0.93, size: 1.0 },
      { x: -188.4, z: 427.5, rotY: 2.02, size: 1.0 },
      { x: -188.7, z: 430.7, rotY: 3.67, size: 1.0 },
      { x: -185.7, z: 430.4, rotY: 4.5, size: 1.0 },
      { x: -189.9, z: 432.5, rotY: 5.77, size: 1.0 },
      { x: -183.6, z: 424.6, rotY: 3.0, size: 1.0 },
      { x: -183.9, z: 430.4, rotY: 2.31, size: 1.0 },
      { x: -192.0, z: 418.5, rotY: 2.12, size: 1.0 },
      { x: -181.9, z: 428.3, rotY: 5.87, size: 1.0 },
      { x: -181.9, z: 422.8, rotY: 0.96, size: 1.0 },
      { x: -184.9, z: 420.5, rotY: 1.28, size: 1.0 },
      { x: -185.7, z: 426.5, rotY: 0.98, size: 1.0 },
      { x: -62.6, z: 398.4, rotY: 3.73, size: 1.0 },
      { x: -56.3, z: 399.5, rotY: 6.28, size: 1.0 },
      { x: -62.9, z: 400.3, rotY: 1.85, size: 1.0 },
      { x: -55.3, z: 397.4, rotY: 4.51, size: 1.0 },
      { x: -63.3, z: 392.0, rotY: 4.06, size: 1.0 },
      { x: -59.3, z: 402.1, rotY: 0.51, size: 1.0 },
      { x: -58.5, z: 399.5, rotY: 0.5, size: 1.0 },
      { x: -61.1, z: 403.9, rotY: 0.06, size: 1.0 },
      { x: -57.5, z: 393.1, rotY: 3.3, size: 1.0 },
      { x: -61.0, z: 399.3, rotY: 0.51, size: 1.0 },
      { x: -140.9, z: 360.6, rotY: 3.47, size: 1.0 },
      { x: -135.6, z: 347.8, rotY: 4.98, size: 1.0 },
      { x: -146.2, z: 351.9, rotY: 3.08, size: 1.0 },
      { x: -133.7, z: 345.9, rotY: 2.74, size: 1.0 },
      { x: -132.2, z: 350.7, rotY: 1.09, size: 1.0 },
      { x: -133.5, z: 351.6, rotY: 4.33, size: 1.0 },
      { x: -144.5, z: 358.0, rotY: 2.4, size: 1.0 },
      { x: -138.5, z: 359.2, rotY: 5.57, size: 1.0 },
    ],
  }],
  wasteland: [
    // size 5 × scale ngẫu nhiên 0.8–1.3 (REPORT §5.2) → 4.0–6.5m, mode height.
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: -405, cz: -35, r: 10, count: 6, sizeMin: 4.0, sizeMax: 6.5, seed: 1101 },
    { slug: 'desert-scrub', mode: 'height', shape: 'disc', cx: -470, cz: -55, r: 9, count: 6, sizeMin: 4.0, sizeMax: 6.5, seed: 1102 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: -385, cz: 80, r: 9, count: 6, sizeMin: 4.0, sizeMax: 6.5, seed: 1103 },
    { slug: 'desert-scrub', mode: 'height', shape: 'disc', cx: -510, cz: -45, r: 9, count: 6, sizeMin: 4.0, sizeMax: 6.5, seed: 1104 },
  ],
  paris: [
    { slug: 'grass-tuft', mode: 'height', shape: 'ring', cx: 410, cz: -140, rMin: 12, rMax: 16, count: 120, sizeMin: 0.35, sizeMax: 0.9, seed: 1201 },
    { slug: 'grass-tuft', mode: 'height', shape: 'rect', xMin: 430, xMax: 438, zMin: -165, zMax: -95, count: 80, sizeMin: 0.35, sizeMax: 0.9, seed: 1202 },
  ],
  forest: [
    // minRoadDist 6: lọc bằng distToRoad() (REPORT §4.3) — đường vòng chạy
    // sát cụm G2 nên tuft không lọc sẽ nằm lên dải đường 9.5m.
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -490, cz: -245, r: 12, count: 60, sizeMin: 0.35, sizeMax: 0.9, seed: 1301, minRoadDist: 6 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -400, cz: -278, r: 10, count: 50, sizeMin: 0.35, sizeMax: 0.9, seed: 1302, minRoadDist: 6 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -428, cz: -186, r: 10, count: 40, sizeMin: 0.35, sizeMax: 0.9, seed: 1303, minRoadDist: 6 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -384, cz: -142, r: 7, count: 30, sizeMin: 0.35, sizeMax: 0.9, seed: 1304, minRoadDist: 6 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -350, cz: -155, r: 10, count: 40, sizeMin: 0.35, sizeMax: 0.9, seed: 1305, minRoadDist: 6 },
  ],
  grocery: [
    // groceryFilter: tuft cách spoke ≥5m, cách kho báu (142.1,167.5) ≥3m,
    // cách mỗi item sẵn có/pack ≥ nửa footprint + 0.3m (height-mode: 0.8m)
    // theo REPORT §4 (bản chặt hơn +0.1m so với +0.2m cho pack prop nhỏ).
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: 133, cz: 187, r: 15, count: 36, sizeMin: 0.35, sizeMax: 0.9, seed: 1401, filter: 'grocery' },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: 102, cz: 128, r: 6, count: 20, sizeMin: 0.35, sizeMax: 0.9, seed: 1402, filter: 'grocery' },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: 118, cz: 110, r: 4, count: 14, sizeMin: 0.35, sizeMax: 0.9, seed: 1403, filter: 'grocery' },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: 210, cz: 164, r: 10, count: 20, sizeMin: 0.35, sizeMax: 0.9, seed: 1404, filter: 'grocery' },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: 230, cz: 248, r: 8, count: 18, sizeMin: 0.35, sizeMax: 0.9, seed: 1405, filter: 'grocery' },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: 150, cz: 236, r: 8, count: 18, sizeMin: 0.35, sizeMax: 0.9, seed: 1406, filter: 'grocery' },
  ],
  ruins: [
    // Pack không ghi cỡ tuft; dùng 0.5–0.8 height như dune-grass-tuft ở
    // boardwalk (spec duy nhất ghi cỡ cho slug này trong 13 pack).
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: -8, cz: -456, r: 5, count: 8, sizeMin: 0.5, sizeMax: 0.8, seed: 1501 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: 8, cz: -456, r: 5, count: 8, sizeMin: 0.5, sizeMax: 0.8, seed: 1502 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: -86, cz: -490, r: 8, count: 12, sizeMin: 0.5, sizeMax: 0.8, seed: 1503 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: -30, cz: -505, r: 10, count: 8, sizeMin: 0.5, sizeMax: 0.8, seed: 1504 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: 62, cz: -512, r: 10, count: 10, sizeMin: 0.5, sizeMax: 0.8, seed: 1505 },
  ],
  boardwalk: [
    // count = round(density × π × r²) (REPORT: 30/30/30/38/38/30 = 196).
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: 60, cz: 448, r: 8, count: 30, sizeMin: 0.5, sizeMax: 0.8, seed: 1601 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: 120, cz: 448, r: 8, count: 30, sizeMin: 0.5, sizeMax: 0.8, seed: 1602 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: 180, cz: 448, r: 8, count: 30, sizeMin: 0.5, sizeMax: 0.8, seed: 1603 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: 100, cz: 478, r: 10, count: 38, sizeMin: 0.5, sizeMax: 0.8, seed: 1604 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: 200, cz: 478, r: 10, count: 38, sizeMin: 0.5, sizeMax: 0.8, seed: 1605 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: 30, cz: 468, r: 8, count: 30, sizeMin: 0.5, sizeMax: 0.8, seed: 1606 },
  ],
  railway: [
    // count = round(density × π × r² / 2.5) (REPORT §3): 9×4 + 24 + 14 + 6 + 3×10 = 110.
    // grass/dune tuft = height (farm precedent); bush-round-01 = footprint.
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -470.9, cz: 201.0, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1701 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -444.7, cz: 233.8, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1702 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -418.0, cz: 267.0, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1703 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -391.3, cz: 300.5, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1704 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -461.1, cz: 194.1, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1705 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -434.8, cz: 226.9, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1706 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -408.5, cz: 259.6, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1707 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -381.9, cz: 293.1, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1708 },
    { slug: 'grass-tuft', mode: 'height', shape: 'disc', cx: -361.5, cz: 318.6, r: 2.5, count: 4, sizeMin: 0.5, sizeMax: 1.1, seed: 1709 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: -488, cz: 250, r: 8, count: 24, sizeMin: 0.5, sizeMax: 1.1, seed: 1710 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: -368, cz: 344, r: 6, count: 14, sizeMin: 0.5, sizeMax: 1.1, seed: 1711 },
    { slug: 'dune-grass-tuft', mode: 'height', shape: 'disc', cx: -492, cz: 200, r: 3, count: 6, sizeMin: 0.5, sizeMax: 1.1, seed: 1712 },
    { slug: 'bush-round-01', mode: 'footprint', shape: 'disc', cx: -485, cz: 270, r: 4, count: 10, sizeMin: 0.5, sizeMax: 1.1, seed: 1713 },
    { slug: 'bush-round-01', mode: 'footprint', shape: 'disc', cx: -360, cz: 345, r: 4, count: 10, sizeMin: 0.5, sizeMax: 1.1, seed: 1714 },
    { slug: 'bush-round-01', mode: 'footprint', shape: 'disc', cx: -495, cz: 210, r: 4, count: 10, sizeMin: 0.5, sizeMax: 1.1, seed: 1715 },
  ],
  dungeon: [
    // pieceScale 2 cố định, footprint, collider 0 (instanced, không collider).
    { slug: 'rubble-scatter', mode: 'footprint', shape: 'disc', cx: 285, cz: -429, r: 4, count: 6, sizeMin: 2, sizeMax: 2, seed: 1801 },
    { slug: 'heather-shrub', mode: 'footprint', shape: 'disc', cx: 330, cz: -430, r: 5, count: 5, sizeMin: 2, sizeMax: 2, seed: 1802 },
    { slug: 'overgrown-weeds', mode: 'footprint', shape: 'disc', cx: 370, cz: -429, r: 4, count: 3, sizeMin: 2, sizeMax: 2, seed: 1803 },
    { slug: 'rubble-scatter', mode: 'footprint', shape: 'disc', cx: 360, cz: -413, r: 3, count: 4, sizeMin: 2, sizeMax: 2, seed: 1804 },
    { slug: 'overgrown-weeds', mode: 'footprint', shape: 'disc', cx: 395, cz: -414, r: 3, count: 2, sizeMin: 2, sizeMax: 2, seed: 1805 },
  ],
};
// Bản sao module-scope của scatterInstanced trong buildWorld (farm giữ
// nguyên hàm cục bộ của nó — không đụng code farm đang chạy; hàm này chỉ
// phục vụ DISTRICT_SCATTER). InstancedMesh/sub-mesh, castShadow false.
function scatterGroup(master, list, mode) {
  if (!master || !list.length) return null;
  const template = place(master, { slug: 'scatter-template', x: 0, z: 0, rotY: 0, size: 1, mode });
  if (!template) return null;
  template.updateMatrixWorld(true);
  const group = new THREE.Group();
  const q = new THREE.Quaternion(), sc = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), tmp = new THREE.Matrix4();
  template.traverse((o) => {
    if (!o.isMesh) return;
    const inst = new THREE.InstancedMesh(o.geometry, o.material, list.length);
    list.forEach((it, i) => {
      q.setFromAxisAngle(up, it.rotY || 0);
      pos.set(it.x, 0, it.z);
      sc.setScalar(it.size);
      tmp.compose(pos, q, sc).multiply(o.matrixWorld);
      inst.setMatrixAt(i, tmp);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = false;
    inst.receiveShadow = true;
    group.add(inst);
  });
  return group;
}
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}
function seededScatter(spec, filter) {
  let seed = spec.seed || 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const list = [];
  let guard = 0;
  while (list.length < spec.count && guard++ < spec.count * 60 + 100) {
    let x, z;
    if (spec.shape === 'ring') {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(spec.rMin * spec.rMin + rnd() * (spec.rMax * spec.rMax - spec.rMin * spec.rMin));
      x = spec.cx + Math.cos(a) * r; z = spec.cz + Math.sin(a) * r;
    } else if (spec.shape === 'rect') {
      x = spec.xMin + rnd() * (spec.xMax - spec.xMin);
      z = spec.zMin + rnd() * (spec.zMax - spec.zMin);
    } else {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * spec.r;
      x = spec.cx + Math.cos(a) * r; z = spec.cz + Math.sin(a) * r;
    }
    if (filter && !filter(x, z)) continue;
    list.push({ x, z, rotY: rnd() * Math.PI * 2, size: spec.sizeMin + rnd() * (spec.sizeMax - spec.sizeMin) });
  }
  return list;
}

export async function buildWorld(scene, loader) {
  const state = {
    colliders: [], animals: [], lanternLights: [], campfireLight: null,
    emberPoints: null, gateTriggered: false, districts: {}, zones: null, masters: {},
    // STAGE-1 MAJOR-3: slug KHÔNG bao giờ bị evict khi gỡ khu — farm/gap/
    // decor ven bờ + (main.js bổ sung) node vật liệu/vật phẩm khu. Các slug
    // này có mesh sống suốt phiên (farm, node, xe) dùng chung master cache.
    pinnedSlugs: new Set(),
    pinSlugs(arr) { for (const s of arr || []) this.pinnedSlugs.add(s); },
  };
  const farm = new THREE.Group();
  scene.add(farm);
  state.farmGroup = farm;

  // Nền toàn bản đồ + nền màu từng khu (zones.json) + đường lớn
  // VISUAL V1: nền cỏ có kết cấu — texture loang 2 tầng, màu material
  // nhân giữ tông khu; 1300m / 40m ≈ repeat 32, 0 draw call mới.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1300, 1300),
    new THREE.MeshStandardMaterial({ color: 0x61924a, roughness: 1, map: grassTexture(32) }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.09; ground.receiveShadow = true;
  scene.add(ground);

  let zones = null;
  try {
    zones = await (await fetch('./zones.json')).json();
    state.zones = zones;
    console.log(`[world] zones.json: ${zones.total} model / ${Object.keys(zones.districts).length} khu`);
  } catch (e) {
    console.warn('[world] Không đọc được zones.json — chỉ có Farm Valley.', e);
  }
  if (zones) {
    for (const [id, d] of Object.entries(zones.districts)) {
      // Beauty pass: nền khu là ĐĨA TRÒN thay cho ô vuông — hết cảnh "vá màu
      // ô vuông cạnh sắc" giữa các khu (audit B0/B1).
      // VISUAL V1: đĩa khu cũng ăn texture loang (repeat ≈ đường kính/40m).
      const p = new THREE.Mesh(new THREE.CircleGeometry(d.radius, 56),
        new THREE.MeshStandardMaterial({ color: d.ground, roughness: 1, map: grassTexture(Math.max(2, Math.round(d.radius * 2 / 40))) }));
      p.rotation.x = -Math.PI / 2;
      p.position.set(d.center[0], -0.05, d.center[1]);
      p.receiveShadow = true;
      scene.add(p);
      // STAGE-2 V-6: mép đĩa khu đọc thành vòng cung tone-step khi nhìn
      // từ trên cao (màu đĩa ≠ màu nền 0x61924a, cắt cứng ở bán kính r).
      // Vòng feather mờ dần: vành 15% ngoài cùng chuyển màu đĩa → màu
      // nền bằng vertex colors (không trong suốt nên không xáo trộn thứ
      // tự vẽ với blob/đường; đặt cao hơn đĩa 1mm, đủ xa để không
      // z-fight sau khi V-5 nâng near). Nhìn từ tầm mắt không đổi gì
      // (vành nằm sát đất, màu gần màu đĩa ở phía trong).
      {
        const R = d.radius, inner = R * 0.85;
        const ringGeo = new THREE.RingGeometry(inner, R, 56);
        const cDisc = new THREE.Color(d.ground), cBase = new THREE.Color(0x61924a);
        const pos = ringGeo.attributes.position, cols = new Float32Array(pos.count * 3);
        const tmp = new THREE.Color();
        for (let i = 0; i < pos.count; i++) {
          const r = Math.hypot(pos.getX(i), pos.getY(i));
          const t = THREE.MathUtils.clamp((r - inner) / (R - inner), 0, 1);
          tmp.lerpColors(cDisc, cBase, t);
          cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
        }
        ringGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        const ring = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(d.center[0], -0.049, d.center[1]);
        ring.receiveShadow = true;
        scene.add(ring);
      }
      // BEAUTY V13: hide theo bảng (slug + tọa độ số, tolerance 0.01) —
      // zones.json giữ nguyên item gốc; chỉ filter lúc dựng district.
      const hideList = BEAUTY_V13_HIDE[id] || [];
      const kept = d.items.filter((i) => !i.core);
      const items = kept.filter((i) => !hideList.some((h) => h.slug === i.slug
        && Math.abs((i.x || 0) - h.x) <= 0.01 && Math.abs((i.z || 0) - h.z) <= 0.01));
      if (items.length !== kept.length) console.log(`[beauty-v13] hide ${id}: ${kept.length - items.length} item`);
      state.districts[id] = { meta: d, items, group: null, status: 'idle' };
    }
  }
  buildMegaRoads(scene);
  buildTerrainBands(scene);

  // ---- Farm Valley lõi ----
  const pad = new THREE.Mesh(new THREE.CircleGeometry(4.4, 36),
    new THREE.MeshStandardMaterial({ color: 0xb8a88e, roughness: 1 }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(WORLD.buildPad.x, 0.015, WORLD.buildPad.z);
  pad.receiveShadow = true;
  farm.add(pad);
  const padRing = new THREE.Mesh(new THREE.RingGeometry(4.35, 4.65, 40),
    new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
  padRing.rotation.x = -Math.PI / 2;
  padRing.position.set(WORLD.buildPad.x, 0.03, WORLD.buildPad.z);
  farm.add(padRing);
  state.padRing = padRing;
  buildGroundDressing(farm);

  const slugsNeeded = new Set([
    ...PLACEMENTS.map((p) => p.slug), ...roadPlacements().map((p) => p.slug),
    ...fencePlacements().map((p) => p.slug), ...ANIMAL_DEFS.map((a) => a.slug),
    ...GAP_PLACEMENTS.map((p) => p.slug),
    'grass-tuft', 'bench-01', 'harvest-lantern', 'barrel', 'crate-01', 'flatbed-wagon',
    'cattail-reed-clump', 'reed-marsh-tile',
    'doric-column', // cổng finale phase 2a (chỉ cột — xem ghi chú dưới)
    // BEAUTY V13 (farm pack REPORT §5.3): 6 slug mới của pack farm, pin
    // cùng farm (farm luôn resident nên pin = hành vi farm hiện tại).
    'hedgerow-run', 'hay-bale-square', 'village-well', 'swing-set', 'wheat-cluster', 'papyrus-reed',
  ]);
  const masters = {};
  await loadMasters(loader, slugsNeeded, masters); // STAGE-2 perf MINOR-3: đợt 12, không flood
  state.masters = masters;
  for (const s of slugsNeeded) state.pinnedSlugs.add(s);
  state.pinnedSlugs.add('arctic-snow-drift'); // decor ven bờ, nạp riêng sau

  const addTo = (parent, cfg, colliderSink) => {
    const g = place(masters[cfg.slug], cfg);
    if (!g) return null;
    parent.add(g);
    if (cfg.colliderRect && colliderSink) {
      // OBB: r = vòng tròn bao (camera vẫn dùng r), hx/hz local + rotY.
      colliderSink.push({ x: cfg.x, z: cfg.z, r: Math.hypot(cfg.colliderRect.hx, cfg.colliderRect.hz), hx: cfg.colliderRect.hx, hz: cfg.colliderRect.hz, rotY: cfg.rotY || 0 });
    } else if (cfg.collider && colliderSink) colliderSink.push({ x: cfg.x, z: cfg.z, r: cfg.collider });
    return g;
  };
  PLACEMENTS.forEach((c) => addTo(farm, c, state.colliders));
  // BEAUTY V13 (farm pack REPORT §5.1): 21 prop, collider của pack là
  // CHUẨN — đi qua addTo (collider tay) chứ KHÔNG qua colliderFor
  // (well 0.9, swing 1.2, cypress 0.6, flowering 0.8, hay 0.8 đều lệch
  // luật chung và pack đã lý giải). Điểm chật cố ý giữ nguyên: pond
  // bench + dock reeds cách mép spoke strip 0.62m, orchard crates cách
  // fence nam 0.6m. Dock reeds (62,54) giữ theo mặc định (pack cho bỏ
  // nếu vướng, nhưng hiện không vướng gì).
  {
    const FARM_BEAUTY_V13 = [
      { slug: 'birch-tree', x: -40, z: -14, rotY: 0, size: 7, mode: 'height', collider: 0.7 },
      { slug: 'cypress-tree', x: -38, z: -32, rotY: 0, size: 7.5, mode: 'height', collider: 0.6 },
      { slug: 'apple-tree', x: 30, z: -32, rotY: 0, size: 5, mode: 'height', collider: 0.7 },
      { slug: 'flowering-tree', x: -10, z: -32, rotY: 0, size: 5, mode: 'height', collider: 0.8 },
      { slug: 'hedgerow-run', x: -66, z: -80, rotY: 1.5708, size: 4, mode: 'footprint', collider: 1.2 },
      { slug: 'hedgerow-run', x: -58, z: -80, rotY: 1.5708, size: 4, mode: 'footprint', collider: 1.2 },
      { slug: 'hedgerow-run', x: -50, z: -80, rotY: 1.5708, size: 4, mode: 'footprint', collider: 1.2 },
      { slug: 'hedgerow-run', x: -42, z: -80, rotY: 1.5708, size: 4, mode: 'footprint', collider: 1.2 },
      { slug: 'hay-bale-square', x: 30, z: -96, rotY: 0, size: 3.2, mode: 'footprint', collider: 0.8 },
      { slug: 'hay-bale-square', x: 50, z: -96, rotY: 0, size: 3.2, mode: 'footprint', collider: 0.8 },
      { slug: 'bench-01', x: 56, z: 50, rotY: -2.2, size: 1.8, mode: 'footprint', collider: 0.9 },
      { slug: 'village-well', x: -55, z: 33, rotY: 0, size: 2.0, mode: 'footprint', collider: 0.9 },
      { slug: 'flower-bed', x: -60, z: 34, rotY: 0, size: 3, mode: 'footprint', collider: 0 },
      { slug: 'flower-bed', x: -57, z: 29, rotY: 0, size: 3, mode: 'footprint', collider: 0 },
      { slug: 'swing-set', x: -46, z: 50, rotY: 0.6, size: 4, mode: 'footprint', collider: 1.2 },
      { slug: 'apple-tree', x: 40, z: 64, rotY: 0, size: 5, mode: 'height', collider: 0.7 },
      { slug: 'flower-bed', x: 34, z: 52, rotY: 0, size: 3, mode: 'footprint', collider: 0 },
      { slug: 'crate-01', x: 2, z: 50.5, rotY: 0, size: 0.9, mode: 'footprint', collider: 0.6 },
      { slug: 'barrel', x: 4, z: 50.5, rotY: 0, size: 1.0, mode: 'height', collider: 0.6 },
      { slug: 'hay-bale', x: -15, z: 14, rotY: 0, size: 1.6, mode: 'footprint', collider: 0.8 },
      { slug: 'flower-bed', x: -42, z: 13, rotY: 0, size: 3, mode: 'footprint', collider: 0 },
    ];
    FARM_BEAUTY_V13.forEach((c) => addTo(farm, c, state.colliders));
  }
  roadPlacements().forEach((c) => addTo(farm, c, null));
  fencePlacements().forEach((c) => addTo(farm, c, state.colliders));

  // ---- Phase 2a: lớp gap (83 item, luôn nạp như farm) ----
  // Cây ven đường, điểm dừng chân, điểm ngắm cảnh từ gaps.json. Điểm tài
  // nguyên (12) nằm trong NODE_DEFS của collect.js, không ở đây. Đồng
  // trống (3) cố tình để trống — không đặt gì.
  const gapGroup = new THREE.Group();
  scene.add(gapGroup);
  GAP_PLACEMENTS.forEach((c) => addTo(gapGroup, c, state.colliders));

  // ---- Phase 2a: cổng finale nhìn thấy được tại (0,485) ----
  // Chỉ 2 cột doric lệch vuông góc đường ven biển ±4.5m (hướng đi
  // village→boardwalk ~(0.98,0.19)). Bản đầu có thêm palisade-gate chắn
  // ngang, nhưng soi ảnh gate thấy nó đọc thành "tường gỗ chắn đường"
  // (nhìn từ phía bắc) thay vì lối đi — mà finale là LÁI XUYÊN QUA,
  // nên cổng đặc sẽ gây cảm giác đâm xuyên tường. Cột đôi để lối đi
  // mở, vẫn là landmark nhìn thấy được; trạng thái đóng/mở là việc
  // của pha 2b (gameplay). KHÔNG collider — cổng có collider sẽ tự
  // khóa mình (xem PHYSICS-DESIGN.md).
  addTo(gapGroup, { slug: 'doric-column', x: -0.84, z: 489.42, size: 6, mode: 'height' }, null);
  addTo(gapGroup, { slug: 'doric-column', x: 0.84, z: 480.58, size: 6, mode: 'height' }, null);

  // ---- Phase 2b: cổng finale có 2 trạng thái đọc bằng mắt ----
  // Chưa đủ điều kiện: rào chắn ngang (4 đoạn picket-fence dọc theo đường
  // nối 2 cột, rotY tính từ hướng cột A→B) + đèn tắt. Đủ điều kiện: rào
  // ẩn, 2 đèn lồng bên cột sáng lên. KHÔNG collider — xe phải chạy xuyên
  // qua cổng mới trigger finale được (xem PHYSICS-DESIGN.md).
  const gateBarrier = new THREE.Group();
  // S3 FIX: rao chan cong khi DONG phai co collider — truoc day rao hien ra
  // ma di xuyen duoc (tuong nhin thay duoc ma khong chan). 4 doan, moi doan
  // r=0.8 (khop rao farm): cach nhau 2.25m < 2×(0.8+0.45) nen nguoi di bo
  // khong lot khe, xe (2.2) cang khong. Collider duoc THEM/GO khoi mang
  // chung theo trang thai cong (khong de r=0 tai cho: r=0 van chan trong
  // 0.45m + keo camera ve 3m — xem ghi chu carCollider o main.js).
  const gateBarrierColliders = [];
  {
    const ax = -0.84, az = 489.42, bx = 0.84, bz = 480.58;
    // Model rào dài trên X; xoay θ để trục X trùng hướng cột A→B:
    // (cos θ, -sin θ) = (0.187, -0.982) → θ = atan2(0.982, 0.187) ≈ 1.38.
    const theta = Math.atan2(0.982, 0.187);
    for (const t of [0.12, 0.37, 0.62, 0.87]) {
      const gx = ax + (bx - ax) * t, gz = az + (bz - az) * t;
      const g = place(masters['picket-fence'], { slug: 'picket-fence', x: gx, z: gz, rotY: theta, size: 1.18, mode: 'height' });
      if (g) gateBarrier.add(g);
      gateBarrierColliders.push({ x: gx, z: gz, r: 0.8 });
    }
    // STAGE-2 m3: rào cũ chỉ dài ~9m nên đi bộ vòng qua đầu rào dọc
    // bãi biển là tới biển (x=-5/+5 đi thẳng tới z=489.5). Thêm 2 cánh
    // rào nối dài từ 2 đầu rào ra hai bên, tới sát mép nước phía tây
    // và ngang đường ven biển phía đông — đi vòng qua đầu rào cũ thì
    // gặp cánh rào. Cánh dùng chung mảng collider + group với rào nên
    // setOpen() mở cổng là gỡ cả cánh (không khóa đường khi cổng mở).
    // KHÔNG chặn đường bãi biển hợp lệ: cánh tây dừng ở x=-14 và cánh
    // đông dừng ở x=+14 — đi bộ tới biển ở |x|>14 vẫn thông, đi dọc
    // bãi ở z≤480 (phía bắc cánh đông) vẫn thông, chỉ hành lang qua
    // cổng (vốn là đường finale) là bịt khi cổng đóng.
    const wing = (fx, fz, tx, tz) => {
      const len = Math.hypot(tx - fx, tz - fz);
      const th = Math.atan2(-(tz - fz), tx - fx);
      const pts = [];
      // Bắt đầu ngay tại cột (d=0) — bắt đầu ở 2.25m sẽ để khe hở
      // 2.54–2.59m giữa cọc rào cuối và cọc cánh đầu, vừa đủ lọt
      // người (ngưỡng lọt là 2×1.25m). Bước 2.25m < 2.5m nên dọc cánh
      // không có khe nào lọt được; thêm cọc đầu mút để bịt đầu cánh.
      for (let d = 0; d < len; d += 2.25) pts.push(d);
      if (len - pts[pts.length - 1] > 0.01) pts.push(len);
      for (const d of pts) {
        const gx = fx + (tx - fx) * (d / len), gz = fz + (tz - fz) * (d / len);
        const g = place(masters['picket-fence'], { slug: 'picket-fence', x: gx, z: gz, rotY: th, size: 1.18, mode: 'height' });
        if (g) gateBarrier.add(g);
        gateBarrierColliders.push({ x: gx, z: gz, r: 0.8 });
      }
    };
    wing(ax, az, -14, 487.6); // cánh tây: từ cột A ra mép nước
    wing(bx, bz, 14, 482.4); // cánh đông: từ cột B ngang đường ven biển
  }
  gapGroup.add(gateBarrier);
  // Cong mac dinh DONG (ra visible) nen collider co mat ngay tu dau; tick
  // dau tien cua main se goi setOpen neu cong thuc su mo (gateOpenPrev=null).
  state.colliders.push(...gateBarrierColliders);
  let gateCollidersActive = true;
  const gateLights = [];
  for (const [lx, lz] of [[-1.7, 489.0], [1.7, 481.0]]) {
    addTo(gapGroup, { slug: 'harvest-lantern', x: lx, z: lz, size: 1.1, mode: 'height' }, null);
    const l = new THREE.PointLight(0xffb45c, 0, 13, 1.8);
    l.position.set(lx, 1.6, lz);
    scene.add(l);
    gateLights.push(l);
  }
  state.gateVisual = {
    setOpen(open) {
      gateBarrier.visible = !open;
      // S3 (tiep): collider bat/tat cung visible — dong thi chan, mo thi
      // di/xe qua duoc de trigger finale. Idempotent theo co rieng (setOpen
      // chi goi khi trang thai doi, nhung phong thu khi goi lap).
      const wantActive = !open;
      if (wantActive !== gateCollidersActive) {
        gateCollidersActive = wantActive;
        if (wantActive) state.colliders.push(...gateBarrierColliders);
        else for (const c of gateBarrierColliders) {
          const i = state.colliders.indexOf(c);
          if (i >= 0) state.colliders.splice(i, 1);
        }
      }
      for (const l of gateLights) l.intensity = open ? 14 : 0;
    },
  };

  // ---- Phase 2b: hồ chặn xe (và cả người đi bộ — đi vòng 12m là hợp lý) ----
  // Model hồ footprint 14m tại (68,45): collider r=6 giữ xe khỏi chạy chìm
  // dưới mặt nước. Nút tài nguyên quanh hồ vẫn nhặt được (tầm nhặt 2.2m
  // đo từ tâm nút, nút đặt ngoài vành hồ).
  state.colliders.push({ x: 68, z: 45, r: 6.0 });

  // ---- V2 beauty: vong lau say quanh bo ho (68,45 — dời theo hồ 2a) ----
  // Vi tri da check bang tinh toan: vong r=8.4-9.4 quanh tam ho, TRÁNH
  // sector cau phia tay (goc ~180 do, cau o 61.5,45) va sector ben tau
  // phia nam (goc ~90 do, dock o 68,54.8 cach tam 9.8m). Khoang cach
  // cum gan nhat toi cau >6m, toi dock >4.5m, toi dong lua (44,62) >12m.
  // Khong collider — lau say mem, nguoi choi di xuyen duoc nhu co cao.
  {
    const reedAngles = [0, 28, 48, 122, 148, 212, 238, 262, 288, 315, 340];
    reedAngles.forEach((deg, i) => {
      const a = deg * Math.PI / 180;
      const r = 8.4 + ((i * 37) % 10) / 10; // 8.4..9.3 bien thien tu nhien
      addTo(farm, {
        slug: 'cattail-reed-clump',
        x: +(68 + Math.cos(a) * r).toFixed(1),
        z: +(45 + Math.sin(a) * r).toFixed(1),
        rotY: deg * 0.7, size: 1.25 + ((i * 13) % 5) * 0.12, mode: 'height',
      }, null);
    });
    // 3 dam co lau dang tile o mep nuoc (dong / bac / tay-bac)
    for (const deg of [18, 244, 322]) {
      const a = deg * Math.PI / 180;
      addTo(farm, {
        slug: 'reed-marsh-tile',
        x: +(68 + Math.cos(a) * 9.6).toFixed(1),
        z: +(45 + Math.sin(a) * 9.6).toFixed(1),
        rotY: deg, size: 3.2, mode: 'footprint', y: 0.02,
      }, null);
    }
    console.log('[beauty-v2] reeds quanh ho: 11 cum cattail + 3 tile marsh');
  }

  // ---- Beauty pass: cỏ + sỏi theo CỤM bằng InstancedMesh ----
  // Bản cũ rải 150 clone túm cỏ đều khắp ô đất (đều như rắc muối, 150 draw
  // call). Bản mới: ~520 túm cỏ gom thành từng mảng (dưới gốc cây, ven lối
  // mòn, quanh bờ hồ, bìa rừng) với cỡ 0.35–0.95m biến thiên, dựng bằng
  // InstancedMesh theo từng sub-mesh của model — vài draw call cho tất cả.
  const scatterInstanced = (master, list, mode) => {
    if (!master || !list.length) return null;
    const template = place(master, { slug: 'scatter-template', x: 0, z: 0, rotY: 0, size: 1, mode });
    if (!template) return null;
    template.updateMatrixWorld(true);
    const group = new THREE.Group();
    const q = new THREE.Quaternion(), sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), tmp = new THREE.Matrix4();
    template.traverse((o) => {
      if (!o.isMesh) return;
      const inst = new THREE.InstancedMesh(o.geometry, o.material, list.length);
      list.forEach((it, i) => {
        q.setFromAxisAngle(up, it.rotY || 0);
        pos.set(it.x, 0, it.z);
        sc.setScalar(it.size);
        tmp.compose(pos, q, sc).multiply(o.matrixWorld);
        inst.setMatrixAt(i, tmp);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = false;
      inst.receiveShadow = true;
      group.add(inst);
    });
    return group;
  };
  let seed = 1234567;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const tuftList = [];
  const patch = (cx, cz, r, n, sMin = 0.35, sMax = 0.9) => {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * r;
      tuftList.push({ x: cx + Math.cos(a) * rr, z: cz + Math.sin(a) * rr, rotY: rnd() * Math.PI * 2, size: sMin + rnd() * (sMax - sMin) });
    }
  };
  patch(-30, -26, 6, 34); patch(30, -30, 6, 30);            // dưới các cụm cây trong vòng đường
  patch(-40, -50, 7, 34); patch(0, -52, 7, 34); patch(40, -50, 7, 30); // bìa rừng phía bắc
  patch(-14, 5.2, 3, 14); patch(-28, 12, 3, 14); patch(-42, 6, 3, 14); // ven lối mòn spawn→chuồng
  patch(6, 16, 5, 22); patch(-8, 21, 4, 16); patch(12, 6, 3.5, 16); // quanh điểm spawn
  patch(8, 58, 6, 22); patch(24, 60, 5, 16);                // vườn táo phía nam
  patch(-54, 4, 4, 14); patch(-48, 14, 4, 14);              // sân gara
  patch(-56, -20, 4, 14); patch(56, -16, 4, 14);            // ven đường tây/đông
  patch(-16, -2, 6, 20); patch(18, 8, 6, 20); patch(24, -14, 5, 16);   // đồng cỏ giữa vòng đường
  patch(62, 6, 6, 18);                                       // bãi phế liệu phía đông
  for (let i = 0; i < 40; i++) {                             // vòng quanh bờ cát hồ
    const a = (i / 40) * Math.PI * 2 + rnd() * 0.12, rr = 10.1 + rnd() * 1.7;
    tuftList.push({ x: 68 + Math.cos(a) * rr, z: 45 + Math.sin(a) * rr, rotY: rnd() * Math.PI * 2, size: 0.35 + rnd() * 0.5 });
  }
  const tuftGroup = scatterInstanced(masters['grass-tuft'], tuftList, 'height');
  if (tuftGroup) { farm.add(tuftGroup); console.log(`[beauty] grass tuft instanced: ${tuftList.length}`); }

  // Sỏi nhỏ găm theo mép underlay + lối mòn — phá cạnh thẳng của dải đất,
  // đường đọc như đường quê thật thay vì dải màu in lên cỏ.
  const pebbleList = [];
  const pebble = (x, z) => pebbleList.push({ x, z, rotY: rnd() * Math.PI * 2, size: 0.28 + rnd() * 0.3 });
  for (let x = -44; x <= 44; x += 5.3) { pebble(x + rnd() * 2 - 1, -45.7 + rnd()); pebble(x + rnd() * 2 - 1, 45.7 - rnd()); }
  for (let z = -34; z <= 34; z += 5.7) { pebble(-53.7 + rnd(), z + rnd() * 2 - 1); pebble(53.7 - rnd(), z + rnd() * 2 - 1); }
  for (let x = -50; x <= -4; x += 6.1) { pebble(x, 6.1 + rnd() * 0.6); pebble(x, 11.3 - rnd() * 0.6); }
  const pebbleGroup = scatterInstanced(masters['boulder'], pebbleList, 'footprint');
  if (pebbleGroup) { farm.add(pebbleGroup); console.log(`[beauty] pebbles instanced: ${pebbleList.length}`); }

  // BEAUTY V13 (farm pack REPORT §5.2): 8 cụm instanced qua scatterInstanced
  // cục bộ (seed riêng để vị trí ổn định, không phụ thuộc rnd farm phía
  // trên). grass-tuft mode 'height'; wheat/reeds mode 'footprint'; count
  // = density của pack (50/45/30/100/60/26/20/14 = 345).
  {
    let bseed = 987654321;
    const brnd = () => { bseed = (bseed * 16807) % 2147483647; return bseed / 2147483647; };
    const bpatch = (slug, cx, cz, r, n, sMin, sMax, mode) => {
      const list = [];
      for (let i = 0; i < n; i++) {
        const a = brnd() * Math.PI * 2, rr = Math.sqrt(brnd()) * r;
        list.push({ x: cx + Math.cos(a) * rr, z: cz + Math.sin(a) * rr, rotY: brnd() * Math.PI * 2, size: sMin + brnd() * (sMax - sMin) });
      }
      const g = scatterInstanced(masters[slug], list, mode);
      if (g) farm.add(g);
      return list.length;
    };
    let btotal = 0;
    btotal += bpatch('grass-tuft', -28, -28, 6, 50, 0.35, 0.9, 'height');
    btotal += bpatch('grass-tuft', 18, -28, 6, 45, 0.35, 0.9, 'height');
    btotal += bpatch('grass-tuft', -24, -20, 5, 30, 0.35, 0.9, 'height');
    btotal += bpatch('wheat-cluster', 13, -93, 7, 100, 0.9, 1.3, 'footprint');
    btotal += bpatch('wheat-cluster', 34, -94, 5, 60, 0.9, 1.3, 'footprint');
    btotal += bpatch('cattail-reed-clump', 58, 40, 4, 26, 0.8, 1.2, 'footprint');
    btotal += bpatch('papyrus-reed', 74, 36, 3.5, 20, 0.8, 1.2, 'footprint');
    btotal += bpatch('cattail-reed-clump', 62, 54, 2.5, 14, 0.8, 1.2, 'footprint');
    console.log(`[beauty-v13] farm clusters instanced: ${btotal}`);
  }

  for (const def of ANIMAL_DEFS) {
    const g = place(masters[def.slug], def);
    if (!g) continue;
    farm.add(g);
    state.animals.push({
      group: g, home: new THREE.Vector3(def.x, 0, def.z), wander: def.wander, speed: def.speed,
      target: new THREE.Vector3(def.x, 0, def.z), wait: Math.random() * 3, phase: Math.random() * 10,
    });
  }

  const mkLight = (x, y, z, color, dist) => {
    const l = new THREE.PointLight(color, 0, dist, 1.8);
    l.position.set(x, y, z);
    scene.add(l);
    return l;
  };
  state.lanternLights.push(mkLight(-60, 1.7, -6, 0xffb45c, 11));
  state.lanternLights.push(mkLight(43.2, 1.2, 63.5, 0xffa64d, 9));
  // BEAUTY V13 — đèn lồng ramp theo lampGlow trong state.update (không
  // thêm code update mới; đèn là global như đèn farm, tầm sáng giới hạn
  // bởi dist nên khu xa không bị ảnh hưởng thấy được):
  //  - arctic REPORT §5 P2 (bắt buộc, tọa độ/y/màu/dist đúng spec):
  //    camp ấm (-424,1.5,-462,12), terrace lạnh (-335,1.5,-478,10).
  //    Aurora dome KHÔNG exempt khỏi sky filter (REPORT §5 P1 DROPPED).
  //  - boardwalk REPORT §4.5 (tùy chọn, pattern khớp sạch nên làm):
  //    4 vị trí harvest-lantern của pack, y 1.5, dist 10.
  //  - city REPORT §5.3 (6 đèn 0xffb45c dist 14) ĐÃ nối theo FIX-1
  //    (review APPROVE-WITH-FIXES), cùng mảng lanternLights, ramp lampGlow sẵn có.
  state.lanternLights.push(mkLight(-424, 1.5, -462, 0xffb45c, 12));
  state.lanternLights.push(mkLight(-335, 1.5, -478, 0x9fd8ff, 10));
  state.lanternLights.push(mkLight(70, 1.5, 455.5, 0xffb45c, 10));
  state.lanternLights.push(mkLight(130, 1.5, 455.5, 0xffb45c, 10));
  state.lanternLights.push(mkLight(190, 1.5, 455.5, 0xffb45c, 10));
  state.lanternLights.push(mkLight(250, 1.5, 455.5, 0xffb45c, 10));
  state.lanternLights.push(mkLight(490, 2.5, 112, 0xffb45c, 14));
  state.lanternLights.push(mkLight(488, 2.5, 68, 0xffb45c, 14));
  state.lanternLights.push(mkLight(518, 2.5, 0, 0xffb45c, 14));
  state.lanternLights.push(mkLight(518, 2.5, 60, 0xffb45c, 14));
  state.lanternLights.push(mkLight(460, 2.5, 90, 0xffb45c, 14));
  state.lanternLights.push(mkLight(482, 2.5, 105, 0xffb45c, 14));
  state.campfireLight = mkLight(44, 0.9, 62, 0xff7a2a, 13);

  const emberGeo = new THREE.BufferGeometry();
  const emberPos = new Float32Array(60 * 3);
  for (let i = 0; i < 60; i++) {
    emberPos[i * 3] = 44 + (Math.random() - 0.5) * 1.6;
    emberPos[i * 3 + 1] = Math.random() * 2.4;
    emberPos[i * 3 + 2] = 62 + (Math.random() - 0.5) * 1.6;
  }
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  state.emberPoints = new THREE.Points(emberGeo, new THREE.PointsMaterial({
    color: 0xffb347, size: 0.09, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  scene.add(state.emberPoints);

  // BEAUTY B7.1 (tùy chọn): đom đóm đêm — 1 draw call, chỉ farm/forest,
  // chỉ khi nightness > 0,3. Bay lượn nhẹ quanh vị trí cố định (cập nhật
  // trong state.update). Không gameplay, không collider.
  // STAGE-2 V-8: 100 điểm trên 2×π×80²m² ≈ 1 điểm/400m² nên ảnh tĩnh
  // chỉ thấy vài chấm mờ. Tăng lên 180 điểm (1/223m²) + điểm to hơn
  // (0.35→0.5) + opacity trần 1.0 — vẫn khiêm tốn, không thành bão sáng.
  // Cảm giác chuyển động vẫn là phán xét trên máy Tony, không làm quá.
  const FIREFLY_N = 180;
  const fireflyBase = new Float32Array(FIREFLY_N * 3);
  const fireflyPhase = new Float32Array(FIREFLY_N);
  {
    let seed = 31337;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < FIREFLY_N; i++) {
      const inForest = i % 2 === 1;
      const cx = inForest ? -440 : 0, cz = inForest ? -200 : 0;
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 80;
      fireflyBase[i * 3] = cx + Math.cos(a) * rr;
      fireflyBase[i * 3 + 1] = 0.8 + rnd() * 1.4;
      fireflyBase[i * 3 + 2] = cz + Math.sin(a) * rr;
      fireflyPhase[i] = rnd() * Math.PI * 2;
    }
  }
  const fireflyGeo = new THREE.BufferGeometry();
  fireflyGeo.setAttribute('position', new THREE.BufferAttribute(fireflyBase.slice(), 3));
  state.fireflyPoints = new THREE.Points(fireflyGeo, new THREE.PointsMaterial({
    color: 0xd8ff9a, size: 0.5, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  state.fireflyPoints.visible = false;
  scene.add(state.fireflyPoints);

  // ---- VISUAL V5: mây trôi toàn cảnh (giữ nguyên mây GLB theo khu) ----
  // 10 sprite mềm vẽ bằng canvas, trôi chậm ngang bản đồ, quấn vòng ở
  // biên. Opacity/màu theo ngày/đêm (cập nhật trong state.update).
  const cloudTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    let seed = 777;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 7; i++) {
      const x = 50 + rnd() * 156, y = 90 + rnd() * 60, r = 35 + rnd() * 55;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.85)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // STAGE-2 V-7: shading mặt dưới cho sprite mây — phủ gradient xám
    // xanh ở nửa dưới texture, CHỈ trên pixel đã vẽ (source-atop) để
    // không tạo viền chữ nhật mới. Nhìn từ dưới lên, mây có mặt sáng
    // trên / mặt tối dưới thay vì một mảng trắng phẳng.
    {
      const grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, 'rgba(110,130,170,0)');
      grad.addColorStop(0.55, 'rgba(110,130,170,0)');
      grad.addColorStop(1, 'rgba(110,130,170,0.35)');
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
      g.globalCompositeOperation = 'source-over';
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  })();
  const clouds = [];
  {
    let seed = 4242;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(mat);
      sp.scale.set(60 + rnd() * 90, 20 + rnd() * 25, 1);
      sp.position.set(-600 + rnd() * 1200, 120 + rnd() * 60, -600 + rnd() * 1200);
      scene.add(sp);
      // STAGE-2 V-7: mỗi sprite lệch sáng riêng (0.92–1.00) để 10 đám
      // mây không đọc thành 10 bản sao cùng một màu.
      clouds.push({ sp, vx: 1 + rnd() * 1, shade: 0.92 + rnd() * 0.08 });
    }
  }
  state.clouds = clouds;

  // ---- VISUAL V3 (tiếp): đồ trang trí phá đường thẳng ven bờ ----
  // Đá + lau sậy dọc mép cát (ôm đúng mép nam lượn của dải cát), đụn
  // tuyết dọc mép tuyết. Bỏ qua chỗ gần đường (distToRoad < 8) và cổng
  // finale (cách (0,485) < 10m) để không che đường/cổng. Không collider.
  function buildCoastDecor() {
    const decor = [];
    let seed = 999;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const nearRoadOrGate = (x, z) =>
      distToRoad(x, z) < 8 || Math.hypot(x - 0, z - 485) < 10;
    for (let x = -600; x <= 600; x += 50) {
      const jx = x + (rnd() - 0.5) * 24;
      const edge = 490 + edgeWave(jx, 4.7);
      if (rnd() > 0.4 && !nearRoadOrGate(jx, edge - 3)) {
        decor.push({ slug: 'boulder', x: jx, z: edge - 3 - rnd() * 4, size: 1 + rnd() * 1.2, mode: 'footprint' });
      }
      if (rnd() > 0.5 && !nearRoadOrGate(jx + 12, edge - 2)) {
        decor.push({ slug: 'cattail-reed-clump', x: jx + 12, z: edge - 2 - rnd() * 3, size: 1.2 + rnd() * 0.6, mode: 'height' });
      }
    }
    for (let x = -600; x <= 600; x += 70) {
      const jx = x + (rnd() - 0.5) * 30;
      const edge = -450 + edgeWave(jx, 2.9);
      if (!nearRoadOrGate(jx, edge + 4)) {
        decor.push({ slug: 'arctic-snow-drift', x: jx, z: edge + 4 + rnd() * 5, size: 2 + rnd() * 2, mode: 'footprint' });
      }
    }
    return decor;
  }
  const coastDecor = buildCoastDecor();
  // Đặt decor ven bờ (boulder + lau sậy đã nạp qua slugsNeeded; chỉ thêm
  // arctic-snow-drift nếu chưa có). Không collider — đá/lau/đụn tuyết mềm.
  if (!masters['arctic-snow-drift']) masters['arctic-snow-drift'] = await loadMaster(loader, 'arctic-snow-drift');
  for (const cfg of coastDecor) {
    const g = place(masters[cfg.slug], cfg);
    if (g) scene.add(g);
  }
  console.log(`[visual-v3] decor ven bo: ${coastDecor.length} vat`);

  // ---- Streaming các khu ----
  const LOAD_IN = 190, UNLOAD_OUT = 300;
  async function loadDistrict(id) {
    const D = state.districts[id];
    if (!D || D.status === 'loading' || D.status === 'loaded') return;
    D.status = 'loading';
    if (!D.group) {
      D.group = new THREE.Group();
      D.colliderList = [];
      // VISUAL V6: nhà village dùng bản bevel (vuốt cạnh) thay model gốc.
      // Không đổi zones.json — remap trong code, đảo ngược được. Các nhà
      // đã nặng/detai sẵn (home-front-stepfree-01 41k tris, boarded-store
      // 35k), nhà vòm/mô đất (quonset/turf), phế tích và hàng rào KHÔNG
      // remap; 3 nhà góc tách đỉnh (two-story/bungalow/ranch) bevel không
      // ăn (góc không nối) nên giữ nguyên — xem VISUAL-REPORT.
      const MODEL_REMAP = {
        'home-cottage-01': 'home-cottage-01-sm',
        'home-thatched-house-01': 'home-thatched-house-01-sm',
        'general-store': 'general-store-sm',
        'bld-general-store-01': 'bld-general-store-01-sm',
        'bait-shack': 'bait-shack-sm',
        'stabbur-storehouse': 'stabbur-storehouse-sm',
        'smithy-forge': 'smithy-forge-sm',
      };
      // BEAUTY V13: slug của scatter cũng phải nạp cùng khu (để unload
      // dispose đúng — scatter slug độc quyền của khu sẽ evict như item).
      const scatterSpecs = DISTRICT_SCATTER[id] || [];
      const slugs = [...new Set([...D.items.flatMap((i) => [i.slug, MODEL_REMAP[i.slug]].filter(Boolean)),
        ...scatterSpecs.map((s) => s.slug)])];
      D.slugs = slugs; // STAGE-1 MAJOR-3: để unload biết khu này dùng slug nào
      D.cloudMats = []; // STAGE-1 V-1: vật liệu mây GLB của khu (dim theo đêm)
      D.lampMats = []; // BEAUTY V13: vật liệu đèn paris (emissive theo đêm, xem dưới)
      await loadMasters(loader, slugs, state.masters); // STAGE-2 perf MINOR-3: đợt 12
      for (const it of D.items) {
        // BEAUTY PASS — bầu trời là việc của gradient + fog toàn cảnh, KHÔNG
        // phải của model: mọi vật layer 'sky' mà không phải cụm mây thật
        // (dome trời, backdrop 'sky-*', vòm cực quang…) bị BỎ HẲN khỏi
        // district. Bản cũ: autumn-day-dome lơ lửng như đĩa bay thủy tinh
        // chứa mây ngay trên chuồng đỏ (audit R10). Cụm mây giữ lại nhưng
        // thu nhỏ ≤26m và nâng đáy lên ≥55m để đọc thành mây xa.
        if (it.layer === 'sky' && !it.slug.includes('cloud')) continue;
        // VISUAL V2: vật nền layer 'flat' không dựng GLB vuông nữa — blob
        // hữu cơ (xem makeTerrainBlob). Flat vốn collider 0 nên không đụng
        // gameplay; không che đường (blob y=-0.02 thấp hơn dải đường -0.01).
        if (it.layer === 'flat') {
          const blob = makeTerrainBlob(it, D.meta.ground);
          D.group.add(blob);
          continue;
        }
        // VISUAL V6: dùng model bevel nếu có remap (collider tính theo
        // slug mới — đã kiểm: cùng kết quả với slug cũ cho 7 nhà này).
        const src = MODEL_REMAP[it.slug] ? { ...it, slug: MODEL_REMAP[it.slug] } : it;
        // Tile đường ở mọi khu đều là slab dày — chôn slab, mặt đường về y≈0.04
        let cfg = (src.slug.startsWith('road-') || src.slug === 'farm-lane') ? { ...src, topY: 0.40 } : src;
        // Tile nền cỡ lớn của district (ballast, lawn, flagstone…) cũng là
        // slab đặc ~1.5m như tile đường — hạ mặt trên về sát đất.
        if (src.layer !== 'sky' && cfg.topY === undefined && src.slug.includes('tile') && src.size >= 10) {
          cfg = { ...src, topY: 0.06 };
        }
        if (src.layer === 'sky') cfg = { ...cfg, size: Math.min(cfg.size || 26, 26) };
        const g = place(state.masters[src.slug], cfg);
        if (!g) continue;
        if (it.layer === 'sky') {
          g.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
          // VISUAL FIX S2: cụm mây GLB nhìn từ dưới lên đen thui vì vật liệu
          // MeshStandardMaterial chỉ được chiếu sáng từ trên. Chỉ áp cho
          // vật layer 'sky' (slug chứa 'cloud' đã lọc ở trên) — các prop
          // mặt đất tên 'cloud' (cloud-set-soft-01, wheel-spark-cloud,
          // swamp-mist-cloud) không đi qua nhánh này nên không bị đụng.
          // Thay bằng vật liệu unlit xám nhạt, giữ vertexColors để còn
          // biến thiên sắc độ; vật liệu mới tạo riêng từng mesh nên không
          // chạm master cache dùng chung (place() clone chia sẻ material).
          if (it.slug.includes('cloud')) {
            g.traverse((o) => {
              if (o.isMesh) {
                o.material = new THREE.MeshBasicMaterial({ color: 0xf2f5f6, vertexColors: !!o.geometry.attributes.color });
                // STAGE-2 V-7: mỗi cụm mây lệch sáng riêng một chút
                // (0.90–1.00, theo thứ tự tạo) để mây không đọc thành
                // một màu phẳng duy nhất; state.update nhân thêm hệ số
                // này (và hệ số đêm riêng cho khu ngoài farm, xem V-1).
                o.material.userData.shade = 0.90 + (D.cloudMats.length % 5) * 0.025;
                D.cloudMats.push(o.material); // STAGE-1 V-1: dim theo đêm ở state.update
              }
            });
          }
          g.updateMatrixWorld(true);
          const bb = new THREE.Box3().setFromObject(g);
          if (bb.min.y < 55) g.position.y += 55 - bb.min.y;
        }
        D.group.add(g);
        // BEAUTY V13 (paris REPORT §6.3): đèn đường paris phát sáng ban đêm
        // theo pattern D.cloudMats — clone vật liệu riêng từng mesh (GLB
        // này không có texture nên clone an toàn khi unload dispose),
        // emissive 0xffb45c, intensity chạy theo nightness trong update
        // (ngày/hoàng hôn = 0 = tắt). Chỉ paris: đèn grocery dùng chung
        // master nhưng không clone nên không bị lây sáng.
        if (id === 'paris' && src.slug === 'deco-street-lamp') {
          g.traverse((o) => {
            if (!o.isMesh) return;
            o.material = o.material.clone();
            o.material.emissive = new THREE.Color(0xffb45c);
            o.material.emissiveIntensity = 0;
            D.lampMats.push(o.material);
          });
        }
        // BEAUTY V13: item `collider` (pack) là SÀN trên colliderFor, không
        // bao giờ giảm (pack ghi thấp hơn code thì code thắng: vd
        // fire-brazier pack 0.6 → code 0.7; pack ghi cao hơn thì pack
        // thắng: campfire 1.0, log-pile 1.0, mossy/sandstone-boulder 0.8
        // — 2 slug sau về 0 qua colliderFor do 'moss'/'sand' trong
        // NO_COLLIDE). Item cũ không có field này nên hành vi cũ giữ nguyên.
        const cr = Math.max(colliderFor(src), typeof src.collider === 'number' ? src.collider : 0);
        if (cr > 0) {
          // STAGE-1 M4: nhà khu dùng OBB từ GLB master thay vòng tròn
          // size*0.38 (size 13: vòng 4.94, góc footprint tới ~9.19m — lẹm
          // 3.45m). OBB tính từ master của slug ĐÃ REMAP (cùng model hiển
          // thị). Nhà farm KHÔNG qua đây (collider tay trong PLACEMENTS).
          const rect = colliderRectFor(src, state.masters[src.slug]);
          if (rect) {
            D.colliderList.push({ x: it.x, z: it.z, r: Math.hypot(rect.hx, rect.hz), hx: rect.hx, hz: rect.hz, rotY: rect.rotY, district: id, hard: colliderHard(src) });
          } else {
            D.colliderList.push({ x: it.x, z: it.z, r: cr, district: id, hard: colliderHard(src) });
          }
        }
      }
      // BEAUTY V13: collider bổ sung (boardwalk: chỉ tháp — cọ đã 0.7).
      for (const c of DISTRICT_EXTRA_COLLIDERS[id] || []) {
        D.colliderList.push({ x: c.x, z: c.z, r: c.r, district: id, hard: false });
      }
      // BEAUTY V13: scatter instanced theo khu (collider 0, cùng vòng đời
      // D.group). Filter: forest = distToRoad ≥ minRoadDist; grocery =
      // spoke/treasure/item-clearance theo REPORT §4; còn lại = không lọc.
      for (const spec of scatterSpecs) {
        let filter = null;
        if (spec.minRoadDist) filter = (x, z) => distToRoad(x, z) >= spec.minRoadDist;
        if (spec.filter === 'grocery') {
          filter = (x, z) => {
            if (segDist(x, z, 0, 0, 180, 190) < 5) return false;
            if (Math.hypot(x - 142.1, z - 167.5) < 3) return false;
            for (const it of D.items) {
              const need = it.mode === 'height' ? 0.8 : (it.size || 0) / 2 + 0.3;
              if (Math.hypot(x - (it.x || 0), z - (it.z || 0)) < need) return false;
            }
            return true;
          };
        }
        const list = spec.shape === 'list' ? spec.list : seededScatter(spec, filter);
        const sg = scatterGroup(state.masters[spec.slug], list, spec.mode);
        if (sg) {
          D.group.add(sg);
          console.log(`[beauty-v13] scatter ${id} ${spec.slug}: ${list.length} instance`);
        }
      }
      console.log(`[stream] Đã dựng khu ${id} (${D.items.length} model)`);
    }
    if (D.status === 'loading') {
      scene.add(D.group);
      state.colliders.push(...D.colliderList);
      D.status = 'loaded';
    }
  }
  function unloadDistrict(id) {
    const D = state.districts[id];
    if (!D || D.status !== 'loaded') return;
    scene.remove(D.group);
    D.status = 'idle';
    for (let i = state.colliders.length - 1; i >= 0; i--) {
      if (state.colliders[i].district === id) state.colliders.splice(i, 1);
    }
    // STAGE-1 MAJOR-3: gỡ khu trước đây chỉ scene.remove — clone trong
    // group chia sẻ geometry/material với master đã parse nên GPU buffer
    // sống mãi qua cache (tour 13 khu -> ~1GB heap). Nay:
    //  1. Slug còn dùng bởi farm/khu đang nạp/khu đang mở thì GIỮ (pin +
    //     stillUsed) — farm dùng chung slug (boulder...) không được đụng.
    //  2. Asset riêng của group (blob nền, vật liệu mây GLB) mà không thuộc
    //     master còn giữ thì dispose tại chỗ.
    //  3. Master độc quyền của khu này thì dispose + xóa khỏi cache và
    //     state.masters. Vào lại khu: loadDistrict dựng lại group từ đầu
    //     (D.group = null) và parse lại GLB (HTTP cache lo phần tải).
    const stillUsed = new Set();
    for (const [oid, OD] of Object.entries(state.districts)) {
      if (oid !== id && (OD.status === 'loaded' || OD.status === 'loading') && OD.slugs) {
        for (const s of OD.slugs) stillUsed.add(s);
      }
    }
    const keptAssets = new Set();
    const keepSlugAssets = (s) => {
      const e = cache.get(s);
      if (!e || !e.scene) return;
      e.scene.traverse((o) => {
        if (!o.isMesh) return;
        if (o.geometry) keptAssets.add(o.geometry);
        const list = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of list) if (m) keptAssets.add(m);
      });
    };
    for (const s of state.pinnedSlugs) keepSlugAssets(s);
    for (const s of stillUsed) keepSlugAssets(s);
    D.group.traverse((o) => {
      if (!o.isMesh) return;
      // BEAUTY V13: InstancedMesh scatter — dispose riêng buffer instance
      // (không đụng geometry/material chia sẻ với master, 2 dòng dưới lo).
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !keptAssets.has(o.geometry)) o.geometry.dispose();
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) {
        if (!m || keptAssets.has(m)) continue;
        for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
        m.dispose();
      }
    });
    if (D.slugs) {
      for (const s of D.slugs) {
        if (state.pinnedSlugs.has(s) || stillUsed.has(s)) continue;
        disposeMaster(s);
        delete state.masters[s];
      }
    }
    D.group = null; D.colliderList = []; D.cloudMats = []; D.lampMats = [];
    console.log(`[stream] Đã gỡ khu ${id} khỏi scene + giải phóng master độc quyền`);
  }
  state.districtNameAt = (x, z) => {
    if (!zones) return null;
    let best = null, bestD = 1e9;
    for (const d of Object.values(zones.districts)) {
      const dist = Math.hypot(x - d.center[0], z - d.center[1]);
      if (dist < d.radius && dist < bestD) { bestD = dist; best = d.name; }
    }
    return best;
  };

  let streamTimer = 0;
  const _cloudWhite = new THREE.Color(0xffffff);
  const _cloudDusk = new THREE.Color(0xffc890);
  const _cloudCol = new THREE.Color();
  const _cloudCol2 = new THREE.Color();
  state.update = (dt, t, sunset, nightness, focus) => {
    // VISUAL V5: mây trôi + đổi màu/độ mờ theo ngày/hoàng hôn/đêm.
    const duskF = sunset * (1 - (nightness || 0));
    _cloudCol.lerpColors(_cloudWhite, _cloudDusk, duskF).multiplyScalar(1 - 0.45 * (nightness || 0));
    for (const c of clouds) {
      c.sp.position.x += c.vx * dt;
      if (c.sp.position.x > 650) c.sp.position.x = -650;
      c.sp.material.opacity = 0.85 * (1 - 0.55 * (nightness || 0));
      // STAGE-2 V-7: sprite lệch sáng riêng (xem lúc tạo clouds).
      c.sp.material.color.copy(_cloudCol).multiplyScalar(c.shade || 1);
    }
    // STAGE-1 V-1: cụm mây GLB trước đây dùng MeshBasicMaterial trắng cố
    // định nên đêm vẫn sáng trưng. Nay đổi màu theo đúng công thức sprite
    // (trắng -> hoàng hôn -> tối dần theo nightness). Chỉ dim màu, không
    // đổi opacity (mây GLB đang opaque; đổi transparent sẽ xáo trộn thứ
    // tự vẽ với địa hình bên dưới).
    // STAGE-2 V-1 tuning: sprite đêm đọc ~0.21 hiệu dụng (opacity 0.38 ×
    // màu 0.55) trong khi GLB opaque đọc trọn 0.55 — vẫn nhạt hơn hẳn.
    // Thêm hệ số đêm riêng cho GLB (×(1 − 0.5·nightness) → đêm còn ~0.28,
    // gần sprite hơn) NHƯNG trừ khu farm: kết quả farm stage-1
    // (bright-frac 0.0332) đã đạt nên giữ nguyên, chỉ chỉnh các khu còn
    // lại (city là nơi bị chê nhạt). Cộng thêm shade riêng từng cụm (V-7).
    for (const [id, D] of Object.entries(state.districts)) {
      if (D.status !== 'loaded' || !D.cloudMats) continue;
      const nightExtra = id === 'farm' ? 1 : (1 - 0.5 * (nightness || 0));
      for (const m of D.cloudMats) {
        _cloudCol2.copy(_cloudCol).multiplyScalar((m.userData.shade || 1) * nightExtra);
        m.color.copy(_cloudCol2);
      }
    }
    // BEAUTY V13: đèn paris — emissive theo nightness, ngày/hoàng hôn = 0.
    for (const [id, D] of Object.entries(state.districts)) {
      if (D.status !== 'loaded' || !D.lampMats) continue;
      for (const m of D.lampMats) m.emissiveIntensity = nightness || 0;
    }
    const glow = Math.max(sunset, nightness || 0);
    // streaming theo vị trí người chơi/xe
    streamTimer -= dt;
    if (streamTimer <= 0 && focus) {
      streamTimer = 0.6;
      for (const [id, D] of Object.entries(state.districts)) {
        const dist = Math.hypot(focus.x - D.meta.center[0], focus.z - D.meta.center[1]);
        if (dist < D.meta.radius + LOAD_IN && D.status === 'idle') loadDistrict(id);
        else if (dist > D.meta.radius + UNLOAD_OUT && D.status === 'loaded') unloadDistrict(id);
      }
    }
    for (const a of state.animals) {
      a.wait -= dt;
      const p = a.group.position;
      const to = a.target.clone().sub(p); to.y = 0;
      if (a.wait <= 0 && to.length() < 0.4) {
        const ang = Math.random() * Math.PI * 2, r = Math.random() * a.wander;
        a.target.set(
          THREE.MathUtils.clamp(a.home.x + Math.cos(ang) * r, -90, 90), 0,
          THREE.MathUtils.clamp(a.home.z + Math.sin(ang) * r, -90, 90));
        a.wait = 1.5 + Math.random() * 3.5;
      } else if (to.length() >= 0.4) {
        to.normalize();
        p.addScaledVector(to, a.speed * dt);
        const targetYaw = Math.atan2(to.x, to.z);
        let d = targetYaw - a.group.rotation.y;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        a.group.rotation.y += d * Math.min(1, dt * 4);
        a.group.position.y = Math.abs(Math.sin(t * 6 + a.phase)) * 0.03;
      }
    }
    // Đèn lồng/lửa/tàn lửa sáng cả khi đêm: dùng max(sunset, nightness)
    // (trước đây main đã gộp sẵn; nay update nhận 2 tham số riêng).
    const lampGlow = glow * (0.9 + Math.sin(t * 9) * 0.08);
    for (const l of state.lanternLights) l.intensity = lampGlow * 14;
    if (state.campfireLight) state.campfireLight.intensity = glow * (16 + Math.sin(t * 11) * 3 + Math.sin(t * 23) * 2);
    if (state.emberPoints) {
      state.emberPoints.material.opacity = glow * 0.9;
      if (glow > 0.05) {
        const arr = state.emberPoints.geometry.attributes.position.array;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] += dt * (0.35 + (i % 5) * 0.06);
          if (arr[i + 1] > 2.6) arr[i + 1] = 0.15;
        }
        state.emberPoints.geometry.attributes.position.needsUpdate = true;
      }
    }
    if (state.padRing) state.padRing.material.opacity = 0.4 + Math.sin(t * 2) * 0.18;
    // BEAUTY B7.1: đom đóm — chỉ đêm (nightness > 0,3), mờ dần theo đêm.
    if (state.fireflyPoints) {
      const n = nightness || 0;
      const on = n > 0.3 ? Math.min(1, (n - 0.3) / 0.7) : 0;
      state.fireflyPoints.visible = on > 0;
      state.fireflyPoints.material.opacity = on * 1.0; // STAGE-2 V-8: trần 0.9 → 1.0
      if (on > 0) {
        const arr = state.fireflyPoints.geometry.attributes.position.array;
        for (let i = 0; i < FIREFLY_N; i++) {
          const ph = fireflyPhase[i];
          arr[i * 3] = fireflyBase[i * 3] + Math.sin(t * 0.7 + ph) * 0.8;
          arr[i * 3 + 1] = fireflyBase[i * 3 + 1] + Math.sin(t * 1.1 + ph * 1.7) * 0.3;
          arr[i * 3 + 2] = fireflyBase[i * 3 + 2] + Math.cos(t * 0.5 + ph) * 0.8;
        }
        state.fireflyPoints.geometry.attributes.position.needsUpdate = true;
      }
    }
  };

  return state;
}
