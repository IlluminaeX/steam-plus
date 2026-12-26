// Fix 9: after switching away from Big Picture and back, or on a store page, the controller and keyboard did nothing until a
// mouse click. When another window closes, Windows puts Big Picture in front but leaves the focus on the window's outer frame,
// not on the page inside it. While the page has no focus the backend checks for exactly that state and hands the focus back.
function watchBpmFocus(doc) {
  const inst = w.SteamUIStore?.m_WindowStore?.GamepadUIMainWindowInstance;
  if (!inst || inst.m_BrowserWindow?.document !== doc) return () => {}; // only the Big Picture window
  let busy = false;
  const timer = setInterval(async () => {
    if (busy || doc.hasFocus()) return;
    busy = true;
    try { await callBackend("RestoreFocus", { title: doc.title }); } finally { busy = false; }
  }, 700);
  return () => clearInterval(timer);
}

// The other way it happened, on store pages: Windows has the focus on the web page's window, but the page was never told, so
// neither that page nor Big Picture took the controller. The page reports it (webkit.js); Steam's own SetFocus on it solves it.
let webFocusBusy = false;
async function focusWebPage(inst, browser) {
  if (webFocusBusy) return;
  webFocusBusy = true;
  const wanted = () => inst.m_HeaderStore.GetCurrentBrowserAndBackstack()?.browser === browser && !inst.m_BrowserWindow.document.hasFocus()
    && !inst.MenuStore?.IsAnySideMenuVisible?.() && !inst.VirtualKeyboardManager?.IsShowingVirtualKeyboard?.Value;
  try {
    if (!wanted()) return;
    // "fine": this window is in front and the focus is on a page in it, not on its frame
    const answer = await callBackend("RestoreFocus", { title: inst.m_BrowserWindow.document.title });
    if (answer.state !== "fine" || !wanted()) return;
    const view = browser.GetBrowser();
    view.SetFocus(false); // let go first: Windows already has the focus there, so asking for it alone can do nothing
    await new Promise((done) => setTimeout(done, 60));
    if (wanted()) view.SetFocus(true);
  } catch (e) {
    console.warn(TAG, "web-focus", e);
  } finally {
    webFocusBusy = false;
  }
}
