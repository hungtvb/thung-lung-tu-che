// save.js — Lưu / tải tiến trình game bằng localStorage (V2).
// Key duy nhất 'thunglung-v2-save', version 2. Không có server, không tài khoản.
export const SAVE_KEY = 'thunglung-v2-save';
export const SAVE_VERSION = 2;

export function hasSave() {
  try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
}

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || d.version !== SAVE_VERSION) return null;
    // Chuẩn hoá nhẹ để save cũ/thiếu trường không làm sập game
    return {
      version: SAVE_VERSION,
      inventory: { wood: 0, scrap: 0, tire: 0, apple: 0, ...(d.inventory || {}) },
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
