// Fix 8: a game's right-click menu has two submenus, "Add to" and "Remove from". They become ONE "Collections" submenu:
// collections the game is not in add it on click, collections it is in are greyed with a red X that removes it (in Big Picture: a checkmark, and selecting the row removes it). Steam's own
// menu items (and their add/remove actions, which also cover a multi-selection) are reused. Ported from the Game Tags plugin.
const CM_KEY = "steam-plus-collections";
let cmUsers = 0;
let cmUndo = null;
let cmToolTip = null;

function cmGetToolTip() {
  if (cmToolTip) return cmToolTip;
  try {
    const m = w.MILLENNIUM_API.findModuleByExport((e) => typeof e === "function" && String(e).includes("tool-tip-source") && String(e).includes("toolTipContent"));
    cmToolTip = Object.values(m ?? {}).find((v) => typeof v === "function" && String(v).includes("toolTipContent") && String(v).includes('className:"tool-tip-source"')) ?? null;
  } catch (e) {}
  return cmToolTip;
}

// Rows of collections the game is already in are inert (no hover highlight); only the X inside is live. Class names are
// Steam's hashed ones, looked up by their readable name.
function cmCss() {
  const map = w.MILLENNIUM_API.findClassModule?.((m) => typeof m?.contextMenuItem === "string" && typeof m?.contextMenuContents === "string");
  const items = ["contextMenuItem", ...(map?.contextMenuItem ?? "").split(" ").filter(Boolean)].map((c) => "." + CSS.escape(c));
  const list = (suffixes) => items.flatMap((c) => suffixes.map((s) => c + ":has(.fs-applied)" + s)).join(", ");
  return (
    list(["", ":hover", ":focus", ".Focused"]) + " { background: transparent !important; box-shadow: none !important; outline: none !important; } " +
    list([""]) + " { pointer-events: none !important; cursor: default !important; } " +
    ".fs-xwrap, .tool-tip-source:has(> .fs-x) { margin-left: -20px; margin-right: 6px; flex: 0 0 14px; } " +
    ".fs-x { transition: background-color 0.12s, transform 0.12s; } .fs-x:hover { background: #ff6b63 !important; transform: scale(1.12); }"
  );
}

const cmKids = (el) => {
  const c = el?.props?.children;
  return Array.isArray(c) ? c : c ? [c] : [];
};

