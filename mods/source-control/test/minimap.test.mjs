import test from "node:test";
import assert from "node:assert/strict";
import { changedRows, dragTo, goneRows, jumpTo, miniText, miniView, rulerMarks, tilesOf } from "../minimap.js";
import { diffLines, layoutRows, segmentsOf, splitLines } from "../lines.js";

const sized = (rows, top, view = 600) => ({ rows, row: 20, mini: 2, content: rows * 20 + 80, view, top });

test("the text keeps its rows, with empty ones where lines were removed", () => {
  const left = ["a", "x", "y", "b", "c"], right = ["a", "b", "\tc"];
  const hunks = diffLines(left, right), counts = segmentsOf(right, hunks).map((s) => splitLines(s).length), layout = layoutRows(left.length, counts, hunks);
  const lines = miniText(right, counts, layout.segments, layout.rows, 2).split("\n");
  assert.equal(lines.length, layout.rows);
  assert.deepEqual(lines.slice(0, 4), ["a", "", "", "b"]);
  assert.ok(lines.includes("  c"));
  assert.deepEqual(goneRows(layout.blocks)[0], { row: 1, count: 2 });
});

test("a file that fits doesn't scroll", () => {
  const map = miniView(sized(10, 0));
  assert.equal(map.most, 0);
  assert.equal(map.top, 0);
  assert.equal(map.shift, 0);
  assert.equal(dragTo(map, 0, 50), 0);
  assert.equal(jumpTo(map, 10, sized(10, 0)), 0);
});

test("the slider reaches both ends, in a short and in a long file", () => {
  for (const rows of [100, 5000]) {
    const { most } = miniView(sized(rows, 0)), end = miniView(sized(rows, most)), whole = (rows * 20 + 80) / 10;
    assert.equal(miniView(sized(rows, 0)).top, 0);
    assert.ok(Math.abs(end.top + end.slider - Math.min(600, whole)) < 0.001);
    assert.ok(Math.abs(end.shift - Math.max(0, whole - 600)) < 0.001);
    assert.equal(end.to, rows);
  }
});

test("dragging the slider over its whole way scrolls the whole file", () => {
  const map = miniView(sized(5000, 0));
  assert.equal(dragTo(map, 0, map.travel), map.most);
  assert.equal(dragTo(map, 0, -20), 0);
  assert.equal(dragTo(map, map.most, 20), map.most);
});

test("a click puts that row in the middle", () => {
  const size = sized(5000, 40000), map = miniView(size), top = jumpTo(map, 300, size);
  assert.ok(Math.abs((top + 300) / 20 - (300 + map.shift) / 2) < 0.001);
});

test("changes are listed for each side", () => {
  const blocks = [{ hunk: { an: 1, bn: 2 }, leftRow: 3, rightRow: 3 }, { hunk: { an: 0, bn: 1 }, leftRow: 9, rightRow: 9 }];
  assert.deepEqual(changedRows(blocks), { added: [{ row: 3, count: 2 }, { row: 9, count: 1 }], removed: [{ row: 3, count: 1 }] });
});

test("marks stay visible, inside, and join when they touch", () => {
  const marks = rulerMarks([{ row: 0, count: 1 }, { row: 1, count: 1 }, { row: 2500, count: 1 }, { row: 5003, count: 1 }], 20, 100080, 600);
  assert.equal(marks.length, 3);
  assert.ok(marks.every((m) => m.height >= 3 && m.top >= 0 && m.top + m.height <= 600));
  assert.deepEqual(rulerMarks([{ row: 2, count: 3 }], 20, 200, 600), [{ top: 40, height: 60 }]);
});

test("a part of the minimap's text is the same rows as in the whole", () => {
  const lines = Array.from({ length: 900 }, (_, i) => `line ${i}`), counts = [300, 250, 350], starts = [0, 310, 575], whole = miniText(lines, counts, starts, 930).split("\n");
  for (const [from, to] of [[0, 930], [0, 200], [250, 600], [305, 309], [800, 930]]) assert.deepEqual(miniText(lines, counts, starts, 930, 4, from, to).split("\n"), whole.slice(from, to));
});

test("the minimap's tiles cover what it shows", () => {
  assert.deepEqual(tilesOf({ from: 0, to: 437 }, 24000, 400), [0, 1]);
  assert.deepEqual(tilesOf({ from: 1210, to: 1600 }, 24000, 400), [3]);
  assert.deepEqual(tilesOf({ from: 1210, to: 1600 }, 24000, 400, 1), [2, 3, 4]);
  assert.deepEqual(tilesOf({ from: 23600, to: 24000 }, 24000, 400, 1), [58, 59]);
  assert.deepEqual(tilesOf({ from: 0, to: 3 }, 3, 400, 1), [0]);
});
