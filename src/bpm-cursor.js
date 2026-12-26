// Fix 10: the mouse pointer stays on screen in Big Picture and in the in-game overlay while a controller is used.
// Steam does ask for the pointer to be hidden, but on its hidden background window instead of the window you see. This asks the
// visible windows. The pointer comes back as soon as the mouse moves.
const CURSOR_CSS = "html.sp-no-cursor, html.sp-no-cursor * { cursor: none !important; }";

function cursorWindows() {
  const store = w.SteamUIStore?.m_WindowStore;
  return [store?.GamepadUIMainWindowInstance, ...(store?.OverlayWindows ?? [])].map((i) => i?.m_BrowserWindow).filter((b) => b?.document?.documentElement);
}

function watchCursor(doc) {
  const inst = w.SteamUIStore?.m_WindowStore?.GamepadUIMainWindowInstance;
  if (inst?.m_BrowserWindow?.document !== doc) return () => {};
  return hideCursorOnController();
}

let cursorStop = null;
function hideCursorOnController() {
  const nav = w.FocusNavController;
  if (!nav || cursorStop) return () => {};
  const touched = new Map(); // document -> undo
  const show = (doc) => doc.documentElement.classList.remove("sp-no-cursor");
  function prepare(doc) {
    if (touched.has(doc)) return;
    const style = doc.createElement("style");
    style.textContent = CURSOR_CSS;
    doc.head.appendChild(style);
    // Chrome also reports a "move" when only the page under a still pointer changed: the position is the same then
    let last = null;
    const onMove = (e) => { const at = e.screenX + "," + e.screenY; if (last !== null && at !== last) show(doc); last = at; };
    const onDown = () => show(doc);
    doc.addEventListener("mousemove", onMove, true);
    doc.addEventListener("mousedown", onDown, true);
    touched.set(doc, () => { doc.removeEventListener("mousemove", onMove, true); doc.removeEventListener("mousedown", onDown, true); show(doc); style.remove(); });
  }
  function hide() {
    for (const doc of touched.keys()) if (!doc.defaultView) touched.delete(doc); // closed window
    for (const win of cursorWindows()) {
      try {
        win.SteamClient?.Browser?.HideCursorUntilMouseEvent?.();
        prepare(win.document);
        win.document.documentElement.classList.add("sp-no-cursor");
      } catch (e) { console.warn(TAG, "cursor", e); }
    }
  }
  const reg = nav.SetCatchAllGamepadInput((button, isDown) => { if (isDown) hide(); return false; }); // only looks, never takes the button
  const source = nav.m_navigationSource?.Subscribe?.((s) => { if (s?.nActiveGamepadIndex >= 0) hide(); });
  cursorStop = () => {
    cursorStop = null;
    try { reg?.Unregister?.(); source?.Unsubscribe?.(); } catch (e) {}
    touched.forEach((undo) => { try { undo(); } catch (e) {} });
  };
  return () => cursorStop?.();
}
