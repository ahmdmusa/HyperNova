// Nova Island system bridge, compiled (replaces media.ps1, same protocol).
// Prints one JSON line about every 500 ms: media session (SMTC), volume, brightness, fullscreen,
// window in front, keyboard layout, Caps Lock.
// Reads commands on stdin: toggle | next | prev | seek <sec> | vol <0-1> | mute | bright <0-100>
//   | pauseapp <appId> | playapp <appId> | seekapp <appId> <sec>
// Build: helper/build.cmd (uses the C# compiler that ships with Windows).
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Windows.Media.Control;
using Windows.Storage.Streams;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid id, int clsCtx, int activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object aev);
}
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int f();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject { }

static class Audio {
  static IAudioEndpointVolume _cached;
  static readonly object _lock = new object();
  static IAudioEndpointVolume Vol() {
    lock (_lock) {
      if (_cached != null) return _cached;
      var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
      IMMDevice dev;
      Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev));
      Guid iid = typeof(IAudioEndpointVolume).GUID;
      object o;
      Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23, 0, out o));
      _cached = (IAudioEndpointVolume)o;
      return _cached;
    }
  }
  static void Reset() { lock (_lock) { _cached = null; } }
  public static float GetVolume() {
    try { float v; Marshal.ThrowExceptionForHR(Vol().GetMasterVolumeLevelScalar(out v)); return v; }
    catch { Reset(); float v; Marshal.ThrowExceptionForHR(Vol().GetMasterVolumeLevelScalar(out v)); return v; }
  }
  public static void SetVolume(float v) {
    try { Marshal.ThrowExceptionForHR(Vol().SetMasterVolumeLevelScalar(v, Guid.Empty)); }
    catch { Reset(); Marshal.ThrowExceptionForHR(Vol().SetMasterVolumeLevelScalar(v, Guid.Empty)); }
  }
  public static bool GetMute() {
    try { bool m; Marshal.ThrowExceptionForHR(Vol().GetMute(out m)); return m; }
    catch { Reset(); bool m; Marshal.ThrowExceptionForHR(Vol().GetMute(out m)); return m; }
  }
  public static void SetMute(bool m) {
    try { Marshal.ThrowExceptionForHR(Vol().SetMute(m, Guid.Empty)); }
    catch { Reset(); Marshal.ThrowExceptionForHR(Vol().SetMute(m, Guid.Empty)); }
  }
}

static class Win {

  [DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, int f, IntPtr a, IntPtr b);
  [DllImport("wininet.dll")] public static extern bool InternetSetOption(IntPtr h, int o, IntPtr b, int l);
  [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
  public static void BroadcastPolicyChange() {
    try {
      UIntPtr res;
      SendMessageTimeout(new IntPtr(-1), 0x001A, UIntPtr.Zero, "Policy", 0x0002, 120, out res);
    } catch { }
  }
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr")] static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hWnd);

  static IntPtr _watchedIslandHwnd = IntPtr.Zero;
  static int _watchdogStarted = 0;

  static bool IsTaskbarOrTrayWindow(IntPtr h) {
    if (h == IntPtr.Zero || !IsWindowVisible(h)) return false;
    var sb = new StringBuilder(128);
    if (GetClassName(h, sb, sb.Capacity) <= 0) return false;
    string cls = sb.ToString();
    return cls == "Shell_TrayWnd"
      || cls == "Shell_SecondaryTrayWnd"
      || cls == "TaskListThumbnailWnd"
      || cls == "NotifyIconOverflowWindow";
  }

  static bool IsIslandBehindTaskbar(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero || !IsWindow(hwnd) || !IsWindowVisible(hwnd)) return false;
    long exStyle = GetWindowLongPtr64(hwnd, -20).ToInt64();
    if ((exStyle & 0x8L) == 0) return true; // Lost WS_EX_TOPMOST
    IntPtr cur = hwnd;
    for (int i = 0; i < 32; i++) {
      cur = GetWindow(cur, 3); // GW_HWNDPREV
      if (cur == IntPtr.Zero) break;
      if (IsTaskbarOrTrayWindow(cur)) return true;
    }
    return false;
  }

  public static void SyncTopmostWatchdog(IntPtr hwnd) {
    if (hwnd != IntPtr.Zero) _watchedIslandHwnd = hwnd;
    if (_watchedIslandHwnd == IntPtr.Zero) return;
    if (Interlocked.CompareExchange(ref _watchdogStarted, 1, 0) != 0) return;
    var t = new Thread(() => {
      while (true) {
        Thread.Sleep(500);
        try {
          IntPtr target = _watchedIslandHwnd;
          if (target == IntPtr.Zero || !IsWindow(target) || !IsWindowVisible(target)) continue;
          if (!IsIslandBehindTaskbar(target)) continue;
          bool fs = false;
          try { fs = IsFullscreen(); } catch { fs = false; }
          if (fs) continue;
          EnsureTopmost(target);
        } catch { }
      }
    });
    t.IsBackground = true;
    t.Start();
  }

  static readonly object _dfLock = new object();
  static bool _dfPacDirty = false;
  static bool _dfHadPac = false;
  static string _dfOrigPac = "";
  static bool _dfIconsDirty = false;
  static bool _dfHadIcons = false;
  static int _dfOrigIcons = 0;

