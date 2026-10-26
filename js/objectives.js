// objectives.js — Mục tiêu hiện tại + nhiệm vụ + tem hành trình (tách từ main.js).
// Phase 2b (GAMEPLAY-DESIGN.md): người chơi CHỌN nhiệm vụ đang làm trong Sổ
// — bỏ hẳn quest phụ tự nhảy mục tiêu của V3 (sideTreasure theo khu/90m).
// Đích mặc định khi không chọn gì: chuỗi lắp xe → cổng (nếu đủ điều kiện)
// → khu chưa khám phá gần nhất (ổn định, chỉ đổi khi khám phá/chọn mới).
// Trạng thái game (driving/finale/discovered) vẫn do main sở hữu và truyền
// vào từng lần gọi — module này không giữ bản sao, tránh lệch nguồn sự thật.
import { STAGES } from './vehicle.js';
import { WORLD } from './world.js';
import { TREASURES } from './treasures.js';
const TREASURE_BY_KEY = Object.fromEntries(TREASURES.map((t) => [t.key, t]));
import { QUEST_DEFS, QUEST_BY_ID } from './quests.js';

// Đích cuối sau finale: đống lửa bên hồ
const CAMPFIRE_POS = { x: 44, z: 62 };
export const GATE_MIN_DISTRICTS = 8; // cổng mở khi xe xong + khám phá ≥8 khu NGOÀI farm (V4 release: farm không tính)

export class Objectives {
  constructor(ui) {
    this.ui = ui;
    this.collect = null;
    this.vehicle = null;
    this.player = null;
    this.nav = null;
    this.treasures = null;
    this.zones = null; // zones.json (để tìm tâm khu chưa khám phá)
    this.target = null; // đích chỉ đường hiện tại { x, z, label, quest? }
    // ---- Trạng thái nhiệm vụ (Phase 2b) ----
    this.selectedQuestId = null; // null = dùng đích mặc định
    this.stamps = new Set(); // id nhiệm vụ đã hoàn thành (tem hành trình)
    this.questStepsDone = new Map(); // id -> Set(index bước đã xong)
    this.onQuestComplete = null; // (quest) => void — main toast + sfx
    this.onStepDone = null; // (quest, step, doneCount, total) => void
  }

  // Nối các hệ thống sau khi init tạo xong (collect/vehicle/player/nav/treasures/zones)
  bind(collect, vehicle, player, nav, treasures, zones) {
    this.collect = collect;
    this.vehicle = vehicle;
    this.player = player;
    this.nav = nav;
    this.treasures = treasures || null;
    this.zones = zones || null;
  }

  // Các loại vật liệu còn thiếu cho giai đoạn lắp hiện tại (tính cả kho gara).
  missingTypes() {
    if (!this.vehicle || this.vehicle.stage >= 4) return [];
    const cost = STAGES[this.vehicle.stage].cost;
    const avail = this.collect.available ? this.collect.available() : this.collect.inventory;
    return Object.entries(cost).filter(([k, v]) => (avail[k] || 0) < v).map(([k]) => k);
  }

  // ---- Trạng thái nhiệm vụ ----
  questById(id) { return QUEST_BY_ID[id] || null; }
  stepsDoneFor(id) {
    if (!this.questStepsDone.has(id)) this.questStepsDone.set(id, new Set());
    return this.questStepsDone.get(id);
  }
  isQuestDone(q) {
    if (this.stamps.has(q.id)) return true;
    if (q.farmQuest) return this.vehicle && this.vehicle.stage >= 1;
    if (q.treasureKey && !(this.treasures && this.treasures.found.has(q.treasureKey))) return false;
    return q.steps.every((_, i) => this.stepsDoneFor(q.id).has(i));
  }
  selectQuest(id) {
    this.selectedQuestId = QUEST_BY_ID[id] ? id : null;
  }
  get selectedQuest() {
    return this.selectedQuestId ? QUEST_BY_ID[this.selectedQuestId] : null;
  }
  // V4 release (M1): farm là nhà, KHÔNG tính vào điều kiện mở cổng.
  // discovered chứa TÊN khu; tên farm lấy từ zones (fallback literal).
  farmName() {
    return (this.zones && this.zones.districts && this.zones.districts.farm && this.zones.districts.farm.name) || 'Thung Lũng Nông Trại';
  }
  countExploredExclFarm(discovered) {
    if (!discovered) return 0;
    const farm = this.farmName();
    let n = 0;
    for (const name of discovered) if (name !== farm) n++;
    return n;
  }
  gateOpen(discovered) {
    return !!(this.vehicle && this.vehicle.built && discovered && this.countExploredExclFarm(discovered) >= GATE_MIN_DISTRICTS);
  }

