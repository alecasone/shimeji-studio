/* Editors operate on the model's live XML elements. All changes go through the
   host's transaction callback so they also take part in history and saving. */
window.ShimejiInspectors = (() => {
  "use strict";

  const openSections = new WeakMap();
  const behaviorViews = new WeakMap();
  const attr = (node, key) => node.getAttribute(key) || "";

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, onClick, className = "") {
    const node = element("button", "si-button " + className, label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  function panel(host, name) {
    const root = element("div", "si " + name);
    host.replaceChildren(root);
    return root;
  }

  function section(parent, label) {
    const group = element("section", "si-section");
    if (label) group.append(element("h3", "si-heading", label));
    parent.append(group);
    return group;
  }

  function disclosure(parent, owner, label, initiallyOpen = false, key = label) {
    let state = openSections.get(owner);
    if (!state) openSections.set(owner, state = new Map());
    const details = element("details", "si-details");
    details.open = state.has(key) ? state.get(key) : initiallyOpen;
    details.append(element("summary", "", label));
    const content = element("div", "si-details-body");
    details.append(content);
    details.addEventListener("toggle", () => state.set(key, details.open));
    parent.append(details);
    return content;
  }

  function input(value, options = {}) {
    const control = element(options.multiline ? "textarea" : "input", "si-input");
    if (!options.multiline) control.type = options.number ? "number" : "text";
    if (options.number) {
      control.step = options.step || "1";
      if (options.min !== undefined) control.min = options.min;
      if (options.max !== undefined) control.max = options.max;
    }
    control.value = value;
    if (options.placeholder) control.placeholder = options.placeholder;
    if (options.required) control.required = true;
    control.spellcheck = false;
    return control;
  }

  function field(parent, label, control, suffix) {
    const wrapper = element("label", "si-field");
    wrapper.append(element("span", "si-label", label));
    if (suffix) {
      const wrap = element("span", "si-with-unit");
      wrap.append(control, element("span", "si-unit", suffix));
      wrapper.append(wrap);
    } else {
      wrapper.append(control);
    }
    parent.append(wrapper);
    return control;
  }

  function commitOnChange(control, onChange) {
    control.addEventListener("input", () => control.setCustomValidity(""));
    control.addEventListener("change", () => {
      if (!control.reportValidity()) return;
      try {
        onChange(control.value);
      } catch (err) {
        control.setCustomValidity(err.message);
        control.reportValidity();
      }
    });
    if (control.tagName === "INPUT" && control.type !== "checkbox") {
      control.addEventListener("keydown", event => {
        if (event.key === "Enter") {
          event.preventDefault();
          control.blur();
        }
      });
    }
  }

  function edit(ctx, node, key, value) {
    const rename = key === "Name" && ctx.model.actions().includes(node);
    let updated;
    ctx.mutate(rename ? "Rename action" : "Edit " + key, () => {
      updated = ctx.model.set(node, key, value);
    }, rename ? undefined : {node, key});
    return updated;
  }

  function attribute(parent, ctx, node, key, label, options = {}) {
    const value = attr(node, key);
    const control = input(value, options);
    field(parent, label, control, options.suffix);
    commitOnChange(control, next => {
      const updated = edit(ctx, node, key, next.trim());
      if (updated) control.value = attr(updated, key);
    });
    return control;
  }

  function select(values, value, allowEmpty = false, emptyLabel = "Default") {
    const control = element("select", "si-input");
    if (allowEmpty) control.add(new Option(emptyLabel, ""));
    const choices = [...new Set(values)];
    if (value && !choices.includes(value)) choices.unshift(value);
    for (const choice of choices) control.add(new Option(choice, choice));
    control.value = value;
    return control;
  }

  function choice(parent, ctx, node, key, label, values, allowEmpty, emptyLabel) {
    const value = attr(node, key);
    const control = select(values, value, allowEmpty, emptyLabel);
    field(parent, label, control);
    commitOnChange(control, next => edit(ctx, node, key, next));
    return control;
  }

  function pair(parent, ctx, node, key, label) {
    const values = (attr(node, key) || "0,0").split(",");
    const box = element("fieldset", "si-pair");
    box.append(element("legend", "si-label", label));
    const row = element("div", "si-pair-inputs");
    ["X", "Y"].forEach((axis, i) => {
      const part = element("label", "si-axis");
      part.append(element("span", "", axis));
      const control = input((values[i] || "0").trim(), { number: true, required: true });
      control.setAttribute("aria-label", label + " " + axis);
      part.append(control);
      row.append(part);
      commitOnChange(control, value => {
        const current = (attr(node, key) || "0,0").split(",");
        current[i] = value;
        const updated = edit(ctx, node, key, current.join(","));
        if (updated) control.value = attr(updated, key).split(",")[i];
      });
    });
    box.append(row);
    parent.append(box);
  }

  function otherAttributes(parent, ctx, node, excluded) {
    for (const {name} of node.attributes) {
      if (!excluded.includes(name) && !name.startsWith("xmlns")) {
        attribute(parent, ctx, node, name, name);
      }
    }
  }

  function frame(host, ctx) {
    const root = panel(host, "si-frame");
    const { pose, animation, model, pack } = ctx;
    if (!pose) {
      root.append(element("p", "si-empty", "Select a frame to edit its properties."));
      return;
    }
    const group = section(root);
    const identity = element("div", "si-identity");
    const thumb = element("span", "si-thumb");
    const meta = element("div", "si-identity-meta");
    const index = model.poses(animation).indexOf(pose) + 1;
    meta.append(element("span", "si-kicker", "Frame " + String(index).padStart(2, "0")));
    const filename = element("strong", "si-filename");
    function refreshSprite() {
      const path = attr(pose, "Image");
      filename.textContent = path.split(/[\\/]/).pop() || "Choose a sprite";
      filename.title = path;
      const url = pack?.url(path);
      thumb.replaceChildren();
      if (url) {
        const sprite = element("img");
        sprite.src = url;
        sprite.alt = "";
        thumb.append(sprite);
      }
    }
    refreshSprite();
    meta.append(filename);
    identity.append(thumb, meta);
    if (ctx.pickSprite) {
      const change = button("Change", () => ctx.pickSprite(attr(pose, "Image"), path => {
        if (path && edit(ctx, pose, "Image", path.startsWith("/") ? path : "/" + path)) refreshSprite();
      }), "si-small");
      change.setAttribute("aria-label", "Change frame sprite");
      identity.append(change);
    }
    group.append(identity);
    if (!ctx.pickSprite) {
      attribute(group, ctx, pose, "Image", "Sprite path", {required: true}).addEventListener("change", refreshSprite);
    }
    attribute(group, ctx, pose, "Duration", "Duration", { number: true, min: 1, required: true, suffix: "ticks" });
    pair(group, ctx, pose, "ImageAnchor", "Anchor");
    pair(group, ctx, pose, "Velocity", "Velocity");
    const audio = disclosure(root, pose, "Sound");
    const sounds = (pack?.sounds || []).map(path =>
      "/" + path.replace(/^\/?sound[\\/]/i, "").replace(/^\//, ""));
    if (sounds.length) {
      choice(audio, ctx, pose, "Sound", "Sound file", sounds, true, "None");
    } else {
      attribute(audio, ctx, pose, "Sound", "Sound file", {placeholder: "/sound.wav"});
    }
    attribute(audio, ctx, pose, "Volume", "Volume", {number: true, step: "any", suffix: "dB"});
    if (ctx.importSound) audio.append(button("Import WAV", () => ctx.importSound(pose), "si-small"));
    const known = ["Image", "ImageAnchor", "Velocity", "Duration", "Sound", "Volume"];
    if (Array.from(pose.attributes).some(a => !known.includes(a.name))) {
      otherAttributes(disclosure(root, pose, "Additional properties"), ctx, pose, known);
    }
  }

  function names(nodes) {
    return nodes.map(node => attr(node, "Name")).filter(Boolean);
  }

  function stepButtons(parent, ctx, node, siblings, allowRemove) {
    const actions = element("div", "si-step-buttons");
    const index = siblings.indexOf(node);
    for (const [label, delta] of [["Earlier", -1], ["Later", 1]]) {
      const move = button(label, () => ctx.mutate("Move step", () => ctx.model.move(node, delta)), "si-small");
      move.disabled = index + delta < 0 || index + delta >= siblings.length;
      actions.append(move);
    }
    const remove = button("Remove", () => ctx.mutate("Remove step", () => ctx.model.remove(node)), "si-small");
    remove.disabled = !allowRemove;
    actions.append(remove);
    parent.append(actions);
  }

  function referencePicker(parent, label, values, onAdd) {
    if (!values.length) return;
    const row = element("div", "si-add-row");
    const control = select(values, "", true, label);
    control.setAttribute("aria-label", label);
    const add = button("Add", () => {
      if (control.value) onAdd(control.value);
    }, "si-small");
    add.disabled = true;
    control.addEventListener("change", () => { add.disabled = !control.value; });
    row.append(control, add);
    parent.append(row);
  }

  function steps(parent, ctx, actionNode, targets) {
    const children = ctx.model.steps(actionNode);
    const group = section(parent, "Action steps");
    children.forEach((node, index) => {
      const ref = node.localName === "ActionReference";
      const name = attr(node, ref ? "Name" : "Type");
      const body = disclosure(group, node, (index + 1) + ". " + name, false, "step");
      if (ref) {
        choice(body, ctx, node, "Name", "Action", targets, false).addEventListener("change", () => {
          body.previousElementSibling.textContent = (index + 1) + ". " + attr(node, "Name");
        });
      } else {
        body.append(element("p", "si-note", "Nested " + name + " action"));
      }
      attribute(body, ctx, node, "Duration", "Duration", {placeholder: "Default"});
      attribute(body, ctx, node, "Condition", "Condition", {multiline: true, placeholder: "Always"});
      const motionFields = [
        ["TargetX", "Target X"], ["TargetY", "Target Y"],
        ["InitialVX", "Initial X velocity"], ["InitialVY", "Initial Y velocity"],
        ["VelocityParam", "Jump speed"], ["Gravity", "Gravity"], ["LookRight", "Face right"],
      ];
      const parameters = disclosure(body, node, "Motion parameters");
      for (const [key, label] of motionFields) {
        attribute(parameters, ctx, node, key, label, {placeholder: "Inherit from action"});
      }
      otherAttributes(body, ctx, node, ["Name", "Type", "Duration", "Condition", ...motionFields.map(([key]) => key)]);
      if (ctx.openStep) {
        body.append(button(ref ? "Open referenced action" : "Open nested action",
          () => ctx.openStep(node), "si-small"));
      } else if (!ref && (ctx.model.steps(node).length || ["Sequence", "Select"].includes(name))) {
        steps(body, ctx, node, targets);
      }
      stepButtons(body, ctx, node, children, children.length > 1);
    });
    referencePicker(group, "Add an action step", targets.filter(target => target !== attr(ctx.action, "Name")),
      name => ctx.mutate("Add action step", () => ctx.model.addStep(actionNode, name)));
  }

  function actionTools(root, ctx, node, type) {
    const {model, animation} = ctx;
    const topLevel = model.actions().includes(node);
    const canAnimate = ["Move", "Animate", "Stay", "Embedded"].includes(type) ||
      (!["Sequence", "Select"].includes(type) && model.animations(node).length > 0);
    if (!topLevel && !canAnimate) return;
    const tools = disclosure(root, node, "Manage action");
    if (canAnimate && ctx.pickSprite && ctx.selectVariant) {
      const variants = model.animations(node);
      const row = element("div", "si-step-buttons");
      row.append(button("Add animation variant", () => {
        ctx.pickSprite(ctx.pose ? attr(ctx.pose, "Image") : "", path => {
          if (!path) return;
          ctx.mutate("Add animation variant", () => {
            const created = model.addAnimation(node, path);
            // The desktop runtime uses the first matching animation. A new
            // conditional variant belongs before the existing fallback.
            const fallback = variants.findIndex(variant => !attr(variant, "Condition"));
            if (fallback >= 0) {
              model.set(created, "Condition", "#{false}");
              model.move(created, fallback - variants.length);
            }
            ctx.selectVariant(model.animations(node).indexOf(created));
          });
        });
      }, "si-small"));
      if (animation) {
        const remove = button("Remove variant", () => ctx.mutate("Remove animation variant", () => {
          const index = variants.indexOf(animation);
          model.remove(animation);
          ctx.selectVariant(Math.max(0, index - 1));
        }), "si-small");
        remove.disabled = variants.length === 1 && ["Move", "Stay", "Animate"].includes(type);
        row.append(remove);
      }
      tools.append(row);
    }
    if (topLevel && ctx.selectAction) {
      const row = element("div", "si-step-buttons");
      const remove = button("Delete action", () => ctx.mutate("Delete action", () => {
        model.remove(node);
        ctx.selectAction(model.actions()[0]);
      }), "si-small");
      remove.disabled = model.actions().length < 2;
      row.append(button("Duplicate action", () => ctx.mutate("Duplicate action", () => {
        ctx.selectAction(model.duplicate(node));
      }), "si-small"), remove);
      tools.append(row);
    }
  }

  function action(host, ctx) {
    const root = panel(host, "si-action");
    const node = ctx.action;
    if (!node) {
      root.append(element("p", "si-empty", "Select an action to edit its properties."));
      return;
    }
    const group = section(root);
    if (node.hasAttribute("Name")) attribute(group, ctx, node, "Name", "Action name", {required: true});
    const type = attr(node, "Type");
    // Switching between unrelated execution structures would discard or ignore
    // their children. Keep the selector within the action's current family.
    const family = ["Stay", "Move", "Animate"].includes(type)
      ? ["Stay", "Move", "Animate"]
      : ["Sequence", "Select"].includes(type) ? ["Sequence", "Select"] : [type];
    choice(group, ctx, node, "Type", "Action type", family, false);
    choice(group, ctx, node, "BorderType", "Border", ["Floor", "Wall", "Ceiling"], true, "Any");
    if (ctx.animation) {
      attribute(group, ctx, ctx.animation, "Condition", "Animation condition", {multiline: true, placeholder: "Always"});
    }
    const extra = disclosure(root, node, "Action parameters");
    attribute(extra, ctx, node, "Condition", "Action condition", {multiline: true, placeholder: "Always"});
    attribute(extra, ctx, node, "Duration", "Duration", {placeholder: "Default"});
    choice(extra, ctx, node, "Loop", "Loop", ["true", "false"], true);
    otherAttributes(extra, ctx, node, ["Name", "Type", "BorderType", "Duration", "Condition", "Loop"]);
    if (["Sequence", "Select"].includes(type) || ctx.model.steps(node).length) {
      steps(root, ctx, node, names(ctx.model.actions()));
    }
    actionTools(root, ctx, node, type);
  }

  function conditionAncestors(node, boundary) {
    const conditions = [];
    for (let el = node.parentElement; el && el !== boundary; el = el.parentElement) {
      if (el.localName === "Condition") conditions.unshift(el);
    }
    return conditions;
  }

  function groupConditions(parent, ctx, node, boundary) {
    const groups = conditionAncestors(node, boundary);
    if (!groups.length) return;
    const section = disclosure(parent, node, "Shared group conditions");
    for (const group of groups) {
      const siblings = Array.from(group.getElementsByTagNameNS("*", node.localName));
      attribute(section, ctx, group, "Condition",
        "Condition for " + siblings.length + " " + (node.localName === "Behavior" ? "behavior" : "transition") +
        (siblings.length === 1 ? "" : "s"), {multiline: true, required: true});
    }
  }

  function transitions(parent, ctx, behavior, allNames) {
    const refs = ctx.model.transitions(behavior);
    const group = section(parent, "Next behaviors");
    const transitionLists = () => Array.from(behavior.children).filter(el => ["NextBehaviorList", "NextBehavior"].includes(el.localName));
    transitionLists().forEach((list, index) => {
      const additive = select(["true", "false"], attr(list, "Add") || "false");
      for (const option of additive.options) {
        option.textContent = option.value === "true" ? "Include normal behaviors" : "Only listed behaviors";
      }
      field(group, "After this behavior", additive);
      // Editing a legacy NextBehavior replaces its container while retaining
      // its child references. Resolve the live container for every change.
      commitOnChange(additive, value => edit(ctx, transitionLists()[index], "Add", value));
    });
    if (!refs.length) group.append(element("p", "si-note", "The runtime chooses the next behavior from the eligible behaviors."));
    const targets = names(ctx.model.actions());
    const refreshReferences = [];
    for (const ref of refs) {
      const title = () => attr(ref, "Name") + " · weight " + attr(ref, "Frequency");
      const body = disclosure(group, ref, title(), false, "transition");
      choice(body, ctx, ref, "Name", "Next behavior", allNames, false);
      attribute(body, ctx, ref, "Frequency", "Frequency weight", {number: true, min: 0, required: true});
      attribute(body, ctx, ref, "Condition", "Transition condition", {multiline: true, placeholder: "Always"});
      groupConditions(body, ctx, ref, behavior);
      const override = choice(body, ctx, ref, "Action", "Action override", targets, true, attr(ref, "Name") + " (same name)");
      otherAttributes(body, ctx, ref, ["Name", "Frequency", "Condition", "Action"]);
      refreshReferences.push(() => {
        body.previousElementSibling.textContent = title();
        override.options[0].textContent = attr(ref, "Name") + " (same name)";
        override.value = attr(ref, "Action");
      });
      body.append(button("Remove transition", () =>
        ctx.mutate("Remove transition", () => ctx.model.remove(ref)), "si-small"));
    }
    referencePicker(group, "Add a next behavior", allNames,
      name => ctx.mutate("Add next behavior", () => ctx.model.addTransition(behavior, name, 1)));
    const refresh = () => refreshReferences.forEach(update => update());
    group.addEventListener("change", refresh);
    return refresh;
  }

  function behaviorDetails(container, ctx, node, records) {
    const heading = element("h3", "si-behavior-name", attr(node, "Name"));
    const group = section(container);
    group.append(heading);
    const targets = names(ctx.model.actions());
    const actionChoice = choice(group, ctx, node, "Action", "Action", targets, true, attr(node, "Name") + " (same name)");
    attribute(group, ctx, node, "Frequency", "Frequency weight", {number: true, min: 0, required: true});
    group.append(element("p", "si-note", "Higher weights make an eligible behavior more likely. A weight of 0 disables random selection."));
    attribute(group, ctx, node, "Condition", "Behavior condition", {multiline: true, placeholder: "Always"});
    groupConditions(group, ctx, node, null);
    const hiddenLabel = element("label", "si-check");
    const hidden = input("");
    hidden.type = "checkbox";
    hidden.checked = attr(node, "Hidden").toLowerCase() === "true";
    hidden.addEventListener("change", () => edit(ctx, node, "Hidden", hidden.checked ? "true" : "false"));
    hiddenLabel.append(hidden, element("span", "", "Hide in mascot menu"));
    group.append(hiddenLabel);
    otherAttributes(group, ctx, node, ["Name", "Action", "Frequency", "Condition", "Hidden"]);
    const refreshTransitions = transitions(container, ctx, node, names(records));
    actionChoice.addEventListener("change", refreshTransitions);
    const tools = disclosure(container, node, "Manage behavior");
    tools.append(button("Delete behavior", () =>
      ctx.mutate("Delete behavior", () => ctx.model.remove(node)), "si-small"));
  }

  function behaviors(host, ctx) {
    const root = panel(host, "si-behaviors");
    const records = ctx.model.behaviors();
    const key = ctx.pack || host;
    let state = behaviorViews.get(key);
    if (!state) behaviorViews.set(key, state = {index: 0, filter: "", scroll: 0});
    const sidebar = element("div", "si-behavior-sidebar");
    const find = input(state.filter, {placeholder: "Filter behaviors…"});
    find.type = "search";
    find.setAttribute("aria-label", "Filter behaviors");
    const list = element("div", "si-behavior-list");
    list.setAttribute("aria-label", "Behavior list");
    list.addEventListener("scroll", () => { state.scroll = list.scrollTop; });
    sidebar.append(find, list);
    const remaining = names(ctx.model.actions()).filter(name => !records.some(node => attr(node, "Name") === name));
    referencePicker(sidebar, "New behavior for action", remaining, name => {
      ctx.mutate("Add behavior", () => {
        const added = ctx.model.addBehavior(name, 0);
        state.index = ctx.model.behaviors().indexOf(added);
        state.filter = "";
      });
    });
    const details = element("div", "si-behavior-detail");
    root.append(sidebar, details);
    state.index = Math.max(0, Math.min(state.index, records.length - 1));
    function renderList() {
      list.replaceChildren();
      const query = state.filter.toLowerCase().trim();
      records.forEach((node, index) => {
        const name = attr(node, "Name");
        if (!name.toLowerCase().includes(query)) return;
        const item = button("", () => {
          state.index = index;
          renderList();
          renderDetails();
        }, "si-behavior-item");
        item.setAttribute("aria-pressed", String(index === state.index));
        item.append(element("span", "", name), element("span", "si-weight", attr(node, "Frequency")));
        list.append(item);
      });
      if (!list.childElementCount) list.append(element("p", "si-empty", query ? "No matching behaviors." : "No behaviors in this pack."));
      list.scrollTop = state.scroll;
    }
    function renderDetails() {
      details.replaceChildren();
      if (records[state.index]) behaviorDetails(details, ctx, records[state.index], records);
    }
    details.addEventListener("change", () => {
      const weight = list.querySelector('[aria-pressed="true"] .si-weight');
      if (weight) weight.textContent = attr(records[state.index], "Frequency");
    });
    find.addEventListener("input", () => {
      state.filter = find.value;
      state.scroll = 0;
      renderList();
    });
    renderList();
    renderDetails();
  }

  return {frame, action, behaviors};
})();
