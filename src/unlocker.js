// Feature 13: Lock / Unlock buttons on a game's achievements page, and a menu with the rest of what SamRewritten can do
// (unlock all, lock all, reset, edit stats, back up and restore). The work is done by SamRewritten's command line program,
// which the backend downloads after the user agrees. With a controller: X / square on an achievement opens the same menu.
const UNLOCK_CSS = `
.sp-ach { flex: 0 0 auto; align-self: center; min-width: 76px; height: 30px; margin: 0; padding: 0 12px; box-sizing: border-box; font: inherit; font-size: 13px; font-weight: 600;
  color: #fff; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.2); border-radius: 6px; cursor: pointer; }
.sp-ach:hover { background: rgba(255,255,255,.24); }
.sp-ach:disabled { opacity: .45; cursor: default; }
.sp-ach-icon { display: flex; align-items: center; justify-content: center; min-width: 0; width: 34px; height: 34px; padding: 0; }
.sp-ach-icon svg { width: 18px; height: 18px; display: block; }
.sp-ach-icon.sp-unlock { color: rgb(125, 220, 150); } /* Vintage Fog's green (as the Collections checkmark) and red */
.sp-ach-icon.sp-lock { color: #e5484d; }
.sp-ach-menu { min-width: 0; height: 36px; margin-left: 4px; }
`;
const UNLOCK_X_BUTTON = 3;
// the icon shows what a click does: closed padlock = lock, open padlock = unlock
const padlock = (shackle) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="11" width="15" height="10" rx="2" fill="currentColor"/><path d="${shackle}"/></svg>`;
const LOCK_ICON = padlock("M8 11V7a4 4 0 0 1 8 0v4");
const UNLOCK_ICON = padlock("M8 11V6.5a4 4 0 0 1 7.8-1.3");
const samLists = new Map(); // app id -> { items, promise, tries, retryAt }: a failed list is asked again at retryAt

const samAsk = (title, text, ok, cancel) => new Promise((resolve) => {
  const M = w.MILLENNIUM_API;
  M.showModal(w.SP_REACT.createElement(M.ConfirmModal, { strTitle: title, strDescription: text, strOKButtonText: ok, strCancelButtonText: cancel, onOK: () => resolve(true), onCancel: () => resolve(false) }), samAskWindow(), { strTitle: title });
});
// the window the question belongs to: Big Picture when it is open, else the main window
const samAskWindow = () => {
  const s = w.SteamUIStore?.m_WindowStore;
  return (s?.GamepadUIMainWindowInstance ?? s?.SteamUIWindows?.[0])?.m_BrowserWindow;
};
const samTell = (title, text) => {
  const M = w.MILLENNIUM_API;
  M.showModal(w.SP_REACT.createElement(M.ConfirmModal, { strTitle: title, strDescription: text, bAlertDialog: true }), samAskWindow(), { strTitle: title });
};

let samReady = null; // installed or not, once known
async function samEnsure() {
  if (samReady) return true;
  const status = await callBackend("SamStatus");
  if (!status.success) { samTell("Achievements", status.error); return false; }
  if (status.installed) return (samReady = true);
  if (!(await samAsk("Download SamRewritten?", `Unlocking achievements is done by SamRewritten ${status.version}, a free open source program. It is downloaded once from its GitHub page (36 MB).`, "Download"))) return false;
  const done = await callBackend("SamInstall");
  if (!done.success) samTell("SamRewritten", done.error);
  return (samReady = !!done.success);
}

async function samList(app, fresh) {
  const have = samLists.get(app);
  if (have && !fresh) return have.promise;
  const entry = { items: have?.items };
  entry.promise = callBackend("Sam", { app, action: "list" }).then((r) => {
    if (r.success) entry.items = r.items;
    else { // 2, 4, 8 ... at most 60 seconds
      entry.tries = (have?.tries ?? 0) + 1;
      entry.retryAt = Date.now() + Math.min(60, 2 ** entry.tries) * 1000;
      console.warn(TAG, "achievement list", app, r.error);
    }
    return r;
  });
  samLists.set(app, entry);
  return entry.promise;
}

// Steam learns about the change from SamRewritten; ask for the page's data again so it shows
function refreshAchievements(app) {
  samList(String(app), true);
  try { achievementsRefetch(Number(app)); } catch (e) { console.warn(TAG, "refresh achievements", e); }
}
function achievementsRefetch(app) {
  for (const client of samQueryClients()) client.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).toLowerCase().includes("achievement") });
}
// react-query's client, found through the React tree of each window
function samQueryClients() {
  const found = new Set();
  for (const { doc } of steamWindows()) {
    const root = [...doc.querySelectorAll("div")].find((e) => Object.keys(e).some((k) => k.startsWith("__reactFiber")));
    let f = root && root[Object.keys(root).find((k) => k.startsWith("__reactFiber"))];
    for (; f; f = f.return) {
      const c = f.memoizedProps?.client ?? f.memoizedProps?.value;
      if (typeof c?.invalidateQueries === "function") found.add(c);
    }
  }
  return found;
}

async function samDo(app, action, extra) {
  if (!(await samEnsure())) return false;
  const r = await callBackend("Sam", { app, action, ...extra });
  if (!r.success) samTell("Achievements", r.error);
  else if (action !== "backup" && action !== "open") refreshAchievements(app);
  return r.success;
}

async function samToggle(app, item) {
  if (item.is_achieved && !(await samAsk("Lock this achievement?", `"${item.name}" becomes locked again in Steam. The date you got it is lost.`, "Lock"))) return false;
  return samDo(app, item.is_achieved ? "lock" : "unlock", { ids: [item.id] });
}

async function samAll(app, lock) {
  if (!(await samEnsure())) return;
  const r = await samList(app, true);
  if (!r.success) return samTell("Achievements", r.error);
  const items = r.items.filter((a) => a.is_achieved === lock && !a.permission);
  if (!items.length) return samTell("Achievements", lock ? "There is nothing to lock." : "Everything is already unlocked.");
  const text = lock ? `${items.length} achievements become locked again in Steam. The dates you got them are lost. Stats stay as they are.` : `${items.length} achievements are unlocked in Steam. Everyone who can see your profile can see this.`;
  if (await samAsk(lock ? "Lock all achievements?" : "Unlock all achievements?", text, lock ? "Lock all" : "Unlock all")) samDo(app, lock ? "lock" : "unlock", { ids: items.map((a) => a.id) });
}

function SamStats({ app, closeModal }) {
  const React = w.SP_REACT, M = w.MILLENNIUM_API, h = React.createElement;
  const [state, setState] = React.useState({ text: "Loading..." });
  const values = React.useRef({});
  React.useEffect(() => {
    callBackend("Sam", { app, action: "stats" }).then((r) => {
      const stats = r.success ? r.items.map((i) => Object.values(i)[0]) : [];
      setState(!r.success ? { text: r.error } : stats.length ? { stats } : { text: "This game has no stats." });
    });
  }, []);
  const current = (s) => String(s.int_value ?? s.float_value ?? s.original_value);
  async function save() {
    const changed = (state.stats || []).filter((s) => values.current[s.id] !== undefined && values.current[s.id] !== current(s));
    const failed = [];
    for (const s of changed) if (!(await callBackend("Sam", { app, action: "setstat", stat: s.id, value: values.current[s.id].trim() })).success) failed.push(s.display_name || s.id);
    if (changed.length) refreshAchievements(app);
    if (failed.length) samTell("Stats", "Steam did not accept: " + failed.join(", "));
  }
  return h(M.ConfirmModal, { strTitle: "Edit stats", strOKButtonText: "Save", onOK: save, onCancel: closeModal, closeModal },
    state.text ? h("div", null, state.text) : h("div", { style: { maxHeight: "55vh", overflowY: "auto" } }, state.stats.map((s) => h(M.TextField, {
      key: s.id, label: (s.display_name || s.id) + (s.is_increment_only ? " (can only go up)" : ""), defaultValue: current(s), disabled: !!s.permission,
      onChange: (e) => { values.current[s.id] = e.target.value; },
    }))));
}

// { app, item } -> Steam's own right-click menu, so mouse, keyboard and controller all work in it
async function samMenu(app, item, where) {
  if (!(await samEnsure())) return;
  const React = w.SP_REACT, M = w.MILLENNIUM_API, h = React.createElement;
  const entry = (key, text, onSelected) => h(M.MenuItem, { key, onSelected }, text);
  M.showContextMenu(h(M.Menu, { label: "Achievements" },
    item && !item.permission ? entry("one", `${item.is_achieved ? "Lock" : "Unlock"} "${item.name}"`, () => samToggle(app, item)) : null,
    entry("all", "Unlock all", () => samAll(app, false)),
    entry("none", "Lock all", () => samAll(app, true)),
    entry("stats", "Edit stats...", () => M.showModal(h(SamStats, { app }), samAskWindow(), { strTitle: "Edit stats" })),
    entry("reset", "Reset achievements and stats...", async () => {
      if (await samAsk("Reset this game?", "Every achievement is locked and every stat goes back to its starting value. Save a backup first if you may want them back.", "Reset")) samDo(app, "reset");
    }),
    entry("backup", "Save a backup", async () => { if (await samDo(app, "backup")) samTell("Backup saved", "Restore backup puts the achievements and stats back as they are now."); }),
    entry("restore", "Restore backup...", async () => {
      if (await samAsk("Restore the backup?", "The achievements and stats go back to how they were in the last backup of this game.", "Restore")) samDo(app, "restore");
    }),
    entry("open", "Open SamRewritten", () => samDo(app, "open")),
  ), where);
}

function watchUnlocker(doc) {
  const win = doc.defaultView;
  const inst = steamWindows().find((s) => s.doc === doc)?.key;
  if (!inst || !w.SP_REACT || !w.MILLENNIUM_API?.showContextMenu) return () => {};
  const style = doc.createElement("style");
  style.textContent = UNLOCK_CSS;
  doc.head.appendChild(style);
  const pageApp = () => /\/app\/(\d+)\/achievements/.exec(inst.m_history?.location?.pathname || "")?.[1];
  const clear = () => doc.querySelectorAll(".sp-ach").forEach((b) => b.remove());

  // which achievement a row shows: by name, and by picture when several have the same name
  function rowItem(row, items) {
    const name = row.querySelector("h1")?.textContent.trim();
    const same = items.filter((a) => a.name.trim() === name);
    if (same.length < 2) return same[0];
    const text = row.textContent;
    const hash = /([0-9a-f]{40})/.exec(row.querySelector("img")?.src || "")?.[1];
    const exact = same.filter((a) => (!a.description || text.includes(a.description)) && (!hash || `${a.icon_normal}${a.icon_locked}`.includes(hash)));
    return exact.length === 1 ? exact[0] : null; // still not sure: no button is better than the wrong one
  }

  function button(text, extra, onClick) {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "sp-ach " + extra;
    b.textContent = text;
    for (const type of ["mousedown", "mouseup", "pointerdown"]) b.addEventListener(type, (e) => e.stopPropagation());
    b.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); onClick(b, e); });
    return b;
  }

  function draw() {
    const app = pageApp();
    if (!app || !readSettings().unlockButtons) return clear();
    // before SamRewritten is installed only the menu button shows; it offers the download
    const sw = [...doc.querySelectorAll('[role="switch"]')].find((s) => /Global Stats$/.test(s.previousElementSibling?.textContent.trim() || ""));
    const bar = sw?.parentElement?.parentElement;
    if (bar && !bar.querySelector(".sp-ach-menu")) bar.append(button("Unlocker", "sp-ach-menu", (b) => samMenu(pageApp(), null, b)));
    if (samReady === null) { samReady = false; callBackend("SamStatus").then((s) => {
      if (s.success) { samReady = !!s.installed; if (samReady) queue(); }
      else setTimeout(() => { if (!samReady) samReady = null; }, 5000); // no answer is not "not installed": ask again
    }); }
    if (!samReady) return;
    const list = samLists.get(app);
    if (!list) return void samList(app).then(queue);
    if (list.retryAt && Date.now() >= list.retryAt) samList(app, true).then(queue);
    if (!list.items) return;
    for (const row of doc.querySelectorAll("[data-tableindex]")) {
      const line = row.firstElementChild;
      const item = line && rowItem(row, list.items);
      const old = line?.querySelector(":scope > .sp-ach");
      const state = item && !item.permission ? item.id + "|" + item.is_achieved : "";
      if (old?.dataset.state === state) continue;
      old?.remove();
      if (!state) continue;
      const b = button("", "sp-ach-icon " + (item.is_achieved ? "sp-lock" : "sp-unlock"), async () => {
        b.disabled = true;
        if (!(await samToggle(app, item))) b.disabled = false;
      });
      b.innerHTML = item.is_achieved ? LOCK_ICON : UNLOCK_ICON;
      b.title = item.is_achieved ? "Lock" : "Unlock";
      b.setAttribute("aria-label", `${b.title} "${item.name}"`);
      b.dataset.state = state;
      line.append(b);
    }
  }
  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    win.requestAnimationFrame(() => { queued = false; try { draw(); } catch (e) { console.warn(TAG, "unlocker", e); } });
  };
  const mo = new win.MutationObserver(() => { if (pageApp()) queue(); });
  mo.observe(doc.body, { childList: true, subtree: true });
  const timer = setInterval(() => { if (pageApp()) queue(); }, 1000); // a finished list, a changed setting

  // controller: X / square on a selected achievement opens the menu for it
  let reg = null;
  if (inst === w.SteamUIStore.m_WindowStore.GamepadUIMainWindowInstance) {
    reg = w.FocusNavController?.SetCatchAllGamepadInput((btn, isDown, isRepeat) => {
      if (btn !== UNLOCK_X_BUTTON || !isDown || isRepeat || !readSettings().unlockButtons) return false;
      const app = pageApp();
      if (!app || inst.VirtualKeyboardManager?.m_bIsInlineVirtualKeyboardOpen?.Value) return false;
      const focused = doc.activeElement;
      const row = focused?.closest?.("[data-index]")?.querySelector("[data-tableindex]");
      if (!row) return false;
      samMenu(app, rowItem(row, samLists.get(app)?.items || []), row);
      return true;
    });
  }
  queue();
  return () => {
    clearInterval(timer);
    mo.disconnect();
    try { reg?.Unregister(); } catch (e) {}
    clear();
    style.remove();
  };
}
