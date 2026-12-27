// Feature 20: Download Tools, moved here from the plugin of that name (1.1.1): Download All, auto-queue, cancel-and-delete buttons,
// queue totals, disk-space warning, sorting, a right-click menu on the downloads bar, and progress on the Windows taskbar.
// Ported from its built file (there was no other source), so names and order are the same as there. Settings keep their old
// localStorage keys ("download-all:..."). Steam's class names are looked up while running (clsModules, C): never write them out.
// Controller navigation in Big Picture was fiddly to get right (navParent, linkRow, moveInRow and the .da-bar): test it after any change.
const AUTO_KEY = "download-all:auto-queue";
const TRASH_KEY = "download-all:trash-buttons";
const HELD_KEY = "download-all:held-apps";
const SEEDED_KEY = "download-all:held-seeded";
const TOTALS_KEY = "download-all:queue-totals";
const DISK_KEY = "download-all:disk-warning";
const SORT_KEY = "download-all:queue-sort";
const TASKBAR_KEY = "download-all:taskbar-progress";
const flag = (key) => () => {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
};
const setFlag = (key) => (on) => {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
  }
};
const autoEnabled = flag(AUTO_KEY);
const trashEnabled = flag(TRASH_KEY);
const totalsEnabled = flag(TOTALS_KEY);
const diskEnabled = flag(DISK_KEY);
const sortEnabled = flag(SORT_KEY);
const taskbarEnabled = flag(TASKBAR_KEY);
const DOWNLOAD_OPTIONS = [
  { key: AUTO_KEY, label: "Auto-queue Scheduled and Unscheduled", description: "Queue Scheduled and Unscheduled games behind whatever is downloading. Games you moved there yourself are left alone." },
  { key: TRASH_KEY, label: "Cancel and delete buttons", description: "Show a trash button on downloads. For a new game it opens Steam's uninstall window; for an update it only cancels the update and the game stays installed. Both ask first." },
  { key: TOTALS_KEY, label: "Queue totals", description: "Show how much is left to download, and roughly how long it will take, at the top of the Downloads page." },
  { key: DISK_KEY, label: "Disk-space warning", description: "Warn next to the queue totals when the queue is bigger than the free space in your default Steam library folder." },
  { key: SORT_KEY, label: "Queue sorting", description: "Show a button that reorders Up Next with the smallest downloads first." },
  { key: TASKBAR_KEY, label: "Taskbar progress", description: "Show the progress of the whole download queue on Steam's button in the Windows taskbar." }
];

