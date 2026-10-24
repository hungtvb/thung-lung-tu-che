// objectives.js — Mục tiêu hiện tại + nội dung quest (tách từ main.js).
// Chịu trách nhiệm: còn thiếu loại vật liệu nào, đích chỉ đường ở đâu
// (computeTarget) và chữ nhiệm vụ/tiến độ hiện trên HUD (refresh).
// Trạng thái game (driving/finale/discovered) vẫn do main sở hữu và truyền
// vào từng lần gọi — module này không giữ bản sao, tránh lệch nguồn sự thật.
// V3 Wave 2: quest phụ vật phẩm khu — khi người chơi đang ở trong khu có
// vật phẩm chưa tìm (hoặc sau khi xong xe: vật phẩm gần nhất), đích chỉ
// đường chuyển sang vật phẩm đó và quest hiện dòng phụ. Chữ mục tiêu vật
// liệu luôn ghi đúng tên điểm đích thật (chữa lỗi cũ: nói "rừng bắc" nhưng
// chỉ về gỗ trôi bên hồ).
import { STAGES } from './vehicle.js';
import { WORLD } from './world.js';
import { TREASURE_BY_DISTRICT } from './treasures.js';

// Đích cuối sau finale: đống lửa bên hồ
const CAMPFIRE_POS = { x: 44, z: 62 };
// Quest phụ chỉ "bắt" vật phẩm trong bán kính này khi chưa vào đúng khu.
const SIDE_NEAR_DIST = 90;

export class Objectives {
  constructor(ui) {
    this.ui = ui;
    this.collect = null;
    this.vehicle = null;
    this.player = null;
    this.nav = null;
    this.treasures = null;
    this.target = null; // đích chỉ đường hiện tại { x, z, label, side? }
  }

  // Nối các hệ thống sau khi init tạo xong (collect/vehicle/player/nav/treasures)
  bind(collect, vehicle, player, nav, treasures) {
    this.collect = collect;
    this.vehicle = vehicle;
    this.player = player;
    this.nav = nav;
    this.treasures = treasures || null;
  }

  // Các loại vật liệu còn thiếu cho giai đoạn lắp hiện tại
  missingTypes() {
    if (!this.vehicle || this.vehicle.stage >= 4) return [];
    const cost = STAGES[this.vehicle.stage].cost;
    return Object.entries(cost).filter(([k, v]) => (this.collect.inventory[k] || 0) < v).map(([k]) => k);
  }

  // Vật phẩm khu làm quest phụ lúc này (null nếu không có).
  // Ưu tiên: khu người chơi đang đứng -> vật phẩm chưa tìm trong 90m ->
  // sau khi xong xe: vật phẩm chưa tìm gần nhất (bất kể xa).
  sideTreasure(districtName) {
    if (!this.treasures || !this.player) return null;
    if (districtName) {
      const t = TREASURE_BY_DISTRICT[districtName];
      if (t && !this.treasures.found.has(t.key)) {
        const node = this.treasures.nodes.find((n) => n.key === t.key);
        if (node && !node.taken) return node;
      }
    }
    const near = this.treasures.nearestUnfound(this.player.pos, SIDE_NEAR_DIST);
    if (near) return near;
    if (this.vehicle && this.vehicle.stage >= 4) {
      return this.treasures.nearestUnfound(this.player.pos, Infinity);
    }
    return null;
  }

