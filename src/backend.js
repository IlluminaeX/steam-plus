// Calls to the plugin's Lua backend (backend/main.lua), and the plugin's own on/off settings.
// Every backend function takes one JSON string named payload and answers with a JSON string.
async function callBackend(method, data) {
  try {
    const raw = await w.Millennium.callServerMethod(pluginName, method, { payload: JSON.stringify(data ?? {}) });
    const answer = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (answer && typeof answer === "object") return answer;
  } catch (e) { /* falls through */ }
  return { success: false, error: "Steam+ could not reach its backend. Restart Steam and try again." };
}

const SETTINGS_KEY = "steam-plus.settings";
const SETTINGS_DEFAULT = { unlockButtons: true, goldbergSync: true, hideGamePointer: true, pointerSkip: {} };
function readSettings() {
  try { return { ...SETTINGS_DEFAULT, ...JSON.parse(w.localStorage.getItem(SETTINGS_KEY) || "{}") }; } catch (e) { return { ...SETTINGS_DEFAULT }; }
}
function saveSetting(name, value) {
  w.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(), [name]: value }));
}
