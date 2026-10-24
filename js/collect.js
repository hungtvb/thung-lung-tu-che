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
  { slug: 'apple-crate', type: 'apple', amount: 3, x: 14, z: 49.5, size: 0.85, mode: 'footprint', label: 'Thùng táo ở quầy' },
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
];

export class CollectSystem {
  constructor(scene, masters, colliders) {
    this.inventory = { wood: 0, scrap: 0, tire: 0, apple: 0 };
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
      if (def.collider && colliders) colliders.push({ x: def.x, z: def.z, r: def.collider });
      this.nodes.push({ ...def, index: _idx++, group, ring, taken: false, phase: Math.random() * Math.PI * 2 });
    }
  }

  // V2 save: danh sách index các node đã nhặt
  getTakenIndexes() {
    return this.nodes.filter((n) => n.taken).map((n) => n.index);
  }

  // V2 save: khôi phục túi đồ + các node đã nhặt (ẩn model + vòng sáng)
  restore(takenIndexes, inventory) {
    if (inventory) this.inventory = { wood: 0, scrap: 0, tire: 0, apple: 0, ...inventory };
    const set = new Set(takenIndexes || []);
    for (const n of this.nodes) {
      if (!set.has(n.index)) continue;
      n.taken = true;
      if (n.group) n.group.visible = false;
      if (n.ring) n.ring.visible = false;
    }
  }

  // Node chưa nhặt gần nhất thuộc các loại cho trước (cho NavGuide)
  nearestOfTypes(pos, types) {
    let best = null, bestD = Infinity;
    for (const n of this.nodes) {
      if (n.taken || !types.includes(n.type)) continue;
      const d = Math.hypot(n.x - pos.x, n.z - pos.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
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

  collect(node) {
    if (!node || node.taken) return null;
    node.taken = true;
    this.inventory[node.type] += node.amount;
    if (node.group) node.group.visible = false;
    if (node.ring) node.ring.visible = false;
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