  // Đích người chơi cần đi tới lúc này (cho cột sáng/compass/minimap)
  computeTarget(driving, finale, districtName) {
    if (!this.collect || !this.vehicle || !this.player) return null;
    if (finale) return { ...CAMPFIRE_POS, label: 'Đống lửa bên hồ' };
    if (driving) return { x: WORLD.gatePos.x, z: WORLD.gatePos.z, label: 'Cổng trại phía nam' };
    const side = this.sideTreasure(districtName);
    if (side) return { x: side.x, z: side.z, label: side.label, side: true, treasure: side };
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
  refresh(driving, finale, discovered, totalDistricts, districtName) {
    if (!this.vehicle || !this.collect) return this.target;
    const inv = this.collect.inventory;
    // Tính đích TRƯỚC để chữ mục tiêu luôn ghi đúng đích thật.
    const target = this.computeTarget(driving, finale, districtName);
    const side = target && target.side ? target.treasure : null;
    let text, title, progress = '', sideLine = '';
    if (finale) {
      text = 'Tự do dạo chơi - ghé đống lửa bên hồ ngắm hoàng hôn nhé';
      title = 'Hoàn thành - Tự do khám phá';
    } else if (driving) {
      text = 'Lái xe qua Cổng trại ở phía nam để đón hoàng hôn';
      title = 'Đón hoàng hôn';
    } else if (side && this.vehicle.stage >= 4) {
      // Xong xe: quest chính chuyển sang khám phá vật phẩm khu.
      text = `Tìm ${side.name} ở ${side.district} - đi theo cột sáng vàng`;
      title = 'Khám phá vật phẩm khu';
      progress = `Vật phẩm khu: ${this.treasures ? this.treasures.count : 0}/12`;
    } else {
      // Nhiệm vụ lắp xe: chữ ghi đúng tên điểm đích thật. Khi cột sáng
      // đang chỉ vật phẩm khu (side là đích), đích ghi trong chữ phải là
      // vật phẩm đó — không được ghi điểm vật liệu trong khi cột sáng chỉ
      // chỗ khác (lỗi lệch chữ/đích cũ).
      const miss = this.missingTypes();
      const node = miss.length ? this.collect.nearestOfTypes(this.player.pos, miss) : null;
      const dest = side ? ` - đi tới ${side.label}` : (node ? ` - đi tới ${node.label}` : '');
      if (this.vehicle.stage === 0) {
        text = `Nhặt Gỗ cho khung xe${dest || ' quanh bìa rừng phía bắc rồi về gara ở chuồng đỏ'}`;
        title = 'Lắp xe 1/4 - Khung xe';
        progress = `Gỗ ${Math.min(inv.wood, 6)}/6`;
      } else if (this.vehicle.stage === 1) {
        text = `Tìm Lốp và Sắt vụn${dest || ' ở bãi phế liệu phía đông'}`;
        title = 'Lắp xe 2/4 - Bánh xe';
        progress = `Lốp ${Math.min(inv.tire, 4)}/4 - Sắt vụn ${Math.min(inv.scrap, 2)}/2`;
      } else if (this.vehicle.stage === 2) {
        text = `Thu thêm Sắt vụn và Gỗ cho ghế và đèn${dest}`;
        title = 'Lắp xe 3/4 - Ghế và đèn';
        progress = `Sắt vụn ${Math.min(inv.scrap, 3)}/3 - Gỗ ${Math.min(inv.wood, 2)}/2`;
      } else if (this.vehicle.stage === 3) {
        text = `Thu Sắt vụn cho thùng xăng và sơn${dest}`;
        title = 'Lắp xe 4/4 - Thùng xăng và sơn';
        progress = `Sắt vụn ${Math.min(inv.scrap, 3)}/3`;
      } else {
        text = 'Xe xong rồi! Tới chỗ xe, bấm E để lên xe lái một vòng';
        title = 'Chiếc xe hoàn thiện';
      }
      if (side) sideLine = `Phụ: Tìm ${side.name} ở ${side.district}`;
    }
    // "Đã đủ vật liệu - về gara" chỉ khi đích thật là gara. Khi cột sáng
    // đang chỉ vật phẩm khu (target.side), câu này sẽ mâu thuẫn với cột
    // sáng nên không được ghi đè — người chơi lấy vật phẩm xong, ra khỏi
    // khu thì lần refresh sau tự chuyển sang câu về gara.
    if (this.vehicle.stage < 4 && !driving && !finale && !(target && target.side) && this.vehicle.canAfford(inv).ok) {
      text = 'Đã đủ vật liệu - về gara ở chuồng đỏ để lắp ráp';
      progress = 'Đủ vật liệu';
    }
    this.ui.setObjective(text);
    this.ui.setQuest({ title, progress, stage: this.vehicle.stage, discovered: discovered.size, totalDistricts, side: sideLine });
    this.target = target;
    if (this.nav) this.nav.setTarget(this.target);
    return this.target;
  }
}
