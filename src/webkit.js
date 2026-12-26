// Runs in the web pages Steam shows (store, community), not in Steam's own windows.
exports.default = async function () {
  catchMouseBack();
  if (location.hostname !== "steamcommunity.com" || !/\/achievements(\/|$)/.test(location.pathname)) return;
  const start = () => watchGlobalStats(document);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
};

// Big Picture only: the mouse's back button asks Steam to go back (src/bpm-mouse-back.js answers) instead of going back inside
// the web page, which can end on an empty page. Only after Steam+ answered that it listens: elsewhere (the in-game overlay's
// browser looks the same from here) the button must keep working by itself.
function catchMouseBack() {
  const view = window.SteamClient?.BrowserView;
  if (!view?.PostMessageToParent || !view.RegisterForMessageFromParent || !navigator.userAgent.includes("Valve Steam Gamepad")) return;
  let answered = false;
  let asked = 0;
  view.RegisterForMessageFromParent((name) => { if (name === "steam-plus-listening") answered = true; });
  const ask = () => {
    if (answered || asked++ >= 20) return;
    view.PostMessageToParent("steam-plus-hello", "");
    setTimeout(ask, 250);
  };
  ask();
  // Fix 9: a page that is on screen without having the focus ignores the controller. Steam+ checks why and gives it the focus.
  let unfocused = 0;
  setInterval(() => {
    unfocused = document.visibilityState === "visible" && !document.hasFocus() ? unfocused + 1 : 0;
    if (answered && unfocused >= 2) view.PostMessageToParent("steam-plus-unfocused", "");
  }, 400);
  const caught = (e) => {
    if (!answered || e.button !== 3) return;
    e.preventDefault();
    if (e.type === "mouseup") view.PostMessageToParent("steam-plus-back", "");
  };
  for (const type of ["mousedown", "mouseup", "auxclick"]) window.addEventListener(type, caught, true);
}
