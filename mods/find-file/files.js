import { appHome, exec, focused, layout, panes, readTextFile, run, setShared, shared, spaces } from "herdr";
import { parseFiles, rootOf, within } from "./match.js";
import { trail } from "./places.js";

const EDITOR = "file-editor", EXPLORER = "file-explorer", REVEAL = `${EXPLORER}.reveal`, RECENT = "find-file.recent", KEEP = 20;
const WAIT = 1500, LOOK = 16;
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const git = (cwd, on, args) => exec("git", [...READ, ...args], { cwd, on, timeout: 60000 });
const join = (root, path) => `${root.replace(/\/+$/, "")}/${path}`;
const key = (root, on) => `${on ?? ""}\n${root}`;

export function whereNow() {
  const space = spaces().find((s) => s.active), tab = space?.tabs.find((t) => t.active)?.id;
  const here = panes().filter((p) => p.tab === tab), f = focused();
  const pane = here.find((p) => p.pane === f?.pane) ?? here[0];
  const cwd = (pane?.terminal && (pane.cwd || f?.cwd)) || here.find((p) => p.terminal && p.cwd)?.cwd || space?.folder || null;
  return { cwd, on: space?.machine ?? null, tab, pane: pane?.pane };
}

export async function list({ cwd, on }) {
  if (!cwd) throw new Error("There is no folder to look in");
  const top = await git(cwd, on, ["rev-parse", "--show-toplevel", "--show-prefix"]);
  if (top.code !== 0) throw new Error("This folder isn't in a git repository");
  const root = rootOf(cwd, top.stdout);
  const [listed, deleted] = await Promise.all([
    git(root, on, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]),
    git(root, on, ["ls-files", "-z", "--deleted"]),
  ]);
  if (listed.code !== 0) throw new Error(listed.stderr.trim() || "git couldn't list the files");
  return { root, files: parseFiles(listed.stdout, deleted.stdout) };
}

export const recent = (root, on) => shared(RECENT)?.[key(root, on)] ?? [];

function remember(root, on, path) {
  const all = shared(RECENT) ?? {};
  setShared(RECENT, { ...all, [key(root, on)]: [path, ...recent(root, on).filter((p) => p !== path)].slice(0, KEEP) });
}

export async function problem(root, on, path) {
  const editor = await readTextFile(`${appHome()}/mods/${EDITOR}/mod.json`).catch(() => null);
  if (editor === null) return "Opening a file needs the file-editor mod from herdr-powertools";
  const there = await exec("test", ["-f", join(root, path)], { on }).then((r) => r.code === 0, () => false);
  return there ? null : "That file isn't there any more";
}

export function open({ tab, pane, on }, root, path, line, column) {
  const here = panes().filter((p) => p.tab === tab), editor = here.find((p) => p.mod === EDITOR);
  const beside = here.find((p) => p.pane === pane) ?? here[0];
  if (!editor && !beside) return;
  const at = Math.max(0, (column ?? 1) - 1);
  remember(root, on, path);
  setShared(`${EDITOR}.open`, { tab, path: join(root, path), on, at: Date.now(), select: line ? { line, start: at, end: at } : null });
  if (editor) run("pane.focus", { pane: editor.pane });
  else run("pane.split", { pane: beside.pane, direction: "right", mod: EDITOR, props: { tab } });
}

async function until(cx, done) {
  for (const end = Date.now() + WAIT; Date.now() < end; await cx.sleep(LOOK)) if (done()) return true;
  return done();
}

export async function reveal({ cwd, tab, on }, root, path, cx) {
  const steps = trail(layout(), EXPLORER), full = join(root, path);
  if (!steps) return;
  for (const [i, node] of steps.entries()) {
    if (node.type === "stack" && node.active !== steps[i + 1].id) run("layout.select", { stack: node.id, child: steps[i + 1].id });
    if (node.hidden) run("layout.show", { id: node.id });
  }
  if (!within(cwd, full) || !(await until(cx, () => shared(`${EDITOR}.shown`)?.[tab]?.path === full))) return;
  const at = Date.now();
  setShared(REVEAL, { tab, path: full, on, at });
  await until(cx, () => shared(REVEAL)?.at !== at);
  await cx.sleep(LOOK);
}

export function focusEditor(tab) {
  const editor = panes().find((p) => p.tab === tab && p.mod === EDITOR);
  if (!editor) return;
  run("pane.focus", { pane: editor.pane });
  run(`${EDITOR}.focus`);
}
