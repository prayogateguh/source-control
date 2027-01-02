import assert from "node:assert/strict";
import { test } from "node:test";
import { arrange, fresh, onScreen, step, tabs, trail } from "../places.js";

const SPACES = [
  { name: "quiet", tabs: [{ id: "q1", name: "zsh" }] },
  { name: "merging", status: "working", active: true, tabs: [{ id: "m1", name: "herdr mod", active: true, status: "working" }, { id: "m2", name: "labels" }] },
  { name: "core", status: "blocked", tabs: [{ id: "c1", name: "deploy", status: "blocked" }] },
];
const AGENTS = [{ tab: "m1", program: { name: "claude" } }, { tab: "c1" }];
const ids = (rows) => rows.map((row) => row.id);

test("spaces that need someone come first, then busy ones, then quiet ones", () => {
  assert.deepEqual(ids(tabs(SPACES, AGENTS, [])), ["c1", "m1", "m2", "q1"]);
});

test("a tab is found by its name, its space or its agent", () => {
  assert.deepEqual(ids(tabs(SPACES, AGENTS, ["labels"])), ["m2"]);
  assert.deepEqual(ids(tabs(SPACES, AGENTS, ["merging"])), ["m1", "m2"]);
  assert.deepEqual(ids(tabs(SPACES, AGENTS, ["claude", "merg"])), ["m1"]);
  assert.deepEqual(tabs(SPACES, AGENTS, ["lwc/labels/labels.js"]), []);
});

test("only the tab in front is marked as here", () => {
  assert.deepEqual(ids(tabs(SPACES, AGENTS, []).filter((row) => row.here)), ["m1"]);
});

test("new tab and new space are found by name, one for each machine", () => {
  assert.deepEqual(fresh(["box"], []).map((row) => row.name), ["New tab", "New space", "New space on box"]);
  assert.deepEqual(fresh(["box"], ["box"]).map((row) => row.machine), ["box"]);
  assert.deepEqual(fresh([], ["popupcard"]), []);
});

test("files come before New once something is typed, and empty sections have no title", () => {
  const tab = { kind: "tab", id: "t" }, made = { kind: "new-tab", id: "n" }, file = { kind: "file", id: "f" };
  assert.deepEqual(ids(arrange([], [tab], [made], [file])), ["head Tabs", "t", "head New", "n", "head Files", "f"]);
  assert.deepEqual(ids(arrange(["x"], [], [made], [file])), ["head Files", "f", "head New", "n"]);
  assert.deepEqual(arrange(["x"], [], [], []), []);
});

test("the arrows skip titles and go round", () => {
  const rows = arrange(["x"], [{ kind: "tab", id: "t" }], [], [{ kind: "file", id: "f" }]);
  assert.equal(step(rows, -1, 1), 1);
  assert.equal(step(rows, 1, 1), 3);
  assert.equal(step(rows, 3, 1), 1);
  assert.equal(step(rows, 1, -1), 3);
  assert.equal(step([], 0, 1), -1);
});

test("the way to a panel is found through the blocks around it", () => {
  const files = { id: "files", content: { mod: "file-explorer" } }, stack = { id: "panel-body", type: "stack", children: [files] };
  const layout = { id: "root", children: [{ id: "sidebar" }, { id: "panel", hidden: true, children: [stack] }] };
  assert.deepEqual(trail(layout, "file-explorer").map((node) => node.id), ["root", "panel", "panel-body", "files"]);
  assert.equal(trail(layout, "notes"), null);
});

test("the Files panel is on screen only when nothing around it is hidden and its tab is the one shown", () => {
  const seen = ({ panel, stack, files } = {}) => {
    const children = [{ id: "files", content: { mod: "file-explorer" }, ...files }, { id: "changes", content: { mod: "source-control" } }];
    const body = { id: "panel-body", type: "stack", active: "files", children, ...stack };
    return onScreen(trail({ id: "root", type: "row", children: [{ id: "panel", type: "column", children: [body], ...panel }] }, "file-explorer"));
  };
  assert.equal(seen(), true);
  assert.equal(seen({ panel: { hidden: true } }), false);
  assert.equal(seen({ stack: { active: "changes" } }), false);
  assert.equal(seen({ files: { hidden: true } }), false);
  assert.equal(seen({ stack: { active: undefined } }), true);
  assert.equal(onScreen(null), false);
});
