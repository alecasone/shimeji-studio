(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const icon = window.StudioIcon;
  const names = {
    actions: 'Action editor',
    behaviors: 'Behaviors',
    sprites: 'Sprite library',
    playground: 'Playground',
  };
  const state = {
    pack: null,
    model: null,
    key: '',
    root: 0,
    nested: [],
    variant: 0,
    frame: 0,
    view: 'actions',
  };
  const history = [],
    future = [];
  let player = null;
  let playtestAction = '';
  let writes = Promise.resolve(),
    storageFailed = false,
    saveSerial = 0,
    pendingWrites = 0,
    noticeTimer,
    spriteSearch = '',
    projectGeneration = 0;
  let prevAction = null,
    selectedSprite = '',
    spriteDestination = null,
    pickerQuery = '',
    libraryScroll = 0;
  const element = (tag, className, content) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (content !== undefined) n.textContent = content;
    return n;
  };
  function button(label, cls, fn, symbol) {
    const b = element('button', cls);
    b.type = 'button';
    if (symbol) b.append(icon(symbol, 16));
    b.append(label);
    b.onclick = fn;
    return b;
  }
  function notice(message, problem = false) {
    const box = $('notice');
    box.replaceChildren(icon(problem ? 'alert' : 'check', 17), message);
    box.className = 'visible' + (problem ? ' problem' : '');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(
      () => {
        box.className = '';
      },
      problem ? 7500 : 3500,
    );
  }
  function modal(title, wide = false) {
    const d = $('dialog'),
      root = $('dialog-inner');
    d.classList.toggle('wide', wide);
    root.replaceChildren();
    const header = element('div', 'dialog-head');
    const h = element('h2', '', title);
    h.id = 'dialog-title';
    d.setAttribute('aria-labelledby', h.id);
    const close = button('', 'icon-button', () => d.close(), 'x');
    close.setAttribute('aria-label', 'Close dialog');
    header.append(h, close);
    root.append(header);
    if (!d.open) d.showModal();
    return root;
  }
  function readSelection() {
    return {
      root: state.root,
      nested: [...state.nested],
      variant: state.variant,
      frame: state.frame,
      view: state.view,
    };
  }
  function selectState(s = {}) {
    const actions = state.model.actions();
    state.root =
      Number.isInteger(s.root) && actions[s.root]
        ? s.root
        : Math.max(
            0,
            actions.findIndex((a) => a.getAttribute('Name') === 'Walk'),
          );
    state.nested = Array.isArray(s.nested) ? [...s.nested] : [];
    state.variant = Number(s.variant) || 0;
    state.frame = Number(s.frame) || 0;
    if (names[s.view]) state.view = s.view;
  }
  function action() {
    let a = state.model.actions()[state.root];
    for (const index of state.nested) {
      const child = state.model.steps(a)[index];
      if (!child || child.localName !== 'Action') break;
      a = child;
    }
    return a;
  }
  function animation() {
    const list = state.model.animations(action());
    state.variant = Math.max(0, Math.min(state.variant, list.length - 1));
    return list[state.variant] || null;
  }
  function selectAction(node) {
    state.root = Math.max(0, state.model.actions().indexOf(node));
    state.nested = [];
    state.variant = state.frame = 0;
  }
  function selectVariant(i) {
    state.variant = i;
    state.frame = 0;
  }
  function openStep(node) {
    if (node.localName === 'ActionReference') {
      const target = state.model.actions().find((a) => a.getAttribute('Name') === node.getAttribute('Name'));
      if (!target) {
        notice('The referenced action is missing.', true);
        return;
      }
      selectAction(target);
    } else {
      state.nested.push(state.model.steps(action()).indexOf(node));
      state.variant = state.frame = 0;
    }
    ActionEditor.selectFrameTab();
    render();
  }
  function context() {
    return {
      model: state.model,
      pack: state.pack,
      action: action(),
      animation: animation(),
      pose: state.model.poses(animation())[state.frame],
      mutate,
      pickSprite,
      openStep,
      selectAction,
      selectVariant,
      importSound,
    };
  }
  Object.assign(state, { action, animation, context, render, mutate, pickSprite, openStep });
  function snapshot() {
    return { ...state.model.serialize(), selection: readSelection() };
  }
  function restoreXml(s) {
    state.model = ShimejiModel.parse(s.actionsXml, s.behaviorsXml);
    selectState(s.selection);
  }
  function setStatus(message) {
    $('draft-status').lastElementChild.textContent = message;
  }
  function save() {
    // A supplied character stays read-only. Its first edit starts a working copy.
    if (state.key.startsWith('source/')) state.key = draftKey(state.pack.name);
    const serial = ++saveSerial,
      key = state.key,
      data = { ...snapshot(), pack: PackIO.snapshot(state.pack) };
    pendingWrites++;
    setStatus('Saving draft…');
    writes = writes
      .then(() => StudioDrafts.put(key, data))
      .then(() => {
        if (serial === saveSerial) {
          storageFailed = false;
          setStatus('Draft saved locally');
        }
      })
      .catch(() => {
        if (serial === saveSerial) {
          storageFailed = true;
          setStatus('Export to save');
          notice('Browser storage is unavailable. Export your pack to keep these edits.', true);
        }
      })
      .finally(() => {
        pendingWrites--;
      });
  }
  function refreshHistory() {
    $('undo').disabled = !history.length;
    $('redo').disabled = !future.length;
    $('undo').title = history.length ? 'Undo ' + history.at(-1).label : 'Undo';
    $('redo').title = future.length ? 'Redo ' + future.at(-1).label : 'Redo';
  }

  function refreshProperty({ node, key }) {
    // Keep native input, click and Tab targets mounted while a field commits on blur.
    refreshHistory();
    if (state.view === 'actions') ActionEditor.refreshProperties(key);
    const row = document.querySelector('.action-item.current');
    if (!row) return;
    const root = state.model.actions()[state.root];
    if (node === root && key === 'Name') {
      row.title = root.getAttribute('Name');
      row.querySelector('.action-name').textContent = row.title;
    }
    if (key === 'Image' && node === state.model.poses(state.model.animations(root)[0])[0]) {
      const thumb = row.querySelector('.action-thumb img');
      if (thumb) thumb.src = state.pack.url(node.getAttribute('Image'));
    }
  }

  function mutate(label, fn, property) {
    const before = snapshot();
    try {
      fn();
    } catch (error) {
      // Some operations edit more than one XML element. Keep a failed edit atomic.
      const after = state.model.serialize();
      if (after.actionsXml !== before.actionsXml || after.behaviorsXml !== before.behaviorsXml)
        restoreXml(before);
      notice(error.message, true);
      render();
      return false;
    }
    const after = state.model.serialize();
    if (after.actionsXml === before.actionsXml && after.behaviorsXml === before.behaviorsXml) return true;
    remember({ label, ...before });
    save();
    if (property) refreshProperty(property);
    else render();
    return true;
  }
  function remember(entry) {
    history.push(entry);
    if (history.length > 60) history.shift();
    future.length = 0;
  }
  function importSound(pose) {
    const pack = state.pack, model = state.model;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.wav,audio/wav';
    picker.onchange = safeAsync(async () => {
      if (!picker.files.length || pack !== state.pack || model !== state.model) return;
      const previous = PackIO.snapshot(pack);
      const path = await PackIO.addSound(pack, picker.files[0]);
      if (pack !== state.pack) return;
      remember({ label: 'Import sound', ...snapshot(), pack: previous });
      if (state.model === model && pose.isConnected) model.set(pose, 'Sound', '/' + path.slice('Sound/'.length));
      save(); render(); notice('Imported ' + path + '.');
    });
    picker.click();
  }
  async function travel(from, to) {
    const entry = from.at(-1);
    if (!entry) return;
    const back = { label: entry.label, ...snapshot() };
    if (entry.pack) {
      back.pack = PackIO.snapshot(state.pack);
      const pack = await PackIO.restore(entry.pack);
      if (from.at(-1) !== entry) {
        pack.dispose();
        return;
      }
      state.pack.dispose();
      state.pack = pack;
    }
    from.pop();
    to.push(back);
    restoreXml(entry);
    save();
    render();
    notice((from === history ? 'Undid ' : 'Redid ') + entry.label.toLowerCase());
  }
  async function load(pack, key, record = null) {
    const m = ShimejiModel.parse(
      record?.actionsXml ?? pack.actionsXml,
      record?.behaviorsXml ?? pack.behaviorsXml,
    );
    const old = state.pack;
    ActionEditor.unmount();
    state.pack = pack;
    state.model = m;
    state.key = key;
    state.view = 'actions';
    selectState(record?.selection);
    document.body.classList.remove('menu-open');
    $('action-search').value = '';
    selectedSprite = '';
    spriteSearch = '';
    libraryScroll = 0;
    prevAction = null;
    history.length = future.length = 0;
    ActionEditor.selectFrameTab();
    old?.dispose();
    setStatus(record ? 'Draft saved locally' : 'Local workspace');
    render();
    $('main').scrollTop = 0;
  }
  function canLeavePack() {
    return !storageFailed || confirm('Current edits could not be saved locally. Open the other pack anyway?');
  }
  async function openBundled(name) {
    const generation = ++projectGeneration;
    await writes;
    if (generation !== projectGeneration || !canLeavePack()) return;
    const key = 'source/' + name;
    await load(PackIO.bundled(name), key);
    try {
      await StudioDrafts.activate(key);
    } catch {}
  }
  function safeAsync(fn) {
    return async (...args) => {
      try {
        await fn(...args);
      } catch (e) {
        notice(e.message || String(e), true);
      }
    };
  }
  function view(name) {
    if (!names[name]) return;
    state.view = name;
    document.body.classList.remove('menu-open');
    render();
    $('main').scrollTop = 0;
  }
  function actionBrowser() {
    const list = $('action-list'),
      scroll = list.scrollTop,
      actions = state.model.actions(),
      q = $('action-search').value.trim().toLowerCase();
    list.replaceChildren();
    $('action-count').textContent = actions.length;
    const groups = [
      ['Animations', []],
      ['Sequences', []],
      ['Engine actions', []],
    ];
    for (const [i, a] of actions.entries()) {
      if (!a.getAttribute('Name')?.toLowerCase().includes(q)) continue;
      const type = a.getAttribute('Type'),
        group = state.model.animations(a).length ? 0 : ['Select', 'Sequence'].includes(type) ? 1 : 2;
      groups[group][1].push([i, a]);
    }
    for (const [label, items] of groups) {
      if (!items.length) continue;
      list.append(element('div', 'group-label', label));
      for (const [i, a] of items) {
        const name = a.getAttribute('Name') || 'Unnamed',
          selected = i === state.root && state.view === 'actions';
        const b = element('button', 'action-item' + (selected ? ' current' : ''));
        b.type = 'button';
        b.title = name;
        b.setAttribute('aria-pressed', String(selected));
        const p = state.model.poses(state.model.animations(a)[0])[0],
          url = p && state.pack.url(p.getAttribute('Image'));
        const thumb = element('span', 'action-thumb');
        if (url) {
          const img = element('img');
          img.src = url;
          img.alt = '';
          img.loading = 'lazy';
          thumb.append(img);
        } else thumb.append(icon(label === 'Sequences' ? 'stack' : 'code', 16));
        b.append(thumb, element('span', 'action-name', name));
        if (selected) b.append(element('span', 'selected-dot'));
        b.onclick = () => {
          selectAction(a);
          ActionEditor.selectFrameTab();
          view('actions');
        };
        list.append(b);
      }
    }
    if (!list.childElementCount) list.append(element('p', 'empty-text', 'No matching actions.'));
    list.scrollTop = scroll;
  }
  function titleBlock(label, heading, symbol) {
    const block = element('div', 'action-title');
    const words = element('div');
    const over = element('div', 'eyebrow title-label');
    over.append(icon(symbol, 14), label);
    words.append(over, element('h1', '', heading));
    block.append(words);
    return block;
  }
  function spriteTiles(host, query, selected, onChoose) {
    host.replaceChildren();
    const matches = state.pack.sprites.filter((p) => p.toLowerCase().includes(query.toLowerCase().trim()));
    if (!matches.length) {
      host.append(element('p', 'empty-text', 'No matching sprites.'));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const path of matches) {
      const b = element('button', 'sprite-tile' + (selected.replace(/^\/+/, '') === path ? ' chosen' : ''));
      b.type = 'button';
      b.title = path;
      b.setAttribute('aria-label', path);
      const thumb = element('span', 'sprite-image checker');
      const img = element('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = state.pack.url(path);
      thumb.append(img);
      b.append(thumb, element('span', 'sprite-name', path));
      b.onclick = () => onChoose(path);
      frag.append(b);
    }
    host.append(frag);
  }
  function spriteBrowser(host, { picker = false, initial = '', onChoose } = {}) {
    const wrap = element('div', 'sprite-browser' + (picker ? ' picker' : ''));
    const bar = element('div', 'library-tools'),
      label = element('label', 'search');
    const find = element('input');
    find.type = 'search';
    find.placeholder = 'Find sprite…';
    find.setAttribute('aria-label', 'Find sprite');
    find.value = picker ? pickerQuery : spriteSearch;
    label.append(icon('search', 16), find);
    bar.append(label);
    bar.append(
      button(
        'Import PNG',
        'button secondary small',
        () => {
          $('sprite-input').click();
        },
        'upload',
      ),
    );
    const grid = element('div', 'sprite-grid');
    wrap.append(bar, grid);
    host.append(wrap);
    const update = () => spriteTiles(grid, find.value, initial, onChoose);
    find.oninput = () => {
      if (picker) pickerQuery = find.value;
      else spriteSearch = find.value;
      update();
    };
    update();
    if (!picker) {
      grid.scrollTop = libraryScroll;
      grid.onscroll = () => {
        libraryScroll = grid.scrollTop;
      };
    }
    if (picker) requestAnimationFrame(() => find.focus());
  }
  function spriteDetail(path) {
    selectedSprite = path;
    const root = modal(path);
    const box = element('div', 'detail-sprite checker'),
      img = element('img');
    img.alt = path;
    img.src = state.pack.url(path);
    box.append(img);
    root.append(box);
    const info = element('p', 'dialog-note');
    img.onload = () => {
      info.textContent = img.naturalWidth + ' × ' + img.naturalHeight + ' px';
    };
    root.append(info);
    if (animation()) {
      root.append(
        button(
          'Add to ' + (action().getAttribute('Name') || 'animation'),
          'button primary',
          () => {
            $('dialog').close();
            state.view = 'actions';
            mutate('Add frame', () => {
              const a = animation();
              const p = state.model.addPose(a, path, state.model.poses(a)[state.frame]);
              state.frame = state.model.poses(a).indexOf(p);
            });
          },
          'plus',
        ),
      );
    }
  }
  function pickSprite(initial, onChoose, reset = true) {
    if (reset) pickerQuery = '';
    spriteDestination = { initial, onChoose };
    const root = modal(initial ? 'Change frame sprite' : 'Choose a sprite', true);
    spriteBrowser(root, {
      picker: true,
      initial,
      onChoose: (path) => {
        $('dialog').close();
        onChoose(path);
      },
    });
  }
  function render() {
    if (!state.model) return;
    player?.dispose();
    player = null;
    const oldStrip = document.querySelector('.frame-strip'),
      same = prevAction === action();
    const oldScroll = same ? oldStrip?.scrollLeft || 0 : 0;
    prevAction = action();
    ActionEditor.unmount();
    const host = $('view');
    host.onclick = null;
    host.replaceChildren();
    $('pack-name').textContent = $('crumb-pack').textContent = state.pack.name;
    $('crumb-view').textContent = names[state.view];
    document.title = names[state.view] + ' · Shimeji Studio';
    $('pack-avatar').src = state.pack.url('shime1.png') || state.pack.url(state.pack.sprites[0]);
    refreshHistory();
    $('pack-stats').textContent =
      state.model.actions().length + ' actions   ·   ' + state.pack.sprites.length + ' sprites';
    for (const b of document.querySelectorAll('[data-view]'))
      b.setAttribute('aria-current', b.dataset.view === state.view ? 'page' : 'false');
    actionBrowser();
    if (state.view === 'actions') {
      ActionEditor.render(state, host, oldScroll);
      const current = action();
      if (current && !state.nested.length) {
        host.querySelector('.title-badges')?.append(
          button(
            'Playtest',
            'button playtest-button',
            () => {
              playtestAction = current.getAttribute('Name');
              view('playground');
            },
            'play',
          ),
        );
      }
    }
    if (state.view === 'playground') {
      host.append(titleBlock(state.pack.name, 'Playground', 'landscape'));
      player = MascotPlayground.mount(host, {
        model: state.model,
        pack: state.pack,
        initialAction: playtestAction,
        onEdit(name) {
          const node = state.model.actions().find((a) => a.getAttribute('Name') === name);
          if (!node) {
            notice('The action is missing from this pack.', true);
            return;
          }
          selectAction(node);
          ActionEditor.selectFrameTab();
          view('actions');
        },
        openExport: safeAsync(exportPack),
      });
      playtestAction = '';
    }
    if (state.view === 'behaviors') {
      host.append(titleBlock('Behavior editor', 'Behaviors', 'sliders'));
      const panel = element('section', 'panel behavior-panel');
      host.append(panel);
      ShimejiInspectors.behaviors(panel, context());
    }
    if (state.view === 'sprites') {
      const title = titleBlock('Pack assets', 'Sprite library', 'grid');
      title.append(element('span', 'chip', state.pack.sprites.length + ' sprites'));
      host.append(title);
      spriteBrowser(host, { initial: selectedSprite, onChoose: spriteDetail });
    }
  }
  async function packChooser() {
    const root = modal('Character packs');
    root.append(element('h3', 'picker-heading', 'Bundled characters'));
    for (const name of PackIO.bundledNames) {
      const p = PackIO.bundled(name),
        b = element('button', 'pack-option');
      b.type = 'button';
      const img = element('img');
      img.alt = '';
      img.src = p.url('shime1.png');
      b.append(img, element('span', '', name));
      if (state.key === 'source/' + name) b.append(icon('check', 16));
      p.dispose();
      b.onclick = safeAsync(async () => {
        $('dialog').close();
        await openBundled(name);
      });
      root.append(b);
    }
    const imports = element('div', 'saved-packs');
    root.append(
      imports,
      button('New character', 'button primary dialog-bottom', newCharacter, 'plus'),
      button(
        'Open character folder…',
        'button secondary dialog-bottom',
        () => {
          $('dialog').close();
          $('pack-input').click();
        },
        'folder-open',
      ),
    );
    await writes;
    let drafts = [];
    try {
      drafts = await StudioDrafts.list();
    } catch {}
    if (!drafts.length || !imports.isConnected) return;
    imports.append(element('h3', 'picker-heading', 'Character drafts'));
    for (const { key, name } of drafts.reverse()) {
      const b = button(
        name,
        'pack-option',
        safeAsync(async () => {
          const gen = ++projectGeneration;
          await writes;
          if (!canLeavePack()) return;
          const record = await StudioDrafts.get(key);
          if (!record) throw new Error('This draft is unavailable.');
          const pack = await PackIO.restore(record.pack);
          if (gen !== projectGeneration) {
            pack.dispose();
            return;
          }
          $('dialog').close();
          await load(pack, key, record);
          await StudioDrafts.activate(key);
        }),
        'box',
      );
      const stamp = key.split('/')[1]?.split('-')[0];
      if (/^\d{13}$/.test(stamp)) {
        const time = new Date(Number(stamp));
        const meta = element(
          'span',
          'draft-date',
          time.toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
          }),
        );
        b.append(meta);
      }
      if (state.key === key) b.append(icon('check', 15));
      imports.append(b);
    }
  }
  function draftKey(name) {
    const suffix = Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(16)).join('-');
    return 'folder/' + Date.now() + '-' + suffix + '/' + name;
  }

  function newCharacter() {
    const root = modal('New character');
    const form = element('form', 'dialog-form');
    const nameLabel = element('label', '', 'Character name'),
      name = element('input');
    name.required = true;
    name.maxLength = 80;
    name.placeholder = 'e.g. Puddle';
    nameLabel.append(name);
    const imageLabel = element('label', '', 'Starting sprite'),
      image = element('input');
    image.type = 'file';
    image.accept = '.png,image/png';
    image.required = true;
    imageLabel.append(image);
    const hint = element(
      'p',
      'world-help',
      'One PNG is enough to start. Your character will stand, wander, fall, and respond to dragging.',
    );
    const error = element('p', 'world-warning');
    error.hidden = true;
    error.setAttribute('role', 'alert');
    const submit = element('button', 'button primary', 'Create character');
    submit.type = 'submit';
    form.append(nameLabel, imageLabel, hint, error, submit);
    root.append(form);
    name.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      submit.disabled = true;
      const gen = ++projectGeneration;
      try {
        await writes;
        if (!canLeavePack()) return;
        const pack = await PackIO.createCharacter(name.value, image.files[0]);
        if (gen !== projectGeneration || !form.isConnected || !$('dialog').open) {
          pack.dispose();
          return;
        }
        await load(pack, draftKey(pack.name));
        save();
        $('dialog').close();
        notice('Created ' + pack.name + '.');
      } catch (cause) {
        error.hidden = false;
        error.textContent = cause.message;
      } finally {
        submit.disabled = false;
      }
    };
  }
  function newAction() {
    ShimejiAuthoring.action({
      ...context(),
      modal,
      mutate,
      selectAction(node) {
        selectAction(node);
        state.view = 'actions';
        $('action-search').value = '';
        ActionEditor.selectFrameTab();
      },
      onCreated() {
        $('dialog').close();
        document.body.classList.remove('menu-open');
        notice('Action created.');
      },
    });
  }
  async function exportPack() {
    const pack = state.pack,
      { actionsXml, behaviorsXml } = state.model.serialize();
    const download = async () => {
      const b = $('export');
      b.disabled = true;
      try {
        const zip = await PackIO.exportZip(pack, actionsXml, behaviorsXml),
          url = URL.createObjectURL(zip),
          a = element('a');
        a.href = url;
        a.download = pack.name + '.zip';
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 20000);
        notice('Exported ' + pack.name + '.zip');
      } finally {
        b.disabled = false;
      }
    };
    const issues = state.model.diagnostics(pack.sprites);
    if (!issues.length) {
      await download();
      return;
    }
    const root = modal('Review pack before export');
    const ul = element('ul', 'issues');
    for (const issue of issues) ul.append(element('li', '', issue));
    root.append(
      ul,
      button(
        'Export with warnings',
        'button primary',
        safeAsync(async () => {
          $('dialog').close();
          await download();
        }),
        'export',
      ),
    );
  }
  function showHelp() {
    const root = modal('Keyboard shortcuts');
    for (const [keys, label] of [
      ['Space', 'Play or pause'],
      ['← / →', 'Select previous or next frame'],
      ['Ctrl / ⌘ + Z', 'Undo edit'],
      ['Ctrl / ⌘ + Shift + Z', 'Redo edit'],
      ['Ctrl / ⌘ + S', 'Export pack'],
      ['Esc', 'Close dialog'],
    ]) {
      const row = element('div', 'shortcut');
      row.append(element('span', '', label), element('kbd', '', keys));
      root.append(row);
    }
  }
  function openSource() {
    const root = modal('Open a character pack');
    const pick = (label, input, symbol) =>
      button(
        label,
        'pack-option',
        () => {
          $('dialog').close();
          $(input).click();
        },
        symbol,
      );
    root.append(
      pick('Open ZIP', 'zip-input', 'box'),
      pick('Open folder', 'pack-input', 'folder-open'),
      button('New character', 'button secondary dialog-bottom', newCharacter, 'plus'),
    );
  }
  const cmds = {
    menu: () => document.body.classList.toggle('menu-open'),
    undo: () => travel(history, future),
    redo: () => travel(future, history),
    open: openSource,
    export: exportPack,
    packs: packChooser,
    'new-action': newAction,
    help: showHelp,
  };
  document.addEventListener(
    'click',
    safeAsync(async (e) => {
      const b = e.target.closest('[data-cmd],[data-view]');
      if (!b || !state.pack) return;
      if (b.dataset.view) view(b.dataset.view);
      else await cmds[b.dataset.cmd]?.();
    }),
  );
  document.querySelector('.brand').onclick = (e) => {
    e.preventDefault();
    if (state.pack) view('actions');
  };
  $('action-search').oninput = actionBrowser;
  $('dialog').addEventListener('close', () => {
    if (!$('dialog').open) {
      spriteDestination = null;
      $('dialog-inner').replaceChildren();
    }
  });
  $('dialog').onclick = (e) => {
    if (e.target === $('dialog')) {
      const r = $('dialog').getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        $('dialog').close();
    }
  };
  async function openFiles(files) {
    if (!files.length) return;
    const options = PackIO.listFolders(files);
    const open = safeAsync(async (name) => {
      const gen = ++projectGeneration;
      await writes;
      const pack = await PackIO.openFolder(files, name);
      if (gen !== projectGeneration) {
        pack.dispose();
        return;
      }
      if (!canLeavePack()) {
        pack.dispose();
        return;
      }
      // A freshly opened folder starts from its disk contents.
      await load(pack, draftKey(name));
      save();
      notice(
        pack.inheritedDefaults?.length
          ? 'Opened ' + name + ' using bundled defaults for ' + pack.inheritedDefaults.join(' and ') + '.'
          : 'Opened ' + name + '.',
      );
    });
    if (options.length === 1) {
      await open(options[0]);
      return;
    }
    const root = modal('Choose a character');
    for (const name of options)
      root.append(
        button(
          name,
          'pack-option',
          () => {
            $('dialog').close();
            open(name);
          },
          'box',
        ),
      );
  }
  $('pack-input').onchange = safeAsync(async () => {
    const files = [...$('pack-input').files];
    $('pack-input').value = '';
    await openFiles(files);
  });
  $('zip-input').onchange = safeAsync(async () => {
    const file = $('zip-input').files[0];
    $('zip-input').value = '';
    if (file) await openFiles(await ShimejiZip.read(file));
  });
  $('sprite-input').onchange = safeAsync(async () => {
    const input = $('sprite-input'),
      files = [...input.files];
    input.value = '';
    const pack = state.pack,
      beforeAssets = PackIO.snapshot(pack),
      added = [],
      failed = [];
    for (const file of files) {
      try {
        added.push(await PackIO.addSprite(pack, file));
      } catch (e) {
        failed.push(file.name + ' — ' + e.message);
      }
    }
    if (pack !== state.pack) return;
    if (added.length) {
      remember({ label: 'Import sprites', ...snapshot(), pack: beforeAssets });
      save();
      render();
      if (spriteDestination && $('dialog').open) {
        pickerQuery = added.length === 1 ? added[0] : '';
        pickSprite(spriteDestination.initial, spriteDestination.onChoose, false);
      }
    }
    if (added.length || failed.length)
      notice(
        [
          added.length ? 'Imported ' + added.length + ' sprite' + (added.length === 1 ? '' : 's') + '.' : '',
          ...failed,
        ]
          .filter(Boolean)
          .join(' '),
        !!failed.length,
      );
  });
  window.addEventListener('keydown', (e) => {
    if (!state.model || e.defaultPrevented || $('dialog').open || e.isComposing) return;
    const editing = e.target.closest('input,textarea,select,[contenteditable="true"]');
    if (e.key === 'Escape' && document.body.classList.contains('menu-open')) {
      document.body.classList.remove('menu-open');
      document.querySelector('.mobile-menu').focus();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (editing) e.target.blur();
      safeAsync(exportPack)();
      return;
    }
    if (editing) return;
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.key.toLowerCase() === 'y' || e.shiftKey) travel(future, history);
      else travel(history, future);
      return;
    }
    if (state.view !== 'actions' || !animation()) return;
    if (e.code === 'Space' && !e.target.closest('button,a,summary')) {
      e.preventDefault();
      ActionEditor.togglePlay();
    }
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      ActionEditor.chooseFrame(state.frame + (e.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (pendingWrites || storageFailed) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  async function init() {
    let last = '',
      record = null;
    try {
      last = await StudioDrafts.last();
      if (last && !last.startsWith('source/')) record = await StudioDrafts.get(last);
    } catch {}
    if (record) {
      try {
        await load(await PackIO.restore(record.pack), last, record);
        return;
      } catch {
        notice('The previous draft could not be restored. Open its exported folder to recover it.', true);
      }
    }
    const requested = /^(?:source|bundled)\/(.+)$/.exec(last)?.[1];
    const name = PackIO.bundledNames.includes(requested) ? requested : 'Sword Kirby';
    await load(PackIO.bundled(name), 'source/' + name);
  }
  init()
    .then(() => {
      const requested = new URLSearchParams(location.search).get('view');
      if (requested && Object.hasOwn(names, requested) && requested !== state.view) view(requested);
    })
    .catch((e) => {
      $('view').replaceChildren(element('h1', '', 'Unable to open the editor'), element('p', '', e.message));
    });
})();
