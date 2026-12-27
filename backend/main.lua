-- Steam+ backend: the few things the Steam UI cannot do itself. Every function takes one JSON string (payload) and answers with a
-- JSON string. The frontend calls them through src/backend.js.
if jit then jit.off() end

local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local fs = require("fs")
local utils = require("utils")
local ffi = require("ffi")

local function reply(t) return json.encode(t) end
local function fail(message) return reply({ success = false, error = tostring(message) }) end
local function args(payload)
    local ok, data = pcall(json.decode, payload or "{}")
    return ok and type(data) == "table" and data or {}
end
-- one broken call must never take the backend down
local function guarded(fn)
    return function(payload)
        local ok, result = pcall(fn, args(payload))
        if ok then return result end
        logger:error(tostring(result))
        return fail(result)
    end
end
local function read_all(path)
    local f = io.open(path, "rb")
    if not f then return nil end
    local text = f:read("*a")
    f:close()
    return text
end
local function write_all(path, text)
    local f, err = io.open(path, "wb")
    if not f then return false, err end
    f:write(text)
    f:close()
    return true
end

-- ===== Lost keyboard / controller focus (src/bpm-focus.js) =====
-- After another window closes, Windows puts Big Picture in front but leaves the focus on its outer frame instead of the page
-- inside it, so no key or button reaches Steam until a mouse click. This hands the focus to the page that is on top.
ffi.cdef [[
typedef void* SPHWND;
typedef struct { unsigned long cbSize, flags; SPHWND active, focus, capture, menu, move, caret; long l, t, r, b; } SPGUI;
SPHWND GetForegroundWindow(void);
int GetWindowTextW(SPHWND, wchar_t*, int);
SPHWND FindWindowExA(SPHWND, SPHWND, const char*, const char*);
int IsWindowVisible(SPHWND);
unsigned long GetWindowThreadProcessId(SPHWND, unsigned long*);
int GetGUIThreadInfo(unsigned long, SPGUI*);
int AttachThreadInput(unsigned long, unsigned long, int);
SPHWND SetFocus(SPHWND);
unsigned long GetCurrentThreadId(void);
int WideCharToMultiByte(unsigned int, unsigned long, const wchar_t*, int, char*, int, const char*, int*);
void* ShellExecuteA(SPHWND, const char*, const char*, const char*, const char*, int);
]]
local user32, kernel32 = ffi.load("user32"), ffi.load("kernel32")

local function window_title(hwnd)
    local wide = ffi.new("wchar_t[256]")
    local n = user32.GetWindowTextW(hwnd, wide, 256)
    if n <= 0 then return "" end
    local text = ffi.new("char[1024]")
    local size = kernel32.WideCharToMultiByte(65001, 0, wide, n, text, 1024, nil, nil)
    return ffi.string(text, size)
end

RestoreFocus = guarded(function(a)
    local front = user32.GetForegroundWindow()
    if front == nil or not a.title or window_title(front) ~= a.title then return reply({ success = true, state = "not in front" }) end
    local info = ffi.new("SPGUI")
    info.cbSize = ffi.sizeof("SPGUI")
    if user32.GetGUIThreadInfo(0, info) == 0 then return reply({ success = true, state = "unknown" }) end
    if info.focus ~= nil and info.focus ~= front then return reply({ success = true, state = "fine" }) end
    -- the visible page that is on top (child windows come back top to bottom)
    local page, child = nil, nil
    repeat
        child = user32.FindWindowExA(front, child, "CefBrowserWindow", nil)
        if child ~= nil and user32.IsWindowVisible(child) ~= 0 then
            local inner = user32.FindWindowExA(child, nil, "Chrome_WidgetWin_1", nil)
            if inner ~= nil and user32.IsWindowVisible(inner) ~= 0 then page = inner end
        end
    until child == nil or page ~= nil
    if page == nil then return reply({ success = true, state = "no page" }) end
    local me = kernel32.GetCurrentThreadId()
    local front_thread = user32.GetWindowThreadProcessId(front, nil)
    local page_thread = user32.GetWindowThreadProcessId(page, nil)
    user32.AttachThreadInput(me, front_thread, 1)
    user32.AttachThreadInput(me, page_thread, 1)
    user32.SetFocus(page)
    user32.AttachThreadInput(me, page_thread, 0)
    user32.AttachThreadInput(me, front_thread, 0)
    return reply({ success = true, state = "restored" })
end)

-- ===== Pointer in games (src/game-pointer.js) =====
local pointer
local function pointer_part()
    pointer = pointer or dofile(fs.join(utils.get_backend_path(), "pointer.lua"))
    return pointer
