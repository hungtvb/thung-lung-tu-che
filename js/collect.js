// collect.js — Điểm thu thập vật liệu: vòng sáng nhấp nháy + model lắc nhẹ.
// Nhặt trong 2.2m bằng phím E / nút chạm. Node nhặt xong biến mất.
import * as THREE from 'three';
import { place } from './world.js';

export const RES_LABEL = { wood: 'Gỗ', scrap: 'Sắt vụn', tire: 'Lốp', apple: 'Táo' };
const RES_COLOR = { wood: 0xd9a05b, scrap: 0xcfd8dc, tire: 0x9e9e9e, apple: 0xff6b57 };

// Nguồn vật liệu trên bản đồ (đã kiểm: cách đường ≥2m, không chồng prop khác)
export const NODE_DEFS = [
  // Gỗ — bìa rừng phía bắc + gỗ trôi bên hồ
  { slug: 'log-pile', type: 'wood', amount: 3, x: -22, z: -58, size: 3, mode: 'footprint', label: 'Đống gỗ bìa rừng' },
  { slug: 'log-pile', type: 'wood', amount: 3, x: 14, z: -62, size: 3, mode: 'footprint', label: 'Đống gỗ bìa rừng' },
  { slug: 'log-pile', type: 'wood', amount: 2, x: -56, z: -18, size: 2.8, mode: 'footprint', label: 'Đống gỗ cạnh chuồng' },
  { slug: 'driftwood-snag', type: 'wood', amount: 2, x: 38, z: 58, size: 2.8, mode: 'footprint', label: 'Gỗ trôi bên hồ' },
  { slug: 'driftwood-snag', type: 'wood', amount: 2, x: -36, z: -50, size: 2.6, mode: 'footprint', label: 'Gỗ khô trong rừng' },
  // Sắt vụn — bãi phế liệu phía đông
  { slug: 'wrecked-car', type: 'scrap', amount: 4, x: 62, z: -8, rotY: 0.7, size: 4.4, mode: 'footprint', label: 'Xác xe cũ', collider: 2.3 },
  { slug: 'rebar-stack', type: 'scrap', amount: 2, x: 58, z: 4, size: 2.6, mode: 'footprint', label: 'Đống cốt thép' },
  { slug: 'rebar-stack', type: 'scrap', amount: 2, x: 66, z: 10, size: 2.6, mode: 'footprint', label: 'Đống cốt thép' },
  { slug: 'brick-pallet', type: 'scrap', amount: 2, x: 60, z: 16, size: 1.8, mode: 'footprint', label: 'Pallet gạch & sắt', collider: 1.0 },
  { slug: 'barrel', type: 'scrap', amount: 1, x: 68, z: -2, size: 1.1, mode: 'height', label: 'Thùng phuy cũ' },
  // Lốp — đống lốp cũ ở bãi phế liệu
  { slug: 'wasteland-tire-stack', type: 'tire', amount: 2, x: 64, z: 2, size: 1.7, mode: 'footprint', label: 'Đống lốp cũ' },
  { slug: 'wasteland-tire-stack', type: 'tire', amount: 2, x: 57, z: -3, size: 1.7, mode: 'footprint', label: 'Đống lốp cũ' },
  { slug: 'wasteland-tire-stack', type: 'tire', amount: 2, x: 70, z: 16, size: 1.7, mode: 'footprint', label: 'Đống lốp cũ' },
  // Táo — vườn phía nam, nhặt thêm cho vui (và làm màu sơn Đỏ táo)
  { slug: 'apple-crate', type: 'apple', amount: 3, x: 20, z: 54, size: 0.85, mode: 'footprint', label: 'Thùng táo ở quầy' }, // STAGE-2 24a: rời khỏi tim đường SPOKE-3 (cũ 14,49.5 cách tim 0.91m, xe chạy thẳng kẹt đúng biên 2.80m) — nay cách tim 5.57m, ngoài mép đường 4.75m
  { slug: 'apple-crate', type: 'apple', amount: 2, x: -8, z: 56, size: 0.85, mode: 'footprint', label: 'Thùng táo dưới gốc cây' },
  { slug: 'crate-01', type: 'apple', amount: 1, x: 26, z: 58, size: 0.9, mode: 'footprint', label: 'Thùng đồ trong vườn' },
  // --- Cụm vật liệu THƯỞNG ở các khu xa (mega-world, tuỳ chọn khám phá) ---
  { slug: 'wasteland-tire-stack', type: 'tire', amount: 3, x: -448, z: -128, size: 1.8, mode: 'footprint', label: 'Đống lốp ở Hoang Mạc Phế Liệu' },
  { slug: 'wasteland-tire-stack', type: 'tire', amount: 2, x: -424, z: -142, size: 1.7, mode: 'footprint', label: 'Đống lốp ở Hoang Mạc Phế Liệu' },
  { slug: 'rebar-stack', type: 'scrap', amount: 3, x: -438, z: 148, size: 2.6, mode: 'footprint', label: 'Cốt thép ở Khu Đường Sắt' },
  { slug: 'rebar-stack', type: 'scrap', amount: 2, x: -462, z: 178, size: 2.6, mode: 'footprint', label: 'Cốt thép ở Khu Đường Sắt' },
  { slug: 'driftwood-snag', type: 'wood', amount: 3, x: 428, z: 178, size: 2.8, mode: 'footprint', label: 'Gỗ trôi ở Đầm Lầy' },
  { slug: 'log-pile', type: 'wood', amount: 3, x: -160, z: -140, size: 3, mode: 'footprint', label: 'Đống gỗ trong Rừng' },
  { slug: 'flower-bed', type: 'apple', amount: 2, x: 448, z: -160, size: 3, mode: 'footprint', label: 'Hoa sơn ở Khu Paris' },
  { slug: 'dun-treasure-chest', type: 'apple', amount: 5, x: 315, z: -435, size: 1.4, mode: 'footprint', label: 'Rương kho báu trong Hầm Ngục Cổ' },
  // --- Phase 2a: điểm tài nguyên ngoài đồng (gaps.json, 12 điểm) ---
  // GHI CHÉP RIÊNG VÀO CUỐI để không đổi index save cũ. gaps.json dùng
  // type 'stone' — NODE_DEFS/RES_LABEL không có stone nên map sang 'scrap'
  // (khoáng) để túi đồ + save không bị NaN; label giữ 'Đá ngoài đồng'.
  { slug: 'log-pile', type: 'wood', amount: 2, x: 390, z: -60, size: 3, mode: 'footprint', label: 'Đống gỗ ngoài đồng' },
  { slug: 'boulder', type: 'scrap', amount: 3, x: -270, z: -120, size: 2.6, mode: 'footprint', label: 'Đá ngoài đồng', collider: 1.0 },
  { slug: 'apple-crate', type: 'apple', amount: 2, x: -540, z: 330, size: 0.85, mode: 'footprint', label: 'Thùng táo ngoài đồng' },
  { slug: 'log-pile', type: 'wood', amount: 3, x: 510, z: 360, size: 3, mode: 'footprint', label: 'Đống gỗ ngoài đồng' },
  { slug: 'boulder', type: 'scrap', amount: 2, x: -300, z: 450, size: 2.6, mode: 'footprint', label: 'Đá ngoài đồng', collider: 1.0 },
  { slug: 'apple-crate', type: 'apple', amount: 3, x: 330, z: -180, size: 0.85, mode: 'footprint', label: 'Thùng táo ngoài đồng' },
  { slug: 'log-pile', type: 'wood', amount: 2, x: 540, z: -450, size: 3, mode: 'footprint', label: 'Đống gỗ ngoài đồng' },
  { slug: 'boulder', type: 'scrap', amount: 3, x: -150, z: -120, size: 2.6, mode: 'footprint', label: 'Đá ngoài đồng', collider: 1.0 },
  { slug: 'apple-crate', type: 'apple', amount: 2, x: 240, z: 450, size: 0.85, mode: 'footprint', label: 'Thùng táo ngoài đồng' },
  { slug: 'log-pile', type: 'wood', amount: 3, x: -210, z: 150, size: 3, mode: 'footprint', label: 'Đống gỗ ngoài đồng' },
  { slug: 'boulder', type: 'scrap', amount: 2, x: -270, z: -270, size: 2.6, mode: 'footprint', label: 'Đá ngoài đồng', collider: 1.0 },
  { slug: 'apple-crate', type: 'apple', amount: 3, x: -540, z: 240, size: 0.85, mode: 'footprint', label: 'Thùng táo ngoài đồng' },
];

