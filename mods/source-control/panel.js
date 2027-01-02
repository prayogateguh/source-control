import { div, image } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { checking, exec, focused, nextCommand, notify, panes, props, shared, spaces, theme, watchFolder, window } from "herdr";
import { panels, pickBranch, switchFailed } from "./branches.js";
import { Commits } from "./commits.js";
import { askDiscard } from "./confirm.js";
import { explain } from "./errors.js";
import * as git from "./git.js";
import { LongList } from "./longlist.js";
import { ROW, joined } from "./rows.js";
import { filesIn, listing, parsing, planting } from "./status.js";
import { fileIcon, glyph, iconButton, statusColor, statusWord } from "./ui.js";

const { MOD } = git;
const POLL = 10000, SLICE = 6, GROUPS = ["conflicts", "staged", "changes"];
const held = new Map();
const NONE = { conflicts: [], staged: [], changes: [], limited: null };

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const all = panes(), pane = f?.pane ? all.find((p) => p.pane === f.pane) : null;
  if (pane?.mod === MOD) {
    const open = shared(`${MOD}.open`)?.[space?.id];
    if (open) return { cwd: open.root, on: open.on };
  }
  if (pane?.mod && held.has(pane.tab)) return held.get(pane.tab);
  const ids = new Set((space?.tabs ?? []).map((t) => t.id));
  const beside = all.find((p) => p.tab === f?.tab && p.cwd) ?? all.find((p) => ids.has(p.tab) && p.cwd);
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const at = { cwd: pane?.cwd || f?.cwd || beside?.cwd || space?.folder || null, on };
  if (pane && !pane.mod) held.set(pane.tab, at);
  return at;
}
const keyOf = ({ cwd, on }) => JSON.stringify([cwd, on]);

function messages() {
  try { return new Map(JSON.parse(localStorage.getItem("messages") ?? "[]")); } catch { return new Map(); }
}

function keepMessage(place, text) {
  const all = messages();
  if (text.trim()) all.set(place, text);
  else all.delete(place);
  localStorage.setItem("messages", JSON.stringify([...all]));
}

