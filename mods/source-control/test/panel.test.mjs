import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { execFile, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const top = realpathSync(mkdtempSync(join(tmpdir(), "source-control-panel-"))), FILES = ["a.txt", "b.txt", "c.txt"];
const state = new Map(), store = new Map(), notes = [], frames = [], world = {};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };
globalThis.herdrStub = {
  appHome: () => top, panes: () => [], run() {}, spaces: () => [{ id: "s", active: true, tabs: [], folder: world.cwd, machine: null }], readTextFile: async () => null,
  window: () => ({ platform: "macos", active: world.active, visible: true }), notify: (n) => notes.push(n), checking: () => false, props: () => world.props ?? { bare: true }, settings: () => ({ zoom: 1 }),
  theme: () => new Proxy({}, { get: () => "#000000" }), focused: () => ({ pane: "p", tab: "t", cwd: world.cwd, terminal: "x" }), nextCommand: () => new Promise(() => {}), openOverlay() {}, closeOverlay: (id) => world.closed.push(id),
  watchFolder: () => Object.assign(new Promise(() => {}), { cancel() {} }),
  shared: (key) => state.get(key), setShared: (key, value) => state.set(key, JSON.parse(JSON.stringify(value))),
  async exec(command, args, { cwd } = {}) {
    if (args.includes("status")) await wait(20);
    if (world.broken && args[0] === "rev-parse") return { code: 128, stdout: "", stderr: "broken" };
    return new Promise((done) => execFile(command, args, { cwd, encoding: "utf8" }, (e, stdout, stderr) => done({ code: e ? e.code ?? 1 : 0, stdout, stderr })));
  },
};

function element() {
  const own = { kids: [], handlers: {}, name: null };
  const el = new Proxy(own, {
    get: (_own, key) => {
      if (key in own || typeof key === "symbol") return own[key];
      if (key === "when") return (yes, act) => { if (yes) act(el); return el; };
      if (key === "child") return (kid) => { own.kids.push(kid); return el; };
      if (key === "children") return (kids) => { own.kids.push(...kids); return el; };
      if (key === "id") return (name) => { own.name = name; return el; };
      return (...args) => { if (key.startsWith("on_")) own.handlers[key] = args.at(-1); return el; };
    },
  });
  return el;
}
const find = (el, name) => (el?.name === name ? el : (el?.kids ?? []).reduce((found, kid) => found ?? find(kid, name), null));
const words = (el) => (el?.kids ? el.kids.map(words).join("") : String(el ?? ""));

function input() {
  const on = {};
  let text = "";
  return {
    focused: 0, on: (name, act) => { on[name] = act; }, value: () => text, set_value: (next) => { text = next; }, focus() { this.focused++; },
    type: (next, cx) => { text = next; on.change({}, cx); }, enter: (cx) => on.submit({}, cx),
  };
}
globalThis.kitStub = {
  div: element, h_flex: element, v_flex: element, svg: element, image: element, Input: { new: element }, InputState: { new: input }, Scrollbar: { vertical: element },
  ScrollHandle: { new: () => ({ offset: () => ({ x: 0, y: 0 }), viewport_size: () => ({ width: 300, height: 800 }) }) },
};
const source = (name) => `export const { ${Object.keys(globalThis[name]).join(", ")} } = globalThis.${name};`;
registerHooks({
  resolve: (name, context, next) => (["herdr", "gpui-kit", "gpui-base"].includes(name) ? { url: `stub:${name}`, shortCircuit: true } : next(name, context)),
  load: (url, context, next) => (url.startsWith("stub:") ? { format: "module", source: source(url === "stub:herdr" ? "herdrStub" : "kitStub"), shortCircuit: true } : next(url, context)),
});
const { Panel } = await import("../panel.js");
const { Branches } = await import("../branches.js");
const git = await import("../git.js");

async function until(ok) {
  for (const end = Date.now() + 10000; !ok(); await wait(1)) assert.ok(Date.now() < end, "waited too long");
}

function repo(name) {
  const dir = join(top, name), run = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: "pipe" }).trim();
  const edit = (path, text) => writeFileSync(join(dir, path), text);
  mkdirSync(dir);
  run("init", "-q", "-b", "main");
  for (const [key, value] of [["user.name", "A"], ["user.email", "a@example.com"], ["commit.gpgsign", "false"], ["core.hooksPath", ".git/hooks"]]) run("config", key, value);
  for (const path of FILES) edit(path, "old\n");
  run("add", "-A"); run("commit", "-qm", "first");
  const hook = (text) => { mkdirSync(join(dir, ".git/hooks"), { recursive: true }); edit(".git/hooks/pre-commit", `#!/bin/sh\n${text}\n`); chmodSync(join(dir, ".git/hooks/pre-commit"), 0o755); };
  return { dir, run, edit, hook, last: () => run("show", "--name-only", "--format=%s", "HEAD").split(/\n+/) };
}

