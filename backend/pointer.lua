-- Hides the mouse pointer inside games while a controller is used (src/game-pointer.js calls PointerTick 10 times a second while a
-- game runs). Nothing touches the game: Windows' own magnifier library hides the pointer for the whole PC, and Windows brings it
-- back by itself when this process ends. Controllers are read directly, because Steam reports no input while a game is in front.
local ffi = require("ffi")
ffi.cdef [[
typedef struct { void* device; unsigned long kind; } SPRAWDEV;
typedef struct { unsigned long size, kind, vendor, product, version; unsigned short page, usage; unsigned long pad[2]; } SPRAWINFO;
typedef struct { uintptr_t internal, internal_high; unsigned long offset, offset_high; void* event; } SPOVERLAPPED;
typedef struct { unsigned long packet; unsigned short buttons; unsigned char lt, rt; short lx, ly, rx, ry; } SPXINPUT;
typedef struct { unsigned long size, usage, pid; uintptr_t heap; unsigned long module, threads, parent; long priority; unsigned long flags; char exe[260]; } SPPROCESS;
typedef struct { long x, y; } SPPOINT;
typedef struct { long l, t, r, b; } SPRECT;
typedef struct { unsigned long size; SPRECT monitor, work; unsigned long flags; } SPMONITOR;
typedef struct { unsigned int size; unsigned long time; } SPLASTINPUT;
unsigned int GetRawInputDeviceList(SPRAWDEV*, unsigned int*, unsigned int);
unsigned int GetRawInputDeviceInfoA(void*, unsigned int, void*, unsigned int*);
void* CreateFileA(const char*, unsigned long, unsigned long, void*, unsigned long, unsigned long, void*);
int ReadFile(void*, void*, unsigned long, unsigned long*, SPOVERLAPPED*);
int GetOverlappedResult(void*, SPOVERLAPPED*, unsigned long*, int);
int CancelIoEx(void*, SPOVERLAPPED*);
int CloseHandle(void*);
unsigned long GetLastError(void);
unsigned long GetTickCount(void);
unsigned char HidD_SetNumInputBuffers(void*, unsigned long);
unsigned char HidD_GetPreparsedData(void*, void**);
unsigned char HidD_FreePreparsedData(void*);
long HidP_GetCaps(void*, unsigned short*);
unsigned long XInputGetState(unsigned long, SPXINPUT*);
void* CreateToolhelp32Snapshot(unsigned long, unsigned long);
int Process32First(void*, SPPROCESS*);
int Process32Next(void*, SPPROCESS*);
int GetCursorPos(SPPOINT*);
int GetLastInputInfo(SPLASTINPUT*);
int GetWindowRect(void*, SPRECT*);
void* MonitorFromWindow(void*, unsigned long);
int GetMonitorInfoA(void*, SPMONITOR*);
long GetWindowLongA(void*, int);
int MagInitialize(void);
int MagUninitialize(void);
int MagShowSystemCursor(int);
]]
local user32, kernel32, hid = ffi.load("user32"), ffi.load("kernel32"), ffi.load("hid")
local bit = require("bit")
local INVALID = ffi.cast("void*", -1)

-- ===== Input: only a real press or stick movement counts, not a connected controller =====
local STICK, TRIGGER, STEP = 40, 30, 8 -- of 128, of 255, and how far a held stick must move again to count again
-- state: { sticks (0-255, middle 128), triggers, buttons }. Answers: is there new input, is a stick held
local function new_input(pad, sticks, triggers, buttons)
    local first, event, held = pad.sticks == nil, false, false
    if first then pad.sticks, pad.triggers, pad.buttons = {}, {}, {} end
    for i, v in ipairs(sticks) do
        local out = math.abs(v - 128) > STICK
        held = held or out
        local last = pad.sticks[i] or 128
        if not out then pad.sticks[i] = 128
        elseif math.abs(v - last) > STEP then pad.sticks[i] = v; event = true end
    end
    for i, v in ipairs(triggers) do
        local down = v > TRIGGER
        if down and not pad.triggers[i] then event = true end
        pad.triggers[i] = down
    end
    for i, v in ipairs(buttons) do
        if bit.band(v, bit.bnot(pad.buttons[i] or 0)) ~= 0 then event = true end
        pad.buttons[i] = v
    end
    return event and not first, held
end

