// Feature 14: achievements earned in a game that runs through Goldberg are unlocked in Steam right away, also the ones that were
// earned before. Uses the unlocker (unlocker.js), so it needs SamRewritten to be installed and the game to be on this account.
// Every achievement is handed over once: one that is locked again by hand afterwards stays locked.
const GOLDBERG_DONE_KEY = "steam-plus.goldberg";
const GOLDBERG_RETRY_MS = 10 * 60 * 1000;

function startGoldbergSync() {
  let busy = false;
  const waitUntil = {}; // app id -> time of the next try, after Steam refused
  const readDone = () => { try { return JSON.parse(w.localStorage.getItem(GOLDBERG_DONE_KEY) || "{}"); } catch (e) { return {}; } };

  async function sync() {
    if (busy || !readSettings().goldbergSync || !w.appStore) return;
    busy = true;
    try {
      const answer = await callBackend("GoldbergEarned");
      if (!answer.success) return;
      for (const [app, earned] of Object.entries(answer.games || {})) {
        const done = readDone();
        const fresh = earned.filter((id) => !(done[app] || []).includes(id));
        if (!fresh.length || Date.now() < (waitUntil[app] || 0)) continue;
        if (!w.appStore.GetAppOverviewByAppID(Number(app))) continue; // not in this account's library
        if (!(await callBackend("SamStatus")).installed) return;
        waitUntil[app] = Date.now() + GOLDBERG_RETRY_MS;
        const list = await callBackend("Sam", { app, action: "list" });
        if (!list.success) continue;
        const known = new Map(list.items.map((a) => [a.id, a]));
        const locked = fresh.filter((id) => known.has(id) && !known.get(id).is_achieved);
        if (locked.length && !(await callBackend("Sam", { app, action: "unlock", ids: locked })).success) continue;
        delete waitUntil[app];
        w.localStorage.setItem(GOLDBERG_DONE_KEY, JSON.stringify({ ...readDone(), [app]: [...new Set([...(done[app] || []), ...fresh])] }));
        if (locked.length) { console.log(TAG, "Goldberg:", locked.length, "achievement(s) unlocked in Steam for", app); refreshAchievements(app); }
      }
    } catch (e) {
      console.warn(TAG, "goldberg-sync", e);
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(sync, 3000);
  return () => clearInterval(timer);
}
