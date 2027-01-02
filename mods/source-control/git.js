import { appHome, exec, notify, panes, readTextFile, run, setShared, shared, spaces, window } from "herdr";
import { partsOf } from "./lines.js";
import { BRANCHES_FORMAT, BRANCH_FORMAT, LOG_FORMAT, parseBranch, parseBranches, parseLog, parseNames } from "./log.js";
import { latest, revisions } from "./revisions.js";
import { batchesOf, parseKept, parseStatus, parseTrashed } from "./status.js";

export const MOD = "source-control";
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false"];
const SLOW = 600000, MOST_BYTES = 8 * 1024 * 1024, TOO_LARGE = "it is larger than 8 MB";
const memory = { undo: null, asked: null, discarded: null };

export const base = (path) => path.slice(path.lastIndexOf("/") + 1);
export const folder = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const join = (root, path) => `${root.replace(/\/+$/, "")}/${path}`;
export const message = (e) => String(e?.message ?? e).trim();
export const read = (root, on, args) => exec("git", [...READ, "--literal-pathspecs", ...args], { cwd: root, on, timeout: 60000 });

export async function must(result) {
  const r = await result;
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `git stopped with code ${r.code}`);
  return r.stdout;
}

const plain = (root, on, args) => must(exec("git", args, { cwd: root, on, timeout: SLOW }));
const write = (root, on, args) => plain(root, on, ["--literal-pathspecs", ...args]);
const script = (root, on, text, args) => must(exec("sh", ["-c", text, MOD, ...args], { cwd: root, on, timeout: SLOW }));

async function batches(items, act, sizeOf) {
  for (const some of batchesOf(items, sizeOf)) await act(some);
}

export const hasHead = async (root, on) => (await read(root, on, ["rev-parse", "--verify", "-q", "HEAD"])).code === 0;

export function changed(root, on, discarded = []) {
  const at = Date.now();
  memory.discarded = { at, paths: new Set(discarded) };
  setShared(`${MOD}.changed`, { root, on: on ?? null, at });
}

export const wasDiscarded = (change, path) => memory.discarded?.at === change.at && memory.discarded.paths.has(path);

export function holdFiles(files) {
  memory.asked = { id: `${Date.now()}-${Math.random()}`, files };
  return memory.asked.id;
}

export function heldFiles(id) {
  const asked = memory.asked;
  if (!asked || asked.id !== id) throw new Error("The list of files is gone: try again");
  memory.asked = null;
  return asked.files;
}

export async function stage(root, on, paths) {
  await batches(paths, (some) => write(root, on, ["add", "-A", "--", ...some]));
}

export async function unstage(root, on, paths) {
  const head = await hasHead(root, on);
  await batches(paths, (some) => write(root, on, head ? ["restore", "--staged", "--", ...some] : ["rm", "--cached", "-q", "--", ...some]));
}

export const merging = async (root, on) => (await read(root, on, ["rev-parse", "--verify", "-q", "MERGE_HEAD"])).code === 0;

