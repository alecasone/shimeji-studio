import assert from 'node:assert/strict';
import test from 'node:test';
import '../runtime/expression.js';
import '../runtime/engine.js';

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
