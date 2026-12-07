import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import '../runtime/expression.js';
import '../runtime/engine.js';
import '../runtime/sprites.js';

// Exercise the engine through the same live element interface as ShimejiModel,
// while keeping this clock-driven suite runnable with plain Node.
function element(localName, attributes, ...children) {
  const node = {
    localName,
    children,
    parentElement: null,
    getAttribute: (key) => (attributes[key] === undefined ? null : String(attributes[key])),
    hasAttribute: (key) => attributes[key] !== undefined,
    contains: (target) => target === node || children.some((child) => child.contains(target)),
  };
  for (const child of children) child.parentElement = node;
  return node;
}
const pose = (image, duration = 1, velocity = '0,0') =>
  element('Pose', { Image: image, Duration: duration, Velocity: velocity, ImageAnchor: '10,20' });
const animation = (...frames) => element('Animation', {}, ...frames);
const action = (Name, Type, options, ...steps) => element('Action', { Name, Type, ...options }, ...steps);
const ref = (Name, attrs = {}) => element('ActionReference', { Name, ...attrs });
const behavior = (Name, Frequency, ...children) => element('Behavior', { Name, Frequency }, ...children);
const native = (kind) => ({ Class: 'com.group_finity.mascot.action.' + kind });

function scene(actions, definitions, extra = {}) {
  const group = (tag) => (node) => node.children.filter((child) => child.localName === tag);
  const definitionsIn = (nodes, tag) =>
    nodes.flatMap((node) => [
      ...(node.localName === tag ? [node] : []),
      ...definitionsIn(node.children, tag),
    ]);
  const model = {
    actions: () => actions,
    behaviors: () => definitionsIn(definitions, 'Behavior'),
    steps: (node) => node.children.filter((child) => ['Action', 'ActionReference'].includes(child.localName)),
    poses: group('Pose'),
    animations: group('Animation'),
    transitions: (node) => definitionsIn(node.children, 'BehaviorReference'),
  };
  return new ShimejiEngine(model, { width: 100, height: 80, topInset: 10, random: () => 0, ...extra });
}

function windowScene({ withSit = true } = {}) {
  const falling = action('Falling', 'Embedded',
    { ...native('Fall'), Gravity: 6, RegistanceX: 0, RegistanceY: 0 }, animation(pose('fall')));
  const stand = action('Stand', 'Stay', { BorderType: 'Floor' }, animation(pose('stand', 20)));
  const fall = action('Fall', 'Sequence', {}, ref('Falling'), ref('Stand', { Duration: 50 }));
  const thrown = action('Thrown', 'Sequence', {}, ref('Falling'), ref('Stand', { Duration: 50 }));
  const sit = action('Sit', 'Stay', { BorderType: 'Floor' }, animation(pose('sitting', 10)));
  const sitDown = action('SitDown', 'Sequence', {}, ref('Sit', { Duration: 100 }));
  return scene([falling, fall, thrown, stand, ...(withSit ? [sit, sitDown] : [])], [
    behavior('Fall', 0), behavior('Thrown', 0),
    element('Condition', { Condition: '#{mascot.environment.floor.isOn(mascot.anchor)}' }, behavior('Stand', 1)),
  ]);
}

const ledge = { id: 'back', left: 10, top: 40, right: 75, bottom: 60 };

test('only exposed ledges support a falling pet, with activeIE local to each pet', () => {
  const e = windowScene();
  const front = { id: 'front', left: 30, top: 20, right: 60, bottom: 50 };
  e.setWindows([front, ledge]);
  const rearPet = e.spawn({ x: 15, y: 15 });
  const frontPet = e.spawn({ x: 35, y: 15 });
  const covered = e.spawn({ x: 35, y: 28 });
  for (let i = 0; i < 80; i++) e.tick();
  for (const [p, y] of [[rearPet, 40], [frontPet, 20], [covered, 80]]) {
    assert.equal(p.y, y);
    assert.equal(p.action, 'Stand');
  }
  for (const [p, w] of [[rearPet, ledge], [frontPet, front]]) {
    const env = e.scope(p, {}).mascot.environment;
    assert.equal(env.activeIE.id, w.id);
    assert.equal(env.floor.isOn(p), false);
    assert.equal(env.activeIE.topBorder.isOn(p), true);
  }
  assert.equal(e.scope(rearPet, {}).mascot.environment.activeIE.topBorder.isOn({x: 35, y: 40}), false);
  e.setWindows([front, { ...ledge, left: 17, top: 42, right: 82, bottom: 62 }]);
  assert.deepEqual([rearPet.x, rearPet.y, frontPet.x, frontPet.y], [22, 42, 35, 20]);
  e.setWindows([front]);
  e.tick();
  assert.equal(rearPet.y, 48);
  assert.equal(frontPet.y, 20);
});

