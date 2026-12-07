using System.ComponentModel;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace ShimejiPlayer;

// A layered window gives Windows the actual alpha mask for both compositing
// and hit testing. Fully transparent sprite pixels pass clicks to the desktop.
internal sealed class SpriteWindow : Form
{
    private const int WsExLayered = 0x80000, WsExToolWindow = 0x80, WsExNoActivate = 0x08000000;
    private string? previousSource;
    private bool previousFlip, dragging;
    private Size previousSize;
    public event Action<string, Point>? PointerPhase;
    public event Action? ExitRequested;
    public event Action? MenuRequested;

    public SpriteWindow()
    {
        Text = "Shimeji mascot";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        Bounds = new Rectangle(0, 0, 1, 1);
        Cursor = Cursors.Hand;
    }

    protected override bool ShowWithoutActivation => true;
    protected override CreateParams CreateParams
    {
        get
        {
            var parameters = base.CreateParams;
            parameters.ExStyle |= WsExLayered | WsExToolWindow | WsExNoActivate;
            return parameters;
        }
    }

    public void Draw(string dataUrl, bool flip, Rectangle bounds)
    {
        if (dataUrl == previousSource && previousFlip == flip && previousSize == bounds.Size && Visible)
        {
            if (Location != bounds.Location) Location = bounds.Location;
            return;
        }
        int comma = dataUrl.IndexOf(',');
        if (comma < 0 || !dataUrl.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("The frame is missing its sprite image.");
        using var bytes = new MemoryStream(Convert.FromBase64String(dataUrl[(comma + 1)..]));
        using var image = Image.FromStream(bytes);
        using var surface = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(surface))
        {
            g.CompositingMode = CompositingMode.SourceCopy;
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            if (flip)
            {
                g.TranslateTransform(bounds.Width, 0);
                g.ScaleTransform(-1, 1);
            }
            g.DrawImage(image, new Rectangle(0, 0, bounds.Width, bounds.Height));
        }
        SetLayer(surface, bounds);
        previousSource = dataUrl;
        previousFlip = flip;
        previousSize = bounds.Size;
        if (!Visible) Show();
    }

    private void SetLayer(Bitmap bitmap, Rectangle bounds)
    {
        IntPtr dc = GetDC(IntPtr.Zero);
        IntPtr memory = CreateCompatibleDC(dc);
        IntPtr nativeBitmap = IntPtr.Zero, original = IntPtr.Zero;
        try
        {
            nativeBitmap = bitmap.GetHbitmap(Color.FromArgb(0));
            original = SelectObject(memory, nativeBitmap);
            var origin = Point.Empty;
            var position = bounds.Location;
            var size = bounds.Size;
            var alpha = new BlendFunction { Opacity = 255, AlphaFormat = 1 };
            if (!UpdateLayeredWindow(Handle, dc, ref position, ref size, memory, ref origin, 0, ref alpha, 2))
                throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        finally
        {
            if (original != IntPtr.Zero) SelectObject(memory, original);
            if (nativeBitmap != IntPtr.Zero) DeleteObject(nativeBitmap);
            DeleteDC(memory);
            ReleaseDC(IntPtr.Zero, dc);
        }
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button == MouseButtons.Left)
        {
            dragging = true;
            Capture = true;
            PointerPhase?.Invoke("down", PointToScreen(e.Location));
        }
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (dragging) PointerPhase?.Invoke("move", PointToScreen(e.Location));
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (e.Button == MouseButtons.Left) EndDrag(PointToScreen(e.Location));
        if (e.Button == MouseButtons.Right) MenuRequested?.Invoke();
    }

    protected override void OnMouseCaptureChanged(EventArgs e)
    {
        base.OnMouseCaptureChanged(e);
        if (!Capture) EndDrag(Cursor.Position);
    }

    private void EndDrag(Point location)
    {
        if (!dragging) return;
        dragging = false;
        Capture = false;
        PointerPhase?.Invoke("up", location);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        base.OnFormClosed(e);
        ExitRequested?.Invoke();
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct BlendFunction { public byte Operation, Flags, Opacity, AlphaFormat; }
    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr window, IntPtr dc);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr obj);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UpdateLayeredWindow(IntPtr window, IntPtr dc, ref Point position, ref Size size, IntPtr source,
        ref Point origin, uint color, ref BlendFunction blend, uint flags);
}