  // Đích cho 1 nhiệm vụ chưa xong (bước chưa xong đầu tiên, rồi treasure).
  questTarget(q, driving) {
    if (!q) return null;
    if (q.farmQuest) return null; // farm dùng chuỗi lắp xe (xem buildFlowTarget)
    const done = this.stepsDoneFor(q.id);
    for (let i = 0; i < q.steps.length; i++) {
      if (done.has(i)) continue;
      const s = q.steps[i];
      if (s.kind === 'drive' && !driving) {
        // Nhiệm vụ cần xe mà đang đi bộ: chỉ về xe (hoặc gara nếu chưa xong).
        if (this.vehicle && this.vehicle.built) {
          return { x: this.vehicle.pos.x, z: this.vehicle.pos.z, label: 'Chiếc xe của mình', quest: q };
        }
        return { x: WORLD.buildPad.x, z: WORLD.buildPad.z, label: 'Gara - chuồng đỏ', quest: q };
      }
      return { x: s.x, z: s.z, label: s.label, quest: q };
    }
    if (q.treasureKey) {
      const node = this.treasures && this.treasures.nodes.find((n) => n.key === q.treasureKey);
      if (node && !node.taken) return { x: node.x, z: node.z, label: node.label, quest: q };
    }
    return null;
  }

  // Đích chuỗi lắp xe (dùng cho farm quest + mặc định khi xe chưa xong).
  buildFlowTarget() {
    if (this.vehicle.canAfford(this.collect.inventory, this.collect.storage).ok) {
      return { x: WORLD.buildPad.x, z: WORLD.buildPad.z, label: 'Gara - chuồng đỏ' };
    }
    const miss = this.missingTypes();
    const node = miss.length ? this.collect.nearestOfTypes(this.player.pos, miss) : null;
    if (node) return { x: node.x, z: node.z, label: node.label };
    return { x: WORLD.buildPad.x, z: WORLD.buildPad.z, label: 'Gara - chuồng đỏ' };
  }

  // Khu chưa khám phá gần nhất (đích mặc định sau khi xong xe mà cổng chưa mở).
  // origin: khi đang lái, player.pos đóng băng ở điểm lên xe nên phải đo
  // từ vị trí xe thật (STAGE-1 MAJOR-1), không thì đích nhảy sai khu.
  nearestUndiscoveredTarget(discovered, origin) {
    if (!this.zones || !this.player) return null;
    const o = origin || this.player.pos;
    let best = null, bestD = Infinity;
    for (const [id, d] of Object.entries(this.zones.districts)) {
      if (id === 'farm') continue; // farm là nhà, không tính khám phá
      if (discovered && discovered.has(d.name)) continue;
      const dist = Math.hypot(o.x - d.center[0], o.z - d.center[1]);
      if (dist < bestD) { bestD = dist; best = d; }
    }
    if (!best) return null;
    return { x: best.center[0], z: best.center[1], label: best.name };
  }

