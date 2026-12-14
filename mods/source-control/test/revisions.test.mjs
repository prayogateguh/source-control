import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { latest, revisions } from "../revisions.js";

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "source-control-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=A", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  git("init", "-q", "-b", "main");
  const run = async (args) => { try { return git("--literal-pathspecs", ...args); } catch { return ""; } };
  const put = (name, text) => writeFileSync(join(dir, name), text);
  const save = (subject) => { git("add", "-A"); git("commit", "-qm", subject); };
  return { git, run, put, save, done: () => rmSync(dir, { recursive: true }) };
}

const name = (r) => r && (r.group === "commit" ? `${r.status} ${r.subject}` : r.group);
const body = "one\ntwo\nthree\nfour\nfive\nsix\nseven\n";

async function walk(run, doc, way) {
  const seen = [];
  for (let at = doc; at && seen.length < 20;) {
    at = (await revisions(run, at))[way];
    if (at) { seen.push(name(at)); doc = at; }
  }
  return { seen, last: doc };
}

test("revisions walk from the working file to the first commit and back, through a rename", async () => {
  const { git, run, put, save, done } = repo();
  try {
    put("old [1].txt", body);
    save("first");
    put("other.txt", "x\n");
    save("unrelated");
    put("old [1].txt", `${body}eight\n`);
    save("second");
    git("mv", "old [1].txt", "new.txt");
    save("rename");
    put("new.txt", `${body}eight\nnine\n`);
    save("third");
    put("new.txt", `${body}ten\n`);
    git("add", "-A");
    put("new.txt", `${body}eleven\n`);
    const back = await walk(run, { path: "new.txt", group: "changes", status: "M" }, "previous");
    assert.deepEqual(back.seen, ["staged", "M third", "R rename", "M second", "A first"]);
    assert.equal(back.last.path, "old [1].txt");
    const on = await walk(run, back.last, "next");
    assert.deepEqual(on.seen, ["M second", "R rename", "M third", "staged", "changes"]);
    const { hash, parent } = (await revisions(run, { path: "new.txt", group: "staged", status: "M" })).previous;
    const rename = (await revisions(run, { path: "new.txt", group: "commit", status: "M", hash, parent })).previous;
    const plain = { ...rename, status: "A", from: undefined };
    assert.equal(name((await revisions(run, plain)).previous), "M second");
  } finally { done(); }
});

test("a deleted file, a merge and a file with no history", async () => {
  const { git, run, put, save, done } = repo();
  try {
    put("a.txt", body);
    put("b.txt", "b\n");
    save("first");
    git("switch", "-qc", "side");
    put("a.txt", `zero\n${body}`);
    save("side");
    git("switch", "-q", "-");
    put("b.txt", "bb\n");
    save("main");
    git("merge", "-q", "--no-ff", "-m", "merge", "side");
    git("rm", "-q", "a.txt");
    save("gone");
    const start = { path: "a.txt", group: "changes", status: "U", untracked: true };
    const back = await walk(run, start, "previous");
    assert.deepEqual(back.seen, ["D gone", "M side", "A first"]);
    assert.deepEqual((await walk(run, back.last, "next")).seen, ["M side", "D gone"]);
    put("new.txt", "n\n");
    const fresh = await revisions(run, { path: "new.txt", group: "changes", status: "U", untracked: true });
    assert.deepEqual([fresh.previous, fresh.next], [null, null]);
    assert.equal(await revisions(run, { path: "new.txt", group: "changes", status: "U" }, fresh), fresh);
  } finally { done(); }
});

test("the latest change is the one on disk, then the staged one, then the last commit", async () => {
  const { git, run, put, save, done } = repo();
  try {
    put("a.txt", body);
    save("first");
    put("a.txt", `${body}eight\n`);
    save("second");
    put("b.txt", "b\n");
    save("unrelated");
    assert.equal(name(await latest(run, "a.txt")), "M second");
    put("a.txt", `${body}nine\n`);
    git("add", "-A");
    assert.equal(name(await latest(run, "a.txt")), "staged");
    put("a.txt", `${body}ten\n`);
    assert.equal(name(await latest(run, "a.txt")), "changes");
    put(".gitignore", "c.txt\n");
    put("c.txt", "c\n");
    assert.equal(await latest(run, "c.txt"), null);
  } finally { done(); }
});

test("a repository without commits has no revisions", async () => {
  const { run, put, done } = repo();
  try {
    put("a.txt", "a\n");
    const r = await revisions(run, { path: "a.txt", group: "changes", status: "U" });
    assert.deepEqual([r.previous, r.next], [null, null]);
  } finally { done(); }
});
