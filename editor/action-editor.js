(() => {
  const icon = window.StudioIcon;
  let timer, observer, currentAudio;
  let playing = false,
    head = 0,
    loop = true,
    speed = 1,
    zoom = 1.5,
    scene = 'meadow',
    mirrored = false,
    audible = false;
  let api,
    editorHost,
    poses = [],
    animation,
    selectedAction;
  let inspectorTab = 'frame';
  const el = (id) => document.getElementById(id);
  const tick = (pose) => Math.max(1, Number(pose?.getAttribute('Duration')) || 1);
  const text = (host, value) => {
    if (host) host.textContent = value;
  };
  function control(command, label, symbol) {
    const b = document.createElement('button');
    Object.assign(b, { type: 'button', className: 'icon-button', title: label });
    b.dataset.editor = command;
    b.setAttribute('aria-label', label);
    b.append(icon(symbol, 16));
    return b;
  }
  function stop() {
    clearTimeout(timer);
    playing = false;
    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }
  }
  function unmount() {
    stop();
    observer?.disconnect();
    editorHost = null;
  }
  function refreshPlay() {
    const b = el('play-frame');
    if (!b) return;
    const label = playing ? 'Pause' : 'Play';
    b.replaceChildren(icon(playing ? 'pause' : 'play', 14), label);
    b.setAttribute('aria-label', label + ' animation');
    b.setAttribute('aria-pressed', String(playing));
  }
  function stage() {
    const pose = poses[head];
    const img = el('stage-sprite'),
      area = el('stage');
    if (!area || !img || !pose) return;
    const right = mirrored && pose.getAttribute('ImageRight');
    const src = api.pack.url(right || pose.getAttribute('Image'));
    const [rawX, rawY] = (pose.getAttribute('ImageAnchor') || '0,0').split(',').map(Number);
    function layout() {
      const width = img.naturalWidth,
        height = img.naturalHeight;
      if (!width || !height) return;
      const scale = Math.min(
        zoom,
        (area.clientHeight * 0.68) / Math.max(1, rawY || height),
        (area.clientWidth * 0.94) / width,
      );
      const x = mirrored ? width - (rawX || 0) : rawX || 0;
      Object.assign(img.style, {
        width: width * scale + 'px',
        height: height * scale + 'px',
        left: 'calc(50% - ' + x * scale + 'px)',
        top: 'calc(80% - ' + (rawY || 0) * scale + 'px)',
        transform: mirrored && !right ? 'scaleX(-1)' : 'none',
      });
    }
    img.onload = layout;
    img.onerror = () => {
      img.hidden = true;
      el('missing-image').hidden = false;
    };
    img.hidden = !src;
    el('missing-image').hidden = Boolean(src);
    if (src && img.getAttribute('src') !== src) img.src = src;
    if (img.complete) layout();
    const frameNo = String(head + 1).padStart(2, '0');
    text(el('play-counter'), frameNo + ' / ' + String(poses.length).padStart(2, '0'));
    for (const tile of document.querySelectorAll('.frame-card'))
      tile.classList.toggle('playhead', playing && Number(tile.dataset.index) === head);
  }
  function playSound() {
    if (!audible) return;
    const pose = poses[head],
      sound = pose?.getAttribute('Sound');
    const url = sound && api.pack.url(sound);
    if (!url) return;
    currentAudio = new Audio(url);
    const db = Number(pose.getAttribute('Volume') || 0);
    currentAudio.volume = Math.min(1, Math.max(0, 10 ** ((Number.isFinite(db) ? db : 0) / 20)));
    currentAudio.play().catch(() => {});
  }
  function scheduleFrame() {
    stage();
    playSound();
    waitForNextFrame();
  }
  function waitForNextFrame() {
    timer = setTimeout(
      () => {
        if (head === poses.length - 1 && !loop) {
          stop();
          api.frame = head;
          api.render();
          return;
        }
        head = (head + 1) % poses.length;
        scheduleFrame();
      },
      (tick(poses[head]) * 40) / speed,
    );
  }
  function togglePlay() {
    if (!poses.length) return;
    if (playing) {
      stop();
      api.frame = head;
      api.render();
      return;
    }
    head = api.frame;
    playing = true;
    refreshPlay();
    scheduleFrame();
  }
  function chooseFrame(index) {
    if (!poses.length) return;
    stop();
    api.frame = Math.max(0, Math.min(index, poses.length - 1));
    api.render();
    const card = document.querySelector('.frame-card.selected');
    if (card) scrollTile(card);
  }
  function scrollTile(card) {
    const strip = card.parentElement;
    const offset = card.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
    if (offset < strip.scrollLeft) strip.scrollLeft = offset;
    else if (offset + card.offsetWidth > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = offset + card.offsetWidth - strip.clientWidth;
  }
  function heading(panel, symbol, label) {
    const h = document.createElement('h2');
    h.append(icon(symbol, 17), label);
    panel.append(h);
  }
  function renderInspector() {
    const bar = el('inspector-tabs');
    if (!poses.length) inspectorTab = 'action';
    for (const b of bar.children) {
      b.setAttribute('aria-pressed', String(b.dataset.tab === inspectorTab));
      b.disabled = b.dataset.tab === 'frame' && !poses.length;
    }
    const ctx = api.context();
    ShimejiInspectors[inspectorTab](el('inspector-body'), ctx);
  }
  function updateTile(tile, pose, index) {
    const filename = pose.getAttribute('Image') || '';
    tile.title = 'Frame ' + (index + 1) + ' · ' + filename;
    tile.setAttribute('aria-label', tile.title);
    const img = tile.querySelector('.frame-thumb img');
    const url = api.pack.url(filename);
    if (!url) img.removeAttribute('src');
    else if (img.getAttribute('src') !== url) img.src = url;
    text(tile.querySelector('.frame-duration'), tick(pose) + ' ticks');
  }
  function buildTile(pose, i) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'frame-card' + (i === api.frame ? ' selected' : '');
    tile.dataset.index = i;
    tile.draggable = true;
    tile.setAttribute('aria-pressed', String(i === api.frame));
    const thumb = document.createElement('span');
    thumb.className = 'frame-thumb checker';
    const num = document.createElement('span');
    num.className = 'frame-index';
    num.textContent = String(i + 1).padStart(2, '0');
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    thumb.append(num, img);
    const duration = document.createElement('span');
    duration.className = 'frame-duration';
    tile.append(thumb, duration);
    updateTile(tile, pose, i);
    tile.onclick = () => chooseFrame(i);
    tile.ondragstart = (e) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-shimeji-frame', String(i));
    };
    tile.ondragover = (e) => {
      if (e.dataTransfer.types.includes('application/x-shimeji-frame')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }
    };
    tile.ondrop = (e) => {
      const value = e.dataTransfer.getData('application/x-shimeji-frame');
      if (!/^\d+$/.test(value)) return;
      e.preventDefault();
      const from = Number(value);
      if (from === i || !poses[from]) return;
      api.mutate('Reorder frame', () => {
        for (let n = 0; n < Math.abs(i - from); n++) api.model.move(poses[from], Math.sign(i - from));
        api.frame = i;
      });
    };
    return tile;
  }
  function frameCommands(name) {
    const p = poses[api.frame];
    if (name === 'add-frame') {
      api.pickSprite('', (path) =>
        api.mutate('Add frame', () => {
          const next = api.model.addPose(animation, '/' + path.replace(/^\/+/, ''), p);
          api.frame = api.model.poses(animation).indexOf(next);
          inspectorTab = 'frame';
        }),
      );
      return;
    }
    if (!p) return;
    if (name === 'duplicate') {
      api.mutate('Duplicate frame', () => {
        const copy = api.model.duplicate(p);
        api.frame = api.model.poses(animation).indexOf(copy);
      });
    }
    if (name === 'delete') {
      api.mutate('Delete frame', () => {
        api.model.remove(p);
        api.frame = Math.min(api.frame, poses.length - 2);
      });
    }
    if (name === 'left' || name === 'right') {
      const dir = name === 'left' ? -1 : 1;
      if (poses[api.frame + dir])
        api.mutate('Move frame', () => {
          api.model.move(p, dir);
          api.frame += dir;
        });
    }
  }
  function renderTimeline(host, oldScroll) {
    const section = document.createElement('section');
    section.className = 'panel timeline';
    const bar = document.createElement('div');
    bar.className = 'panel-head';
    heading(bar, 'frames', 'Frame sequence');
    const n = document.createElement('span');
    n.className = 'count';
    n.textContent = poses.length;
    bar.append(n);
    const add = control('add-frame', 'Add frame', 'plus');
    add.className = 'text-button push';
    add.append('Add frame');
    bar.append(add);
    const strip = document.createElement('div');
    strip.className = 'frame-strip';
    strip.setAttribute('aria-label', 'Frames in sequence');
    poses.forEach((p, i) => strip.append(buildTile(p, i)));
    const tools = document.createElement('div');
    tools.className = 'timeline-foot';
    const duration = document.createElement('span');
    duration.className = 'duration-info';
    const total = document.createElement('span');
    total.className = 'sequence-duration';
    total.textContent = sequenceDuration();
    duration.append(icon('clock', 14), total);
    tools.append(duration);
    const group = document.createElement('div');
    group.className = 'compact-tools';
    const left = control('left', 'Move frame left', 'chevron-left'),
      right = control('right', 'Move frame right', 'chevron-right'),
      del = control('delete', 'Delete frame', 'trash');
    left.disabled = api.frame < 1;
    right.disabled = api.frame >= poses.length - 1;
    del.disabled = poses.length <= 1;
    group.append(left, right, control('duplicate', 'Duplicate frame', 'copy'), del);
    tools.append(group);
    section.append(bar, strip, tools);
    host.append(section);
    strip.scrollLeft = oldScroll;
  }
  function renderSteps(host) {
    const steps = api.model.steps(selectedAction);
    const panel = document.createElement('section');
    panel.className = 'panel steps';
    const bar = document.createElement('div');
    bar.className = 'panel-head';
    heading(bar, 'stack', 'Action steps');
    panel.append(bar);
    if (!steps.length) {
      const hint = document.createElement('p');
      hint.className = 'empty-text';
      hint.textContent =
        selectedAction.getAttribute('Type') === 'Embedded'
          ? 'This action runs in the Shimeji engine. Edit its parameters in the action inspector.'
          : 'This action has no frame sequence. Edit its steps or add an animation in the action inspector.';
      panel.append(hint);
    }
    steps.forEach((node, i) => {
      const b = document.createElement('button');
      b.className = 'step-row';
      b.type = 'button';
      const label = document.createElement('span');
      label.className = 'step-label';
      label.textContent = stepLabel(node, i);
      b.append(icon('layers', 16), label, icon('chevron-right', 15));
      b.onclick = () => api.openStep(node);
      panel.append(b);
    });
    host.append(panel);
  }
  function sequenceDuration() {
    const ticks = poses.reduce((sum, pose) => sum + tick(pose), 0);
    return ticks + ' ticks · ' + (ticks * 0.04).toFixed(2) + ' s';
  }
  function stepLabel(node, i) {
    const name = node.getAttribute('Name') || node.getAttribute('Type') || 'Nested action';
    return String(i + 1).padStart(2, '0') + '  ' + name;
  }
  function actionTitle() {
    return selectedAction?.getAttribute('Name') || selectedAction?.getAttribute('Type') || 'Actions';
  }
  function updateBadge(chip) {
    const value = selectedAction.getAttribute(chip.dataset.attribute);
    chip.hidden = !value;
    text(chip.lastElementChild, value || '');
  }
  function variantLabel(node, i) {
    return String(i + 1) + (node.hasAttribute('Condition') ? ' · Conditional' : ' · Default');
  }
  // Inspector changes can commit on blur, while the user is clicking a preview
  // control. Keep the original control mounted until its click is delivered.
  function refreshProperties(attribute) {
    if (!editorHost || !selectedAction) return;
    const changed = (...names) => !attribute || names.includes(attribute);
    if (changed('Name', 'Type', 'BorderType')) {
      text(editorHost.querySelector('.action-title h1'), actionTitle());
      editorHost.querySelectorAll('.title-badges .chip').forEach(updateBadge);
    }
    if (changed('Name', 'Type')) {
      const steps = api.model.steps(selectedAction);
      editorHost.querySelectorAll('.step-label').forEach((label, i) => {
        if (steps[i]) text(label, stepLabel(steps[i], i));
      });
    }
    if (changed('Condition')) {
      const select = editorHost.querySelector('.animation-select select');
      if (select) api.model.animations(selectedAction).forEach((node, i) => text(select.options[i], variantLabel(node, i)));
    }
    const tile = editorHost.querySelector('.frame-card.selected');
    if (!tile) return;
    if (changed('Image', 'Duration')) updateTile(tile, poses[api.frame], api.frame);
    if (changed('Duration')) {
      text(editorHost.querySelector('.sequence-duration'), sequenceDuration());
      if (playing && head === api.frame) {
        clearTimeout(timer);
        waitForNextFrame();
      }
    }
    if (changed('Image', 'ImageRight', 'ImageAnchor')) stage();
  }
  function render(studio, host, oldScroll = 0) {
    unmount();
    api = studio;
    editorHost = host;
    selectedAction = api.action();
    animation = api.animation();
    poses = animation ? api.model.poses(animation) : [];
    api.frame = Math.max(0, Math.min(api.frame, poses.length - 1));
    head = api.frame;
    const title = document.createElement('div');
    title.className = 'action-title';
    const titleText = document.createElement('div');
    const kind = animation
      ? 'Sprite animation'
      : api.model.steps(selectedAction).length
        ? 'Action sequence'
        : 'Engine action';
    const kicker = document.createElement('div');
    kicker.className = 'eyebrow title-label';
    kicker.append(icon(animation ? 'frames' : 'layers', 14), kind);
    const h = document.createElement('h1');
    h.textContent = actionTitle();
    titleText.append(kicker, h);
    title.append(titleText);
    if (!selectedAction) {
      host.append(title);
      return;
    }
    const badges = document.createElement('div');
    badges.className = 'title-badges';
    for (const [attr, sym] of [
      ['Type', 'layers'],
      ['BorderType', 'landscape'],
    ]) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.dataset.attribute = attr;
      chip.append(icon(sym, 14), document.createElement('span'));
      updateBadge(chip);
      badges.append(chip);
    }
    if (api.nested.length) {
      const b = control('parent', 'Return to parent action', 'chevron-left');
      b.className = 'text-button';
      b.append('Parent');
      badges.prepend(b);
    }
    title.append(badges);
    host.append(title);
    const workspace = document.createElement('div');
    workspace.className = 'editor-workspace';
    const center = document.createElement('div');
    center.className = 'editor-center';
    const side = document.createElement('section');
    side.className = 'panel inspector';
    side.innerHTML =
      '<div class="panel-head" id="inspector-heading"></div><div class="inspector-tabs" id="inspector-tabs"><button data-tab="frame">Frame</button><button data-tab="action">Action</button></div><div id="inspector-body"></div>';
    workspace.append(center, side);
    host.append(workspace);
    heading(el('inspector-heading'), 'sliders', 'Inspector');
    if (animation) {
      const preview = document.createElement('section');
      preview.className = 'panel preview';
      preview.innerHTML =
        '<div class="panel-head preview-head" id="preview-heading"></div><div class="stage" id="stage"><canvas id="meadow" aria-hidden="true"></canvas><span class="stage-label" id="scene-label"></span><img id="stage-sprite" alt="Selected animation frame"><span id="missing-image" hidden>Sprite unavailable</span></div><div class="transport"><button class="play-button" id="play-frame" data-editor="play"></button><span id="step-controls"></span><output id="play-counter"></output><span class="transport-right" id="playback-options"></span></div>';
      center.append(preview);
      heading(el('preview-heading'), 'monitor', 'Live preview');
      const viewTools = document.createElement('span');
      viewTools.className = 'preview-tools';
      const sceneButton = control(
        'scene',
        'Switch preview background',
        scene === 'meadow' ? 'gridlines' : 'landscape',
      );
      const mirror = control('mirror', 'Flip facing direction', 'mirror');
      mirror.setAttribute('aria-pressed', String(mirrored));
      const scale = document.createElement('select');
      scale.className = 'compact-select';
      scale.setAttribute('aria-label', 'Sprite zoom');
      for (const z of [0.5, 1, 1.5, 2, 3])
        scale.add(new Option(Math.round(z * 100) + '%', z, false, z === zoom));
      scale.onchange = () => {
        zoom = Number(scale.value);
        stage();
      };
      viewTools.append(sceneButton, mirror, scale);
      el('preview-heading').append(viewTools);
      el('stage').classList.toggle('grid-stage', scene === 'grid');
      el('scene-label').append(
        icon(scene === 'meadow' ? 'landscape' : 'gridlines', 13),
        scene === 'meadow' ? 'Twilight meadow' : 'Pixel grid',
      );
      const iterations = api.model.animations(selectedAction);
      if (iterations.length > 1) {
        const line = document.createElement('label');
        line.className = 'animation-select';
        line.append('Animation');
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Animation variant');
        iterations.forEach((a, i) =>
          select.add(
            new Option(
              variantLabel(a, i),
              i,
              false,
              i === api.variant,
            ),
          ),
        );
        select.onchange = () => {
          api.variant = Number(select.value);
          api.frame = 0;
          api.render();
        };
        line.append(select);
        center.prepend(line);
      }
      el('step-controls').append(
        control('prev', 'Previous frame', 'prev'),
        control('next', 'Next frame', 'next'),
      );
      const repeat = control('loop', 'Loop playback', 'loop');
      repeat.setAttribute('aria-pressed', String(loop));
      const sound = control('sound', 'Preview sounds', audible ? 'volume' : 'muted');
      sound.setAttribute('aria-pressed', String(audible));
      const speeds = document.createElement('select');
      speeds.className = 'compact-select';
      speeds.setAttribute('aria-label', 'Playback speed');
      for (const v of [0.25, 0.5, 1, 1.5, 2]) speeds.add(new Option(v + '×', v, false, v === speed));
      speeds.onchange = () => {
        speed = Number(speeds.value);
        if (playing) {
          clearTimeout(timer);
          scheduleFrame();
        }
      };
      el('playback-options').append(sound, repeat, speeds);
      observer = new ResizeObserver(() => {
        if (el('meadow')) {
          paintMeadow(el('meadow'));
          stage();
        }
      });
      observer.observe(el('stage'));
      stage();
      refreshPlay();
      el('play-frame').disabled = !poses.length;
      renderTimeline(center, oldScroll);
    } else renderSteps(center);
    renderInspector();
    host.onclick = (e) => {
      const tab = e.target.closest('[data-tab]');
      if (tab) {
        inspectorTab = tab.dataset.tab;
        renderInspector();
        return;
      }
      const cmd = e.target.closest('[data-editor]')?.dataset.editor;
      if (!cmd) return;
      if (cmd === 'play') {
        togglePlay();
        return;
      }
      if (cmd === 'prev' || cmd === 'next') {
        chooseFrame((head + (cmd === 'prev' ? -1 : 1) + poses.length) % poses.length);
        return;
      }
      if (cmd === 'parent') {
        api.nested.pop();
        api.variant = api.frame = 0;
        api.render();
        return;
      }
      if (cmd === 'scene') {
        scene = scene === 'meadow' ? 'grid' : 'meadow';
        api.render();
        return;
      }
      if (cmd === 'mirror') {
        mirrored = !mirrored;
        stage();
        e.target.closest('button').setAttribute('aria-pressed', String(mirrored));
        return;
      }
      if (cmd === 'loop') {
        loop = !loop;
        e.target.closest('button').setAttribute('aria-pressed', String(loop));
        return;
      }
      if (cmd === 'sound') {
        audible = !audible;
        if (!audible) currentAudio?.pause();
        const b = e.target.closest('button');
        b.replaceChildren(icon(audible ? 'volume' : 'muted', 16));
        b.setAttribute('aria-pressed', String(audible));
        return;
      }
      frameCommands(cmd);
    };
  }
  window.ActionEditor = {
    render,
    refreshProperties,
    unmount,
    togglePlay,
    chooseFrame,
    frameCommands,
    selectFrameTab: () => {
      inspectorTab = 'frame';
    },
  };
})();
