/* Shimeji-ee XML editing. Keep the source DOM so extension attributes, anonymous
   actions, condition groups, comments and unedited lists survive a round trip. */
(function () {
  'use strict';

  const requiredNames = new Set(['ChaseMouse', 'Fall', 'Dragged', 'Thrown']);
  const compositeTypes = new Set(['Sequence', 'Select']);
  const actionTypes = new Set(['Move', 'Stay', 'Animate', 'Sequence', 'Select', 'Embedded']);
  const nextLists = ['NextBehaviorList', 'NextBehavior'];
  const nameOf = node => node.getAttribute('Name');
  const targetOf = node => node.getAttribute('Action') || nameOf(node);
  const serializer = new XMLSerializer();

  function children(parent, ...tags) {
    if (!parent) return [];
    return Array.from(parent.children).filter(el => el.namespaceURI === parent.namespaceURI && tags.includes(el.localName));
  }

  function descendants(parent, tag) {
    return Array.from(parent.getElementsByTagNameNS(parent.namespaceURI, tag));
  }

  function readXml(text, listTag, file) {
    if (typeof text !== 'string' || !text.trim()) throw new Error(`Missing ${file}.`);
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const root = doc.documentElement;
    const parserError = Array.from(doc.getElementsByTagNameNS('*', 'parsererror')).find(node =>
      node === root || node.namespaceURI === 'http://www.w3.org/1999/xhtml' || node.namespaceURI?.includes('parsererror'));
    if (parserError) {
      throw new Error(`${file} contains invalid XML. ${parserError.textContent.trim().slice(0, 180)}`);
    }
    if (root.localName !== 'Mascot' || !children(root, listTag).length) {
      throw new Error(`${file} must contain a Mascot element with a ${listTag}.`);
    }
    const declaration = text.match(/^\uFEFF?(<\?xml\s[^?]*\?>)/i)?.[1];
    const utf8Text = declaration && !/encoding\s*=\s*(["'])utf-?8\1/i.test(declaration)
      ? text.replace(declaration, declaration.replace(/encoding\s*=\s*(["'])[^"']+\1/i, 'encoding="UTF-8"'))
      : text;
    const original = serializer.serializeToString(doc);
    return {
      root,
      serialize() {
        const xml = serializer.serializeToString(doc);
        if (xml === original) return utf8Text;
        const newline = text.includes('\r\n') ? '\r\n' : '\n';
        const header = utf8Text.match(/^\uFEFF?(<\?xml\s[^?]*\?>)/i)?.[1];
        const body = xml.replace(/^<\?xml\s[^?]*\?>\s*/i, '');
        return (header ? header + newline : '') + body.replace(/\r?\n/g, newline) + (text.endsWith('\n') ? newline : '');
      }
    };
  }

  function create(parent, tag, attributes = {}) {
    const name = parent.prefix ? parent.prefix + ':' + tag : tag;
    const result = parent.ownerDocument.createElementNS(parent.namespaceURI, name);
    for (const [key, value] of Object.entries(attributes)) result.setAttribute(key, value);
    return result;
  }

  function indentBefore(node) {
    const previous = node?.previousSibling;
    return previous?.nodeType === 3 && /^\s*\n[\t ]*$/.test(previous.data) ? previous.data : null;
  }

  function insert(parent, node, after = null) {
    const doc = parent.ownerDocument;
    const sample = after || parent.firstElementChild;
    let indent = indentBefore(sample);
    if (!indent) indent = (indentBefore(parent) || '\n') + '\t';
    const trailing = parent.lastChild;
    const end = trailing?.nodeType === 3 && /^\s*$/.test(trailing.data) ? trailing : null;
    const before = after ? after.nextSibling : end;
    parent.insertBefore(doc.createTextNode(indent), before);
    parent.insertBefore(node, before);
    if (!before && !after) {
      parent.append(doc.createTextNode(indentBefore(parent) || '\n'));
    }
    return node;
  }

  function unlink(node) {
    if (indentBefore(node)) node.previousSibling.remove();
    node.remove();
  }

  function normalizedNumber(value, minimum, label) {
    const raw = String(value).trim();
    const number = Number(raw);
    if (!/^[+-]?\d+$/.test(raw) || number < minimum || number > 2147483647) {
      throw new Error(`${label} must be a whole number between ${minimum} and 2147483647.`);
    }
    return String(number);
  }

  function normalizedPair(value, label) {
    const pair = String(value).split(',');
    if (pair.length !== 2) throw new Error(`Enter two whole numbers separated by a comma for ${label}.`);
    return pair.map(part => normalizedNumber(part, -2147483648, label)).join(',');
  }

  function normalizedImage(path) {
    const relative = String(path ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!relative || relative.split('/').some(part => !part || part === '.' || part === '..') || /^[A-Za-z]:/.test(relative)) {
      throw new Error('Choose a sprite from the pack.');
    }
    return '/' + relative;
  }

  function uniqueName(name, list, except = null) {
    const result = String(name ?? '').trim();
    if (!result) throw new Error('Enter a name.');
    if (list.some(node => node !== except && nameOf(node) === result)) throw new Error(`“${result}” already exists. Choose another name.`);
    return result;
  }

  function copyName(node, siblings) {
    const names = new Set(siblings.map(nameOf));
    const base = nameOf(node) + 'Copy';
    let name = base;
    for (let i = 2; names.has(name); i++) name = base + i;
    return name;
  }

  function ownerAction(node) {
    let action = node;
    while (action && !(action.localName === 'Action' && action.parentElement?.localName === 'ActionList')) action = action.parentElement;
    return action;
  }

  // The desktop parser only recognizes NextBehaviorList. Some supplied packs
  // spell it NextBehavior. Migrate a legacy list only when the user edits it.
  function activeTransitionList(node) {
    let list = node;
    while (list && !nextLists.includes(list.localName)) list = list.parentElement;
    if (list?.localName !== 'NextBehavior') return node;
    const replacement = create(list.parentElement, 'NextBehaviorList');
    for (const attr of list.attributes) replacement.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    while (list.firstChild) replacement.append(list.firstChild);
    list.replaceWith(replacement);
    return node === list ? replacement : node;
  }

  class Pack {
    constructor(actionsXml, behaviorsXml) {
      this.actionFile = readXml(actionsXml, 'ActionList', 'actions.xml');
      this.behaviorFile = readXml(behaviorsXml, 'BehaviorList', 'behaviors.xml');
    }

    actions() { return children(this.actionFile.root, 'ActionList').flatMap(list => children(list, 'Action')); }
    behaviors() { return children(this.behaviorFile.root, 'BehaviorList').flatMap(list => descendants(list, 'Behavior')); }
    animations(action) { return children(action, 'Animation'); }
    poses(animation) { return children(animation, 'Pose'); }
    steps(action) { return children(action, 'ActionReference', 'Action'); }
    transitions(behavior) { return children(behavior, ...nextLists).flatMap(list => descendants(list, 'BehaviorReference')); }
    allTransitions() { return this.behaviors().flatMap(behavior => this.transitions(behavior)); }

    serialize() {
      return { actionsXml: this.actionFile.serialize(), behaviorsXml: this.behaviorFile.serialize() };
    }

    requireTarget(name, list, label) {
      const found = list.find(node => nameOf(node) === name);
      if (!found) throw new Error(`Choose an existing ${label}.`);
      return found;
    }

    checkStepTarget(parent, name) {
      const actions = new Map(this.actions().map(node => [nameOf(node), node]));
      const destination = actions.get(name);
      if (!destination) throw new Error('Choose an existing action.');
      const source = ownerAction(parent);
      const pending = [destination];
      const visited = new Set();
      while (pending.length) {
        const current = pending.pop();
        if (!current || visited.has(current)) continue;
        if (current === source) throw new Error('This step would create a circular action reference.');
        visited.add(current);
        for (const reference of descendants(current, 'ActionReference')) pending.push(actions.get(nameOf(reference)));
      }
    }

    checkRequired(node) {
      if (requiredNames.has(nameOf(node))) throw new Error(`Shimeji-ee requires the ${nameOf(node)} ${node.localName.toLowerCase()}.`);
    }

    renameAction(action, requested) {
      const old = nameOf(action);
      const name = uniqueName(requested, this.actions(), action);
      if (name === old) return;
      this.checkRequired(action);
      const behaviors = this.behaviors();
      const linked = behaviors.filter(node => nameOf(node) === old && !node.hasAttribute('Action'));
      for (const behavior of linked) uniqueName(name, behaviors, behavior);
      const refs = this.allTransitions();
      for (const node of [...behaviors, ...refs]) {
        if (node.getAttribute('Action') === old) node.setAttribute('Action', name);
        else if (refs.includes(node) && targetOf(node) === old && !linked.length) node.setAttribute('Action', name);
      }
      for (const ref of descendants(this.actionFile.root, 'ActionReference')) {
        if (nameOf(ref) === old) ref.setAttribute('Name', name);
      }
      action.setAttribute('Name', name);
      for (const behavior of linked) {
        behavior.setAttribute('Name', name);
        this.retargetBehaviorName(old, name);
      }
    }

    retargetBehaviorName(old, name) {
      for (const ref of this.allTransitions()) {
        if (nameOf(ref) === old) ref.setAttribute('Name', name);
      }
      for (const el of this.actionFile.root.getElementsByTagName('*')) {
        if (el.namespaceURI === this.actionFile.root.namespaceURI && el.getAttribute('BornBehavior') === old) el.setAttribute('BornBehavior', name);
      }
    }

    set(node, attribute, value) {
      let text = value == null ? '' : String(value).trim();
      const tag = node.localName;
      if (text === (node.getAttribute(attribute) ?? '')) return node;
      if (attribute === 'Name' && this.actions().includes(node)) {
        this.renameAction(node, text);
        return node;
      }
      if (attribute === 'Name' && tag === 'Behavior') {
        text = uniqueName(text, this.behaviors(), node);
        this.checkRequired(node);
        const old = nameOf(node);
        if (!node.hasAttribute('Action')) node.setAttribute('Action', old);
        for (const ref of this.allTransitions()) {
          if (nameOf(ref) === old && !ref.hasAttribute('Action')) ref.setAttribute('Action', old);
        }
        this.retargetBehaviorName(old, text);
      }
      if (attribute === 'Name' && tag === 'ActionReference') this.checkStepTarget(node.parentElement, text);
      if (attribute === 'Name' && tag === 'BehaviorReference') {
        const target = this.requireTarget(text, this.behaviors(), 'behavior');
        node = activeTransitionList(node);
        if (target.hasAttribute('Action')) node.setAttribute('Action', targetOf(target));
        else node.removeAttribute('Action');
      }
      if (attribute === 'Action' && (tag === 'Behavior' || tag === 'BehaviorReference')) {
        this.requireTarget(text || nameOf(node), this.actions(), 'action');
        if (tag === 'Behavior') {
          const oldTarget = targetOf(node);
          // A BehaviorReference gets its own BehaviorBuilder in Shimeji-ee.
          // Carry matching targets forward while preserving per-transition overrides.
          for (const ref of this.allTransitions()) {
            if (nameOf(ref) === nameOf(node) && targetOf(ref) === oldTarget) {
              if (text && text !== nameOf(node)) ref.setAttribute('Action', text);
              else ref.removeAttribute('Action');
            }
          }
        }
      }
      if (attribute === 'Frequency' && (tag === 'Behavior' || tag === 'BehaviorReference')) text = normalizedNumber(text, 0, 'Frequency');
      if (tag === 'Pose') {
        if (attribute === 'Duration') text = normalizedNumber(text, 1, 'Duration');
        if (attribute === 'ImageAnchor' || attribute === 'Velocity') text = normalizedPair(text, attribute);
        if (attribute === 'Image' || (attribute === 'ImageRight' && text)) text = normalizedImage(text);
      }
      if (tag === 'Action' && attribute === 'Type') {
        if (!actionTypes.has(text)) throw new Error('Choose a supported action type.');
        if (compositeTypes.has(text) && this.animations(node).length) throw new Error('Choose a sequence or select action to edit steps.');
        if (!compositeTypes.has(text) && this.steps(node).length) throw new Error('This action contains steps. Choose Sequence or Select.');
        if (text === 'Embedded' && !node.getAttribute('Class')) throw new Error('An embedded action needs a Java class.');
      }
      if (tag === 'Action' && attribute === 'Class' && node.getAttribute('Type') === 'Embedded' && !text) throw new Error('An embedded action needs a Java class.');
      node = activeTransitionList(node);
      const oldAttr = node.getAttributeNode(attribute);
      if (oldAttr?.namespaceURI) {
        if (text) node.setAttributeNS(oldAttr.namespaceURI, attribute, text);
        else node.removeAttributeNS(oldAttr.namespaceURI, oldAttr.localName);
      } else if (text) node.setAttribute(attribute, text);
      else node.removeAttribute(attribute);
      return node;
    }

    addPose(animation, image, afterPose = null) {
      const path = normalizedImage(image);
      const existing = this.poses(animation);
      if (afterPose && !existing.includes(afterPose)) throw new Error('Choose a frame in this animation.');
      const previous = afterPose || existing.at(-1);
      const matching = descendants(this.actionFile.root, 'Pose').find(p => p.getAttribute('Image') === path);
      const pose = create(animation, 'Pose', {
        Image: path,
        ImageAnchor: matching?.getAttribute('ImageAnchor') || previous?.getAttribute('ImageAnchor') || '0,0',
        Velocity: previous?.getAttribute('Velocity') || '0,0',
        Duration: previous?.getAttribute('Duration') || '4'
      });
      return insert(animation, pose, afterPose);
    }

    addAnimation(action, image) {
      if (compositeTypes.has(action.getAttribute('Type'))) throw new Error('Sequence and Select actions use steps.');
      const animation = create(action, 'Animation');
      this.addPose(animation, image);
      return insert(action, animation);
    }

    addAction(name, image, template = null) {
      const clean = uniqueName(name, this.actions());
      const list = template?.parentElement?.localName === 'ActionList' ? template.parentElement : children(this.actionFile.root, 'ActionList')[0];
      const action = template ? template.cloneNode(true) : create(list, 'Action', { Type: 'Animate', BorderType: 'Floor' });
      action.setAttribute('Name', clean);
      if (!template) this.addAnimation(action, image);
      return insert(list, action, template?.parentElement === list ? template : null);
    }

    addBehavior(actionName, frequency = 0) {
      this.requireTarget(actionName, this.actions(), 'action');
      const name = uniqueName(actionName, this.behaviors());
      const list = children(this.behaviorFile.root, 'BehaviorList')[0];
      return insert(list, create(list, 'Behavior', { Name: name, Frequency: normalizedNumber(frequency, 0, 'Frequency') }));
    }

    addSequence(name, firstStep) {
      const clean = uniqueName(name, this.actions());
      this.requireTarget(firstStep, this.actions(), 'action');
      const list = children(this.actionFile.root, 'ActionList')[0];
      const sequence = create(list, 'Action', { Name: clean, Type: 'Sequence', Loop: 'false' });
      insert(sequence, create(sequence, 'ActionReference', { Name: firstStep }));
      return insert(list, sequence);
    }

    addStep(action, actionName) {
      if (!compositeTypes.has(action.getAttribute('Type'))) throw new Error('Choose a Sequence or Select action to add a step.');
      this.checkStepTarget(action, actionName);
      return insert(action, create(action, 'ActionReference', { Name: actionName }));
    }

    addTransition(behavior, behaviorName, frequency = 1) {
      const target = this.requireTarget(behaviorName, this.behaviors(), 'behavior');
      const attrs = { Name: behaviorName, Frequency: normalizedNumber(frequency, 0, 'Frequency') };
      if (target.hasAttribute('Action')) attrs.Action = targetOf(target);
      const previous = children(behavior, ...nextLists)[0];
      const list = previous ? activeTransitionList(previous) : insert(behavior, create(behavior, 'NextBehaviorList', { Add: 'true' }));
      return insert(list, create(list, 'BehaviorReference', attrs));
    }

    duplicate(node) {
      if (this.actions().includes(node)) return this.addAction(copyName(node, this.actions()), null, node);
      node = activeTransitionList(node);
      const clone = node.cloneNode(true);
      if (node.localName === 'Behavior') {
        clone.setAttribute('Name', copyName(node, this.behaviors()));
        clone.setAttribute('Action', targetOf(node));
      }
      return insert(node.parentElement, clone, node);
    }

    move(node, offset) {
      const parent = node.parentElement;
      if (!parent || !Number.isInteger(offset) || !offset) return node;
      const peers = (parent.localName === 'Action' && ['Action', 'ActionReference'].includes(node.localName))
        ? this.steps(parent) : children(parent, node.localName);
      const at = peers.indexOf(node);
      const target = peers[at + offset];
      if (at < 0 || !target) return node;
      activeTransitionList(node);
      if (indentBefore(node)) node.previousSibling.remove();
      const owner = target.parentElement;
      if (offset > 0) insert(owner, node, target);
      else {
        const whitespace = indentBefore(target);
        owner.insertBefore(node, target);
        if (whitespace) owner.insertBefore(owner.ownerDocument.createTextNode(whitespace), target);
      }
      return node;
    }

    remove(node) {
      let parent = node.parentElement;
      const tag = node.localName;
      if (!parent) throw new Error('Choose an item to remove.');
      if (this.actions().includes(node)) {
        this.checkRequired(node);
        const name = nameOf(node);
        const ref = descendants(this.actionFile.root, 'ActionReference').find(el => nameOf(el) === name && !node.contains(el));
        if (ref) throw new Error(`“${nameOf(ownerAction(ref))}” uses this action. Change its reference first.`);
        if ([...this.behaviors(), ...this.allTransitions()].some(el => targetOf(el) === name)) throw new Error('A behavior uses this action. Change or remove that behavior first.');
      }
      if (tag === 'Behavior') {
        this.checkRequired(node);
        const name = nameOf(node);
        if (this.allTransitions().some(ref => nameOf(ref) === name && !node.contains(ref))) throw new Error('Another behavior uses this transition. Remove the reference first.');
        if (Array.from(this.actionFile.root.getElementsByTagName('*')).some(el => el.getAttribute('BornBehavior') === name)) throw new Error('A birth action uses this behavior. Change BornBehavior first.');
      }
      if (tag === 'Pose' && this.poses(parent).length === 1) throw new Error('An animation needs at least one frame.');
      if (tag === 'Animation' && this.animations(parent).length === 1 && ['Move', 'Stay', 'Animate'].includes(parent.getAttribute('Type'))) throw new Error('This action needs at least one animation.');
      if (parent.localName === 'Action' && ['Action', 'ActionReference'].includes(tag) && this.steps(parent).length === 1) throw new Error('This action needs at least one step.');
      activeTransitionList(node);
      parent = node.parentElement;
      let list = parent;
      if (tag === 'BehaviorReference') {
        while (list && !nextLists.includes(list.localName)) list = list.parentElement;
      }
      unlink(node);
      // Keep comments and extension elements even when the last reference goes.
      if (tag === 'BehaviorReference') {
        while (parent && (nextLists.includes(parent.localName) || parent.localName === 'Condition') &&
               Array.from(parent.childNodes).every(child => child.nodeType === 3 && !child.textContent.trim())) {
          const grandparent = parent.parentElement;
          unlink(parent);
          parent = grandparent;
        }
        if (list?.parentElement && !descendants(list, 'BehaviorReference').length) list.setAttribute('Add', 'true');
      }
    }

    diagnostics(spritePaths) {
      const issues = new Set();
      const actions = this.actions();
      const behaviors = this.behaviors();
      const actionNames = new Set(actions.map(nameOf));
      const behaviorNames = new Set(behaviors.map(nameOf));
      const sprites = spritePaths ? new Set(Array.from(spritePaths, path => String(path).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase())) : null;
      for (const [label, nodes] of [['action', actions], ['behavior', behaviors]]) {
        const seen = new Set();
        for (const node of nodes) {
          const name = nameOf(node);
          if (!name) issues.add(`A ${label} is missing its name.`);
          if (seen.has(name)) issues.add(`Duplicate ${label} name “${name}”.`);
          seen.add(name);
        }
        for (const name of requiredNames) {
          if (!seen.has(name)) issues.add(`Missing required ${label} “${name}”.`);
        }
      }
      for (const ref of descendants(this.actionFile.root, 'ActionReference')) {
        if (!actionNames.has(nameOf(ref))) issues.add(`Missing action “${nameOf(ref)}” in a step.`);
      }
      for (const node of [...behaviors, ...this.allTransitions()]) {
        if (!actionNames.has(targetOf(node))) issues.add(`“${nameOf(node)}” uses missing action “${targetOf(node)}”.`);
        if (node.localName === 'BehaviorReference' && !behaviorNames.has(nameOf(node))) issues.add(`Missing transition behavior “${nameOf(node)}”.`);
        try { normalizedNumber(node.getAttribute('Frequency'), 0, 'Frequency'); }
        catch { issues.add(`Invalid frequency on “${nameOf(node)}”.`); }
      }
      for (const pose of descendants(this.actionFile.root, 'Pose')) {
        const image = pose.getAttribute('Image');
        if (!image) issues.add('A frame is missing its sprite.');
        for (const attr of ['Image', 'ImageRight']) {
          const path = pose.getAttribute(attr);
          if (sprites && path && !sprites.has(path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase())) issues.add(`Missing sprite “${path}”.`);
        }
        try {
          normalizedNumber(pose.getAttribute('Duration'), 1, 'Duration');
          normalizedPair(pose.getAttribute('Velocity'), 'Velocity');
          normalizedPair(pose.getAttribute('ImageAnchor'), 'ImageAnchor');
        } catch (error) { issues.add(`${image || 'Frame'}: ${error.message}`); }
      }
      return [...issues];
    }
  }

  globalThis.ShimejiModel = Object.freeze({ parse: (actionsXml, behaviorsXml) => new Pack(actionsXml, behaviorsXml), tickMs: 40 });
})();