-- PlayStation controllers: Windows' own game controller calls stop working once Steam switches them to their full mode
local PADS = { [0x0ce6] = "ps5", [0x0df2] = "ps5", [0x05c4] = "ps4", [0x09cc] = "ps4", [0x0ba0] = "ps4" }
local HAT = { [0] = 1, 3, 2, 6, 4, 12, 8, 9 } -- direction pad position -> up 1, right 2, down 4, left 8
local function read_report(pad, b, size)
    local at, kind = nil, b[0]
    local full_ps5 = false
    if kind == 0x31 and pad.type == "ps5" then at, full_ps5 = 2, true
    elseif kind == 0x11 and pad.type == "ps4" then at = 3
    elseif kind == 0x01 then at, full_ps5 = 1, pad.type == "ps5" and not pad.bluetooth end
    if not at or size < at + 9 then return false, false end
    local btn, trig = full_ps5 and at + 7 or at + 4, full_ps5 and at + 4 or at + 7
    local hat = HAT[bit.band(b[btn], 15)] or 0
    -- the last byte also holds a counter, and the microphone button is not a game button: only PS and touchpad press
    return new_input(pad, { b[at], b[at + 1], b[at + 2], b[at + 3] }, { b[trig], b[trig + 1] },
        { bit.bor(hat, bit.band(b[btn], 0xf0)), b[btn + 1], bit.band(b[btn + 2], 3) })
end

local pads, next_scan = {}, 0
local size = ffi.new("unsigned long[1]")
local function close_pad(path)
    local pad = pads[path]
    pads[path] = nil
    if pad.pending then
        kernel32.CancelIoEx(pad.handle, pad.overlapped)
        kernel32.GetOverlappedResult(pad.handle, pad.overlapped, size, 1) -- the buffer may only go once Windows is done with it
    end
    kernel32.CloseHandle(pad.handle)
end
local function report_length(handle)
    local data, caps, length = ffi.new("void*[1]"), ffi.new("unsigned short[64]"), 0
    if hid.HidD_GetPreparsedData(handle, data) ~= 0 then
        hid.HidP_GetCaps(data[0], caps)
        length = caps[2]
        hid.HidD_FreePreparsedData(data[0])
    end
    return length
end
local function scan_pads()
    local count = ffi.new("unsigned int[1]")
    user32.GetRawInputDeviceList(nil, count, ffi.sizeof("SPRAWDEV"))
    if count[0] == 0 then return end
    local list = ffi.new("SPRAWDEV[?]", count[0] + 8)
    count[0] = count[0] + 8
    local n = tonumber(user32.GetRawInputDeviceList(list, count, ffi.sizeof("SPRAWDEV")))
    if n > count[0] then return end
    for i = 0, n - 1 do
        if list[i].kind == 2 then
            local info, len = ffi.new("SPRAWINFO"), ffi.new("unsigned int[1]", ffi.sizeof("SPRAWINFO"))
            info.size = ffi.sizeof("SPRAWINFO")
            local ok = tonumber(user32.GetRawInputDeviceInfoA(list[i].device, 0x2000000b, info, len))
            local kind = ok > 0 and ok < 1000 and info.vendor == 0x054c and info.page == 1 and (info.usage == 4 or info.usage == 5) and PADS[tonumber(info.product)]
            if kind then
                local name = ffi.new("char[1024]")
                len[0] = 1024
                user32.GetRawInputDeviceInfoA(list[i].device, 0x20000007, name, len)
                local path = ffi.string(name)
                if path ~= "" and not pads[path] then
                    -- read only and shared, so Steam and the game keep using it as before
                    local handle = kernel32.CreateFileA(path, 0x80000000, 3, nil, 3, 0x40000000, nil)
                    local length = handle ~= INVALID and report_length(handle) or 0
                    if length == 0 then
                        if handle ~= INVALID then kernel32.CloseHandle(handle) end
                    else
                        hid.HidD_SetNumInputBuffers(handle, 256)
                        pads[path] = { length = length, room = length * 16, handle = handle, type = kind, bluetooth = path:lower():find("{00001124", 1, true) ~= nil,
                            buffer = ffi.new("unsigned char[?]", length * 16), overlapped = ffi.new("SPOVERLAPPED") }
                    end
                end
            end
        end
    end
end
-- everything the controllers sent since the last look
local function read_pads()
    local event, held = false, false
    for path, pad in pairs(pads) do
        for _ = 1, 400 do
            if not pad.pending then
                if kernel32.ReadFile(pad.handle, pad.buffer, pad.room, nil, pad.overlapped) == 0 and kernel32.GetLastError() ~= 997 then close_pad(path) break end
                pad.pending = true
            end
            if kernel32.GetOverlappedResult(pad.handle, pad.overlapped, size, 0) == 0 then
                if kernel32.GetLastError() ~= 996 then pad.pending = false; close_pad(path) end
                break
            end
            pad.pending = false
            for at = 0, tonumber(size[0]) - pad.length, pad.length do -- one read can bring several reports
                local e, h = read_report(pad, pad.buffer + at, pad.length)
                event, pad.held = event or e, h
            end
        end
        held = held or pad.held == true
    end
    return event, held
end

-- Xbox controllers, and everything that acts like one
local has_xinput, xinput = pcall(ffi.load, "xinput1_4")
local xpads, xstate = { [0] = {}, {}, {}, {} }, ffi.new("SPXINPUT")
local function read_xinput(look_for_new)
    local event, held = false, false
    if not has_xinput then return event, held end
    for i = 0, 3 do
        if xpads[i].on or look_for_new then -- asking for a missing one is slow
            if xinput.XInputGetState(i, xstate) == 0 then
                local function stick(v) return math.floor(v / 256) + 128 end
                xpads[i].on = true
                local e, h = new_input(xpads[i], { stick(xstate.lx), stick(xstate.ly), stick(xstate.rx), stick(xstate.ry) }, { xstate.lt, xstate.rt }, { xstate.buttons })
                event, held = event or e, held or h
            else xpads[i] = {} end
        end
    end
    return event, held
