import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { explain } from "../errors.js";

test("what git says becomes a short message", () => {
  const top = mkdtempSync(join(tmpdir(), "source-control-")), dir = join(top, "here");
  const run = (cwd, ...args) => execFileSync("git", ["-c", "user.name=A", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", stdio: "pipe", env: { ...process.env, LC_ALL: "C" } });
  const git = (...args) => run(dir, ...args);
  const fails = (...args) => { try { git(...args); } catch (e) { return explain(String(e.stderr || e.stdout).trim()); } return assert.fail(`git ${args.join(" ")} should fail`); };
  const put = (path, text) => { mkdirSync(join(dir, path, ".."), { recursive: true }); writeFileSync(join(dir, path), text); };
  try {
    run(top, "init", "-q", "--bare", "-b", "main", "far.git");
    run(top, "init", "-q", "-b", "main", "here");
    put("a/one.txt", "1\n");
    git("add", "-A"); git("commit", "-qm", "first");
    git("remote", "add", "origin", join(top, "far.git")); git("push", "-qu", "origin", "main");
    git("switch", "-qc", "fix/other");
    put("a/one.txt", "2\n");
    for (let i = 0; i < 60; i++) put(`deep/er/new ${i}.txt`, "x\n");
    git("add", "-A"); git("commit", "-qm", "second"); git("switch", "-q", "main");

    put("a/one.txt", "mine\n");
    assert.equal(fails("switch", "fix/other"), "1 changed file here would be overwritten: one.txt.\nCommit, stash or discard it first. Nothing was changed.");
    for (let i = 0; i < 60; i++) put(`deep/er/new ${i}.txt`, "mine\n");
    const both = fails("switch", "fix/other");
    assert.match(both, /^61 changed and new files here would be overwritten: one\.txt, new 0\.txt and 59 more\./);
    git("checkout", "-q", "--", "a/one.txt");
    const fresh = fails("switch", "fix/other");
    assert.match(fresh, /^60 new files here would be overwritten: new 0\.txt, new 1\.txt and 58 more\./);
    assert.ok(fresh.length < 200);
    git("clean", "-fdq");

    assert.equal(fails("switch", "-c", "fix"), "A branch named “fix/other” is in the way. Choose another name.");
    assert.equal(fails("switch", "-c", "fix/other"), "“fix/other” already exists.");
    git("worktree", "add", "-q", join(top, "beside"), "fix/other");
    assert.match(fails("switch", "fix/other"), /^“fix\/other” is open in another folder: .*beside$/);

    run(top, "clone", "-q", "far.git", "theirs");
    const theirs = join(top, "theirs");
    writeFileSync(join(theirs, "b.txt"), "b\n");
    run(theirs, "add", "-A"); run(theirs, "commit", "-qm", "theirs"); run(theirs, "push", "-q");
    put("c.txt", "c\n"); git("add", "-A"); git("commit", "-qm", "mine");
    assert.match(fails("push", "origin", "main"), /^The remote has commits you don't have yet/);
    assert.match(fails("pull", "--ff-only"), /^You and the remote both have new commits/);
  } finally { rmSync(top, { recursive: true }); }
});

test("sign-in and network trouble is named, and anything else is kept short", () => {
  assert.match(explain("remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found"), /account git is signed in with can't see it/);
  assert.match(explain("fatal: Authentication failed for 'https://example.com/a.git/'"), /refused the account/);
  assert.match(explain("fatal: unable to access 'https://example.com/': Could not resolve host: example.com"), /internet connection/);
  assert.equal(explain("fatal: something odd\nhint: try this"), "something odd");
  const hook = Array.from({ length: 80 }, (_, i) => `line ${i}`).join("\n");
  assert.equal(explain(hook), "line 75\nline 76\nline 77\nline 78\nline 79");
  assert.ok(explain(`error: ${"x".repeat(5000)}`).length <= 301);
  assert.equal(explain(""), "");
});
