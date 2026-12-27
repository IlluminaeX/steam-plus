# Steam+

(Used to be called Functional Steam. See [Moving from Functional Steam](#moving-from-functional-steam).)

A [Millennium](https://steambrew.app) plugin for Steam. One plugin, many small fixes for parts of Steam that don't work the way they should. Each fix is independent. It also has a few extras: tools for the Downloads page, an achievement unlocker and an option to block Steam updates.

## Fixes

1. **Collections page:** long collection names are shrunk to fit their card.
2. **Store and community pages:** the address line is a real text box. Edit it, press Enter or Send to load, or use Copy. Anything that isn't a Steam address searches the Steam store for games. Non-Steam links show "Invalid Steam link" and are never opened.
3. **Steam Settings:** a search box that jumps to the setting you want.
4. **Big Picture:** no more black screen when you Alt+Tab back to it while a game is running.
5. **Big Picture Settings:** the same search box. Press Y / triangle (or `/`, Ctrl+F on a keyboard) to open it.
6. **Big Picture on-screen keyboard:** uses the full window width.
7. **Controller low-battery notification:** names the controller (the custom name you set in Steam, otherwise the generic one). It is styled like the "Controller Connected" toast, with an orange outline at 15% and red at 5%, on desktop and in Big Picture.
8. **Game right-click menu:** one Collections submenu replaces "Add to" and "Remove from". Click a collection to add the game; collections it is already in are greyed, with a red X that removes it (mouse only). In Big Picture they get a green checkmark, and selecting one removes the game from it.
9. **Big Picture, keyboard and controller input:** works right away again after you switch to another program and back, and after a store page took the input. No click needed.
10. **Big Picture and the in-game overlay:** the mouse pointer hides while you use a controller and returns when you move the mouse. The same goes for games (PlayStation 4 and 5 controllers, and Xbox controllers), except games that draw their own pointer. You can turn it off, or pick games to skip, in the settings.
11. **In-game overlay size:** follows the Big Picture UI scale, also when you change it during a game and when the game was started from the desktop.
12. **Big Picture:** no more blank page when you open a game and go back, or when you leave a store page with the back button of your mouse, and the last rows of the Settings list can be clicked and reached with a controller.
13. **Achievement pages:** a "Hide global stats" switch that hides how many players have each achievement (moved here from the Vintage Fog theme).
14. **Reloading Steam's interface:** no more "Save As" window (for a file such as "PS5") and missing Steam window after a theme or plugin change, when you had used Big Picture before.
15. **Leaving Big Picture:** the desktop window no longer shows Big Picture's library page sometimes (a workaround for [a Millennium bug](https://github.com/SteamClientHomebrew/Millennium/issues/1073), until it is fixed there).

## Extras

- **Lock and unlock achievements:** buttons on a game's achievements page for one achievement or all of them, plus reset, stats editing, backup and restore. With a controller, press X / square on an achievement. This uses [SamRewritten](https://github.com/PaulCombal/SamRewritten), a separate free program (GPLv3) that Steam+ downloads when you ask for it, about 36 MB. Changing achievements is at your own risk; some games and sites frown on it.
- **Goldberg achievements:** achievements you earn, or already earned, in a game that runs through the Goldberg emulator are unlocked in Steam too. Only for games on your account. Needs SamRewritten.
- **Downloads:** a Download All button, automatic queueing of Scheduled and Unscheduled games, trash buttons that cancel a download (an update is only cancelled, the game stays installed), queue totals (size left and time) with a disk-space warning, sorting by smallest first, a right-click menu on the downloads bar at the bottom, and the download progress on Steam's taskbar button (can be switched off in the settings). All of it works with a controller in Big Picture. This was the separate Download Tools plugin; see [Moving from Download Tools](#moving-from-download-tools).
- **Block Steam updates:** off by default. Steam keeps its current version from the next start on. It makes a `steam.cfg` file that doesn't trigger Millennium's warning, and turning it off removes the file again. Turn it off before you update Millennium.

You find the settings under Steam+ in Millennium's plugin settings.

## Install

1. Install Millennium.
2. Download `steam-plus.zip` from the latest release and extract it into `<Steam>\millennium\plugins\`, so you end up with `plugins\steam-plus\plugin.json`.
3. Restart Steam and enable "Steam+" in Millennium's plugin list.

## Moving from Functional Steam

1. Install Steam+ as above and enable it. It turns the old Functional Steam plugin off by itself, so nothing runs twice.
2. Delete the old folder `plugins\functional-steam` when you like. Nothing in it is needed; it had no settings.

## Moving from Download Tools

Its features are part of Steam+ now and your settings carry over. While both are enabled, Steam+ stops the separate plugin at every start, so nothing runs twice. Turn Download Tools off in Millennium's plugin list, and delete its folder when you like.

## Build from source

```
node build.mjs
```

This joins `src/` into `.millennium/Dist/index.js` and `webkit.js`. No `npm install` needed.

## Notes

- Windows only. English Steam client only (the settings search index is generated from Steam's English text).
- It hooks into Steam's UI, so a Steam update may need a fix.
