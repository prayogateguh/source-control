import test from "node:test";
import assert from "node:assert/strict";
import { batchesOf, parseKept } from "../status.js";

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
