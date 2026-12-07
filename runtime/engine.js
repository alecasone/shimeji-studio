/* One tick advances the stage by Shimeji-ee's 40 ms. Coordinates describe the
   sprite's XML anchor, in unscaled scene pixels, with positive Y downward. */
(() => {
  'use strict';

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

  class ShimejiEngine {
    constructor(
      model,
      { width = 800, height = 450, topInset, random = Math.random, maxPets = 12, onWarning = () => {} } = {},
    ) {
      this.model = model;
      this.actions = new Map(model.actions().map((node) => [nameOf(node), node]));
      this.behaviors = new Map(model.behaviors().map((node) => [nameOf(node), node]));
      this.random = random;
      this.maxPets = Math.max(1, Math.floor(finite(maxPets, 12)));
      this.onWarning = onWarning;
      this.reported = new Set();
      this.pets = [];
      this.nextId = 1;
      this.pointer = { x: 0, y: 0, dx: 0, dy: 0 };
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
      // Desktop-window behaviors are ineligible inside a standalone stage.
      const inactive = { isOn: () => false };
      this.environment = {
        workArea: this.area,
        screen: { ...this.area, top: 0, height: this.height },
        cursor: this.pointer,
        floor: this.area.bottomBorder,
        ceiling: this.area.topBorder,
        activeIE: {
          visible: false,
          top: 0,
          left: 0,
          width: 0,
          height: 0,
          bottom: 0,
          right: 0,
          topBorder: inactive,
          bottomBorder: inactive,
          leftBorder: inactive,
          rightBorder: inactive,
        },
      };
      for (const p of this.pets) {
        p.x = p.x === oldWidth ? this.width : clamp(p.x, 0, this.width);
        p.y = p.y === oldFloor ? this.height : p.y === oldTop ? this.top : clamp(p.y, this.top, this.height);
      }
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
          environment: this.environment,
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
      if (action.hasAttribute('Condition')) {
        const frame = this.makeFrame(p, action, node, null);
        if (!this.conditions(p, frame.gates, frame.values, frame.cache)) return false;
        return frame;
      }
      return true;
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
      const idle = p.y < this.height && this.behaviors.get('Fall');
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
      if (!p.dragging) {
        p.dragging = true;
        p.footX = p.x;
        if (this.behaviors.has('Dragged')) this.triggerBehavior(p, 'Dragged');
      }
      this.cursor(x, y);
      p.x = clamp(this.pointer.x, 0, this.width);
      p.y = clamp(this.pointer.y, this.top, this.height);
    }

    release(p, vx = 0, vy = 0) {
      if (!p.dragging) return;
      p.dragging = false;
      p.throwSpeed = { x: clamp(finite(vx, 0), -64, 64), y: clamp(finite(vy, 0), -64, 64) };
      Object.assign(this.pointer, { dx: p.throwSpeed.x, dy: p.throwSpeed.y });
      if (this.behaviors.has('Thrown')) this.triggerBehavior(p, 'Thrown');
      else if (this.behaviors.has('Fall')) this.triggerBehavior(p, 'Fall');
      else {
        p.stack = [];
        p.throwSpeed = null;
      }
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
          p.behavior !== 'Fall' &&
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
      if (border === 'Floor') return p.y === this.height;
      if (border === 'Ceiling') return p.y === this.top;
      if (border === 'Wall') return p.x === 0 || p.x === this.width;
      return true;
    }

    advanceLeaf(p, f) {
      const v = f.values;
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
        p.footX += (p.x - p.footX) * 0.22;
        f.finished = !p.dragging;
        dx = dy = 0;
      } else if (f.type === 'Fall') {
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
      p.x = clamp(p.x + dx, 0, this.width);
      p.y = clamp(p.y + dy, this.top, this.height);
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
