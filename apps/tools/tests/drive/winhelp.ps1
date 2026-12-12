# The Windows side of tests/drive/mpvwin.mjs: one PowerShell kept open, one JSON command per line on stdin, one JSON
# answer per line on stdout. Whole-desktop pictures (the mpv picture is a native window the page's picture lacks),
# windows and their child windows, real mouse input, window placement, the display's mode and scaling.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class KtWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra; public int dmFields;
    public int dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency;
    public int dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
  }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, int p, IntPtr v, uint f);
  [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW")] public static extern bool SpiRect(uint a, int p, out RECT v, uint f);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool EnumDisplaySettings(string d, int i, ref DEVMODE m);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int ChangeDisplaySettings(ref DEVMODE m, int f);
  public static string Text(IntPtr h) { var s = new StringBuilder(256); GetWindowText(h, s, 256); return s.ToString(); }
  public static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static List<IntPtr> Tops(uint pid) { var o = new List<IntPtr>(); EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) o.Add(h); return true; }, IntPtr.Zero); return o; }
  static DEVMODE Dm() { var m = new DEVMODE(); m.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE)); return m; }
  public static string Cur() { var m = Dm(); return EnumDisplaySettings(null, -1, ref m) ? m.dmPelsWidth + "x" + m.dmPelsHeight : "?"; }
  public static string[] All() { var o = new List<string>(); var m = Dm(); for (int i = 0; EnumDisplaySettings(null, i, ref m); i++) { var k = m.dmPelsWidth + "x" + m.dmPelsHeight + "@" + m.dmBitsPerPel; if (!o.Contains(k)) o.Add(k); } return o.ToArray(); }
  public static int SetRes(int w, int h) { var m = Dm(); if (!EnumDisplaySettings(null, -1, ref m)) return -100; m.dmPelsWidth = w; m.dmPelsHeight = h; m.dmFields = 0x80000 | 0x100000; return ChangeDisplaySettings(ref m, 0); }
  public static List<IntPtr> Kids(IntPtr top) { var o = new List<IntPtr>(); EnumChildWindows(top, (h, l) => { o.Add(h); return true; }, IntPtr.Zero); return o; }
}
'@
# (Per-monitor aware: real pixels, whatever the scaling.)
try { [void][KtWin]::SetProcessDpiAwarenessContext([IntPtr](-4)) } catch { }

function RectOf($h) { $r = New-Object KtWin+RECT; [void][KtWin]::GetWindowRect($h, [ref]$r); @{ x = $r.L; y = $r.T; w = $r.R - $r.L; h = $r.B - $r.T } }
function Info($h) {
  $c = New-Object KtWin+RECT; [void][KtWin]::GetClientRect($h, [ref]$c)
  $p = New-Object KtWin+POINT; [void][KtWin]::ClientToScreen($h, [ref]$p)
  @{ hwnd = [int64]$h; title = [KtWin]::Text($h); cls = [KtWin]::Cls($h); rect = (RectOf $h); visible = [KtWin]::IsWindowVisible($h);
     client = @{ x = $p.X; y = $p.Y; w = $c.R; h = $c.B }; dpi = [int][KtWin]::GetDpiForWindow($h) }
}
function Screen() { $wa = New-Object KtWin+RECT; [void][KtWin]::SpiRect(0x30, 0, [ref]$wa, 0)
  @{ x = [KtWin]::GetSystemMetrics(76); y = [KtWin]::GetSystemMetrics(77); w = [KtWin]::GetSystemMetrics(78); h = [KtWin]::GetSystemMetrics(79); work = @{ x = $wa.L; y = $wa.T; w = $wa.R - $wa.L; h = $wa.B - $wa.T } } }
# (A region of a picture as a grid of samples: its mean, its spread, how many colours, the samples themselves.)
function Sample($bmp, $r, $n) {
  $vals = New-Object System.Collections.Generic.List[int]; $cols = @{}; $sum = 0.0; $sq = 0.0
  for ($j = 0; $j -lt $n; $j++) { for ($i = 0; $i -lt $n; $i++) {
    $x = [int]($r.x + ($i + 0.5) * $r.w / $n); $y = [int]($r.y + ($j + 0.5) * $r.h / $n)
    $x = [Math]::Max(0, [Math]::Min($bmp.Width - 1, $x)); $y = [Math]::Max(0, [Math]::Min($bmp.Height - 1, $y))
    $c = $bmp.GetPixel($x, $y); $l = [int](0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B)
    $vals.Add($l); $cols["$($c.R),$($c.G),$($c.B)"] = 1; $sum += $l; $sq += $l * $l } }
  $m = $sum / $vals.Count
  @{ mean = [Math]::Round($m, 1); sd = [Math]::Round([Math]::Sqrt([Math]::Max(0, $sq / $vals.Count - $m * $m)), 1); colours = $cols.Count; v = $vals.ToArray() }
}