const panels = [];
function start() {
  const panel = new Panel(), ticks = [];
  let waiting = false;
  const draw = () => {
    waiting = false;
    const frame = `${words(find(panel.render(cx), "sc-commit"))} / ${panel.message}`;
    if (frames.at(-1) !== frame) frames.push(frame);
  };
  const cx = {
    spawn: (act) => Promise.resolve().then(() => act(cx)), sleep: wait, notify: () => { if (!waiting) { waiting = true; setImmediate(draw); } },
    timer: { every: (_ms, act) => ticks.push(act), after: (ms, act) => setTimeout(() => act(cx), ms) }, focus_handle: () => ({ focus() {} }), stop_propagation() {},
  };
  panel.init(cx);
  const timer = setInterval(() => ticks.forEach((act) => act(cx)), 50);
  const stop = () => { clearInterval(timer); panel.close(); };
  panels.push(stop);
  const settle = () => until(() => !panel.loading && !panel.busy && !panel.committing && panel.text !== null);
  return { panel, cx, settle, stop, press: () => find(panel.render(cx), "sc-commit").handlers.on_click({}, cx), stage: (...paths) => panel.move(paths.map((path) => ({ path })), true, cx) };
}

async function opened(name) {
  const r = repo(name);
  for (const path of FILES) r.edit(path, "new\n");
  Object.assign(world, { cwd: r.dir, active: true, broken: false, props: null, closed: [] });
  for (const some of [state, store]) some.clear();
  notes.length = 0;
  const p = start();
  await p.settle();
  return { ...p, r };
}
test.afterEach(() => { for (const stop of panels.splice(0)) stop(); });
test.after(() => rmSync(top, { recursive: true, force: true }));

test("a commit right after staging takes only what was staged", async () => {
  const { panel, cx, press, stage, settle, r } = await opened("quick");
  panel.input.type("only a", cx);
  stage("a.txt"); press();
  await settle();
  assert.deepEqual(r.last(), ["only a", "a.txt"]);
  assert.equal(panel.files.changes.length, 2);
});

test("files staged one after another are all staged before the commit", async () => {
  const { panel, cx, stage, settle, r } = await opened("queue");
  panel.input.type("a and b", cx);
  stage("a.txt"); stage("b.txt"); panel.input.enter(cx); panel.input.enter(cx);
  await settle();
  assert.deepEqual(r.last(), ["a and b", "a.txt", "b.txt"]);
  assert.deepEqual([r.run("rev-list", "--count", "HEAD"), notes.length], ["2", 0]);
});

test("the button never shows the old list again after a commit", async () => {
  const { panel, cx, press, stage, settle } = await opened("steady");
  panel.input.type("msg", cx);
  await wait(20);
  frames.length = 0;
  stage("a.txt");
  await until(() => panel.files.staged.length === 1); await settle(); await wait(20);
  press();
  await settle(); await wait(20);
  const order = ["Commit all 3 / msg", "Commit 1 staged / msg", "Committing… / msg", "Committing… / ", "Commit all 2 / "];
  assert.deepEqual(frames, order.filter((frame) => frames.includes(frame)));
  assert.deepEqual([frames.includes(order[1]), frames.includes(order[2]), frames.at(-1)], [true, true, order[4]]);
});

test("what was staged elsewhere decides, not what the panel still shows", async () => {
  const { panel, cx, press, settle, r } = await opened("elsewhere");
  world.active = false;
  r.run("add", "b.txt");
  panel.input.type("outside", cx); press();
  await settle();
  assert.deepEqual(r.last(), ["outside", "b.txt"]);
  r.run("add", "a.txt"); panel.refresh(cx);
  await until(() => panel.files.staged.length === 1); await settle();
  r.run("reset", "-q");
  panel.input.type("gone", cx); press();
  await settle();
  assert.equal(r.last()[0], "outside");
  assert.match(notes[0].body, /Nothing is staged any more/);
  assert.equal(panel.message, "gone");
});

test("with nothing staged a commit takes every change", async () => {
  const { panel, cx, press, settle, r } = await opened("all");
  r.edit("new.txt", "new\n");
  panel.input.type("everything", cx); press();
  await settle();
  assert.deepEqual(r.last(), ["everything", ...FILES, "new.txt"]);
  assert.equal(panel.message, "");
});

test("each repository keeps its message until it is committed", async () => {
  const { panel, cx, press, settle, r } = await opened("first"), other = repo("second");
  const go = async (dir) => { world.cwd = dir; await until(() => panel.root === dir); await settle(); };
  panel.input.type("half a mess", cx);
  await go(other.dir);
  assert.equal(panel.message, "");
  await go(r.dir);
  assert.equal(panel.input.value(), "half a mess");
  world.broken = true; panel.refresh(cx); await until(() => panel.root === null);
  world.broken = false; panel.refresh(cx); await until(() => panel.root === r.dir); await settle();
  assert.equal(panel.input.value(), "half a mess");
  const again = start();
  await again.settle();
  assert.equal(again.panel.input.value(), "half a mess");
  press(); await settle();
  assert.equal(r.last()[0], "half a mess");
  assert.equal(store.get("messages"), "[]");
});

