(() => {
  const create = (tag, className, content) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  };
  function button(label, symbol, run, cls = 'button secondary small') {
    const b = create('button', cls);
    b.type = 'button';
    b.append(StudioIcon(symbol, 15), label);
    b.onclick = run;
    return b;
  }
  function select(label, values) {
    const wrap = create('label', 'player-field');
    wrap.append(create('span', '', label));
    const input = create('select');
    input.setAttribute('aria-label', label);
    for (const value of values) input.add(new Option(value, value));
    wrap.append(input);
    return { wrap, input };
  }
  function mount(host, { model, pack, initialAction, onEdit, openExport }) {
    const panel = create('section', 'panel world-panel');
    const bar = create('div', 'panel-head');
    const title = create('h2');
    title.append(StudioIcon('landscape', 17), 'Twilight meadow');
    const indicator = create('span', 'world-count');
    bar.append(title, indicator);
    const surface = create('div', 'world-stage');
    surface.setAttribute('aria-label', 'Mascot playground');
    const canvas = create('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    surface.append(canvas);
    const controls = create('div', 'world-controls');
    const info = create('section', 'panel world-controls-panel');
    const sideHead = create('div', 'panel-head'),
      heading = create('h2');
    heading.append(StudioIcon('sliders', 17), 'Playtest controls');
    sideHead.append(heading);
    const body = create('div', 'world-settings');
    info.append(sideHead, body);
    panel.append(bar, surface, controls);
    const layout = create('div', 'world-layout');
    layout.append(panel, info);
    host.append(layout);
    const notices = create('div', 'world-warning');
    notices.setAttribute('role', 'status');
    notices.hidden = true;
    function warn(message) {
      notices.hidden = false;
      notices.textContent = String(message);
    }
    const sprites = new MascotSprites(pack, draw);
    const scale = () => Math.max(0.53, Math.min(1.25, surface.clientHeight / 335, surface.clientWidth / 480));
    const inset = () => Math.min(34, surface.clientWidth * 0.055);
    const measure = () => ({
      width: (surface.clientWidth - 2 * inset()) / scale(),
      height: (surface.clientHeight * 0.8) / scale(),
    });
    const engine = new ShimejiEngine(model, { ...measure(), maxPets: 8, onWarning: warn });
    const petChooser = select('Mascot', []);
    const mode = select('Run', 'Action Behavior'.split(' '));
    const target = select('Action', []);
    mode.input.onchange = setTargets;
    const names = () =>
      (mode.input.value === 'Behavior' ? model.behaviors() : model.actions())
        .map((n) => n.getAttribute('Name'))
        .filter(Boolean);
    function setTargets() {
      target.input.replaceChildren();
      target.wrap.firstChild.textContent = mode.input.value;
      target.input.setAttribute('aria-label', mode.input.value);
      for (const name of names()) target.input.add(new Option(name, name));
      if (mode.input.value === 'Action' && names().includes(initialAction))
        target.input.value = initialAction;
      else if (mode.input.value === 'Action' && names().includes('Walk')) target.input.value = 'Walk';
    }
    setTargets();
    let selected = null,
      paused = false,
      audio = false,
      timer = 0,
      dragging = null,
      previousIds = '',
      lastLabel = '';
    const nodes = new Map();
    const current = () => engine.pets.find((p) => p.id === selected) || engine.pets[0];
    const label = create('div', 'world-now'),
      statusName = create('strong'),
      statusAction = create('span', 'world-active-action');
    label.append(create('span', 'eyebrow', 'Playing'), statusName, statusAction);
    const run = button(
      'Run action',
      'play',
      () => {
        const p = current();
        if (!p) return;
        try {
          notices.hidden = true;
          if (mode.input.value === 'Behavior') engine.triggerBehavior(p, target.input.value);
          else engine.triggerAction(p, target.input.value);
          if (paused) togglePause();
          draw();
        } catch (error) {
          warn(error.message);
        }
      },
      'button primary',
    );
    mode.input.onchange = () => {
      setTargets();
      run.lastChild.textContent = mode.input.value === 'Behavior' ? 'Run behavior' : 'Run action';
    };
    const edit = button(
      'Edit this action',
      'clapper',
      () => {
        const name =
          mode.input.value === 'Action'
            ? target.input.value
            : model
                .behaviors()
                .find((n) => n.getAttribute('Name') === target.input.value)
                ?.getAttribute('Action') || target.input.value;
        onEdit(name);
      },
      'text-button',
    );
    body.append(petChooser.wrap, mode.wrap, target.wrap, run, edit, label, notices);
    const help = create('p', 'world-help', 'Drag a mascot to pick it up. Release while moving to throw it.');
    const desktop = create('details', 'world-desktop');
    const instructions = create(
      'p',
      'world-help',
      'Run Start Shimeji.cmd. Right-click the mascot or its tray icon, choose Open character ZIP, and select your export.',
    );
    desktop.append(
      create('summary', '', 'Use on the Windows desktop'),
      instructions,
      button('Export pack ZIP', 'export', openExport, 'text-button'),
    );
    body.append(help, desktop);
    const pause = button('Pause', 'pause', togglePause),
      next = button('Step', 'next', () => {
        if (!paused) togglePause();
        engine.tick();
        draw();
      });
    function togglePause() {
      paused = !paused;
      pause.replaceChildren(StudioIcon(paused ? 'play' : 'pause', 15), paused ? 'Resume' : 'Pause');
      if (paused) sprites.silence();
      draw();
    }
    const add = button('Add mascot', 'plus', () => {
      const p = engine.spawn({ x: measure().width * (0.2 + Math.random() * 0.6) });
      if (p) selected = p.id;
      draw();
    });
    const remove = button('Remove', 'minus', () => {
      const p = current();
      if (p && engine.pets.length > 1) {
        engine.remove(p);
        selected = null;
        draw();
      }
    });
    const sound = button(
      '',
      'muted',
      () => {
        audio = !audio;
        sound.replaceChildren(StudioIcon(audio ? 'volume' : 'muted', 16));
        sound.setAttribute('aria-pressed', String(audio));
        if (!audio) sprites.silence();
      },
      'icon-button',
    );
    sound.title = 'Play mascot sounds';
    sound.setAttribute('aria-label', sound.title);
    sound.setAttribute('aria-pressed', 'false');
    controls.append(pause, next, sound, create('span', 'player-spacer'), add, remove);
    function worldPoint(e) {
      const rect = surface.getBoundingClientRect();
      return { x: (e.clientX - rect.left - inset()) / scale(), y: (e.clientY - rect.top) / scale() };
    }
    function startDrag(e, p) {
      if (e.button !== 0) return;
      e.preventDefault();
      selected = p.id;
      const point = worldPoint(e);
      dragging = {
        pet: p,
        id: e.pointerId,
        start: point,
        dx: p.x - point.x,
        dy: p.y - point.y,
        last: point,
        time: performance.now(),
        vx: 0,
        vy: 0,
        moved: false,
      };
      surface.setPointerCapture(e.pointerId);
      draw();
    }
    surface.onpointermove = (e) => {
      const pt = worldPoint(e);
      engine.cursor(pt.x, pt.y);
      if (!dragging || dragging.id !== e.pointerId) return;
      if (!dragging.moved && Math.hypot(pt.x - dragging.start.x, pt.y - dragging.start.y) < 3) return;
      dragging.moved = true;
      const now = performance.now(),
        dt = Math.max(8, now - dragging.time);
      dragging.vx = Math.max(-35, Math.min(35, ((pt.x - dragging.last.x) * 40) / dt));
      dragging.vy = Math.max(-35, Math.min(35, ((pt.y - dragging.last.y) * 40) / dt));
      dragging.last = pt;
      dragging.time = now;
      engine.drag(dragging.pet, pt.x + dragging.dx, pt.y + dragging.dy);
      draw();
    };
    surface.onpointerup = surface.onpointercancel = (e) => {
      if (!dragging || dragging.id !== e.pointerId) return;
      if (dragging.moved) {
        const fresh = e.type !== 'pointercancel' && performance.now() - dragging.time < 130;
        engine.release(dragging.pet, fresh ? dragging.vx : 0, fresh ? dragging.vy : 0);
      }
      dragging = null;
      draw();
    };
    function draw() {
      const ids = engine.pets.map((p) => p.id).join(',');
      if (ids !== previousIds) {
        previousIds = ids;
        petChooser.input.replaceChildren();
        for (const p of engine.pets) petChooser.input.add(new Option(pack.name + ' · ' + p.id, p.id));
        for (const [id, node] of nodes) {
          if (!engine.pets.some((p) => p.id === id)) {
            node.remove();
            nodes.delete(id);
          }
        }
      }
      const c = current();
      if (c) {
        selected = c.id;
        petChooser.input.value = String(selected);
      }
      for (const p of engine.pets) {
        if (!nodes.has(p.id)) {
          const b = create('button', 'world-pet');
          b.type = 'button';
          b.setAttribute('aria-label', 'Select mascot ' + p.id);
          const img = create('img');
          img.alt = '';
          img.draggable = false;
          b.append(img);
          b.onpointerdown = (e) => startDrag(e, p);
          b.onclick = () => {
            selected = p.id;
            draw();
          };
          nodes.set(p.id, b);
          surface.append(b);
        }
        const b = nodes.get(p.id),
          frame = sprites.frame(p);
        b.hidden = !frame;
        if (frame) {
          b.style.left = inset() + frame.x * scale() + 'px';
          b.style.top = frame.y * scale() + 'px';
          b.style.width = frame.width * scale() + 'px';
          b.style.height = frame.height * scale() + 'px';
          b.style.zIndex = String(2 + (c === p ? 1 : 0));
          if (b.firstChild.getAttribute('src') !== frame.src) b.firstChild.src = frame.src;
          b.firstChild.style.transform = frame.flip ? 'scaleX(-1)' : '';
        }
        sprites.sound(p, audio && !paused);
      }
      indicator.textContent = engine.pets.length + (engine.pets.length === 1 ? ' mascot' : ' mascots');
      add.disabled = engine.pets.length >= 8;
      remove.disabled = engine.pets.length <= 1;
      const active = c?.action || 'Idle',
        behavior = c?.behavior || 'Manual action';
      if (lastLabel !== active + '|' + behavior) {
        statusName.textContent = active;
        statusAction.textContent = behavior;
        lastLabel = active + '|' + behavior;
      }
    }
    petChooser.input.onchange = () => {
      const p = engine.pets.find((p) => String(p.id) === petChooser.input.value);
      if (p) {
        selected = p.id;
        draw();
      }
    };
    const initial = engine.spawn({ x: measure().width * 0.5, y: measure().height });
    if (initial) {
      selected = initial.id;
      if (initialAction) {
        try {
          engine.triggerAction(initial, initialAction);
        } catch (error) {
          warn(error.message);
        }
      }
    }
    engine.tick();
    draw();
    const observer = new ResizeObserver(() => {
      paintMeadow(canvas);
      const box = measure();
      engine.resize(box.width, box.height);
      draw();
    });
    observer.observe(surface);
    timer = setInterval(() => {
      if (!document.hidden) {
        if (!paused) engine.tick();
        draw();
      }
    }, 40);
    return {
      dispose() {
        clearInterval(timer);
        observer.disconnect();
        sprites.dispose();
      },
    };
  }
  globalThis.MascotPlayground = { mount };
})();