end
PointerTick = guarded(function() return reply(pointer_part().tick()) end)
PointerStop = guarded(function() return reply(pointer and pointer.stop() or { success = true }) end)

-- ===== Download progress on the taskbar (src/downloads.js) =====
-- Loaded on first use. When it can't be loaded, that is remembered: the frontend asks again every few seconds during a download.
local taskbar, taskbar_error
SetTaskbarProgress = guarded(function(a)
    if not taskbar and not taskbar_error then
        local ok, result = pcall(dofile, fs.join(utils.get_backend_path(), "taskbar.lua"))
        if ok then taskbar = result else
            taskbar_error = tostring(result)
            logger:error("taskbar: " .. taskbar_error)
        end
    end
    if not taskbar then return fail(taskbar_error) end
    return reply({ success = true, shown = taskbar.set_progress(tonumber(a.percent) or -1, a.paused == true) })
end)

-- ===== Block Steam updates (settings page) =====
-- steam.cfg with "DisableDownloads=enable" sets the same switch inside steam.exe as the well-known BootStrapperInhibitAll line.
-- Millennium shows a warning at every start for that one, but not for this one. Turning it off removes the file.
local UPDATE_LINE = "DisableDownloads=enable"
local function cfg_path()
    local steam = millennium.steam_path()
    if not steam or steam == "" then error("Steam folder not found") end
    return fs.join(steam, "steam.cfg")
end
local function blocks_updates(line)
    local l = line:lower()
    return not l:match("^%s*#") and l:find("enable", 1, true) ~= nil and (l:find("disabledownloads", 1, true) or l:find("bootstrapperinhibitall", 1, true)) ~= nil
