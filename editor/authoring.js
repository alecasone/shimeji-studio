/* Compose native Shimeji-ee actions with the same XML mutations as the inspector. */
globalThis.ShimejiAuthoring = (() => {
  "use strict";

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, run, className = "button secondary small") {
    const control = el("button", className, label);
    control.type = "button";
    control.onclick = run;
    return control;
  }

  function field(parent, caption, control) {
    const label = el("label", "", caption);
    label.append(control);
    parent.append(label);
    return control;
  }

  function number(parent, caption, initial, min, step = "1") {
    const control = el("input");
    Object.assign(control, {type: "number", required: true, value: initial, min, max: "2147483647", step});
    return field(parent, caption, control);
  }

  function options(items, initial) {
    const control = el("select");
    for (const [value, title] of items) control.add(new Option(title, value));
    if (initial && items.some(([value]) => value === initial)) control.value = initial;
    return control;
  }

  function group(parent, className = "") {
    const box = el("fieldset", "au-group " + className);
    parent.append(box);
    return box;
  }

  function showGroup(group, visible) {
    group.hidden = group.disabled = !visible;
  }

  function spriteSequence(parent, pack, initial) {
    const sequence = initial ? [initial] : [];
    let selected = sequence.length - 1;
    const title = el("div", "au-section-title");
    title.append(el("h3", "", "Frame sequence"));
    const count = el("span", "au-count");
    count.setAttribute("aria-live", "polite");
    title.append(count);
    const strip = el("div", "au-strip");
    strip.setAttribute("aria-label", "Selected frames");
    const actions = el("div", "au-tools");
    const earlier = button("Earlier", () => move(-1));
    const later = button("Later", () => move(1));
    const remove = button("Remove frame", () => {
      sequence.splice(selected, 1);
      selected = Math.min(selected, sequence.length - 1);
      renderStrip();
    });
    actions.append(earlier, later, remove);
    parent.append(title, strip, actions);

    function move(delta) {
      const destination = selected + delta;
      if (destination < 0 || destination >= sequence.length) return;
      const [path] = sequence.splice(selected, 1);
      sequence.splice(destination, 0, path);
      selected = destination;
      renderStrip();
    }
    function tile(path, caption, callback) {
      const b = button("", callback, "au-tile");
      b.title = path;
      const image = el("img");
      image.src = pack.url(path);
      image.alt = "";
      image.loading = "lazy";
      b.append(image, el("span", "", caption));
      return b;
    }
    function renderStrip() {
      strip.replaceChildren();
      sequence.forEach((path, index) => {
        const b = tile(path, String(index + 1), () => {
          selected = index;
          renderStrip();
          strip.children[index].focus({preventScroll: true});
        });
        b.setAttribute("aria-label", "Frame " + (index + 1) + ", " + path);
        b.setAttribute("aria-pressed", String(index === selected));
        strip.append(b);
      });
      const active = strip.children[selected];
      if (active) {
        const bounds = strip.getBoundingClientRect(), tileBounds = active.getBoundingClientRect();
        if (tileBounds.left < bounds.left) strip.scrollLeft += tileBounds.left - bounds.left;
        if (tileBounds.right > bounds.right) strip.scrollLeft += tileBounds.right - bounds.right;
      }
      count.textContent = sequence.length + (sequence.length === 1 ? " frame" : " frames");
      if (!sequence.length) strip.append(el("span", "au-help", "Choose a sprite below to start the sequence."));
      earlier.disabled = selected < 1;
      later.disabled = selected < 0 || selected === sequence.length - 1;
      remove.disabled = selected < 0;
    }
    const library = el("details", "au-library");
    library.open = true;
    library.append(el("summary", "", "Append sprites"));
    const find = el("input");
    find.type = "search";
    find.placeholder = "Filter sprites…";
    find.setAttribute("aria-label", "Filter sprites to append");
    const grid = el("div", "au-grid");
    library.append(find, grid);
    parent.append(library);
    function renderLibrary() {
      const query = find.value.toLowerCase().trim();
      const fragment = document.createDocumentFragment();
      for (const path of pack.sprites) {
        if (!path.toLowerCase().includes(query)) continue;
        const b = tile(path, path.split("/").pop(), () => {
          sequence.push(path);
          selected = sequence.length - 1;
          renderStrip();
          // Appending should leave the library at the last chosen sprite for repeats.
          b.focus({preventScroll: true});
        });
        b.setAttribute("aria-label", "Append " + path);
        fragment.append(b);
      }
      if (!fragment.childElementCount) fragment.append(el("p", "au-help", "No matching sprites."));
      grid.replaceChildren(fragment);
    }
    find.oninput = renderLibrary;
    renderLibrary();
    renderStrip();
    return sequence;
  }

  function stepsForm(parent, choices, first, conditional) {
    const rows = [];
    const list = el("div", "au-steps");
    const add = button(conditional ? "Add choice" : "Add step", () => {
      const row = newRow(choices[0]?.[0] || "", conditional ? "#{false}" : "");
      // Keep the existing unconditional fallback last when extending a choice.
      const position = conditional ? rows.findIndex(item => !item.condition.value.trim()) : -1;
      rows.splice(position < 0 ? rows.length : position, 0, row);
      redraw();
      row.target.focus();
    });
    function newRow(name, condition) {
      const target = options(choices, name), check = el("input");
      check.value = condition;
      check.placeholder = "Always";
      return {target, condition: check};
    }
    function redraw() {
      list.replaceChildren();
      rows.forEach((row, index) => {
        const wrap = el("div", "au-step");
        const label = conditional ? "Choice " + (index + 1) : index === 0 ? "First action step" : "Action step " + (index + 1);
        field(wrap, label, row.target);
        if (conditional) field(wrap, "Run when", row.condition);
        if (rows.length > 1) {
          wrap.append(button("Remove", () => {
            rows.splice(index, 1);
            redraw();
          }, "button secondary small au-remove-step"));
        }
        list.append(wrap);
      });
    }
    rows.push(newRow(first, conditional ? "#{mascot.lookRight}" : ""));
    if (conditional) rows.push(newRow(choices.find(([value]) => value !== first)?.[0] || first, ""));
    parent.append(list, add);
    redraw();
    return rows;
  }

  function action({model, pack, action: selectedAction, pose, modal, mutate, selectAction, onCreated}) {
    const root = modal("New action", true);
    const form = el("form", "dialog-form au-form");
    const header = el("div", "au-columns");
    const name = el("input");
    name.required = true;
    name.placeholder = "e.g. Wave";
    const actions = model.actions();
    const targets = actions.map(node => [node.getAttribute("Name"), node.getAttribute("Name")]);
    const defaultName = selectedAction?.getAttribute("Name") || targets[0]?.[0];
    const kinds = [["new", "Sprite animation"], ["move", "Moving animation"], ["fall", "Jump or fall"]];
    if (actions.length) kinds.push(["sequence", "Sequence of actions"], ["select", "Conditional choice"], ["copy", "Copy an action"]);
    const kind = options(kinds);
    field(header, "Action name", name);
    field(header, "Starting sequence", kind);
    form.append(header);
    const sprites = group(form);
    const candidate = (pose?.getAttribute("Image") || "").replace(/^\/+/, "");
    const initial = pack.sprites.includes(candidate) ? candidate : pack.sprites[0];
    const sequence = spriteSequence(sprites, pack, initial);
    const frameLength = number(sprites, "Frame duration (ticks)", "4", "1");
    const motion = group(form);
    const velocity = el("div", "au-columns");
    motion.append(velocity);
    const vx = number(velocity, "X velocity (facing left)", "-2", "-2147483648");
    const vy = number(velocity, "Y velocity", "0", "-2147483648");
    const duration = number(motion, "Movement duration (ticks)", "40", "1");
    const physics = group(form);
    const ballistic = el("div", "au-columns");
    physics.append(ballistic);
    const ix = number(ballistic, "Initial X velocity", "3", "-2147483648", "any");
    const iy = number(ballistic, "Initial Y velocity", "-12", "-2147483648", "any");
    const gravity = number(physics, "Gravity", "2", "0.001", "any");
    physics.append(el("p", "au-help", "Use a negative initial Y velocity to jump. A value of zero starts a drop."));
    const chain = group(form);
    const stepRows = stepsForm(chain, targets, defaultName, false);
    const conditional = group(form);
    const choiceRows = stepsForm(conditional, targets, defaultName, true);
    const copy = group(form);
    const template = field(copy, "Action to copy", options(targets, defaultName));
    const link = el("label", "form-check"), enabled = el("input");
    enabled.type = "checkbox";
    link.append(enabled, "Create a matching behavior");
    const frequency = group(form);
    const weight = number(frequency, "Frequency weight", "100", "0");
    form.insertBefore(link, frequency);
    const error = el("p", "au-error");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const submit = el("button", "button primary", "Create action");
    submit.type = "submit";
    form.append(error, submit);
    root.append(form);
    function refresh() {
      const type = kind.value;
      showGroup(sprites, ["new", "move", "fall"].includes(type));
      showGroup(motion, type === "move");
      showGroup(physics, type === "fall");
      showGroup(chain, type === "sequence");
      showGroup(conditional, type === "select");
      showGroup(copy, type === "copy");
      showGroup(frequency, enabled.checked);
      error.hidden = true;
    }
    function message(text) {
      error.textContent = text;
      error.hidden = false;
      error.scrollIntoView({block: "nearest"});
    }
    function createFrames() {
      const node = model.addAction(name.value, sequence[0]);
      const animation = model.animations(node)[0];
      const type = kind.value;
      if (type === "move") {
        model.set(node, "Type", "Move");
        model.set(node, "Duration", duration.valueAsNumber);
        // Move stops at its target or when Duration elapses. Omit targets for
        // axes with zero velocity so a stationary axis cannot block completion.
        if (Number(vx.value)) {
          const facing = Number(vx.value) < 0 ? ["right", "left"] : ["left", "right"];
          model.set(node, "TargetX", "${mascot.lookRight ? mascot.environment.workArea." + facing[0] + " : mascot.environment.workArea." + facing[1] + "}");
        }
        if (Number(vy.value)) {
          model.set(node, "TargetY", "${mascot.environment.workArea." + (Number(vy.value) < 0 ? "top}" : "bottom}"));
          model.set(node, "BorderType", "");
        }
      }
      if (type === "fall") {
        model.set(node, "Class", "com.group_finity.mascot.action.Fall");
        model.set(node, "Type", "Embedded");
        model.set(node, "BorderType", "");
        model.set(node, "InitialVX", ix.value);
        model.set(node, "InitialVY", iy.value);
        model.set(node, "Gravity", gravity.value);
        model.set(node, "RegistanceX", "0.05");
        model.set(node, "RegistanceY", "0.1");
      }
      sequence.forEach((path, index) => {
        const frame = index === 0 ? model.poses(animation)[0] : model.addPose(animation, path);
        model.set(frame, "Velocity", type === "move" ? vx.valueAsNumber + "," + vy.valueAsNumber : "0,0");
        model.set(frame, "Duration", frameLength.valueAsNumber);
      });
      return node;
    }
    function create() {
      if (kind.value === "copy") {
        return model.addAction(name.value, null, actions[template.selectedIndex]);
      }
      if (["sequence", "select"].includes(kind.value)) {
        const rows = kind.value === "sequence" ? stepRows : choiceRows;
        const node = model.addSequence(name.value, rows[0].target.value);
        if (kind.value === "select") model.set(node, "Type", "Select");
        rows.forEach(({target, condition}, index) => {
          const step = index ? model.addStep(node, target.value) : model.steps(node)[0];
          if (condition.value.trim()) model.set(step, "Condition", condition.value.trim());
        });
        return node;
      }
      return createFrames();
    }
    form.onsubmit = event => {
      event.preventDefault();
      const clean = name.value.trim();
      if (!clean) return message("Enter an action name.");
      if (actions.some(item => item.getAttribute("Name") === clean)) return message("An action already uses this name.");
      if (enabled.checked && model.behaviors().some(item => item.getAttribute("Name") === clean)) return message("A behavior already uses this name.");
      if (!sprites.hidden && !sequence.length) return message("Append at least one sprite to the frame sequence.");
      if (kind.value === "move" && !Number(vx.value) && !Number(vy.value)) return message("Enter a nonzero X or Y velocity.");
      let created, detail;
      const ok = mutate("Create action", () => {
        try {
          created = create();
          if (enabled.checked) model.addBehavior(clean, weight.valueAsNumber);
          selectAction(created);
        } catch (cause) {
          detail = cause.message;
          throw cause;
        }
      });
      if (ok) onCreated(created);
      else message(detail || "The action could not be created.");
    };
    enabled.onchange = kind.onchange = refresh;
    refresh();
    name.focus();
  }

  return {action};
})();
