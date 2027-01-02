import { Background, PathBuilder, div, image } from "gpui-kit";
import { Editor, EditorState, ScrollHandle, Scrollbar, h_flex, v_flex } from "gpui-base";
import { checking, focused, nextCommand, notify, panes, props, readTextFile, settings, shared, theme, watchFolder, window, writeTextFile } from "herdr";
import { Blame } from "./blame.js";
import { askDiscard } from "./confirm.js";
import { explain } from "./errors.js";
import { Finder } from "./finder.js";
import * as git from "./git.js";
import { columnsOf, diffLines, eolOf, fromLf, layoutRows, lineOf, lineStart, mostColumns, replaceHunk, revertEdit, segmentsOf, spansOf, splitLines, splitPoints, toLf, windowOf, wordMarks } from "./lines.js";
import { changedRows, dragTo, goneRows, jumpTo, miniText, miniView, rulerMarks, tilesOf } from "./minimap.js";
import { piecesOf } from "./search.js";
import { fileIcon, iconButton, keyLabel, language, statusColor, statusWord } from "./ui.js";

const { MOD } = git;
const MOST_LINES = 200000, SPAN = 800, REST = 200, MOST_OPEN = 24, LONG_TEXT = 400000, BAR = 14, SOON = 400, UNKNOWN = 1600, SLICE = 5000, NARROW = 560, MIDDLE = 50, SPARE = 8, FRESH = 10000, BLAME_SHORT = 20, BLAME_LEAST = 8;
const ADDED = "#2ea043", REMOVED = "#f85149", LINE = "38", NUMBER = "40", WORD = "70";
const MOST_MARKED = 400, MOST_KEPT = 2000, MOST_PAIRED = 400, AHEAD = 60, CHAR = 0.62, INSET = 5, CLEAR = "#00000000", FOUND = "#ea5c0066", FOUND_AT = "#f5a623b0", MOST_FOUND = 600;
const MINI_ROW = 2, MINI_FONT = 1.8, MINI_WIDTH = 100, MINI_LEAST = 700, RULER = 14, TAIL = 4, TILE = 400, MOST_TILES = 40, MINI_BAND = "66", RULER_MARK = "cc";
const keyOf = (o) => JSON.stringify([o.root, o.on, o.path, o.group, ...(o.group === "commit" ? [o.hash, o.from] : [])]);
const paletteOf = () => { const t = theme(); return [t.foreground, t.muted, t.dim, t.ansi1, t.ansi2, t.ansi3, t.ansi4, t.ansi5, t.ansi6].join(); };
const BINARY = "This is a binary file, so there is no text to compare";
const linesIn = (n, one = "line", many = "lines") => `${n} ${n === 1 ? one : many}`;

function hatch(color) {
  const box = PathBuilder.fill().move_to(0, 0).line_to("100%", 0).line_to("100%", "100%").line_to(0, "100%").close().build();
  return globalThis.window.paint_path(box, Background.pattern_slash(color, 1, 7)).absolute().top(0).left(0).size_full();
}

function indentOf(text) {
  if (/^\t/m.test(text)) return { tab_size: 4, hard_tabs: true };
  const seen = {};
  let last = 0;
  for (const line of text.split("\n").slice(0, 500)) {
    if (!line.trim()) continue;
    const width = line.length - line.trimStart().length, step = Math.abs(width - last);
    if (step === 2 || step === 4) seen[step] = (seen[step] ?? 0) + 1;
    last = width;
  }
  return { tab_size: (seen[4] ?? 0) >= (seen[2] ?? 0) ? 4 : 2, hard_tabs: false };
}