end
-- every line of steam.cfg that has nothing to do with updates (normally none)
local function split_cfg()
    local blocked, rest = false, {}
    for line in ((read_all(cfg_path()) or "") .. "\n"):gmatch("(.-)\r?\n") do
        if blocks_updates(line) then blocked = true
        elseif line:match("%S") and not line:lower():find("bootstrapperinhibit", 1, true) then rest[#rest + 1] = line end
    end
    return blocked, rest
end

GetUpdateBlock = guarded(function()
    return reply({ success = true, blocked = (split_cfg()) })
end)

SetUpdateBlock = guarded(function(a)
    local _, rest = split_cfg()
    if a.blocked then rest[#rest + 1] = UPDATE_LINE end
    if #rest == 0 then
        if fs.exists(cfg_path()) then
            local ok, err = os.remove(cfg_path())
            if not ok then return fail(err) end
        end
    else
        local ok, err = write_all(cfg_path(), table.concat(rest, "\r\n") .. "\r\n")
        if not ok then return fail(err) end
    end
    return reply({ success = true, blocked = (split_cfg()) })
end)

-- ===== Achievements: SamRewritten (src/unlocker.js) =====
local SAM_VERSION = "1.6.9"
local function data_dir() return fs.join(utils.getenv("LOCALAPPDATA") or utils.getenv("TEMP"), "SteamPlus") end
local function sam_dir() return fs.join(data_dir(), "SamRewritten-" .. SAM_VERSION) end
local function sam_exe(name) return fs.join(sam_dir(), "SamRewritten-windows-x86_64", name) end

SamStatus = guarded(function()
    return reply({ success = true, installed = fs.exists(sam_exe("samrewritten-cli.exe")) == true, version = SAM_VERSION })
end)

SamInstall = guarded(function()
    local script = fs.join(utils.get_backend_path(), "install-sam.ps1")
    local out, code = utils.exec('powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' .. script .. '" -Target "' .. sam_dir() .. '" 2>&1')
    if code ~= 0 or not fs.exists(sam_exe("samrewritten-cli.exe")) then return fail("The download failed: " .. tostring(out or ""):sub(1, 300)) end
    return reply({ success = true })
end)

-- text that goes on a command line: always quoted, and nothing that could end the quotes or be expanded by cmd
local function quoted(value)
    value = tostring(value)
    if value == "" or #value > 300 or value:find('[%c"%%]') or value:sub(-1) == "\\" then error("This name can't be used: " .. value, 0) end
    return '"' .. value .. '"'
end
local function app_id(value)
    local id = tostring(value or ""):match("^%d+$")
    if not id then error("No game was given", 0) end
    return id
end
local function sam(command)
    if not fs.exists(sam_exe("samrewritten-cli.exe")) then error("SamRewritten is not installed yet", 0) end
    local out, code = utils.exec('""' .. sam_exe("samrewritten-cli.exe") .. '" --stealth ' .. command .. ' 2>nul"')
    return code == 0, out or ""
end
local REFUSED = "Steam refused. The game has to be on this Steam account, and Steam has to be online."

-- { app, action = list | stats | unlock | lock | reset | setstat | backup | restore, ids, stat, value }
Sam = guarded(function(a)
    local app, action = app_id(a.app), a.action
    if action == "list" or action == "stats" then
        local ok, out = sam((action == "list" and "list-achievements " or "list-statistics ") .. app)
        if not ok then return fail(REFUSED) end
        return '{"success":true,"items":' .. out .. "}"
    elseif action == "unlock" or action == "lock" then
        -- a Windows command line has a length limit: many achievements go in several runs
        local list, size = {}, 0
        local function flush()
            if #list == 0 then return true end
            local ok = sam(action .. " " .. app .. " " .. table.concat(list, " "))
            list, size = {}, 0
            return ok
        end
        for _, id in ipairs(a.ids or {}) do
            local q = quoted(id)
            if size + #q > 6000 and not flush() then return fail(REFUSED) end
            list[#list + 1] = q
            size = size + #q + 1
        end
        if not flush() then return fail(REFUSED) end
        return reply({ success = true })
    elseif action == "reset" then
        if not sam("lock-all " .. app) then return fail(REFUSED) end
        return reply({ success = true })
    elseif action == "setstat" then
        local value = tostring(a.value or "")
        if not value:match("^%-?%d+%.?%d*$") then return fail("That is not a number") end
        if not sam("set-stat " .. app .. " " .. quoted(a.stat) .. " " .. value) then return fail("Steam did not accept the new value") end
        return reply({ success = true })
    elseif action == "backup" then
        local ok, out = sam("export " .. app)
        if not ok then return fail(REFUSED) end
        local dir = fs.join(data_dir(), "backups")
        fs.create_directories(dir)
        local saved, err = write_all(fs.join(dir, app .. ".json"), out)
        if not saved then return fail(err) end
        return reply({ success = true })
    elseif action == "restore" then
        local file = fs.join(data_dir(), "backups", app .. ".json")
        if not fs.exists(file) then return fail("There is no backup of this game yet") end
        if not sam("import --app-id " .. app .. ' "' .. file .. '"') then return fail(REFUSED) end
        return reply({ success = true })
    elseif action == "open" then
        ffi.load("shell32").ShellExecuteA(nil, "open", sam_exe("samrewritten.exe"), "--auto-open=" .. app, fs.join(sam_dir(), "SamRewritten-windows-x86_64"), 1)
        return reply({ success = true })
    end
    return fail("Unknown action")
end)

-- ===== Goldberg (src/goldberg-sync.js) =====
-- { games = { ["<app id>"] = { ids of earned achievements } } }. A file is only read again when it changed.
local goldberg_seen = {}
GoldbergEarned = guarded(function()
    local games = {}
    for _, folder in ipairs({ "GSE Saves", "Goldberg SteamEmu Saves" }) do
        local root = fs.join(utils.getenv("APPDATA") or "", folder)
        for _, entry in ipairs(fs.exists(root) and fs.list(root) or {}) do
            if entry.is_directory and entry.name:match("^%d+$") then
                local file = fs.join(root, entry.name, "achievements.json")
                local text = read_all(file)
                if text then
                    local seen = goldberg_seen[file]
                    if not seen or seen.text ~= text then
                        local ids = {}
                        local ok, data = pcall(json.decode, text)
                        if not ok then ids = nil end -- caught while the game was writing it: try again next time
                        for id, info in pairs(ok and type(data) == "table" and data or {}) do
                            if type(info) == "table" and info.earned == true then ids[#ids + 1] = id end
                        end
                        if ids then seen = { text = text, ids = ids }; goldberg_seen[file] = seen end
                    end
                    if seen and #seen.ids > 0 then
                        local all = games[entry.name] or {}
                        for _, id in ipairs(seen.ids) do all[#all + 1] = id end
                        games[entry.name] = all
                    end
                end
            end
        end
    end
    return reply({ success = true, games = games })
end)

return {
    on_load = function()
        logger:info("Steam+ backend loaded")
        millennium.ready()
    end,
    on_frontend_loaded = function() end,
    on_unload = function()
        if pointer then pcall(pointer.stop) end
        if taskbar then pcall(taskbar.cleanup) end
    end,
}