  // Đích người chơi cần đi tới lúc này (cho cột sáng/compass/minimap)
  computeTarget(driving, finale, districtName, discovered) {
    if (!this.collect || !this.vehicle || !this.player) return null;
    if (finale) return { ...CAMPFIRE_POS, label: 'Đống lửa bên hồ' };
    if (driving) {
      // Nhiệm vụ lái đang chọn mà còn mốc lái chưa qua → chỉ về mốc đó.
      const sel = this.selectedQuest;
      if (sel && !this.isQuestDone(sel)) {
        const t = this.questTarget(sel, true);
        if (t && sel.steps.some((s, i) => s.kind === 'drive' && !this.stepsDoneFor(sel.id).has(i))) return t;
      }
      // STAGE-2 MINOR-2: cổng CHƯA MỞ mà vẫn chỉ về cổng là sai trạng
      // thái thật — khi đang lái mà cổng đóng thì đích là khu chưa khám
      // phá gần nhất (đo từ xe), như nhánh mặc định khi đi bộ.
      if (this.gateOpen(discovered)) return { x: WORLD.gatePos.x, z: WORLD.gatePos.z, label: 'Cổng trại phía nam' };
      const und = this.nearestUndiscoveredTarget(discovered, this.vehicle ? this.vehicle.pos : null);
      if (und) return und;
      return { x: WORLD.gatePos.x, z: WORLD.gatePos.z, label: 'Cổng trại phía nam' };
    }
    const sel = this.selectedQuest;
    if (sel && !this.isQuestDone(sel)) {
      if (sel.farmQuest) {
        if (this.vehicle.stage < 1) return this.buildFlowTarget();
      } else {
        const t = this.questTarget(sel, false);
        if (t) return t;
      }
    }
    // Mặc định (không chọn gì, hoặc nhiệm vụ đã chọn đã xong):
    if (this.vehicle.stage < 4) return this.buildFlowTarget();
    if (this.gateOpen(discovered)) return { x: WORLD.gatePos.x, z: WORLD.gatePos.z, label: 'Cổng trại phía nam' };
    const und = this.nearestUndiscoveredTarget(discovered);
    if (und) return und;
    return { x: WORLD.gatePos.x, z: WORLD.gatePos.z, label: 'Cổng trại phía nam' };
  }

  // Kiểm tra các bước tự hoàn thành (đi qua / lái qua / đứng gần lửa đêm).
  // Gọi mỗi tick từ main. Bước gift/light/gaze cần bấm E → qua interactQuest().
  updateQuestProgress(pos, driving, isNight) {
    for (const q of QUEST_DEFS) {
      if (this.stamps.has(q.id)) continue;
      const done = this.stepsDoneFor(q.id);
      let changed = false;
      q.steps.forEach((s, i) => {
        if (done.has(i)) return;
        const d = Math.hypot(pos.x - s.x, pos.z - s.z);
        // STAGE-2 MINOR-5: 'goto' ghi "đi bộ tới điểm", 'fire' ghi "ngồi
        // gần đống lửa" — cả hai đều phải đi bộ, lái xe ngang qua không
        // tính (trước đây focus = vehicle.pos khi lái vẫn đóng tem).
        // 'drive' giữ nguyên: bắt buộc đang lái (đã kiểm đúng).
        if (s.kind === 'goto' && !driving && d <= s.radius) { done.add(i); changed = true; }
        else if (s.kind === 'drive' && driving && d <= s.radius) { done.add(i); changed = true; }
        else if (s.kind === 'fire' && !driving && isNight && d <= s.radius) { done.add(i); changed = true; }
        if (changed && done.has(i) && this.onStepDone) this.onStepDone(q, s, done.size, q.steps.length);
      });
      if (this.isQuestDone(q)) {
        this.stamps.add(q.id);
        if (this.onQuestComplete) this.onQuestComplete(q);
      }
    }
  }

  // Bước cần bấm E gần nhất (gift/light/gaze) + trạng thái sẵn sàng.
  // Trả về null nếu không có bước tương tác nào trong tầm.
  interactQuest(pos, isNight, apples) {
    for (const q of QUEST_DEFS) {
      if (this.stamps.has(q.id)) continue;
      const done = this.stepsDoneFor(q.id);
      for (let i = 0; i < q.steps.length; i++) {
        if (done.has(i)) continue;
        const s = q.steps[i];
        if (s.kind !== 'gift' && s.kind !== 'light' && s.kind !== 'gaze') continue;
        const d = Math.hypot(pos.x - s.x, pos.z - s.z);
        if (d > s.radius) continue;
        if (s.kind === 'gift') {
          return { quest: q, step: s, stepIndex: i, ready: apples >= 3, reason: apples >= 3 ? '' : 'Cần 3 táo để tặng' };
        }
        if (s.kind === 'light' || s.kind === 'gaze') {
          return { quest: q, step: s, stepIndex: i, ready: isNight, reason: isNight ? '' : 'Chờ trời tối mới làm được' };
        }
      }
    }
    return null;
  }