function startDownloads() {
  const MILLENNIUM_API = w.MILLENNIUM_API;
  const ReactDOM = w.SP_REACTDOM;
  var CLIENT = "0";
  var QUEUE_DELAY_MS = 300;
  var RETRY_MS = 4e3;
  var MAX_TRIES = 3;
  var FORGET_AFTER_MS = 7 * 24 * 3600 * 1e3;
  var SEED_WINDOW_MS = 2e4;
  var STYLE_ID = "download-all-style";
  var DISK_REFRESH_MS = 3e4;
  var items = [];
  var inQueue = (i) => !i.completed && (i.queue_index ?? -1) >= 0;
  var waiting = (i) => !i.completed && (i.queue_index ?? -1) < 0;
  var log = window.__downloadAllLog__ = [];
  var note = (m) => {
    log.push((new Date()).toISOString().slice(11, 19) + " " + m);
    if (log.length > 50) log.shift();
  };
  function loadHeld() {
    try {
      return new Map(Object.entries(JSON.parse(localStorage.getItem(HELD_KEY) ?? "{}")).map(([k, v]) => [Number(k), v]));
    } catch {
      return new Map();
    }
  }
  var held = loadHeld();
  var startedAt = Date.now();
  var heldDirty = false;
  var seeded = (() => {
    try {
      return localStorage.getItem(SEEDED_KEY) === "1";
    } catch {
      return true;
    }
  })();
  function saveHeld() {
    if (!heldDirty) return;
    heldDirty = false;
    try {
      localStorage.setItem(HELD_KEY, JSON.stringify(Object.fromEntries(held)));
    } catch {
    }
  }
  function track() {
    const now = Date.now();
    if (!seeded) {
      const pending = items.filter(waiting);
      if (pending.length || now - startedAt > SEED_WINDOW_MS) {
        pending.forEach((i) => held.set(i.appid, now));
        seeded = true;
        heldDirty = true;
        try {
          localStorage.setItem(SEEDED_KEY, "1");
        } catch {
        }
      }
    }
    for (const i of items) {
      if (i.completed) {
        if (held.delete(i.appid)) heldDirty = true;
      } else if (inQueue(i)) {
        if (!held.has(i.appid)) heldDirty = true;
        held.set(i.appid, now);
      } else if (held.has(i.appid) && now - held.get(i.appid) > 3600 * 1e3) {
        held.set(i.appid, now);
        heldDirty = true;
      }
    }
    held.forEach((t, id) => {
      if (now - t > FORGET_AFTER_MS) {
        held.delete(id);
        heldDirty = true;
      }
    });
    saveHeld();
  }
  var busy = false;
  var attempts = new Map();
  async function queueItems(list) {
    if (busy || !list.length) return;
    busy = true;
    try {
      const dl = window.SteamClient?.Downloads;
      let start = !items.some(inQueue);
      note((start ? "start+queue " : "queue ") + list.map((i) => i.appid).join(","));
      for (const i of list) {
        if (start) dl?.ResumeAppUpdate?.(i.appid, CLIENT);
        else dl?.QueueAppUpdate?.(i.appid, CLIENT);
        start = false;
        await new Promise((r) => setTimeout(r, QUEUE_DELAY_MS));
      }
    } catch (e) {
      note("error " + e);
    } finally {
      busy = false;
    }
  }
  function autoQueue() {
    if (!autoEnabled()) return;
    if (!items.some(inQueue)) {
      attempts.clear();
      return;
    }
    const now = Date.now();
    const fresh = items.filter(waiting).filter((i) => {
      if (held.has(i.appid)) return false;
      const a = attempts.get(i.appid) ?? { n: 0, t: 0 };
      if (a.n >= MAX_TRIES || now - a.t < RETRY_MS) return false;
      attempts.set(i.appid, { n: a.n + 1, t: now });
      return true;
    });
    if (fresh.length) {
      note("auto " + fresh.length);
      queueItems(fresh);
    }
  }
  var overview = null;
  var knownSizes = new Map();
  function sizeOf(i) {
    const u = i.update_type_info?.find((t) => t.has_update) ?? i.update_type_info?.[0];
    let p = u?.progress ?? [];
    let ovEta = null;
    if (overview && Number(overview.update_appid) === i.appid && (overview.progress?.[2]?.bytes_total || overview.progress?.[3]?.bytes_total)) {
      p = overview.progress;
      ovEta = overview.overall_estimated_time_remaining_sec;
    }
    // progress[2] is the download size Steam shows; progress[3] is the (larger) on-disk size.
    const dl = p[2]?.bytes_total ? p[2] : p[3]?.bytes_total ? p[3] : p[6];
    let total = dl?.bytes_total || 0;
    let done = total ? Math.min(total, dl?.bytes_in_progress ?? 0) : 0;
    const eta = ovEta ?? u?.overall_estimated_time_remaining_sec ?? -1;
    // Steam zeroes the numbers while a download starts or pauses; keep the last good ones
    if (total) knownSizes.set(i.appid, { total, done });
    else if (knownSizes.has(i.appid)) ({ total, done } = knownSizes.get(i.appid));
    return { total, done, eta };
  }
  function formatBytes(n) {
    const gb = n / 1024 ** 3;
    if (gb >= 100) return Math.round(gb) + " GB";
    if (gb >= 1) return gb.toFixed(1) + " GB";
    return Math.max(1, Math.round(n / 1024 ** 2)) + " MB";
  }
  function formatDuration(sec) {
    const m = Math.max(1, Math.round(sec / 60));
    if (m < 60) return m + " min";
    const h = Math.floor(m / 60);
    return m % 60 ? h + "h " + m % 60 + "m" : h + "h";
  }
  function queueTotals() {
    const queued = items.filter(inQueue);
    let left = 0;
    let unknown = 0;
    for (const i of queued) {
      const s = sizeOf(i);
      if (s.total) left += s.total - s.done;
      else unknown++;
    }
    const head = queued.find((i) => i.active);
    const hs = head ? sizeOf(head) : null;
    const speed = hs && hs.eta > 0 ? (hs.total - hs.done) / hs.eta : 0;
    return { count: queued.length, left, unknown, eta: speed > 0 ? left / speed : 0 };
  }
  var freeSpace = null;
  var freeAskedAt = 0;
  function refreshDisk() {
    const now = Date.now();
    if (now - freeAskedAt < DISK_REFRESH_MS) return;
    freeAskedAt = now;
    Promise.resolve(window.SteamClient?.InstallFolder?.GetInstallFolders?.()).then((folders) => {
      const f = folders?.find((x) => x.bIsDefaultFolder) ?? folders?.[0];
      if (f) freeSpace = { free: f.nFreeSpace, drive: f.strDriveName || "" };
    }).catch(() => {
    });
  }
  var sorting = false;
  async function sortQueue() {
    if (sorting) return;
    sorting = true;
    try {
      const sc = window.SteamClient;
      const queue = items.filter(inQueue).sort((a, b) => a.queue_index - b.queue_index);
      const head = queue[0];
      const wasRunning = !!head && !!head.active && !head.paused;
      const left = (i) => {
        const s = sizeOf(i);
        return s.total ? s.total - s.done : Number.MAX_SAFE_INTEGER;
      };
      const wanted = [...queue].sort((a, b) => left(a) - left(b));
      const current = queue.map((i) => i.appid);
      note("sort " + wanted.map((i) => i.appid).join(",") + (wasRunning ? " running" : " paused"));
      for (let k = 0; k < wanted.length; k++) {
        if (current[k] === wanted[k].appid) continue;
        sc?.Downloads?.SetQueueIndex?.(wanted[k].appid, k, CLIENT);
        if (!wasRunning) sc?.Downloads?.EnableAllDownloads?.(false, CLIENT);
        current.splice(current.indexOf(wanted[k].appid), 1);
        current.splice(k, 0, wanted[k].appid);
        await new Promise((r) => setTimeout(r, QUEUE_DELAY_MS));
      }
      await new Promise((r) => setTimeout(r, wasRunning ? 1500 : 400));
      const now = items.find((i) => inQueue(i) && i.queue_index === 0);
      const running = !!now && !!now.active && !now.paused;
      if (wasRunning && !running) sc?.Downloads?.EnableAllDownloads?.(true, CLIENT);
      else if (!wasRunning && running) sc?.Downloads?.EnableAllDownloads?.(false, CLIENT);
    } catch (e) {
      note("sort error " + e);
    } finally {
      sorting = false;
    }
  }
  var queuedCount = () => items.filter(inQueue).length;
  var DOWNLOAD_ALL_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" fill="none"><path fill-rule="evenodd" clip-rule="evenodd" d="M29 23V27H7V23H2V32H34V23H29Z" fill="currentColor"></path><path d="M18 2V11M10.5 7L18 14.5L25.5 7M10.5 12.5L18 20L25.5 12.5" stroke="currentColor" stroke-width="3.2" stroke-linejoin="miter"></path></svg>';
  var SORT_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" fill="none"><path d="M3 8H15M3 18H21M3 28H27" stroke="currentColor" stroke-width="4"></path><path d="M29 6V26M23 20L29 27L35 20" stroke="currentColor" stroke-width="3.2" fill="none"></path></svg>';
  var TRASH_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" fill="none"><path d="M13 4H23V7H31V10H5V7H13V4Z" fill="currentColor"></path><path fill-rule="evenodd" clip-rule="evenodd" d="M8 12H28L26.4 32H9.6L8 12ZM13 15V29H15.6V15H13ZM20.4 15V29H23V15H20.4Z" fill="currentColor"></path></svg>';
  var tipComponent;
  function findToolTip() {
    if (tipComponent !== void 0) return tipComponent;
    tipComponent = null;
    try {
      const S = Function.prototype.toString;
      const mod = MILLENNIUM_API.findAllModules(
        (m) => m && typeof m === "object" && Object.values(m).some((v) => typeof v === "function" && /divProps:\w+,tooltipProps:\w+/.test(S.call(v)))
      )[0];
      tipComponent = Object.values(mod ?? {}).find((v) => typeof v === "function" && /tool-tip-source/.test(S.call(v)) && /toolTipContent:\w+\.toolTipContent\?/.test(S.call(v))) ?? null;
    } catch {
    }
    return tipComponent;
  }
  function allDocs() {
    const docs = [document];
    const popups = window.g_PopupManager?.GetPopups?.() ?? [];
    for (const p of popups) {
      try {
        const d = p?.window?.document;
        if (d && d !== document) docs.push(d);
      } catch {
      }
    }
    return docs;
  }
  var clsMods = null;
  var clsTried = 0;
  function clsModules() {
    if (clsMods && clsMods.page && clsMods.bar) return clsMods;
    if (clsMods && Date.now() - clsTried < 5e3) return clsMods;
    clsTried = Date.now();
    const mods = { page: null, bar: null };
    try {
      for (const m of MILLENNIUM_API.findAllModules((m2) => m2 && typeof m2 === "object")) {
        let ks;
        try {
          ks = Object.keys(m);
        } catch {
          continue;
        }
        if (!mods.page && ks.includes("DownloadsPage") && ks.includes("SectionItem")) mods.page = m;
        if (!mods.bar && ks.includes("BottomBar") && ks.includes("DownloadStatus")) mods.bar = m;
      }
    } catch {
    }
    clsMods = mods;
    return mods;
  }
  function C(name, bar) {
    const m = clsModules()[bar ? "bar" : "page"];
    const v = m && m[name];
    const cls = typeof v === "string" && v.trim() ? v.trim().split(/\s+/)[0] : name;
    return "." + (window.CSS?.escape ? CSS.escape(cls) : cls);
  }
  function sectionByTitle(d, title) {
    const sections = [...d.querySelectorAll(C("DownloadsPage") + " " + C("Section"))];
    return sections.find((s) => s.querySelector(C("SectionTitle") + " " + C("Title"))?.textContent?.trim() === title) ?? null;
  }
  function rowAppId(row) {
    for (const img of row?.querySelectorAll("img") ?? []) {
      const m = img.src.match(/\/(?:assets|customimages|apps)\/(\d+)[\/._]/);
      if (m) return Number(m[1]);
    }
    try {
      const key = row && Object.keys(row).find((k) => k.startsWith("__reactFiber$"));
      let f = key && row[key];
      for (let n = 0; f && n < 12; f = f.return, n++) {
        const p = f.memoizedProps;
        const id = p && (p.appid ?? p.unAppID ?? p.nAppID ?? p.app?.appid ?? p.item?.appid ?? p.downloadItem?.appid);
        if (typeof id === "number" && id > 0 && items.some((i) => i.appid === id)) return id;
      }
    } catch {
    }
    return null;
  }
  function cancelDownload(appid) {
    const sc = window.SteamClient;
    const head = items.find((i) => i.appid === appid && i.queue_index === 0);
    sc?.Downloads?.RemoveFromDownloadList?.(appid, CLIENT);
    if (head && !head.active) sc?.Downloads?.EnableAllDownloads?.(true, CLIENT);
  }
  // Same rule as Steam: installed build 0 = a new install, anything else = an update of an installed game.
  // Not known counts as an update, so the trash button never uninstalls by guess
  var isUpdate = (appid) => items.find((i) => i.appid === appid)?.buildid !== 0;
  // Nothing leaves the queue before a yes: an update asks here, a new install asks in Steam's own uninstall
  // window, which also takes the game out of the queue once confirmed
  async function cancelAndDelete(appid) {
    if (isUpdate(appid)) {
      const name = window.appStore?.GetAppOverviewByAppID?.(appid)?.display_name || "this game";
      const yes = await samAsk("Cancel update", `Cancel the update for ${name}? The game stays installed. Steam keeps the part already downloaded.`, "Cancel update", "Keep updating");
      if (yes) cancelDownload(appid);
      return;
    }
    note("uninstall window " + appid);
    window.SteamClient?.Installs?.OpenUninstallWizard?.([appid], CLIENT, false);
  }
  async function downloadAll() {
    window.SteamClient?.Downloads?.EnableAllDownloads?.(true, CLIENT);
    await queueItems(items.filter(waiting));
  }
  function navParent(el) {
    try {
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      for (let f = key && el[key]; f; f = f.return) {
        const v = f.tag === 10 && f.memoizedProps?.value;
        if (v && v.Tree && typeof v.Tree.BUseVirtualFocus === "function") { const ctx = f.type?._context ?? f.type; if (ctx) return { ctx: ctx.Provider ?? ctx, value: v }; }
      }
    } catch {
    }
    return null;
  }
  function iconButton(btnClass, tip, icon, onClick, opts = {}) {
    const Tip = findToolTip();
    const nav = opts.nav ? navParent(opts.nav) : null;
    const Btn = nav && MILLENNIUM_API.DialogButton ? MILLENNIUM_API.DialogButton : "button";
    const wrap = (el) => nav && !opts.noWrap ? window.SP_REACT.createElement(nav.ctx, { value: nav.value }, el) : el;
    const btn = window.SP_REACT.createElement(
      Btn,
      {
        type: "button",
        role: "button",
        className: btnClass + (opts.danger ? " da-danger" : ""),
        title: Tip ? void 0 : tip,
        style: opts.dim ? { opacity: 0.4 } : void 0,
        onClick: (e) => {
          e?.stopPropagation?.();
          onClick();
        },
        ...nav ? { onOKActionDescription: tip, children: window.SP_REACT.createElement("span", { style: { display: "contents" }, dangerouslySetInnerHTML: { __html: icon } }) } : { dangerouslySetInnerHTML: { __html: icon } }
      }
    );
    return wrap(Tip ? window.SP_REACT.createElement(Tip, { toolTipContent: tip }, btn) : btn);
  }
  var mounts = new Map();
  var trashHosts = new Set();
  function unmount(host) {
    const m = mounts.get(host);
    if (!m) return;
    try {
      m.root.unmount();
    } catch {
    }
    m.container.remove();
    mounts.delete(host);
  }
  function ensureMount(host, id, place) {
    let m = mounts.get(host);
    if (m && (!m.container.isConnected || m.id !== id)) {
      unmount(host);
      m = void 0;
    }
    if (!m) {
      const container = place();
      m = { root: ReactDOM.createRoot(container), container, key: "", id };
      mounts.set(host, m);
    }
    return m;
  }
  function render(m, key, element) {
    if (m.key === key) return;
    m.key = key;
    m.root.render(element());
  }
  function ensureBar(d) {
    const page = d.querySelector(C("DownloadsPage"));
    if (!page) return null;
    let bar = d.querySelector(".da-bar");
    // Big Picture's status strip covers the top 40px of the page; keep the first card clear of it
    if (page.firstElementChild && page.firstElementChild.style.marginTop !== "44px") page.firstElementChild.style.marginTop = "44px";
    const active = sectionByTitle(d, "Active")?.querySelector(C("SectionItem"));
    const row = active ?? page.querySelector(C("SectionItem"));
    if (!row) {
      bar?.remove();
      return null;
    }
    const host = row.querySelector(C("SectionItemButtons") + " " + C("Buttons")) ?? row;
    if (!bar || bar.parentElement !== host) {
      bar?.remove();
      bar = d.createElement("div");
      bar.className = "da-bar";
      host.append(bar);
    }
    bar.classList.toggle("da-over", row === active); // a running download has text where the bar sits
    const kids = [...bar.children], sorted = kids.slice().sort((x, y) => Number(x.style.order) - Number(y.style.order));
    if (kids.some((k, i) => k !== sorted[i])) sorted.forEach((k) => bar.append(k));
    return bar;
  }
  function headerSlot(d) {
    const gear = d.querySelector(C("DownloadsPage") + " " + C("SettingsButton"));
    const bar = gear ? null : ensureBar(d);
    return { gear, bar };
  }
  function ensureBarControls(d) {
    const { gear, bar } = headerSlot(d);
    const key = slotKey(d, "bctl");
    if (!bar || gear) return void unmount(key);
    const anchor = bar.parentElement;
    const m = ensureMount(key, "bctl", () => {
      const container = d.createElement("div");
      container.className = "da-bslot";
      container.style.order = "1";
      bar.append(container);
      return container;
    });
    const base = "DialogButton _DialogLayout Secondary Focusable da-bpm";
    const dimAll = !items.some(waiting) && !items.some(inQueue);
    const showSort = sortEnabled();
    const dimSort = queuedCount() < 2;
    const nav = navParent(anchor);
    render(m, "c" + dimAll + showSort + dimSort + (nav ? "n" : ""), () => {
      const R = window.SP_REACT;
      const kids = [];
      if (showSort) kids.push(R.createElement(R.Fragment, { key: "s" }, iconButton(base, "Sort queue: smallest first", SORT_ICON, sortQueue, { dim: dimSort, nav: anchor })));
      kids.push(R.createElement(R.Fragment, { key: "a" }, iconButton(base, "Download all", DOWNLOAD_ALL_ICON, downloadAll, { dim: dimAll, nav: anchor })));
      return R.createElement("div", { className: "da-brow", style: { display: "flex", gap: "12px" } }, ...kids);
    });
  }
  function ensureTopButton(d) {
    const { gear, bar } = headerSlot(d);
    if (bar) return;
    if (!gear) return;
    const m = ensureMount(gear || bar, "top" + (bar ? "b" : ""), () => {
      const container = d.createElement("div");
      if (bar) { container.className = "da-bslot"; container.style.order = "2"; bar.append(container); return container; }
      container.style.cssText = "position:absolute;top:20px;right:62px;width:30px;height:30px;z-index:5";
      gear.after(container);
      return container;
    });
    const dim = !items.some(waiting) && !items.some(inQueue);
    const cls = (gear?.querySelector("button")?.className ?? "DialogButton _DialogLayout Secondary Focusable") + (bar ? " da-bpm" : "");
    render(m, "dim" + dim + (bar && navParent(bar.parentElement) ? "n" : ""), () => iconButton(cls, "Download all", DOWNLOAD_ALL_ICON, downloadAll, { dim, nav: bar ? (bar.parentElement) : void 0 }));
  }
  var slotKey = (d, name) => d["__da_" + name] ??= {};
  function ensureSortButton(d) {
    const { gear, bar } = headerSlot(d);
    const key = slotKey(d, "sort");
    if (bar) return void unmount(key);
    if (!gear || !sortEnabled()) return void unmount(key);
    const m = ensureMount(key, "sort" + (bar ? "b" : ""), () => {
      const container = d.createElement("div");
      if (bar) { container.className = "da-bslot"; container.style.order = "1"; bar.append(container); return container; }
      container.style.cssText = "position:absolute;top:20px;right:98px;width:30px;height:30px;z-index:5";
      gear.after(container);
      return container;
    });
    const dim = queuedCount() < 2;
    const cls = (gear?.querySelector("button")?.className ?? "DialogButton _DialogLayout Secondary Focusable") + (bar ? " da-bpm" : "");
    render(m, "dim" + dim + (bar && navParent(bar.parentElement) ? "n" : ""), () => iconButton(cls, "Sort queue: smallest first", SORT_ICON, sortQueue, { dim, nav: bar ? (bar.parentElement) : void 0 }));
  }
  function ensureTotals(d) {
    const { gear, bar } = headerSlot(d);
    const key = slotKey(d, "totals");
    const t = queueTotals();
    if ((!gear && !bar) || !totalsEnabled() || !t.count) return void unmount(key);
    const right = sortEnabled() ? 142 : 106;
    const m = ensureMount(key, "totals" + right + (bar ? "b" : ""), () => {
      const container = d.createElement("div");
      if (bar) { container.className = "da-totals da-btotals"; container.style.order = "0"; bar.append(container); return container; }
      container.className = "da-totals";
      container.style.right = right + "px";
      gear.after(container);
      return container;
    });
    let text = t.left || !t.unknown ? formatBytes(t.left) + (t.unknown ? "+" : "") + " left" : "Calculating\u2026";
    if (t.eta) text += " \xB7 ~" + formatDuration(t.eta);
    const short = diskEnabled() && freeSpace && t.left > freeSpace.free;
    const warn = short ? "Needs " + formatBytes(t.left) + " but only " + formatBytes(freeSpace.free) + " free" + (freeSpace.drive ? " on " + freeSpace.drive : "") : "";
    render(m, text + "|" + warn, () => window.SP_REACT.createElement(window.SP_REACT.Fragment, null, window.SP_REACT.createElement("span", null, text), warn && window.SP_REACT.createElement("span", { className: "da-warn" }, "\u26A0 " + warn)));
  }
  function navNode(el) {
    try {
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      for (let f = key && el[key]; f; f = f.return) {
        const v = f.tag === 10 && f.memoizedProps?.value;
        if (v && v.Tree && typeof v.BTakeFocus === "function") return v;
      }
    } catch {
    }
    return null;
  }

  // Big Picture: moving inside a row. The row's own focus panel gets one rule for it. Handlers on the buttons did not work
  // well: Steam replaces a node's properties on every redraw (each second for a running download) and tries its own
  // left/right first. An override of this method survives redraws.
  //            sort | download all      (only in the row that holds the bar)
  //   row | trash | Steam's buttons      left to right, as they are on screen
  const linkedPanels = new Set();
  const UP = 9, DOWN = 10, LEFT = 11, RIGHT = 12;
  function moveInRow(panel, row, dir) {
    const at = row.ownerDocument.activeElement;
    const middle = (el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
    const all = [...row.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0 && navNode(b)).sort((a, b) => middle(a) - middle(b));
    const bar = all.filter((b) => b.closest(".da-bar")), line = all.filter((b) => !b.closest(".da-bar"));
    const nearest = (list) => list.slice().sort((a, b) => Math.abs(middle(a) - middle(at)) - Math.abs(middle(b) - middle(at)))[0];
    const go = (b) => { (b ? navNode(b) : panel).BTakeFocus(1); return true; };
    const holds = (b) => b === at || b.contains(at);
    const inBar = bar.findIndex(holds), i = line.findIndex(holds);
    if (inBar >= 0) {
      if (dir === LEFT || dir === RIGHT) { const b = bar[inBar + (dir === LEFT ? -1 : 1)]; return b ? go(b) : true; }
      return dir === DOWN ? go(nearest(line)) : false;
    }
    if (dir === UP) return bar.length ? go(i < 0 ? bar[0] : nearest(bar)) : false;
    if (dir === RIGHT) return i < 0 ? (line[0] || bar[0] ? go(line[0] ?? bar[0]) : false) : line[i + 1] ? go(line[i + 1]) : true;
    if (dir === LEFT) return i < 0 ? false : go(line[i - 1]);
    return false;
  }
  function linkRow(row) {
    const holder = row.querySelector(C("SectionItemButtons")) ?? row.querySelector(".da-bar"), first = holder?.querySelector("button");
    let panel = first && navNode(first);
    while (panel && !(panel.m_Properties?.focusable && panel.Element?.contains(holder))) panel = panel.Parent;
    if (!panel || linkedPanels.has(panel)) return;
    const own = panel.BTryInternalNavigation;
    if (typeof own !== "function") return;
    panel.BTryInternalNavigation = function (dir, ...rest) {
      try {
        if (row.isConnected && moveInRow(panel, row, dir)) return true;
      } catch {
      }
      return own.call(this, dir, ...rest);
    };
    linkedPanels.add(panel);
  }
  function unlinkRows() {
    linkedPanels.forEach((panel) => { delete panel.BTryInternalNavigation; });
    linkedPanels.clear();
  }
  function ensureTrashButtons(d) {
    // the bar sits in a row (any kind, also a finished one), and is only reached through that row's links
    const barRow = d.querySelector(".da-bar")?.closest(C("SectionItem"));
    if (barRow) linkRow(barRow);
    if (!trashEnabled()) {
      trashHosts.forEach(unmount);
      trashHosts.clear();
      return;
    }
    // Unscheduled rows: next to the X on desktop; Big Picture (no gear button) hides that place, so there it goes at the end
    const bpm = !d.querySelector(C("DownloadsPage") + " " + C("SettingsButton"));
    for (const [title, mode] of [["Active", "active"], ["Up Next", "upnext"], ["Unscheduled", bpm ? "upnext" : "unsched"]]) {
      sectionByTitle(d, title)?.querySelectorAll(C("SectionItem")).forEach((row) => {
        const buttons = row.querySelector(C("SectionItemButtons") + " " + C("Buttons"));
        const appid = rowAppId(row);
        const first = buttons?.firstElementChild;
        if (!buttons || !first || !appid) return;
        const base = buttons.querySelector("button")?.className ?? "DialogButton _DialogLayout Secondary Focusable";
        const cls = mode === "active" ? base : base + " da-x";
        trashHosts.add(buttons);
        linkRow(row);
        const m = ensureMount(buttons, appid + mode, () => {
          const host = d.createElement("div");
          if (mode === "active") {
            host.className = first.className;
            host.style.marginRight = "12px";
            buttons.prepend(host);
          } else if (mode === "upnext") {
            host.style.cssText = "display:inline-flex;width:36px;height:36px;align-items:center;margin-left:4px";
            buttons.append(host);
          } else {
            host.style.cssText = "display:flex;align-items:center";
            const slot = buttons.children[1];
            slot ? slot.append(host) : buttons.append(host);
          }
          return host;
        });
        const upd = isUpdate(appid);
        render(m, "x" + upd + (navParent(buttons) ? "n" : ""), () => iconButton(cls, upd ? "Cancel update" : "Cancel and delete", TRASH_ICON, () => cancelAndDelete(appid), { danger: mode === "active", nav: buttons }));
      });
    }
  }
  function ensureStyle(d) {
    const sig = C("DownloadsPage") + C("SectionItem") + C("AutoUpdate");
    const old = d.getElementById(STYLE_ID);
    if (old && old.dataset.sig === sig) return;
    old?.remove();
    const s = d.createElement("style");
    s.id = STYLE_ID;
    s.dataset.sig = sig;
    s.textContent = [
      ".DownloadsPage .AutoUpdate { display: none !important; }",
      ".da-totals { position: absolute; top: 20px; height: 30px; display: flex; align-items: center; gap: 12px; font-size: 13px; color: #8b929a; white-space: nowrap; pointer-events: none; z-index: 5; }",
      ".da-totals .da-warn { color: #e8a33d; font-weight: bold; }",
      ".da-bar { position: absolute; top: 93px; right: 8px; z-index: 5; display: flex; justify-content: flex-end; align-items: center; gap: 12px; }",
      ".da-bar.da-over { top: 10px; }",
      ".da-bar .da-bslot { display: flex; align-items: center; }",
      ".da-bar button.da-bpm { width: 30px !important; height: 30px !important; min-width: 0 !important; padding: 5px !important; box-sizing: border-box !important; } .da-bar button.da-bpm svg { width: 100%; height: 100%; }",
      ".da-bar button.da-bpm:hover, .da-bar button.da-bpm:focus, .da-bar button.da-bpm:focus-visible { background: #fff !important; color: #14171c !important; opacity: 1 !important; outline: 2px solid #fff; outline-offset: 2px; }",
      ".da-bar .da-btotals { position: static; pointer-events: auto; }",
      ".da-menu { position: fixed; z-index: 99999; min-width: 220px; padding: 4px 0; background: #23262e; color: #dcdedf; border: 1px solid rgba(255,255,255,0.12); border-radius: 3px; box-shadow: 0 6px 24px rgba(0,0,0,0.6); font-size: 14px; user-select: none; }",
      ".da-menu .da-item { padding: 8px 16px; cursor: default; white-space: nowrap; }",
      ".da-menu .da-item:hover { background: #3d4450; color: #fff; }",
      ".da-menu .da-item.da-red { color: #e55; }",
      ".da-menu .da-sep { height: 1px; margin: 4px 0; background: rgba(255,255,255,0.12); }",
      // Row trash buttons: the X's 12px icon size, hidden until the row is hovered
      ".DownloadsPage button.da-x, .DownloadsPage button.da-x:enabled, .DownloadsPage button.da-x:hover, .DownloadsPage button.da-x:enabled:hover, .DownloadsPage button.da-x:enabled:active:hover { width: 12px !important; height: 12px !important; opacity: 0; transition: opacity 0.2s ease-in-out; }",
      ".DownloadsPage .SectionItem:hover button.da-x, .DownloadsPage .SectionItem:focus-within button.da-x { opacity: 1; }",
      ".DownloadsPage button.da-x:focus { background: #fff !important; color: #14171c !important; outline: 2px solid #fff; outline-offset: 2px; } .DownloadsPage button.da-x:focus svg, .DownloadsPage button.da-x:focus svg * { color: #14171c !important; fill: #14171c !important; }",
      ".DownloadsPage button.da-danger { background: #b83232 !important; color: #fff !important; }",
      ".DownloadsPage button.da-danger:not(:hover):not(:focus) svg, .DownloadsPage button.da-danger:not(:hover):not(:focus) svg * { color: #fff !important; fill: #fff !important; }",
      ".DownloadsPage button.da-danger:hover, .DownloadsPage button.da-danger:focus-visible { background: #fff !important; color: #14171c !important; }"
    ].join("\n").replace(/\.DownloadsPage\b/g, C("DownloadsPage")).replace(/\.AutoUpdate\b/g, C("AutoUpdate")).replace(/\.SectionItem\b/g, C("SectionItem"));
    d.head.append(s);
  }
  function menuEntries() {
    const sc = window.SteamClient;
    const head = items.find((i) => inQueue(i) && i.queue_index === 0);
    const out = [];
    if (head) {
      const running = !!head.active && !head.paused;
      out.push(running ? { label: "Pause downloads", run: () => sc?.Downloads?.EnableAllDownloads?.(false, CLIENT) } : { label: "Resume downloads", run: () => sc?.Downloads?.EnableAllDownloads?.(true, CLIENT) });
    }
    if (items.some(waiting)) out.push({ label: "Download all", run: downloadAll });
    if (sortEnabled() && queuedCount() > 1) out.push({ label: "Sort queue: smallest first", run: sortQueue });
    if (head) {
      out.push("sep", { label: "Cancel download", run: () => cancelDownload(head.appid) });
      if (trashEnabled() && !isUpdate(head.appid)) out.push({ label: "Cancel and delete", run: () => cancelAndDelete(head.appid), red: true });
    }
    if (!out.length) out.push({ label: "Nothing in the download queue", run: () => {
    } });
    return out;
  }
  var closeMenu = null;
  var menuDocs = new Map();
  function openNativeMenu(target, x, y) {
    const { showContextMenu, Menu, MenuItem, MenuSeparator } = MILLENNIUM_API;
    if (!showContextMenu || !Menu || !MenuItem) return false;
    const h = window.SP_REACT.createElement;
    const rows = menuEntries().map(
      (e, n) => e === "sep" && MenuSeparator ? h(MenuSeparator, { key: n }) : e === "sep" ? null : h(MenuItem, { key: n, onSelected: e.run }, e.label)
    );
    try {
      showContextMenu(h(Menu, { label: "Downloads" }, ...rows), { preventDefault() {
      }, stopPropagation() {
      }, currentTarget: target, clientX: x, clientY: y });
      return true;
    } catch (err) {
      note("native menu failed " + err);
      return false;
    }
  }
  function openMenu(d, x, y, target) {
    closeMenu?.();
    if (openNativeMenu(target, x, y)) return;
    const menu = d.createElement("div");
    menu.className = "da-menu";
    for (const e of menuEntries()) {
      const row = d.createElement("div");
      if (e === "sep") row.className = "da-sep";
      else {
        row.className = "da-item" + (e.red ? " da-red" : "");
        row.textContent = e.label;
        row.addEventListener("click", () => {
          closeMenu?.();
          e.run();
        });
      }
      menu.append(row);
    }
    d.body.append(menu);
    const w = d.defaultView;
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, w.innerWidth - r.width - 4)) + "px";
    menu.style.top = Math.max(4, Math.min(y - r.height, w.innerHeight - r.height - 4)) + "px";
    const away = (ev) => {
      if (!menu.contains(ev.target)) closeMenu?.();
    };
    const key = (ev) => ev.key === "Escape" && closeMenu?.();
    d.addEventListener("mousedown", away, true);
    d.addEventListener("keydown", key, true);
    w.addEventListener("blur", closeMenu);
    closeMenu = () => {
      d.removeEventListener("mousedown", away, true);
      d.removeEventListener("keydown", key, true);
      w.removeEventListener("blur", closeMenu);
      menu.remove();
      closeMenu = null;
    };
  }
  function ensureContextMenu(d) {
    if (menuDocs.has(d)) return;
    const handler = (e) => {
      const bar = e.target?.closest?.(C("DownloadStatus", true));
      if (!bar) return;
      e.preventDefault();
      e.stopPropagation();
      openMenu(d, e.clientX, e.clientY, bar);
    };
    d.addEventListener("contextmenu", handler, true);
    menuDocs.set(d, handler);
  }
  function removeAll() {
    closeMenu?.();
    menuDocs.forEach((h, d) => d.removeEventListener("contextmenu", h, true));
    menuDocs.clear();
    unlinkRows();
    [...mounts.keys()].forEach(unmount);
    allDocs().forEach((d) => {
      d.getElementById(STYLE_ID)?.remove();
      d.querySelectorAll(".da-bar").forEach((bar) => bar.remove());
      const first = d.querySelector(C("DownloadsPage"))?.firstElementChild;
      if (first?.style.marginTop === "44px") first.style.marginTop = "";
    });
  }
  function tick() {
    track();
    autoQueue();
    if (diskEnabled() && totalsEnabled()) refreshDisk();
    mounts.forEach((m, host) => m.container.isConnected || unmount(host));
    for (const d of allDocs()) {
      if (d.querySelector(C("DownloadStatus", true))) {
        ensureStyle(d);
        ensureContextMenu(d);
      }
      if (!d.querySelector(C("DownloadsPage"))) continue;
      ensureStyle(d);
      ensureBarControls(d);
      ensureTopButton(d);
      ensureSortButton(d);
      ensureTotals(d);
      ensureTrashButtons(d);
    }
  }
  // --- Taskbar progress (backend/taskbar.lua) ---
  // One bar for the whole queue, weighted by download size.
  const setTaskbarProgress = async (data) => {
    const answer = await callBackend("SetTaskbarProgress", data);
    if (!answer.success) throw new Error(answer.error);
  };
  var batch = new Map(); // appid -> size, every game queued since the queue was last empty
  var idleSince = 0;
  var taskbarSent = "";
  var taskbarSentAt = 0;
  function taskbarState(now) {
    const byId = new Map(items.map((i) => [i.appid, i]));
    for (const i of items.filter(inQueue)) batch.set(i.appid, sizeOf(i).total || batch.get(i.appid) || 0);
    let total = 0, done = 0, pending = 0, finished = 0;
    for (const [appid, size] of batch) {
      const i = byId.get(appid);
      if (i?.completed) {
        finished++;
        knownSizes.delete(appid);
        total += size;
        done += size;
      } else if (i && inQueue(i)) {
        pending++;
        const s = sizeOf(i);
        total += s.total;
        done += s.done;
      } else batch.delete(appid); // cancelled or unscheduled
    }
    if (!pending) {
      batch.clear();
      idleSince = 0;
      return { percent: finished ? 100 : -1 };
    }
    const percent = total ? Math.min(99.9, Math.floor(done / total * 1000) / 10) : -1;
    if (overview?.paused) return { percent, paused: true };
    if (overview?.update_appid) idleSince = 0;
    else {
      // queued but nothing is running (e.g. a download that errored): don't leave a stuck bar
      idleSince || (idleSince = now);
      if (now - idleSince > 1e4) return { percent: -1 };
    }
    return { percent };
  }
  async function updateTaskbar() {
    const now = Date.now();
    const state = taskbarState(now); // also when switched off, so the finished part is right when it is switched on again
    const { percent, paused } = taskbarEnabled() ? state : { percent: -1 };
    const key = percent + (paused ? "p" : "");
    // resend now and then: a reopened Steam window gets a fresh taskbar button
    if (key === taskbarSent && (percent < 0 || percent === 100 || now - taskbarSentAt < 5e3)) return;
    if (percent === 100 && taskbarSent === "100") return;
    if (!taskbarSent && now - taskbarSentAt < 5e3) return; // the last call failed: not every second again
    taskbarSent = key;
    taskbarSentAt = now;
    try {
      await setTaskbarProgress({ percent, paused });
    } catch {
      taskbarSent = "";
    }
  }

  const reg = window.SteamClient?.Downloads?.RegisterForDownloadItems?.((_, groups) => {
    items = (groups ?? []).filter((g) => g.remote_client_id === CLIENT).flatMap((g) => g.item_data ?? []);
  });
  const reg2 = window.SteamClient?.Downloads?.RegisterForDownloadOverview?.((o) => {
    if (!o || (o.remote_client_id && o.remote_client_id !== CLIENT)) return;
    overview = o;
  });
  const taskbarTimer = setInterval(updateTaskbar, 1e3);
  const timer = setInterval(tick, 750);
  const giveBack = replaceDownloadTools();
  return () => {
    giveBack();
    clearInterval(taskbarTimer);
    clearInterval(timer);
    setTaskbarProgress({ percent: -1 }).catch(() => {});
    reg?.unregister?.();
    reg2?.unregister?.();
    removeAll();
  };
}

// The Download Tools plugin itself may still be installed and on. It hands out its own off switch as window.__downloadAllCleanup__:
// use that, now or when it starts after us, so nothing is queued or shown twice. Its files and its on/off setting are not touched.
function replaceDownloadTools() {
  const NAME = "__downloadAllCleanup__";
  const turnOff = (cleanup) => {
    if (typeof cleanup !== "function") return;
    console.log(TAG, "Download Tools is part of Steam+ now: stopping the separate plugin");
    try { cleanup(); } catch (e) { console.warn(TAG, "Download Tools", e); }
  };
  turnOff(w[NAME]);
  Object.defineProperty(w, NAME, { configurable: true, get: () => undefined, set: turnOff });
  const mine = Object.getOwnPropertyDescriptor(w, NAME).set;
  return () => { if (Object.getOwnPropertyDescriptor(w, NAME)?.set === mine) delete w[NAME]; }; // stopped twice: it can be theirs again
}
