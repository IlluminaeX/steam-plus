// Steam+ in Millennium's settings: block Steam updates (feature 15), and the achievement options.
function SteamPlusSettings() {
  const React = w.SP_REACT, M = w.MILLENNIUM_API, h = React.createElement;
  const [settings, setSettings] = React.useState(readSettings());
  const [blocked, setBlocked] = React.useState(null);
  const [sam, setSam] = React.useState(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    callBackend("GetUpdateBlock").then((r) => (r.success ? setBlocked(r.blocked) : setError(r.error)));
    callBackend("SamStatus").then((r) => r.success && setSam(r.installed ? "installed" : "missing"));
  }, []);
  const change = (name) => (value) => { saveSetting(name, value); setSettings(readSettings()); };
  const skip = settings.pointerSkip;
  const setSkip = (id, name) => { const next = { ...skip }; if (name) next[id] = name; else delete next[id]; change("pointerSkip")(next); };
  const games = (w.collectionStore?.localGamesCollection?.allApps ?? []).filter((a) => !skip[a.appid]).map((a) => ({ data: a.appid, label: a.display_name })).sort((a, b) => a.label.localeCompare(b.label));
  async function block(value) {
    setBlocked(value);
    const r = await callBackend("SetUpdateBlock", { blocked: value });
    setError(r.success ? "" : r.error);
    if (!r.success) setBlocked(!value);
  }
  async function install() {
    setSam("busy");
    const r = await callBackend("SamInstall");
    samReady = !!r.success;
    setError(r.success ? "" : r.error);
    setSam(r.success ? "installed" : "missing");
  }
  // Millennium's ToggleField is Steam's old control with its own grey box, which themes leave alone: a switch in a normal row instead
  const toggle = ({ key, label, description, ...rest }) => h(M.Field, { key, label, description, disabled: rest.disabled }, h(M.Toggle, rest));
  return h(React.Fragment, null, h(M.DialogControlsSection, null,
    toggle({ label: "Block Steam updates", description: "Steam stays on the version you have now. Works from the next time Steam starts. Turn it off again before you update Millennium: new Millennium versions need the newest Steam.", value: !!blocked, disabled: blocked === null, onChange: block }),
    toggle({ label: "Hide the mouse pointer in games", description: "Hides it when you use a controller in a game, and shows it again when you move the mouse. Games that draw their own pointer keep it.", value: settings.hideGamePointer, onChange: change("hideGamePointer") }),
    settings.hideGamePointer ? h(M.Field, { label: "Never hide the pointer in", description: "Pick a game to leave alone.", childrenContainerWidth: "fixed" },
      h(M.Dropdown, { rgOptions: games, selectedOption: null, strDefaultLabel: "Choose a game", onChange: (o) => setSkip(o.data, o.label) })) : null,
    settings.hideGamePointer ? Object.entries(skip).map(([id, name]) => h(M.Field, { key: id, label: name, indentLevel: 1, childrenContainerWidth: "min" }, h(M.DialogButton, { onClick: () => setSkip(id) }, "Remove"))) : null,
    toggle({ label: "Lock and unlock achievements", description: "Adds buttons to a game's achievements page. With a controller, press X / square on an achievement.", value: settings.unlockButtons, onChange: change("unlockButtons") }),
    toggle({ label: "Unlock Goldberg achievements in Steam", description: "Achievements you earn, or already earned, in a game that runs through Goldberg are unlocked in Steam too. Only for games on your account.", value: settings.goldbergSync, onChange: change("goldbergSync") }),
    h(M.Field, { label: "SamRewritten", description: "The free program that changes achievements. Both options above need it.", childrenContainerWidth: "min" },
      sam === "installed" ? "Installed" : h(M.DialogButton, { disabled: sam !== "missing", onClick: install }, sam === "busy" ? "Downloading..." : "Download (36 MB)")),
    error ? h("div", { style: { color: "#ff7a6b", padding: "10px 0" } }, error) : null,
  ),
  // downloads.js: its settings have their own keys, from when it was a separate plugin
  h(M.DialogControlsSection, null,
    h(M.DialogControlsSectionHeader, null, "Downloads"),
    DOWNLOAD_OPTIONS.map((o) => toggle({ key: o.key, label: o.label, description: o.description, value: flag(o.key)(), onChange: (on) => { setFlag(o.key)(on); setSettings(readSettings()); } })),
  ));
}

function settingsPage() {
  const React = w.SP_REACT;
  if (!React || !w.MILLENNIUM_API?.Toggle) return undefined;
  const Icon = w.MILLENNIUM_API.IconsModule?.Settings;
  return { title: "Steam+", icon: Icon ? React.createElement(Icon, null) : React.createElement("span", null, "S+"), content: React.createElement(SteamPlusSettings, null) };
}
