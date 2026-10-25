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
    console.warn(`[model] Không nạp được "${slug}.glb" — bỏ qua model này.`, e?.message || e);
    cache.set(slug, null);
    return null;
  }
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
  { slug: 'big-red-barn', x: -64, z: 12, rotY: Math.PI / 2, size: 13, mode: 'footprint', collider: 6.4 },
  { slug: 'farmhouse', x: -63, z: 46, rotY: Math.PI / 3, size: 11, mode: 'footprint', collider: 5.4 },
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

// Phase 2b: luật collider theo LOẠI vật, thay luật mù size>=5.5 (xem
// PHYSICS-DESIGN.md §3). Trả về bán kính va chạm (m), 0 = đi xuyên.
// Thứ tự quan trọng: vật không chặn → cửa/vòm → tường nội thất →
// từng nhóm theo slug. Farm và gap giữ collider tay, không qua đây.
const NO_COLLIDE_SUBSTR = ['tile', 'road', 'street', 'sidewalk', 'deck', 'platform', 'track', 'floor', 'rug', 'carpet', 'puddle', 'pool', 'canal', 'river', 'shore', 'grass', 'tuft', 'weed', 'scatter', 'reed', 'flower', 'moss', 'ground', 'dirt', 'path', 'snow', 'sand', 'rocky'];
const HOUSE_RE = /(house|building|store|shop|tower|shed|station|barn|hut|cottage|villa|apartment|office|hotel|condo|bungalow|dwelling|forge|smithy|boathouse|depot|church|chapel|temple|shrine|school|market|library|factory|warehouse|mill|workshop|stable|tavern|bakery|castle|fort|keep|manor|lodge|garage|hall|signal-box|habitat-module|lab-module)/;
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

// Phase 2a: dải địa hình đè lên đĩa khu — y cao hơn đĩa (-0.05) nhưng thấp
// hơn dải đường (-0.01) để đường vẫn đọc được trên cát/tuyết.
function buildTerrainBands(scene) {
  const band = (w, l, x, z, y, color) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l),
      new THREE.MeshStandardMaterial({ color, roughness: 1 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    scene.add(m);
  };
  band(1300, 160, 0, 570, -0.03, 0x3a8fc0);   // biển z>=490
  band(1300, 20, 0, 480, -0.035, 0xc9b083);  // cát 470-490 (cổng finale nằm đây)
  band(1300, 200, 0, -550, -0.04, 0xeef4f8); // tuyết z<-450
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
  flat(10.8, 10.8, 68, 45, 0.30, waterMat);
}

