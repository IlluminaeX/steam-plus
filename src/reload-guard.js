// Fix 18: reloading Steam's interface (Millennium does it after a theme or plugin change) could open a "Save As" window for a
// file named after a Big Picture page, such as "PS5", and leave Steam without an interface. Big Picture writes its page into the
// address of Steam's hidden main page (/routes/library/tab/PS5) and it stays there afterwards. A reload loads that address, which
// is served as a file to download instead of a page. So the address goes back to the start page before that can happen.
function startReloadGuard() {
  const loaded = performance.getEntriesByType("navigation")[0]?.name ?? "";
  const startPage = loaded.includes("/index.html") ? loaded : new URL("/index.html", location.origin).href;
  const reset = () => { if (location.pathname.startsWith("/routes/")) history.replaceState(history.state, "", startPage); };

  // Big Picture (and its in-game overlay) uses the address for its own Back: only when neither is there
  const timer = setInterval(() => {
    const store = w.SteamUIStore;
    const windows = store?.m_WindowStore;
    if (!windows || windows.GamepadUIMainWindowInstance || store.RunningApps?.length || !windows.MainWindowInstance) return;
    reset();
  }, 1000);

  // a reload asked for at any other moment, also in Big Picture
  const browser = w.SteamClient?.Browser;
  const original = browser?.RestartJSContext;
  const guarded = function (...args) {
    try { reset(); } catch (e) { console.warn(TAG, "reload-guard", e); }
    setTimeout(() => original.apply(browser, args), 100); // the browser has to know the new address first
  };
  if (original) browser.RestartJSContext = guarded;
  return () => {
    clearInterval(timer);
    if (original && browser.RestartJSContext === guarded) browser.RestartJSContext = original;
  };
}
