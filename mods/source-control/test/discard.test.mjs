import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const top = mkdtempSync(join(tmpdir(), "source-control-")), dir = join(top, "here"), bin = join(top, "bin");
const calls = [], notes = [], state = new Map();
globalThis.herdrStub = {
  appHome: () => top, panes: () => [], run() {}, spaces: () => [], readTextFile: async () => null,
  window: () => ({ platform: "macos" }), notify: (n) => notes.push(n),
  shared: (key) => state.get(key), setShared: (key, value) => state.set(key, JSON.parse(JSON.stringify(value))),
  async exec(command, args, { cwd } = {}) {
    calls.push(command);
    if (command === "/usr/bin/trash") {
      const moved = args.slice(1).map((from, i) => { const to = join(bin, `${calls.length}-${i}`); renameSync(from, to); return `# Moved "${from}" to "${to}"`; });
      return { code: 0, stdout: moved.join("\n"), stderr: "" };
    }
    const r = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 1e9 });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  },
};
const source = `export const { ${Object.keys(globalThis.herdrStub).join(", ")} } = globalThis.herdrStub;`;
registerHooks({
  resolve: (name, context, next) => (name === "herdr" ? { url: "stub:herdr", shortCircuit: true } : next(name, context)),
  load: (url, context, next) => (url === "stub:herdr" ? { format: "module", source, shortCircuit: true } : next(url, context)),
});
const git = await import("../git.js");

const run = (...args) => execFileSync("git", ["-c", "user.name=A", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" });
const at = (path) => join(dir, path);
const look = (path) => {
  const info = lstatSync(at(path), { throwIfNoEntry: false });
  return !info ? null : info.isSymbolicLink() ? `-> ${readlinkSync(at(path))}` : `${Boolean(info.mode & 0o100)} ${readFileSync(at(path), "latin1")}`;
};
const ODD = ["plain.txt", "-dash", "sp ace.txt", '"quoted".txt', "new\nline.txt", "Icon\r", "back\\slash", "émoji ü.txt", "run.sh", "link", "will be link", "empty", "gone.txt"];

test.before(() => {
  mkdirSync(dir); mkdirSync(bin);
  run("init", "-q", "-b", "main"); run("config", "core.autocrlf", "false");
  for (const name of ODD) if (name !== "link") writeFileSync(at(name), `old ${name}\n`);
  symlinkSync("plain.txt", at("link"));
  for (let d = 0; d < 25; d++) { mkdirSync(at(`deep/${d}`), { recursive: true }); for (let i = 0; i < 100; i++) writeFileSync(at(`deep/${d}/${i}.txt`), `${d} ${i}\n`); }
  run("add", "-A"); run("commit", "-qm", "first");
});
test.after(() => rmSync(top, { recursive: true, force: true }));

test("a discard and its undo bring back every kind of file", async () => {
  const clean = ODD.map(look);
  for (const name of ODD) if (!["link", "will be link", "empty", "gone.txt"].includes(name)) writeFileSync(at(name), `mine ${name}\r\n\0`);
  chmodSync(at("run.sh"), 0o755);
  rmSync(at("link")); symlinkSync("nowhere", at("link"));
  rmSync(at("will be link")); symlinkSync("empty", at("will be link"));
  writeFileSync(at("empty"), ""); rmSync(at("gone.txt"));
  writeFileSync(at("fresh one.txt"), "new\n");
  const mine = ODD.map(look);
  await git.discard(dir, null, [...ODD.map((path) => ({ path })), { path: "fresh one.txt", untracked: true }]);
  assert.deepEqual(ODD.map(look), clean);
  assert.equal(existsSync(at("fresh one.txt")), false);
  assert.equal(run("status", "--porcelain"), "");
  await git.undoDiscard();
  assert.deepEqual(ODD.map(look), mine);
  assert.equal(look("fresh one.txt"), "false new\n");
  rmSync(at("fresh one.txt")); rmSync(at("link")); rmSync(at("will be link")); run("restore", ".");
});

test("undo leaves a file alone that changed after the discard", async () => {
  writeFileSync(at("plain.txt"), "mine\n"); writeFileSync(at("-dash"), "mine\n");
  await git.discard(dir, null, [{ path: "plain.txt" }, { path: "-dash" }]);
  writeFileSync(at("plain.txt"), "later\n");
  notes.length = 0;
  await git.undoDiscard();
  assert.equal(look("plain.txt"), "false later\n");
  assert.equal(look("-dash"), "false mine\n");
  assert.deepEqual(notes.map((n) => n.title), ["Brought back 1 file", "Couldn't bring back “plain.txt”"]);
  run("restore", ".");
});

test("thousands of deleted files take a handful of commands, and the list stays out of shared state", async () => {
  rmSync(at("deep"), { recursive: true });
  const files = run("ls-files", "-d", "-z").split("\0").filter(Boolean).map((path) => ({ path }));
  assert.equal(files.length, 2500);
  calls.length = 0;
  await git.discard(dir, null, git.heldFiles(git.holdFiles(files)));
  assert.equal(run("status", "--porcelain"), "");
  assert.ok(calls.length <= 9, `${calls.length} commands`);
  const change = state.get("source-control.changed");
  assert.ok(JSON.stringify([...state]).length < 1000);
  assert.ok(git.wasDiscarded(change, files[0].path) && !git.wasDiscarded(change, "plain.txt"));
  calls.length = 0;
  await git.undoDiscard();
  assert.ok(calls.length <= 6, `${calls.length} commands`);
  assert.equal(run("ls-files", "-d").trim().split("\n").length, 2500);
  run("restore", ".");
});

test("a list of files is handed over once, and only to its own request", () => {
  const id = git.holdFiles([{ path: "a" }]);
  assert.throws(() => git.heldFiles("other"));
  assert.deepEqual(git.heldFiles(id), [{ path: "a" }]);
  assert.throws(() => git.heldFiles(id));
});
