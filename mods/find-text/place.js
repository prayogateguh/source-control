import { appHome, exec, focused, layout, panes, readTextFile, run, setShared, shared, spaces } from "herdr";
import { SCRIPT, args, explain } from "./search.js";

export const MOD = "find-text";
const EDITOR = "file-editor", ENABLED = "workspace.panels", PANEL = "panel", SLOW = 60000, FRESH = 1000;
const join = (root, path) => `${root.replace(/\/+$/, "")}/${path}`;

export function whereNow(held) {
  const space = spaces().find((s) => s.active), f = focused(), all = panes();
  const pane = f?.pane ? all.find((p) => p.pane === f.pane) : null;
  if (pane?.mod && held.has(pane.tab)) return held.get(pane.tab);
  const ids = new Set((space?.tabs ?? []).map((t) => t.id)), shell = (p) => p.terminal && p.cwd;
  const beside = all.find((p) => p.tab === f?.tab && shell(p)) ?? all.find((p) => ids.has(p.tab) && shell(p));
  const on = f?.pane === null && f.terminal ? (f.terminal.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const at = { cwd: (!pane?.mod && (pane?.cwd || f?.cwd)) || beside?.cwd || space?.folder || null, on };
  if (pane && !pane.mod) held.set(pane.tab, at);
  return at;
}

export async function project({ cwd, on }) {
  if (!cwd) return null;
  const top = await exec("git", ["rev-parse", "--show-toplevel", "--show-prefix"], { cwd, on }).catch(() => null);
  if (top?.code !== 0) return { root: cwd, on, repo: false };
  const [root, prefix = ""] = top.stdout.split("\n"), inside = prefix.replace(/\/$/, "");
  const typed = !inside ? cwd.replace(/(.)\/+$/, "$1") : cwd.endsWith(`/${inside}`) ? cwd.slice(0, -inside.length - 1) : root;
  return { root: typed, on, repo: true };
}

export async function find({ root, on }, ask) {
  const r = await exec("sh", ["-c", SCRIPT, MOD, ...args(ask, root)], { cwd: root, on, timeout: SLOW });
  if (r.code === 127) throw new Error(`Searching needs ripgrep${on ? ` on ${on}` : ""}: brew install ripgrep`);
  if (!r.stdout && r.stderr.trim()) throw new Error(explain(r.stderr));
  return r.stdout;
}

async function problem(root, on, path) {
  const editor = await readTextFile(`${appHome()}/mods/${EDITOR}/mod.json`).catch(() => null);
  if (editor === null) return "Opening a file needs the file-editor mod from herdr-powertools";
  const there = await exec("test", ["-f", join(root, path)], { on }).then((r) => r.code === 0, () => false);
  return there ? null : "That file isn't there any more";
}

export async function open({ root, on }, path, hit, temporary) {
  const wrong = await problem(root, on, path);
  if (wrong) throw new Error(wrong);
  const space = spaces().find((s) => s.active), ids = new Set((space?.tabs ?? []).map((t) => t.id)), now = space?.tabs.find((t) => t.active)?.id;
  const all = panes().filter((p) => ids.has(p.tab)), here = all.filter((p) => p.tab === now), edits = (p) => p.mod === EDITOR, f = focused()?.pane;
  const editor = here.find(edits) ?? (here.some((p) => p.terminal) ? null : all.find(edits));
  const beside = editor ?? here.find((p) => p.pane === f && p.terminal) ?? here.find((p) => p.terminal) ?? all.find((p) => p.terminal) ?? here[0];
  if (!beside) return;
  const { tab } = beside;
  if (tab !== now) run("tab.select", { id: tab });
  setShared(`${EDITOR}.open`, { tab, path: join(root, path), on: on ?? null, at: Date.now(), temporary, select: hit ? { line: hit.line, start: hit.start, end: hit.end } : null });
  if (editor) run("pane.focus", { pane: editor.pane });
  else run("pane.split", { pane: beside.pane, direction: "right", mod: EDITOR, props: { tab } });
}

const isPanel = (node) => node.content?.mod === MOD && !node.content.props?.button;

function trail(node) {
  if (!node) return null;
  if (isPanel(node)) return [node];
  for (const child of node.children ?? []) {
    const rest = trail(child);
    if (rest) return [node, ...rest];
  }
  return null;
}

export function shown() {
  const steps = trail(layout());
  return !steps || steps.every((node, i) => !node.hidden && (node.type !== "stack" || node.active === steps[i + 1].id));
}

export const placed = () => Boolean(trail(layout()));

export function enable() {
  const id = trail(layout())?.at(-1).id, enabled = shared(ENABLED);
  if (id && Array.isArray(enabled) && !enabled.includes(id)) setShared(ENABLED, [...enabled, id]);
}

export function asked() {
  const all = [`${MOD}.toggle-ask`, `${MOD}.ask`].map((key) => shared(key)).filter((ask) => ask && Date.now() - ask.at < FRESH);
  const { query, folder } = all.sort((a, b) => b.at - a.at)[0] ?? {};
  return { query, folder };
}

export function show(ask = {}) {
  setShared(`${MOD}.ask`, { ...ask, at: Date.now() });
  const steps = trail(layout()) ?? [];
  for (const [i, node] of steps.entries()) {
    if (node.type === "stack" && node.active !== steps[i + 1].id) run("layout.select", { stack: node.id, child: steps[i + 1].id });
    if (node.hidden) run("layout.show", { id: node.id });
  }
}

export const hide = () => run("layout.hide", { id: PANEL });