export class Panel {
  init(cx) {
    this.id = `panel-${Math.random()}`;
    this.seen = shared(`${MOD}.changed`)?.at;
    this.folded = new Set();
    this.clear();
    this.hot = null;
    this.message = "";
    this.place = null;
    this.waiting = [];
    this.line = Promise.resolve();
    this.queued = this.loud = 0;
    this.list = new LongList("sc-list");
    this.commits = new Commits(this);
    this.committing = false;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => { this.message = this.input.value(); if (this.place) keepMessage(this.place, this.message); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    if (checking()) return;
    panels.add(this);
    git.installed("file-editor").then((yes) => { this.editor = yes; });
    this.refresh(cx);
    cx.timer.every(500, (cx) => {
      this.take(cx);
      if (window()?.visible !== false) { this.list.follow(cx); this.commits.list.follow(cx); }
      if (window()?.active === false) return;
      if (keyOf(location()) !== this.key || (this.dirty && Date.now() >= this.nextAt) || Date.now() >= this.pollAt) this.refresh(cx);
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "undo-discard") await this.act(cx, () => git.undoDiscard(), "Couldn't undo the discard");
        if (command === "switch-branch" && this.root && !this.locked) pickBranch(this.id, this.root, this.on, "dialog");
      }
    });
  }

  close() {
    panels.delete(this);
  }

  watch(root, on, cx) {
    if (this.watching?.root === root && this.watching.on === on) return;
    this.watching?.pending?.cancel();
    const watch = this.watching = { root, on };
    if (on) return;
    cx.spawn(async (cx) => {
      try {
        while (this.watching === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && this.watching === watch) { this.dirty = true; await cx.sleep(150); }
        }
      } catch {
        if (this.watching === watch) this.watching = { root, on };
      }
    });
  }

  clear() {
    this.files = NONE;
    this.trees = null;
    this.rows = {};
    this.text = null;
    this.turn = null;
  }

  async settle(cx, steps) {
    for (;;) {
      const until = Date.now() + SLICE;
      do {
        const step = steps.next();
        if (step.done) return step.value;
      } while (Date.now() < until);
      await cx.sleep(0);
    }
  }

  async arrange(cx) {
    const turn = this.turn = {}, { trees, folded } = this, rows = {};
    if (!trees) return;
    for (const name of GROUPS) {
      rows[name] = await this.settle(cx, listing(trees[name], folded, name));
      if (this.turn !== turn) return;
    }
    this.rows = rows;
    cx.notify();
  }

  get busy() { return this.queued > 0; }
  get locked() { return this.committing || this.loud > 0; }

  reload(cx) {
    return new Promise((done) => { this.waiting.push(done); this.refresh(cx); });
  }

  refresh(cx) {
    if (this.loading) { this.again = true; return; }
    const at = location(), key = keyOf(at), started = Date.now(), waiting = this.waiting;
    const shown = () => { for (const done of waiting.splice(0)) done(); };
    this.waiting = [];
    this.key = key;
    this.pollAt = started + POLL;
    this.loading = true;
    this.dirty = false;
    cx.spawn(async (cx) => {
      try {
        if (!at.cwd) { this.root = null; this.clear(); this.commits.reset(); this.error = "No folder"; return; }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: at.cwd, on: at.on });
        if (top.code !== 0) { this.root = null; this.clear(); this.commits.reset(); this.error = "Not a git repository"; return; }
        const root = top.stdout.replace(/\r?\n$/, "");
        const out = await git.must(git.read(root, at.on, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]));
        const [branch, merging] = await Promise.all([git.read(root, at.on, ["branch", "--show-current"]), git.merging(root, at.on)]);
        const moved = root !== this.root || at.on !== this.on, fresh = moved || out !== this.text, trees = {};
        const files = fresh ? await this.settle(cx, parsing(out)) : this.files;
        if (fresh) for (const name of GROUPS) trees[name] = await this.settle(cx, planting(files[name]));
        const place = keyOf({ cwd: root, on: at.on });
        if (moved) { this.folded = new Set(); this.clear(); this.commits.reset(); }
        if (place !== this.place) {
          this.place = place;
          this.message = messages().get(place) ?? "";
          this.input.set_value(this.message);
        }
        this.root = root;
        this.on = at.on;
        this.merging = merging;
        this.branch = branch.stdout.trim();
        if (fresh) { this.files = files; this.trees = trees; this.text = out; }
        this.error = null;
        this.watch(root, at.on, cx);
        if (fresh) await this.arrange(cx);
        cx.notify();
        shown();
        await this.commits.read(root, at.on, this.branch);
      } catch (e) {
        this.error = git.message(e);
      } finally {
        const now = Date.now();
        this.loading = false;
        shown();
        this.nextAt = now + Math.min(60000, 300 + 3 * (now - started));
        this.pollAt = now + Math.max(POLL, 5 * (now - started));
        if (this.again) { this.again = false; this.refresh(cx); }
        cx.notify();
      }
    });
  }

  act(cx, work, failed, quiet = false) {
    const loud = quiet ? 0 : 1;
    this.queued++;
    this.loud += loud;
    cx.notify();
    const turn = this.line.then(async () => {
      try { await work(); return true; }
      catch (e) { notify({ title: failed, body: explain(git.message(e)), level: "error" }); return false; }
      finally {
        await this.reload(cx);
        this.queued--;
        this.loud -= loud;
        cx.notify();
      }
    });
    this.line = turn.catch(() => {});
    return turn;
  }

  move(files, stage, cx) {
    const { root, on } = this, paths = files.map((f) => f.path);
    if (!paths.length) return;
    cx.spawn((cx) => this.act(cx, async () => {
      await (stage ? git.stage : git.unstage)(root, on, paths);
      git.changed(root, on);
    }, stage ? "Couldn't stage it" : "Couldn't unstage it", true));
  }

  commit(cx) {
    const { root, on, place, message, files } = this, text = message.trim();
    if (!root || this.locked || !(this.busy || this.merging || files.staged.length || files.changes.length)) return;
    if (!text) return this.input.focus();
    const all = !files.staged.length && !this.busy && !this.merging;
    this.committing = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.act(cx, async () => {
          await git.commit(root, on, text, all);
          if ((messages().get(place) ?? message) === message) keepMessage(place, "");
          if (this.place === place && this.message === message) { this.message = ""; this.input.set_value(""); }
          git.changed(root, on);
        }, "Couldn't commit");
      } finally { this.committing = false; cx.notify(); }
    });
  }

  group(title, name, files, t, out) {
    if (!files.length) return;
    out.push({ count: 1, draw: () => this.groupRow(title, name, files, t) });
    const rows = this.rows[name];
    if (!rows || this.folded.has(`#${name}`)) return;
    out.push({ count: rows.length, draw: (i) => (rows[i].dir ? this.folderRow(rows[i], files, name, t) : this.fileRow(rows[i], t)) });
  }

  inFolder(files, path) {
    const known = this.near;
    if (known?.files === files && known.path === path) return known.inside;
    const inside = filesIn(files, path);
    this.near = { files, path, inside };
    return inside;
  }

  groupRow(title, name, files, t) {
    const key = `#${name}`, open = !this.folded.has(key), hot = this.hot === key;
    return h_flex().id(`sc-${key}`).h(ROW).flex_none().px(6).gap(6).items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_hover((on, cx) => this.hover(key, on, cx)).on_click((_e, cx) => this.fold(key, cx))
      .child(glyph(open ? "chevron-down" : "chevron-right").size(12).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().font_medium().child(title))
      .when(hot && name === "changes" && files.some((f) => !f.untracked), (e) => e.child(iconButton("sc-discard-all", "discard", "Discard all changes (new files stay)", t, () => askDiscard(this.id, this.root, this.on, files.filter((f) => !f.untracked)))))
      .when(hot && name !== "conflicts", (e) => e.child(name === "staged"
        ? iconButton("sc-unstage-all", "minus", "Unstage all", t, (cx) => this.move(files, false, cx))
        : iconButton("sc-stage-all", "plus", "Stage all", t, (cx) => this.move(files, true, cx))))
      .child(div().flex_none().px(6).rounded(8).bg(t.raised).text_size(11).text_color(t.muted).child(String(files.length)));
  }

  folderRow(row, files, group, t) {
    const key = `${row.key}/`, hot = this.hot === key, { root, on } = this;
    const inside = hot && group !== "conflicts" ? this.inFolder(files, row.path) : [], some = inside.length === 1 ? "1 file" : `${inside.length} files`;
    const trash = git.canTrash(on), discarded = group === "changes" ? inside.filter((f) => trash || !f.untracked) : [];
    return h_flex().id(`sc-${row.key}/`).h(ROW).flex_none().pl(14 + row.depth * 12).pr(8).gap(6).items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_hover((over, cx) => this.hover(key, over, cx)).on_click((_e, cx) => this.fold(row.key, cx))
      .child(glyph(row.open ? "chevron-down" : "chevron-right").size(12).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(row.name))
      .when(discarded.length > 0, (e) => e.child(iconButton(`sc-discard-${key}`, "discard", `Discard changes in this folder (${discarded.length === inside.length ? some : `${discarded.length} of ${some}, new files stay`})`, t, () => askDiscard(this.id, root, on, discarded, row.path))))
      .when(inside.length > 0, (e) => e.child(group === "staged"
        ? iconButton(`sc-unstage-${key}`, "minus", `Unstage this folder (${some})`, t, (cx) => this.move(inside, false, cx))
        : iconButton(`sc-stage-${key}`, "plus", `Stage this folder (${some})`, t, (cx) => this.move(inside, true, cx))));
  }

  fileRow({ name, file, depth, key }, t) {
    const shown = shared(`${MOD}.open`)?.[spaces().find((s) => s.active)?.id];
    const picked = shown?.root === this.root && shown.path === file.path && shown.group === file.group;
    const hot = this.hot === key, { root, on } = this, color = statusColor(t, file.status);
    return h_flex().id(`sc-${key}`).h(ROW).flex_none().pl(14 + depth * 12).pr(8).gap(6).items_center().rounded(6).cursor_pointer()
      .when(picked, (e) => e.bg(t.selected)).when(!picked, (e) => e.hover((s) => s.bg(t.hover)))
      .on_hover((over, cx) => this.hover(key, over, cx)).on_click(() => git.openDiff(root, on, file))
      .child(image(fileIcon(file.path)).size(15).flex_none())
      .child(div().flex_1().min_w(0).truncate().when(file.status === "D", (e) => e.line_through().text_color(t.muted)).child(name))
      .when(hot && this.editor && file.status !== "D", (e) => e.child(iconButton(`sc-open-${key}`, "open", "Open in the editor", t, () => git.openInEditor(root, on, file.path))))
      .when(hot && file.group === "changes", (e) => e.child(iconButton(`sc-discard-${key}`, "discard", file.untracked ? "Delete this new file" : "Discard changes", t, () => askDiscard(this.id, root, on, [file]))))
      .when(hot, (e) => e.child(file.group === "staged"
        ? iconButton(`sc-unstage-${key}`, "minus", "Unstage", t, (cx) => this.move([file], false, cx))
        : iconButton(`sc-stage-${key}`, "plus", "Stage", t, (cx) => this.move([file], true, cx))))
      .child(div().id(`sc-mark-${key}`).w(14).flex_none().text_right().text_size(11.5).text_color(color).tooltip(statusWord[file.status] ?? "Changed").child(file.status));
  }

  hover(key, over, cx) {
    const next = over ? key : this.hot === key ? null : this.hot;
    if (next === this.hot) return;
    this.hot = next;
    cx.notify();
  }

  fold(key, cx) {
    if (!this.folded.delete(key)) this.folded.add(key);
    cx.notify();
    if (key[0] !== "#") cx.spawn((cx) => this.arrange(cx));
  }

  take(cx) {
    const change = shared(`${MOD}.changed`);
    if (change && change.at !== this.seen) { this.seen = change.at; this.dirty = true; this.nextAt = 0; }
    const b = shared(`${MOD}.switch`);
    if (b && b.owner === this.id && b.at !== this.switched) {
      this.switched = b.at;
      cx.spawn(async (cx) => { await cx.sleep(0); await this.act(cx, async () => { await git.switchTo(b); git.changed(b.root, b.on); }, switchFailed(b)); });
    }
    const p = shared(`${MOD}.push`);
    if (p && p.owner === this.id && p.at !== this.pushed) {
      this.pushed = p.at;
      cx.spawn(async (cx) => {
        await cx.sleep(0);
        const done = await this.act(cx, async () => { await git.push(p); git.changed(p.root, p.on); }, "Couldn't push");
        if (done) notify({ title: `${p.publish ? "Published" : "Pushed"} “${p.branch}” to ${p.remote}`, level: "success", timeout: 3000 });
      });
    }
    const r = shared(`${MOD}.discard`);
    if (!r || r.owner !== this.id || r.at === this.taken) return;
    this.taken = r.at;
    cx.spawn(async (cx) => { await cx.sleep(0); await this.act(cx, () => git.discard(r.root, r.on, git.heldFiles(r.held)), "Couldn't discard it"); });
  }

  branchButton(t) {
    const free = !this.locked;
    return h_flex().id("sc-branch").min_w(0).h(22).px(6).gap(5).items_center().rounded(5).text_color(t.muted).tooltip(`${this.branch || "No branch checked out"}\nClick to switch branch`)
      .when(free, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => pickBranch(this.id, this.root, this.on)))
      .when(!free, (e) => e.opacity(0.5))
      .child(glyph("branch").size(12).flex_none().text_color(t.dim))
      .child(div().min_w(0).truncate().child(this.branch || "No branch"))
      .child(glyph("chevron-down").size(11).flex_none().text_color(t.dim));
  }

  render(cx) {
    this.take(cx);
    const t = theme(), { conflicts, staged, changes, limited } = this.files, bare = props()?.bare === true;
    const count = staged.length || changes.length, parts = [];
    const ready = Boolean(this.root && (count || this.merging) && !this.locked), enabled = ready && Boolean(this.message.trim());
    this.group("Conflicts", "conflicts", conflicts, t, parts);
    this.group("Staged changes", "staged", staged, t, parts);
    this.group("Changes", "changes", changes, t, parts);
    const rows = joined(parts);
    const label = this.committing ? "Committing…" : this.locked ? "Working…" : staged.length ? `Commit ${count} staged` : this.merging && !conflicts.length ? "Commit merge" : count ? `Commit all ${count}` : "Commit";
    return v_flex().id("source-control").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13).track_focus(this.handle)
      .when(!bare, (e) => e.rounded(10).bg(t.background).border_1().border_color(t.border))
      .on_key_down((e, cx) => {
        if (e.key !== "escape" || !this.typing) return;
        this.handle.focus();
        cx.stop_propagation();
      })
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center().text_size(12.5)
        .child(div().font_medium().child("Changes"))
        .child(h_flex().flex_1().min_w(0).justify_end().when(Boolean(this.root), (e) => e.child(this.branchButton(t)))
          .when(this.commits.pending, (e) => e.child(this.commits.counts(t)))
          .when(this.commits.unpublished, (e) => e.child(iconButton("sc-publish-branch", "publish", `Publish “${this.branch}” to ${this.commits.info.remote}`, t, () => this.commits.push(), { enabled: !this.locked }))))
        .child(iconButton("sc-refresh", "refresh", this.commits.info.remote ? `Refresh and check ${this.commits.info.remote} for new commits` : "Refresh", t, (cx) => this.commits.check(cx), { enabled: !this.locked })))
      .child(v_flex().flex_none().px(10).pb(8).gap(6)
        .child(div().id("sc-message").h(32).px(10).flex().items_center().rounded(8).border_1().border_color(this.typing ? t.accent : t.border).cursor_text()
          .child(Input.new(this.input).h_full().text_size(12.5).text_color(t.foreground)))
        .child(div().id("sc-commit").h(30).flex().items_center().justify_center().gap(6).rounded(8).bg(enabled ? t.solid : t.raised)
          .text_color(enabled ? t.solid_foreground : t.dim).text_size(12.5).when(ready, (e) => e.cursor_pointer()).when(ready && !enabled, (e) => e.tooltip("Type a commit message first")).on_click((_e, cx) => this.commit(cx)).child(label)))
      .child(v_flex().id("sc-split").flex_1().min_h(0)
        .on_window_mouse_move((e, cx) => this.commits.drag(e, cx)).on_window_mouse_up("left", (_e, cx) => this.commits.drop(cx))
        .child(this.list.render(rows, (e) => e.p(6)
          .when(!rows.length, (e) => e.child(div().p(8).text_color(t.dim).child(this.error ?? (this.root ? "No changes" : "Loading changes…"))))).border_t(1).border_color(t.border))
        .when(Boolean(limited), (e) => e.child(div().flex_none().px(12).py(4).text_size(11).text_color(t.dim).child(`Showing the first ${limited.shown} of ${limited.total} changes`)))
        .child(this.commits.render(t)));
  }
}