export async function buildWorld(scene, loader) {
  const state = {
    colliders: [], animals: [], lanternLights: [], campfireLight: null,
    emberPoints: null, gateTriggered: false, districts: {}, zones: null, masters: {},
  };
  const farm = new THREE.Group();
  scene.add(farm);
  state.farmGroup = farm;

  // Nền toàn bản đồ + nền màu từng khu (zones.json) + đường lớn
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1300, 1300),
    new THREE.MeshStandardMaterial({ color: 0x61924a, roughness: 1 }));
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
      const p = new THREE.Mesh(new THREE.CircleGeometry(d.radius, 56),
        new THREE.MeshStandardMaterial({ color: d.ground, roughness: 1 }));
      p.rotation.x = -Math.PI / 2;
      p.position.set(d.center[0], -0.05, d.center[1]);
      p.receiveShadow = true;
      scene.add(p);
      state.districts[id] = { meta: d, items: d.items.filter((i) => !i.core), group: null, status: 'idle' };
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
  ]);
  const masters = {};
  await Promise.all([...slugsNeeded].map(async (slug) => { masters[slug] = await loadMaster(loader, slug); }));
  state.masters = masters;

  const addTo = (parent, cfg, colliderSink) => {
    const g = place(masters[cfg.slug], cfg);
    if (!g) return null;
    parent.add(g);
    if (cfg.collider && colliderSink) colliderSink.push({ x: cfg.x, z: cfg.z, r: cfg.collider });
    return g;
  };
  PLACEMENTS.forEach((c) => addTo(farm, c, state.colliders));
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

  // ---- Streaming các khu ----
  const LOAD_IN = 190, UNLOAD_OUT = 300;
  async function loadDistrict(id) {
    const D = state.districts[id];
    if (!D || D.status === 'loading' || D.status === 'loaded') return;
    D.status = 'loading';
    if (!D.group) {
      D.group = new THREE.Group();
      D.colliderList = [];
      const slugs = [...new Set(D.items.map((i) => i.slug))];
      await Promise.all(slugs.map(async (s) => { state.masters[s] = await loadMaster(loader, s); }));
      for (const it of D.items) {
        // BEAUTY PASS — bầu trời là việc của gradient + fog toàn cảnh, KHÔNG
        // phải của model: mọi vật layer 'sky' mà không phải cụm mây thật
        // (dome trời, backdrop 'sky-*', vòm cực quang…) bị BỎ HẲN khỏi
        // district. Bản cũ: autumn-day-dome lơ lửng như đĩa bay thủy tinh
        // chứa mây ngay trên chuồng đỏ (audit R10). Cụm mây giữ lại nhưng
        // thu nhỏ ≤26m và nâng đáy lên ≥55m để đọc thành mây xa.
        if (it.layer === 'sky' && !it.slug.includes('cloud')) continue;
        // Tile đường ở mọi khu đều là slab dày — chôn slab, mặt đường về y≈0.04
        let cfg = (it.slug.startsWith('road-') || it.slug === 'farm-lane') ? { ...it, topY: 0.40 } : it;
        // Tile nền cỡ lớn của district (ballast, lawn, flagstone…) cũng là
        // slab đặc ~1.5m như tile đường — hạ mặt trên về sát đất.
        if (it.layer !== 'sky' && cfg.topY === undefined && it.slug.includes('tile') && it.size >= 10) {
          cfg = { ...it, topY: 0.06 };
        }
        if (it.layer === 'sky') cfg = { ...cfg, size: Math.min(cfg.size || 26, 26) };
        const g = place(state.masters[it.slug], cfg);
        if (!g) continue;
        if (it.layer === 'sky') {
          g.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
          g.updateMatrixWorld(true);
          const bb = new THREE.Box3().setFromObject(g);
          if (bb.min.y < 55) g.position.y += 55 - bb.min.y;
        }
        D.group.add(g);
        const cr = colliderFor(it);
        if (cr > 0) {
          D.colliderList.push({ x: it.x, z: it.z, r: cr, district: id });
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
    D.status = 'idle';   // group + master đã parse đều được cache, quay lại là hiện ngay
    for (let i = state.colliders.length - 1; i >= 0; i--) {
      if (state.colliders[i].district === id) state.colliders.splice(i, 1);
    }
    console.log(`[stream] Đã gỡ khu ${id} khỏi scene (vẫn cache)`);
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
  state.update = (dt, t, sunset, focus) => {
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
    const glow = sunset * (0.9 + Math.sin(t * 9) * 0.08);
    for (const l of state.lanternLights) l.intensity = glow * 14;
    if (state.campfireLight) state.campfireLight.intensity = sunset * (16 + Math.sin(t * 11) * 3 + Math.sin(t * 23) * 2);
    if (state.emberPoints) {
      state.emberPoints.material.opacity = sunset * 0.9;
      if (sunset > 0.05) {
        const arr = state.emberPoints.geometry.attributes.position.array;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] += dt * (0.35 + (i % 5) * 0.06);
          if (arr[i + 1] > 2.6) arr[i + 1] = 0.15;
        }
        state.emberPoints.geometry.attributes.position.needsUpdate = true;
      }
    }
    if (state.padRing) state.padRing.material.opacity = 0.4 + Math.sin(t * 2) * 0.18;
  };

  return state;
}