while ($true) {
  $line = [Console]::In.ReadLine(); if ($null -eq $line) { break }
  $out = $null
  try {
    $q = $line | ConvertFrom-Json
    switch ($q.op) {
      'windows' {
        $out = @{ screen = (Screen); tops = @([KtWin]::Tops([uint32]$q.pid) | ForEach-Object { $i = Info $_; $i.kids = @([KtWin]::Kids($_) | ForEach-Object { $k = Info $_; $k.Remove('dpi'); $k }); $i }) }
      }
      'shot' {
        $s = Screen
        $bmp = New-Object System.Drawing.Bitmap $s.w, $s.h
        $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($s.x, $s.y, 0, 0, $bmp.Size); $g.Dispose()
        $bmp.Save($q.file, [System.Drawing.Imaging.ImageFormat]::Png)
        $regions = @{}
        if ($q.regions) { foreach ($p in $q.regions.PSObject.Properties) { $r = $p.Value; $regions[$p.Name] = Sample $bmp @{ x = $r.x - $s.x; y = $r.y - $s.y; w = $r.w; h = $r.h } 24 } }
        $bmp.Dispose()
        $out = @{ file = $q.file; screen = $s; regions = $regions }
      }
      'move' { [void][KtWin]::SetCursorPos([int]$q.x, [int]$q.y); $out = @{ ok = $true } }
      'click' {
        [void][KtWin]::SetCursorPos([int]$q.x, [int]$q.y); Start-Sleep -Milliseconds 60
        $p = New-Object KtWin+POINT; $p.X = [int]$q.x; $p.Y = [int]$q.y; $under = [KtWin]::WindowFromPoint($p)
        [KtWin]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [KtWin]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
        $out = @{ ok = $true; under = @{ hwnd = [int64]$under; cls = [KtWin]::Cls($under) } }
      }
      'place' { [void][KtWin]::SetWindowPos([IntPtr][int64]$q.hwnd, [IntPtr]::Zero, [int]$q.x, [int]$q.y, [int]$q.w, [int]$q.h, 0x0014); $out = @{ ok = $true } }
      'front' { [void][KtWin]::SetForegroundWindow([IntPtr][int64]$q.hwnd); $out = @{ ok = $true } }
      'modes' { $out = @{ current = [KtWin]::Cur(); modes = @([KtWin]::All()) } }
      'res' { $out = @{ code = [KtWin]::SetRes([int]$q.w, [int]$q.h); current = [KtWin]::Cur() } }
      # (SPI_SETLOGICALDPIOVERRIDE, 0x9F: the primary display's scaling, as steps from the recommended one — what
      # Settings → Display does, without signing out. Undocumented; the answer says whether it was taken.)
      'scale' { $out = @{ ok = [KtWin]::SystemParametersInfo(0x9F, [int]$q.steps, [IntPtr]::Zero, 1) } }
      # (What is running: the web view's processes with their command lines, the ports listened on — a launch that
      # gave no CDP endpoint explained.)
      'diag' {
        $procs = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'msedgewebview2|kurokawa|Kurokawa' } | ForEach-Object { @{ pid = $_.ProcessId; parent = $_.ParentProcessId; name = $_.Name; cmd = "$($_.CommandLine)".Substring(0, [Math]::Min(600, "$($_.CommandLine)".Length)) } })
        $ports = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -ge 9000 -and $_.LocalPort -lt 10000 } | ForEach-Object { "$($_.LocalAddress):$($_.LocalPort) pid $($_.OwningProcess)" })
        $out = @{ procs = $procs; ports = $ports }
      }
      'kill' { & taskkill.exe /T /F /PID ([int]$q.pid) 2>&1 | Out-Null; $out = @{ ok = $true } }
      default { throw "unknown op $($q.op)" }
    }
  } catch { $out = @{ error = "$($_.Exception.Message)" } }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Depth 8 -Compress)); [Console]::Out.Flush()
}
