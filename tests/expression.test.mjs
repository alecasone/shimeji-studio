import assert from "node:assert/strict";
import test from "node:test";
import "../runtime/expression.js";
import "../editor/bundled.js";

const {evaluate} = globalThis.ShimejiExpression;

function runtimeScope(lookRight = true) {
  const anchor = {x: 32, y: 60};
  const border = {isOn(point) { return point.y === 60; }};
  const rect = {
    left: 0, right: 100, top: 0, bottom: 60, height: 60, width: 100, visible: true,
    topBorder: border, bottomBorder: border, leftBorder: border, rightBorder: border,
  };
  return {
    Math: {random: () => 0.25}, FootX: 32, TargetY: 55, Gap: -2,
    mascot: {
      anchor, lookRight, totalCount: 2,
      environment: {
        cursor: {x: 15, y: 35, dx: 3, dy: 1}, screen: rect, workArea: rect, activeIE: rect,
        floor: border, ceiling: border,
      },
    },
  };
}

test("operators, wrappers, associativity and nested conditional choice", () => {
  assert.equal(evaluate("${ 8 / 2 / 2 + 5 * (6 % 4) }"), 12);
  assert.equal(evaluate("#{2 > 1 && 0 || false ? -7 : !false ? 11 : 9}"), 11);
  assert.equal(evaluate("1 - -2 - 4"), -1);
  assert.equal(evaluate("false == 0"), true);
  assert.equal(evaluate("false === 0"), false);
  assert.equal(evaluate("Math.ceil(.25) + Math.abs(-2) + 1e-2"), 3.01);
});

test("short-circuiting samples random only on executed branches", () => {
  let calls = 0;
  const scope = {Math: {random() { calls++; return 0.5; }}};
  assert.equal(evaluate("true || Math.random()", scope), true);
  assert.equal(evaluate("false && Math.random()", scope), false);
  assert.equal(evaluate("true ? 6 : Math.random()", scope), 6);
  assert.equal(calls, 0);
  assert.equal(evaluate("Math.min(99, 20 + Math.random() * 4)", scope), 22);
  assert.equal(evaluate("100 - Math.random * 20", scope), 90);
  assert.equal(calls, 2);
});

test("parameters, live scope and border tests read the current tick", () => {
  const scope = runtimeScope();
  const source = "#{mascot.environment.floor.isOn(mascot.anchor) && FootX < mascot.anchor.x + 1}";
  assert.equal(evaluate(source, scope), true);
  scope.mascot.anchor.y = 12;
  assert.equal(evaluate(source, scope), false);
  assert.equal(evaluate("mascot.environment.workArea.topBorder.isOn(mascot.environment.cursor)", scope), false);
  assert.equal(evaluate("mascot.lookRight ? mascot.environment.cursor.x + Gap : TargetY", scope), 13);
});

test("unsupported syntax, non-finite arithmetic and excessive size fail explicitly", () => {
  for (const source of [
    "1/0", "0/0", "1e200", "Math.sqrt(-1)", "9".repeat(32), "1+".repeat(260) + "1",
    "(".repeat(51) + "1" + ")".repeat(51), "1".repeat(4100), "${1", "3 4", "1+",
    "globalThis", "mascot['anchor']", "mascot.constructor", "Math.random.constructor(1)",
    "mascot.anchor.x = 2", "mascot.environment.workArea.isOn(mascot.anchor)", "Math.random(1)",
    "unknown()", "1;2", "mascot.environment.floor.isOn(15)", "mascot.anchor", "Math.PI()",
  ]) assert.throws(() => evaluate(source, runtimeScope()), /Shimeji expression:/, source);
  assert.throws(() => evaluate("Weight", Object.create({Weight: 9})), /missing runtime value/);
});

test("every expression in the shipped character configurations evaluates in both directions", () => {
  const bundle = globalThis.ShimejiBundleData;
  const expressions = new Set();
  const entities = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'"};
  for (const pack of bundle.packs) {
    for (const kind of ["actionsXml", "behaviorsXml"]) {
      const source = (pack[kind] ?? bundle.defaults[kind]).replace(/<!--[\s\S]*?-->/g, "");
      for (const match of source.matchAll(/\s[\w:.-]+\s*=\s*(?:"([#$]\{[^"]*\})"|'([#$]\{[^']*\})')/g)) {
        // XML normalizes literal attribute whitespace before expanding references.
        const value = (match[1] ?? match[2]).replace(/\r\n|[\t\r\n]/g, " ");
        expressions.add(value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (_, key) => {
          if (key.startsWith("#x")) return String.fromCodePoint(parseInt(key.slice(2), 16));
          if (key.startsWith("#")) return String.fromCodePoint(Number(key.slice(1)));
          return entities[key];
        }));
      }
    }
  }
  assert.ok(expressions.size > 70, "covers shipped XML expression attributes");
  for (const source of expressions) {
    for (const direction of [true, false]) {
      const result = evaluate(source, runtimeScope(direction));
      assert.ok(typeof result === "boolean" || Number.isFinite(result), source);
    }
  }
});