test('gentle window placement uses the pack sitting sequence, while normal landings keep the configured action', () => {
  for (const [withSit, vx, x, expectedImage, expectedY] of [
    [true, 0, 20, 'sitting', 40], [true, 8, 20, 'stand', 40],
    [false, 0, 20, 'stand', 40], [true, 0, 90, 'stand', 80],
  ]) {
    const e = windowScene({ withSit });
    e.setWindows([ledge]);
    const p = e.spawn({ x, y: 32 });
    p.dragging = true;
    e.release(p, vx, 0);
    for (let i = 0; i < 8; i++) e.tick();
    assert.equal(p.y, expectedY);
    assert.equal(p.pose.getAttribute('Image'), expectedImage);
  }
});

test('diagonal throws land at the swept intersection, and covering an occupied ledge releases the pet', () => {
  const e = windowScene();
  const narrow = { id: 'narrow', left: 38, top: 40, right: 42, bottom: 55 };
  e.setWindows([narrow]);
  const p = e.spawn({ x: 30, y: 30 });
  p.dragging = true;
  e.release(p, 20, 14);
  e.tick();
  assert.deepEqual([p.x, p.y], [40, 40]);
  e.setWindows([{ id: 'cover', left: 32, top: 22, right: 58, bottom: 60 }, narrow]);
  for (let i = 0; i < 8; i++) e.tick();
  assert.equal(p.y, 80);
});

test('a visible app does not enable automated window manipulation that this player cannot execute', () => {
  const stand = action('Stand', 'Stay', {}, animation(pose('rest')));
  const unsupported = action('Carry', 'Embedded', native('WalkWithIE'));
  const attempt = action('WalkAndThrowIEFromLeft', 'Sequence', {}, ref('Stand'), ref('Carry'));
  const e = scene([stand, unsupported, attempt], [
    element('Condition', { Condition: '#{mascot.environment.activeIE.visible}' }, behavior('WalkAndThrowIEFromLeft', 100)),
    behavior('Stand', 1),
  ]);
  e.setWindows([ledge]);
  const p = e.spawn({ y: 80 });
  e.tick();
  assert.equal(p.behavior, 'Stand');
});

test('frame durations, pose re-entry and travel toward an exact target', () => {
  const a = pose('a.png', 2, '-3,0'),
    b = pose('b.png', 1, '-1,0');
  const walk = action('Walk', 'Move', {}, animation(a, b));
  const seq = action('Go', 'Sequence', {}, ref('Walk', { TargetX: 20 }), ref('Idle'));
  const idle = action('Idle', 'Stay', {}, animation(pose('idle.png', 6)));
  const engine = scene([walk, seq, idle], [behavior('Idle', 1)]);
  const pet = engine.spawn({ x: 10, y: 80 });
  engine.triggerAction(pet, 'Go');
  const history = [];
  for (let i = 0; i < 5; i++) {
    engine.tick();
    history.push([pet.x, pet.pose.getAttribute('Image'), pet.frameRevision]);
  }
  assert.deepEqual(history, [
    [13, 'a.png', 1],
    [16, 'a.png', 1],
    [17, 'b.png', 2],
    [20, 'a.png', 3],
    [20, 'idle.png', 4],
  ]);
  assert.equal(pet.lookRight, true);
});

test('Select, relative offsets, dynamic variants and ancestor timeouts', () => {
  const up = element('Animation', { Condition: '#{mascot.environment.cursor.y < 20}' }, pose('up', 4));
  const idle = action('Idle', 'Stay', {}, up, animation(pose('normal', 4)));
  const offset = action('Offset', 'Embedded', native('Offset'));
  const look = action('Look', 'Embedded', native('Look'));
  const child = action(
    undefined,
    'Sequence',
    { Duration: 2 },
    ref('Offset', { X: 4 }),
    ref('Idle', { Duration: 100 }),
  );
  const select = action(
    undefined,
    'Select',
    {},
    ref('Offset', { Condition: 'false', X: 80 }),
    child,
    ref('Offset', { X: 80 }),
  );
  const outer = action('Demo', 'Sequence', {}, select, ref('Look', { LookRight: 'true' }), ref('Idle'));
  const e = scene([idle, offset, look, outer], [behavior('Idle', 1)]);
  const p = e.spawn({ x: 10, y: 80 });
  e.triggerAction(p, 'Demo');
  e.tick();
  assert.equal(p.x, 14);
  assert.equal(p.pose.getAttribute('Image'), 'up');
  e.cursor(0, 30);
  e.tick();
  assert.equal(p.pose.getAttribute('Image'), 'normal');
  e.tick();
  assert.equal(p.lookRight, true);
  assert.equal(p.x, 14);
});

