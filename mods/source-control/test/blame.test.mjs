import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { around, commitUrl, hostName, parseBlame, parseHunk } from "../log.js";

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "source-control-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=A B", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
  const put = (name, text) => writeFileSync(join(dir, name), text);
  const save = (subject) => { git("add", "-A"); git("commit", "-qm", subject); };
  git("init", "-q");
  return { git, put, save, blame: (line, ...more) => parseBlame(git("blame", "--porcelain", "-L", `${line},${line}`, ...more)), done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("a line's commit, its author and what it replaced are read from git", () => {
  const { git, put, save, blame, done } = repo();
  try {
    put("a b.txt", "one\ntwo\nthree\n");
    save("first");
    put("a b.txt", "one\n\tTWO\nthree\n");
    save("second: with detail");
    const found = blame(2, "--", "a b.txt");
    assert.equal(found.author, "A B");
    assert.equal(found.subject, "second: with detail");
    assert.equal(found.text, "\tTWO");
    assert.ok(Math.abs(found.time - Date.now() / 1000) < 600);
    assert.equal(found.previous.path, "a b.txt");
    const patch = git("diff", "-U0", `${found.previous.hash}:${found.previous.path}`, `${found.hash}:${found.path}`);
    assert.deepEqual(parseHunk(patch, found.line), { old: ["two"], fresh: ["\tTWO"], at: 0 });
    assert.equal(parseHunk(patch, 3), null);
    assert.equal(blame(1, "--", "a b.txt").previous, null);
  } finally { done(); }
});

test("a line that isn't committed has no commit", () => {
  const { put, save, blame, done } = repo();
  try {
    put("a.txt", "one\n");
    save("first");
    put("a.txt", "one\ntwo\n");
    assert.deepEqual(blame(2, "--", "a.txt"), { committed: false });
    assert.equal(blame(1, "--", "a.txt").subject, "first");
    assert.equal(parseBlame(""), null);
  } finally { done(); }
});

test("a long change is cut around the line that was asked for", () => {
  const lines = [..."abcdefgh"], shown = (at) => around(lines, at, 4).map(({ line, here }) => (here ? line.toUpperCase() : line)).join("");
  assert.deepEqual([shown(0), shown(4), shown(7)], ["Abcd", "cdEf", "efgH"]);
  assert.deepEqual(around(["a"], 0, 4), [{ line: "a", here: true }]);
  assert.equal(around(["a", "b"], 9, 4).some(({ here }) => here), false);
});

test("a commit's link names the site it opens", () => {
  for (const [remote, name] of [["git@github.com:a/b.git", "GitHub"], ["https://gitlab.com/a/b.git", "GitLab"], ["git@bitbucket.org:a/b.git", "Bitbucket"]]) assert.equal(hostName(commitUrl(remote, "abc")), name);
});

test("the patch for file-editor carries the same blame code as this mod", () => {
  const here = new URL("../", import.meta.url), patch = readFileSync(new URL("../../patches/file-editor.patch", here), "utf8");
  for (const name of ["blame.js", "log.js"]) {
    const part = patch.split(`+++ b/${name}\n`)[1].split(/^--- /m)[0];
    const added = part.split("\n").filter((row) => row[0] === "+").map((row) => row.slice(1)).join("\n");
    assert.equal(`${added}\n`, readFileSync(new URL(name, here), "utf8"), name);
  }
});
