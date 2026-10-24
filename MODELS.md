# MODELS.md — "Thung Lũng Tự Chế v1": 48 model lõi + mega-world 937 model

## Mega-world (mở rộng 23:17 — dùng HẾT 937 model free)

Toàn bộ **937/937 slug** trong `hidden_files/all-free-assets.json` đều được gán vào 1 trong 13 khu
của thế giới 1200×1200m — bằng chứng máy móc: chạy `python3 hidden_files/gen_zones.py`, script
assert tổng = 937, không trùng slug, và xuất `zones.json` (mỗi slug kèm khu, kích thước đích,
toạ độ plot). Vị trí plot do row-packing tính (hàng ngang, đệm ≥3m) — kiểm chứng độc lập cho thấy
**0 chồng lấn mặt đất** giữa các plot (riêng model bầu trời: 1 dome chính giữa khu, mây bay ở y=42).

| Khu | Tâm (x,z) | Số model | Ghi chú |
|-----|-----------|----------|---------|
| Thung Lũng Nông Trại (farm) | (0, 40) | 63 | 48 model lõi làm tay + 15 model phụ theo plot; gara & quest chính ở đây |
| Trung Tâm Thành Phố (city) | (185, −165) | 275 | Nhà cao tầng, nội thất trưng bày, xe cộ, biển báo, dome trời |
| Khu Paris (paris) | (455, −175) | 52 | Đường lát đá, xe Paris, nội thất — có node "Hoa sơn Paris" |
| Di Tích & Agora (ruins) | (−55, −435) | 23 | Amphora, aqueduct, tượng đài, đá khắc |
| Hầm Ngục Cổ (dungeon) | (315, −435) | 24 | Toàn bộ họ `dun-`: hành lang, đuốc, xương, **rương kho báu** (node thưởng giữa khu) |
| Vùng Bắc Cực (arctic) | (−425, −435) | 23 | Snowmobile, snowcat, lều tuyết, cực quang |
| Đầm Lầy & Bến Thuyền (bayou) | (445, 195) | 40 | Airboat, marina, bến cá — có node gỗ trôi |
| Khu Đường Sắt (railway) | (−450, 165) | 80 | Track, toa tàu, nhà ga, thiết bị trackside — có node cốt thép |
| Thị Trấn Siêu Thị (grocery) | (185, 185) | 108 | Toàn bộ họ `gs-` (siêu thị mở) + chợ |
| Hoang Mạc Phế Liệu (wasteland) | (−435, −155) | 41 | Trạm xăng bỏ hoang, phế liệu — có node lốp thưởng |
| Rừng & Trại (forest) | (−175, −165) | 105 | Họ autumn, cây, đá, đồ cắm trại, góc Halloween |
| Bờ Biển Ván Gỗ (boardwalk) | (125, 445) | 58 | Đường ván, địa hình cát/biển |
| Làng & Cộng Đồng (village) | (−190, 385) | 45 | Nhà ở, nhà cộng đồng |

**Streaming:** khu nạp khi người chơi còn cách tâm khu < bán kính + 190m, gỡ khỏi scene khi xa hơn
bán kính + 300m; GLB đã parse + group đã dựng đều cache nên quay lại hiện ngay. Model nặng
(>30k tris, vd autumn-maple 88k tris) chỉ đặt đúng 1 instance/khu theo zones (mỗi slug đúng 1 plot).

**Đường lớn:** vòng chữ nhật ±500m + 5 đại lộ nối các khu (mặt phẳng đất nện) — lái xe đi khắp bản đồ;
riêng Farm Valley giữ vòng đường đất bằng tile model như thiết kế gốc.

---

## 48 model lõi (Farm Valley, đặt làm tay)

Đặt file tại `./models/<slug>.glb` (GLB nén Draco — game tự gắn DRACOLoader).
Mọi model được **auto-normalize** lúc nạp: đo Box3 → scale về "Kích thước đích" → đáy chạm đất, tâm x/z về gốc.
Thiếu file nào game vẫn chạy (console cảnh báo `[model] ⚠ Không nạp được…`), chỉ mất model đó.

Cột "Chuẩn hoá theo": `footprint` = cạnh ngang lớn nhất (max x/z), `height` = chiều cao.

