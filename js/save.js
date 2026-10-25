// save.js — Lưu / tải tiến trình game bằng localStorage.
// Key duy nhất 'thunglung-v2-save' GIỮ NGUYÊN qua các phase để không mất
// tiến trình V3. Phase 2b bump version 2→3 CÓ migration: save v2 vẫn đọc
// được, các trường mới nhận giá trị mặc định.
export const SAVE_KEY = 'thunglung-v2-save';
export const SAVE_VERSION = 3;

export function hasSave() {
  try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
}

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || (d.version !== 2 && d.version !== SAVE_VERSION)) return null;
    // Chuẩn hoá nhẹ để save cũ/thiếu trường không làm sập game.
    // Save v2 (phase trước) đọc được: trường 2b mới nhận mặc định.
    return {
      version: SAVE_VERSION,
      inventory: { wood: 0, scrap: 0, tire: 0, apple: 0, ...(d.inventory || {}) },
      storage: { wood: 0, scrap: 0, tire: 0, apple: 0, ...(d.storage || {}) },
      takenNodeIndexes: Array.isArray(d.takenNodeIndexes) ? d.takenNodeIndexes : [],
      vehicle: d.vehicle || { stage: 0 },
      player: d.player || null,
      finale: !!d.finale,
      sunset: typeof d.sunset === 'number' ? d.sunset : 0,
      discoveredDistricts: Array.isArray(d.discoveredDistricts) ? d.discoveredDistricts : [],
      // V3 Wave 2: key các khu đã tìm được vật phẩm riêng (save cũ thiếu -> rỗng).
      treasures: Array.isArray(d.treasures) ? d.treasures : [],
      playTime: typeof d.playTime === 'number' ? d.playTime : 0,
      soundOn: d.soundOn !== false,
      fov: (typeof d.fov === 'number' && d.fov >= 70 && d.fov <= 95) ? Math.round(d.fov) : 82,
      // Phase 2b: nhiệm vụ/tem/kho/mùa. Save v2 thiếu -> mặc định rỗng/mùa 1.
      quests: d.quests || null,
      stamps: Array.isArray(d.stamps) ? d.stamps : [],
      keptPaints: Array.isArray(d.keptPaints) ? d.keptPaints : [],
      season: typeof d.season === 'number' ? d.season : 1,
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