  public static void ReadDeepFocusRegistry(out bool hasPac, out string pacUrl, out bool hasIcons, out int iconsVal) {
    hasPac = false;
    pacUrl = "";
    hasIcons = false;
    iconsVal = 0;
    try {
      using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings", false)) {
        if (k != null) {
          object v = k.GetValue("AutoConfigURL", null);
          if (v != null) {
            hasPac = true;
            pacUrl = v.ToString() ?? "";
          }
        }
      }
    } catch { }
    try {
      using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", false)) {
        if (k != null) {
          object v = k.GetValue("HideIcons", null);
          if (v != null) {
            hasIcons = true;
            try { iconsVal = Convert.ToInt32(v); } catch { iconsVal = 0; }
          }
        }
      }
    } catch { }
  }

  public static void RestoreDesktopIconsExact(bool hadIcons, int iconsVal) {
    try {
      using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", true)) {
        if (k != null) {
          if (hadIcons) k.SetValue("HideIcons", iconsVal, Microsoft.Win32.RegistryValueKind.DWord);
          else k.DeleteValue("HideIcons", false);
        }
      }
      SHChangeNotify(0x08000000, 0x1000, IntPtr.Zero, IntPtr.Zero);
    } catch { }
  }

  public static void RestorePacProxyExact(bool hadPac, string pacUrl) {
    try {
      using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings", true)) {
        if (k != null) {
          if (hadPac && !string.IsNullOrEmpty(pacUrl)) {
            k.SetValue("AutoConfigURL", pacUrl, Microsoft.Win32.RegistryValueKind.String);
          } else {
            k.DeleteValue("AutoConfigURL", false);
          }
        }
      }
      InternetSetOption(IntPtr.Zero, 39, IntPtr.Zero, 0);
      InternetSetOption(IntPtr.Zero, 37, IntPtr.Zero, 0);
    } catch { }
  }

  public static void RestoreDeepFocusIfDirty() {
    lock (_dfLock) {
      if (_dfPacDirty) {
        RestorePacProxyExact(_dfHadPac, _dfOrigPac);
        _dfPacDirty = false;
      }
      if (_dfIconsDirty) {
        RestoreDesktopIconsExact(_dfHadIcons, _dfOrigIcons);
        _dfIconsDirty = false;
      }
    }
  }

  public static void ApplyDfRestoreTokensLocked(string pacToken, string iconsToken) {
    lock (_dfLock) {
      bool hadPac = false;
      string origPac = "";
      if (!string.IsNullOrEmpty(pacToken) && pacToken != "__NONE__") {
        try {
          origPac = Encoding.UTF8.GetString(Convert.FromBase64String(pacToken));
          hadPac = true;
        } catch {
          hadPac = false;
          origPac = "";
        }
      }
      RestorePacProxyExact(hadPac, origPac);
      _dfPacDirty = false;

      bool hadIcons = false;
      int origIcons = 0;
      if (!string.IsNullOrEmpty(iconsToken) && iconsToken != "__NONE__") {
        int parsed;
        if (int.TryParse(iconsToken, out parsed)) {
          hadIcons = true;
          origIcons = parsed;
        }
      }
      RestoreDesktopIconsExact(hadIcons, origIcons);
      _dfIconsDirty = false;
    }
  }

  public static void SetDesktopIcons(bool hide) {
    lock (_dfLock) {
      if (hide) {
        if (!_dfIconsDirty) {
          bool hp, hi; string pu; int iv;
          ReadDeepFocusRegistry(out hp, out pu, out hi, out iv);
          _dfHadIcons = hi;
          _dfOrigIcons = iv;
          _dfIconsDirty = true;
        }
        try {
          using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", true)) {
            if (k != null) {
              k.SetValue("HideIcons", 1, Microsoft.Win32.RegistryValueKind.DWord);
            }
          }
          SHChangeNotify(0x08000000, 0x1000, IntPtr.Zero, IntPtr.Zero);
        } catch { }
      } else {
        if (_dfIconsDirty) {
          RestoreDesktopIconsExact(_dfHadIcons, _dfOrigIcons);
          _dfIconsDirty = false;
        } else {
          RestoreDesktopIconsExact(true, 0);
        }
      }
    }
  }

  public static void SetPacProxy(bool enable, string pacUrl) {
    lock (_dfLock) {
      if (enable && !string.IsNullOrEmpty(pacUrl)) {
        if (!_dfPacDirty) {
          bool hp, hi; string pu; int iv;
          ReadDeepFocusRegistry(out hp, out pu, out hi, out iv);
          // Avoid capturing our own local PAC server if re-invoked cleanly
          if (hp && pu.IndexOf("127.0.0.1:28472", StringComparison.OrdinalIgnoreCase) >= 0) {
            _dfHadPac = false;
            _dfOrigPac = "";
          } else {
            _dfHadPac = hp;
            _dfOrigPac = pu;
          }
          _dfPacDirty = true;
        }
        try {
          using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings", true)) {
            if (k != null) {
              k.SetValue("AutoConfigURL", pacUrl, Microsoft.Win32.RegistryValueKind.String);
            }
          }
          InternetSetOption(IntPtr.Zero, 39, IntPtr.Zero, 0);
          InternetSetOption(IntPtr.Zero, 37, IntPtr.Zero, 0);
        } catch { }
      } else {
        if (_dfPacDirty) {
          RestorePacProxyExact(_dfHadPac, _dfOrigPac);
          _dfPacDirty = false;
        } else {
          RestorePacProxyExact(false, "");
        }
      }
    }
  }

  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public int dwFlags; }
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  public const uint SWP_NOSIZE = 0x0001;
  public const uint SWP_NOMOVE = 0x0002;
  public const uint SWP_NOACTIVATE = 0x0010;
  public const uint SWP_NOOWNERZORDER = 0x0200;
  public const uint TOPMOST_FLAGS = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER;

  public static bool EnsureTopmost(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero) return false;
    try {
      IntPtr owner = GetWindow(hwnd, 4);
      if (owner != IntPtr.Zero) {
        SetWindowPos(owner, HWND_TOPMOST, 0, 0, 0, 0, TOPMOST_FLAGS);
      }
      return SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, TOPMOST_FLAGS);
    } catch {
      return false;
    }
  }

  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("psapi.dll")] static extern bool EmptyWorkingSet(IntPtr hProcess);

  public static void TrimWorkingSet() {
    try { EmptyWorkingSet(System.Diagnostics.Process.GetCurrentProcess().Handle); } catch { }
  }

  public static void TrimProcessTreeWorkingSets(int rootPid) {
    TrimWorkingSet();
    try {
      foreach (var p in System.Diagnostics.Process.GetProcesses()) {
        try {
          string n = (p.ProcessName ?? "").ToLowerInvariant();
          if (p.Id == rootPid || n == "hypernova" || n == "nova-helper" || n == "electron") {
            EmptyWorkingSet(p.Handle);
          }
        } catch { } finally {
          try { p.Dispose(); } catch { }
        }
      }
    } catch { }
  }

  public static bool CopySelectionFromForeground() {
    try {
      long beforeSeq = GetClipboardSequenceNumber();
      const uint KEYEVENTF_KEYUP = 0x0002;
      // Release any held shortcut modifiers (Alt, Shift, Win) and press Ctrl+C cleanly
      keybd_event(0x12, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_MENU (Alt)
      keybd_event(0xA4, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_LMENU
      keybd_event(0xA5, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_RMENU
      keybd_event(0x10, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_SHIFT
      keybd_event(0xA0, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_LSHIFT
      keybd_event(0xA1, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_RSHIFT
      Thread.Sleep(18);
      keybd_event(0x11, 0, 0, UIntPtr.Zero);               // VK_CONTROL down
      keybd_event(0x43, 0, 0, UIntPtr.Zero);               // 'C' down
      Thread.Sleep(14);
      keybd_event(0x43, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // 'C' up
      keybd_event(0x11, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); // VK_CONTROL up
      for (int i = 0; i < 9; i++) {
        Thread.Sleep(15);
        if (GetClipboardSequenceNumber() != beforeSeq) return true;
      }
      return GetClipboardSequenceNumber() != beforeSeq;
    } catch {
      return false;
    }
  }
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int dwProcessId);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, int flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
  [DllImport("user32.dll")] static extern short GetKeyState(int vk);
  [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterClipboardFormat(string name);
  [DllImport("user32.dll")] static extern bool IsClipboardFormatAvailable(uint format);
  [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr h);
  [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr h);

  // Password managers mark what they copy so history tools skip it: either format present
  // ("Exclude...") or CanIncludeInClipboardHistory set to 0. Checked once per clipboard change.
  static long privSeq = -1;
  static bool privValue;
  public static bool ClipboardPrivate(long seq) {
    if (seq == privSeq) return privValue;
    privSeq = seq;
    privValue = false;
    if (IsClipboardFormatAvailable(RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing"))) return privValue = true;
    uint can = RegisterClipboardFormat("CanIncludeInClipboardHistory");
    if (!IsClipboardFormatAvailable(can)) return privValue;
    if (!OpenClipboard(IntPtr.Zero)) return privValue = true; // can't look: treat as private
    try {
      IntPtr h = GetClipboardData(can);
      if (h == IntPtr.Zero) return privValue = true;
      IntPtr p = GlobalLock(h);
      try { return privValue = p == IntPtr.Zero || Marshal.ReadInt32(p) == 0; } finally { GlobalUnlock(h); }
    } finally { CloseClipboard(); }
  }
  [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO lii);

  // seconds since the last keyboard / mouse input anywhere
  public static int IdleSeconds() {
    var lii = new LASTINPUTINFO();
    lii.cbSize = (uint)Marshal.SizeOf(lii);
    if (!GetLastInputInfo(ref lii)) return 0;
    return (int)(((uint)Environment.TickCount - lii.dwTime) / 1000);
  }

  public static long ClipboardSeq() { return GetClipboardSequenceNumber(); }

  public static int KeyboardLayout() {
    IntPtr h = GetForegroundWindow();
    uint pid;
    uint thread = h == IntPtr.Zero ? 0 : GetWindowThreadProcessId(h, out pid);
    return (int)((long)GetKeyboardLayout(thread) & 0xFFFF);
  }

  public static bool CapsLock() { return (GetKeyState(0x14) & 1) != 0; }

  public static IntPtr ForegroundHandle() { return GetForegroundWindow(); }
  public static string ClassOf(IntPtr h) {
    var sb = new StringBuilder(64);
    GetClassName(h, sb, 64);
    return sb.ToString();
  }
  // physical pixels everywhere (UI Automation rectangles, window rects); main converts to DIPs
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
  public static void PerMonitorDpi() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } }

  static IntPtr _lastFgHwnd = IntPtr.Zero;
  static string _lastFgProc = "";
  public static void Foreground(out string proc, out string title) {
    proc = ""; title = "";
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return;
    if (h == _lastFgHwnd && !string.IsNullOrEmpty(_lastFgProc)) {
      proc = _lastFgProc;
    } else {
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      try {
        using (var p = System.Diagnostics.Process.GetProcessById((int)pid)) {
          proc = p.ProcessName ?? "";
        }
      } catch { }
      _lastFgHwnd = h;
      _lastFgProc = proc;
    }
    var sb = new StringBuilder(512);
    GetWindowText(h, sb, 512);
    title = sb.ToString();
  }

  public static bool IsFullscreen() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return false;
    var sb = new StringBuilder(64);
    GetClassName(h, sb, 64);
    string cls = sb.ToString();
    if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd") return false;
    RECT r;
    if (!GetWindowRect(h, out r)) return false;
    var mi = new MONITORINFO();
    mi.cbSize = Marshal.SizeOf(mi);
    if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) return false;
    var m = mi.rcMonitor;
    return r.L == m.L && r.T == m.T && r.R == m.R && r.B == m.B;
  }

  public static bool FocusByQuery(string[] queries) {
    if (queries == null || queries.Length == 0) return false;
    var clean = new List<string>();
    foreach (var q in queries) {
      if (!string.IsNullOrWhiteSpace(q)) clean.Add(q.Trim().ToLowerInvariant());
    }
    if (clean.Count == 0) return false;

    IntPtr best = IntPtr.Zero;
    int bestScore = 0;

    EnumWindows((hwnd, _lp) => {
      if (!IsWindowVisible(hwnd)) return true;
      var sbTitle = new StringBuilder(512);
      GetWindowText(hwnd, sbTitle, 512);
      string title = sbTitle.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;

      uint pid;
      GetWindowThreadProcessId(hwnd, out pid);
      string proc = "";
      try { proc = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName ?? ""; } catch { }
      string lowProc = proc.ToLowerInvariant();
      string lowTitle = title.ToLowerInvariant();
      if (lowProc == "hypernova" || lowProc == "nova-helper" || (lowProc == "electron" && lowTitle.Contains("hypernova"))) return true;

      int score = 0;
      foreach (var q in clean) {
        if (lowProc == q) score = Math.Max(score, 100);
        else if (!string.IsNullOrEmpty(lowProc) && (lowProc.Contains(q) || q.Contains(lowProc)) && q.Length >= 3) score = Math.Max(score, 75);
        if (lowTitle == q) score = Math.Max(score, 90);
        else if (lowTitle.Contains(q) && q.Length >= 3) score = Math.Max(score, 55);
      }
      if (score > bestScore) {
        bestScore = score;
        best = hwnd;
      }
      return true;
    }, IntPtr.Zero);

    if (best == IntPtr.Zero) return false;
    try {
      AllowSetForegroundWindow(-1);
      if (IsIconic(best)) ShowWindow(best, 9);
      IntPtr fg = GetForegroundWindow();
      uint dummy;
      uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
      uint curTid = GetCurrentThreadId();
      if (fgTid != 0 && fgTid != curTid) AttachThreadInput(curTid, fgTid, true);
      BringWindowToTop(best);
      SetForegroundWindow(best);
      if (fgTid != 0 && fgTid != curTid) AttachThreadInput(curTid, fgTid, false);
      return true;
    } catch {
      return false;
    }
  }
}

static class Brightness {
  // laptop panels only (WMI); -1 when the screen has no software brightness
  public static int Get() {
    try {
      using (var s = new ManagementObjectSearcher("root\\WMI", "SELECT CurrentBrightness FROM WmiMonitorBrightness"))
        foreach (ManagementObject o in s.Get()) return Convert.ToInt32(o["CurrentBrightness"]);
    } catch { }
    return -1;
  }
  public static void Set(int v) {
    try {
      using (var s = new ManagementObjectSearcher("root\\WMI", "SELECT * FROM WmiMonitorBrightnessMethods"))
        foreach (ManagementObject o in s.Get()) { o.InvokeMethod("WmiSetBrightness", new object[] { (uint)1, (byte)v }); return; }
    } catch { }
  }
}

// Minimal JSON writer for one flat object per line.
class Json {
  readonly StringBuilder sb = new StringBuilder("{");
  bool first = true;
  void Key(string k) { if (!first) sb.Append(','); first = false; Str(k); sb.Append(':'); }
  void Str(string s) {
    sb.Append('"');
    foreach (char c in s ?? "") {
      switch (c) {
        case '"': sb.Append("\\\""); break;
        case '\\': sb.Append("\\\\"); break;
        case '\n': sb.Append("\\n"); break;
        case '\r': sb.Append("\\r"); break;
        case '\t': sb.Append("\\t"); break;
        default:
          if (c < 0x20 || c > 127) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c);
          break;
      }
    }
    sb.Append('"');
  }
  public Json Add(string k, string v) { Key(k); Str(v); return this; }
  public Json Add(string k, bool v) { Key(k); sb.Append(v ? "true" : "false"); return this; }
  public Json Add(string k, int v) { Key(k); sb.Append(v.ToString(CultureInfo.InvariantCulture)); return this; }
  public Json Add(string k, uint v) { Key(k); sb.Append(v.ToString(CultureInfo.InvariantCulture)); return this; }
  public Json Raw(string k, string json) { Key(k); sb.Append(json); return this; }
  public Json Add(string k, double v) { Key(k); sb.Append(Math.Round(v, 3).ToString(CultureInfo.InvariantCulture)); return this; }
  public override string ToString() { return sb.ToString() + "}"; }
}

static class NotificationsBridge {
  const string NOTIF_SETTINGS_KEY = @"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings";
  const string BACKUP_KEY = @"Software\HyperNova";
  const string APP_BANNER_BACKUP_KEY = @"Software\HyperNova\AppBannerBackup";
  const string APP_SOUND_BACKUP_KEY = @"Software\HyperNova\AppSoundBackup";
  const string GLOBAL_TOAST_VAL = "NOC_GLOBAL_SETTING_TOASTS_ENABLED";
  static UserNotificationListener listener;
  static readonly HashSet<uint> seenIds = new HashSet<uint>();
  static readonly Dictionary<string, string> logoCache = new Dictionary<string, string>();
  static readonly AutoResetEvent wakeEvt = new AutoResetEvent(false);
  static readonly object regLock = new object();
  static volatile bool dirty = false;
  static volatile bool eventHooked = false;
  static bool started = false;
  static bool _bannerSuppressed = false;
  static bool _soundSuppressed = false;
  public static volatile bool CaptureEnabled = false;
  public static volatile bool ReplaceMode = false;
  public static volatile bool SilentSoundMode = false;

  static void RestoreGlobalLegacyToastIfPending() {
    try {
      using (var bk = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(BACKUP_KEY))
      using (var sk = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(NOTIF_SETTINGS_KEY)) {
        if (bk == null || sk == null) return;
        int pending = Convert.ToInt32(bk.GetValue("OrigToastsPending", 0));
        if (pending == 1) {
          int existed = Convert.ToInt32(bk.GetValue("OrigToastsExisted", 0));
          int origVal = Convert.ToInt32(bk.GetValue("OrigToastsValue", 1));
          if (existed == 1) sk.SetValue(GLOBAL_TOAST_VAL, origVal, Microsoft.Win32.RegistryValueKind.DWord);
          else sk.DeleteValue(GLOBAL_TOAST_VAL, false);
          bk.SetValue("OrigToastsPending", 0, Microsoft.Win32.RegistryValueKind.DWord);
        }
      }
    } catch { }
  }

  static void SuppressAppBanner(string subName) {
    if (string.IsNullOrEmpty(subName) || subName.Equals("com.ahmdmusa.hypernova", StringComparison.OrdinalIgnoreCase)) return;
    try {
      using (var appKey = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(NOTIF_SETTINGS_KEY + @"\" + subName))
      using (var bkRoot = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(APP_BANNER_BACKUP_KEY)) {
        if (appKey == null || bkRoot == null) return;
        object cur = appKey.GetValue("ShowBanner", null);
        if (bkRoot.GetValue(subName + "__existed", null) == null) {
          if (cur != null) {
            bkRoot.SetValue(subName + "__existed", 1, Microsoft.Win32.RegistryValueKind.DWord);
            bkRoot.SetValue(subName + "__val", Convert.ToInt32(cur), Microsoft.Win32.RegistryValueKind.DWord);
          } else {
            bkRoot.SetValue(subName + "__existed", 0, Microsoft.Win32.RegistryValueKind.DWord);
            bkRoot.SetValue(subName + "__val", 1, Microsoft.Win32.RegistryValueKind.DWord);
          }
        }
        if (cur == null || Convert.ToInt32(cur) != 0) {
          appKey.SetValue("ShowBanner", 0, Microsoft.Win32.RegistryValueKind.DWord);
        }
      }
    } catch { }
  }

  static void SuppressAppSound(string subName) {
    if (string.IsNullOrEmpty(subName) || subName.Equals("com.ahmdmusa.hypernova", StringComparison.OrdinalIgnoreCase)) return;
    try {
      using (var appKey = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(NOTIF_SETTINGS_KEY + @"\" + subName))
      using (var bkRoot = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(APP_SOUND_BACKUP_KEY)) {
        if (appKey == null || bkRoot == null) return;
        object cur = appKey.GetValue("SoundFile", null);
        if (bkRoot.GetValue(subName + "__existed", null) == null) {
          if (cur != null) {
            bkRoot.SetValue(subName + "__existed", 1, Microsoft.Win32.RegistryValueKind.DWord);
            bkRoot.SetValue(subName + "__val", cur.ToString() ?? "", Microsoft.Win32.RegistryValueKind.String);
          } else {
            bkRoot.SetValue(subName + "__existed", 0, Microsoft.Win32.RegistryValueKind.DWord);
            bkRoot.SetValue(subName + "__val", "", Microsoft.Win32.RegistryValueKind.String);
          }
        }
        if (cur == null || (cur.ToString() ?? "") != "") {
          appKey.SetValue("SoundFile", "", Microsoft.Win32.RegistryValueKind.String);
        }
      }
    } catch { }
  }

  public static void SetOsBannerSuppression(bool suppress) {
    lock (regLock) {
      if (suppress && _bannerSuppressed) return;
      if (!suppress && !_bannerSuppressed) {
        // Check if leftover backup exists from an earlier crash before returning
        try {
          using (var bkCheck = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(APP_BANNER_BACKUP_KEY, false)) {
            if (bkCheck == null || bkCheck.GetValueNames().Length == 0) return;
          }
        } catch { return; }
      }
      try {
        // Restore legacy global FocusAssist/DND flag so Windows keeps delivering events to UserNotificationListener
        RestoreGlobalLegacyToastIfPending();
        if (suppress) {
          using (var root = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(NOTIF_SETTINGS_KEY)) {
            if (root != null) {
              foreach (var subName in root.GetSubKeyNames()) SuppressAppBanner(subName);
            }
          }
          _bannerSuppressed = true;
        } else {
          using (var bkRoot = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(APP_BANNER_BACKUP_KEY, true)) {
            if (bkRoot != null) {
              foreach (var valName in bkRoot.GetValueNames()) {
                if (!valName.EndsWith("__existed", StringComparison.Ordinal)) continue;
                string subName = valName.Substring(0, valName.Length - "__existed".Length);
                int existed = Convert.ToInt32(bkRoot.GetValue(valName, 0));
                int origVal = Convert.ToInt32(bkRoot.GetValue(subName + "__val", 1));
                try {
                  using (var appKey = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(NOTIF_SETTINGS_KEY + @"\" + subName, true)) {
                    if (appKey != null) {
                      if (existed == 1) appKey.SetValue("ShowBanner", origVal, Microsoft.Win32.RegistryValueKind.DWord);
                      else appKey.DeleteValue("ShowBanner", false);
                    }
                  }
                } catch { }
                try { bkRoot.DeleteValue(valName, false); } catch { }
                try { bkRoot.DeleteValue(subName + "__val", false); } catch { }
              }
            }
          }
          _bannerSuppressed = false;
        }
      } catch { }
    }
  }

  public static void SetOsSoundSuppression(bool mute) {
    lock (regLock) {
      if (mute && _soundSuppressed) return;
      if (!mute && !_soundSuppressed) {
        try {
          using (var bkCheck = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(APP_SOUND_BACKUP_KEY, false)) {
            if (bkCheck == null || bkCheck.GetValueNames().Length == 0) return;
          }
        } catch { return; }
      }
      try {
        if (mute) {
          using (var root = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(NOTIF_SETTINGS_KEY)) {
            if (root != null) {
              foreach (var subName in root.GetSubKeyNames()) SuppressAppSound(subName);
            }
          }
          _soundSuppressed = true;
        } else {
          using (var bkRoot = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(APP_SOUND_BACKUP_KEY, true)) {
            if (bkRoot != null) {
              foreach (var valName in bkRoot.GetValueNames()) {
                if (!valName.EndsWith("__existed", StringComparison.Ordinal)) continue;
                string subName = valName.Substring(0, valName.Length - "__existed".Length);
                int existed = Convert.ToInt32(bkRoot.GetValue(valName, 0));
                string origVal = (bkRoot.GetValue(subName + "__val", "") ?? "").ToString();
                try {
                  using (var appKey = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(NOTIF_SETTINGS_KEY + @"\" + subName, true)) {
                    if (appKey != null) {
                      if (existed == 1) appKey.SetValue("SoundFile", origVal, Microsoft.Win32.RegistryValueKind.String);
                      else appKey.DeleteValue("SoundFile", false);
                    }
                  }
                } catch { }
                try { bkRoot.DeleteValue(valName, false); } catch { }
                try { bkRoot.DeleteValue(subName + "__val", false); } catch { }
              }
            }
          }
          _soundSuppressed = false;
        }
      } catch { }
    }
  }

  public static void Wake() {
    try { wakeEvt.Set(); } catch { }
  }

  public static void Start() {
    if (started) return;
    started = true;
    var th = new Thread(() => {
      Init();
      while (true) {
        if (!CaptureEnabled || listener == null) {
          wakeEvt.WaitOne(2000);
          continue;
        }
        // Event-driven: sleep until NotificationChanged fires (or gentle 60s safety sweep) so WpnUserService / wpndatabase.db stays at 0% idle CPU.
        int waitMs = eventHooked ? 60000 : 5000;
        if (!dirty) wakeEvt.WaitOne(waitMs);
        if (!CaptureEnabled || listener == null) continue;
        if (dirty) Thread.Sleep(45); // coalesce burst events into a single GetNotificationsAsync query
        PollAndEmit();
      }
    }) { IsBackground = true };
    th.Start();
  }

  static void Init() {
    try {
      listener = UserNotificationListener.Current;
      if (listener == null) return;
      var status = Program.AwaitOp(listener.RequestAccessAsync(), 6000);
      if (status != UserNotificationListenerAccessStatus.Allowed) { listener = null; return; }
      var existing = Program.AwaitOp(listener.GetNotificationsAsync(NotificationKinds.Toast), 8000);
      if (existing != null) {
        foreach (var n in existing) seenIds.Add(n.Id);
      }
      try {
        listener.NotificationChanged += (s, args) => {
          // Ignore Removed events (including our own RemoveNotification calls) to prevent WpnUserService feedback storms.
          try { if (args != null && args.ChangeKind == UserNotificationChangedKind.Removed) return; } catch { }
          dirty = true;
          Wake();
        };
        eventHooked = true;
      } catch { eventHooked = false; }
    } catch { listener = null; }
  }

  static string GetLogoBase64(UserNotification n, string key) {
    if (string.IsNullOrEmpty(key)) return "";
    string cached;
    if (logoCache.TryGetValue(key, out cached)) return cached;
    string b64 = "";
    try {
      if (n.AppInfo != null && n.AppInfo.DisplayInfo != null) {
        var logoRef = n.AppInfo.DisplayInfo.GetLogo(new Windows.Foundation.Size(48, 48));
        if (logoRef != null) {
          using (var s = Program.AwaitOp(logoRef.OpenReadAsync(), 1500)) {
            if (s != null && s.Size > 0 && s.Size < 262144) {
              var reader = new DataReader(s.GetInputStreamAt(0));
              uint read = Program.AwaitOp(reader.LoadAsync((uint)s.Size), 1500);
              if (read > 0) {
                var bytes = new byte[read];
                reader.ReadBytes(bytes);
                b64 = "data:image/png;base64," + Convert.ToBase64String(bytes);
              }
              reader.Dispose();
            }
          }
        }
      }
    } catch { }
    if (logoCache.Count > 40) logoCache.Clear();
    logoCache[key] = b64;
    return b64;
  }

  static void PollAndEmit() {
    if (!CaptureEnabled || listener == null) return;
    dirty = false;
    try {
      // GetNotificationsAsync can exceed 1.5s under Windows wpnservice load; keep generous timeout off the main loop.
      var list = Program.AwaitOp(listener.GetNotificationsAsync(NotificationKinds.Toast), 8000);
      if (list == null) return;
      foreach (var n in list) {
        if (seenIds.Contains(n.Id)) continue;
        seenIds.Add(n.Id);

        string appName = "Windows", aumid = "", title = "", msg = "";
        try {
          if (n.AppInfo != null) {
            aumid = n.AppInfo.AppUserModelId ?? "";
            if (n.AppInfo.DisplayInfo != null && !string.IsNullOrEmpty(n.AppInfo.DisplayInfo.DisplayName)) {
              appName = n.AppInfo.DisplayInfo.DisplayName;
            }
          }
          if (n.Notification != null && n.Notification.Visual != null) {
            var binding = n.Notification.Visual.GetBinding(KnownNotificationBindings.ToastGeneric);
            if (binding != null) {
              var texts = binding.GetTextElements();
              var body = new List<string>();
              int idx = 0;
              foreach (var el in texts) {
                string txt = (el.Text ?? "").Trim();
                if (string.IsNullOrEmpty(txt)) continue;
                if (idx == 0) title = txt;
                else body.Add(txt);
                idx++;
              }
              msg = string.Join(" · ", body.ToArray());
            }
          }
        } catch { }

        if (string.Equals(aumid, "com.ahmdmusa.hypernova", StringComparison.OrdinalIgnoreCase)) continue;
        if (string.IsNullOrEmpty(title) && string.IsNullOrEmpty(msg)) continue;

        if (ReplaceMode) {
          if (!string.IsNullOrEmpty(aumid)) {
            lock (regLock) {
              SuppressAppBanner(aumid);
              if (SilentSoundMode) SuppressAppSound(aumid);
            }
          }
          try { listener.RemoveNotification(n.Id); } catch { }
        } else if (SilentSoundMode && !string.IsNullOrEmpty(aumid)) {
          lock (regLock) { SuppressAppSound(aumid); }
        }

        string icon = GetLogoBase64(n, string.IsNullOrEmpty(aumid) ? appName : aumid);
        var j = new Json()
          .Add("id", n.Id)
          .Add("app", appName)
          .Add("aumid", aumid)
          .Add("title", string.IsNullOrEmpty(title) ? appName : title)
          .Add("message", msg);
        if (!string.IsNullOrEmpty(icon)) j.Add("icon", icon);
        var line = new Json().Raw("notif", j.ToString()).ToString();
        Program.PinTopmost();
        Program.EmitLine(line);
      }
      if (seenIds.Count > 500) {
        var keep = new HashSet<uint>();
        foreach (var item in list) keep.Add(item.Id);
        seenIds.IntersectWith(keep);
      }
    } catch { }
  }
}

static class Program {
  public static IntPtr IslandHwnd = IntPtr.Zero;
  public static void PinTopmost() {
    if (IslandHwnd != IntPtr.Zero) {
      try { Win.EnsureTopmost(IslandHwnd); } catch { }
    }
  }

  static GlobalSystemMediaTransportControlsSessionManager mgr;
  static readonly BlockingCollection<string> commands = new BlockingCollection<string>();
  static readonly object writeLock = new object();
  static TextWriter outw;

  public static bool EmitLine(string line) {
    if (outw == null || line == null) return true;
    lock (writeLock) {
      try { outw.WriteLine(line); return true; }
      catch (IOException) { return false; }
      catch { return true; }
    }
  }

  // Waits on a WinRT operation through its own Status/GetResults: the AsTask bridge would need
  // the Windows SDK's union Windows.winmd, which the compiler that ships with Windows lacks.
  public static T AwaitOp<T>(Windows.Foundation.IAsyncOperation<T> op, int ms = 3000) {
    return Await(op, ms);
  }

  static T Await<T>(Windows.Foundation.IAsyncOperation<T> op, int ms = 3000) {
    if (op == null) return default(T);
    try {
      if (op.Status == Windows.Foundation.AsyncStatus.Started) {
        using (var done = new ManualResetEventSlim(false)) {
          bool hooked = false;
          try {
            op.Completed = (info, status) => { try { done.Set(); } catch { } };
            hooked = true;
          } catch { hooked = false; }
          if (hooked) {
            if (op.Status == Windows.Foundation.AsyncStatus.Started && !done.Wait(ms)) {
              try { op.Cancel(); } catch { }
              return default(T);
            }
          } else {
            var until = DateTime.UtcNow.AddMilliseconds(ms);
            while (op.Status == Windows.Foundation.AsyncStatus.Started) {
              if (DateTime.UtcNow > until) { try { op.Cancel(); } catch { } return default(T); }
              Thread.Sleep(15);
            }
          }
        }
      }
      return op.Status == Windows.Foundation.AsyncStatus.Completed ? op.GetResults() : default(T);
    } catch { return default(T); }
  }

  static GlobalSystemMediaTransportControlsSession Find(string appId) {
    if (mgr == null) return null;
    foreach (var s in mgr.GetSessions()) if (s.SourceAppUserModelId == appId) return s;
    return null;
  }

  static string Thumb(GlobalSystemMediaTransportControlsSessionMediaProperties props) {
    if (props == null || props.Thumbnail == null) return "";
    try {
      using (var s = Await(props.Thumbnail.OpenReadAsync())) {
        if (s == null || s.Size == 0) return "";
        var reader = new DataReader(s.GetInputStreamAt(0));
        uint n = Await(reader.LoadAsync((uint)s.Size));
        if (n == 0) return "";
        var bytes = new byte[n];
        reader.ReadBytes(bytes);
        reader.Dispose();
        return Convert.ToBase64String(bytes);
      }
    } catch { return ""; }
  }

  static readonly Regex AppCmd = new Regex(@"^(pauseapp|playapp) (\S+)$");
  static readonly Regex SeekApp = new Regex(@"^seekapp (\S+) (\d+(\.\d+)?)$");
  static readonly Regex Vol = new Regex(@"^vol (\d+(\.\d+)?)$");
  static readonly Regex Bright = new Regex(@"^bright (\d+)$");
  static readonly Regex Seek = new Regex(@"^seek (\d+(\.\d+)?)$");
  static double Num(string s) { return double.Parse(s, CultureInfo.InvariantCulture); }

  static int bright = -1;
  static volatile bool OmniboxEnabled = false;

  static void Handle(string cmd) {
    if (cmd == "omni-on") { OmniboxEnabled = true; return; }
    if (cmd == "omni-off") { OmniboxEnabled = false; return; }

    if (cmd == "notif-replace-on") {
      NotificationsBridge.CaptureEnabled = true;
      NotificationsBridge.ReplaceMode = true;
      NotificationsBridge.SetOsBannerSuppression(true);
      NotificationsBridge.Wake();
      return;
    }
    if (cmd == "notif-replace-off") {
      NotificationsBridge.ReplaceMode = false;
      NotificationsBridge.SetOsBannerSuppression(false);
      return;
    }
    if (cmd == "notif-capture-on") {
      NotificationsBridge.CaptureEnabled = true;
      NotificationsBridge.Wake();
      return;
    }
    if (cmd == "notif-capture-off") {
      NotificationsBridge.CaptureEnabled = false;
      NotificationsBridge.ReplaceMode = false;
      NotificationsBridge.SilentSoundMode = false;
      NotificationsBridge.SetOsBannerSuppression(false);
      NotificationsBridge.SetOsSoundSuppression(false);
      return;
    }
    if (cmd == "notif-silent-on") {
      NotificationsBridge.SilentSoundMode = true;
      NotificationsBridge.SetOsSoundSuppression(true);
      return;
    }
    if (cmd == "notif-silent-off") {
      NotificationsBridge.SilentSoundMode = false;
      NotificationsBridge.SetOsSoundSuppression(false);
      return;
    }
    if (cmd == "hide-desktop-icons") {
      Win.SetDesktopIcons(true);
      return;
    }
    if (cmd == "show-desktop-icons") {
      Win.SetDesktopIcons(false);
      return;
    }
    if (cmd.StartsWith("pac-on ")) {
      Win.SetPacProxy(true, cmd.Substring(7).Trim());
      return;
    }
    if (cmd == "pac-off") {
      Win.SetPacProxy(false, "");
      return;
    }
    if (cmd.StartsWith("df-restore ")) {
      ApplyDfRestoreArgString(cmd.Substring(11).Trim());
      return;
    }
    if (cmd == "minimize-fg") {
      IntPtr h = Win.ForegroundHandle();
      if (h != IntPtr.Zero) {
        Win.PostMessage(h, 0x0112, (IntPtr)0xF020, IntPtr.Zero);
        Win.ShowWindowAsync(h, 6);
      }
      return;
    }
    if (cmd.StartsWith("island-hwnd ")) {
      string val = cmd.Substring(12).Trim();
      long h;
      if (long.TryParse(val, out h)) {
        IslandHwnd = new IntPtr(h);
        Win.EnsureTopmost(IslandHwnd);
      }
      return;
    }
    if (cmd == "pin-topmost") {
      PinTopmost();
      return;
    }
    if (cmd == "copy-selection") {
      bool copied = Win.CopySelectionFromForeground();
      EmitLine(new Json().Add("selectionCopied", copied).Add("clip", (double)Win.ClipboardSeq()).ToString());
      return;
    }
    if (cmd.StartsWith("trim-ram")) {
      int rootPid = 0;
      if (cmd.Length > 9) int.TryParse(cmd.Substring(9).Trim(), out rootPid);
      GC.Collect(0, GCCollectionMode.Optimized);
      Win.TrimProcessTreeWorkingSets(rootPid);
      return;
    }
    Match m;
    if ((m = AppCmd.Match(cmd)).Success) {
      var t = Find(m.Groups[2].Value);
      if (t != null) Await(m.Groups[1].Value == "pauseapp" ? t.TryPauseAsync() : t.TryPlayAsync());
      return;
    }
    if ((m = SeekApp.Match(cmd)).Success) {
      var t = Find(m.Groups[1].Value);
      if (t != null) Await(t.TryChangePlaybackPositionAsync((long)(Num(m.Groups[2].Value) * 10000000)));
      return;
    }
    if ((m = Vol.Match(cmd)).Success) {
      float v = (float)Math.Min(1, Math.Max(0, Num(m.Groups[1].Value)));
      try { Audio.SetVolume(v); if (v > 0) Audio.SetMute(false); } catch { }
      return;
    }
    if (cmd == "mute") { try { Audio.SetMute(!Audio.GetMute()); } catch { } return; }
    if ((m = Bright.Match(cmd)).Success) {
      bright = Math.Min(100, int.Parse(m.Groups[1].Value));
      Brightness.Set(bright);
      return;
    }
    var s = mgr == null ? null : mgr.GetCurrentSession();
    if (s == null) return;
    if ((m = Seek.Match(cmd)).Success) { Await(s.TryChangePlaybackPositionAsync((long)(Num(m.Groups[1].Value) * 10000000))); return; }
    if (cmd == "toggle") Await(s.TryTogglePlayPauseAsync());
    else if (cmd == "next") Await(s.TrySkipNextAsync());
    else if (cmd == "prev") Await(s.TrySkipPreviousAsync());
  }

  // one-shot commands (shell and UI Automation want a single-threaded apartment)
  static int RunSta(Action<TextWriter> job) {
    var w = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
    int code = 0;
    var t = new Thread(() => {
      try { job(w); } catch (Exception e) { Console.Error.WriteLine(e.Message); code = 1; }
    });
    t.SetApartmentState(ApartmentState.STA);
    t.Start();
    t.Join();
    return code;
  }

  static void ApplyDfRestoreTokens(string pacToken, string iconsToken) {
    Win.ApplyDfRestoreTokensLocked(pacToken, iconsToken);
  }

  static void ApplyDfRestoreArgString(string payload) {
    var parts = (payload ?? "").Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
    string pacToken = parts.Length > 0 ? parts[0] : "__NONE__";
    string iconsToken = parts.Length > 1 ? parts[1] : "__NONE__";
    ApplyDfRestoreTokens(pacToken, iconsToken);
  }

  //   nova-helper                    -> the media/system bridge (JSON lines, commands on stdin)
  //   nova-helper apps               -> Start menu apps as JSON
  //   nova-helper yturl <proc> <title> -> URL of the browser tab playing that video
  //   nova-helper df-read            -> current HKCU AutoConfigURL + HideIcons JSON
  //   nova-helper df-restore <pacB64|__NONE__> <hideIcons|__NONE__>
  [MTAThread]
  static int Main(string[] args) {
    try {
      Console.OutputEncoding = Encoding.UTF8;
      Console.InputEncoding = Encoding.UTF8;
    } catch { }
    Win.PerMonitorDpi();
    if (args.Length >= 1 && args[0] == "apps") return RunSta(w => Apps.Print(w));
    if (args.Length >= 2 && args[0] == "yturl") return RunSta(w => YtUrl.Print(w, args[1], args.Length > 2 ? args[2] : ""));
    if (args.Length >= 1 && args[0] == "df-read") {
      bool hp, hi; string pu; int iv;
      Win.ReadDeepFocusRegistry(out hp, out pu, out hi, out iv);
      var w = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
      w.WriteLine(new Json()
        .Add("hasAutoConfig", hp)
        .Add("autoConfigUrl", pu)
        .Add("hasHideIcons", hi)
        .Add("hideIcons", iv)
        .ToString());
      return 0;
    }
    if (args.Length >= 1 && args[0] == "df-restore") {
      string pacTok = args.Length > 1 ? args[1] : "__NONE__";
      string iconsTok = args.Length > 2 ? args[2] : "__NONE__";
      ApplyDfRestoreTokens(pacTok, iconsTok);
      var w = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
      w.WriteLine("{\"ok\":true}");
      return 0;
    }
    if (args.Length >= 2 && args[0] == "focus") {
      return RunSta(w => {
        var qs = new string[args.Length - 1];
        Array.Copy(args, 1, qs, 0, qs.Length);
        bool ok = Win.FocusByQuery(qs);
        w.WriteLine(ok ? "{\"ok\":true}" : "{\"ok\":false}");
      });
    }
    outw = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
    AppDomain.CurrentDomain.ProcessExit += (_s, _e) => {
      NotificationsBridge.SetOsBannerSuppression(false);
      NotificationsBridge.SetOsSoundSuppression(false);
      Win.RestoreDeepFocusIfDirty();
    };
    mgr = Await(GlobalSystemMediaTransportControlsSessionManager.RequestAsync(), 8000);
    if (mgr == null) EmitLine("{\"error\":\"smtc-unavailable\"}");
    NotificationsBridge.Start();

    // stdin on its own thread; when the island closes the pipe, restore OS settings and exit
    var reader = new Thread(() => {
      var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
      string line;
      while ((line = stdin.ReadLine()) != null) commands.Add(line.Trim());
      NotificationsBridge.SetOsBannerSuppression(false);
      NotificationsBridge.SetOsSoundSuppression(false);
      Win.RestoreDeepFocusIfDirty();
      Environment.Exit(0);
    }) { IsBackground = true };
    reader.Start();

    string lastKey = null, prevThumb = "";
    bool thumbOk = false;
    int thumbTries = 0, loop = 0;
    bright = Brightness.Get();
    bool brightOk = bright >= 0;
    var next = DateTime.UtcNow;

    while (true) {
      // run commands as they come; report right after one so the island sees the effect
      string cmd;
      bool acted = false;
      while (commands.TryTake(out cmd, acted || DateTime.UtcNow >= next ? 0 : Math.Max(0, (int)(next - DateTime.UtcNow).TotalMilliseconds))) {
        try { Handle(cmd); } catch { }
        acted = true;
      }
      if (!acted && DateTime.UtcNow < next) continue;
      loop++;

      if (IslandHwnd != IntPtr.Zero) {
        try {
          IntPtr fgH = Win.ForegroundHandle();
          string fgCls = fgH != IntPtr.Zero ? Win.ClassOf(fgH) : "";
          if (fgCls == "Shell_TrayWnd" || fgCls == "Shell_SecondaryTrayWnd") {
            Win.EnsureTopmost(IslandHwnd);
          }
        } catch { }
      }

      var o = new Json();
      bool isPlayingMedia = false;
      var s = mgr == null ? null : mgr.GetCurrentSession();
      if (s != null) {
        var props = Await(s.TryGetMediaPropertiesAsync());
        var info = s.GetPlaybackInfo();
        var tl = s.GetTimelineProperties();
        bool playing = info != null && info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
        isPlayingMedia = playing;
        double pos = tl.Position.TotalSeconds;
        double dur = (tl.EndTime - tl.StartTime).TotalSeconds;
        if (playing && dur > 0) {
          pos += (DateTimeOffset.Now - tl.LastUpdatedTime).TotalSeconds;
          if (pos > dur) pos = dur;
        }
        string title = props == null ? "" : props.Title, artist = props == null ? "" : props.Artist;
        string app = s.SourceAppUserModelId ?? "";
        o.Add("has", true).Add("title", title).Add("artist", artist).Add("album", props == null ? "" : props.AlbumTitle)
         .Add("app", app).Add("playing", playing).Add("pos", Math.Round(pos, 2)).Add("dur", Math.Round(dur, 2));

        // browsers publish the thumbnail after the title, so keep retrying for ~10 s
        string key = title + "|" + artist + "|" + app;
        if (key != lastKey) { lastKey = key; thumbOk = false; thumbTries = 0; o.Add("thumb", ""); }
        if (!thumbOk && thumbTries < 20) {
          thumbTries++;
          string t = Thumb(props);
          // identical to the previous track's thumbnail is usually stale: wait a little longer
          if (t != "" && (t != prevThumb || thumbTries >= 8)) { o.Add("thumb", t); prevThumb = t; thumbOk = true; }
        }
      } else {
        o.Add("has", false);
        lastKey = null;
      }

      try { o.Add("vol", Math.Round(Audio.GetVolume(), 3)).Add("muted", Audio.GetMute()); } catch { }
      if (brightOk && loop % 4 == 0) bright = Brightness.Get();
      o.Add("bright", brightOk ? bright : -1);
      bool isFs = false;
      try { isFs = Win.IsFullscreen(); o.Add("fs", isFs); } catch { o.Add("fs", false); }
      try { o.Add("kl", Win.KeyboardLayout()).Add("caps", Win.CapsLock()); } catch { }
      try { long seq = Win.ClipboardSeq(); o.Add("clip", (double)seq).Add("clipPriv", Win.ClipboardPrivate(seq)); } catch { }
      try { o.Add("idle", Win.IdleSeconds()); } catch { }
      string fgProc = "";
      try { string t; Win.Foreground(out fgProc, out t); o.Add("fgProc", fgProc).Add("fgTitle", t); } catch { }
      if (OmniboxEnabled) {
        try { o.Raw("omni", AddressBar.Json(Win.ForegroundHandle(), fgProc, isFs)); } catch { o.Raw("omni", "null"); }
      } else {
        o.Raw("omni", "null");
      }

      next = DateTime.UtcNow.AddMilliseconds((isPlayingMedia || OmniboxEnabled) ? 500 : 1000);
      if (loop == 3 || loop == 10 || loop % 45 == 0) {
        try { Win.TrimProcessTreeWorkingSets(0); } catch { }
      }
      try { Win.SyncTopmostWatchdog(IslandHwnd); } catch { }
      if (!EmitLine(o.ToString())) return 0;
    }
  }
}
