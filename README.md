# 🌄 Thung Lũng Tự Chế v1

Game khám phá thế giới mở chill chill bằng Three.js: đi bộ dạo quanh một thung lũng nông trại,
nhặt **Gỗ / Sắt vụn / Lốp / Táo**, mang về gara ở chuồng đỏ để **tự lắp chiếc xe của mình qua 4 giai đoạn**,
rồi lái xe một vòng đường đất đón hoàng hôn. Không combat, không đếm giờ, không thua.

**Mega-world:** thế giới rộng **1200×1200m** dùng **toàn bộ 937 model free** của threejsassets,
chia 13 khu chủ đề (Thành Phố, Paris, Di Tích & Agora, Hầm Ngục Cổ, Bắc Cực, Đầm Lầy & Bến Thuyền,
Khu Đường Sắt, Thị Trấn Siêu Thị, Hoang Mạc Phế Liệu, Rừng & Trại, Bờ Biển Ván Gỗ, Làng) quanh
Farm Valley — xem [MODELS.md](MODELS.md). Các khu **stream theo khoảng cách** (nạp < ~200m, gỡ > ~300m,
cache GLB đã parse) nên máy vẫn chạy mượt. Xe lắp xong ở Farm dùng để chạy khắp bản đồ qua vòng đường
lớn ±500m + các đại lộ; ở các khu xa có cụm vật liệu thưởng (lốp ở Hoang Mạc, cốt thép ở Khu Đường Sắt,
gỗ trôi ở Đầm Lầy, hoa sơn ở Paris, rương kho báu trong Hầm Ngục). Phân khu + vị trí từng model nằm ở
`zones.json` (tự sinh bằng `python3 hidden_files/gen_zones.py`, bao phủ 937/937 slug, plot không chồng lấn).

## Chạy game

Cần đặt đủ file model vào thư mục `models/` — xem danh sách 48 model ở [MODELS.md](MODELS.md).
Thiếu model nào game vẫn khởi động (chỉ mất model đó + cảnh báo trong console).

```bash
cd ~/workspace/thung-lung-tu-che
python3 -m http.server 8000
# mở http://localhost:8000
```

Không build step, không npm — Three.js 0.160.0 nạp qua import map CDN (unpkg), model GLB nén Draco
tự giải nén bằng DRACOLoader đi kèm.

## Điều khiển

| Hành động | Desktop | Mobile |
|-----------|---------|--------|
| Nhìn quanh | Nhấn vào màn hình (PointerLock) + di chuột | Vuốt nửa phải màn hình |
| Đi bộ | WASD / phím mũi tên | Joystick ảo bên trái |
| Nhặt đồ / Lắp ráp / Lên–xuống xe | Phím **E** (hoặc nút "Lắp ráp" trong bảng gara) | Nút **E** tròn bên phải |
| Lái xe | W ga · S phanh/lùi · A/D lái | Vào xe rồi dùng joystick + nút E để xuống |

## Cách chơi

1. **Nhặt Gỗ** ở các đống gỗ bìa rừng phía bắc (vòng sáng nhấp nháy = điểm nhặt, tới gần bấm E).
2. Về **gara ở chuồng đỏ phía tây**, đứng trên pad lắp ráp → bấm E / nút Lắp ráp:
   - GĐ1 *Khung xe* — 6 Gỗ → khung flatbed-wagon hiện ra
   - GĐ2 *Bánh xe* — 4 Lốp + 2 Sắt vụn (qua bãi phế liệu phía đông nhặt lốp & sắt)
   - GĐ3 *Ghế & đèn* — 3 Sắt vụn + 2 Gỗ
   - GĐ4 *Thùng xăng & sơn* — 3 Sắt vụn + chọn 1 trong 3 màu sơn: Đỏ táo / Vàng bí ngô / Tím hoa
3. Xe xong → bấm **E** gần xe để lái. Trời sẽ **buông hoàng hôn dần** trong lúc lái.
4. Lái qua **Cổng trại phía nam** → khoảnh khắc hoàng hôn trọn vẹn, đống lửa bên hồ bừng sáng. Sau đó cứ tự do dạo chơi tiếp.

## Cấu trúc code

```
index.html        HUD, màn hình tải, import map
css/style.css     Giao diện HUD/bảng gara/joystick
js/main.js        Khởi động, vòng lặp game, ngày→hoàng hôn, tương tác E, âm thanh blip
js/world.js       Nạp + auto-normalize model, Farm Valley làm tay, streaming 12 khu theo zones.json, đường lớn, thú đi dạo, đèn
zones.json        Phân khu + plot của toàn bộ 937 model (sinh từ hidden_files/all-free-assets.json)
js/player.js      Đi bộ góc nhìn thứ nhất (PointerLock / cảm ứng) + va chạm vòng tròn
js/collect.js     Điểm thu thập vật liệu + túi đồ
js/vehicle.js     Lắp xe 4 giai đoạn + lái xe arcade + camera đuổi
js/ui.js          HUD: túi đồ, mục tiêu, prompt, bảng lắp ráp, toast, joystick
models/           48 file .glb (xem MODELS.md)
```

Mỗi module sửa độc lập được. Mọi model nạp qua `world.js#place()` đều được chuẩn hoá kích thước
theo cấu hình đặt cảnh (đo Box3, scale, đáy chạm đất) và log tên/kích thước/số tris ra console.
