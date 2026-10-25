// quests.js — Phase 2b: 13 nhiệm vụ khu + 3 nhiệm vụ đêm (GAMEPLAY-DESIGN.md §4).
// Mỗi nhiệm vụ: gắn bản sắc khu + treasure + vật liệu khu đó, điểm bắt đầu
// là lối vào khu (tâm khu), kết thúc rõ trong thế giới (nhặt treasure /
// đi qua mốc / tặng táo / thắp đèn / ngắm sao / ngồi bên lửa).
// steps: [{ kind, x, z, label, radius }]
//   goto  — đi bộ tới điểm là tính (tour di tích)
//   drive — phải ĐANG LÁI XE đi qua điểm (railway, boardwalk)
//   gift  — bấm E tại điểm khi có ≥3 táo (làng)
//   light — bấm E tại điểm khi ĐÊM (thắp đèn đồi hoàng hôn)
//   gaze  — bấm E tại điểm khi ĐÊM (ngắm sao đồi bình minh)
//   fire  — đứng gần điểm khi ĐÊM là tính (đống lửa bên hồ)
// treasureKey: null = không cần treasure (farm: xong khi lắp khung xe).
// farmQuest: true = hoàn thành khi vehicle.stage >= 1 (tutorial lắp xe).
export const QUEST_DEFS = [
  { id: 'farm', district: 'Thung Lũng Nông Trại', title: 'Khung xe đầu tiên', desc: 'Nhặt gỗ quanh farm rồi lắp khung xe ở gara.', treasureKey: null, farmQuest: true, steps: [] },
  { id: 'city', district: 'Trung Tâm Thành Phố', title: 'Đêm neon thành phố', desc: 'Tìm vật phẩm khu ở trung tâm thành phố.', treasureKey: 'city', steps: [] },
  { id: 'paris', district: 'Khu Paris', title: 'Check-in Paris', desc: 'Tìm vật phẩm khu ở khu Paris.', treasureKey: 'paris', steps: [] },
  { id: 'ruins', district: 'Di Tích & Agora', title: 'Tour di tích', desc: 'Đi qua 3 cột mốc trong di tích rồi tìm vật phẩm khu.', treasureKey: 'ruins', steps: [
    { kind: 'goto', x: -45, z: -410, label: 'Cột mốc 1', radius: 8 },
    { kind: 'goto', x: 45, z: -460, label: 'Cột mốc 2', radius: 8 },
    { kind: 'goto', x: -20, z: -480, label: 'Cột mốc 3', radius: 8 },
  ] },
  { id: 'dungeon', district: 'Hầm Ngục Cổ', title: 'Mở rương hầm ngục', desc: 'Mở rương trong hầm ngục — nhận cả màu sơn và 5 táo.', treasureKey: 'dungeon', steps: [] },
  { id: 'arctic', district: 'Vùng Bắc Cực', title: 'Tinh thể băng', desc: 'Tìm vật phẩm khu ở vùng Bắc Cực.', treasureKey: 'arctic', steps: [] },
  { id: 'bayou', district: 'Đầm Lầy & Bến Thuyền', title: 'Gỗ trôi đầm lầy', desc: 'Tìm vật phẩm khu ở đầm lầy.', treasureKey: 'bayou', steps: [] },
  { id: 'railway', district: 'Khu Đường Sắt', title: 'Chuyến tàu đường sắt', desc: 'Lái xe dọc đường sắt qua 2 mốc rồi tìm vật phẩm khu.', treasureKey: 'railway', steps: [
    { kind: 'drive', x: -470, z: 190, label: 'Mốc đường sắt 1', radius: 10 },
    { kind: 'drive', x: -370, z: 320, label: 'Mốc đường sắt 2', radius: 10 },
  ] },
  { id: 'grocery', district: 'Thị Trấn Siêu Thị', title: 'Táo vàng siêu thị', desc: 'Tìm vật phẩm khu ở thị trấn siêu thị.', treasureKey: 'grocery', steps: [] },
  { id: 'wasteland', district: 'Hoang Mạc Phế Liệu', title: 'Kho báu phế liệu', desc: 'Tìm vật phẩm khu ở hoang mạc phế liệu.', treasureKey: 'wasteland', steps: [] },
  { id: 'forest', district: 'Rừng & Trại', title: 'Gỗ rừng sâu', desc: 'Tìm vật phẩm khu trong rừng.', treasureKey: 'forest', steps: [] },
  { id: 'boardwalk', district: 'Bờ Biển Ván Gỗ', title: 'Dạo biển bằng xe', desc: 'Lái xe đường ven biển qua mốc rồi tìm vật phẩm khu.', treasureKey: 'boardwalk', steps: [
    { kind: 'drive', x: -85, z: 442, label: 'Mốc ven biển', radius: 10 },
  ] },
  { id: 'village', district: 'Làng & Cộng Đồng', title: 'Quà cho làng', desc: 'Tặng 3 táo ở quầy làng rồi tìm vật phẩm khu.', treasureKey: 'village', steps: [
    { kind: 'gift', x: -160, z: 385, label: 'Quầy làng', radius: 2.2 },
  ] },
  // ---- Nhiệm vụ đêm (chỉ làm được khi trời tối, không chặn nhiệm vụ ngày) ----
  { id: 'night-lantern', district: 'Đêm', title: 'Thắp đèn đồi hoàng hôn', desc: 'Đêm xuống, tới đồi hoàng hôn thắp đèn.', treasureKey: null, steps: [
    { kind: 'light', x: -40, z: 438.2, label: 'Đèn đồi hoàng hôn', radius: 2.5 },
  ] },
  { id: 'night-stars', district: 'Đêm', title: 'Ngắm sao đồi bình minh', desc: 'Đêm xuống, tới đồi bình minh ngắm sao.', treasureKey: null, steps: [
    { kind: 'gaze', x: 250, z: -250, label: 'Đồi bình minh', radius: 4 },
  ] },
  { id: 'night-fire', district: 'Đêm', title: 'Bên đống lửa hồ', desc: 'Đêm xuống, ngồi gần đống lửa bên hồ.', treasureKey: null, steps: [
    { kind: 'fire', x: 44, z: 62, label: 'Đống lửa bên hồ', radius: 4 },
  ] },
];

export const QUEST_BY_ID = Object.fromEntries(QUEST_DEFS.map((q) => [q.id, q]));
