import assert from "node:assert/strict";
import { test } from "node:test";
import { covers, rowsInView, ROW } from "../rows.js";
import { finish, listing, nextHit, parentOf, planting, without } from "../tree.js";

const hit = (line, more) => ({ line, text: "x", start: 0, end: 1, ...(more ? { more } : {}) });
const FILES = [
  { path: "src/main/b.js", hits: [hit(1), hit(4)] },
  { path: "readme.md", hits: [hit(2)] },
  { path: "src/main/a.js", hits: [hit(3, 5)] },
  { path: "docs/x/y.md", hits: [hit(9)] },
];
const rows = (folded = [], flat = false, files = FILES) => finish(listing(finish(planting(files)), new Set(folded), flat));
const drawn = (list) => list.map((row) => `${" ".repeat(row.depth)}${row.kind === "hit" ? row.hit.line : `${row.name} ${row.count}`}`);

test("folders with one child share a row, and every row counts its results", () => {
  assert.deepEqual(drawn(rows()), ["docs/x 1", " y.md 1", "  9", "src/main 7", " a.js 5", "  3", " b.js 2", "  1", "  4", "readme.md 1", " 2"]);
  assert.equal(finish(planting(FILES)).root.count, 9);
});

test("folded rows hide what is in them", () => {
  assert.deepEqual(drawn(rows(["d:src/main", "f:readme.md"])), ["docs/x 1", " y.md 1", "  9", "src/main 7", "readme.md 1"]);
});

test("as a list, files come by path", () => {
  assert.deepEqual(rows([], true).filter((row) => row.kind === "file").map((row) => row.path), ["docs/x/y.md", "readme.md", "src/main/a.js", "src/main/b.js"]);
});

test("dismissing a result, a file or a folder", () => {
  const all = rows(), named = (name) => all.find((row) => row.name === name);
  assert.deepEqual(without(FILES, named("src/main")).map((file) => file.path), ["readme.md", "docs/x/y.md"]);
  assert.equal(without(FILES, named("b.js")).length, 3);
  assert.equal(without(FILES, all.find((row) => row.hit?.line === 4))[0].hits.length, 1);
  assert.equal(without(FILES, all.find((row) => row.hit?.line === 2)).length, 3);
  assert.equal(FILES[0].hits.length, 2);
});

test("next and previous go over results only, and around", () => {
  const all = rows(), lines = (at, by) => all[nextHit(all, at, by)].hit.line;
  assert.equal(lines(-1, 1), 9);
  assert.equal(lines(-1, -1), 2);
  assert.equal(lines(2, 1), 3);
  assert.equal(lines(2, -1), 2);
  assert.equal(nextHit([], -1, 1), -1);
});

test("left goes to the row a row is in", () => {
  const all = rows();
  assert.equal(all[parentOf(all, 8)].name, "b.js");
  assert.equal(parentOf(all, 0), 0);
});

test("a long list draws only the rows around the ones on screen", () => {
  const { start, end } = rowsInView(10000, 5000 * ROW, 20 * ROW);
  assert.ok(start < 5000 && end > 5020 && end - start < 100);
  assert.ok(covers({ start, end }, 10000, 5010 * ROW, 20 * ROW));
  assert.ok(!covers({ start, end }, 10000, 5025 * ROW, 20 * ROW));
});