export class Diff {
  init(cx) {
    this.id = `diff-${Math.random()}`;
    this.space = props()?.space;
    this.scroll = ScrollHandle.new();
    this.across = ScrollHandle.new();
    this.edge = 0;
    this.words = new Map();
    this.handle = cx.focus_handle();
    this.drafts = new Map();
    this.beside = true;
    this.width = 0;
    this.marker = 0;
    this.segments = [];
    this.old = [];
    this.shownOld = [];
    this.aim = null;
    this.blame = new Blame();
    this.pointed = null;
    this.mini = null;
    this.drag = null;
    this.finder = new Finder(this);
    if (checking()) return;
    this.seen = shared(`${MOD}.changed`)?.at;
    try { this.drafts = new Map(JSON.parse(localStorage.getItem("drafts") ?? "[]")); } catch { this.drafts = new Map(); }
    git.installed("file-editor").then((yes) => { this.editor = yes; });
    this.follow(cx);
    this.ask(cx);
    cx.timer.every(150, (cx) => { this.arrive(); this.recolor(cx); this.chase(cx); this.keepUp(cx); this.rest(cx); this.point(cx); this.take(cx); });
    cx.timer.every(2000, (cx) => { if (window()?.active !== false) this.recheck(cx); });
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "save") this.save(cx);
        if (command === "next-change") this.step(1, cx);
        if (command === "prev-change") this.step(-1, cx);
        if (command === "next-revision") this.turn(this.doc?.around?.next);
        if (command === "prev-revision") this.turn(this.doc?.around?.previous);
        if (command === "find") this.finder.show(cx);
        if (command === "find-next") this.finder.step(1, cx);
        if (command === "find-prev") this.finder.step(-1, cx);
        if (command === "undo-discard") await git.undoDiscard().catch((e) => notify({ title: "Couldn't undo the discard", body: explain(git.message(e)), level: "error" }));
      }
    });
  }

  ask(cx) {
    const asked = shared(`${MOD}.history`)?.[this.space];
    if (!asked || asked.at === this.askedAt) return;
    this.askedAt = asked.at;
    if (Date.now() - asked.at > FRESH) return;
    this.none = "Loading…";
    cx.spawn(async (cx) => {
      try { await (asked.file ? git.openDiff(asked.root, asked.on, asked.file) : git.openLatest(asked)); }
      catch (e) {
        this.none = `No history for “${git.base(asked.path)}”. ${explain(git.message(e))}`;
        if (this.doc) notify({ title: `No history for “${git.base(asked.path)}”`, body: explain(git.message(e)) });
      }
      cx.notify();
    });
  }

  follow(cx) {
    const open = shared(`${MOD}.open`)?.[this.space];
    if (!open || open.at === this.openedAt) return;
    this.openedAt = open.at;
    if (Date.now() - open.at < 3000) cx.timer.after(200, () => this.handle.focus());
    if (this.doc?.key === keyOf(open) && this.doc.ready) { this.doc.status = open.status; return this.recheck(cx); }
    this.stash();
    this.doc = { ...open, key: keyOf(open), ready: false };
    this.clear();
    this.load(this.doc, cx, true);
  }

  clear() {
    this.drop();
    this.segments = [];
    this.fresh();
    this.dropMini();
    this.drag = null;
    this.layout = null;
    this.pointed = null;
    this.finder.clear();
  }

  async sides(doc) {
    const { root, on, path, group } = doc;
    if (group === "commit") {
      const left = doc.status === "A" || !doc.parent ? null : await git.version(root, on, `${doc.parent}:${doc.from ?? path}`);
      const right = doc.status === "D" ? null : await git.version(root, on, `${doc.hash}:${path}`);
      return { entry: null, left, right };
    }
    const entry = await git.indexEntry(root, on, path).catch(() => null);
    const left = doc.untracked ? null : await git.show(root, on, group === "staged" ? `HEAD:${path}` : group === "conflicts" ? `:2:${path}` : `:${path}`);
    const right = group === "staged" ? await git.show(root, on, `:${path}`) : null;
    if (group === "staged") return { entry, left, right, over: await git.nothingStaged(root, on, path) };
    const { text, large } = await git.readFile(root, on, path);
    return { entry, left, right: text, large };
  }

  look(doc, cx) {
    if (doc.looking) { doc.lookAgain = true; return; }
    doc.looking = true;
    cx.spawn(async (cx) => {
      try { doc.around = await git.around(doc, doc.around); }
      catch { doc.around = null; }
      finally { doc.looking = false; }
      if (this.doc !== doc) return;
      if (doc.lookAgain) { doc.lookAgain = false; this.look(doc, cx); }
      cx.notify();
    });
  }

  load(doc, cx, first = false) {
    this.look(doc, cx);
    if (doc.loading) { doc.again = true; return; }
    if (doc.group === "commit" && doc.ready) return;
    doc.loading = true;
    cx.spawn(async (cx) => {
      try {
        const { entry, left, right, large, over } = await this.sides(doc);
        if (this.doc !== doc) return;
        if (left?.includes("\0") || right?.includes("\0")) { doc.blocked = BINARY; return; }
        if (left === null && right === null && !doc.dirty) { doc.blocked = "This file isn't here any more"; return; }
        const same = doc.ready && !doc.blocked && left === doc.leftRaw && right === doc.disk;
        doc.entry = entry;
        doc.over = Boolean(over);
        if (same) { doc.missed = null; return; }
        const indent = indentOf(right || left || ""), columns = Math.max(await this.gauge(cx, left, indent.tab_size), await this.gauge(cx, right, indent.tab_size));
        if (this.doc !== doc) return;
        const draft = first ? this.drafts.get(doc.key) : null;
        const keep = doc.ready && doc.dirty && right !== doc.disk;
        if (keep) { doc.missed = { text: right }; if (left === doc.leftRaw) return; }
        const eol = eolOf(right), leftEol = eolOf(left);
        if (!keep) {
          doc.disk = right;
          doc.eol = eol;
          doc.missed = null;
        }
        doc.leftRaw = left;
        doc.leftEol = leftEol;
        doc.left = splitLines(left === null ? null : toLf(left, leftEol === "mixed" ? "lf" : leftEol));
        doc.readonly = doc.group === "commit" ? "Commit" : doc.group === "staged" ? "Staged version" : right === null && !keep ? "Deleted" : doc.on ? "On another machine: read-only"
          : entry?.mode === "120000" ? "Link: read-only" : doc.eol === "mixed" ? "Mixed line endings: read-only" : large ? "Over 1 MB: read-only" : null;
        doc.large = Boolean(large);
        let text = right === null ? null : toLf(right, eol === "mixed" ? "lf" : eol);
        if (draft && !doc.readonly) {
          doc.dirty = draft.text !== text;
          if (doc.dirty && draft.disk !== right) { doc.missed = { text: right }; doc.disk = draft.disk; }
          text = draft.text;
        } else if (keep || (doc.ready && doc.dirty)) text = this.text();
        else doc.dirty = false;
        const lines = splitLines(text);
        if (doc.left.length > MOST_LINES || lines.length > MOST_LINES) { doc.blocked = `This file is longer than ${MOST_LINES.toLocaleString("en")} lines. Open it in the editor instead`; return; }
        doc.columns = doc.dirty ? Math.max(columns, mostColumns(lines, indent.tab_size)) : columns;
        const steady = doc.ready && !doc.blocked && this.segments.length > 0 && lines.length > 0 && text === this.text() && doc.built === doc.readonly;
        doc.blocked = null;
        doc.ready = true;
        doc.built = doc.readonly;
        if (steady) {
          this.dropOld();
          this.arrange(diffLines(doc.left, lines));
          cx.timer.after(400, (cx) => this.settle(cx));
        } else this.build(lines, cx);
        this.shrink(cx);
        const top = this.layout.blocks[0];
        this.at = undefined;
        if (first) this.revealColumn(0, cx);
        if (first) this.reveal(top ? Math.min(top.leftRow, top.rightRow) : 0, cx, top ? 6 : 0);
        this.watch(doc, cx);
      } catch (e) {
        if (this.doc === doc) doc.blocked = /valid UTF-8/.test(git.message(e)) ? BINARY : `This file can't be shown: ${git.message(e)}`;
      } finally {
        doc.loading = false;
        if (this.doc === doc && doc.again) { doc.again = false; this.load(doc, cx); }
        cx.notify();
      }
    });
  }

  async gauge(cx, text, tab) {
    const lines = splitLines(text);
    let most = 0;
    for (let at = 0; at < lines.length; at += SLICE) {
      most = Math.max(most, mostColumns(lines.slice(at, at + SLICE), tab));
      if (lines.length > SLICE) await cx.sleep(0);
    }
    return most;
  }

  recheck(cx) {
    const doc = this.doc;
    if (!doc?.ready || doc.loading || doc.saving || doc.group === "staged" || doc.group === "commit" || doc.on || doc.large) return;
    doc.loading = true;
    cx.spawn(async (cx) => {
      let moved = false;
      try { moved = await readTextFile(git.join(doc.root, doc.path)) !== (doc.missed ? doc.missed.text : doc.disk); }
      catch { moved = false; }
      finally { doc.loading = false; }
      if (this.doc === doc && (moved || doc.again)) { doc.again = false; this.load(doc, cx); }
    });
  }

  watch(doc, cx) {
    if (doc.on || this.watching?.root === doc.root) return;
    this.watching?.pending?.cancel();
    const watch = this.watching = { root: doc.root };
    cx.spawn(async (cx) => {
      try {
        while (this.watching === watch) {
          watch.pending = watchFolder(watch.root);
          const paths = await watch.pending, now = this.doc;
          if (!now || now.root !== watch.root) continue;
          const file = git.join(now.root, now.path);
          if (paths.some((p) => p === file || p === watch.root || /\/\.git\/(index|HEAD)$/.test(p) || /\/\.git\/worktrees\/[^/]+\/(index|HEAD)$/.test(p))) this.load(now, cx);
        }
      } catch {
        if (this.watching === watch) this.watching = { root: doc.root };
      }
    });
  }

  make(text, readonly, options = {}) {
    const t = theme(), family = settings().font_family;
    return EditorState.new({
      language: language(this.doc.path), value: text, readonly, line_numbers: false, folding: false, soft_wrap: false,
      ...(family ? { font_family: family } : {}), font_size: this.size(), ...this.doc.indent,
      syntax: {
        keyword: t.ansi5, string: t.ansi2, "string.escape": t.ansi6, comment: t.muted, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6, boolean: t.ansi1,
        variable: t.foreground, operator: t.ansi6, punctuation: t.muted, heading: t.ansi5, list: t.ansi5, code: t.ansi2, quote: t.muted, link: t.ansi4, strong: t.ansi3, emphasis: t.ansi6,
      },
      ...options,
    });
  }

  size() { return Number(settings()?.font_size) || 13; }
  row() {
    const zoom = Number(settings()?.zoom) || 1;
    return Math.round(Math.ceil(this.size() * 1.55) * zoom) / zoom;
  }

  countOf(s) { return s.lines.length; }
  lines() { return this.all ??= this.segments.flatMap((s) => s.lines); }
  text() { return this.joined ??= this.lines().join("\n"); }
  fresh() { this.all = null; this.joined = null; }

  dropOld() {
    for (const view of this.old) view.state.release();
    this.old = [];
    this.shownOld = [];
  }

  drop() {
    for (const s of this.segments) s.state?.release();
    this.dropOld();
  }

  piece(lines, soft) {
    return { id: `${Date.now()}-${Math.random()}`, lines, soft, blank: lines.length === 1 && lines[0] === "", touched: false, state: null, text: null };
  }

  open(segment) {
    if (segment.state) return;
    segment.text = segment.lines.join("\n");
    segment.state = this.make(segment.text, Boolean(this.doc.readonly));
    segment.state.on("change", (_e, cx) => this.typed(segment, cx));
    segment.state.on("focus", () => { this.active = segment; this.pointed = { side: "right", of: segment }; });
    segment.state.on("blur", (_e, cx) => {
      if (this.active === segment) this.active = null;
      cx.timer.after(400, (cx) => this.settle(cx));
    });
  }

  build(lines, cx) {
    const doc = this.doc;
    this.palette = paletteOf();
    doc.indent = indentOf((lines.length ? lines : doc.left).slice(0, 500).join("\n"));
    if (this.segments.length) doc.columns = this.widest();
    this.drop();
    const hunks = diffLines(doc.left, lines);
    this.segments = segmentsOf(lines, hunks).map((part) => this.piece(part, false));
    this.fresh();
    this.active = null;
    this.arrange(hunks);
  }

  recolor(cx) {
    if (!this.doc?.ready || this.doc.blocked || !this.layout || this.palette === paletteOf()) return;
    this.dropMini();
    this.build(this.lines(), cx);
    cx.notify();
  }

  dropMini() {
    for (const tile of this.mini?.values() ?? []) tile.state.release();
    this.mini = null;
  }

  gone() { return this.doc.disk === null && !this.lines().length; }

  shrink(cx, spare = 0) {
    if (!this.doc?.ready || this.doc.blocked || !this.layout || (this.width && !this.mapped())) return false;
    const { runs, segments, rows, blocks } = this.layout, tab = this.doc.indent?.tab_size, old = this.gone(), size = this.mapSize(this.row());
    const lines = old ? this.doc.left : this.lines(), counts = old ? runs.map((r) => r.count) : this.segments.map((s) => this.countOf(s)), starts = old ? runs.map((r) => r.row) : segments;
    this.mini ??= new Map();
    let moved = false;
    for (const i of tilesOf(miniView({ ...size, view: size.view || UNKNOWN }), rows, TILE, spare)) {
      const tile = this.mini.get(i);
      if (tile?.of === blocks) continue;
      const text = miniText(lines, counts, starts, rows, tab, i * TILE, Math.min(rows, (i + 1) * TILE));
      if (tile?.text !== text) moved = true;
      if (!tile) this.mini.set(i, { state: this.make(text, true, { font_size: MINI_FONT, tab_size: 16, hard_tabs: false }), text, of: blocks });
      else {
        if (tile.text !== text) tile.state.set_value(text);
        Object.assign(tile, { text, of: blocks });
      }
      if (spare && moved) break;
    }
    if (moved) {
      for (const i of [...this.mini.keys()].slice(0, Math.max(0, this.mini.size - MOST_TILES))) { this.mini.get(i).state.release(); this.mini.delete(i); }
      cx.notify();
    }
    return moved;
  }

  arrange(hunks) {
    this.hunks = hunks;
    this.layout = layoutRows(this.doc.left.length, this.segments.map((s) => this.countOf(s)), hunks);
    this.columns = null;
    if (this.words.size > MOST_KEPT) this.words = new Map();
    const { runs } = this.layout;
    this.old = this.old.filter((view) => {
      if (runs.some((run) => view.line >= run.line && view.line + view.count <= run.line + run.count)) return true;
      view.state.release();
      return false;
    });
    this.fit();
  }

  wanted() {
    const { from, to } = this.near(this.row()), here = { from: from - AHEAD, to: to + AHEAD };
    return this.aim ? [here, this.aim] : [here];
  }

  fit() {
    if (!this.layout) return false;
    const ranges = this.wanted(), shown = [];
    let moved = false;
    for (const range of ranges) {
      if (this.fitNew(range, ranges.filter((r) => r !== range))) moved = true;
      this.fitOld(range, shown);
    }
    if (shown.length !== this.shownOld.length || shown.some((now, i) => now.view !== this.shownOld[i].view || now.row !== this.shownOld[i].row)) moved = true;
    this.shownOld = shown;
    if (moved) this.trim(ranges);
    return moved;
  }

  fitOld({ from, to }, shown, quiet = false) {
    for (const run of this.layout.runs) {
      const held = quiet && this.shownOld.find((s) => s.view === this.pointed?.of)?.view;
      if (held && held.line >= run.line && held.line < run.line + run.count) continue;
      const start = Math.max(0, from - run.row), end = Math.min(run.count, to - run.row);
      if (end <= start) continue;
      const low = run.line + start, high = run.line + end, last = run.line + run.count;
      let view = this.old.find((v) => v.line >= run.line && v.line + v.count <= last && v.line <= low && v.line + v.count >= high);
      if (!view) {
        const part = windowOf(run.count, start, end, SPAN);
        this.old.unshift(view = this.makeOld(run.line + part.start, part.end - part.start));
      }
      if (!shown.some((s) => s.view === view)) shown.push({ view, row: run.row + view.line - run.line });
    }
  }

  rest(cx) {
    const top = this.scroll.offset().y, still = top === this.restTop;
    this.restTop = top;
    if (!still || this.aim || !this.layout || !this.doc?.ready || this.doc.blocked) return;
    const { from, to } = this.near(this.row()), range = { from: from - REST, to: to + REST }, had = this.old.length, [first] = this.old;
    if (!this.fitNew(range, [], true)) {
      this.fitOld(range, [], true);
      if (this.old.length === had && this.old[0] === first) { this.shrink(cx, 1); return; }
    }
    this.fit();
    cx.notify();
  }

  free(i, { from, to }, others, quiet) {
    const s = this.segments[i], row = this.layout.segments[i];
    if (s.touched || (s.state && others.some((r) => row < r.to && row + this.countOf(s) > r.from))) return false;
    if (s !== this.active) return true;
    if (quiet) return false;
    const { start, end } = s.state.selected_range(), at = row + lineOf(s.text, start);
    return start === end && at >= from && at < to;
  }

  fitNew(range, others, quiet = false) {
    const rows = this.layout.segments, next = [], gone = [];
    let made = false, focus = null;
    for (let i = 0; i < this.segments.length;) {
      const group = [this.segments[i]];
      if (this.free(i, range, others, quiet)) while (this.segments[i + group.length]?.soft && this.free(i + group.length, range, others, quiet)) group.push(this.segments[i + group.length]);
      let total = 0, low = Infinity, high = 0, held = false;
      group.forEach((s, k) => {
        const start = Math.max(0, range.from - rows[i + k]), end = Math.min(this.countOf(s), range.to - rows[i + k]);
        if (end > start) { low = Math.min(low, total + start); high = total + end; }
        total += this.countOf(s);
      });
      i += group.length;
      let at = 0;
      for (const s of group) { if (s.state && low >= at && high <= at + this.countOf(s)) held = true; at += this.countOf(s); }
      if (high <= low || held) { next.push(...group); continue; }
      const { start, end } = windowOf(total, low, high, SPAN);
      if (group.length === 1 && (group[0].state || (start === 0 && end === total))) {
        if (!group[0].state) { this.open(group[0]); made = true; }
        next.push(group[0]);
        continue;
      }
      const lines = group.flatMap((s) => s.lines), cuts = [...new Set([0, start, end, total])];
      const pieces = cuts.slice(1).map((to, k) => this.piece(lines.slice(cuts[k], to), k > 0 || group[0].soft)), shown = pieces[cuts.indexOf(start)];
      this.open(shown);
      if (group.includes(this.active)) {
        const { text, state } = this.active, offset = state.selected_range().start, line = lineOf(text, offset);
        const above = group.slice(0, group.indexOf(this.active)).reduce((n, s) => n + this.countOf(s), 0) + line - start;
        focus = { segment: shown, at: lineStart(shown.text, above) + offset - lineStart(text, line) };
      }
      gone.push(...group);
      next.push(...pieces);
    }
    if (!gone.length) return made;
    this.segments = next;
    Object.assign(this.layout, layoutRows(this.doc.left.length, next.map((s) => this.countOf(s)), this.hunks));
    if (focus) {
      const { segment, at } = focus;
      segment.range = { start: at, end: at };
      segment.state.set_selected_range(segment.range);
      this.active = segment;
      this.pointed = { side: "right", of: segment };
      segment.state.focus();
    }
    for (const s of gone) { s.state?.release(); s.state = null; }
    return true;
  }

  trim(ranges) {
    const far = (row, count) => !spansOf(ranges, row, Math.max(1, count)).length;
    const open = this.segments.filter((s, i) => s.state && !s.touched && s !== this.active && far(this.layout.segments[i], this.countOf(s)));
    for (const s of open.slice(0, Math.max(0, open.length - MOST_OPEN))) { s.state.release(); s.state = null; }
    const spare = this.old.filter((view) => view !== this.pointed?.of && !this.shownOld.some((s) => s.view === view)), extra = new Set(spare.slice(MOST_OPEN));
    for (const view of extra) view.state.release();
    this.old = this.old.filter((view) => !extra.has(view));
  }

  makeOld(line, count) {
    const view = { id: `${Date.now()}-${Math.random()}`, line, count, state: this.make(this.doc.left.slice(line, line + count).join("\n"), true) };
    view.state.on("focus", () => { this.pointed = { side: "left", of: view }; });
    return view;
  }

  place() {
    const p = this.pointed;
    if (!p || !this.layout) return null;
    if (p.side === "left") {
      const view = this.old.includes(p.of) ? p.of : null, run = view && this.layout.runs.find((r) => view.line >= r.line && view.line < r.line + r.count);
      if (!run) return null;
      const line = view.line + lineOf(view.state.value(), view.state.selected_range().start);
      return { side: "left", line, row: run.row + line - run.line, text: this.doc.left[line] ?? "" };
    }
    const i = this.segments.indexOf(p.of);
    if (i < 0 || !p.of.state) return null;
    const within = lineOf(p.of.text, p.of.state.selected_range().start), above = this.segments.slice(0, i).reduce((n, s) => n + this.countOf(s), 0);
    return { side: "right", line: above + within, row: this.layout.segments[i] + within, text: p.of.lines[within] ?? "" };
  }

  point(cx) {
    const doc = this.doc, at = doc?.ready && !doc.blocked ? this.place() : null;
    const spot = at && `${at.side} ${at.line}`;
    if (spot && spot !== this.stood) { this.stood = spot; this.finder.moved(cx); }
    this.finder.keepUp(cx);
    this.spot = at;
    this.blame.look(cx, at && JSON.stringify([doc.key, at.side, at.line, this.turn ?? 0, doc.around?.seen ?? ""]), () => ({ cwd: doc.root, on: doc.on, line: at.line + 1, ...this.blamed(at.side) }));
  }

  searchable() { return Boolean(this.doc?.ready && !this.doc.blocked && this.layout); }

  split() { return this.beside && this.width >= NARROW; }

  rowAt(side, line) {
    if (side === "right") return this.rowOf(line);
    const run = this.layout.runs.find((r) => line >= r.line && line < r.line + r.count);
    return run ? run.row + line - run.line : 0;
  }

  standing() {
    const { from, to } = this.near(this.row()), at = this.place();
    return at && at.row >= from && at.row < to ? at.row : Math.max(0, from);
  }

  picked() {
    const at = this.place(), state = this.pointed?.of.state;
    if (!at || !state) return null;
    const { start, end } = state.selected_range(), all = state.value(), text = all.slice(start, end);
    if (!text || text.includes("\n")) return null;
    const from = start - lineStart(all, lineOf(all, start));
    return { side: at.side, line: at.line, start: from, end: from + text.length, text };
  }

  showHit({ side, line, start, end }, cx) {
    const text = (side === "left" ? this.doc.left : this.lines())[line] ?? "", tab = this.doc.indent?.tab_size, step = this.size() * CHAR;
    const from = columnsOf(text.slice(0, start), tab), to = columnsOf(text.slice(0, end), tab), left = this.across.offset().x, room = this.across.viewport_size().width;
    if (room > 0 && (from * step < left || (to + 2) * step > left + room)) this.revealColumn((to + 2) * step <= room ? 0 : from, cx);
    this.reveal(this.rowAt(side, line), cx, 6);
  }

  stand({ side, line, start, end }) {
    let first = 0, of = null;
    if (side === "left") {
      of = this.old.find((view) => line >= view.line && line < view.line + view.count);
      first = of?.line ?? 0;
    } else for (const s of this.segments) {
      const count = this.countOf(s);
      if (line < first + count) { of = s; break; }
      first += count;
    }
    if (!of?.state) return false;
    const at = lineStart(of.state.value(), line - first), range = { start: at + start, end: at + end };
    if (side === "right") of.range = range;
    of.state.set_selected_range(range);
    of.state.focus();
    return true;
  }

  arrive() {
    const here = focused(), pane = here?.pane;
    if (!pane || pane === this.pane) return;
    this.pane = pane;
    if (here.space === this.space && !this.finder.typing && panes().some((p) => p.pane === pane && p.mod === MOD)) this.back();
  }

  back() {
    const state = this.pointed?.of.state;
    if (state && this.place()) state.focus();
    else this.handle.focus();
  }

  blamed(side) {
    const doc = this.doc, commit = doc.group === "commit";
    if (side === "left") return { path: doc.from ?? doc.path, ...(commit ? { rev: doc.parent } : doc.group === "staged" ? { rev: "HEAD" } : { text: doc.leftRaw }) };
    if (doc.group === "changes" && !doc.dirty && doc.disk?.length > LONG_TEXT) return { path: doc.path };
    return { path: doc.path, ...(commit ? { rev: doc.hash } : { text: doc.dirty ? fromLf(this.text(), doc.eol) : doc.disk }) };
  }

  mapped() { return this.width >= MINI_LEAST; }
  codeWidth() { return this.width - RULER - (this.mapped() ? MINI_WIDTH : 0); }

  measure(size, gutter, beside) {
    const at = this.spot;
    if (!at || !this.blame.found || (at.side === "left" && !beside)) return null;
    const text = at.text.replaceAll("\t", " ".repeat(this.doc.indent?.tab_size ?? 4));
    const free = ((this.codeWidth() - MIDDLE) / (beside ? 2 : 1) - gutter - text.length * size * 0.6) / size;
    return { ...at, text, short: free < BLAME_SHORT, fits: free >= BLAME_LEAST };
  }

  blameLabel(id, t, options) {
    return this.blame.label(id, t, { ...options, open: (root, file) => git.openDiff(root, this.doc.on, file) });
  }

  inline(side, t, size, H, gutter, beside) {
    const at = this.measure(size, gutter, beside);
    if (at?.side !== side || !at.fits) return null;
    const low = at.row * H - this.scroll.offset().y > this.scroll.viewport_size().height / 2;
    return h_flex().absolute().left(0).w((this.codeWidth() - MIDDLE) / (beside ? 2 : 1) - gutter).top(at.row * H).h(H).items_center().text_size(size).line_height(`${H}px`).whitespace_nowrap()
      .child(div().flex_none().opacity(0).font_family(settings().font_family ?? "JetBrains Mono").child(at.text)).child(div().flex_1().min_w(0).pl(size * 2).pr(8).child(this.blameLabel(`sc-blame-${side}`, t, { short: at.short, anchor: low ? "bottom_left" : "top_left" })));
  }

  settle(cx) {
    if (this.active || !this.doc?.ready || this.doc.readonly) return;
    const lines = this.lines(), now = [];
    let at = 0;
    this.segments.forEach((s, i) => { if (i && !s.soft) now.push(at); at += this.countOf(s); });
    if (now.join() === splitPoints(this.hunks, lines.length).join() && this.segments.every((s) => this.countOf(s))) return;
    this.build(lines, cx);
    cx.notify();
  }

  typed(segment, cx) {
    const doc = this.doc;
    if (!doc?.ready || !segment.state || !this.segments.includes(segment)) return;
    const value = segment.state.value();
    if (value === segment.text) return;
    segment.text = value;
    segment.lines = value === "" && !segment.blank ? [] : splitLines(value);
    segment.columns = null;
    segment.touched = true;
    this.fresh();
    doc.dirty = this.text() !== this.saved();
    const turn = this.turn = (this.turn ?? 0) + 1;
    this.arrange(diffLines(doc.left, this.lines()));
    cx.timer.after(600, () => { if (turn === this.turn) this.stash(); });
    this.chase(cx);
    cx.notify();
  }

  saved() { return this.doc.disk == null ? null : toLf(this.doc.disk, this.doc.eol); }

  stash() {
    const doc = this.doc;
    if (!doc?.ready) return;
    if (doc.dirty) this.drafts.set(doc.key, { text: this.text(), disk: doc.disk });
    else if (!this.drafts.delete(doc.key)) return;
    localStorage.setItem("drafts", JSON.stringify([...this.drafts]));
  }

  save(cx, expected) {
    const doc = this.doc;
    if (!doc?.ready || doc.readonly || doc.saving || (!doc.dirty && expected === undefined)) return { done: true, ok: !doc?.dirty };
    const text = this.text(), raw = fromLf(text, doc.eol);
    doc.saving = true;
    const task = { done: false, ok: false };
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(git.join(doc.root, doc.path), raw, expected === undefined ? doc.disk : expected);
        doc.disk = raw;
        doc.missed = null;
        if (this.doc === doc) { doc.dirty = this.text() !== text; this.stash(); }
        else { this.drafts.delete(doc.key); localStorage.setItem("drafts", JSON.stringify([...this.drafts])); }
        git.changed(doc.root, doc.on);
        task.ok = true;
      } catch (e) {
        const now = await readTextFile(git.join(doc.root, doc.path)).catch(() => undefined);
        if (now !== undefined && now !== doc.disk) doc.missed = { text: now };
        else notify({ title: `Couldn't save “${git.base(doc.path)}”`, body: git.message(e), level: "error" });
      } finally {
        doc.saving = false;
        task.done = true;
        cx.notify();
      }
    });
    return task;
  }

  reload(cx) {
    const doc = this.doc;
    doc.dirty = false;
    doc.missed = null;
    doc.disk = undefined;
    this.drafts.delete(doc.key);
    localStorage.setItem("drafts", JSON.stringify([...this.drafts]));
    this.load(doc, cx);
  }

  revert(block, cx) {
    const doc = this.doc, { a, an, b, bn } = block.hunk, old = doc.left.slice(a, a + an), clean = !doc.dirty;
    if (doc.readonly || !this.hunks.includes(block.hunk)) return;
    let start = 0;
    const segment = this.segments.find((s) => {
      const count = this.countOf(s);
      if (bn ? b >= start && b + bn <= start + count && count : b >= start && b <= start + count) return true;
      start += count;
      return false;
    });
    if (segment) this.open(segment);
    if (segment && !(old.length === 1 && old[0] === "" && !this.countOf(segment))) {
      const edit = revertEdit(segment.text, this.countOf(segment), b - start, bn, old);
      segment.state.set_selected_range({ start: edit.start, end: edit.end });
      segment.state.replace(edit.insert);
      this.typed(segment, cx);
    } else {
      const lines = replaceHunk(this.lines(), b, bn, old);
      this.build(lines, cx);
      doc.dirty = this.text() !== this.saved();
    }
    if (clean) this.save(cx);
    cx.notify();
  }

  stageHunk(block, cx) {
    const doc = this.doc, { a, an, b, bn } = block.hunk;
    if (doc.saving || doc.staging || !this.hunks.includes(block.hunk)) return;
    const staged = doc.group === "staged", raw = staged ? doc.disk : doc.leftRaw, eol = staged ? doc.eol : doc.leftEol;
    const next = staged ? replaceHunk(this.lines(), b, bn, doc.left.slice(a, a + an)) : replaceHunk(doc.left, a, an, this.lines().slice(b, b + bn));
    if (raw === null || eol === "mixed") return;
    doc.staging = true;
    cx.spawn(async (cx) => {
      try {
        await git.writeIndex(doc.root, doc.on, doc.path, doc.entry, fromLf(next.join("\n"), eol));
        git.changed(doc.root, doc.on);
      } catch (e) { notify({ title: staged ? "Couldn't unstage this change" : "Couldn't stage this change", body: explain(git.message(e)), level: "error" }); }
      finally { doc.staging = false; if (this.doc === doc) this.load(doc, cx); cx.notify(); }
    });
  }

  stageFile(cx) {
    const doc = this.doc, staged = doc.group === "staged";
    cx.spawn(async (cx) => {
      try {
        if (doc.dirty) {
          const task = this.save(cx);
          while (!task.done) await cx.sleep(30);
          if (!task.ok) return;
        }
        await (staged ? git.unstage : git.stage)(doc.root, doc.on, [doc.path]);
        git.changed(doc.root, doc.on);
      } catch (e) { notify({ title: staged ? "Couldn't unstage it" : "Couldn't stage it", body: explain(git.message(e)), level: "error" }); }
      finally { if (this.doc === doc) this.load(doc, cx); cx.notify(); }
    });
  }

  step(by, cx) {
    const blocks = this.layout?.blocks ?? [];
    if (!blocks.length) return;
    this.at = this.at === undefined || this.at >= blocks.length ? (by > 0 ? 0 : blocks.length - 1) : (this.at + by + blocks.length) % blocks.length;
    this.reveal(Math.min(blocks[this.at].leftRow, blocks[this.at].rightRow), cx, 6);
    cx.notify();
  }

  reveal(row, cx, around = 1) {
    this.marker = Math.max(0, row - around);
    this.markerRows = around * 2 + 1;
    const rows = Math.ceil((this.scroll.viewport_size().height || UNKNOWN) / this.row()) + around + SPARE;
    this.lookAt(row - rows, row + rows);
    cx.timer.after(0, (cx) => { this.scroll.scroll_to_item(0); cx.notify(); });
    cx.timer.after(60, (cx) => { this.scroll.scroll_to_item(0); cx.notify(); });
  }

  lookAt(from, to) {
    this.aim = { from: Math.floor(from), to: Math.ceil(to), until: Date.now() + SOON };
    this.fit();
  }

  revealColumn(column, cx) {
    this.edge = Math.max(0, column - 4);
    cx.timer.after(0, (cx) => { this.across.scroll_to_item(0); cx.notify(); });
    cx.timer.after(60, (cx) => { this.across.scroll_to_item(0); cx.notify(); });
  }

  chase(cx) {
    const s = this.active;
    if (!s?.state || !this.layout || window()?.active === false) return;
    const { start, end } = s.state.selected_range(), was = s.range;
    if (was?.start === start && was.end === end) return;
    s.range = { start, end };
    if (!was) return;
    const caret = start !== was.start ? start : end, row = this.layout.segments[this.segments.indexOf(s)] + lineOf(s.text, caret), H = this.row();
    const column = columnsOf(s.text.slice(s.text.lastIndexOf("\n", caret - 1) + 1, caret), this.doc.indent?.tab_size), step = this.size() * CHAR;
    const from = this.across.offset().x, room = this.across.viewport_size().width;
    if (column * step < from || (column + 2) * step > from + room) { this.revealColumn(column, cx); cx.notify(); }
    const top = this.scroll.offset().y, height = this.scroll.viewport_size().height;
    if (row * H >= top && (row + 1) * H <= top + height) return;
    this.reveal(row, cx, 0);
    cx.notify();
  }

  take(cx) {
    const open = shared(`${MOD}.open`)?.[this.space], asked = shared(`${MOD}.history`)?.[this.space], change = shared(`${MOD}.changed`), r = shared(`${MOD}.discard`);
    const waiting = (asked && asked.at !== this.askedAt) || (open && open.at !== this.openedAt) || (change && change.at !== this.seen) || (r && r.owner === this.id && r.at !== this.taken);
    if (!waiting || this.taking) return;
    this.taking = true;
    cx.spawn(async (cx) => { await cx.sleep(0); this.taking = false; this.handleRequests(cx); cx.notify(); });
  }

  handleRequests(cx) {
    this.ask(cx);
    this.follow(cx);
    const doc = this.doc, change = shared(`${MOD}.changed`);
    if (doc && change && change.at !== this.seen) {
      this.seen = change.at;
      if (change.root === doc.root && git.wasDiscarded(change, doc.path) && doc.dirty) this.reload(cx);
      else if (change.root === doc.root) this.load(doc, cx);
    }
    const r = shared(`${MOD}.discard`);
    if (!r || r.owner !== this.id || r.at === this.taken) return;
    this.taken = r.at;
    cx.spawn(async () => {
      try { await git.discard(r.root, r.on, git.heldFiles(r.held)); }
      catch (e) { notify({ title: "Couldn't discard it", body: explain(git.message(e)), level: "error" }); }
    });
  }

  numbers(first, count, t, size, H) {
    return div().text_right().font_family(settings().font_family ?? "JetBrains Mono").text_size(size).line_height(`${H}px`).text_color(t.muted).child(Array.from({ length: count }, (_, i) => first + i).join("\n"));
  }

  widest() {
    const tab = this.doc.indent?.tab_size;
    return this.columns ??= this.segments.reduce((most, s) => (s.touched ? Math.max(most, s.columns ??= mostColumns(s.lines, tab)) : most), this.doc.columns ?? 0);
  }

  rowOf(line) {
    let first = 0;
    for (let i = 0; i < this.segments.length; i++) {
      const count = this.countOf(this.segments[i]);
      if (line < first + count) return this.layout.segments[i] + line - first;
      first += count;
    }
    return 0;
  }

  near(H) {
    const top = this.scroll.offset().y / H, rows = this.scroll.viewport_size().height / H;
    return { from: Math.floor(top), to: Math.ceil(top + Math.max(rows, 1)) };
  }

  keepUp(cx) {
    if (!this.layout || !this.drawn) return;
    const { from, to } = this.near(this.row());
    if (this.aim && ((from >= this.aim.from && to <= this.aim.to) || Date.now() > this.aim.until)) this.aim = null;
    this.shrink(cx);
    if (this.fit() || this.scroll.offset().y !== this.shownTop || this.scroll.viewport_size().height !== this.shownView) cx.notify();
  }

  soon(cx) {
    if (this.following) return;
    this.following = true;
    cx.timer.after(0, (cx) => { this.following = false; this.keepUp(cx); });
  }

  scrollTo(y, cx) {
    const H = this.row();
    this.marker = y / H;
    this.markerRows = this.scroll.viewport_size().height / H;
    this.lookAt(this.marker - SPARE, this.marker + this.markerRows + SPARE);
    cx.notify();
    cx.timer.after(0, (cx) => { this.scroll.scroll_to_item(0); cx.notify(); this.soon(cx); });
  }

  mapSize(H) {
    const zoom = Number(settings()?.zoom) || 1, rows = this.layout.rows;
    return { rows, row: H, mini: Math.max(1, Math.round(MINI_ROW * zoom)) / zoom, content: (rows + TAIL) * H, view: this.scroll.viewport_size().height, top: this.scroll.offset().y };
  }

  changes() {
    const { blocks } = this.layout;
    if (this.changed?.of !== blocks) this.changed = { of: blocks, ...changedRows(blocks), gone: goneRows(blocks) };
    return this.changed;
  }

  minimap(t, H) {
    const size = this.mapSize(H), map = miniView(size), { mini } = size, zoom = Number(settings()?.zoom) || 1;
    const { added, removed, gone } = this.changes(), old = this.gone();
    const bands = (ranges, color) => ranges.filter((r) => r.row < map.to && r.row + r.count > map.from).map((r) => div().absolute().left(0).right(0).top(r.row * mini - map.shift).h(r.count * mini).bg(color + MINI_BAND));
    const press = (e, cx) => {
      cx.stop_propagation();
      if (!e.local_position) return;
      const y = e.local_position.y / zoom, held = y >= map.top && y <= map.top + map.slider, top = held ? size.top : jumpTo(map, y, size);
      this.drag = { y: e.position.y / zoom, top, layout: this.layout };
      if (!held) this.scrollTo(top, cx);
    };
    const move = (e, cx) => {
      if (!this.drag) return;
      if (e.pressed_button !== "left" || this.drag.layout !== this.layout) { this.drag = null; cx.notify(); return; }
      this.scrollTo(dragTo(miniView(this.mapSize(this.row())), this.drag.top, e.position.y / zoom - this.drag.y), cx);
    };
    return div().id("sc-minimap").w(MINI_WIDTH).flex_none().h_full().relative().overflow_hidden().border_l(1).border_color(t.border)
      .children(old ? bands(removed, REMOVED) : [...bands(added, ADDED), ...bands(gone, REMOVED)])
      .children(tilesOf(map, size.rows, TILE).filter((i) => this.mini?.has(i)).map((i) => {
        const count = Math.min(size.rows, (i + 1) * TILE) - i * TILE;
        return div().id(`sc-mini-${i}`).absolute().left(4).right(0).top(i * TILE * mini - map.shift).h(count * mini).overflow_hidden()
          .child(Editor.new(this.mini.get(i).state).w_full().h((count * 2 + SPARE) * mini).text_size(MINI_FONT).line_height(`${mini}px`).font_family(settings().font_family ?? "JetBrains Mono"));
      }))
      .child(div().id("sc-minimap-hold").absolute().inset_0().cursor_default()
        .on_mouse_down("left", press).on_window_mouse_move(move).on_window_mouse_up("left", (_e, cx) => { if (this.drag) { this.drag = null; cx.notify(); } })
        .on_scroll_wheel((e, cx) => { cx.stop_propagation(); this.scrollTo(Math.min(map.most, Math.max(0, this.scroll.offset().y - e.delta.y / zoom)), cx); })
        .when(map.most > 0, (e) => e.child(div().id("sc-minimap-slider").absolute().left(0).right(0).top(map.top).h(map.slider).bg(t.foreground + (this.drag ? "30" : "18")).hover((s) => s.bg(t.foreground + "26")))));
  }

  ruler(t, H) {
    const strip = div().w(RULER).flex_none().h_full().relative().overflow_hidden(), bar = Scrollbar.vertical("sc-scroll").absolute().inset_0();
    if (this.mapped()) return strip.child(bar);
    const { content, view } = this.mapSize(H), changes = this.changes(), at = `${H}:${content}:${view}`;
    if (changes.at !== at) Object.assign(changes, { at, less: rulerMarks(changes.removed, H, content, view), more: rulerMarks(changes.added, H, content, view) });
    const marks = (list, color, left) => list.map((m) => div().absolute().left(left).w(RULER / 2).top(m.top).h(m.height).bg(color + RULER_MARK));
    return strip.border_l(1).border_color(t.border).children([...marks(changes.less, REMOVED, 0), ...marks(changes.more, ADDED, RULER / 2)]).child(bar);
  }

  wordsOf(hunk, lines) {
    const before = this.doc.left.slice(hunk.a, hunk.a + hunk.an), after = lines.slice(hunk.b, hunk.b + hunk.bn), key = JSON.stringify([before, after]);
    if (!this.words.has(key)) this.words.set(key, wordMarks(before, after));
    return this.words.get(key);
  }

  marked(side, size, H) {
    const right = side === "right", fresh = this.lines(), lines = right ? fresh : this.doc.left, out = [];
    for (const { block: { hunk, leftRow, rightRow } } of this.inView) {
      if (!hunk.an || !hunk.bn || hunk.an + hunk.bn > MOST_PAIRED) continue;
      const byLine = new Map();
      for (const mark of this.wordsOf(hunk, fresh)[side]) byLine.set(mark.line, [...(byLine.get(mark.line) ?? []), mark]);
      for (const [line, marks] of byLine) {
        if (out.length >= MOST_MARKED) return out;
        const row = right ? this.rowOf(hunk.b + line) : leftRow + line;
        if (!spansOf(this.drawn, row, 1).length) continue;
        out.push(this.behind(lines[(right ? hunk.b : hunk.a) + line] ?? "", marks, row, size, H, () => (right ? ADDED : REMOVED) + WORD));
      }
    }
    return out;
  }

  behind(text, marks, row, size, H, color) {
    return h_flex().absolute().left(INSET).top(row * H).h(H).items_center().whitespace_nowrap()
      .font_family(settings().font_family ?? "JetBrains Mono").text_size(size).line_height(`${H}px`).text_color(CLEAR)
      .children(piecesOf(text, marks).map((part) => div().flex_none().when(Boolean(part.mark), (e) => e.h(H).rounded(2).bg(color(part.mark))).child(part.text)));
  }

  foundIn(side, size, H) {
    const right = side === "right", lines = right ? this.lines() : this.doc.left, out = [];
    if (!this.finder.open || !this.finder.find) return out;
    let left = MOST_FOUND;
    const look = (row, line, count) => {
      for (const { start, end } of spansOf(this.drawn, row, count)) for (let at = start; at < end && left > 0; at++) {
        const here = line + at - row, text = lines[here] ?? "", marks = this.finder.marksOf(text).slice(0, left);
        if (!marks.length) continue;
        left -= marks.length;
        out.push(this.behind(text, marks, at, size, H, (mark) => (this.finder.isAt(side, here, mark.start) ? FOUND_AT : FOUND)));
      }
    };
    if (!right) for (const run of this.layout.runs) look(run.row, run.line, run.count);
    else {
      let first = 0;
      this.segments.forEach((s, i) => { look(this.layout.segments[i], first, this.countOf(s)); first += this.countOf(s); });
    }
    return out;
  }

  column(side, t, size, H, gutter, beside) {
    const { layout, doc, drawn } = this, right = side === "right", color = right ? ADDED : REMOVED, out = [], code = [...this.marked(side, size, H), ...this.foundIn(side, size, H)];
    const paint = (row, count, bg, key) => out.push(div().id(`sc-${side}-${key}`).absolute().left(0).right(0).top(row * H).h(count * H).when(Boolean(bg), (e) => e.bg(bg + LINE).child(div().absolute().left(0).top(0).w(gutter - 8).h_full().bg(bg + NUMBER))).when(!bg, (e) => e.child(hatch(t.dim + "66"))));
    const band = (row, count, bg, key) => spansOf(drawn, row, count).forEach(({ start, end }, i) => paint(start, end - start, bg, `${key}-${i}`));
    this.inView.forEach(({ block, i }) => {
      const count = right ? block.hunk.bn : block.hunk.an, row = right ? block.rightRow : block.leftRow, gap = right ? block.rightGap : block.leftGap;
      if (count) band(row, count, color, `band-${i}`);
      if (gap && spansOf(drawn, row + count, gap).length) paint(row + count, gap, null, `gap-${i}`);
    });
    const number = (row, count, first) => { for (const { start, end } of spansOf(drawn, row, count)) out.push(div().absolute().left(0).w(gutter).pr(10).top(start * H).h((end - start) * H).child(this.numbers(first + start - row, end - start, t, size, H))); };
    const place = (key, row, count, state) => code.push(div().id(`sc-${side}-${key}`).absolute().left(0).right(0).top(row * H).h(Math.max(1, count) * H).overflow_hidden()
      .child(Editor.new(state).w_full().h((count * 2 + SPARE) * H).text_size(size).line_height(`${H}px`).font_family(settings().font_family ?? "JetBrains Mono")));
    if (right) {
      let first = 1;
      this.segments.forEach((s, i) => {
        const count = this.countOf(s), row = layout.segments[i];
        number(row, count, first);
        if (s.state && (s === this.active || spansOf(drawn, row, Math.max(1, count)).length)) place(s.id, row, count, s.state);
        first += count;
      });
    } else {
      for (const run of layout.runs) number(run.row, run.count, run.line + 1);
      for (const { view, row } of this.shownOld) place(view.id, row, view.count, view.state);
    }
    if (right && doc.disk === null && doc.group !== "staged") out.push(div().absolute().top(8).left(gutter).text_color(t.dim).child("This file was deleted"));
    if (!right && !doc.left.length) out.push(div().absolute().top(8).left(gutter).text_color(t.dim).child("This file is new"));
    const blame = this.inline(side, t, size, H, gutter, beside);
    if (blame) code.push(blame);
    const step = size * CHAR;
    out.push(div().id(`sc-across-${side}`).absolute().left(gutter).right(0).top(0).bottom(0).overflow_scroll().track_scroll(this.across)
      .child(div().absolute().top(0).left(this.edge * step).w(step * 8).h(1))
      .child(div().relative().h_full().w(Math.ceil((this.widest() + 6) * step)).min_w("100%").children(code)));
    return div().flex_1().min_w(0).h_full().relative().overflow_hidden().children(out);
  }

  middle(t, H) {
    const { doc } = this, staged = doc.group === "staged", whole = !doc.left.length || doc.disk === null;
    const canStage = (staged || doc.group === "changes") && !whole && (staged ? doc.eol : doc.leftEol) !== "mixed" && doc.entry?.mode !== "120000";
    return div().w(MIDDLE).flex_none().h_full().relative().border_l(1).border_r(1).border_color(t.border).children(whole ? [] : this.inView.map(({ block, i }) =>
      h_flex().id(`sc-acts-${i}`).absolute().left(0).right(0).top(Math.min(block.leftRow, block.rightRow) * H).h(Math.max(22, H)).justify_center()
        .when(!doc.readonly, (e) => e.child(iconButton(`sc-revert-${i}`, "revert", "Revert this change", t, (cx) => this.revert(block, cx), { size: 21 })))
        .when(canStage, (e) => e.child(iconButton(`sc-hunk-${i}`, staged ? "minus" : "plus", staged ? "Unstage this change" : "Stage this change", t, (cx) => this.stageHunk(block, cx), { size: 21 })))));
  }

  turn(to) {
    if (to) git.openDiff(this.doc.root, this.doc.on, to);
  }

  turnButton(id, icon, tip, to, t) {
    const what = !to ? "" : to.group === "commit" ? `: ${to.short} ${to.subject}` : to.group === "staged" ? ": staged version" : ": current changes";
    return iconButton(id, icon, `${tip}${what}`, t, () => this.turn(to), { enabled: Boolean(to) });
  }

  header(t, crowded) {
    const doc = this.doc, staged = doc.group === "staged", blocks = this.layout?.blocks.length ?? 0;
    const name = git.base(doc.path), dir = git.folder(doc.path), path = git.join(doc.root, doc.path);
    return h_flex().h(38).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border).text_size(12.5)
      .child(image(fileIcon(doc.path)).size(15).flex_none())
      .child(div().id("sc-title").flex_none().max_w(340).truncate().font_medium().tooltip(path).child(name))
      .when(Boolean(doc.dirty), (e) => e.child(div().id("sc-dirty").size(8).flex_none().rounded(4).bg(t.foreground).tooltip("Not saved yet (⌘S)")))
      .child(div().flex_none().text_size(11.5).text_color(doc.over ? t.dim : statusColor(t, doc.status)).child(staged ? (doc.over ? "Nothing staged" : "Staged") : doc.group === "commit" ? `${statusWord[doc.status] ?? "Changed"} in ${doc.short}` : statusWord[doc.status] ?? ""))
      .when(Boolean(doc.large), (e) => e.child(div().flex_none().text_size(11.5).text_color(t.muted).child(doc.readonly)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(dir))
      .when(crowded, (e) => e.child(div().flex_none().max_w(240).min_w(0).text_size(11.5).child(this.blameLabel("sc-blame-top", t, { short: true, anchor: "top_right" }))))
      .when(doc.ready && !doc.blocked, (e) => e.child(div().flex_none().text_color(t.muted).child(blocks ? linesIn(blocks, "change", "changes") : "No changes")))
      .child(iconButton("sc-prev", "up", "Previous change (⌥⇧F5)", t, (cx) => this.step(-1, cx), { enabled: blocks > 0 }))
      .child(iconButton("sc-next", "down", "Next change (⌥F5)", t, (cx) => this.step(1, cx), { enabled: blocks > 0 }))
      .child(iconButton("sc-find", "search", `Find in this file (${keyLabel("main", "f")})`, t, (cx) => (this.finder.open ? this.finder.close(cx) : this.finder.show(cx)), { enabled: this.searchable() }))
      .child(this.turnButton("sc-older", "chevron-left", "Previous revision", doc.around?.previous, t))
      .child(this.turnButton("sc-newer", "chevron-right", "Next revision", doc.around?.next, t))
      .child(iconButton("sc-columns", "columns", this.beside ? "Hide the old version" : "Show the old version", t, (cx) => { this.beside = !this.beside; cx.notify(); }))
      .when(Boolean(this.editor) && doc.disk !== null, (e) => e.child(iconButton("sc-edit", "open", doc.group === "commit" ? "Open the file as it is now" : "Open in the editor", t, (cx) => git.openIfThere(cx, doc.root, doc.on, doc.path))))
      .when(doc.group === "changes", (e) => e.child(iconButton("sc-discard", "discard", doc.untracked ? "Delete this new file" : "Discard all changes in this file", t, () => askDiscard(this.id, doc.root, doc.on, [{ path: doc.path, untracked: doc.untracked }]), { enabled: blocks > 0 || doc.untracked })))
      .when(doc.group !== "commit" && !doc.over, (e) => e.child(iconButton("sc-stage", staged ? "minus" : "plus", staged ? "Unstage this file" : "Stage this file", t, (cx) => this.stageFile(cx))))
      .when(!doc.readonly && Boolean(doc.ready), (e) => e.child(iconButton("sc-save", "check", "Save (⌘S)", t, (cx) => this.save(cx), { enabled: Boolean(doc.dirty) })));
  }

  notice(t) {
    const doc = this.doc, gone = doc.missed.text === null;
    const button = (id, label, act) => div().id(id).px(10).py(3).rounded(6).border_1().border_color(t.input).bg(t.raised).cursor_pointer().hover((s) => s.opacity(0.85)).on_click((_e, cx) => act(cx)).child(label);
    return h_flex().flex_none().px(12).py(6).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border).text_size(12)
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(gone ? "This file was deleted while you were editing it." : "This file changed on disk while you were editing it."))
      .child(button("sc-reload", gone ? "Drop my edits" : "Use the file on disk", (cx) => this.reload(cx)))
      .child(button("sc-force", "Save my version", (cx) => this.save(cx, doc.missed.text)));
  }

  slides(t, size, gutter, beside) {
    const side = (this.codeWidth() - MIDDLE) / (beside ? 2 : 1), width = side - gutter;
    if (!(width > 0) || (this.widest() + 6) * size * CHAR <= width) return null;
    const bar = (name) => div().ml(gutter).w(width).h_full().flex_none().relative().child(Scrollbar.horizontal(`sc-across-${name}`).mode("always").viewport_from_layout().absolute().inset_0());
    return h_flex().h(BAR).w_full().flex_none().overflow_hidden().border_t(1).border_color(t.border)
      .when(beside, (e) => e.child(bar("left"))).child(div().w(MIDDLE).flex_none()).child(bar("right"));
  }

  render(cx) {
    this.take(cx);
    const t = theme(), doc = this.doc, size = this.size(), H = this.row();
    const root = v_flex().id("sc-diff").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13).track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape" || !this.finder.open) return;
        this.finder.close(cx);
        cx.stop_propagation();
      })
      .on_size_change((s, cx) => { this.width = s.width / (Number(settings()?.zoom) || 1); cx.notify(); this.soon(cx); });
    const say = (text) => div().flex_1().flex().items_center().justify_center().p(24).text_color(t.dim).child(text);
    if (!doc) return root.child(say(this.none ?? "Pick a file under Changes"));
    const digits = doc.ready && this.layout ? String(Math.max(doc.left.length, this.lines().length)).length : 0, gutter = Math.ceil(Math.max(3, digits) * size * 0.62) + 20;
    const beside = this.split(), crowded = this.measure(size, gutter, beside)?.fits === false;
    root.child(this.header(t, crowded));
    if (doc.missed && doc.dirty) root.child(this.notice(t));
    if (doc.blocked) return root.child(say(doc.blocked));
    if (!doc.ready || !this.layout) return root.child(say("Loading…"));
    const height = this.layout.rows * H;
    const drawn = this.drawn = this.wanted(), touches = (from, to) => drawn.some((r) => from < r.to && to > r.from);
    this.inView = [];
    this.layout.blocks.forEach((block, i) => { if (touches(Math.min(block.leftRow, block.rightRow), Math.max(block.leftRow + block.hunk.an, block.rightRow + block.hunk.bn, block.leftRow + 1))) this.inView.push({ block, i }); });
    const slides = this.slides(t, size, gutter, beside);
    const columns = h_flex().w_full().h(height).items_start();
    if (beside) columns.child(this.column("left", t, size, H, gutter, beside));
    columns.child(this.middle(t, H)).child(this.column("right", t, size, H, gutter, beside));
    this.shownTop = this.scroll.offset().y;
    this.shownView = this.scroll.viewport_size().height;
    return root.child(h_flex().flex_1().min_h(0).items_stretch()
      .on_window_mouse_move((e, cx) => { if (e.pressed_button === "left" && !this.drag) this.soon(cx); })
      .child(v_flex().flex_1().min_w(0).h_full()
      .child(div().flex_1().min_h(0).w_full().relative().on_scroll_wheel((_e, cx) => this.soon(cx))
      .child(div().id("sc-scroll").absolute().inset_0().overflow_scroll().track_scroll(this.scroll)
        .child(div().absolute().left(0).w(1).top(this.marker * H).h((this.markerRows ?? 1) * H))
        .child(columns).child(div().h(H * TAIL)))
      .when(this.finder.open, (e) => e.child(this.finder.box(t, this.width - (this.mapped() ? MINI_WIDTH : 0) - RULER - 24))))
      .when(Boolean(slides), (e) => e.child(slides)))
      .when(this.mapped(), (e) => e.child(this.minimap(t, H)))
      .child(this.ruler(t, H)));
  }
}
