import { View, div, image, svg } from "gpui-kit";
import { Input, InputState, ScrollHandle, Scrollbar, h_flex, v_flex } from "gpui-base";
import { closeOverlay, home, props, theme } from "herdr";
import * as files from "./files.js";
import { base, folder, order, parseQuery, score } from "./match.js";
import { fileIcon } from "./ui.js";

const ROW = 32, MOST = 60, TALL = 384, SLICE = 1500, ICONS_LOAD = 150;

export default class FindFile extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.where = files.whereNow();
    this.root = null;
    this.all = null;
    this.rows = [];
    this.total = 0;
    this.at = 0;
    this.turn = 0;
    this.settled = false;
    this.error = null;
    this.input = InputState.new({ placeholder: "File name or path, :line to jump…" });
    this.input.on("change", (_e, cx) => this.search(cx));
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.focus();
    cx.spawn(async (cx) => {
      try {
        const found = await files.list(this.where);
        this.root = found.root;
        this.all = found.files;
        this.search(cx);
      } catch (e) { this.error = String(e?.message ?? e); }
      cx.notify();
    });
  }

  query() {
    return parseQuery(this.input.value(), this.root ?? "", this.where.on ? "" : home());
  }

  search(cx) {
    const turn = ++this.turn;
    this.settled = false;
    this.error = this.all ? null : this.error;
    if (!this.all) return;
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
    this.rows = paths.slice(0, MOST);
    this.total = total;
    this.at = 0;
    this.settled = true;
    this.scroll.scroll_to_item(0);
  }

  submit(cx) {
    this.entered = !this.settled;
    if (this.settled) this.pick(this.rows[this.at], cx);
  }

  pick(path, cx) {
    if (!path || this.opening) return;
    this.opening = true;
    const { line, column } = this.query(), overlay = props()?.overlay;
    cx.spawn(async (cx) => {
      this.error = await files.problem(this.root, this.where.on, path);
      this.opening = false;
      if (this.error) return cx.notify();
      closeOverlay(overlay);
      files.open(this.where, this.root, path, line, column);
    });
  }

  key(e, cx) {
    if (e.key === "escape") closeOverlay(props()?.overlay);
    else if ((e.key === "down" || e.key === "up") && this.rows.length) {
      this.at = (this.at + (e.key === "down" ? 1 : this.rows.length - 1)) % this.rows.length;
      this.scroll.scroll_to_item(this.at);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(path, i, t) {
    return h_flex().id(`ff-${i}`).h(ROW).flex_none().px(10).gap(9).items_center().rounded(7).cursor_pointer().tooltip(path)
      .when(i === this.at, (el) => el.bg(t.selected)).when(i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => this.pick(path, cx))
      .child(image(fileIcon(path)).size(16).flex_none())
      .child(div().flex_none().max_w(340).truncate().text_color(t.foreground).child(base(path)))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(folder(path)));
  }

  status() {
    if (this.error) return this.error;
    if (!this.all) return "Reading the files…";
    if (!this.settled && !this.rows.length) return "Looking…";
    if (!this.total) return "No file matches. Files that git ignores aren't listed.";
    const count = `${this.total} ${this.total === 1 ? "file" : "files"}`;
    return this.total > this.rows.length ? `${count}, showing ${this.rows.length}. Type more to narrow them.` : count;
  }

  render() {
    const t = theme(), name = this.root ? base(this.root) : "";
    return v_flex().id("find-file").track_focus(this.handle).w_full().min_h(0).p(18).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(h_flex().items_center().gap(8)
        .child(div().text_size(15).font_semibold().child("Find file"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(name))
        .child(div().id("ff-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => closeOverlay(props()?.overlay)).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/find-file/search.svg").size(15).flex_none().text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
      .when(this.rows.length > 0, (el) => el.child(div().flex_none().h(Math.min(TALL, this.rows.length * ROW)).relative()
        .child(v_flex().id("ff-list").absolute().inset_0().overflow_y_scroll().track_scroll(this.scroll).children(this.rows.map((path, i) => this.row(path, i, t))))
        .child(Scrollbar.vertical("ff-list").absolute().inset_0())))
      .child(div().px(10).text_size(11.5).text_color(this.error ? t.blocked : t.dim).child(this.status()));
  }
}
