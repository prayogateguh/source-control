import test from "node:test";
import assert from "node:assert/strict";
import { diffLines } from "../lines.js";
import { MOST_HITS, finding, firstFrom, hitsIn, patternOf, piecesOf } from "../search.js";

const spots = (text, query, options) => hitsIn(text, patternOf(query, options).find).map((h) => text.slice(h.start, h.end));
function all(left, right, query, both = true, options) {
  const steps = finding(left, right, diffLines(left, right), patternOf(query, options).find, both);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}
const short = (hits) => hits.map((h) => `${h.side[0]}${h.line}:${h.start}-${h.end}`);

test("plain text is found as it is written, in any case unless asked", () => {
  assert.deepEqual(spots("a.b A.B axb", "a.b"), ["a.b", "A.B"]);
  assert.deepEqual(spots("a.b A.B axb", "a.b", { cased: true }), ["a.b"]);
  assert.deepEqual(spots("f(x)[0] $1", "(x)[0] $"), ["(x)[0] $"]);
  assert.deepEqual(spots("aaaa", "aa"), ["aa", "aa"]);
});

test("whole words only, with letters outside English too", () => {
  assert.deepEqual(hitsIn("record records _record record", patternOf("record", { word: true }).find).map((h) => h.start), [0, 23]);
  assert.deepEqual(spots("né néon", "né", { word: true }), ["né"]);
  assert.deepEqual(spots("a cat or dog, cats", "cat|dog", { word: true, regex: true }), ["cat", "dog"]);
});

test("a pattern can be a regular expression, and a broken one says so", () => {
  assert.deepEqual(spots("get1 get22 set3", "get\\d+", { regex: true }), ["get1", "get22"]);
  assert.deepEqual(spots("a-b", "a\\-b", { regex: true }), ["a-b"]);
  assert.equal(patternOf("(", { regex: true }).find, null);
  assert.ok(patternOf("(", { regex: true }).error);
  assert.deepEqual(patternOf("", { regex: true }), { find: null, error: null });
});

test("a pattern that matches nothing at all ends, next to an emoji too", () => {
  assert.deepEqual(spots("a😀b", "x*", { regex: true }), []);
  assert.deepEqual(spots("a😀b", "b*", { regex: true }), ["b"]);
});

test("an unchanged line counts once, a changed one on each side, in reading order", () => {
  const left = ["foo", "old foo", "bar foo", "gone foo", "end"], right = ["foo", "new foo foo", "bar foo", "end", "foo"];
  assert.deepEqual(short(all(left, right, "foo")), ["r0:0-3", "l1:4-7", "r1:4-7", "r1:8-11", "r2:4-7", "l3:5-8", "r4:0-3"]);
  assert.deepEqual(short(all(left, right, "foo", false)), ["r0:0-3", "r1:4-7", "r1:8-11", "r2:4-7", "r4:0-3"]);
});

test("new and deleted files are searched", () => {
  assert.deepEqual(short(all([], ["x", "ax"], "x")), ["r0:0-1", "r1:1-2"]);
  assert.deepEqual(short(all(["x", "ax"], [], "x")), ["l0:0-1", "l1:1-2"]);
});

test("the search stops at the most it lists", () => {
  const lines = Array.from({ length: 30 }, () => "x".repeat(1000));
  assert.equal(all(lines, lines, "x").length, MOST_HITS);
});

test("the next match is the first one at or below a row", () => {
  const hits = [2, 2, 5, 9].map((line) => ({ line })), rowOf = (h) => h.line;
  assert.deepEqual([0, 2, 3, 9, 10].map((row) => firstFrom(hits, row, rowOf)), [0, 0, 2, 3, 4]);
});

test("a line is cut around its matches", () => {
  assert.deepEqual(piecesOf("a foo b foo", hitsIn("a foo b foo", patternOf("foo").find)).map((p) => [p.text, Boolean(p.mark)]), [["a ", false], ["foo", true], [" b ", false], ["foo", true]]);
  assert.deepEqual(piecesOf("x".repeat(20001), [{ start: 0, end: 1 }]), []);
});
