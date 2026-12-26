// Steam+ used to be called Functional Steam. When both are installed the old one is turned off, so nothing runs twice.
const OLD_PLUGIN = "functional-steam";
async function turnOldPluginOff() {
  if (pluginName === OLD_PLUGIN) return;
  try {
    const answer = await w.Millennium.callServerMethod("core", "Core_FindAllPlugins");
    const old = (typeof answer === "string" ? JSON.parse(answer) : answer)?.find?.((p) => p?.data?.name === OLD_PLUGIN);
    if (!old?.enabled) return;
    console.log(TAG, "turning off the old Functional Steam plugin");
    await w.Millennium.callServerMethod("core", "Core_ChangePluginStatus", { pluginJson: JSON.stringify([{ plugin_name: OLD_PLUGIN, enabled: false }]) });
  } catch (e) {
    console.warn(TAG, "could not turn off the old plugin", e);
  }
}
