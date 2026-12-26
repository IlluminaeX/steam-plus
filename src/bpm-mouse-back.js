// Fix 16: the back button of the mouse on a store page (or another web page) in Big Picture ended on an empty page,
// "data:text/html,<body></body>". Steam's own Back leaves the web page when you are at the first page of this visit, but the
// mouse button only goes back inside the web view, which starts on that empty page (or still holds an earlier visit).
// webkit.js catches the button in the page and sends "steam-plus-back": answered with Steam's own Back, so the empty page never
// loads. The timer is the safety net for presses the page can't catch (in a frame, or while it loads):
// when the web view goes back past the first page of this visit, Steam's page history goes back too, as its own Back does.
const WEB_EMPTY_PAGE = "data:text/html,%3Cbody%3E%3C%2Fbody%3E";

function watchMouseBack(doc) {
  const win = doc.defaultView;
  const inst = steamWindows().map((s) => s.key).find((i) => i?.m_BrowserWindow === win);
  if (!win || !inst?.m_HeaderStore?.GetCurrentBrowserAndBackstack) return () => {}; // only windows with Big Picture's web pages
  let visit = ""; // this visit to a web page
  let arrived = false; // its first page has been shown
  let emptyTicks = 0;

  let heard; // the web view we listen to
  let listeners = [];
  const unlisten = () => { listeners.forEach((l) => l.Unregister()); listeners = []; };
  const listen = () => {
    const browser = inst.m_HeaderStore.GetCurrentBrowserAndBackstack()?.browser;
    if (!browser?.GetOnMessageCallbacks || browser === heard) return;
    unlisten();
    heard = browser;
    listeners = [
      browser.GetOnMessageCallbacks("steam-plus-hello").Register(() => browser.GetBrowser()?.PostMessage("steam-plus-listening", "")),
      browser.GetOnMessageCallbacks("steam-plus-unfocused").Register(() => focusWebPage(inst, browser)), // bpm-focus.js
      browser.GetOnMessageCallbacks("steam-plus-back").Register(() => {
        try { browser.GoBack(); } catch (e) { console.warn(TAG, "mouse-back", e); } // Steam's own Back, as the arrow
      }),
    ];
  };

  const timer = setInterval(() => {
    try {
      listen();
      const loc = inst.m_history?.location;
      const first = loc?.state?.initialIndex; // where this visit starts in the history of the web view
      const browser = typeof first === "number" ? inst.m_HeaderStore.GetCurrentBrowserAndBackstack()?.browser : null;
      const index = browser?.History?.index;
      if (typeof index !== "number") { visit = ""; return; }
      const now = loc.pathname + first;
      if (now !== visit) { visit = now; arrived = false; emptyTicks = 0; }
      if (index >= first) { arrived = true; emptyTicks = 0; return; }
      // before it arrived the first page is still loading; an empty page that stays without loading is wrong as well
      emptyTicks = !browser.BIsLoadingURL() && browser.URL === WEB_EMPTY_PAGE ? emptyTicks + 1 : 0;
      if (!arrived && emptyTicks < 15) return;
      arrived = false;
      emptyTicks = 0;
      inst.m_history.goBack();
    } catch (e) {
      console.warn(TAG, "mouse-back", e);
    }
  }, 100);
  return () => { clearInterval(timer); unlisten(); };
}