  completeStep(questId, stepIndex) {
    this.stepsDoneFor(questId).add(stepIndex);
    const q = QUEST_BY_ID[questId];
    if (q && this.onStepDone) this.onStepDone(q, q.steps[stepIndex], this.stepsDoneFor(questId).size, q.steps.length);
    if (q && this.isQuestDone(q)) {
      this.stamps.add(q.id);
      if (this.onQuestComplete) this.onQuestComplete(q);
    }
  }

  // Hàng cho Sổ khám phá: 13 nhiệm vụ khu + 3 nhiệm vụ đêm.
  // Giữ các trường cũ (district/found/visited/paintColor/treasure) để
  // renderJournal cũ vẫn chạy, thêm questId/questTitle/questState/selected.
  questRows() {
    const rows = [];
    for (const q of QUEST_DEFS) {
      const t = q.treasureKey ? TREASURE_BY_KEY[q.treasureKey] : null;
      const node = t && this.treasures ? this.treasures.nodes.find((n) => n.key === t.key) : null;
      const done = this.isQuestDone(q);
      rows.push({
        district: q.district,
        treasure: t ? t.name : '—',
        found: t ? !!(this.treasures && this.treasures.found.has(q.treasureKey)) : done,
        visited: true,
        // STAGE-2 MINOR-6: renderJournal xử lý paintColor như SỐ hex
        // (toString(16)) — trước đây truyền cả object {color, name} nên
        // CSS thành `background:#[object Object]` và chấm trong suốt.
        paintColor: (node && node.paint) ? node.paint.color : null,
        questId: q.id,
        questTitle: q.title,
        questState: done ? 'done' : (this.selectedQuestId === q.id ? 'active' : 'todo'),
        selected: this.selectedQuestId === q.id,
      });
    }
    return rows;
  }

  // ---- Save / reset ----
  exportState() {
    const steps = {};
    for (const [id, set] of this.questStepsDone) if (set.size) steps[id] = [...set];
    return { selected: this.selectedQuestId, stamps: [...this.stamps], steps };
  }
  restoreState(data) {
    if (!data) return;
    this.selectedQuestId = data.selected || null;
    this.stamps = new Set(data.stamps || []);
    this.questStepsDone = new Map();
    if (data.steps) for (const [id, arr] of Object.entries(data.steps)) this.questStepsDone.set(id, new Set(arr));
  }
  resetAll() {
    this.selectedQuestId = null;
    this.stamps = new Set();
    this.questStepsDone = new Map();
  }

