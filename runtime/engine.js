/* One tick advances the stage by Shimeji-ee's 40 ms. Coordinates describe the
   sprite's XML anchor, in unscaled scene pixels, with positive Y downward. */
(() => {
  'use strict';

  // Shimeji-ee locates a pinched pose's XML anchor this far below the cursor.
  const pinchOffsetY = 120;
  const composites = new Set(['Sequence', 'Select']);
  const supported = new Set([
    'Sequence',
    'Select',
    'Animate',
    'Move',
    'Stay',
    'Look',
    'Offset',
    'Jump',
    'Fall',
    'Dragged',
    'Breed',
  ]);
  const parameters = [
    'TargetX',
    'TargetY',
    'Duration',
    'Loop',
    'X',
    'Y',
    'InitialVX',
    'InitialVY',
    'VelocityParam',
    'Gravity',
    'RegistanceX',
    'RegistanceY',
    'Gap',
    'LookRight',
    'BornX',
    'BornY',
  ];
  const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
  const finite = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  const nameOf = (node) => node.getAttribute('Name');
  function kindOf(node) {
    const type = node.getAttribute('Type');
    if (type !== 'Embedded') return type;
    const cls = node.getAttribute('Class') || '';
    return cls.startsWith('com.group_finity.mascot.action.')
      ? cls.slice('com.group_finity.mascot.action.'.length)
      : cls;
  }
  const truth = (value) => Boolean(value) && value !== 'false';
  const sides = ['left', 'top', 'right', 'bottom'];
  const windowSides = { Floor: ['top'], Wall: ['left', 'right'], Ceiling: ['bottom'] };
  const inactiveBorder = { isOn: () => false };
  const noWindow = {
    visible: false, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0,
    topBorder: inactiveBorder, bottomBorder: inactiveBorder, leftBorder: inactiveBorder, rightBorder: inactiveBorder,
  };
  const containsPoint = (r, p) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;

  class ShimejiEngine {
    constructor(
      model,
      { width = 800, height = 450, topInset, random = Math.random, maxPets = 12, onWarning = () => {} } = {},
    ) {
      this.model = model;
      this.actions = new Map(model.actions().map((node) => [nameOf(node), node]));
      this.behaviors = new Map(model.behaviors().map((node) => [nameOf(node), node]));
      this.autonomousActions = new Map();
      this.random = random;
      this.maxPets = Math.max(1, Math.floor(finite(maxPets, 12)));
      this.onWarning = onWarning;
      this.reported = new Set();
      this.pets = [];
      this.nextId = 1;
      this.pointer = { x: 0, y: 0, dx: 0, dy: 0 };
      this.windows = [];
      this.topInset = topInset;
      this.resize(width, height);
    }

    resize(width, height) {
      const oldWidth = this.width,
        oldFloor = this.height,
        oldTop = this.top;
      this.width = Math.max(1, finite(width, 800));
      this.height = Math.max(1, finite(height, 450));
      this.top = clamp(finite(this.topInset, Math.min(96, this.height / 4)), 0, this.height - 1);
      this.area = {
        left: 0,
        right: this.width,
        top: this.top,
        bottom: this.height,
        width: this.width,
        height: this.height - this.top,
        leftBorder: { isOn: (p) => p.x === 0 },
        rightBorder: { isOn: (p) => p.x === this.width },
        topBorder: { isOn: (p) => p.y === this.top },
        bottomBorder: { isOn: (p) => p.y === this.height },
      };
      this.environment = {
        workArea: this.area,
        screen: { ...this.area, top: 0, height: this.height },
        cursor: this.pointer,
        floor: this.area.bottomBorder,
        ceiling: this.area.topBorder,
        activeIE: this.windows[0] || noWindow,
      };
      for (const p of this.pets) {
        p.x = p.x === oldWidth ? this.width : clamp(p.x, 0, this.width);
        p.y = p.y === oldFloor ? this.height : p.y === oldTop ? this.top : clamp(p.y, this.top, this.height);
      }
    }

    // Window bounds use the same coordinates as the pack's anchors. A ledge
    // covered by another app is unavailable, even when the back window exists.
    setWindows(rects = []) {
      const valid = rects.filter(r => r && r.id != null && sides.every(s => Number.isFinite(r[s])) &&
        r.right > r.left && r.bottom > r.top);
      if (valid.length === this.windows.length && valid.every((r, i) =>
        r.id === this.windows[i].id && sides.every(side => r[side] === this.windows[i][side]))) return;
      this.windows = [];
      for (const r of valid) {
        const w = { ...r, visible: true, width: r.right - r.left, height: r.bottom - r.top };
        const inFront = this.windows.slice();
        for (const side of sides) {
          const axis = side === 'top' || side === 'bottom' ? 'y' : 'x';
          w[side + 'Border'] = { isOn: p =>
            p[axis] === w[side] && containsPoint(w, p) && !inFront.some(front => containsPoint(front, p)) };
        }
        this.windows.push(w);
      }
      this.environment.activeIE = this.windows[0] || noWindow;
      for (const p of this.pets) {
        if (!p.support) continue;
        const { window: old, side } = p.support;
        const border = side + 'Border';
        p.support = null;
        if (p.dragging || !old[border].isOn(p)) continue;
        const w = this.windows.find(w => w.id === old.id);
        if (w) {
          const x = side === 'right' ? w.right : w.left + (p.x - old.left);
          const y = side === 'bottom' ? w.bottom : w.top + (p.y - old.top);
          if (x >= 0 && x <= this.width && y >= this.top && y <= this.height && w[border].isOn({x, y})) {
            p.x = x;
            p.y = y;
            p.support = { window: w, side };
            continue;
          }
        }
        if (p.y < this.height && this.behaviors.has('Fall')) this.triggerBehavior(p, 'Fall');
      }
    }

    activeWindow(p) {
      if (p.support && p.support.window[p.support.side + 'Border'].isOn(p)) return p.support.window;
      return this.windows.find(w => sides.some(side => w[side + 'Border'].isOn(p))) || this.environment.activeIE;
    }

    warn(message, pet) {
      if (this.reported.has(message)) return;
      this.reported.add(message);
      this.onWarning(message, pet);
    }

    cursor(x, y) {
      x = finite(x, this.pointer.x);
      y = finite(y, this.pointer.y);
      Object.assign(this.pointer, { dx: x - this.pointer.x, dy: y - this.pointer.y, x, y });
    }

    spawn({ x = this.width / 2, y = this.top, lookRight = false, behavior } = {}) {
      if (this.pets.length >= this.maxPets) throw new Error('The playground has reached its mascot limit.');
      const p = {
        id: this.nextId++,
        x: clamp(finite(x, 0), 0, this.width),
        y: clamp(finite(y, this.top), this.top, this.height),
        lookRight,
        behavior: '',
        action: '',
        pose: null,
        frameRevision: 0,
        dragging: false,
        stack: [],
        age: 0,
        footX: x,
        throwSpeed: null,
      };
      this.pets.push(p);
      try {
        if (behavior) this.triggerBehavior(p, behavior);
        else if (p.y < this.height && this.behaviors.has('Fall')) this.triggerBehavior(p, 'Fall');
        else this.chooseBehavior(p);
      } catch (error) {
        this.remove(p);
        throw error;
      }
      return p;
    }

    remove(p) {
      const i = this.pets.indexOf(p);
      if (i >= 0) this.pets.splice(i, 1);
    }

    scope(p, values) {
      return {
        TargetX: p.x,
        TargetY: p.y,
        Gap: 0,
        ...values,
        FootX: p.footX,
        Math: { random: this.random },
        mascot: {
          anchor: { x: p.x, y: p.y },
          lookRight: p.lookRight,
          totalCount: this.pets.length,
          environment: { ...this.environment, activeIE: this.activeWindow(p) },
        },
      };
    }

    value(p, source, values, cache) {
      const dynamic = source.startsWith('#{');
      if (!dynamic && cache.has(source)) return cache.get(source);
      const value = ShimejiExpression.evaluate(source, this.scope(p, values));
      if (!dynamic) cache.set(source, value);
      return value;
    }

    conditions(p, nodes, values = {}, cache = new Map()) {
      return nodes.every((node) => {
        const condition = node?.getAttribute('Condition');
        return !condition || truth(this.value(p, condition, values, cache));
      });
    }

    eligible(p, node) {
      for (let current = node; current; current = current.parentElement) {
        // A reference inherits its local condition groups, not the top-level
        // conditions which selected its source behavior earlier.
        if (node.localName === 'BehaviorReference' && current.localName === 'Behavior') break;
        if (!this.conditions(p, [current])) return false;
      }
      const action = this.actions.get(node.getAttribute('Action') || nameOf(node));
      if (!action) return false;
      if (!supported.has(kindOf(action))) {
        this.warn('This playground does not implement “' + kindOf(action) + '”.', p);
        return false;
      }
      if (!this.canPlayAutonomously(action)) return false;
      if (action.hasAttribute('Condition')) {
        const frame = this.makeFrame(p, action, node, null);
        if (!this.conditions(p, frame.gates, frame.values, frame.cache)) return false;
        return frame;
      }
      return true;
    }

    // A sequence that requires a native window-manipulation class cannot run
    // just because its target window has become visible.
    canPlayAutonomously(action, path = new Set()) {
      if (!action || path.has(action)) return false;
      if (this.autonomousActions.has(action)) return this.autonomousActions.get(action);
      const type = kindOf(action);
      let playable = supported.has(type);
      if (composites.has(type)) {
        path.add(action);
        const canRunStep = step => {
          const child = step.localName === 'ActionReference' ? this.actions.get(nameOf(step)) : step;
          const optional = type === 'Sequence' && (step.hasAttribute('Condition') || child?.hasAttribute('Condition'));
          return optional || this.canPlayAutonomously(child, path);
        };
        const steps = this.model.steps(action);
        playable = type === 'Sequence' ? steps.every(canRunStep) : steps.some(canRunStep);
        path.delete(action);
      }
      this.autonomousActions.set(action, playable);
      return playable;
    }

    chooseBehavior(p) {
      const previous = this.behaviors.get(p.behavior);
      const lists = previous
        ? Array.from(previous.children).filter((el) => el.localName === 'NextBehaviorList')
        : [];
      const options =
        lists.length && lists.at(-1).getAttribute('Add') !== 'true' ? [] : [...this.behaviors.values()];
      if (previous)
        options.push(
          ...this.model.transitions(previous).filter((ref) => lists.some((list) => list.contains(ref))),
        );
      const pool = [];
      let total = 0;
      for (const node of options) {
        const weight = Number(node.getAttribute('Frequency'));
        if (!(weight > 0) || !Number.isFinite(weight)) continue;
        try {
          const eligible = this.eligible(p, node);
          if (!eligible) continue;
          total += weight;
          pool.push({ node, end: total, frame: eligible === true ? null : eligible });
        } catch (error) {
          this.warn(nameOf(node) + ': ' + error.message, p);
        }
      }
      if (pool.length) {
        const n = this.random() * total;
        const { node, frame } = pool.find((option) => n < option.end) || pool.at(-1);
        this.start(
          p,
          this.actions.get(node.getAttribute('Action') || nameOf(node)),
          node,
          nameOf(node),
          frame,
        );
        return;
      }
      const idle = !this.onBorder(p, 'Floor') && this.behaviors.has('Fall');
      if (idle) this.triggerBehavior(p, 'Fall');
      else {
        const action =
          this.actions.get('Stand') ||
          [...this.actions.values()].find((node) => this.model.animations(node).length);
        if (action) this.start(p, action, null, '');
      }
    }

    triggerAction(p, name) {
      const node = this.actions.get(name);
      if (!node) throw new Error('Unknown action “' + name + '”.');
      this.start(p, node, null, '');
    }

    triggerBehavior(p, name) {
      const behavior = this.behaviors.get(name);
      if (!behavior) throw new Error('Unknown behavior “' + name + '”.');
      const action = this.actions.get(behavior.getAttribute('Action') || name);
      if (!action) throw new Error('Missing action for “' + name + '”.');
      this.start(p, action, behavior, name);
    }

    start(p, node, override, behavior, prepared) {
      const kind = kindOf(node);
      if (!supported.has(kind)) throw new Error('This playground does not implement “' + kind + '”.');
      const frame = prepared || this.makeFrame(p, node, override, null);
      if (!prepared && !this.conditions(p, frame.gates, frame.values, frame.cache)) {
        throw new Error('The condition for “' + nameOf(node) + '” is not met.');
      }
      p.stack = [frame];
      p.placeOnWindow = false;
      p.behavior = behavior;
      p.action = nameOf(node);
    }

    makeFrame(p, node, override, parent) {
      const values = { ...parent?.values };
      // A parent's timeout and loop govern the parent, not each child.
      delete values.Duration;
      delete values.Loop;
      const gates = [node];
      if (override?.localName === 'ActionReference') gates.push(override);
      const frame = {
        node,
        type: kindOf(node),
        born: p.age,
        index: 0,
        cache: new Map(),
        gates,
        values,
        dynamic: [],
        playing: null,
        remaining: 0,
        poseIndex: 0,
      };
      for (const key of parameters) {
        const raw = override?.getAttribute(key) ?? node.getAttribute(key);
        if (!raw) continue;
        values[key] = this.value(p, raw, values, frame.cache);
        if (raw.startsWith('#{')) frame.dynamic.push([key, raw]);
      }
      if (composites.has(frame.type)) frame.steps = this.model.steps(node);
      return frame;
    }

    drag(p, x, y) {
      this.cursor(x, y);
      if (!p.dragging) {
        p.dragging = true;
        p.support = null;
        p.footX = this.pointer.x;
        p.footDx = 0;
        p.grip = { pose: p.pose, facing: p.lookRight, dx: p.x - this.pointer.x, dy: p.y - this.pointer.y };
        if (this.behaviors.has('Dragged')) {
          this.triggerBehavior(p, 'Dragged');
          this.advance(p);
        }
      }
      this.positionHeld(p);
    }

    positionHeld(p) {
      const pinched = p.stack.at(-1)?.type === 'Dragged';
      // Earlier single-sprite Studio packs reused their standing pose for dragging.
      const reused = p.grip.pose && p.pose && p.grip.pose.getAttribute('Image') === p.pose.getAttribute('Image') &&
        p.grip.pose.getAttribute('ImageRight') === p.pose.getAttribute('ImageRight') &&
        p.grip.pose.getAttribute('ImageAnchor') === p.pose.getAttribute('ImageAnchor');
      const usePinch = pinched && !reused;
      p.lookRight = usePinch ? false : p.grip.facing;
      p.x = this.pointer.x + (usePinch ? 0 : p.grip.dx);
      // The virtual anchor can be outside the work area while the grip is visible.
      p.y = this.pointer.y + (usePinch ? pinchOffsetY : p.grip.dy);
    }

    release(p, vx = 0, vy = 0, footY) {
      if (!p.dragging) return;
      p.dragging = false;
      p.x = clamp(p.x, 0, this.width);
      if (p.stack.at(-1)?.type === 'Dragged')
        p.y = Number.isFinite(footY) ? footY : this.pointer.y;
      p.y = clamp(p.y, this.top, this.height);
      p.grip = null;
      p.throwSpeed = { x: clamp(finite(vx, 0), -64, 64), y: clamp(finite(vy, 0), -64, 64) };
      Object.assign(this.pointer, { dx: p.throwSpeed.x, dy: p.throwSpeed.y });
      if (this.behaviors.has('Thrown')) this.triggerBehavior(p, 'Thrown');
      else if (this.behaviors.has('Fall')) this.triggerBehavior(p, 'Fall');
      else {
        p.stack = [];
        p.throwSpeed = null;
      }
      if (p.throwSpeed) p.placeOnWindow = Math.hypot(p.throwSpeed.x, p.throwSpeed.y) <= 3;
    }

    tick() {
      for (const p of [...this.pets]) {
        try {
          this.advance(p);
        } catch (error) {
          this.warn((p.action || 'Mascot') + ': ' + error.message, p);
          p.stack = [];
          p.behavior = '';
        }
        p.age++;
      }
      this.pointer.dx = this.pointer.dy = 0;
    }

    advance(p) {
      if (p.dragging && !this.behaviors.has('Dragged')) return;
      // Time limits on a sequence or select apply even during a long child.
      const expired = p.stack.findIndex((frame) => {
        for (const [key, source] of frame.dynamic)
          frame.values[key] = this.value(p, source, frame.values, frame.cache);
        return (
          (frame.values.Duration != null && p.age - frame.born >= frame.values.Duration) ||
          !this.conditions(p, frame.gates, frame.values, frame.cache)
        );
      });
      if (expired >= 0) p.stack.length = expired;
      for (let budget = 0; budget < 128; budget++) {
        if (!p.stack.length) this.chooseBehavior(p);
        const f = p.stack.at(-1);
        if (!f) return;
        if (f.finished) {
          p.stack.pop();
          continue;
        }
        if (!supported.has(f.type)) throw new Error('Unsupported action class or type “' + f.type + '”.');
        if (f.values.Duration != null && f.values.Duration <= 0) {
          p.stack.pop();
          continue;
        }
        if (composites.has(f.type)) {
          if (f.index === f.steps.length || f.chosen) {
            if (f.type === 'Sequence' && f.steps.length && truth(f.values.Loop)) f.index = 0;
            else {
              p.stack.pop();
              continue;
            }
          }
          const step = f.steps[f.index++];
          const ref = step.localName === 'ActionReference';
          const target = ref ? this.actions.get(nameOf(step)) : step;
          if (!target) throw new Error('Missing referenced action “' + nameOf(step) + '”.');
          if (p.stack.length >= 32 || p.stack.some((frame) => frame.node === target))
            throw new Error('Circular or deeply nested action sequence.');
          const child = this.makeFrame(p, target, ref ? step : null, f);
          if (!this.conditions(p, child.gates, child.values, child.cache)) continue;
          f.chosen = f.type === 'Select';
          p.stack.push(child);
          continue;
        }
        p.action = nameOf(f.node) || f.type;
        if (f.type === 'Look' || f.type === 'Offset') {
          if (f.type === 'Look')
            p.lookRight = f.values.LookRight == null ? !p.lookRight : truth(f.values.LookRight);
          else {
            p.x = clamp(p.x + finite(f.values.X, 0), 0, this.width);
            p.y = clamp(p.y + finite(f.values.Y, 0), this.top, this.height);
          }
          p.stack.pop();
          continue;
        }
        const border = f.node.getAttribute('BorderType');
        if (
          border &&
          !this.onBorder(p, border) &&
          this.behaviors.has('Fall') &&
          f.type !== 'Fall' &&
          !p.dragging
        ) {
          this.triggerBehavior(p, 'Fall');
          continue;
        }
        this.advanceLeaf(p, f);
        return;
      }
      throw new Error('Too many action steps without an animation tick.');
    }

    onBorder(p, border) {
      if (!windowSides[border]) return true;
      if ((border === 'Floor' && p.y === this.height) || (border === 'Ceiling' && p.y === this.top) ||
          (border === 'Wall' && (p.x === 0 || p.x === this.width))) return true;
      for (const w of this.windows) {
        const side = windowSides[border].find(side => w[side + 'Border'].isOn(p));
        if (side) {
          p.support = { window: w, side };
          return true;
        }
      }
      return false;
    }

    landing(p, dx, dy, placementTolerance) {
      if (dy <= 0) return null;
      let first = null;
      for (const w of this.windows) {
        if (w.top < this.top || w.top >= this.height || w.top < p.y - placementTolerance ||
            w.top > p.y + dy || (first && w.top >= first.y)) continue;
        const x = p.x + dx * Math.max(0, (w.top - p.y) / dy);
        if (x >= 0 && x <= this.width && w.topBorder.isOn({ x, y: w.top })) first = { window: w, x, y: w.top };
      }
      return first;
    }

    advanceLeaf(p, f) {
      const v = f.values;
      if (p.dragging && f.type === 'Dragged') {
        p.lookRight = false;
        p.footDx = (p.footDx + (this.pointer.x - p.footX) * 0.1) * 0.8;
        p.footX += p.footDx;
      }
      const targetX = v.TargetX == null ? null : clamp(finite(v.TargetX, p.x), 0, this.width);
      const targetY = v.TargetY == null ? null : clamp(finite(v.TargetY, p.y), this.top, this.height);
      if ((f.type === 'Move' || f.type === 'Jump') && targetX !== null && targetX !== p.x)
        p.lookRight = targetX > p.x;
      const variants = this.model.animations(f.node);
      const chosen = variants.find((node) => this.conditions(p, [node], v, f.cache));
      if (!chosen) {
        this.warn('No matching animation in “' + p.action + '”.', p);
        f.finished = true;
        return;
      }
      if (chosen !== f.playing) {
        f.playing = chosen;
        f.poses = this.model.poses(chosen);
        f.poseIndex = f.remaining = 0;
      }
      if (!f.remaining) {
        p.pose = f.poses[f.poseIndex];
        if (!p.pose) {
          f.finished = true;
          return;
        }
        p.frameRevision++;
        f.remaining = Math.max(1, finite(p.pose.getAttribute('Duration'), 1));
      }
      const [vx, vy] = (p.pose.getAttribute('Velocity') || '0,0').split(',').map(Number);
      let dx = finite(vx, 0) * (p.lookRight ? -1 : 1),
        dy = finite(vy, 0);
      if (f.type === 'Dragged') {
        f.finished = !p.dragging;
        dx = dy = 0;
      } else if (f.type === 'Fall') {
        const gentleStart = f.vx === undefined && p.placeOnWindow;
        if (f.vx === undefined) {
          f.vx = p.throwSpeed?.x ?? finite(v.InitialVX, 0);
          f.vy = p.throwSpeed?.y ?? finite(v.InitialVY, 0);
          p.throwSpeed = null;
        }
        f.vx *= 1 - clamp(finite(v.RegistanceX, 0.05), 0, 1);
        f.vy = f.vy * (1 - clamp(finite(v.RegistanceY, 0.1), 0, 1)) + finite(v.Gravity, 2);
        dx = f.vx;
        dy = f.vy;
        if (dx !== 0) p.lookRight = dx > 0;
        f.finished =
          (dy > 0 && p.y + dy >= this.height) ||
          (dx < 0 && p.x + dx <= 0) ||
          (dx > 0 && p.x + dx >= this.width);
        const hit = this.landing(p, dx, dy, gentleStart ? 6 : 0);
        if (hit) {
          p.x = hit.x;
          p.y = hit.y;
          p.support = { window: hit.window, side: 'top' };
          f.finished = true;
          const sit = p.placeOnWindow && (this.actions.get('SitDown') || this.actions.get('Sit'));
          p.placeOnWindow = false;
          if (sit) {
            const frame = this.makeFrame(p, sit, null, null);
            if (supported.has(frame.type) && this.conditions(p, frame.gates, frame.values, frame.cache))
              this.start(p, sit, null, this.behaviors.has(nameOf(sit)) ? nameOf(sit) : '', frame);
          }
          return;
        }
        if (f.finished) p.placeOnWindow = false;
      } else if (f.type === 'Jump') {
        const x = (targetX ?? p.x) - p.x,
          y = (targetY ?? this.top) - p.y;
        const distance = Math.hypot(x, y),
          speed = Math.max(1, finite(v.VelocityParam, 10));
        const fraction = distance ? Math.min(1, speed / distance) : 1;
        dx = x * fraction;
        dy = y * fraction;
        f.finished = fraction === 1;
      } else if (f.type === 'Move') {
        if (targetX !== null) dx = Math.sign(targetX - p.x) * Math.min(Math.abs(dx), Math.abs(targetX - p.x));
        if (targetY !== null) dy = Math.sign(targetY - p.y) * Math.min(Math.abs(dy), Math.abs(targetY - p.y));
        if (targetX !== null || targetY !== null)
          f.finished =
            (targetX === null || p.x + dx === targetX) && (targetY === null || p.y + dy === targetY);
        else if (v.Duration == null)
          f.finished =
            (dx < 0 && p.x + dx <= 0) ||
            (dx > 0 && p.x + dx >= this.width) ||
            (dy < 0 && p.y + dy <= this.top) ||
            (dy > 0 && p.y + dy >= this.height);
      }
      if (p.dragging && f.type === 'Dragged') this.positionHeld(p);
      else {
        p.x = clamp(p.x + dx, 0, this.width);
        p.y = clamp(p.y + dy, this.top, this.height);
      }
      if (--f.remaining === 0 && ++f.poseIndex >= f.poses.length) {
        f.poseIndex = 0;
        if (f.type === 'Breed') {
          if (this.pets.length < this.maxPets)
            this.spawn({
              x: p.x + finite(v.BornX, 0) * (p.lookRight ? -1 : 1),
              y: p.y + finite(v.BornY, 0),
              lookRight: p.lookRight,
              behavior: f.node.getAttribute('BornBehavior') || undefined,
            });
          f.finished = true;
        } else if (!truth(v.Loop) && (f.type === 'Animate' || (f.type === 'Stay' && v.Duration == null)))
          f.finished = true;
      }
    }
  }
  globalThis.ShimejiEngine = ShimejiEngine;
})();
