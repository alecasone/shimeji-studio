namespace ShimejiPlayer;

internal static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        try
        {
            var root = new DirectoryInfo(AppContext.BaseDirectory);
            while (root != null && !File.Exists(Path.Combine(root.FullName, "runtime", "desktop.html")))
                root = root.Parent;
            if (root == null)
                throw new FileNotFoundException("Keep the desktop player inside the Shimeji Studio folder, alongside runtime and editor.");

            using var player = new PlayerContext(root.FullName, args.FirstOrDefault());
            Application.Run(player);
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Shimeji Player", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