test("a hook that refuses keeps the message and the staged files", async () => {
  const { panel, cx, press, stage, settle, r } = await opened("refused");
  r.hook('echo "a.txt is bad" >&2; exit 1');
  panel.input.type("bad", cx); stage("a.txt"); press();
  await settle();
  assert.deepEqual([notes[0].title, notes[0].body, panel.message, panel.files.staged.length, r.last()[0]], ["Couldn't commit", "a.txt is bad", "bad", 1, "first"]);
});

test("a hook can use patterns to find files", async () => {
  const { panel, cx, press, stage, settle, r } = await opened("patterns");
  r.hook("git diff --cached --name-only -- '*.txt' > .git/seen");
  panel.input.type("hook", cx); stage("a.txt"); press();
  await settle();
  assert.equal(readFileSync(join(r.dir, ".git/seen"), "utf8"), "a.txt\n");
});

test("a merge that changed nothing can be finished", async () => {
  const { panel, cx, press, stage, settle, r } = await opened("merge");
  r.run("checkout", "-q", "--", "."); r.run("switch", "-qc", "side"); r.edit("a.txt", "side\n"); r.run("commit", "-qam", "side");
  r.run("switch", "-q", "main"); r.edit("a.txt", "main\n"); r.run("commit", "-qam", "main");
  assert.throws(() => r.run("merge", "side"));
  panel.refresh(cx); await until(() => panel.files.conflicts.length === 1); await settle();
  panel.input.type("merged", cx); press(); await settle();
  assert.equal(notes[0].body, "Stage the files in conflict first");
  r.edit("a.txt", "main\n"); r.edit("b.txt", "not part of it\n");
  stage("a.txt"); press(); await settle();
  assert.equal(r.run("log", "-1", "--format=%p").split(" ").length, 2);
  assert.equal(existsSync(join(r.dir, ".git/MERGE_HEAD")), false);
  assert.deepEqual(panel.files.changes.map((file) => file.path), ["b.txt"]);
});

test("without a message the button puts the cursor in the message box", async () => {
  const { panel, press, stage, settle, r } = await opened("empty");
  stage("a.txt"); await until(() => panel.files.staged.length === 1); await settle();
  press(); await settle();
  assert.deepEqual([panel.input.focused, panel.files.staged.length, r.last()[0]], [1, 1, "first"]);
});

test("a file counts as staged only while git has something staged for it", async () => {
  const { r } = await opened("over");
  r.run("add", "a.txt");
  assert.deepEqual([await git.nothingStaged(r.dir, null, "a.txt"), await git.nothingStaged(r.dir, null, "b.txt")], [false, true]);
  r.run("commit", "-qm", "done");
  assert.equal(await git.nothingStaged(r.dir, null, "a.txt"), true);
});

async function picker(p, branches) {
  world.props = { overlay: "o", branches: { root: p.r.dir, on: null, ...branches } };
  const view = new Branches();
  view.init(p.cx);
  await until(() => view.all);
  return view;
}

test("a branch picked outside the panel is switched by the panel, after the commit that is running", async () => {
  const p = await opened("handed"), { panel, cx, press, settle, r } = p;
  r.run("branch", "other"); r.hook("sleep 0.3");
  panel.input.type("on main", cx);
  press();
  const view = await picker(p);
  view.pick(view.all.find((b) => b.name === "other"), cx);
  assert.deepEqual(world.closed, ["o"]);
  await until(() => panel.branch === "other"); await settle();
  assert.deepEqual([r.run("log", "-1", "--format=%s", "main"), r.run("log", "-1", "--format=%s", "other"), notes.length], ["on main", "first", 0]);
});

test("with no panel running the picker switches by itself and then closes", async () => {
  const p = await opened("alone"), { cx, stop, r } = p;
  r.run("branch", "other"); stop();
  const view = await picker(p);
  view.pick(view.all.find((b) => b.name === "other"), cx);
  view.pick(view.all.find((b) => b.name === "main"), cx);
  assert.match(words(view.render()), /Switching to “other”…/);
  assert.deepEqual(world.closed, []);
  await until(() => world.closed.length);
  assert.deepEqual([r.run("branch", "--show-current"), state.get("source-control.changed").root, notes.length], ["other", r.dir, 0]);
});

test("with no panel running the picker makes a branch, and says why it couldn't switch", async () => {
  const p = await opened("told"), { cx, stop, r } = p;
  stop();
  r.run("switch", "-qc", "other"); r.run("commit", "-qam", "second"); r.run("switch", "-q", "main");
  r.edit("a.txt", "mine\n");
  let view = await picker(p);
  view.pick(view.all.find((b) => b.name === "other"), cx);
  await until(() => world.closed.length);
  assert.deepEqual([r.run("branch", "--show-current"), notes.length, notes[0].title], ["main", 1, "Couldn't switch to “other”"]);
  assert.match(notes[0].body, /a\.txt/);
  view = await picker(p);
  view.input.set_value("fresh");
  view.pick(view.choices(view.found()).at(-1), cx);
  await until(() => world.closed.length === 2);
  assert.equal(r.run("branch", "--show-current"), "fresh");
});
