import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { diffLines } from "../lines.js";

function element() {
  const own = { kids: [], handlers: {}, name: null };
  const el = new Proxy(own, {
    get: (_own, key) => {
      if (key in own || typeof key === "symbol") return own[key];
      if (key === "when") return (yes, act) => { if (yes) act(el); return el; };
      if (key === "child") return (kid) => { own.kids.push(kid); return el; };
      if (key === "id") return (name) => { own.name = name; return el; };
      return (...args) => { if (key.startsWith("on_")) own.handlers[key] = args.at(-1); return el; };
    },
  });
  return el;
}
const part = (el, name) => (el?.name === name ? el : (el?.kids ?? []).reduce((found, kid) => found ?? part(kid, name), null));

const late = [];
function input() {
  const on = {};
  let text = "";
  return {
    on: (name, act) => { on[name] = act; }, value: () => text, set_value(next) { text = next; late.push((cx) => on.change({}, cx)); },
    focus() { on.focus({}, cx); }, set_selected_range() {}, blur: () => on.blur({}, cx), type(next) { text = next; on.change({}, cx); }, enter: (shift) => on.submit({ shift }, cx),
  };
}
globalThis.finderStub = { div: element, h_flex: element, svg: element, window: () => ({ platform: "macos" }), Input: { new: element }, InputState: { new: input } };
registerHooks({
  resolve: (name, context, next) => (["herdr", "gpui-kit", "gpui-base"].includes(name) ? { url: "stub:finder", shortCircuit: true } : next(name, context)),
  load: (url, context, next) => (url === "stub:finder" ? { format: "module", source: `export const { ${Object.keys(globalThis.finderStub).join(", ")} } = globalThis.finderStub;`, shortCircuit: true } : next(url, context)),
});
const { Finder } = await import("../finder.js");

const running = [];
const cx = { notify() {}, sleep: () => new Promise((done) => setTimeout(done)), spawn: (act) => running.push(act(cx)), stop_propagation() {} };
async function settled() {
  while (late.length) late.shift()(cx);
  while (running.length) await running.shift();
}

function made(left, right) {
  const diff = {
    doc: { left }, hunks: diffLines(left, right), layout: {}, both: true, able: true, caret: 0, chosen: null, shown: [], stood: [], backs: 0,
    lines: () => right, split: () => diff.both, searchable: () => diff.able, picked: () => diff.chosen, standing: () => diff.caret, rowAt: (_side, line) => line,
    showHit: (hit) => diff.shown.push(`${hit.side[0]}${hit.line}:${hit.start}`), stand: (hit) => { diff.stood.push(hit); return true; }, back: () => { diff.backs++; },
    change(next) { right = next; diff.hunks = diffLines(left, right); },
  };
  return { diff, finder: new Finder(diff) };
}
const LINES = ["foo", "bar", "a foo", "", "foo foo", "end"];

test("typing goes to the first match from the caret on, and Enter goes round both ways", async () => {
  const { diff, finder } = made(LINES, LINES);
  diff.caret = 1;
  finder.show(cx);
  finder.input.type("foo");
  await settled();
  assert.equal(finder.count(), "2 of 4");
  for (const shift of [false, false, false, true, true]) finder.input.enter(shift);
  assert.deepEqual(diff.shown, ["r2:2", "r4:0", "r4:4", "r0:0", "r4:4", "r4:0"]);
  assert.equal(finder.count(), "3 of 4");
});

test("a longer query stays at the match it is at", async () => {
  const { diff, finder } = made(["fo", "foo", "fool"], ["fo", "foo", "fool"]);
  finder.show(cx);
  for (const text of ["f", "fo", "foo", "fool", "foo"]) { finder.input.type(text); await settled(); }
  assert.deepEqual(diff.shown, ["r0:0", "r0:0", "r1:0", "r2:0", "r2:0"]);
});

test("what is selected is looked for, and is the current match", async () => {
  const { diff, finder } = made(LINES, LINES);
  diff.caret = 4;
  diff.chosen = { side: "right", line: 4, start: 4, end: 7, text: "foo" };
  finder.show(cx);
  await settled();
  assert.equal(finder.input.value(), "foo");
  assert.equal(finder.count(), "4 of 4");
  assert.deepEqual(diff.shown, []);
});

test("after a click elsewhere the next match is counted from there", async () => {
  const { diff, finder } = made(LINES, LINES);
  finder.show(cx);
  finder.input.type("foo");
  await settled();
  diff.caret = 3;
  finder.moved(cx);
  assert.equal(finder.count(), "4 found");
  finder.step(1, cx);
  finder.moved(cx);
  finder.step(-1, cx);
  assert.deepEqual(diff.shown, ["r0:0", "r4:0", "r2:2"]);
});

test("matches follow the text and the hidden side, and the page stays", async () => {
  const { diff, finder } = made(["foo old", "x"], ["foo new", "x"]);
  finder.show(cx);
  finder.input.type("foo");
  await settled();
  assert.equal(finder.count(), "1 of 2");
  diff.change(["foo new", "foo"]);
  finder.keepUp(cx);
  await settled();
  assert.equal(finder.count(), "1 of 3");
  diff.both = false;
  finder.keepUp(cx);
  await settled();
  assert.equal(finder.count(), "2 found");
  assert.equal(diff.shown.length, 1);
});

test("a search that starts over still goes to its match", async () => {
  const { diff, finder } = made(["x", "foo"], ["x", "foo"]);
  finder.show(cx);
  finder.input.type("foo");
  diff.both = false;
  finder.keepUp(cx);
  await settled();
  assert.equal(finder.count(), "1 of 1");
  assert.deepEqual(diff.shown, ["r1:0"]);
  diff.both = true;
  finder.keepUp(cx);
  await settled();
  assert.equal(diff.shown.length, 1);
});

test("another file keeps the bar and its query", async () => {
  const { diff, finder } = made(LINES, LINES);
  finder.show(cx);
  finder.input.type("foo");
  finder.clear();
  await settled();
  assert.equal(finder.count(), "No results");
  diff.change(["foo"]);
  finder.keepUp(cx);
  await settled();
  assert.equal(finder.count(), "4 found");
});

test("closing puts the caret on the match, or back where it was", async () => {
  const { diff, finder } = made(LINES, LINES);
  finder.show(cx);
  finder.close(cx);
  assert.equal(diff.backs, 1);
  finder.show(cx);
  finder.input.type("bar");
  await settled();
  part(finder.box({}, 800), "sc-find-bar").handlers.on_key_down({ key: "escape" }, cx);
  assert.equal(finder.open, false);
  assert.equal(diff.stood[0].line, 1);
  assert.deepEqual(finder.marksOf("bar"), []);
});

test("the switches change what matches, and a broken pattern says so", async () => {
  const { finder } = made(["Foo food foo"], ["Foo food foo"]);
  const press = async (name) => { part(finder.box({}, 800), `sc-find-${name}`).handlers.on_click({}, cx); await settled(); };
  finder.show(cx);
  finder.input.type("foo");
  await settled();
  assert.equal(finder.count(), "1 of 3");
  await press("cased");
  assert.equal(finder.hits.length, 2);
  await press("word");
  assert.equal(finder.hits.length, 1);
  await press("regex");
  finder.input.type("foo(");
  await settled();
  assert.equal(finder.count(), "Not a pattern");
});

test("nothing opens where there is no text to search", () => {
  const { diff, finder } = made([], []);
  diff.able = false;
  finder.show(cx);
  finder.step(1, cx);
  assert.equal(finder.open, false);
});
