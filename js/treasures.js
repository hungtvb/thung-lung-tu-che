// treasures.js — Vật phẩm riêng theo khu (V3 Wave 2: "Mỗi khu một lý do để đến").
// Mỗi khu xa có đúng 1 vật phẩm chỉ spawn ở khu đó. Nhặt được = mở khóa 1 màu
// sơn xe mới (xem paint của từng mục). Đủ 6 vật phẩm = mở khóa cờ xe.
// Vị trí phase 2a (theo hidden_files/remap/merged-layout.json, trường
// treasure): đã kiểm tra bằng máy với zones.json mới — mọi kho báu cách
// mọi prop mặt đất ≥12m, không nằm trên đường mới.
// Tên khu = đúng d.name trong zones.json (không đoán).
// Icon HUD tái dùng sprite assets/icons/ sẵn có (flag cho toast, màu sơn làm
// chấm nhận diện trong Sổ khám phá) — không thêm PNG mới.
import * as THREE from 'three';
import { place } from './world.js';

// key: khóa khu (khớp zones.json) · district: tên đầy đủ zones.json
// paint: màu sơn mở khóa khi nhặt (color hex + tên hiển thị)
export const TREASURES = [
  { key: 'city', district: 'Trung Tâm Thành Phố', name: 'Biển hiệu neon', slug: 'hotel-neon-blade', size: 2.2, mode: 'footprint', x: 475, z: 95, label: 'Biển hiệu neon thành phố', paint: { color: 0x1abc9c, name: 'Xanh neon đô thị' } },
  { key: 'paris', district: 'Khu Paris', name: 'Cột quảng cáo Paris', slug: 'morris-column-01', size: 2.4, mode: 'footprint', x: 410, z: -140, label: 'Cột quảng cáo Paris - điểm check-in', paint: { color: 0xe75480, name: 'Hồng Paris' } },
  { key: 'ruins', district: 'Di Tích & Agora', name: 'Mảnh tượng cổ', slug: 'ruined-statue', size: 2.6, mode: 'footprint', x: 35, z: -470, label: 'Mảnh tượng cổ Di Tích', paint: { color: 0xe8e0d0, name: 'Trắng đá cẩm thạch' } },
  { key: 'dungeon', district: 'Hầm Ngục Cổ', name: 'Rương kho báu cổ', slug: 'dun-treasure-chest', size: 1.6, mode: 'footprint', x: 370, z: -365, label: 'Rương kho báu Hầm Ngục', paint: { color: 0xd4af37, name: 'Vàng kho báu' } },
  { key: 'arctic', district: 'Vùng Bắc Cực', name: 'Tinh thể băng', slug: 'ice-growler', size: 2.0, mode: 'footprint', x: -335, z: -390, label: 'Tinh thể băng Bắc Cực', paint: { color: 0x7fd4e8, name: 'Xanh băng' } },
  { key: 'bayou', district: 'Đầm Lầy & Bến Thuyền', name: 'Vỏ sò đầm lầy', slug: 'shell-pebble-scatter', size: 2.0, mode: 'footprint', x: 345, z: 270, label: 'Vỏ sò Đầm Lầy', paint: { color: 0xf3e5e0, name: 'Ngọc trai' } },
  { key: 'railway', district: 'Khu Đường Sắt', name: 'Cờ tín hiệu đường sắt', slug: 'semaphore-signal', size: 2.6, mode: 'footprint', x: -368.3, z: 285, label: 'Cờ tín hiệu Đường Sắt', paint: { color: 0x27ae60, name: 'Xanh đường ray' } },
  { key: 'grocery', district: 'Thị Trấn Siêu Thị', name: 'Táo vàng', slug: 'gs-apples', size: 1.4, mode: 'footprint', x: 142.1, z: 167.5, label: 'Táo vàng Siêu Thị', paint: { color: 0xf5c542, name: 'Vàng táo' } },
  { key: 'wasteland', district: 'Hoang Mạc Phế Liệu', name: 'Thùng phuy hiếm', slug: 'oil-drum-stack', size: 2.0, mode: 'footprint', x: -420, z: 50, label: 'Thùng phuy hiếm Hoang Mạc', paint: { color: 0x95a5a6, name: 'Xám thép' } },
  { key: 'forest', district: 'Rừng & Trại', name: 'Hoa rừng quý', slug: 'flowering-tree', size: 2.8, mode: 'footprint', x: -415, z: -175, label: 'Hoa rừng quý trong Rừng', paint: { color: 0x2ecc71, name: 'Xanh lá rừng' } },
  { key: 'boardwalk', district: 'Bờ Biển Ván Gỗ', name: 'Dù biển', slug: 'beach-umbrella', size: 2.6, mode: 'footprint', x: 150, z: 425, label: 'Dù biển Bờ Biển', paint: { color: 0x1a9ec4, name: 'Xanh biển' } },
  { key: 'village', district: 'Làng & Cộng Đồng', name: 'Đèn lồng làng', slug: 'harvest-lantern', size: 1.2, mode: 'height', x: -140, z: 370, label: 'Đèn lồng Làng', paint: { color: 0xffb300, name: 'Vàng đèn lồng' } },
];

