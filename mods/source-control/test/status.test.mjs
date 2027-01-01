import test from "node:test";
import assert from "node:assert/strict";
import { batchesOf, finish, listing, parseKept, parseStatus, parsing, planting, treeRows } from "../status.js";

const gone = (count) => Array.from({ length: count }, (_, i) => ` D dir/file ${i}.js\0`).join("");

test("more than 2,000 changes are all listed", () => {
  const { changes, limited } = parseStatus(gone(4097));
  assert.equal(changes.length, 4097);
  assert.equal(limited, null);
});

test("a list that had to be cut says how much it shows", () => {
  const { changes, limited } = parseStatus(gone(30), 20);
  assert.equal(changes.length, 20);
  assert.deepEqual(limited, { shown: 20, total: 30 });
  assert.equal(parseStatus(gone(20), 20).limited, null);
});

test("batches keep every item in order, within the room and the count", () => {
  const paths = Array.from({ length: 5000 }, (_, i) => `${"d/".repeat(i % 60)}f${i}`), all = batchesOf(paths);
  assert.deepEqual(all.flat(), paths);
  for (const some of all) assert.ok(some.length <= 1000 && some.join(" ").length <= 60000);
  assert.deepEqual(batchesOf([]), []);
  assert.deepEqual(batchesOf(["a".repeat(70000), "b"]).map((some) => some.length), [1, 1]);
});

test("hashes go to the files that wait for one", () => {
  assert.deepEqual(parseKept("-\n=\n@aa\n=+x\n?\nbb\ncc\ndd\n", 6), ["-", "cc", "@aa", "dd+x", "?", "bb"]);
  assert.throws(() => parseKept("=\n=\naa\n", 2));
  assert.throws(() => parseKept("", 2));
});

test("the tree is built in small steps and comes out sorted", () => {
  const files = ["b/z.js", "b/a.js", "a-b/x.js", "a/x.js", "top.js", "a/c/y.js"].map((path) => ({ path }));
  assert.deepEqual(treeRows(files, new Set()).map((r) => r.name), ["a", "c", "y.js", "x.js", "a-b", "x.js", "b", "a.js", "z.js", "top.js"]);
  const many = parseStatus(gone(4097)).changes;
  for (const steps of [parsing(gone(4097)), planting(many), listing(finish(planting(many)), new Set())]) {
    let count = 0;
    while (!steps.next().done) count++;
    assert.ok(count >= 40);
  }
  assert.equal(treeRows(many, new Set()).length, 4098);
});
