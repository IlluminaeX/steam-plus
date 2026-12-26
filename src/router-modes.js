// Fix 19 (temporary): the Big Picture library page showed up in the desktop window after leaving Big Picture.
// Bug in Millennium: https://github.com/SteamClientHomebrew/Millennium/issues/1073. REMOVE this file once that is fixed there.
// Its router keeps the original content of every page a plugin patches in one list (toReplace), by path only, for both modes.
// So what was kept for Big Picture's /library was put into the desktop's /library. Here each mode gets a list of its own.
function startRouterModes() {
  let undo;
  const install = () => {
    const router = w.__ROUTER_HOOK_INSTANCE;
    const original = router?.processList;
    if (!original) return false; // not there yet
    const shared = router.toReplace;
    // a Millennium that works differently (such as the official fix) is left alone
    const known = original.length === 5 && shared instanceof Map && [...shared.keys()].every((key) => typeof key === "string")
      && router.Route && router.DesktopRoute && router.Route !== router.DesktopRoute;
    if (!known) return true;

    const lists = new Map([[router.Route, new Map()], [router.DesktopRoute, new Map()]]); // Big Picture, desktop
    const separated = function (routeList, routes, patches, save, RouteComponent) {
      const list = lists.get(RouteComponent);
      if (!list) return original.apply(this, arguments);
      // kept before this fix started: goes to the mode that patches that page
      for (const [path, content] of shared) if (patches?.has(path)) { list.set(path, content); shared.delete(path); }
      this.toReplace = list;
      try {
        return original.apply(this, arguments);
      } finally {
        this.toReplace = shared;
      }
    };
    router.processList = separated;
    undo = () => {
      if (router.processList !== separated) return;
      delete router.processList; // back to the one of its class
      for (const list of lists.values()) for (const [path, content] of list) shared.set(path, content);
    };
    return true;
  };

  let timer;
  if (!install()) timer = setInterval(() => { if (install()) clearInterval(timer); }, 250);
  return () => { clearInterval(timer); undo?.(); };
}