// Rewrites Steam's menu items array in place. Returns false (and changes nothing) for any other array.
function cmCombine(menuItems) {
  const { MenuGroup } = w.MILLENNIUM_API;
  if (!MenuGroup || !Array.isArray(menuItems) || menuItems.some((item) => item?.key === CM_KEY)) return false;
  const addIndex = menuItems.findIndex((el) => cmKids(el).some((k) => k?.key === "add-all-to-new"));
  if (addIndex === -1) return false;
  const removeIndex = menuItems.findIndex((el) => cmKids(el).some((k) => String(k?.key ?? "").startsWith("remove-from-")));
  const removers = new Map();
  if (removeIndex !== -1) {
    for (const k of cmKids(menuItems[removeIndex])) {
      const key = String(k?.key ?? "");
      if (key.startsWith("remove-from-")) removers.set(key.slice("remove-from-".length), k);
    }
  }
  const React = w.SP_REACT;
  const h = React.createElement;
  const ToolTip = cmGetToolTip();
  // Big Picture: a controller cannot reach the X, so there the row gets a checkmark and selecting it removes the game
  const bigPicture = !!w.SteamUIStore?.m_WindowStore?.GamepadUIMainWindowInstance;
  const children = cmKids(menuItems[addIndex]).map((item) => {
    const key = String(item?.key ?? "");
    if (!key.startsWith("add-to-")) return item; // the separator and "New collection..."
    const id = key.slice("add-to-".length);
    const remover = removers.get(id);
    if (!remover) return React.cloneElement(item, { key: "collection-" + id });
    // already in this collection. With several games selected and only some of them in it, the name still adds the rest.
    const canAdd = !item.props.disabled;
    let removed = false;
    // the menu item can swallow one of these events, so all three remove, once
    const remove = () => {
      if (removed) return;
      removed = true;
      remover.props.onSelected?.();
    };
    const btn = h(
      "span",
      {
        className: "fs-x",
        onMouseDown: remove,
        onPointerDown: remove,
        onClick: remove,
        style: { position: "relative", display: "block", width: 14, height: 14, borderRadius: 4, background: "#e53935", flex: "0 0 14px", cursor: "pointer", pointerEvents: "auto", boxSizing: "border-box" },
      },
      h("svg", { width: 8, height: 8, viewBox: "0 0 10 10", style: { position: "absolute", left: 3, top: 3, width: 8, height: 8, margin: 0, padding: 0, display: "block", pointerEvents: "none" } },
        h("path", { d: "M2 2L8 8M8 2L2 8", stroke: "#fff", strokeWidth: 1.6, strokeLinecap: "round", fill: "none" }))
    );
    const x = bigPicture
      ? h("svg", { className: "fs-check", width: 14, height: 14, viewBox: "0 0 14 14", style: { display: "block", flex: "0 0 14px", marginRight: 8, pointerEvents: "none" } },
          h("path", { d: "M2 7.5L5.5 11L12 3.5", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", style: { stroke: "rgb(125, 220, 150)", fill: "none" } }))
      : ToolTip
      ? h(ToolTip, { toolTipContent: "Remove from collection", direction: "left" }, btn)
      : h("span", { className: "fs-xwrap", title: "Remove from collection", style: { display: "flex" } }, btn);
    // a normal, selectable row in Big Picture: it removes, or adds the rest when only some selected games are in it
    if (bigPicture) {
      return React.cloneElement(
        item,
        { key: "collection-" + id, disabled: false, onSelected: canAdd ? item.props.onSelected : remove },
        h("span", { style: { display: "flex", alignItems: "center", width: "100%" } }, x, h("span", null, item.props.children))
      );
    }
    return React.cloneElement(
      item,
      { key: "collection-" + id, disabled: false, onSelected: canAdd ? item.props.onSelected : () => {} },
      h(
        "span",
        {
          className: canAdd ? undefined : "fs-applied",
          onClick: canAdd ? undefined : (e) => { if (!e.target?.closest?.(".fs-x")) e.stopPropagation(); },
          style: { display: "flex", alignItems: "center", justifyContent: "flex-start", gap: 0, width: "100%", paddingLeft: 8, boxSizing: "border-box" },
        },
        x,
        h("span", { style: canAdd ? undefined : { opacity: 0.4, pointerEvents: "none" } }, item.props.children),
        canAdd ? null : h("style", null, cmCss())
      )
    );
  });
  const localize = (token, fallback) => w.LocalizationManager?.LocalizeString?.(token) || fallback;
  const group = h(MenuGroup, { key: CM_KEY, label: localize("#Menu_Collections", "Collections") }, children);
  // take out Steam's two submenus (the later one first so the earlier index stays right), then put Collections right
  // under Manage, or where "Add to" was if Manage isn't there (kiosk mode)
  [addIndex, removeIndex].filter((i) => i !== -1).sort((a, b) => b - a).forEach((i) => menuItems.splice(i, 1));
  const manageLabel = localize("#GameAction_Manage", "Manage");
  const manageIndex = menuItems.findIndex((el) => el?.props?.label === manageLabel);
  menuItems.splice(manageIndex !== -1 ? manageIndex + 1 : Math.min(addIndex, menuItems.length), 0, group);
  return true;
}

// Try every place the items array can be; cmCombine ignores everything that is not the game menu.
function cmTry(...candidates) {
  let changed = false;
  for (const c of candidates) {
    try {
      if (cmCombine(c) || (Array.isArray(c?.[0]) && cmCombine(c[0]))) changed = true;
    } catch (e) {
      console.warn(TAG, "collections-menu", e);
    }
  }
  return changed;
}

// Patches Steam's library context menu (same component on the desktop and in Big Picture). The "before" patches matter:
// they run ahead of any other plugin's after-patch on the same menu (Game Tags has one that does the same combining).
function cmInstall() {
  const { afterPatch, beforePatch, findModuleByExport, fakeRenderComponent } = w.MILLENNIUM_API ?? {};
  if (!afterPatch || !beforePatch || !w.SP_REACT) return null;
  const module = findModuleByExport((exp) => exp?.toString && exp.toString().includes("().LibraryContextMenu"));
  const component = Object.values(module ?? {}).find((s) => s?.toString?.().includes("navigator:"));
  const LibraryContextMenu = component ? fakeRenderComponent(component)?.type : null;
  if (!LibraryContextMenu?.prototype?.render) return null;
  const patches = [];
  let live = true; // an unpatch that fails (another plugin patched over ours) must still leave our hooks doing nothing
  const tryLive = (...c) => { if (live) cmTry(...c); };
  let innerDone = false;
  const classDone = new WeakSet();
  patches.push(beforePatch(LibraryContextMenu.prototype, "render", function () {
    tryLive(this?.props?.children);
  }));
  patches.push(afterPatch(LibraryContextMenu.prototype, "render", (_args, rendered) => {
    tryLive(rendered?.props?.children);
    if (!innerDone && typeof rendered?.type === "function") {
      innerDone = true;
      patches.push(afterPatch(rendered, "type", (_typeArgs, typeRet) => {
        const proto = typeRet?.type?.prototype;
        if (proto?.render && !classDone.has(proto)) {
          classDone.add(proto);
          patches.push(beforePatch(proto, "render", function () {
            tryLive(this?.props?.children);
          }));
          patches.push(afterPatch(proto, "render", (_a, renderRet) => {
            tryLive(renderRet?.props?.children);
            return renderRet;
          }));
          patches.push(beforePatch(proto, "shouldComponentUpdate", ([nextProps]) => {
            tryLive(nextProps?.children);
          }));
        }
        return typeRet;
      }));
    }
    return rendered;
  }));
  return () => {
    live = false;
    for (const p of patches.reverse()) {
      try { p?.unpatch?.(); } catch (e) { console.warn(TAG, "collections-menu unpatch", e); }
    }
  };
}

// One patch for the whole client, however many windows there are.
function watchCollectionsMenu() {
  cmUsers++;
  if (!cmUndo) cmUndo = cmInstall();
  return () => {
    if (--cmUsers > 0) return;
    cmUndo?.();
    cmUndo = null;
  };
}
