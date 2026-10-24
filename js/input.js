// input.js — Phím tắt toàn cục + đánh thức BGM (tách từ main.js).
// BGM chỉ phát sau tương tác đầu tiên của người chơi (luật autoplay):
// click / phím / chạm đều tính là tương tác. audio.js tự im lặng nếu
// chưa có file nhạc.
// Phím tắt: H/Tab ẩn-hiện HUD · P tạm dừng · Esc tạm dừng · E tương tác.
// Trạng thái started/paused do main sở hữu, đọc qua getState() mỗi sự kiện.
export function bindGlobalInput({ hud, bgm, interact, setPaused, getState }) {
  const kickBgm = () => bgm.start();
  document.addEventListener('pointerdown', kickBgm);
  document.addEventListener('keydown', kickBgm);
  document.addEventListener('touchstart', kickBgm, { passive: true });

  document.addEventListener('keydown', (e) => {
    const { started, paused } = getState();
    if ((e.code === 'KeyH' || e.code === 'Tab') && !e.repeat) { e.preventDefault(); hud.toggleManual(); return; }
    if (e.code === 'KeyP' && !e.repeat) { setPaused(!paused); return; }
    if (e.code === 'Escape' && started && !paused) { setPaused(true); return; }
    if (e.code === 'KeyE' && !e.repeat) interact();
  });
}