export async function commit(root, on, text, all) {
  const { conflicts, staged } = parseStatus(await must(read(root, on, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=no"])));
  if (conflicts.length) throw new Error("Stage the files in conflict first");
  if (!staged.length && all) await plain(root, on, ["add", "-A"]);
  else if (!staged.length && !(await merging(root, on))) throw new Error("Nothing is staged any more, so nothing was committed");
  await plain(root, on, ["commit", "-m", text]);
}

export const nothingStaged = async (root, on, path) => (await read(root, on, ["diff", "--cached", "--quiet", "--", path])).code === 0;

const KEEP = `nl='
'; cr=$(printf '\\r')
odd() { case "$1" in \\"*|*"$nl"*|*"$cr") return 0 ;; esac; return 1; }
for p do
  if [ -L "$p" ]; then h=$(readlink "$p" | git hash-object -w --stdin) || exit 1; echo "@$h"
  elif [ -f "$p" ]; then
    x=; if [ -x "$p" ]; then x=+x; fi
    if odd "$p"; then h=$(git hash-object -w --no-filters -- "$p") || exit 1; echo "$h$x"; else echo "=$x"; fi
  elif [ -e "$p" ]; then echo "?"; else echo -; fi
done
for p do if [ ! -L "$p" ] && [ -f "$p" ] && ! odd "$p"; then printf '%s\\n' "$p"; fi; done | git hash-object -w --no-filters --stdin-paths`;
const BACK = `back() { case "$2" in
  @*) to=$(git cat-file blob "\${2#@}") && rm -f -- "$1" && ln -s "$to" "$1" ;;
  *) if [ -L "$1" ]; then rm -f -- "$1"; fi; git cat-file blob "\${2%+x}" > "$1" && case "$2" in *+x) [ -x "$1" ] || chmod +x "$1" ;; *) [ ! -x "$1" ] || chmod a-x "$1" ;; esac ;;
esac; }
p=
for a do if [ -z "$p" ]; then p=$a; else if back "$p" "$a"; then echo +; else echo -; fi; p=; fi; done`;
const UNTRASH = `p=
for a do if [ -z "$p" ]; then p=$a; else if [ ! -e "$a" ] && mv -- "$p" "$a"; then echo +; else echo -; fi; p=; fi; done`;

const keep = async (root, on, paths) => parseKept(await script(root, on, KEEP, paths), paths.length);

async function keepEach(root, on, paths) {
  try { return await keep(root, on, paths); }
  catch {
    const out = [];
    for (const path of paths) out.push((await keep(root, on, [path]).catch(() => [""]))[0]);
    return out;
  }
}

export const canTrash = (on) => !on && window()?.platform === "macos";

export async function discard(root, on, files) {
  const tracked = files.filter((f) => !f.untracked).map((f) => f.path), fresh = files.filter((f) => f.untracked).map((f) => f.path);
  if (fresh.length && !canTrash(on)) throw new Error("New files can only be discarded on this Mac, where they go to the Trash");
  const undo = { root, on, kept: [], trashed: [] };
  try {
    await batches(tracked, async (some) => {
      const before = await keep(root, on, some);
      try { await write(root, on, ["restore", "--worktree", "--", ...some]); }
      finally {
        const after = await keepEach(root, on, some);
        some.forEach((path, i) => { if (after[i] !== before[i]) undo.kept.push({ path, before: before[i], after: after[i] }); });
      }
    });
    await batches(fresh, async (some) => {
      const places = some.map((path) => ({ path, full: join(root, path) }));
      const r = await exec("/usr/bin/trash", ["-v", ...places.map((p) => p.full)], { timeout: SLOW });
      const moved = parseTrashed(`${r.stdout}\n${r.stderr}`, places);
      undo.trashed.push(...moved);
      if (r.code === 0) return;
      const left = some.filter((path) => !moved.some((m) => m.path === path));
      throw new Error(`“${base(left[0] ?? some[0])}”${left.length > 1 ? ` and ${left.length - 1} more` : ""} could not be moved to the Trash`);
    });
  } finally {
    const count = undo.kept.length + undo.trashed.length;
    if (count) {
      memory.undo = undo;
      const only = undo.kept[0]?.path ?? undo.trashed[0]?.path;
      notify({
        title: count === 1 ? `Discarded changes in “${base(only)}”` : `Discarded changes in ${count} files`,
        body: "Click here to undo", timeout: 12000, action: { name: `${MOD}.undo-discard` },
      });
    }
    changed(root, on, files.map((f) => f.path));
  }
}

export async function undoDiscard() {
  const undo = memory.undo;
  memory.undo = null;
  if (!undo) return;
  const { root, on } = undo, missed = [];
  let back = 0;
  const count = (some, out) => {
    const marks = out.trim().split("\n");
    some.forEach(({ path }, i) => { if (marks[i] === "+") back++; else missed.push(path); });
  };
  await batches(undo.kept, async (some) => {
    const now = await keepEach(root, on, some.map((f) => f.path)), same = [];
    some.forEach((f, i) => { if (now[i] && now[i] === f.after && f.before !== "?") same.push(f); else missed.push(f.path); });
    const gone = same.filter((f) => f.before === "-"), had = same.filter((f) => f.before !== "-");
    if (gone.length) { await script(root, on, 'rm -f -- "$@"', gone.map((f) => f.path)); back += gone.length; }
    if (had.length) count(had, await script(root, on, BACK, had.flatMap((f) => [f.path, f.before])));
  }, (f) => f.path.length + 45);
  await batches(undo.trashed, async (some) => {
    count(some, await script(root, on, UNTRASH, some.flatMap((f) => [f.from, join(root, f.path)])));
  }, (f) => f.from.length + root.length + f.path.length + 2);
  if (back) notify({ title: `Brought back ${back} ${back === 1 ? "file" : "files"}`, level: "success" });
  if (missed.length) notify({ title: `Couldn't bring back “${base(missed[0])}”${missed.length > 1 ? ` and ${missed.length - 1} more` : ""}`, body: "It changed after the discard, so it was left as it is", level: "error" });
  changed(root, on);
}

const lines = (r) => (r.code === 0 ? r.stdout.split("\n").filter(Boolean) : []);

export async function history(root, on, branch, limit) {
  const none = { code: 1, stdout: "" };
  const [log, about, me, remotes, fetched] = await Promise.all([
    hasHead(root, on).then((yes) => (yes ? must(read(root, on, ["log", "--no-show-signature", "--decorate=full", `-n${limit + 1}`, LOG_FORMAT, "HEAD", "--"])) : "")),
    branch ? read(root, on, ["for-each-ref", BRANCH_FORMAT, `refs/heads/${branch}`]) : none,
    read(root, on, ["config", "user.email"]),
    read(root, on, ["remote"]),
    exec("sh", ["-c", 'f=$(git rev-parse --git-path FETCH_HEAD) && [ -f "$f" ] && date -r "$f" +%s'], { cwd: root, on }),
  ]);
  const all = parseLog(log), at = parseBranch(about.code === 0 ? about.stdout : ""), names = lines(remotes);
  const remote = names.includes(at.remote) ? at.remote : names.includes("origin") ? "origin" : names[0] ?? "";
  const [url, unpushed] = await Promise.all([
    remote ? read(root, on, ["remote", "get-url", remote]) : none,
    at.upstream && at.ahead ? read(root, on, ["rev-list", "-n5000", `refs/remotes/${at.upstream}..HEAD`, "--"]) : none,
  ]);
  return {
    ...at, remote, commits: all.slice(0, limit), more: all.length > limit, me: me.stdout.trim(), url: lines(url)[0] ?? "",
    unpushed: new Set(lines(unpushed)), fetched: fetched.code === 0 ? Number(fetched.stdout) || 0 : 0,
  };
}

export async function commitFiles(root, on, { hash, parents }) {
  const args = ["diff-tree", "-r", "-z", "--no-commit-id", "--name-status", "--no-renames"];
  return parseNames(await must(read(root, on, parents.length ? [...args, parents[0], hash] : [...args, "--root", hash])));
}

const quiet = (root, on) => async (args) => {
  const r = await read(root, on, args);
  return r.code === 0 ? r.stdout : "";
};

export const around = (doc, was) => revisions(quiet(doc.root, doc.on), doc, was);

export async function openLatest({ path, on }) {
  const top = await read(folder(path) || "/", on, ["rev-parse", "--show-toplevel", "--show-prefix"]);
  if (top.code !== 0) throw new Error("It isn't in a git repository");
  const [root, prefix = ""] = top.stdout.split("\n");
  const file = await latest(quiet(root, on), prefix + base(path));
  if (!file) throw new Error("Git has no earlier version of it");
  openDiff(root, on, file);
}

export const branches = async (root, on) => parseBranches(await must(read(root, on, ["for-each-ref", "--sort=-committerdate", BRANCHES_FORMAT, "refs/heads", "refs/remotes"])));
export const switchTo = ({ root, on, name, remote, create }) => plain(root, on, ["switch", ...(create ? ["--no-track", "-c"] : remote ? ["--track"] : ["--no-guess"]), name]);

export const fetchFrom = (root, on, remote) => plain(root, on, ["fetch", remote]);
export const pull = (root, on) => plain(root, on, ["pull", "--ff-only"]);
export const push = ({ root, on, branch, remote, ref, publish }) => plain(root, on, ["push", ...(publish ? ["--set-upstream"] : []), remote, `refs/heads/${branch}:${ref}`]);

export async function indexEntry(root, on, path) {
  const out = await must(read(root, on, ["ls-files", "-s", "-z", "--", path]));
  const match = /^(\d+) ([0-9a-f]+) 0\t/.exec(out);
  return match ? { mode: match[1], sha: match[2] } : null;
}

export async function readFile(root, on, path) {
  const file = join(root, path);
  try { return { text: await readTextFile(file, { on }), large: false }; }
  catch (e) { if (!/exceeds 1 MiB/.test(message(e))) throw e; }
  const r = await exec("sh", ["-c", `[ "$(wc -c < "$1")" -le "$2" ] || exit 9; cat < "$1"`, MOD, file, String(MOST_BYTES)], { on, timeout: 60000 });
  if (r.code === 9) throw new Error(TOO_LARGE);
  return { text: await must(r), large: true };
}

async function store(root, on, text) {
  const parts = partsOf(text, 30000);
  if (parts.length < 2) return (await script(root, on, `printf %s "$1" | git hash-object -w --stdin`, [text])).trim();
  const file = (await script(root, on, "mktemp", [])).trim();
  try {
    for (let i = 0; i < parts.length; i += 6) await script(root, on, `to=$1; shift; printf %s "$@" >> "$to"`, [file, ...parts.slice(i, i + 6)]);
    return (await script(root, on, `git hash-object -w --stdin < "$1"`, [file])).trim();
  } finally { await script(root, on, `rm -f -- "$1"`, [file]).catch(() => {}); }
}

export async function writeIndex(root, on, path, entry, text) {
  const now = await indexEntry(root, on, path);
  if (!entry || now?.sha !== entry.sha) throw new Error("The staged version changed meanwhile: try again");
  const sha = await store(root, on, text);
  await write(root, on, ["update-index", "--cacheinfo", `${entry.mode},${sha},${path}`]);
}

async function whole(root, on, spec, text) {
  if (text.length * 3 <= MOST_BYTES || Number(await must(read(root, on, ["cat-file", "-s", spec]))) <= MOST_BYTES) return text;
  throw new Error(TOO_LARGE);
}

export async function show(root, on, spec) {
  const r = await read(root, on, ["show", "--no-textconv", spec]);
  return r.code === 0 ? whole(root, on, spec, r.stdout) : null;
}

export const version = async (root, on, spec) => whole(root, on, spec, await must(read(root, on, ["show", "--no-textconv", spec])));

export const installed = (mod) => readTextFile(`${appHome()}/mods/${mod}/mod.json`).then((text) => text !== null, () => false);

export function openInEditor(root, on, path) {
  const space = spaces().find((s) => s.active), ids = new Set((space?.tabs ?? []).map((t) => t.id));
  const here = panes().filter((p) => ids.has(p.tab));
  const editor = here.find((p) => p.mod === "file-editor");
  const beside = editor ?? here.find((p) => p.terminal) ?? here[0];
  if (!beside) return;
  run("tab.select", { id: beside.tab });
  setShared("file-editor.open", { tab: beside.tab, path: join(root, path), on: on ?? null, at: Date.now() });
  if (editor) run("pane.focus", { pane: editor.pane });
  else run("pane.split", { pane: beside.pane, direction: "right", mod: "file-editor", props: { tab: beside.tab } });
}

export function openIfThere(cx, root, on, path) {
  cx.spawn(async () => {
    const there = await exec("test", ["-f", join(root, path)], { on }).then((r) => r.code === 0, () => false);
    if (there) openInEditor(root, on, path);
    else notify({ title: `“${base(path)}” isn't there any more`, body: "The file was moved or deleted after this commit", level: "error" });
  });
}

export function openDiff(root, on, file) {
  const space = spaces().find((s) => s.active);
  if (!space) return;
  const ids = new Set(space.tabs.map((t) => t.id));
  const pane = panes().find((p) => p.mod === MOD && ids.has(p.tab));
  setShared(`${MOD}.open`, { ...shared(`${MOD}.open`), [space.id]: { root, on: on ?? null, path: file.path, group: file.group, status: file.status, untracked: Boolean(file.untracked), hash: file.hash, short: file.short, parent: file.parent, from: file.from, at: Date.now() } });
  if (pane) { run("tab.select", { id: pane.tab }); run("pane.focus", { pane: pane.pane }); }
  else run("tab.new", { name: "Changes", mod: MOD, props: { view: "diff", space: space.id } });
}