end

-- ===== Is the window in front a game? =====
local NOT_GAMES = { ["steam.exe"] = true, ["steamwebhelper.exe"] = true, ["gameoverlayui.exe"] = true, ["gameoverlayui64.exe"] = true, ["explorer.exe"] = true }
local known = {} -- process id -> "game" (started by Steam), "no" or "other"
local function process_kind(pid)
    if known[pid] then return known[pid] end
    local all, snapshot = {}, kernel32.CreateToolhelp32Snapshot(2, 0)
    if snapshot == INVALID then return "no" end
    local entry = ffi.new("SPPROCESS")
    entry.size = ffi.sizeof("SPPROCESS")
    local more = kernel32.Process32First(snapshot, entry)
    while more ~= 0 do
        all[tonumber(entry.pid)] = { exe = ffi.string(entry.exe):lower(), parent = tonumber(entry.parent) }
        more = kernel32.Process32Next(snapshot, entry)
    end
    kernel32.CloseHandle(snapshot)
    local kind = "other"
    if not all[pid] or NOT_GAMES[all[pid].exe] then kind = "no"
    else
        local up = all[pid].parent
        for _ = 1, 12 do
            local p = all[up]
            if not p then break end
            if p.exe == "steam.exe" then kind = "game" break end
            up = p.parent
        end
    end
    known[pid] = kind
    return kind
end
-- a game whose launcher closed is no longer linked to Steam: then a borderless window that fills the screen counts
local function fills_screen(hwnd)
    if bit.band(user32.GetWindowLongA(hwnd, -16), 0x00c00000) == 0x00c00000 then return false end -- it has a title bar
    local r, m = ffi.new("SPRECT"), ffi.new("SPMONITOR")
    m.size = ffi.sizeof("SPMONITOR")
    if user32.GetWindowRect(hwnd, r) == 0 or user32.GetMonitorInfoA(user32.MonitorFromWindow(hwnd, 2), m) == 0 then return false end
    return r.l <= m.monitor.l and r.t <= m.monitor.t and r.r >= m.monitor.r and r.b >= m.monitor.b
end
local pid_out = ffi.new("unsigned long[1]")
local function game_in_front()
    local front = user32.GetForegroundWindow()
    if front == nil then return false end
    user32.GetWindowThreadProcessId(front, pid_out)
    local kind = process_kind(tonumber(pid_out[0]))
    return kind == "game" or (kind == "other" and fills_screen(front))
end

-- ===== The pointer =====
local has_mag, mag = pcall(ffi.load, "magnification")
local hidden = false
local function show()
    if not hidden then return end
    mag.MagShowSystemCursor(1)
    mag.MagUninitialize()
    hidden = false
end
local function hide()
    if hidden or not has_mag or mag.MagInitialize() == 0 then return end
    hidden = mag.MagShowSystemCursor(0) ~= 0
    if not hidden then mag.MagUninitialize() end
end

local point, last_input = ffi.new("SPPOINT"), ffi.new("SPLASTINPUT")
last_input.size = ffi.sizeof("SPLASTINPUT")
local anchor, input_time, wait_until = nil, 0, 0

local pointer = {}
function pointer.tick()
    local now = tonumber(kernel32.GetTickCount())
    local scan = now >= next_scan or next_scan - now > 5000
    if scan then next_scan = now + 2000; scan_pads(); known = {} end
    local e1, h1 = read_pads()
    local e2, h2 = read_xinput(scan)
    local input, held = e1 or e2, h1 or h2
    if not game_in_front() then
        show()
        anchor, wait_until = nil, 0
        return { success = true, hidden = false, game = false, input = input }
    end
    if user32.GetCursorPos(point) ~= 0 then
        local x, y = tonumber(point.x), tonumber(point.y)
        user32.GetLastInputInfo(last_input)
        local used = tonumber(last_input.time) ~= input_time -- not changed: the game itself put the pointer somewhere else
        input_time = tonumber(last_input.time)
        if not anchor or not used then anchor = { x, y }
        elseif math.abs(x - anchor[1]) + math.abs(y - anchor[2]) >= 3 then
            anchor = { x, y }
            show()
            -- a stick that moves the pointer (Steam's mouse layouts) needs to see it, also while pressing a button
            wait_until = now + (held and 10000 or 400)
        end
    end
    if input and now >= wait_until then hide() end
    return { success = true, hidden = hidden, game = true, input = input }
end
function pointer.stop()
    show()
    for path in pairs(pads) do close_pad(path) end
    xpads, anchor, next_scan = { [0] = {}, {}, {}, {} }, nil, 0
    return { success = true }
end
return pointer