// Tra vật phẩm theo tên khu đầy đủ (districtNameAt trả về d.name).
export const TREASURE_BY_DISTRICT = Object.fromEntries(TREASURES.map((t) => [t.district, t]));
// Số vật phẩm cần để mở khóa cờ xe.
export const FLAG_UNLOCK_COUNT = 6;

// Danh sách def cho main nạp master (giống NODE_DEFS của collect.js).
export const TREASURE_DEFS = TREASURES;

export class TreasureSystem {
  constructor(scene, masters) {
    this.nodes = [];
    this.found = new Set(); // key các khu đã tìm được vật phẩm
    this.onTreasure = null;
    let _idx = 0;
    for (const def of TREASURES) {
      const group = place(masters[def.slug], def);
      // Vòng vàng riêng (khác vòng vật liệu): vật phẩm khu luôn nổi bật.
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.15, 1.5, 32),
        new THREE.MeshBasicMaterial({ color: 0xffcf4d, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(def.x, 0.06, def.z);
      scene.add(ring);
      if (group) scene.add(group);
      this.nodes.push({ ...def, index: _idx++, group, ring, taken: false, phase: Math.random() * Math.PI * 2 });
    }
  }

  get count() { return this.found.size; }

  // Khôi phục từ save: danh sách key đã tìm (save cũ thiếu trường -> rỗng).
  restore(foundKeys) {
    const set = new Set(foundKeys || []);
    for (const n of this.nodes) {
      if (!set.has(n.key)) continue;
      n.taken = true;
      this.found.add(n.key);
      if (n.group) n.group.visible = false;
      if (n.ring) n.ring.visible = false;
    }
  }

  // Phase 2b: đặt lại toàn bộ về chưa tìm (dùng cho "Mùa mới").
  resetAll() {
    this.found = new Set();
    for (const n of this.nodes) {
      n.taken = false;
      if (n.group) n.group.visible = true;
      if (n.ring) n.ring.visible = true;
    }
  }

  nearest(pos, maxDist = 2.2) {
    let best = null, bestD = maxDist;
    for (const n of this.nodes) {
      if (n.taken) continue;
      const d = Math.hypot(n.x - pos.x, n.z - pos.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  // Vật phẩm chưa tìm gần nhất trong bán kính cho trước (cho quest phụ).
  nearestUnfound(pos, maxDist = Infinity) {
    let best = null, bestD = maxDist;
    for (const n of this.nodes) {
      if (n.taken) continue;
      const d = Math.hypot(n.x - pos.x, n.z - pos.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  collect(node) {
    if (!node || node.taken) return null;
    node.taken = true;
    this.found.add(node.key);
    if (node.group) node.group.visible = false;
    if (node.ring) node.ring.visible = false;
    if (this.onTreasure) this.onTreasure(node);
    return node;
  }

  update(t) {
    for (const n of this.nodes) {
      if (n.taken) continue;
      const bob = Math.sin(t * 2 + n.phase) * 0.5 + 0.5;
      if (n.ring) {
        n.ring.material.opacity = 0.5 + bob * 0.45;
        const s = 1 + bob * 0.12;
        n.ring.scale.set(s, s, s);
      }
      if (n.group) n.group.position.y = bob * 0.07;
    }
  }
}