test('eligible weights, zero weights and exclusive next behaviors', () => {
  const actions = ['A', 'B', 'C', 'Never'].map((name) => action(name, 'Animate', {}, animation(pose(name))));
  const first = behavior(
    'A',
    1,
    element('NextBehaviorList', { Add: false }, element('BehaviorReference', { Name: 'C', Frequency: 1 })),
  );
  const definitions = [
    first,
    behavior('B', 3),
    behavior('C', 0),
    element('Condition', { Condition: '#{mascot.environment.activeIE.visible}' }, behavior('Never', 1000)),
  ];
  const e = scene(actions, definitions);
  const p = e.spawn({ y: 80 });
  e.tick();
  assert.equal(p.behavior, 'A');
  e.tick();
  assert.equal(p.behavior, 'C');
  e.random = () => 0.75;
  e.tick();
  assert.equal(p.behavior, 'B');
});

test('drag, release, land, resize, and breed within the mascot limit', () => {
  const idle = action('Stand', 'Stay', {}, animation(pose('idle', 10)));
  const falling = action(
    'Thrown',
    'Embedded',
    { ...native('Fall'), Gravity: 2, RegistanceX: 0, RegistanceY: 0 },
    animation(pose('fall')),
  );
  const dragged = action('Dragged', 'Embedded', native('Dragged'), animation(pose('drag')));
  const breed = action(
    'Breed',
    'Embedded',
    { ...native('Breed'), BornBehavior: 'Stand', BornX: -4 },
    animation(pose('spawn')),
  );
  const e = scene(
    [idle, falling, dragged, breed],
    [behavior('Stand', 1), behavior('Thrown', 0), behavior('Dragged', 0)],
    { maxPets: 2 },
  );
  const p = e.spawn({ x: 20, y: 80 });
  e.drag(p, 40, 30);
  e.tick();
  assert.equal(p.pose.getAttribute('Image'), 'drag');
  e.release(p, 2, -4);
  e.tick();
  assert.equal(p.x, 42);
  assert.equal(p.y, 28);
  for (let i = 0; i < 20; i++) e.tick();
  assert.equal(p.y, 80);
  e.resize(200, 150);
  assert.equal(p.y, 150);
  e.triggerAction(p, 'Breed');
  e.tick();
  assert.equal(e.pets.length, 2);
  e.triggerAction(p, 'Breed');
  e.tick();
  assert.equal(e.pets.length, 2);
  e.remove(e.pets[1]);
  assert.equal(e.pets.length, 1);
});

test('recursive and unsupported actions report once and the next tick recovers', () => {
  const warnings = [];
  const idle = action('Stand', 'Stay', {}, animation(pose('idle')));
  const recursive = action('Recurse', 'Sequence', {}, ref('Recurse'));
  const unavailable = action('SystemWindow', 'Embedded', native('ThrowIE'));
  const e = scene([idle, recursive, unavailable], [behavior('Stand', 1)], {
    onWarning: (warning) => warnings.push(warning),
  });
  const p = e.spawn({ y: 80 });
  assert.throws(() => e.triggerAction(p, 'SystemWindow'), /does not implement/);
  assert.throws(() => e.triggerAction(p, 'Missing'), /Unknown/);
  e.triggerAction(p, 'Recurse');
  e.tick();
  e.tick();
  assert.equal(p.action, 'Stand');
  assert.equal(warnings.length, 1);
  e.triggerAction(p, 'Recurse');
  e.tick();
  assert.equal(warnings.length, 1);
});

