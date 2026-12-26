// Fix 17: hides the mouse pointer inside a running game when a controller is used, and shows it again when the mouse moves, another
// window comes to the front or the game closes. The work is in backend/pointer.lua; this only calls it while a game runs.
// A game that draws its own pointer keeps it.
function startGamePointer() {
  let busy = false, active = false, retryAt = 0;
  callBackend("PointerStop"); // a reload of Steam's UI could have left it hidden
  const wanted = () => {
    const games = w.SteamUIStore?.RunningApps ?? [];
    if (!games.length) return false;
    const { hideGamePointer, pointerSkip } = readSettings();
    return hideGamePointer && !games.some((g) => pointerSkip[g.appid]);
  };
  const timer = setInterval(async () => {
    if (busy || Date.now() < retryAt) return;
    busy = true;
    try {
      if (wanted()) { active = true; if (!(await callBackend("PointerTick")).success) retryAt = Date.now() + 5000; } // no answer: not 10 times a second
      else if (active) { active = false; await callBackend("PointerStop"); }
    } catch (e) { console.warn(TAG, "pointer", e); } finally { busy = false; }
  }, 100);
  return () => { clearInterval(timer); if (active) callBackend("PointerStop"); };
}
