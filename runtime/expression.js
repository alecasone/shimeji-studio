/* Shimeji-ee pack expressions, evaluated against one mascot's runtime state. */
(() => {
  "use strict";

  const cache = new Map();
  const maxMagnitude = Number.MAX_SAFE_INTEGER;
  const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
  const forbidden = new Set(["__proto__", "constructor", "prototype", "this", "globalThis", "window", "document"]);
  const mathFunctions = new Map([
    ["abs", [1, 1]], ["ceil", [1, 1]], ["floor", [1, 1]], ["round", [1, 1]], ["trunc", [1, 1]],
    ["sin", [1, 1]], ["cos", [1, 1]], ["tan", [1, 1]], ["sqrt", [1, 1]], ["sign", [1, 1]],
    ["atan2", [2, 2]], ["pow", [2, 2]], ["min", [1, 16]], ["max", [1, 16]], ["random", [0, 0]],
  ]);
  const precedence = new Map([
    ["||", 1], ["&&", 2], ["==", 3], ["!=", 3], ["===", 3], ["!==", 3],
    ["<", 4], ["<=", 4], [">", 4], [">=", 4], ["+", 5], ["-", 5], ["*", 6], ["/", 6], ["%", 6],
  ]);
  const rect = "(?:screen|workArea|activeIE)";
  const border = "(?:floor|ceiling|leftWall|rightWall|" + rect + "\\.(?:top|bottom|left|right)Border)";
  const borderTest = new RegExp("^mascot\\.environment\\." + border + "\\.isOn$");
  const rectField = new RegExp("^mascot\\.environment\\." + rect + "\\.(?:top|bottom|left|right|width|height|visible)$");
  const pointField = /^(?:mascot\.anchor\.[xy]|mascot\.environment\.cursor\.(?:x|y|dx|dy))$/;
  const points = new Set(["mascot.anchor", "mascot.environment.cursor"]);
  const mascotScalars = new Set(["mascot.lookRight", "mascot.totalCount"]);

  function fail(message) {
    throw new Error("Shimeji expression: " + message);
  }

  function bounded(value) {
    if (!Number.isFinite(value) || Math.abs(value) > maxMagnitude) fail("number is outside the supported range.");
    return value;
  }

  function scalar(value) {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return bounded(value);
    fail("expected a number or boolean.");
  }

  function numeric(value) {
    return Number(scalar(value));
  }

  function tokenize(source) {
    const tokens = [];
    const pattern = /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|===|!==|==|!=|<=|>=|&&|\|\||[()?,.:+*/%!<>=-]/gy;
    for (let index = 0; index < source.length;) {
      pattern.lastIndex = index;
      const match = pattern.exec(source);
      if (!match) fail("unexpected character at position " + (index + 1) + ".");
      index = pattern.lastIndex;
      if (!/^\s/.test(match[0])) tokens.push(match[0]);
      if (tokens.length > 512) fail("too many tokens.");
    }
    return tokens;
  }

  function validatePath(path, args) {
    const name = path.join(".");
    if (path.some(part => forbidden.has(part))) fail("unsupported name " + name + ".");
    if (path[0] === "Math") {
      const method = path[1];
      if (path.length !== 2) fail("unsupported Math expression.");
      if (!args && ["PI", "E"].includes(method)) return;
      // Original Shimeji-ee packs contain a bare Math.random in two target
      // coordinates. Treat that spelling as a zero-argument random sample.
      if (!args && method === "random") return;
      const arity = mathFunctions.get(method);
      if (!args || !arity || args.length < arity[0] || args.length > arity[1]) fail("unsupported call to " + name + ".");
      return;
    }
    if (args) {
      if (!borderTest.test(name) || args.length !== 1) fail("unsupported call to " + name + ".");
      const point = args[0];
      if (point.kind !== "path" || !points.has(point.path.join("."))) fail("isOn needs a mascot or cursor point.");
      return;
    }
    if (path.length === 1 && path[0] !== "mascot") return;
    if (!points.has(name) && !pointField.test(name) && !rectField.test(name) && !mascotScalars.has(name)) {
      fail("unknown mascot field " + name + ".");
    }
  }

  function parse(source) {
    const tokens = tokenize(source);
    let index = 0;
    function take(token) {
      if (tokens[index] !== token) return false;
      index++;
      return true;
    }
    function expect(token) {
      if (!take(token)) fail("expected " + token + ".");
    }
    function primary(depth) {
      const token = tokens[index++];
      if (token === undefined) fail("missing operand.");
      if (token === "(") {
        const nested = expression(0, depth + 1);
        expect(")");
        return nested;
      }
      if (["!", "-", "+"].includes(token)) {
        return {kind: "unary", op: token, value: expression(7, depth + 1)};
      }
      if (/^[\d.]/.test(token)) return {kind: "literal", value: bounded(Number(token))};
      if (token === "true" || token === "false") return {kind: "literal", value: token === "true"};
      if (!identifier.test(token)) fail("unexpected token " + token + ".");
      const path = [token];
      while (take(".")) {
        const member = tokens[index++];
        if (!member || !identifier.test(member)) fail("expected a field name.");
        path.push(member);
      }
      let args = null;
      if (take("(")) {
        args = [];
        if (!take(")")) {
          do {
            args.push(expression(0, depth + 1));
          } while (take(","));
          expect(")");
        }
      }
      validatePath(path, args);
      return {kind: "path", path, args};
    }
    function expression(minPrecedence, depth) {
      if (depth > 48) fail("nesting is too deep.");
      let left = primary(depth);
      while ((precedence.get(tokens[index]) || 0) > minPrecedence) {
        const op = tokens[index++];
        const right = expression(precedence.get(op), depth + 1);
        left = {kind: "binary", op, left, right};
      }
      if (minPrecedence === 0 && take("?")) {
        const yes = expression(0, depth + 1);
        expect(":");
        left = {kind: "conditional", condition: left, yes, no: expression(0, depth + 1)};
      }
      return left;
    }
    const root = expression(0, 0);
    if (index !== tokens.length) fail("unexpected token " + tokens[index] + ".");
    return root;
  }

  function own(obj, key) {
    if (obj == null || !Object.hasOwn(obj, key)) fail("missing runtime value " + key + ".");
    return obj[key];
  }

  function evaluatePath(node, scope) {
    const {path, args} = node;
    if (path[0] === "Math") {
      const name = path[1];
      if (name === "random") {
        const math = Object.hasOwn(scope, "Math") ? scope.Math : null;
        const random = math && Object.hasOwn(math, "random") ? math.random : Math.random;
        if (typeof random !== "function") fail("missing random source.");
        return bounded(random());
      }
      if (!args) return Math[name];
      return bounded(Math[name](...args.map(arg => numeric(run(arg, scope)))));
    }
    let object = scope;
    for (const key of path.slice(0, -1)) object = own(object, key);
    const member = own(object, path.at(-1));
    if (args) {
      if (typeof member !== "function") fail("missing border predicate.");
      const point = run(args[0], scope);
      bounded(own(point, "x"));
      bounded(own(point, "y"));
      return Boolean(member.call(object, point));
    }
    if (points.has(path.join("."))) return member;
    return scalar(member);
  }

  function run(node, scope) {
    switch (node.kind) {
      case "literal": return node.value;
      case "path": return evaluatePath(node, scope);
      case "conditional": return run(scalar(run(node.condition, scope)) ? node.yes : node.no, scope);
      case "unary": {
        const value = scalar(run(node.value, scope));
        if (node.op === "!") return !value;
        return node.op === "-" ? -numeric(value) : numeric(value);
      }
      case "binary": {
        const left = scalar(run(node.left, scope));
        if (node.op === "&&") return left && run(node.right, scope);
        if (node.op === "||") return left || run(node.right, scope);
        const right = scalar(run(node.right, scope));
        switch (node.op) {
          case "===": return left === right;
          case "!==": return left !== right;
          case "==": return numeric(left) === numeric(right);
          case "!=": return numeric(left) !== numeric(right);
          case "<": return left < right;
          case "<=": return left <= right;
          case ">": return left > right;
          case ">=": return left >= right;
          case "+": return bounded(numeric(left) + numeric(right));
          case "-": return bounded(numeric(left) - numeric(right));
          case "*": return bounded(numeric(left) * numeric(right));
          case "/": return bounded(numeric(left) / numeric(right));
          case "%": return bounded(numeric(left) % numeric(right));
        }
      }
    }
    fail("unsupported operator.");
  }

  function evaluate(source, scope = {}) {
    if (typeof source === "boolean" || typeof source === "number") return scalar(source);
    if (typeof source !== "string" || source.length > 4096) fail("expected an expression up to 4096 characters.");
    let text = source.trim();
    if (/^[$#]\{/.test(text)) {
      if (!text.endsWith("}")) fail("unclosed expression.");
      text = text.slice(2, -1).trim();
    }
    let root = cache.get(text);
    if (!root) {
      root = parse(text);
      if (cache.size >= 512) cache.delete(cache.keys().next().value);
      cache.set(text, root);
    }
    return scalar(run(root, scope));
  }

  globalThis.ShimejiExpression = Object.freeze({evaluate});
})();
