/* Read ordinary ZIP32 archives as the same relative-path Files a folder picker provides. */
globalThis.ShimejiZip = (() => {
  "use strict";
  const MiB = 1024 * 1024;
  const utf8 = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true});
  const cp437 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»" +
    "░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀" +
    "αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";
  const crcTable = Uint32Array.from({length: 256}, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = (n & 1 ? 0xedb88320 : 0) ^ (n >>> 1);
    return n;
  });
  function crcUpdate(crc, bytes) {
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    return crc;
  }
  function fail(message) {
    throw new Error("Cannot open ZIP: " + message);
  }
  function decodeName(raw, flags, extras) {
    let unicodeName;
    const view = new DataView(extras.buffer, extras.byteOffset, extras.byteLength);
    for (let i = 0; i < extras.length;) {
      if (i + 4 > extras.length) fail("invalid extra field.");
      const id = view.getUint16(i, true), size = view.getUint16(i + 2, true);
      i += 4;
      if (i + size > extras.length) fail("truncated extra field.");
      if (id === 0x7075 && size >= 5 && extras[i] === 1 &&
          view.getUint32(i + 1, true) === ((crcUpdate(-1, raw) ^ -1) >>> 0)) {
        unicodeName = extras.subarray(i + 5, i + size);
      }
      i += size;
    }
    try {
      return utf8.decode(unicodeName || raw);
    } catch {
      if (unicodeName || (flags & 0x800)) fail("a filename contains invalid UTF-8.");
      return Array.from(raw, byte => byte < 128 ? String.fromCharCode(byte) : cp437[byte - 128]).join("");
    }
  }

  function entriesFrom(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = offset => view.getUint16(offset, true);
    const u32 = offset => view.getUint32(offset, true);
    let end = bytes.length - 22;
    const earliest = Math.max(0, end - 65535);
    while (end >= earliest && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
    if (end < earliest) fail("the ZIP directory is missing or truncated.");
    if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) fail("split archives are unsupported.");
    const count = u16(end + 10), directory = u32(end + 16), directorySize = u32(end + 12);
    if (count === 65535 || directory === 0xffffffff || directorySize === 0xffffffff) fail("ZIP64 archives are unsupported.");
    if (count > 16384) fail("the archive contains more than 16,384 entries.");
    if (directory + directorySize !== end) fail("invalid central directory bounds.");
    const entries = [], occupied = [], seen = new Set();
    let cursor = directory, expanded = 0;
    for (let n = 0; n < count; n++) {
      if (cursor + 46 > end || u32(cursor) !== 0x02014b50) fail("invalid central directory entry.");
      const flags = u16(cursor + 8), method = u16(cursor + 10);
      if (flags & 1) fail("encrypted archives are unsupported.");
      if ((flags & ~0x80e) || (method !== 0 && method !== 8)) fail("use stored or deflated ZIP entries.");
      const crc = u32(cursor + 16), compressed = u32(cursor + 20), size = u32(cursor + 24);
      const nameLen = u16(cursor + 28), extraLen = u16(cursor + 30), commentLen = u16(cursor + 32);
      const local = u32(cursor + 42), next = cursor + 46 + nameLen + extraLen + commentLen;
      if (u16(cursor + 34) || next > end || !nameLen) fail("truncated or split ZIP entry.");
      const raw = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
      const extra = bytes.subarray(cursor + 46 + nameLen, cursor + 46 + nameLen + extraLen);
      const name = decodeName(raw, flags, extra).replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
      const isDirectory = name.endsWith("/");
      const parts = (isDirectory ? name.slice(0, -1) : name).split("/");
      if (name.length > 4096 || parts.length > 128) fail("a file path exceeds the import limit.");
      if (name && parts.some(part => !part || part === "." || part === ".." || /[<>:"|?*\x00-\x1f]/.test(part))) fail("invalid file path.");
      if (!name && size) fail("unnamed file entry.");
      if (size > 128 * MiB || (expanded += size) > 256 * MiB) fail("the expanded pack exceeds the import size limit.");
      if (method === 0 && compressed !== size) fail("invalid stored entry length.");
      if (local + 30 > directory || u32(local) !== 0x04034b50 ||
          u16(local + 6) !== flags || u16(local + 8) !== method || u16(local + 26) !== nameLen) fail("invalid local file header.");
      const dataOffset = local + 30 + nameLen + u16(local + 28);
      if (dataOffset + compressed > directory || !raw.every((b, i) => b === bytes[local + 30 + i])) fail("invalid file boundaries.");
      // With a data descriptor (bit 3), lengths and CRC are in the central directory.
      if (!(flags & 8) && (u32(local + 14) !== crc || u32(local + 18) !== compressed || u32(local + 22) !== size)) fail("conflicting file sizes or checksums.");
      occupied.push([local, dataOffset + compressed]);
      if (isDirectory && size !== 0) fail("directory entry has file contents.");
      if (name && !isDirectory && !parts.some(part => part.startsWith(".") || /^(?:__MACOSX|Thumbs\.db|desktop\.ini)$/i.test(part))) {
        const key = name.toLowerCase();
        if (seen.has(key)) fail("duplicate filename “" + name + "”.");
        seen.add(key);
        entries.push({name, parts, dataOffset, compressed, size, crc, method});
      }
      cursor = next;
    }
    if (cursor !== end) fail("inconsistent central directory length.");
    occupied.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < occupied.length; i++) if (occupied[i][0] < occupied[i - 1][1]) fail("overlapping file entries.");
    return entries;
  }

  function layout(entries, archiveName) {
    const sprites = entries.filter(e => /\.(png|jpe?g|gif|bmp)$/i.test(e.name));
    if (!sprites.length) fail("no character sprites were found.");
    const archiveRoot = archiveName.replace(/\.zip$/i, "").replace(/[<>:"|?*\\/\x00-\x1f]/g, "_").trim();
    // A neutral outer folder lets PackIO identify img/ installations even when
    // the archive itself is called img.zip.
    const installPrefixes = new Set();
    for (const {parts} of sprites) {
      const index = parts.findIndex((p, i) => p.toLowerCase() === "img" && i + 2 < parts.length);
      if (index !== -1) installPrefixes.add(parts.slice(0, index).join("/"));
    }
    if (installPrefixes.size === 1) {
      const [directory] = installPrefixes;
      const prefix = directory && directory + "/";
      return entries.filter(e => e.name.startsWith(prefix)).map(e => [e, "Shimeji pack/" + e.name.slice(prefix.length)]);
    }
    if (installPrefixes.size > 1) fail("open one Shimeji installation at a time.");

    // Find a character's XML directory before using the archive's shared path.
    // This also handles an enclosing release README beside the character folder.
    const roots = new Set();
    const spriteDirectories = new Set([""]);
    for (const {parts} of sprites) {
      for (let i = 1; i < parts.length; i++) spriteDirectories.add(parts.slice(0, i).join("/"));
    }
    for (const entry of entries) {
      if (!/^(actions|behaviors)\.xml$/i.test(entry.parts.at(-1))) continue;
      const insideConf = entry.parts.at(-2)?.toLowerCase() === "conf";
      const directory = entry.parts.slice(0, insideConf ? -2 : -1).join("/");
      if (spriteDirectories.has(directory)) roots.add(directory);
    }
    if (roots.size > 1) {
      function enclosingRoot(parts) {
        if (roots.has("")) return "";
        for (let i = 1; i <= parts.length; i++) {
          const path = parts.slice(0, i).join("/");
          if (roots.has(path)) return path;
        }
        return null;
      }
      const paths = [...roots].filter(p => enclosingRoot(p.split("/")) === p);
      if (paths.length > 1) {
        const names = paths.map(p => p.split("/").at(-1).toLowerCase());
        if (new Set(names).size !== paths.length) fail("multiple characters share the same folder name.");
        return entries.flatMap(e => {
          const root = enclosingRoot(e.parts.slice(0, -1));
          return root ? [[e, "Shimeji pack/img/" + root.split("/").at(-1) + "/" + e.name.slice(root.length + 1)]] : [];
        });
      }
      roots.clear();
      roots.add(paths[0]);
    }
    let base;
    if (roots.size) [base] = roots;
    else {
      const first = sprites[0].parts;
      let length = first.length - 1;
      for (const {parts} of entries) {
        // Release notes beside a wrapped character need not change its name.
        if (parts.length === 1 && /^(?:readme|licen[cs]e)(?:\.|$)/i.test(parts[0])) continue;
        let i = 0;
        while (i < length && i < parts.length - 1 && first[i] === parts[i]) i++;
        length = i;
      }
      base = first.slice(0, length).join("/");
    }
    const name = base.split("/").at(-1) || (!/^\.*$/.test(archiveRoot) && archiveRoot) || "Character";
    const prefix = base && base + "/";
    return entries.filter(e => e.name.startsWith(prefix)).map(e => [e, name + "/" + e.name.slice(prefix.length)]);
  }

  async function unpack(archive, bytes, entry) {
    const {dataOffset, compressed, size, crc, method, name} = entry;
    if (method === 0) {
      if (((crcUpdate(-1, bytes.subarray(dataOffset, dataOffset + size)) ^ -1) >>> 0) !== crc) fail("checksum mismatch for “" + name + "”.");
      return [archive.slice(dataOffset, dataOffset + size)];
    }
    let inflate;
    try { inflate = new DecompressionStream("deflate-raw"); }
    catch { fail("this browser needs deflate-raw support to open compressed packs."); }
    const reader = archive.slice(dataOffset, dataOffset + compressed).stream().pipeThrough(inflate).getReader();
    const parts = [];
    let actual = 0, checksum = -1;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        actual += value.byteLength;
        if (actual > size) {
          await reader.cancel();
          fail("invalid expanded size for “" + name + "”.");
        }
        checksum = crcUpdate(checksum, value);
        parts.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (actual !== size || ((checksum ^ -1) >>> 0) !== crc) fail("invalid size or checksum for “" + name + "”.");
    return parts;
  }

  async function read(file) {
    if (!(file instanceof Blob) || file.size < 22) fail("choose a ZIP containing a character pack.");
    if (file.size > 256 * MiB) fail("the archive exceeds the 256 MiB import limit.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const normalized = layout(entriesFrom(bytes), file.name || "Character");
    const files = [];
    for (const [entry, path] of normalized) {
      const parts = await unpack(file, bytes, entry);
      const restored = new File(parts, entry.parts.at(-1), {lastModified: file.lastModified ?? Date.now()});
      Object.defineProperty(restored, "webkitRelativePath", {value: path});
      files.push(restored);
    }
    return files;
  }

  return Object.freeze({read});
})();
