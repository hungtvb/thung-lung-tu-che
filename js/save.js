// save.js — Lưu / tải tiến trình game bằng localStorage.
// Key duy nhất 'thunglung-v2-save' GIỮ NGUYÊN qua các phase để không mất
// tiến trình V3. Phase 2b bump version 2→3 CÓ migration: save v2 vẫn đọc
// được, các trường mới nhận giá trị mặc định.
export const SAVE_KEY = 'thunglung-v2-save';
export const SAVE_VERSION = 3;

// STAGE-2 MINOR-3/4 + perf MINOR-1: hasSave() PHẢI đồng nhất với
// loadSave() — chỉ "có save" khi parse được VÀ version được chấp nhận
// (2 hoặc 3). Trước đây chỉ kiểm key tồn tại nên save hỏng / save v4
// tương lai vẫn hiện nút "Tiếp tục" rồi bấm vào chơi mới im lặng.
export function hasSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    return !!d && (d.version === 2 || d.version === SAVE_VERSION);
  } catch (e) { return false; }
}

// Key giữ bản sao save hỏng (không parse được) để lần lưu sau không xóa
// lặng lẽ dữ liệu gốc — người chơi vẫn có thể gửi file này để cứu.
export const SAVE_BACKUP_KEY = 'thunglung-v2-save-backup';

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    let d;
    try {
      d = JSON.parse(raw);
    } catch (e) {
      // Save hỏng: sao lưu văn bản gốc rồi mới trả null (chơi mới).
      try { localStorage.setItem(SAVE_BACKUP_KEY, raw); } catch (e2) { /* bo qua */ }
      console.warn('[save] Khong doc duoc save (da sao luu ban goc):', e);
      return null;
    }
    if (!d || (d.version !== 2 && d.version !== SAVE_VERSION)) return null;
    // STAGE-2 perf MINOR-2: số lượng kho/balo phải là số hữu hạn ≥ 0 —
    // save lạ (vd wood = -5) trước đây chui qua và HUD hiện "-5".
    const cleanCount = (v) => (typeof v === 'number' && isFinite(v)) ? Math.max(0, v) : 0;
    const cleanBag = (bag) => {
      const b = { wood: 0, scrap: 0, tire: 0, apple: 0, ...(bag || {}) };
      for (const k of ['wood', 'scrap', 'tire', 'apple']) b[k] = cleanCount(b[k]);
      return b;
    };
    // Chuẩn hoá nhẹ để save cũ/thiếu trường không làm sập game.
    // Save v2 (phase trước) đọc được: trường 2b mới nhận mặc định.
    return {
      version: SAVE_VERSION,
      inventory: cleanBag(d.inventory),
      storage: cleanBag(d.storage),
      takenNodeIndexes: Array.isArray(d.takenNodeIndexes) ? d.takenNodeIndexes : [],
      vehicle: d.vehicle || { stage: 0 },
      player: d.player || null,
      finale: !!d.finale,
      sunset: (typeof d.sunset === 'number' && isFinite(d.sunset)) ? d.sunset : 0,
      discoveredDistricts: Array.isArray(d.discoveredDistricts) ? d.discoveredDistricts : [],
      // V3 Wave 2: key các khu đã tìm được vật phẩm riêng (save cũ thiếu -> rỗng).
      treasures: Array.isArray(d.treasures) ? d.treasures : [],
      playTime: (typeof d.playTime === 'number' && isFinite(d.playTime)) ? d.playTime : 0,
      soundOn: d.soundOn !== false,
      fov: (typeof d.fov === 'number' && d.fov >= 70 && d.fov <= 95) ? Math.round(d.fov) : 82,
      // Phase 2b: nhiệm vụ/tem/kho/mùa. Save v2 thiếu -> mặc định rỗng/mùa 1.
      quests: d.quests || null,
      stamps: Array.isArray(d.stamps) ? d.stamps : [],
      keptPaints: Array.isArray(d.keptPaints) ? d.keptPaints : [],
      season: (typeof d.season === 'number' && isFinite(d.season)) ? d.season : 1,
      lanternLit: !!d.lanternLit,
      savedAt: d.savedAt || 0,
    };
  } catch (e) {
    console.warn('[save] Khong doc duoc save:', e);
    return null;
  }
}

export function writeSave(data) {
  try {
    const payload = { ...data, version: SAVE_VERSION, savedAt: Date.now() };
    localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    return payload;
  } catch (e) {
    console.warn('[save] Khong ghi duoc save:', e);
    return null;
  }
}

export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* bo qua */ }
}
