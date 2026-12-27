-- Download progress on Steam's taskbar button (src/downloads.js), from the Download Tools plugin. Uses Windows' ITaskbarList3.
-- FindWindowExA and IsWindowVisible are declared in main.lua.
local ffi = require("ffi")
local bit = require("bit")
ffi.cdef [[
typedef struct { uint32_t a; uint16_t b, c; uint8_t d[8]; } SPGUID;
typedef struct SPTaskbar SPTaskbar;
typedef struct {
  long (*QueryInterface)(SPTaskbar*, const SPGUID*, void**);
  unsigned long (*AddRef)(SPTaskbar*);
  unsigned long (*Release)(SPTaskbar*);
  long (*HrInit)(SPTaskbar*);
  long (*AddTab)(SPTaskbar*, void*);
  long (*DeleteTab)(SPTaskbar*, void*);
  long (*ActivateTab)(SPTaskbar*, void*);
  long (*SetActiveAlt)(SPTaskbar*, void*);
  long (*MarkFullscreenWindow)(SPTaskbar*, void*, int);
  long (*SetProgressValue)(SPTaskbar*, void*, unsigned long long, unsigned long long);
  long (*SetProgressState)(SPTaskbar*, void*, int);
} SPTaskbarVtbl;
struct SPTaskbar { SPTaskbarVtbl* vtbl; };
int FlashWindow(void*, int);
long CoInitializeEx(void*, unsigned long);
long CoCreateInstance(const SPGUID*, void*, unsigned long, const SPGUID*, void**);
]]
local user32, ole32 = ffi.load("user32"), ffi.load("ole32")
local NOPROGRESS, NORMAL, PAUSED = 0, 2, 8

local function check(name, hr)
    if hr < 0 then error(string.format("%s failed: 0x%08X", name, bit.band(hr, 0xffffffff)), 0) end
end

local CLSID_TaskbarList = ffi.new("SPGUID", { 0x56FDF344, 0xFD6D, 0x11D0, { 0x95, 0x8A, 0x00, 0x60, 0x97, 0xC9, 0xA0, 0x90 } })
local IID_ITaskbarList3 = ffi.new("SPGUID", { 0xEA1AFB91, 0x9E28, 0x4B86, { 0x90, 0xE9, 0x9E, 0x9F, 0x8A, 0x5E, 0xEF, 0xAF } })
check("CoInitializeEx", ole32.CoInitializeEx(nil, 2)) -- 1 = this thread was already set up
local out = ffi.new("void*[1]")
check("CoCreateInstance", ole32.CoCreateInstance(CLSID_TaskbarList, nil, 1, IID_ITaskbarList3, out))
local bar = ffi.cast("SPTaskbar*", out[0])
local hr = bar.vtbl.HrInit(bar)
if hr < 0 then bar.vtbl.Release(bar) end
check("HrInit", hr)

-- Steam keeps several hidden windows with the same title: only the visible one has a taskbar button
-- Desktop mode, else Big Picture
local function steam_window()
    for _, title in ipairs({ "Steam", "Steam Big Picture Mode" }) do
        local hwnd = nil
        repeat
            hwnd = user32.FindWindowExA(nil, hwnd, nil, title)
            if hwnd ~= nil and user32.IsWindowVisible(hwnd) ~= 0 then return hwnd end
        until hwnd == nil
    end
end

-- 0 up to 100: progress (tenths count; yellow when paused). 100: finished, no bar and a flash. Below 0: no bar.
-- The bar is only about 25 pixels wide, so the first percents of a big download would be invisible: it starts at a tenth of the width.
local function set_progress(percent, paused)
    local hwnd = steam_window()
    if not hwnd then return false end
    if percent < 0 or percent >= 100 then
        check("SetProgressState", bar.vtbl.SetProgressState(bar, hwnd, NOPROGRESS))
        if percent >= 100 then user32.FlashWindow(hwnd, 1) end
    else
        check("SetProgressState", bar.vtbl.SetProgressState(bar, hwnd, paused and PAUSED or NORMAL))
        check("SetProgressValue", bar.vtbl.SetProgressValue(bar, hwnd, math.floor(100 + percent * 9), 1000))
    end
    return true
end

return { set_progress = set_progress, cleanup = function() bar.vtbl.Release(bar) end }
