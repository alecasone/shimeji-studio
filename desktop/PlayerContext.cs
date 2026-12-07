using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace ShimejiPlayer;

internal sealed class PlayerContext : ApplicationContext
{
    private const string PageUrl = "https://shimeji.local/runtime/desktop.html";
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private readonly string root;
    private string? initialPack;
    private readonly Form engine = new() { ShowInTaskbar = false, Text = "Shimeji engine" };
    private readonly Dictionary<int, SpriteWindow> sprites = [];
    private HashSet<int> roster = [1];
    private int activeId = 1;
    private readonly ContextMenuStrip menu = new();
    private readonly ToolStripMenuItem actionMenu = new("Play action");
    private readonly ToolStripMenuItem soundMenu = new("Play sounds") { Checked = true, CheckOnClick = true };
    private readonly ToolStripMenuItem removeMenu = new("Remove selected mascot") { Enabled = false };
    private readonly ToolStripMenuItem packLabel = new("Sword Kirby") { Enabled = false };
    private readonly NotifyIcon tray;
    private readonly System.Windows.Forms.Timer timer = new() { Interval = 40 };
    private CoreWebView2Controller? controller;
    private CoreWebView2? web;
    private Dictionary<string, string> assets = new(StringComparer.OrdinalIgnoreCase);
    private Dictionary<string, string>? pendingAssets;
    private string? pendingName, lastError;
    private bool closing, ready;
    private int loadGeneration;

    public PlayerContext(string root, string? initialPack)
    {
        this.root = root;
        this.initialPack = initialPack;
        menu.Items.Add(packLabel);
        menu.Items.Add(actionMenu);
        menu.Items.Add("Add mascot", null, (_, _) => Post(new { type = "spawn" }));
        removeMenu.Click += (_, _) => Post(new { type = "remove", id = activeId });
        menu.Items.Add(removeMenu);
        soundMenu.CheckedChanged += (_, _) => Post(new { type = "sound", enabled = soundMenu.Checked });
        menu.Items.Add(soundMenu);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Sword Kirby", null, (_, _) => ChooseBundled("Sword Kirby"));
        menu.Items.Add("Kirby", null, (_, _) => ChooseBundled("Kirby"));
        menu.Items.Add("Open character folder…", null, (_, _) => SelectFolder());
        menu.Items.Add("Open character ZIP…", null, (_, _) => SelectZip());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit Shimeji Player", null, (_, _) => ExitThread());
        tray = new NotifyIcon { Icon = LoadIcon(), Text = "Shimeji Player", ContextMenuStrip = menu, Visible = true };
        tray.DoubleClick += (_, _) => menu.Show(Cursor.Position);
        timer.Tick += (_, _) => SendEnvironment();
        _ = engine.Handle;
        engine.BeginInvoke(Start);
    }

    private Icon LoadIcon()
    {
        string file = Path.Combine(root, "desktop", "player.ico");
        return File.Exists(file) ? new Icon(file) : (Icon)SystemIcons.Application.Clone();
    }

