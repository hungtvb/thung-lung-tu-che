// objectives.js — Mục tiêu hiện tại + nội dung quest (tách từ main.js).
// Chịu trách nhiệm: còn thiếu loại vật liệu nào, đích chỉ đường ở đâu
// (computeTarget) và chữ nhiệm vụ/tiến độ hiện trên HUD (refresh).
// Trạng thái game (driving/finale/discovered) vẫn do main sở hữu và truyền
// vào từng lần gọi — module này không giữ bản sao, tránh lệch nguồn sự thật.
import { STAGES } from './vehicle.js';
import { WORLD } from './world.js';

// Đích cuối sau finale: đống lửa bên hồ
const CAMPFIRE_POS = { x: 44, z: 62 };

export class Objectives {
  constructor(ui) {
    this.ui = ui;
    this.collect = null;
    this.vehicle = null;
    this.player = null;
    this.nav = null;
    this.target = null; // đích chỉ đường hiện tại { x, z, label }
  }

  // Nối các hệ thống sau khi init tạo xong (collect/vehicle/player/nav)
  bind(collect, vehicle, player, nav) {
    this.collect = collect;
    this.vehicle = vehicle;
    this.player = player;
    this.nav = nav;
  }

  // Các loại vật liệu còn thiếu cho giai đoạn lắp hiện tại
  missingTypes() {
    if (!this.vehicle || this.vehicle.stage >= 4) return [];
    const cost = STAGES[this.vehicle.stage].cost;
    return Object.entries(cost).filter(([k, v]) => (this.collect.inventory[k] || 0) < v).map(([k]) => k);
  }

  // Đích người chơi cần đi tới lúc này (cho cột sáng/compass/minimap)
  computeTarget(driving, finale) {
    if (!this.collect || !this.vehicle || !this.player) return null;
    if (finale) return { ...CAMPFIRE_POS, label: 'Đống lửa bên hồ' };
    if (driving) return { x: WORLD.gatePos.x, z: WORLD.gatePos.z, label: 'Cổng trại phía nam' };
    if (this.vehicle.stage >= 4) return { x: this.vehicle.pos.x, z: this.vehicle.pos.z, label: 'Chiếc xe của mình' };
    if (this.vehicle.canAfford(this.collect.inventory).ok) {
      return { x: WORLD.buildPad.x, z: WORLD.buildPad.z, label: 'Gara - chuồng đỏ' };
    }
    const miss = this.missingTypes();
    const node = miss.length ? this.collect.nearestOfTypes(this.player.pos, miss) : null;
    if (node) return { x: node.x, z: node.z, label: node.label };
    return { x: WORLD.buildPad.x, z: WORLD.buildPad.z, label: 'Gara - chuồng đỏ' };
  }

  // Cập nhật chữ nhiệm vụ + tiến độ lên UI và đích chỉ đường. Trả về target.
  refresh(driving, finale, discovered, totalDistricts) {
    if (!this.vehicle || !this.collect) return this.target;
    const inv = this.collect.inventory;
    let text, title, progress = '';
    if (finale) {
      text = 'Tự do dạo chơi - ghé đống lửa bên hồ ngắm hoàng hôn nhé';
      title = 'Hoàn thành - Tự do khám phá';
    } else if (driving) {
      text = 'Lái xe qua Cổng trại ở phía nam để đón hoàng hôn';
      title = 'Đón hoàng hôn';
    } else if (this.vehicle.stage === 0) {
      text = 'Nhặt Gỗ quanh bìa rừng phía bắc rồi về gara ở chuồng đỏ';
      title = 'Lắp xe 1/4 - Khung xe';
      progress = `Gỗ ${Math.min(inv.wood, 6)}/6`;
    } else if (this.vehicle.stage === 1) {
      text = 'Tìm Lốp và Sắt vụn ở bãi phế liệu phía đông';
      title = 'Lắp xe 2/4 - Bánh xe';
      progress = `Lốp ${Math.min(inv.tire, 4)}/4 - Sắt vụn ${Math.min(inv.scrap, 2)}/2`;
    } else if (this.vehicle.stage === 2) {
      text = 'Lắp Ghế và đèn - thu thêm Sắt vụn và Gỗ';
      title = 'Lắp xe 3/4 - Ghế và đèn';
      progress = `Sắt vụn ${Math.min(inv.scrap, 3)}/3 - Gỗ ${Math.min(inv.wood, 2)}/2`;
    } else if (this.vehicle.stage === 3) {
      text = 'Lắp Thùng xăng và sơn - về gara chọn màu sơn';
      title = 'Lắp xe 4/4 - Thùng xăng và sơn';
      progress = `Sắt vụn ${Math.min(inv.scrap, 3)}/3`;
    } else {
      text = 'Xe xong rồi! Tới chỗ xe, bấm E để lên xe lái một vòng';
      title = 'Chiếc xe hoàn thiện';
    }
    if (this.vehicle.stage < 4 && !driving && !finale && this.vehicle.canAfford(inv).ok) {
      text = 'Đã đủ vật liệu - về gara ở chuồng đỏ để lắp ráp';
      progress = 'Đủ vật liệu';
    }
    this.ui.setObjective(text);
    this.ui.setQuest({ title, progress, stage: this.vehicle.stage, discovered: discovered.size, totalDistricts });
    this.target = this.computeTarget(driving, finale);
    if (this.nav) this.nav.setTarget(this.target);
    return this.target;
  }
}
