import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BRANCHES_FORMAT, LOG_FORMAT, ago, commitUrl, newBranchName, parseBranch, parseBranches, parseLog, parseNames } from "../log.js";

test("the log and the files of a commit are read from git", () => {
  const dir = mkdtempSync(join(tmpdir(), "source-control-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=A B", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
  try {
    git("init", "-q", "-b", "main");
    writeFileSync(join(dir, "one file.txt"), "1\n");
    writeFileSync(join(dir, "gone.txt"), "1\n");
    git("add", "-A");
    git("commit", "-qm", "first");
    writeFileSync(join(dir, "one file.txt"), "2\n");
    writeFileSync(join(dir, "né.txt"), "2\n");
    rmSync(join(dir, "gone.txt"));
    git("add", "-A");
    git("commit", "-qm", "second, with a comma", "-m", "a body\nof two lines");
    const [second, first, ...rest] = parseLog(git("log", "--decorate=full", LOG_FORMAT));
    assert.equal(rest.length, 0);
    assert.equal(second.subject, "second, with a comma");
    assert.equal(second.author, "A B");
    assert.deepEqual(second.parents, [first.hash]);
    assert.deepEqual(first.parents, []);
    assert.ok(second.refs.includes("HEAD -> refs/heads/main"));
    const names = (...args) => parseNames(git("diff-tree", "-r", "-z", "--no-commit-id", "--name-status", "--no-renames", ...args));
    assert.deepEqual(names(first.hash, second.hash), [{ status: "D", path: "gone.txt" }, { status: "A", path: "né.txt" }, { status: "M", path: "one file.txt" }]);
    assert.deepEqual(names("--root", first.hash), [{ status: "A", path: "gone.txt" }, { status: "A", path: "one file.txt" }]);
    assert.deepEqual(parseLog(""), []);
  } finally { rmSync(dir, { recursive: true }); }
});

test("branches list the current one first and remote ones that aren't here yet", () => {
  const dir = mkdtempSync(join(tmpdir(), "source-control-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=A", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const list = () => parseBranches(git("for-each-ref", "--sort=-committerdate", BRANCHES_FORMAT, "refs/heads", "refs/remotes"));
  try {
    git("init", "-q", "-b", "main");
    assert.deepEqual(list(), []);
    git("commit", "-q", "--allow-empty", "-m", "first");
    git("branch", "feature/a");
    for (const name of ["main", "feature/a", "feature/b"]) git("update-ref", `refs/remotes/origin/${name}`, "HEAD");
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    const now = list();
    assert.deepEqual(now.filter((b) => b.here).map((b) => b.short), ["feature/a", "main"]);
    assert.deepEqual(now.filter((b) => !b.here).map((b) => [b.name, b.current, b.remote]), [["main", true, false], ["feature/a", false, false], ["origin/feature/b", false, true]]);
    assert.ok(now[0].time > 0);
  } finally { rmSync(dir, { recursive: true }); }
});

test("new branch names follow git's rules", () => {
  assert.equal(newBranchName("  my new  branch "), "my-new-branch");
  assert.equal(newBranchName("   "), null);
  assert.equal(newBranchName("@"), null);
  for (const name of ["main", "feature/a", "fix-1.2", "a@b", "ünï", "a.b/c", "-a", "/a", "a/", "a//b", "a..b", "a.", ".a", "a/.b", "a.lock", "a.lock/b", "a~b", "a^b", "a:b", "a?b", "a*b", "a[b", "a\\b", "a@{b", "HEAD", "a\u007fb"]) {
    let allowed = true;
    try { execFileSync("git", ["check-ref-format", "--branch", name], { stdio: "ignore" }); } catch { allowed = false; }
    assert.equal(newBranchName(name) !== null, allowed, name);
  }
});

test("the branch says how far it is from its upstream", () => {
  const main = { upstream: "origin/main", remote: "origin", remoteRef: "refs/heads/main" };
  assert.deepEqual(parseBranch("origin/main\x1fahead 2, behind 13\x1forigin\x1frefs/heads/main\n"), { ...main, ahead: 2, behind: 13 });
  assert.deepEqual(parseBranch("origin/main\x1f\x1forigin\x1frefs/heads/main\n"), { ...main, ahead: 0, behind: 0 });
  assert.deepEqual(parseBranch("origin/main\x1fgone\x1forigin\x1frefs/heads/main\n"), { ...main, upstream: "", ahead: 0, behind: 0 });
  assert.deepEqual(parseBranch(""), { upstream: "", remote: "", remoteRef: "", ahead: 0, behind: 0 });
});

test("times read like a person would say them", () => {
  assert.equal(ago(1000, 1010), "just now");
  assert.equal(ago(1000, 1060), "1 minute ago");
  assert.equal(ago(0, 2 * 86400 + 5), "2 days ago");
  assert.equal(ago(0, 400 * 86400), "1 year ago");
});

test("commit links leave out sign-in details and unknown hosts", () => {
  assert.equal(commitUrl("https://user:secret@github.com/a/b.git", "f00"), "https://github.com/a/b/commit/f00");
  assert.equal(commitUrl("git@github.com:a/b.git", "f00"), "https://github.com/a/b/commit/f00");
  assert.equal(commitUrl("ssh://git@gitlab.com:22/a/c/b.git", "f00"), "https://gitlab.com/a/c/b/-/commit/f00");
  assert.equal(commitUrl("https://bitbucket.org/a/b", "f00"), "https://bitbucket.org/a/b/commits/f00");
  assert.equal(commitUrl("https://example.com/a/b.git", "f00"), null);
  assert.equal(commitUrl("/srv/b.git", "f00"), null);
});
