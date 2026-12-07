using System.IO.Compression;
using System.Xml;

namespace ShimejiPlayer;

internal sealed record CharacterFile(string Path, string DataUrl);
internal sealed record CharacterFiles(string Name, string ActionsXml, string BehaviorsXml, List<CharacterFile> Files)
{
    private static readonly HashSet<string> ImageTypes = new(StringComparer.OrdinalIgnoreCase) { ".png", ".bmp", ".gif", ".jpg", ".jpeg" };
    private static readonly Dictionary<string, string> MediaTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".png"] = "image/png", [".bmp"] = "image/bmp", [".gif"] = "image/gif", [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg",
        [".wav"] = "audio/wav", [".aif"] = "audio/aiff", [".aiff"] = "audio/aiff", [".au"] = "audio/basic", [".ogg"] = "audio/ogg", [".mp3"] = "audio/mpeg"
    };
    private sealed record Asset(string Path, long Length, Func<Stream> Open);

    public static CharacterFiles? Open(string source, string appRoot, Func<List<string>, string?> choose)
    {
        if (Directory.Exists(source))
        {
            var root = new DirectoryInfo(source);
            var walk = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint | FileAttributes.Hidden | FileAttributes.System };
            var items = root.EnumerateFiles("*", walk)
                .Where(f => IsRelevant(f.Name))
                .Select(f => new Asset(System.IO.Path.GetRelativePath(root.FullName, f.FullName).Replace('\\', '/'), f.Length, f.OpenRead));
            return Load(items, root.Name, appRoot, choose);
        }
        if (!File.Exists(source) || !source.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
            throw new FileNotFoundException("Choose a character folder or a Shimeji character ZIP.", source);
        using var zip = ZipFile.OpenRead(source);
        var entries = zip.Entries.Where(e => IsRelevant(e.Name))
            .Select(e => new Asset(e.FullName.Replace('\\', '/'), e.Length, e.Open));
        return Load(entries, System.IO.Path.GetFileNameWithoutExtension(source), appRoot, choose);
    }

    private static bool IsRelevant(string file) => MediaTypes.ContainsKey(System.IO.Path.GetExtension(file)) ||
        file.Equals("actions.xml", StringComparison.OrdinalIgnoreCase) || file.Equals("behaviors.xml", StringComparison.OrdinalIgnoreCase);

    private static CharacterFiles? Load(IEnumerable<Asset> entries, string outerName, string appRoot, Func<List<string>, string?> choose)
    {
        var assets = new Dictionary<string, Asset>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in entries)
        {
            var parts = item.Path.Split('/');
            if (parts.Any(p => p.Length == 0 || p.StartsWith('.') || p.Equals("__MACOSX", StringComparison.OrdinalIgnoreCase))) continue;
            if (!assets.TryAdd(item.Path, item)) throw new InvalidDataException("The character has two files with the same path: " + item.Path);
        }
        if (assets.Count == 0) throw new InvalidDataException("This location contains no character assets.");
        string name = outerName, prefix = "";
        // Standard Shimeji-ee installs and Studio ZIPs put image sets directly under img/.
        var sets = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in assets.Values.Where(i => ImageTypes.Contains(System.IO.Path.GetExtension(i.Path))))
        {
            var parts = item.Path.Split('/');
            int img = Array.FindIndex(parts, p => p.Equals("img", StringComparison.OrdinalIgnoreCase));
            int at = img >= 0 ? img + 1 : (outerName.Equals("img", StringComparison.OrdinalIgnoreCase) ? 0 : -1);
            if (at < 0 || at >= parts.Length - 1 || parts[at].Equals("unused", StringComparison.OrdinalIgnoreCase)) continue;
            sets[parts[at]] = string.Join('/', parts.Take(at + 1)) + "/";
        }
        if (sets.Count > 0)
        {
            var names = sets.Keys.Order(StringComparer.CurrentCultureIgnoreCase).ToList();
            var selected = names.Count == 1 ? names[0] : choose(names);
            if (selected == null) return null;
            name = selected;
            prefix = sets[name];
        }
        // A ZIP with just a wrapping character directory is also common.
        else if (!assets.Keys.Any(p => !p.Contains('/')) && assets.Keys.Select(p => p.Split('/')[0]).Distinct(StringComparer.OrdinalIgnoreCase).Count() == 1)
        {
            name = assets.Keys.First().Split('/')[0];
            prefix = name + "/";
        }
        int imgStart = prefix.LastIndexOf("img/", StringComparison.OrdinalIgnoreCase);
        var install = imgStart >= 0 ? prefix[..imgStart] : null;
        string Xml(string file)
        {
            var paths = new List<string>();
            if (install != null) paths.Add(install + "conf/" + name + "/" + file);
            paths.Add(prefix + "conf/" + file);
            if (install != null) paths.Add(install + "conf/" + file);
            paths.Add(prefix + file);
            var asset = paths.Select(path => assets.GetValueOrDefault(path)).FirstOrDefault(item => item != null);
            if (asset?.Length > 16 * 1024 * 1024) throw new InvalidDataException(file + " is too large to load.");
            using var stream = asset == null ? File.OpenRead(System.IO.Path.Combine(appRoot, "conf", file)) : asset.Open();
            var doc = new XmlDocument { PreserveWhitespace = true, XmlResolver = null };
            using var reader = XmlReader.Create(stream, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null });
            doc.Load(reader);
            return doc.OuterXml;
        }
        var files = new List<CharacterFile>();
        long bytes = 0;
        foreach (var item in assets.Values)
        {
            if (!item.Path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) ||
                !MediaTypes.TryGetValue(System.IO.Path.GetExtension(item.Path), out var type)) continue;
            bytes += item.Length;
            if (bytes > 256L * 1024 * 1024) throw new InvalidDataException("The character's media exceed the 256 MB player limit.");
            using var source = item.Open();
            using var data = new MemoryStream((int)item.Length);
            source.CopyTo(data);
            files.Add(new(item.Path[prefix.Length..], "data:" + type + ";base64," + Convert.ToBase64String(data.GetBuffer(), 0, checked((int)data.Length))));
        }
        if (!files.Any(file => ImageTypes.Contains(System.IO.Path.GetExtension(file.Path)))) throw new InvalidDataException("The character contains no sprites.");
        return new(name, Xml("actions.xml"), Xml("behaviors.xml"), files);
    }
}
