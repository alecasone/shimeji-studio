using System.Runtime.InteropServices;
using System.Text;

namespace ShimejiPlayer;

internal static class DesktopWindows
{
    internal readonly record struct Surface(string Id, double Left, double Top, double Right, double Bottom);

    private const int ExtendedStyle = -20;
    private const int ToolWindow = 0x80, Transparent = 0x20, NoActivate = 0x08000000;
    private const int ExtendedFrameBounds = 9, Cloaked = 14;
    private static readonly HashSet<string> ShellWindows = new(StringComparer.OrdinalIgnoreCase)
    {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "#32768", "tooltips_class32"
    };

    public static List<Surface> Read(Rectangle area, double scale)
    {
        List<Surface> surfaces = [];
        var className = new StringBuilder(256);
        var shell = GetShellWindow();
        uint player = (uint)Environment.ProcessId;
        // Preserve desktop Z order so a foreground window can cover a rear ledge.
        EnumWindows((window, _) =>
        {
            if (window == shell || !IsWindowVisible(window) || IsIconic(window)) return true;
            GetWindowThreadProcessId(window, out uint owner);
            if (owner == player || (GetWindowLongW(window, ExtendedStyle) & (ToolWindow | Transparent | NoActivate)) != 0)
                return true;
            if (DwmGetWindowAttribute(window, Cloaked, out int cloaked, sizeof(int)) == 0 && cloaked != 0)
                return true;
            className.Clear();
            GetClassNameW(window, className, className.Capacity);
            if (ShellWindows.Contains(className.ToString())) return true;
            // GetWindowRect includes invisible resize margins on framed windows.
            if (DwmGetWindowAttribute(window, ExtendedFrameBounds, out WindowRect bounds, Marshal.SizeOf<WindowRect>()) != 0
                && !GetWindowRect(window, out bounds)) return true;
            if (bounds.Left >= bounds.Right || bounds.Top >= bounds.Bottom || bounds.Left >= area.Right
                || bounds.Top >= area.Bottom || bounds.Right <= area.Left || bounds.Bottom <= area.Top) return true;

            // Keep the actual edges when a window extends past the work area.
            surfaces.Add(new Surface(window.ToInt64().ToString("X"), (bounds.Left - area.Left) / scale,
                (bounds.Top - area.Top) / scale, (bounds.Right - area.Left) / scale, (bounds.Bottom - area.Top) / scale));
            return true;
        }, IntPtr.Zero);
        return surfaces;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WindowRect { public int Left, Top, Right, Bottom; }
    private delegate bool EnumWindowProc(IntPtr window, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowProc callback, IntPtr parameter);
    [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll")] private static extern int GetWindowLongW(IntPtr window, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int GetClassNameW(IntPtr window, StringBuilder name, int length);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out WindowRect bounds);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out WindowRect value, int size);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
}