    private async void Start()
    {
        try
        {
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Shimeji Studio", "WebView2");
            var options = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile, options);
            if (closing) return;
            controller = await environment.CreateCoreWebView2ControllerAsync(engine.Handle);
            if (closing) { controller.Close(); return; }
            controller.Bounds = new Rectangle(0, 0, 1, 1);
            controller.IsVisible = false;
            web = controller.CoreWebView2;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.AreDefaultScriptDialogsEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.SetVirtualHostNameToFolderMapping("shimeji.local", root, CoreWebView2HostResourceAccessKind.DenyCors);
            web.NavigationStarting += (_, e) => { if (e.Uri != PageUrl) e.Cancel = true; };
            web.NewWindowRequested += (_, e) => e.Handled = true;
            web.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            web.NavigationCompleted += (_, e) =>
            {
                if (!e.IsSuccess && !closing) Fail("The player page could not be opened: " + e.WebErrorStatus);
            };
            web.ProcessFailed += (_, e) =>
            {
                if (!closing && e.ProcessFailedKind is CoreWebView2ProcessFailedKind.BrowserProcessExited or CoreWebView2ProcessFailedKind.RenderProcessExited)
                    Fail("The player engine stopped. Restart Shimeji Player to continue.");
            };
            web.WebMessageReceived += OnMessage;
            web.Navigate(PageUrl);
        }
        catch (Exception error)
        {
            if (!closing) Fail("Could not start the desktop player. " + error.Message);
        }
    }

    private void Fail(string message)
    {
        MessageBox.Show(message, "Shimeji Player", MessageBoxButtons.OK, MessageBoxIcon.Error);
        ExitThread();
    }

    private Rectangle Area => Screen.PrimaryScreen?.WorkingArea ?? SystemInformation.WorkingArea;
    private double Scale => engine.DeviceDpi / 96d;
    private (double x, double y) WorkPoint(Point point)
    {
        var area = Area;
        return ((point.X - area.Left) / Scale, (point.Y - area.Top) / Scale);
    }

    private void SendEnvironment()
    {
        if (!ready) return;
        var area = Area;
        double scale = Scale;
        var cursor = WorkPoint(Cursor.Position);
        Post(new { type = "environment", width = area.Width / scale, height = area.Height / scale,
            cursor = new { cursor.x, cursor.y }, scale, windows = DesktopWindows.Read(area, scale) });
    }

    private void Post(object message)
    {
        if (!closing && ready) web?.PostWebMessageAsJson(JsonSerializer.Serialize(message, Json));
    }

    private void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (closing || e.Source != PageUrl) return;
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var message = doc.RootElement;
            switch (message.GetProperty("type").GetString())
            {
                case "ready":
                    ready = true;
                    SendEnvironment();
                    Post(new { type = "sound", enabled = soundMenu.Checked });
                    timer.Start();
                    if (initialPack != null) { var path = initialPack; initialPack = null; OpenPack(path); }
                    break;
                case "frame":
                    Draw(message);
                    break;
                case "actions":
                    ReplaceActions(message);
                    break;
                case "roster":
                    SetRoster(message);
                    break;
                case "error":
                    pendingAssets = null; pendingName = null;
                    Notify(message.GetProperty("message").GetString() ?? "The engine could not play this character.");
                    break;
                case "close":
                    ExitThread();
                    break;
            }
        }
        catch (Exception error) { Notify(error.Message); }
    }

    private void Draw(JsonElement m)
    {
        int id = m.TryGetProperty("id", out var idField) ? idField.GetInt32() : 1;
        var sprite = WindowFor(id);
        string? source = m.GetProperty("src").GetString();
        if (string.IsNullOrEmpty(source)) { sprite.Hide(); return; }
        if (!source.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
        {
            var path = source.Replace('\\', '/').TrimStart('/');
            source = pendingAssets?.GetValueOrDefault(path) ?? assets.GetValueOrDefault(path);
            if (source == null) throw new InvalidDataException("Missing sprite: " + path);
        }
        var area = Area;
        double scale = Scale;
        int Px(string key) => checked((int)Math.Round(m.GetProperty(key).GetDouble() * scale));
        var bounds = new Rectangle(area.X + Px("x"), area.Y + Px("y"), Px("width"), Px("height"));
        if (bounds.Width < 1 || bounds.Height < 1 || bounds.Width > 8192 || bounds.Height > 8192)
            throw new InvalidDataException("The character supplied invalid sprite dimensions.");
        sprite.Draw(source, m.TryGetProperty("flip", out var flip) && flip.GetBoolean(), bounds);
    }

    private SpriteWindow WindowFor(int id)
    {
        if (sprites.TryGetValue(id, out var existing)) return existing;
        var sprite = new SpriteWindow();
        sprites.Add(id, sprite);
        sprite.MenuRequested += () => { activeId = id; menu.Show(Cursor.Position); };
        sprite.PointerPhase += (phase, point) =>
        {
            activeId = id;
            var cursor = WorkPoint(point);
            Post(new { type = "pointer", id, phase, cursor.x, cursor.y });
        };
        sprite.ExitRequested += () => { if (!closing && sprites.ContainsKey(id)) ExitThread(); };
        return sprite;
    }

    private void SetRoster(JsonElement message)
    {
        roster = message.GetProperty("ids").EnumerateArray().Select(item => item.GetInt32()).ToHashSet();
        foreach (int id in sprites.Keys.Except(roster).ToList())
        {
            var old = sprites[id];
            sprites.Remove(id);
            old.Dispose();
        }
        if (!roster.Contains(activeId)) activeId = roster.FirstOrDefault(1);
        removeMenu.Enabled = roster.Count > 1;
    }

    private void ReplaceActions(JsonElement message)
    {
        if (pendingAssets != null) { assets = pendingAssets; pendingAssets = null; }
        if (pendingName != null) { packLabel.Text = pendingName; pendingName = null; }
        while (actionMenu.DropDownItems.Count != 0) actionMenu.DropDownItems[0].Dispose();
        foreach (var item in message.GetProperty("names").EnumerateArray())
        {
            string? name = item.GetString();
            if (!string.IsNullOrWhiteSpace(name))
                actionMenu.DropDownItems.Add(name, null, (_, _) => Post(new { type = "action", id = activeId, name }));
        }
        actionMenu.Enabled = actionMenu.DropDownItems.Count > 0;
    }

    private void Notify(string text)
    {
        if (text == lastError) return;
        lastError = text;
        tray.ShowBalloonTip(4500, "Shimeji Player", text, ToolTipIcon.Warning);
    }

    private void ChooseBundled(string name)
    {
        if (!ready) return;
        ++loadGeneration;
        pendingName = name; pendingAssets = new(StringComparer.OrdinalIgnoreCase); lastError = null;
        Post(new { type = "choose", name });
    }

    private void SelectFolder()
    {
        using var picker = new FolderBrowserDialog { Description = "Choose a Shimeji character folder or installation", UseDescriptionForTitle = true };
        if (picker.ShowDialog() == DialogResult.OK) OpenPack(picker.SelectedPath);
    }

    private void SelectZip()
    {
        using var picker = new OpenFileDialog { Title = "Open a Shimeji character ZIP", Filter = "Character ZIP (*.zip)|*.zip" };
        if (picker.ShowDialog() == DialogResult.OK) OpenPack(picker.FileName);
    }

    private string? ChooseCharacter(List<string> names)
    {
        if (engine.InvokeRequired) return (string?)engine.Invoke(() => ChooseCharacter(names));
        using var dialog = new Form { Text = "Choose a character", FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterScreen,
            ClientSize = new Size(300, 104), MaximizeBox = false, MinimizeBox = false };
        var list = new ComboBox { Left = 12, Top = 14, Width = 276, DropDownStyle = ComboBoxStyle.DropDownList };
        list.Items.AddRange(names.Cast<object>().ToArray()); list.SelectedIndex = 0;
        var ok = new Button { Text = "Open", DialogResult = DialogResult.OK, Left = 204, Top = 58, Width = 84 };
        dialog.Controls.Add(list); dialog.Controls.Add(ok); dialog.AcceptButton = ok;
        return dialog.ShowDialog() == DialogResult.OK ? list.SelectedItem as string : null;
    }

    private async void OpenPack(string path)
    {
        if (!ready) { initialPack = path; return; }
        int generation = ++loadGeneration;
        try
        {
            var data = await Task.Run(() => CharacterFiles.Open(path, root, ChooseCharacter));
            if (data == null || closing || generation != loadGeneration) return;
            pendingName = data.Name;
            pendingAssets = data.Files.ToDictionary(f => f.Path, f => f.DataUrl, StringComparer.OrdinalIgnoreCase);
            lastError = null;
            Post(new { type = "pack", data.Name, data.ActionsXml, data.BehaviorsXml, data.Files });
        }
        catch (Exception error)
        {
            if (!closing && generation == loadGeneration)
                MessageBox.Show(error.Message, "Could not open character", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    protected override void ExitThreadCore()
    {
        if (closing) return;
        closing = true;
        timer.Stop();
        tray.Visible = false;
        controller?.Close();
        foreach (var sprite in sprites.Values) sprite.Dispose();
        sprites.Clear(); engine.Dispose();
        tray.Icon?.Dispose(); tray.Dispose(); timer.Dispose(); menu.Dispose();
        base.ExitThreadCore();
    }
}
