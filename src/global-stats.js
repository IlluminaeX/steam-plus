// Fix 12: "Show Global Stats" on achievements pages becomes "Hide Global Stats" and starts off, so global stats are shown by
// default. Steam's own switch is turned on once when it appears and drawn mirrored: its "on" (stats shown) looks off.
// Moved here from the Vintage Fog theme, which still colours switches marked data-vf-hide-switch, so that name stays.
// The same file runs in Steam's windows and (through webkit.js) on community pages.
const GLOBAL_STATS_CSS = `
[data-vf-hide-switch] { transform: scaleX(-1); }
[data-vf-hide-switch] > :first-child::before { display: none !important; }
[data-vf-hide-switch][aria-checked="true"] > :first-child { background: rgba(255,255,255,.14) !important; }
[data-vf-hide-switch][aria-checked="false"] > :first-child { background: #1a9fff !important; }
`;

function watchGlobalStats(doc) {
  const win = doc.defaultView;
  const style = doc.createElement("style");
  style.textContent = GLOBAL_STATS_CSS;
  (doc.head || doc.documentElement).appendChild(style);
  function update() {
    for (const sw of doc.querySelectorAll('[role="switch"]')) {
      const label = sw.previousElementSibling;
      if (!label || !/^(Show|Hide) Global Stats$/.test(label.textContent.trim())) continue;
      if (!sw.hasAttribute("data-vf-hide-switch")) sw.setAttribute("data-vf-hide-switch", ""); // an attribute: React rewrites the class list
      if (label.textContent !== "Hide Global Stats") label.textContent = "Hide Global Stats";
      // __vfDefaulted: also set by older versions of the theme, so the two never both click
      if (!sw.__vfDefaulted) { sw.__vfDefaulted = true; if (sw.getAttribute("aria-checked") === "false") sw.click(); }
    }
  }
  // runs before the next paint, so the switch never shows unmirrored first
  const mo = new win.MutationObserver(update);
  mo.observe(doc.body, { childList: true, subtree: true });
  update();
  return () => {
    mo.disconnect();
    style.remove();
    for (const sw of doc.querySelectorAll("[data-vf-hide-switch]")) {
      sw.removeAttribute("data-vf-hide-switch");
      const label = sw.previousElementSibling;
      if (label?.textContent === "Hide Global Stats") label.textContent = "Show Global Stats";
    }
  };
}
