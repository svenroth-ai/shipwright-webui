# spike-visible-windows.ps1 — campaign assistant-sessions, unit S (spike probe, not shipped).
# Prints every visible top-level window as JSON [{pid,title}], via user32 EnumWindows.
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class SpikeWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static List<string> List() {
    var r = new List<string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      uint pid; GetWindowThreadProcessId(h, out pid);
      r.Add(pid + "`t" + sb.ToString());
      return true;
    }, IntPtr.Zero);
    return r;
  }
}
"@
$rows = [SpikeWin]::List() | ForEach-Object {
  $p = $_ -split "`t", 2
  [pscustomobject]@{ pid = [int]$p[0]; title = $p[1] }
}
ConvertTo-Json -InputObject @($rows) -Compress