  // Cập nhật chữ nhiệm vụ + tiến độ lên UI và đích chỉ đường. Trả về target.
  refresh(driving, finale, discovered, totalDistricts, districtName, isNight) {
    if (!this.vehicle || !this.collect) return this.target;
    const avail = this.collect.available ? this.collect.available() : this.collect.inventory;
    const target = this.computeTarget(driving, finale, districtName, discovered);
    const q = target && target.quest ? target.quest : this.selectedQuest;
    const stampsText = `Tem ${this.stamps.size}/16`;
    let text, title, progress = '', sideLine = '';
    if (finale) {
      text = 'Tự do dạo chơi - ghé đống lửa bên hồ ngắm hoàng hôn nhé';
      title = 'Hoàn thành - Tự do khám phá';
      progress = stampsText;
    } else if (driving) {
      if (q && q.steps.some((s, i) => s.kind === 'drive' && !this.stepsDoneFor(q.id).has(i))) {
        const s = q.steps.find((st, i) => st.kind === 'drive' && !this.stepsDoneFor(q.id).has(i));
        text = `Đang lái: đi qua ${s.label} - ${q.title}`;
        title = q.title;
      } else if (this.gateOpen(discovered)) {
        text = 'Lái xe qua Cổng trại ở phía nam để đón hoàng hôn';
        title = 'Đón hoàng hôn';
      } else {
        // STAGE-2 MINOR-2 (phần chữ): cổng đóng thì mục tiêu khi lái
        // phải nói rõ còn thiếu mấy khu, khớp với đích computeTarget.
        const need = Math.max(0, GATE_MIN_DISTRICTS - this.countExploredExclFarm(discovered));
        text = `Cổng chưa mở - khám phá thêm ${need} khu nữa rồi quay lại cổng`;
        title = 'Mở cổng trại';
      }
      progress = stampsText;
    } else if (q && !this.isQuestDone(q)) {
      // Nhiệm vụ đang chọn: chữ ghi đúng đích thật (bước/treasure).
      title = q.title;
      progress = q.steps.length ? `Mốc ${this.stepsDoneFor(q.id).size}/${q.steps.length} · ${stampsText}` : stampsText;
      if (q.farmQuest) {
        text = `Nhặt gỗ quanh farm rồi lắp khung xe ở gara - đi tới ${target ? target.label : 'gara'}`;
      } else if (q.steps.some((s) => s.kind === 'light' || s.kind === 'gaze' || s.kind === 'fire') && !isNight) {
        text = `${q.desc} (chờ trời tối) - đi tới ${target ? target.label : q.title}`;
      } else {
        text = `${q.desc} - đi tới ${target ? target.label : q.title}`;
      }
    } else if (this.vehicle.stage < 4) {
      // Mặc định khi xe chưa xong: chuỗi lắp xe (số liệu = balo + kho).
      const dest = target ? ` - đi tới ${target.label}` : '';
      if (this.vehicle.stage === 0) {
        text = `Nhặt Gỗ cho khung xe${dest || ' quanh bìa rừng phía bắc rồi về gara ở chuồng đỏ'}`;
        title = 'Lắp xe 1/4 - Khung xe';
        progress = `Gỗ ${Math.min(avail.wood, 6)}/6 · ${stampsText}`;
      } else if (this.vehicle.stage === 1) {
        text = `Tìm Lốp và Sắt vụn${dest || ' ở bãi phế liệu phía đông'}`;
        title = 'Lắp xe 2/4 - Bánh xe';
        progress = `Lốp ${Math.min(avail.tire, 4)}/4 - Sắt vụn ${Math.min(avail.scrap, 2)}/2 · ${stampsText}`;
      } else if (this.vehicle.stage === 2) {
        text = `Thu thêm Sắt vụn và Gỗ cho ghế và đèn${dest}`;
        title = 'Lắp xe 3/4 - Ghế và đèn';
        progress = `Sắt vụn ${Math.min(avail.scrap, 3)}/3 - Gỗ ${Math.min(avail.wood, 2)}/2 · ${stampsText}`;
      } else {
        text = `Thu Sắt vụn cho thùng xăng và sơn${dest}`;
        title = 'Lắp xe 4/4 - Thùng xăng và sơn';
        progress = `Sắt vụn ${Math.min(avail.scrap, 3)}/3 · ${stampsText}`;
      }
    } else if (this.gateOpen(discovered)) {
      text = 'Cổng đã mở, đèn đã sáng - lái xe qua cổng để đón hoàng hôn';
      title = 'Đón hoàng hôn';
      progress = stampsText;
    } else {
      const need = Math.max(0, GATE_MIN_DISTRICTS - this.countExploredExclFarm(discovered));
      text = `Cổng chưa mở - khám phá thêm ${need} khu nữa (cùng xe đã xong) rồi quay lại cổng`;
      title = 'Mở cổng trại';
      progress = `Đã khám phá ${discovered ? discovered.size : 0}/13 · ${stampsText}`;
    }
    if (this.vehicle.stage < 4 && !driving && !finale && this.vehicle.canAfford(this.collect.inventory, this.collect.storage).ok) {
      text = 'Đã đủ vật liệu - về gara ở chuồng đỏ để lắp ráp';
      progress = `Đủ vật liệu · ${stampsText}`;
    }
    this.ui.setObjective(text);
    this.ui.setQuest({ title, progress, stage: this.vehicle.stage, discovered: discovered.size, totalDistricts, side: sideLine });
    this.target = target;
    if (this.nav) this.nav.setTarget(this.target);
    return this.target;
  }
}
