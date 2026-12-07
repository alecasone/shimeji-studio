(() => {
  'use strict';
  const host = window.chrome?.webview;
  if (!host) return;
  const send = (message) => host.postMessage(message);
  const notice = (message) => send({ type: 'error', message: String(message) });
  let area, current, model, engine, renderer, builtin, drag;
  let roster = '',
    selected = null;
  const frames = new Map();
  let soundEnabled = true;

  function importedPack(message) {
    const files = new Map(message.files.map((file) => [key(file.path), file.dataUrl]));
    function key(path) {
      return String(path || '')
        .replaceAll('\\', '/')
        .replace(/^\/+/, '')
        .toLowerCase();
    }
    return {
      name: message.name,
      actionsXml: message.actionsXml,
      behaviorsXml: message.behaviorsXml,
      url(path) {
        return files.get(key(path)) || files.get('sound/' + key(path)) || '';
      },
      dispose() {},
    };
  }
  function start() {
    if (!area || !model) return;
    engine = new ShimejiEngine(model, {
      width: area.width,
      height: area.height,
      topInset: 0,
      maxPets: 8,
      onWarning: notice,
    });
    engine.setWindows(area.windows || []);
    const pet = engine.spawn({ x: area.width * 0.58, y: area.height });
    selected = pet.id;
    const walk = model.actions().find((node) => node.getAttribute('Name') === 'Walk');
    if (walk) engine.triggerAction(pet, 'Walk');
    engine.tick();
    roster = '';
    frames.clear();
    drag = null;
    send({
      type: 'actions',
      names: model
        .actions()
        .map((n) => n.getAttribute('Name'))
        .filter(Boolean),
    });
  }
  function load(pack, isBundled) {
    const parsed = ShimejiModel.parse(pack.actionsXml, pack.behaviorsXml);
    if (!parsed.actions().length) throw new Error('This pack contains no actions.');
    renderer?.dispose();
    current?.dispose();
    current = pack;
    builtin = isBundled;
    model = parsed;
    renderer = new MascotSprites(pack, draw);
    start();
  }
  function draw() {
    const ids = engine.pets.map((p) => p.id);
    if (roster !== ids.join(',')) {
      roster = ids.join(',');
      for (const id of frames.keys()) if (!ids.includes(id)) frames.delete(id);
      send({ type: 'roster', ids });
    }
    for (const pet of engine.pets) drawPet(pet);
  }
  function drawPet(pet) {
    renderer.sound(pet, soundEnabled);
    const frame = renderer.frame(pet);
    if (!frame) return;
    const src = builtin ? frame.src : frame.path;
    const x = Math.round(frame.x),
      y = Math.round(frame.y);
    const last = frames.get(pet.id);
    if (last && x === last.x && y === last.y && frame.path === last.path && frame.flip === last.flip) return;
    send({
      type: 'frame',
      id: pet.id,
      x,
      y,
      width: frame.width,
      height: frame.height,
      src,
      flip: frame.flip,
    });
    frames.set(pet.id, { x, y, path: frame.path, flip: frame.flip });
  }
  function findPet(id) {
    return engine?.pets.find((p) => p.id === (id ?? selected)) || engine?.pets[0];
  }
  function pointer(msg) {
    const pet = msg.phase === 'down' ? findPet(msg.id) : drag?.pet;
    if (!pet) return;
    selected = pet.id;
    const now = performance.now();
    if (msg.phase === 'down')
      drag = { pet, x: msg.x, y: msg.y, vx: 0, vy: 0, time: now };
    if (!drag) return;
    if (msg.phase === 'down' || msg.phase === 'move') {
      if (msg.phase === 'move') {
        const elapsed = Math.max(8, now - drag.time);
        drag.vx = Math.max(-35, Math.min(35, ((msg.x - drag.x) * 40) / elapsed));
        drag.vy = Math.max(-35, Math.min(35, ((msg.y - drag.y) * 40) / elapsed));
      }
      Object.assign(drag, { x: msg.x, y: msg.y, time: now });
      engine.drag(pet, msg.x, msg.y);
    }
    if (msg.phase === 'up') {
      const moving = now - drag.time < 130;
      engine.drag(pet, msg.x, msg.y);
      engine.release(pet, moving ? drag.vx : 0, moving ? drag.vy : 0, renderer.footY(pet));
      engine.advance(pet);
      drag = null;
    }
    draw();
  }
  host.addEventListener('message', ({ data: msg }) => {
    try {
      switch (msg.type) {
        case 'environment': {
          if (!(msg.width > 0 && msg.height > 0)) return;
          const resized = area?.width !== msg.width || area?.height !== msg.height;
          area = msg;
          if (!engine) start();
          else {
            if (resized) engine.resize(msg.width, msg.height);
            engine.setWindows(msg.windows || []);
          }
          // Captured pointer events are authoritative throughout a drag.
          if (msg.cursor && !drag) engine.cursor(msg.cursor.x, msg.cursor.y);
          engine.tick();
          draw();
          break;
        }
        case 'choose':
          load(PackIO.bundled(msg.name), true);
          break;
        case 'pack':
          load(importedPack(msg), false);
          break;
        case 'pointer':
          pointer(msg);
          break;
        case 'action': {
          const pet = findPet(msg.id);
          if (pet) {
            engine.triggerAction(pet, msg.name);
            draw();
          }
          break;
        }
        case 'spawn':
          if (engine) {
            const pet = engine.spawn({ x: area.width * (0.2 + Math.random() * 0.6) });
            selected = pet.id;
            draw();
          }
          break;
        case 'remove':
          if (engine?.pets.length > 1) {
            engine.remove(findPet(msg.id));
            selected = engine.pets[0].id;
            draw();
          }
          break;
        case 'sound':
          soundEnabled = Boolean(msg.enabled);
          if (!soundEnabled) renderer?.silence();
          break;
      }
    } catch (error) {
      notice(error.message);
    }
  });
  try {
    load(PackIO.bundled(), true);
    send({ type: 'ready' });
  } catch (error) {
    notice(error.message);
  }
})();
