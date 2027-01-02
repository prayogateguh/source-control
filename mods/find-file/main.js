import { View, div, image, svg } from "gpui-kit";
import { Input, InputState, ScrollHandle, Scrollbar, h_flex, v_flex } from "gpui-base";
import { agents, closeOverlay, hc, home, props, run, spaces, theme } from "herdr";
import * as files from "./files.js";
import { base, folder, order, parseQuery, score } from "./match.js";
import { arrange, fresh, step, tabs } from "./places.js";
import { fileIcon } from "./ui.js";

const ROW = 32, MOST = 60, TALL = 416, SLICE = 1500, ICONS_LOAD = 150;
const SAID = { blocked: "needs you", done: "finished", working: "working" };

export default class FindFile extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.where = files.whereNow();
    this.root = null;
    this.all = null;
    this.noFiles = null;
    this.machines = [];
    this.rows = [];
    this.total = 0;
    this.at = -1;
    this.turn = 0;
    this.moved = false;
    this.settled = false;
    this.error = null;
    this.input = InputState.new({ placeholder: "File, tab, space or agent…" });
    this.input.on("change", (_e, cx) => { this.moved = false; this.search(cx); });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.focus();
    this.show([], 0);
    cx.spawn(async (cx) => {
      try {
        const found = await files.list(this.where);
        this.root = found.root;
        this.all = found.files;
      } catch (e) {
        this.noFiles = String(e?.message ?? e);
        this.all = [];
      }
      this.search(cx);
      cx.notify();
    });
    cx.spawn(async (cx) => {
      const said = await hc(["machine", "ls", "--json"]).catch(() => null);
      try { this.machines = (JSON.parse(said?.stdout ?? "{}").machines ?? []).filter((m) => m.state === "connected" && !m.temporary).map((m) => m.name); }
      catch { this.machines = []; }
      if (this.machines.length) this.search(cx);
    });
  }

  query() {
    return parseQuery(this.input.value(), this.root ?? "", this.where.on ? "" : home());
  }

  search(cx) {
    const turn = ++this.turn;
    this.settled = false;
    this.error = null;
    if (!this.all) {
      this.show([], 0);
      return cx.notify();
    }
    const { words } = this.query(), lately = files.recent(this.root, this.where.on);
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const hits = [];
      for (let from = 0; words.length && from < this.all.length; from += SLICE) {
        if (turn !== this.turn) return;
        for (const path of this.all.slice(from, from + SLICE)) {
          const value = score(words, path);
          if (value >= 0) hits.push({ path, score: value });
        }
        await cx.sleep(0);
      }
      if (turn !== this.turn) return;
      this.settled = true;
      if (words.length) this.show(order(hits, lately).map((hit) => hit.path), hits.length);
      else this.show(this.unfiltered(lately), this.all.length);
      if (this.entered) this.submit(cx);
      cx.notify();
      cx.timer.after(ICONS_LOAD, (cx) => cx.notify());
    });
  }

  unfiltered(lately) {
    const there = new Set(this.all), first = lately.filter((path) => there.has(path)), shown = new Set(first);
    return [...first, ...this.all.slice(0, MOST + first.length).filter((path) => !shown.has(path))];
  }

  show(paths, total) {
    const { words } = this.query(), was = this.moved ? this.rows[this.at]?.id : null;
    const found = paths.slice(0, MOST).map((path) => ({ kind: "file", id: `file ${path}`, path }));
    this.rows = arrange(words, tabs(spaces(), agents(), words), fresh(this.machines, words), found);
    this.total = total;
    this.listed = found.length;
    const kept = this.rows.findIndex((row) => (was ? row.id === was : !words.length && row.here));
    this.at = kept >= 0 ? kept : step(this.rows, -1, 1);
    this.reveal();
  }

  reveal() {
    if (this.at >= 0) this.scroll.scroll_to_item(this.at === 1 ? 0 : this.at);
  }

  submit(cx) {
    const ready = this.settled || this.moved;
    this.entered = !ready;
    if (ready) this.pick(this.rows[this.at], cx);
  }

  pick(row, cx) {
    if (!row || this.opening) return;
    const overlay = props()?.overlay;
    if (row.kind !== "file") {
      closeOverlay(overlay);
      if (row.kind === "tab") run("tab.select", { id: row.id });
      else if (row.kind === "new-tab") run("tab.new");
      else run("space.new", { machine: row.machine });
      return;
    }
    this.opening = true;
    const { line, column } = this.query();
    cx.spawn(async (cx) => {
      this.error = await files.problem(this.root, this.where.on, row.path);
      if (this.error) {
        this.opening = false;
        return cx.notify();
      }
      files.open(this.where, this.root, row.path, line, column);
      try { await files.reveal(this.where, this.root, row.path, cx); }
      finally {
        closeOverlay(overlay);
        files.focusEditor(this.where.tab);
      }
    });
  }

  key(e, cx) {
    const row = this.rows[this.at];
    if (e.key === "escape") closeOverlay(props()?.overlay);
    else if ((e.key === "down" || e.key === "up") && row) {
      this.at = step(this.rows, this.at, e.key === "down" ? 1 : -1);
      this.moved = true;
      this.reveal();
    } else if (e.key === "d" && e.modifiers.control && row?.kind === "tab") {
      closeOverlay(props()?.overlay);
      run("tab.close", { id: row.id });
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(row, i, t) {
    if (row.kind === "head") return h_flex().h(ROW).flex_none().px(10).pb(4).items_end().text_size(11).font_semibold().text_color(t.dim).child(row.name);
    const line = h_flex().id(`ff-${i}`).h(ROW).flex_none().px(10).gap(9).items_center().rounded(7).cursor_pointer()
      .when(i === this.at, (el) => el.bg(t.selected)).when(i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => this.pick(row, cx));
    const name = (text) => div().flex_none().max_w(340).truncate().text_color(t.foreground).child(text);
    const rest = (text) => div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(text);
    const mark = (text, color) => h_flex().w(16).flex_none().justify_center().text_color(color).child(text);
    if (row.kind === "file") return line.tooltip(row.path).child(image(fileIcon(row.path)).size(16).flex_none()).child(name(base(row.path))).child(rest(folder(row.path)));
    if (row.kind !== "tab") return line.child(mark("+", t.muted)).child(name(row.name));
    return line.child(mark(row.status && row.status !== "idle" ? "●" : "○", t[row.status] ?? t.dim))
      .child(name(row.name).when(row.here, (el) => el.font_semibold())).child(rest(row.space))
      .when(Boolean(SAID[row.status]), (el) => el.child(div().flex_none().text_size(11).text_color(t[row.status] ?? t.dim).child(SAID[row.status])))
      .when(Boolean(row.who), (el) => el.child(div().flex_none().max_w(160).truncate().text_size(11).text_color(t.dim).child(row.who)));
  }

  status() {
    if (this.error) return this.error;
    if (this.noFiles) return `No files listed. ${this.noFiles}`;
    if (!this.all) return "Reading the files…";
    if (!this.settled && !this.listed) return "Looking…";
    if (!this.total) return "No file matches. Files that git ignores aren't listed.";
    const count = `${this.total} ${this.total === 1 ? "file" : "files"}`;
    return this.total > this.listed ? `${count}, showing ${this.listed}. Type more to narrow them.` : count;
  }

  render() {
    const t = theme(), name = this.root ? base(this.root) : "";
    return v_flex().id("find-file").track_focus(this.handle).w_full().min_h(0).p(18).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(h_flex().items_center().gap(8)
        .child(div().text_size(15).font_semibold().child("Go to…"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(name))
        .child(div().id("ff-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => closeOverlay(props()?.overlay)).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/find-file/icons/ui/search.svg").size(15).flex_none().text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
      .when(this.rows.length > 0, (el) => el.child(div().flex_none().h(Math.min(TALL, this.rows.length * ROW)).relative()
        .child(v_flex().id("ff-list").absolute().inset_0().overflow_y_scroll().track_scroll(this.scroll).children(this.rows.map((row, i) => this.row(row, i, t))))
        .child(Scrollbar.vertical("ff-list").absolute().inset_0())))
      .child(div().px(10).text_size(11.5).text_color(this.error ? t.blocked : t.dim).child(this.status()));
  }
}
