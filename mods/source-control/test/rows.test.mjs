import test from "node:test";
import assert from "node:assert/strict";
import { LEAST, ROW, covers, rowsInView, savedShare, shareOf } from "../rows.js";

test("dragging the line shares the height, and both sides keep some", () => {
  assert.equal(shareOf(300, 1000), 0.7);
  assert.equal(shareOf(-50, 1000), 1 - LEAST / 1000);
  assert.equal(shareOf(5000, 1000), LEAST / 1000);
  assert.equal(shareOf(10, 100), 0.5);
  assert.equal(shareOf(10, 0), 0.5);
});

test("a share that can't be read falls back to half", () => {
  assert.equal(savedShare("0.3"), 0.3);
  for (const bad of [null, undefined, "", "x", "0", "1", "-2"]) assert.equal(savedShare(bad), 0.5);
});

test("a short list is drawn whole", () => {
  assert.deepEqual(rowsInView(5, 0, 400), { start: 0, end: 5 });
  assert.deepEqual(rowsInView(0, 0, 400), { start: 0, end: 0 });
});

test("a long list draws only the rows around the ones on screen", () => {
  const { start, end } = rowsInView(2000, 1000 * ROW, 20 * ROW);
  assert.ok(start < 1000 && end > 1020);
  assert.ok(end - start < 100);
});

test("the list is drawn before its height is known", () => {
  const { start, end } = rowsInView(2000, 0, 0);
  assert.equal(start, 0);
  assert.ok(end > 20 && end < 100);
});

test("a list that got shorter while scrolled down still shows its last rows", () => {
  const { start, end } = rowsInView(50, 1000 * ROW, 20 * ROW);
  assert.ok(start < 30);
  assert.equal(end, 50);
});

test("rows are drawn again before the scroll reaches the edge of the drawn ones", () => {
  const height = 20 * ROW, drawn = rowsInView(2000, 1000 * ROW, height);
  assert.ok(covers(drawn, 2000, 1000 * ROW, height));
  assert.ok(covers(drawn, 2000, 1010 * ROW, height));
  assert.ok(!covers(drawn, 2000, 1025 * ROW, height));
  assert.ok(!covers(drawn, 2000, 975 * ROW, height));
  assert.ok(covers(rowsInView(2000, 1e9, height), 2000, 1e9, height));
});