export const BACKPACK_CAP = 12; // Phase 2b: balo tối đa 12 đơn vị (mọi loại cộng lại)

// PHYSICS (audit va cham 25/10): nut tai nguyen truoc day chi co 3 loai co
// collider (xac xe, pallet gach, da ngoai dong) — con lai (dong go, cot
// thep, dong lop, thung phuy, thung tao, luong hoa, ruong) di xuyen duoc.
// Cho collider mac dinh theo slug (nho hon ban kinh nhat 2.2m nen khong
// can viec nhat); node da nhat thi _removeCollider go nhu cu.
const NODE_COLLIDER = {
  'log-pile': 1.0, 'driftwood-snag': 1.0, 'rebar-stack': 1.0,
  'wasteland-tire-stack': 1.0, 'barrel': 0.6, 'apple-crate': 0.6,
  'crate-01': 0.6, 'flower-bed': 0.8, 'dun-treasure-chest': 0.6,
};

export class CollectSystem {
  constructor(scene, masters, colliders) {
    this.inventory = { wood: 0, scrap: 0, tire: 0, apple: 0 };
    this.storage = { wood: 0, scrap: 0, tire: 0, apple: 0 }; // kho ở gara: không giới hạn, dùng để lắp xe
    this.colliders = colliders || null; // mảng collider chung (để gỡ khi nhặt xong)
    this.lastRefusal = null; // 'full' khi balo đầy — main đọc để báo đúng lý do
    this.nodes = [];
    this.onChange = null;
    let _idx = 0;
    for (const def of NODE_DEFS) {
      const group = place(masters[def.slug], def);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.15, 1.45, 32),
        new THREE.MeshBasicMaterial({ color: RES_COLOR[def.type], transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(def.x, 0.06, def.z);
      scene.add(ring);
      if (group) scene.add(group);
      // Collider hieu dung = collider tay (neu co) neu khong lay mac dinh
      // theo slug — ghi lai vao node de _removeCollider go dung khi nhat.
      const cr = def.collider ?? NODE_COLLIDER[def.slug] ?? 0;
      if (cr && colliders) colliders.push({ x: def.x, z: def.z, r: cr });
      this.nodes.push({ ...def, collider: cr, index: _idx++, group, ring, taken: false, phase: Math.random() * Math.PI * 2 });
    }
  }

  // V2 save: danh sách index các node đã nhặt
  getTakenIndexes() {
    return this.nodes.filter((n) => n.taken).map((n) => n.index);
  }

  // V2 save: khôi phục túi đồ + các node đã nhặt (ẩn model + vòng sáng)
  // STAGE-2 perf MINOR-2 (phòng thủ tầng 2, sau save.js): số âm / không
  // phải số đều về 0 — HUD không bao giờ hiện "-5" nữa.
  restore(takenIndexes, inventory, storage) {
    const clean = (bag) => {
      const b = { wood: 0, scrap: 0, tire: 0, apple: 0, ...(bag || {}) };
      for (const k of ['wood', 'scrap', 'tire', 'apple'])
        b[k] = (typeof b[k] === 'number' && isFinite(b[k])) ? Math.max(0, b[k]) : 0;
      return b;
    };
    if (inventory) this.inventory = clean(inventory);
    if (storage) this.storage = clean(storage);
    const set = new Set(takenIndexes || []);
    for (const n of this.nodes) {
      if (!set.has(n.index)) continue;
      n.taken = true;
      if (n.group) n.group.visible = false;
      if (n.ring) n.ring.visible = false;
      this._removeCollider(n); // node đã nhặt từ save cũ cũng không còn chặn đường
    }
  }

  totalUnits() {
    return ['wood', 'scrap', 'tire', 'apple'].reduce((s, t) => s + (this.inventory[t] || 0), 0);
  }
  canCarry(node) {
    if (!node) return false;
    return this.totalUnits() + (node.amount || 1) <= BACKPACK_CAP;
  }
  // STAGE-2 MINOR-1: lý do từ chối thật — phân biệt "balo đã đầy" với
  // "còn chỗ nhưng không đủ cho vật này" (vd 11/12 + vật 2 đơn vị).
  refusalInfo(node) {
    const total = this.totalUnits();
    return {
      full: total >= BACKPACK_CAP,
      remaining: Math.max(0, BACKPACK_CAP - total),
      need: node ? (node.amount || 1) : 0,
    };
  }
  // Gỡ collider của nút khỏi mảng chung (nút đã nhặt thì không còn chặn đường).
  _removeCollider(n) {
    if (!n.collider || !this.colliders) return;
    for (let i = this.colliders.length - 1; i >= 0; i--) {
      const c = this.colliders[i];
      if (c.x === n.x && c.z === n.z) { this.colliders.splice(i, 1); break; }
    }
  }
  // Chuyển toàn bộ balo vào kho gara. Trả về số đơn vị đã cất.
  storeAll() {
    let moved = 0;
    for (const t of ['wood', 'scrap', 'tire', 'apple']) {
      this.storage[t] += this.inventory[t];
      moved += this.inventory[t];
      this.inventory[t] = 0;
    }
    return moved;
  }
  // Số vật liệu sẵn có = balo + kho (dùng cho canAfford/missingTypes).
  available() {
    const out = {};
    for (const t of ['wood', 'scrap', 'tire', 'apple']) out[t] = (this.inventory[t] || 0) + (this.storage[t] || 0);
    return out;
  }
  // Đặt lại toàn bộ node về chưa nhặt (dùng cho "Mùa mới").
  // V4 release: Mùa mới GIỮ kho gara (keepStorage=true) — chỉ reset balo + node.
  resetAll(keepStorage = false) {
    for (const n of this.nodes) {
      if (n.suppressed) continue; // rương dungeon gộp vẫn ẩn
      n.taken = false;
      if (n.group) n.group.visible = true;
      if (n.ring) n.ring.visible = true;
    }
    this.inventory = { wood: 0, scrap: 0, tire: 0, apple: 0 };
    if (!keepStorage) this.storage = { wood: 0, scrap: 0, tire: 0, apple: 0 };
  }

  // Node chưa nhặt gần nhất thuộc các loại cho trước (cho NavGuide).
  // Bỏ qua node suppressed (rương dungeon đã gộp vào treasure).
  nearestOfTypes(pos, types) {
    let best = null, bestD = Infinity;
    for (const n of this.nodes) {
      if (n.taken || n.suppressed || !types.includes(n.type)) continue;
      const d = Math.hypot(n.x - pos.x, n.z - pos.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  nearest(pos, maxDist = 2.2) {
    let best = null, bestD = maxDist;
    for (const n of this.nodes) {
      if (n.taken || n.suppressed) continue;
      const d = Math.hypot(n.x - pos.x, n.z - pos.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  collect(node) {
    if (!node || node.taken) return null;
    if (!this.canCarry(node)) { this.lastRefusal = 'full'; return null; }
    node.taken = true;
    this.inventory[node.type] += node.amount;
    if (node.group) node.group.visible = false;
    if (node.ring) node.ring.visible = false;
    this._removeCollider(node);
    if (this.onChange) this.onChange(this.inventory, node);
    return node;
  }

  update(t) {
    for (const n of this.nodes) {
      if (n.taken) continue;
      const bob = Math.sin(t * 2 + n.phase) * 0.5 + 0.5;
      if (n.ring) {
        n.ring.material.opacity = 0.45 + bob * 0.4;
        const s = 1 + bob * 0.12;
        n.ring.scale.set(s, s, s);
      }
      if (n.group) n.group.position.y = bob * 0.07; // nhún nhẹ
    }
  }
}