test('Kirby pinch poses follow the cursor at the authored pixel and land from their visible feet', (t) => {
  // Geometry of shimeshake1.png in the two bundled packs, including transparent padding.
  for (const [width, height, anchorY, bottom] of [[74, 80, 140, 65], [100, 108, 189, 89]]) {
    const anchorX = width / 2, gripY = anchorY - 120;
    const pinched = element('Pose', { Image: 'pinch', ImageAnchor: [anchorX, anchorY], Duration: 3 });
    const dragged = action('Pinched', 'Embedded', native('Dragged'), animation(pinched));
    const e = windowScene();
    e.actions.set('Pinched', dragged);
    e.actions.set('Dragged', action('Dragged', 'Sequence', { Loop: 'true' }, ref('Pinched')));
    e.behaviors.set('Dragged', behavior('Dragged', 0));
    e.resize(500, 400);
    e.setWindows([{ id: 'window', top: 180, bottom: 300, left: 40, right: 400 }]);
    const p = e.spawn({ x: 100, y: 400, lookRight: true });
    e.tick();

    const sprites = new MascotSprites({ url: path => path });
    const image = { naturalWidth: width, naturalHeight: height };
    sprites.images.set('pinch', image);
    // The canvas stub supplies a visible grip pixel and a foot above padded rows.
    const data = new Uint8ClampedArray(width * height * 4);
    data[(width * gripY + anchorX) * 4 + 3] = 255;
    data[(width * (bottom - 1) + anchorX) * 4 + 3] = 255;
    const context = { drawImage() {}, getImageData: () => ({ data }) };
    globalThis.document = { createElement: () => ({ getContext: () => context }) };
    t.after(() => { delete globalThis.document; });

    e.drag(p, 93, 380);
    assert.deepEqual([p.x, p.y, p.lookRight, p.footX], [93, 500, false, 93]);
    const frame = sprites.frame(p);
    assert.deepEqual([frame.x + anchorX, frame.y + gripY, frame.flip], [93, 380, false]);
    assert.equal(sprites.contains(p, {x: 93, y: 380}), true);
    assert.equal(sprites.contains(p, {x: frame.x, y: frame.y}), false);

    // Release with visible feet one pixel above the title bar. The XML drag
    // anchor is already well inside the window at this point.
    const cursorY = 179 - (bottom - gripY);
    e.drag(p, 137, cursorY);
    e.tick();
    assert.equal(e.pointer.y, cursorY);
    assert.ok(p.footX > 93 && p.footX < e.pointer.x);
    assert.equal(sprites.footY(p), 179);
    e.release(p, 0, 0, sprites.footY(p));
    for (let i = 0; i < 4; i++) e.tick();
    assert.equal(p.y, 180);
    assert.equal(p.pose.getAttribute('Image'), 'sitting');
  }
});

test('a legacy single-sprite pack keeps the clicked pixel when it reuses its standing anchor', () => {
  // Older Studio characters used a foot anchor for every pose, even for tall art.
  const legacyPose = () => element('Pose', { Image: 'same.png', ImageAnchor: '90,180', Duration: 10 });
  const idle = action('Stand', 'Stay', {}, animation(legacyPose()));
  const dragged = action('Dragged', 'Embedded', native('Dragged'), animation(legacyPose()));
  const e = scene([idle, dragged], [behavior('Stand', 1), behavior('Dragged', 0)]);
  const p = e.spawn({ x: 50, y: 80, lookRight: true });
  e.tick();
  e.drag(p, 56, 69);
  assert.deepEqual([p.x, p.y, p.lookRight], [50, 80, true]);
  e.drag(p, 28, 39);
  e.tick();
  assert.deepEqual([p.x, p.y, p.lookRight], [22, 50, true]);
});

test('desktop polling updates window bounds while a captured mouse owns the grip', () => {
  const { model } = scene([
    action('Stand', 'Stay', {}, animation(pose('standing'))),
    action('Dragged', 'Embedded', native('Dragged'), animation(pose('pinched'))),
  ], [behavior('Stand', 1), behavior('Dragged', 0)]);
  let receive, engine;
  const errors = [];
  const webview = {
    addEventListener: (_, listener) => { receive = data => listener({ data }); },
    postMessage: msg => { if (msg.type === 'error') errors.push(msg.message); },
  };
  runInNewContext(readFileSync(new URL('../runtime/companion.js', import.meta.url), 'utf8'), {
    window: { chrome: { webview } }, performance, MascotSprites,
    ShimejiEngine: class extends ShimejiEngine {
      constructor(...args) { super(...args); engine = this; }
    },
    ShimejiModel: { parse: () => model }, PackIO: { bundled: () => ({ url: () => '' }) },
  });
  const poll = { type: 'environment', width: 500, height: 400, cursor: { x: 1, y: 2 } };
  receive(poll);
  receive({ type: 'pointer', phase: 'down', id: 1, x: 145, y: 105 });
  receive({ ...poll, windows: [{ id: 'editor', left: 100, top: 200, right: 340, bottom: 360 }] });
  assert.equal(engine.windows[0].id, 'editor');
  assert.deepEqual([engine.pets[0].x, engine.pets[0].y], [145, 225]);
  receive({ type: 'pointer', phase: 'up', id: 1, x: 145, y: 105 });
  receive(poll);
  assert.deepEqual([engine.pointer.x, engine.pointer.y], [1, 2]);
  assert.deepEqual(errors, []);
});
