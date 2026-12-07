/* Browser-local character folders and portable Shimeji-ee character archives. */
globalThis.PackIO = (() => {
  "use strict";
  const bundle = globalThis.ShimejiBundleData;
  const states = new WeakMap();
  const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const utf8 = new TextEncoder();
  const image = /\.(png|gif|bmp|jpe?g)$/i;
  const sound = /\.(wav|aif|aiff|au|ogg|mp3)$/i;
  const config = /^(?:conf\/)?(?:actions|behaviors)\.xml$/i;

  function clean(path) {
    return String(path || "").replaceAll("\\", "/").replace(/^\/+/, "");
  }

  function validPath(path) {
    return path && path.split("/").every(part =>
      part && part !== "." && part !== ".." && !/[<>:"|?*\\\u0000-\u001f]/.test(part)
    );
  }

  function isMetadata(path) {
    return path.split("/").some(part => part.startsWith(".") || /^(Thumbs\.db|desktop\.ini|__MACOSX)$/i.test(part));
  }

  function mime(path) {
    const ext = path.split(".").pop().toLowerCase();
    return { png: "image/png", gif: "image/gif", bmp: "image/bmp", jpg: "image/jpeg", jpeg: "image/jpeg",
      wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", xml: "application/xml" }[ext] || "application/octet-stream";
  }

  function sortedPaths(assets, pattern) {
    return Array.from(assets.keys()).filter(path => pattern.test(path)).sort(natural.compare);
  }

  function makePack(name, actionsXml, behaviorsXml, assets, source, inheritedDefaults = [], external = new Map()) {
    if (!validPath(name) || name.includes("/")) throw new Error("Invalid character folder name.");
    const paths = new Map();
    for (const path of assets.keys()) {
      if (!validPath(path)) throw new Error("Invalid character asset path: " + path);
      if (paths.has(path.toLowerCase())) throw new Error("Two files share the same path: " + path);
      paths.set(path.toLowerCase(), path);
    }
    const urls = new Map();
    const pack = {
      name, actionsXml, behaviorsXml, inheritedDefaults,
      sprites: sortedPaths(assets, image),
      sounds: sortedPaths(assets, sound),
      url(reference) {
        const key = clean(reference).toLowerCase();
        const path = paths.get(key) || (sound.test(key) && paths.get("sound/" + key));
        if (!path) return "";
        if (!urls.has(path)) {
          const asset = assets.get(path);
          if (typeof asset === "number") {
            urls.set(path, "data:" + mime(path) + ";base64," + bundle.bytes[asset]);
          } else {
            urls.set(path, URL.createObjectURL(asset));
          }
        }
        return urls.get(path);
      },
      dispose() {
        for (const url of urls.values()) if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        urls.clear();
      },
    };
    states.set(pack, { source, assets, paths, urls, external, modified: new Set() });
    return pack;
  }

  function bundled(name = "Sword Kirby") {
    const stored = bundle.packs.find(pack => pack.name === name);
    if (!stored) throw new Error("Unknown bundled character: " + name);
    return makePack(name, stored.actionsXml ?? bundle.defaults.actionsXml, stored.behaviorsXml ?? bundle.defaults.behaviorsXml,
      new Map(stored.assets), "bundled", [], new Map(stored.external));
  }

  // The folder picker supplies one common directory prefix. Keep all other
  // segments so both an installation and an individual character can be opened.
  function inventory(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) throw new Error("Choose a folder containing character sprites.");
    const outer = files[0].webkitRelativePath?.split("/")[0];
    if (!outer) throw new Error("Select a character or Shimeji installation using the folder picker.");
    const indexed = new Map();
    const byLower = new Map();
    for (const file of files) {
      const fullPath = file.webkitRelativePath;
      if (!fullPath?.startsWith(outer + "/")) throw new Error("Choose a single folder at a time.");
      const path = fullPath.slice(outer.length + 1);
      if (isMetadata(path)) continue;
      indexed.set(path, file);
      byLower.set(path.toLowerCase(), file);
    }

    // Shimeji installations keep one character per immediate child of img/.
    // A folder selected directly can also have its own nested sprite assets.
    const rootConfig = [...byLower.keys()].some(path => config.test(path));
    const selectingImg = outer.toLowerCase() === "img" && !rootConfig;
    const imgPrefix = selectingImg ? "" : "img/";
    const folders = new Map();
    for (const path of indexed.keys()) {
      if (!image.test(path) || !path.toLowerCase().startsWith(imgPrefix)) continue;
      const parts = path.slice(imgPrefix.length).split("/");
      if (parts.length < 2 || parts[0].toLowerCase() === "unused") continue;
      folders.set(parts[0], path.slice(0, imgPrefix.length) + parts[0] + "/");
    }
    if (!folders.size) {
      if (![...indexed.keys()].some(path => image.test(path))) throw new Error("This folder contains no PNG, GIF, BMP or JPEG sprites.");
      folders.set(outer, "");
    }
    return { folders, indexed, byLower, installation: !selectingImg && [...folders.values()].some(Boolean) };
  }

  function listFolders(files) {
    return Array.from(inventory(files).folders.keys()).sort(natural.compare);
  }

  async function readXml(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let encoding = "utf-8";
    if ((bytes[0] === 255 && bytes[1] === 254) || (bytes[0] === 60 && bytes[1] === 0)) encoding = "utf-16le";
    else if ((bytes[0] === 254 && bytes[1] === 255) || (bytes[0] === 0 && bytes[1] === 60)) encoding = "utf-16be";
    else {
      const prolog = new TextDecoder("ascii").decode(bytes.subarray(0, 256));
      encoding = prolog.match(/<\?xml\b[^?]*\bencoding\s*=\s*['"]([^'"]+)['"]/i)?.[1] || encoding;
    }
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      throw new Error("Cannot decode " + file.name + " using " + encoding + ".");
    }
  }

  async function openFolder(fileList, selectedName) {
    const { folders, indexed, byLower, installation } = inventory(fileList);
    const name = selectedName ?? (folders.size === 1 ? folders.keys().next().value : null);
    if (!folders.has(name)) throw new Error("Choose which character to open from this installation.");
    const prefix = folders.get(name);
    const assets = new Map();
    const external = new Map();
    const externalPrefix = "conf/" + name + "/";
    for (const [fullPath, file] of indexed) {
      const inExternal = installation && fullPath.toLowerCase().startsWith(externalPrefix.toLowerCase());
      if (!inExternal && !fullPath.startsWith(prefix)) continue;
      const path = fullPath.slice(inExternal ? externalPrefix.length : prefix.length);
      if (!validPath(path)) throw new Error("Invalid character asset path: " + path);
      if (inExternal && /^(actions|behaviors)\.xml$/i.test(path)) {
        // A marker retains the higher-priority installation location. Export
        // fills both XML locations with the current edits.
        external.set(path.toLowerCase(), null);
        continue;
      }
      if (!inExternal && config.test(path)) continue;
      // Copy the bytes on import. A browser File can still depend on the
      // selected disk file when it is stored in IndexedDB for later sessions.
      const target = inExternal ? external : assets;
      target.set(path, new Blob([await file.arrayBuffer()], { type: file.type || mime(path) }));
    }
    const inherited = [];
    async function loadConfig(filename, defaultXml) {
      const keys = installation
        ? [externalPrefix + filename, prefix + "conf/" + filename, "conf/" + filename]
        : [prefix + "conf/" + filename, prefix + filename];
      for (const key of keys) {
        const file = byLower.get(key.toLowerCase());
        if (file) return readXml(file);
      }
      inherited.push(filename);
      return defaultXml;
    }
    const [actionsXml, behaviorsXml] = await Promise.all([
      loadConfig("actions.xml", bundle.defaults.actionsXml),
      loadConfig("behaviors.xml", bundle.defaults.behaviorsXml),
    ]);
    return makePack(name, actionsXml, behaviorsXml, assets, "folder", inherited, external);
  }

  function setAsset(pack, requestedPath, file) {
    const state = states.get(pack);
    const key = requestedPath.toLowerCase();
    const existing = state.paths.get(key);
    const path = existing || requestedPath;
    const oldUrl = state.urls.get(path);
    if (oldUrl?.startsWith("blob:")) URL.revokeObjectURL(oldUrl);
    state.urls.delete(path);
    state.paths.set(key, path);
    state.assets.set(path, file);
    state.modified.add(path);
    if (!existing && image.test(path)) {
      pack.sprites.push(path);
      pack.sprites.sort(natural.compare);
    }
    if (!existing && sound.test(path)) {
      pack.sounds.push(path);
      pack.sounds.sort(natural.compare);
    }
    return path;
  }

  async function addSprite(pack, file, relativePath) {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    const data = await file.arrayBuffer();
    const header = new Uint8Array(data, 0, Math.min(data.byteLength, 24));
    if (header.length < 24 || !signature.every((byte, i) => header[i] === byte) ||
      String.fromCharCode(...header.slice(12, 16)) !== "IHDR") throw new Error("Choose a PNG image.");
    const blob = new Blob([data], { type: "image/png" });
    if (typeof createImageBitmap === "function") {
      try {
        (await createImageBitmap(blob)).close();
      } catch {
        throw new Error("The PNG image could not be decoded.");
      }
    }
    let path = relativePath ?? file.name;
    if (!validPath(path) || !/\.png$/i.test(path)) throw new Error("The sprite needs a valid .png filename.");
    const state = states.get(pack);
    if (relativePath === undefined) {
      // Retain existing sprite references when an added file has the same name.
      const stem = path.slice(0, -4);
      let suffix = 2;
      while (state.paths.has(path.toLowerCase())) path = stem + "-" + suffix++ + ".png";
    }
    return setAsset(pack, path, blob);
  }

  async function createCharacter(name, file) {
    name = String(name || "").trim();
    if (!validPath(name) || name.includes("/") || /[. ]$/.test(name) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
      throw new Error("Choose a character name that can be used as a folder name.");
    }
    const pack = makePack(name, "", "", new Map(), "folder");
    await addSprite(pack, file, "shime1.png");
    const header = new DataView(await file.slice(0, 24).arrayBuffer());
    const centerX = Math.floor(header.getUint32(16) / 2);
    const height = header.getUint32(20);
    const anchor = centerX + "," + height;
    // Shimeji-ee places the virtual anchor 120 pixels below the cursor while held.
    const heldAnchor = centerX + "," + (120 + Math.floor(height / 4));
    const document = (kind, body) => '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<Mascot xmlns="http://www.group-finity.com/Mascot">\n  <' + kind + '>\n' +
      body.join('\n') + '\n  </' + kind + '>\n</Mascot>\n';
    const animated = (name, settings, velocity, duration, imageAnchor = anchor) =>
      '    <Action Name="' + name + '" ' + settings + '>\n      <Animation>\n' +
      '        <Pose Image="/shime1.png" ImageAnchor="' + imageAnchor + '" Velocity="' + velocity + '" Duration="' + duration + '" />\n' +
      '      </Animation>\n    </Action>';
    const fall = 'Type="Embedded" Class="com.group_finity.mascot.action.Fall" Gravity="2" RegistanceX="0.06" RegistanceY="0.04"';
    pack.actionsXml = document('ActionList', [
      animated('Stand', 'Type="Stay" BorderType="Floor"', '0,0', 32),
      animated('Walk', 'Type="Move" BorderType="Floor"', '-2,0', 6),
      '    <Action Name="Wander" Type="Sequence" Loop="false">\n' +
      '      <ActionReference Name="Walk" TargetX="${mascot.environment.workArea.left + Math.random() * mascot.environment.workArea.width}"/>\n    </Action>',
      animated('Fall', fall, '0,0', 4),
      animated('Dragged', 'Type="Embedded" Class="com.group_finity.mascot.action.Dragged"', '0,0', 4, heldAnchor),
      '    <Action Name="Thrown" Type="Sequence" Loop="false">\n' +
      '      <ActionReference Name="Fall" InitialVX="${mascot.environment.cursor.dx}" InitialVY="${mascot.environment.cursor.dy}"/>\n    </Action>',
      '    <Action Name="ChaseMouse" Type="Sequence" Loop="false">\n' +
      '      <ActionReference Name="Walk" TargetX="#{mascot.environment.cursor.x}" Duration="100"/>\n    </Action>'
    ]);
    pack.behaviorsXml = document('BehaviorList', [
      '    <Condition Condition="#{mascot.environment.floor.isOn(mascot.anchor) || mascot.environment.activeIE.topBorder.isOn(mascot.anchor)}">',
      '      <Behavior Name="Stand" Frequency="60"/>',
      '      <Behavior Name="Wander" Frequency="100"/>',
      '    </Condition>',
      ...['Fall','Dragged','Thrown','ChaseMouse'].map(name => '    <Behavior Name="' + name + '" Frequency="0" Hidden="true"/>')
    ]);
    return pack;
  }

  async function addSound(pack, file) {
    if (!validPath(file.name) || file.name.includes("/") || !/\.wav$/i.test(file.name))
      throw new Error("Choose a WAV sound file.");
    const data = await file.arrayBuffer();
    const header = new TextDecoder("ascii").decode(data.slice(0,12));
    if (!header.startsWith("RIFF") || header.slice(8) !== "WAVE")
      throw new Error("The file is missing its WAV header.");
    const requested = "Sound/" + file.name;
    let path = requested, suffix = 2;
    const state = states.get(pack);
    while (state.paths.has(path.toLowerCase())) path = requested.slice(0,-4) + "-" + suffix++ + ".wav";
    return setAsset(pack, path, new Blob([data], {type:"audio/wav"}));
  }

  function snapshot(pack) {
    const state = states.get(pack);
    const entries = state.source === "bundled"
      ? Array.from(state.modified, path => [path, state.assets.get(path)])
      : Array.from(state.assets.entries());
    const record = { version: 1, source: state.source, name: pack.name, entries };
    if (state.source === "folder") {
      Object.assign(record, { actionsXml: pack.actionsXml, behaviorsXml: pack.behaviorsXml,
        inheritedDefaults: pack.inheritedDefaults, external: Array.from(state.external) });
    }
    return record;
  }

  async function restore(record) {
    if (record?.version !== 1 || !Array.isArray(record.entries)) throw new Error("Unrecognized saved character pack.");
    for (const [path, data] of record.entries) {
      if (!validPath(path) || !(data instanceof Blob)) throw new Error("The saved character contains an invalid asset.");
    }
    if (record.source === "folder") {
      const external = new Map(record.external);
      for (const [path, data] of external) {
        const editedXml = /^(actions|behaviors)\.xml$/.test(path);
        if (!validPath(path) || (editedXml ? data !== null : !(data instanceof Blob))) {
          throw new Error("The saved character contains invalid installation configuration.");
        }
      }
      return makePack(record.name, record.actionsXml, record.behaviorsXml, new Map(record.entries), "folder", record.inheritedDefaults, external);
    }
    if (record.source !== "bundled") throw new Error("Unrecognized character source.");
    const pack = bundled(record.name);
    for (const [path, file] of record.entries) setAsset(pack, path, file);
    return pack;
  }

  // PNG and WAV assets can be put directly into a ZIP using the standard
  // stored-entry method. UTF-8 names maintain non-ASCII character folder names.
  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    return value;
  });

  function crc32(data) {
    let value = 0xffffffff;
    for (const byte of data) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
    return (value ^ 0xffffffff) >>> 0;
  }

  function zipHeader(length, signature) {
    const view = new DataView(new ArrayBuffer(length));
    view.setUint32(0, signature, true);
    return view;
  }

  async function storedZip(entries) {
    if (entries.length > 65535) throw new Error("Too many files for a portable character ZIP.");
    const content = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;
    for (const [path, source] of entries) {
      const name = utf8.encode(path);
      const data = typeof source === "number" ? Uint8Array.from(atob(bundle.bytes[source]), char => char.charCodeAt(0))
        : source instanceof Blob ? new Uint8Array(await source.arrayBuffer()) : source;
      const size = data.byteLength;
      if (name.length > 65535 || offset + size + name.length + 30 > 0xffffffff) throw new Error("This character exceeds the ZIP size limit.");
      const crc = crc32(data);
      const local = zipHeader(30, 0x04034b50);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(12, 0x21, true); // DOS date: 1980-01-01
      local.setUint32(14, crc, true);
      local.setUint32(18, size, true);
      local.setUint32(22, size, true);
      local.setUint16(26, name.length, true);
      const central = zipHeader(46, 0x02014b50);
      central.setUint16(4, 20, true);
      central.setUint16(6, 20, true);
      central.setUint16(8, 0x0800, true);
      central.setUint16(14, 0x21, true);
      central.setUint32(16, crc, true);
      central.setUint32(20, size, true);
      central.setUint32(24, size, true);
      central.setUint16(28, name.length, true);
      central.setUint32(42, offset, true);
      content.push(local.buffer, name, data);
      directory.push(central.buffer, name);
      offset += 30 + name.length + size;
      directorySize += 46 + name.length;
    }
    if (offset + directorySize > 0xffffffff) throw new Error("This character exceeds the ZIP size limit.");
    const end = zipHeader(22, 0x06054b50);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);
    return new Blob([...content, ...directory, end.buffer], { type: "application/zip" });
  }

  function exportZip(pack, actionsXml = pack.actionsXml, behaviorsXml = pack.behaviorsXml) {
    const prefix = "img/" + pack.name + "/";
    const state = states.get(pack);
    const entries = Array.from(state.assets, ([path, data]) => [prefix + path, data]);
    // The browser emits UTF-8 even for a pack originally saved in another encoding.
    const encodeXml = xml => utf8.encode(xml.replace(/^(\s*<\?xml\b[^?]*\bencoding\s*=\s*)["'][^"']*["']/i, '$1"UTF-8"'));
    const current = new Map([["actions.xml", encodeXml(actionsXml)], ["behaviors.xml", encodeXml(behaviorsXml)]]);
    for (const [path, data] of current) entries.push([prefix + "conf/" + path, data]);
    for (const [path, data] of state.external) entries.push(["conf/" + pack.name + "/" + path, data ?? current.get(path)]);
    return storedZip(entries);
  }

  return Object.freeze({ bundledNames: Object.freeze(bundle.packs.map(pack => pack.name)),
    bundled, listFolders, openFolder, createCharacter, addSprite, addSound, exportZip, snapshot, restore });
})();