| # | Slug | Vai trò trong game | Chuẩn hoá theo | Kích thước đích |
|---|------|--------------------|----------------|-----------------|
| 1 | farmhouse | Nhà nông trại phía tây-nam, điểm bắt đầu gần đó | footprint | 11 m |
| 2 | big-red-barn | Chuồng đỏ = gara, vùng lắp xe (build pad trước chuồng) | footprint | 13 m |
| 3 | apple-tree | Vườn táo phía nam (×5) + điểm nhặt táo | height | 4.4–4.8 m |
| 4 | birch-tree | Rừng bắc + rải trong thung lũng | height | 7–7.5 m |
| 5 | flowering-tree | Rừng bắc + điểm nhấn giữa thung lũng | height | 5.5 m |
| 6 | olive-tree | Rừng bắc + trong thung lũng | height | 5 m |
| 7 | cypress-tree | Hàng cây cao phía bắc | height | 7.5–8 m |
| 8 | bare-tree-01 | Cây khô trong rừng bắc | height | 6 m |
| 9 | bush-round-01 | Bụi cây tròn trang trí (×3) | footprint | 1.5–1.8 m |
| 10 | grass-tuft | Cỏ rải khắp thung lũng (~150 clone) | height | 0.45–0.75 m |
| 11 | flower-bed | Bồn hoa trước nhà + giữa thung lũng | footprint | 3–3.4 m |
| 12 | boulder | Đá tảng bìa rừng | footprint | 2.4 m |
| 13 | mossy-boulder | Đá rêu phía bắc | footprint | 1.8 m |
| 14 | water-pond-01 | Hồ phía đông-nam | footprint | 22 m |
| 15 | footbridge-span | Cầu gỗ qua mép hồ | footprint | 7 m |
| 16 | fishing-dock-tile | Bến câu ở bờ nam hồ | footprint | 6 m |
| 17 | picket-fence | Hàng rào vườn táo + rào bãi cỏ (nhiều đoạn) | footprint | 4.6 m/đoạn |
| 18 | farm-gate | Cổng trại bắc ngang đường nam — lái qua để kích hoạt hoàng hôn | footprint | 8.5 m |
| 19 | bench-01 | Ghế bờ hồ + ghế giữa thung lũng + **ghế ngồi lắp lên xe (giai đoạn 3)** | footprint | 1.7–1.8 m |
| 20 | campfire | Đống lửa trại bờ hồ — cảnh kết hoàng hôn (kèm tàn lửa bay) | footprint | 1.6 m |
| 21 | harvest-lantern | Đèn lồng trước chuồng + **2 đèn trước xe (giai đoạn 3)** | height | 0.55 m (trên xe) / 1.6 m (cảnh) |
| 22 | oil-lantern | Đèn dầu bờ hồ, sáng lên lúc hoàng hôn | height | 1.1 m |
| 23 | chicken | Gà đi dạo quanh chuồng gà (×2) | height | 0.55–0.6 m |
| 24 | cow | Bò gặm cỏ trong bãi rào | footprint | 2.3 m |
| 25 | sheep | Cừu đi dạo giữa thung lũng (×2) | footprint | 1.25–1.35 m |
| 26 | black-cat-01 | Mèo đen quanh nhà nông trại | height | 0.5 m |
| 27 | chicken-coop | Chuồng gà cạnh nhà | footprint | 3.5 m |
| 28 | log-pile | **Node Gỗ** (+3/đống, ×2 ở bìa rừng, +2 cạnh chuồng) | footprint | 2.8–3 m |
| 29 | driftwood-snag | **Node Gỗ** (+2, bên hồ & trong rừng) | footprint | 2.6–2.8 m |
| 30 | wrecked-car | **Node Sắt vụn** (+4) ở bãi phế liệu đông + collider | footprint | 4.4 m |
| 31 | rebar-stack | **Node Sắt vụn** (+2/đống ×2) | footprint | 2.6 m |
| 32 | brick-pallet | **Node Sắt vụn** (+2) ở bãi phế liệu | footprint | 1.8 m |
| 33 | wasteland-tire-stack | **Node Lốp** (+2/đống ×3) | footprint | 1.7 m |
| 34 | barrel | Node Sắt vụn (+1, thùng phuy cũ) + **thùng xăng lắp lên xe (giai đoạn 4)** | height | 1.0–1.1 m |
| 35 | crate-01 | Node Táo/đồ (+1 trong vườn) + **thùng hàng trên xe (giai đoạn 4)** | footprint | 0.9–0.95 m |
| 36 | apple-crate | **Node Táo** (+3 ở quầy, +2 dưới gốc cây) | footprint | 0.85 m |
| 37 | pumpkin-pile-01 | Đống bí ngô trang trí vườn nam | footprint | 1.8 m |
| 38 | hay-bale | Cuộn rơm trang trí (×2) | footprint | 1.6 m |
| 39 | farm-stand | Quầy nông sản ở vườn phía nam | footprint | 5 m |
| 40 | flatbed-wagon | **Khung xe — giai đoạn 1 lắp ráp** | footprint | 4.6 m |
| 41 | car-sedan-01 | Xe hoàn chỉnh của hàng xóm, đỗ cạnh nhà làm "cảm hứng" | footprint | 4.4 m |
| 42 | scarecrow | Bù nhìn giữa vườn táo | height | 2.2 m |
| 43 | autumn-maple | Cây phong đỏ — rừng bắc, bãi đông, trong thung lũng | height | 6–6.5 m |
| 44 | road-dirt-straight | Đường đất: các cạnh thẳng của vòng đường | footprint | 8 m/tile |
| 45 | road-dirt-corner | Đường đất: 4 góc vòng đường | footprint | 8 m/tile |
| 46 | road-dirt-4way | Ngã tư trên cạnh nam (dưới cổng trại) | footprint | 8 m/tile |
| 47 | road-dirt-t | Ngã ba trên cạnh đông (hướng bãi phế liệu) | footprint | 8 m/tile |
| 48 | grass-meadow-tile | Thảm cỏ lót dưới rừng bắc & vườn nam | footprint | 16 m |

## Tổng vật liệu cần cho xe (đối chiếu số node trên bản đồ)
- Gỗ: cần 8 (6 khung + 2 ghế) — trên bản đồ có 12.
- Sắt vụn: cần 8 (2 bánh + 3 ghế/đèn + 3 thùng xăng) — trên bản đồ có 11.
- Lốp: cần 4 — trên bản đồ có 6.
- Táo: nhặt thêm tự do (không bắt buộc để lắp xe).
