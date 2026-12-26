// Fix 11: the UI scale of Big Picture's in-game overlay.
// a) Changing the scale while a game runs left the in-game menu cut off. The overlay window takes the new scale, but Steam does not
//    tell the menu views inside it (each a small browser of its own) when it happens while they are hidden. When the overlay's size,
//    scale or visibility changes, every view gets the size of its place in the window again.
// b) For a game started from the desktop, Steam opens the same overlay at scale 1, so everything is tiny. It has no setting for
//    that, so the overlay page and the views in it are zoomed to the scale Big Picture uses.
const BPM_SCALE_KEY = "steam-plus.bpm-scale"; // the scale Big Picture had when it was last open

function bpmScale() {
  const bpm = w.SteamUIStore?.m_WindowStore?.GamepadUIMainWindowInstance?.m_BrowserWindow;
  if (bpm?.devicePixelRatio) {
    w.localStorage.setItem(BPM_SCALE_KEY, String(bpm.devicePixelRatio));
    return bpm.devicePixelRatio;
  }
  return Number(w.localStorage.getItem(BPM_SCALE_KEY)) || w.settingsStore?.settings?.flAutoDisplayScaleFactor || 1;
}

function watchOverlayScale(doc) {
  const win = doc.defaultView;
  const inst = [...(w.SteamUIStore?.m_WindowStore?.OverlayWindows ?? [])].find((i) => i?.m_BrowserWindow === win);
  if (!win || !inst || !/Gamepad/.test(inst.params?.strUserAgentIdentifier || "")) return () => {}; // the desktop overlay stays as it is
  let zoom = 1;
  let last = "";
  let again = 0;
  const fixedSheets = new WeakSet();
  const views = new Map(); // view -> { browser, original SetBounds }

  const fiberOf = (el) => el[Object.keys(el).find((k) => k.startsWith("__reactFiber"))];

  // the menu views Steam made for this overlay: kept in the state of its React components
  function findViews() {
    const first = [...doc.querySelectorAll("div")].find(fiberOf);
    let top = first && fiberOf(first);
    while (top?.return) top = top.return;
    const stack = top ? [top] : [];
    while (stack.length) {
      const fiber = stack.pop();
      if (fiber.sibling) stack.push(fiber.sibling);
      if (fiber.child) stack.push(fiber.child);
      for (let hook = fiber.memoizedState, n = 0; hook && typeof hook === "object" && "memoizedState" in hook && n < 30; hook = hook.next, n++) {
        const view = hook.memoizedState;
        if (view && typeof view === "object" && typeof view.GetRenderElement === "function" && typeof view.GetBrowserView === "function" && !views.has(view)) addView(view);
      }
    }
  }
  function addView(view) {
    const browser = view.GetBrowserView();
    if (typeof browser?.SetBounds !== "function") return;
    const original = browser.SetBounds;
    // Steam gives sizes as seen inside the zoomed page; the view itself needs real ones
    browser.SetBounds = (x, y, width, height) => original.call(browser, x * zoom, y * zoom, width * zoom, height * zoom);
    views.set(view, { browser, original });
  }
  function setZoom(target) {
    const root = target?.documentElement;
    if (!root || (zoom === 1 && !root.style.zoom)) return;
    root.style.zoom = zoom === 1 ? "" : String(zoom);
    root.style.setProperty("--sp-zoom", String(zoom));
    for (const sheet of target.styleSheets) fixScreenUnits(sheet);
  }
  // zoom also enlarges sizes given in screen units (100vw became wider than the screen): divide those by the zoom again
  function fixScreenUnits(sheet) {
    if (fixedSheets.has(sheet)) return;
    let rules;
    try { rules = sheet.cssRules; } catch (e) { return; } // another site's style sheet
    if (!rules.length) return; // not loaded yet
    if (sheet.ownerNode) fixedSheets.add(sheet);
    for (const rule of rules) {
      if (rule.cssRules?.length) fixScreenUnits(rule);
      if (!rule.style || !/\d(vw|vh)\b/.test(rule.style.cssText)) continue;
      for (const name of [...rule.style]) {
        const value = rule.style.getPropertyValue(name);
        if (/\d(vw|vh)\b/.test(value) && !value.includes("--sp-zoom")) rule.style.setProperty(name, value.replace(/-?[\d.]+(?:vw|vh)\b/g, "calc($& / var(--sp-zoom, 1))"), rule.style.getPropertyPriority(name));
      }
    }
  }

  function apply() {
    findViews();
    setZoom(doc);
    const ours = new Map([...views].map(([view, v]) => [v.browser, view]));
    for (const view of views.keys()) setZoom(view.GetRenderElement()?.ownerDocument);
    for (const el of doc.querySelectorAll("div:empty")) {
      let fiber = fiberOf(el);
      for (let i = 0; i < 4 && fiber; i++, fiber = fiber.return) {
        const browser = fiber.memoizedProps?.browser;
        if (typeof browser?.SetBounds !== "function") continue;
        const r = el.getBoundingClientRect();
        if (ours.has(browser) && r.width > 0 && r.height > 0) browser.SetBounds(r.left, r.top, r.width, r.height);
        break;
      }
    }
  }

  const timer = setInterval(() => {
    try {
      const wanted = bpmScale() / win.devicePixelRatio;
      const now = [win.devicePixelRatio, win.innerWidth, win.innerHeight, doc.visibilityState, wanted.toFixed(2)].join();
      if (now !== last) {
        last = now;
        again = 5; // a few times: the window settles in steps after it is shown
        zoom = Math.abs(wanted - 1) < 0.03 ? 1 : wanted;
      }
      if (again > 0 && doc.visibilityState === "visible") { again--; apply(); }
    } catch (e) {
      console.warn(TAG, "overlay-scale", e);
    }
  }, 200);
  return () => {
    clearInterval(timer);
    zoom = 1;
    try {
      apply();
      for (const { browser, original } of views.values()) browser.SetBounds = original;
    } catch (e) {}
  };
}
