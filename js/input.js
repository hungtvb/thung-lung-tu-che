// input.js — Phím tắt toàn cục + đánh thức BGM (tách từ main.js).
// BGM chỉ phát sau tương tác đầu tiên của người chơi (luật autoplay):
// click / phím / chạm đều tính là tương tác. audio.js tự im lặng nếu
// chưa có file nhạc.
// Phím tắt: H/Tab ẩn-hiện HUD · P tạm dừng · Esc tạm dừng · E tương tác ·
// C đổi góc nhìn (V3 Wave 1, onToggleView do main cung cấp, có thể vắng).
// Trạng thái started/paused do main sở hữu, đọc qua getState() mỗi sự kiện.
export function bindGlobalInput({ hud, bgm, interact, setPaused, getState, onToggleView, onToggleJournal }) {
  const kickBgm = () => bgm.start();
  document.addEventListener('pointerdown', kickBgm);
  document.addEventListener('keydown', kickBgm);
  document.addEventListener('touchstart', kickBgm, { passive: true });

  document.addEventListener('keydown', (e) => {
    const { started, paused } = getState();
    // STAGE-2 B1: H/Tab trước khi vào game làm rò trạng thái HUD-ẩn vào
    // gameplay qua đường "Chơi tiếp" (không reload) — phím này chỉ có
    // nghĩa khi đã vào game. hideStartMenu() cũng reset HUD (xem ui.js).
    if ((e.code === 'KeyH' || e.code === 'Tab') && !e.repeat) {
      if (!started) return;
      e.preventDefault(); hud.toggleManual(); return;
    }
    if (e.code === 'KeyP' && !e.repeat) { setPaused(!paused); return; }
    // STAGE-2 B2: Esc trước đây chỉ tạm dừng, không bao giờ tiếp tục.
    // Nay Esc đổi trạng thái cả hai chiều; khi Sổ đang mở thì Esc đóng
    // Sổ trước (luật 1 overlay của B4), không nhảy thẳng vào pause.
    if (e.code === 'Escape' && started) {
      if (getState().journalOpen && onToggleJournal) { onToggleJournal(); return; }
      setPaused(!paused); return;
    }
    if (e.code === 'KeyC' && !e.repeat && onToggleView) { onToggleView(); return; }
    // V3 Wave 2: J mở/đóng Sổ khám phá (chỉ khi đã vào game).
    if (e.code === 'KeyJ' && !e.repeat && onToggleJournal) { if (getState().started) onToggleJournal(); return; }
    if (e.code === 'KeyE' && !e.repeat) interact();
  });
}
