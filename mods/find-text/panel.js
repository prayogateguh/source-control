import { div, image } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { checking, focused, keys, nextCommand, notify, props, run, shared, theme, window } from "herdr";
import { LongList } from "./longlist.js";
import { MOD, asked, find, open, project, shown, whereNow } from "./place.js";
import { ROW } from "./rows.js";
import { MOST, acrossLines, many, preview, reading, thousands } from "./search.js";
import { base, folder, listing, nextHit, parentOf, planting, without } from "./tree.js";
import { fileIcon, glyph, iconButton, toggle } from "./ui.js";

const WAIT = 250, SLICE = 6, LOOK = 500, FRESH = 3000, FOUND = "#ea5c0055", SAVED = "options";
const FIELDS = ["query", "include", "exclude"], SWITCHES = { "match-case": "cased", "whole-word": "word", regex: "regex" };
const IN_FIELD = { down: "list", tab: "next-field", "shift-tab": "prev-field" };
const keyOf = (at) => JSON.stringify([at.cwd, at.on]);
const message = (e) => String(e?.message ?? e).trim();

let bound = null;

function bindFields(cx) {
  const now = JSON.stringify(keys() ?? []);
  if (now === bound) return;
  bound = now;
  cx.bind_keys(Object.entries(IN_FIELD).map(([keystroke, name]) => ({ keystroke, action: `${MOD}.${name}`, context: `mod == ${MOD} > Input` })));
}

function saved() {
  try { return JSON.parse(localStorage.getItem(SAVED) ?? "{}") ?? {}; } catch { return {}; }
}

export class Panel {
  init(cx) {
    const given = props() ?? {};
    this.options = { ...saved(), ...given.options };
    this.handle = cx.focus_handle();
    this.list = new LongList("ft-list");
    this.held = new Map();
    this.place = null;
    this.typing = null;
    this.turn = 0;
    this.folded = new Set();
    this.hot = null;
    this.clear();
    this.fields = Object.fromEntries(FIELDS.map((name) => [name, this.field(name, given[name] ?? "")]));
    if (given.include || given.exclude) this.options.details = true;
    if (checking()) return;
    bindFields(cx);
    this.look(cx);
    cx.timer.every(LOOK, (cx) => {
      bindFields(cx);
      if (window()?.visible === false || !shown()) return;
      this.list.follow(cx);
      if (window()?.active !== false) this.look(cx);
    });
    cx.spawn(async (cx) => {
      for (;;) this.command(await nextCommand(), cx);
    });
  }

  field(name, value) {
    const state = InputState.new({ placeholder: name === "query" ? "Search" : name === "include" ? "src, *.js, ./docs" : "test, *.min.js", value });
    state.on("change", (_e, cx) => this.later(cx));
    state.on("submit", (_e, cx) => this.search(cx));
    state.on("focus", (_e, cx) => { this.typing = name; cx.notify(); });
    state.on("blur", (_e, cx) => { if (this.typing === name) this.typing = null; cx.notify(); });
    return state;
  }

  clear() {
    this.files = [];
    this.tree = null;
    this.rows = [];
    this.at = null;
    this.asked = null;
    this.limited = false;
    this.error = null;
    this.busy = false;
  }

  look(cx) {
    const at = whereNow(this.held), key = keyOf(at);
    if (key === this.key) return;
    this.key = key;
    cx.spawn(async (cx) => {
      const place = await project(at);
      if (key !== this.key) return;
      const moved = place?.root !== this.place?.root || place?.on !== this.place?.on;
      this.place = place;
      if (moved) {
        this.turn++;
        this.folded = new Set();
        this.clear();
        if (place?.repo) this.search(cx);
      }
      cx.notify();
    });
  }

  ask() {
    const { cased, word, regex, ignored, details } = this.options, { query, include, exclude } = this.fields;
    return { query: query.value(), cased, word, regex, ignored, include: details ? include.value() : "", exclude: details ? exclude.value() : "" };
  }

  later(cx) {
    const turn = ++this.turn;
    if (!this.fields.query.value()) this.clear();
    cx.notify();
    if (this.place?.repo) cx.timer.after(WAIT, (cx) => { if (turn === this.turn) this.search(cx); });
  }

  async settle(cx, steps, turn) {
    for (;;) {
      const until = Date.now() + SLICE;
      do {
        const step = steps.next();
        if (step.done) return step.value;
      } while (Date.now() < until);
      await cx.sleep(0);
      if (turn !== this.turn) return null;
    }
  }

  search(cx) {
    const turn = ++this.turn, ask = this.ask(), { place } = this;
    if (!ask.query || !place) { this.clear(); return cx.notify(); }
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const out = await find(place, ask);
        if (turn !== this.turn) return;
        const found = await this.settle(cx, reading(out), turn);
        if (!found) return;
        if (!(await this.plant(cx, found.files, turn))) return;
        this.asked = ask;
        this.limited = found.limited;
        this.error = null;
      } catch (e) {
        if (turn !== this.turn) return;
        this.clear();
        this.error = message(e);
      }
      this.busy = false;
      cx.notify();
    });
  }

  async plant(cx, files, turn) {
    const tree = await this.settle(cx, planting(files), turn);
    if (!tree) return false;
    const rows = await this.settle(cx, listing(tree, this.folded, this.options.flat), turn);
    if (!rows) return false;
    Object.assign(this, { files, tree, rows });
    cx.notify();
    return true;
  }

  arrange(cx) {
    const { tree, turn } = this;
    if (!tree) return cx.notify();
    cx.spawn(async (cx) => {
      const rows = await this.settle(cx, listing(tree, this.folded, this.options.flat), turn);
      if (rows && tree === this.tree) this.rows = rows;
      cx.notify();
    });
  }

  option(name, cx) {
    this.options = { ...this.options, [name]: !this.options[name] };
    if (!checking()) localStorage.setItem(SAVED, JSON.stringify(this.options));
    if (name === "flat") this.arrange(cx);
    else if (name !== "details" || this.fields.include.value() || this.fields.exclude.value()) this.later(cx);
    cx.notify();
  }

  command(name, cx) {
    if (name === "open" || name === "toggle") this.take(asked(), cx);
    else if (name === "next" || name === "prev") this.go(name === "next" ? 1 : -1, cx);
    else if (name === "list") this.enter(cx);
    else if (name === "next-field" || name === "prev-field") this.turnTo(name === "next-field" ? 1 : -1, cx);
    else if (SWITCHES[name]) this.option(SWITCHES[name], cx);
  }

  take({ query, folder: inside }, cx) {
    const { root } = this.place ?? {};
    if (query) this.fields.query.set_value(query);
    if (inside) {
      this.options.details = true;
      this.fields.include.set_value(inside === root ? "" : root && inside.startsWith(`${root}/`) ? `./${inside.slice(root.length + 1)}` : inside);
    }
    if (query || inside) this.later(cx);
    this.focus("query");
    cx.timer.after(80, () => this.focus("query"));
    cx.notify();
  }

  focus(name) {
    const state = this.fields[name];
    state.focus();
    state.set_selected_range({ start: 0, end: state.value().length });
  }

  turnTo(by, cx) {
    const names = this.options.details ? FIELDS : ["query"], next = names.indexOf(this.typing) + by;
    if (next >= names.length) this.enter(cx);
    else if (next >= 0) this.focus(names[next]);
  }

  enter(cx) {
    if (!this.rows.length) return;
    this.handle.focus();
    this.select(Math.max(0, this.index()), cx);
  }

  index() {
    return this.at === null ? -1 : this.rows.findIndex((row) => row.key === this.at);
  }

  select(index, cx) {
    this.at = this.rows[index]?.key ?? null;
    if (this.at) this.list.reveal(index, cx);
  }

  go(by, cx) {
    const next = nextHit(this.rows, this.index(), by);
    if (next < 0) return;
    this.select(next, cx);
    this.show(this.rows[next], true, cx);
  }

  show(row, temporary, cx) {
    const { place } = this;
    cx.spawn(async () => {
      try { await open(place, row.path, row.hit, temporary); }
      catch (e) { notify({ title: `Couldn't open “${base(row.path)}”`, body: message(e), level: "error" }); }
    });
  }

  fold(row, cx) {
    if (!this.folded.delete(row.key)) this.folded.add(row.key);
    this.arrange(cx);
  }

  foldAll(cx) {
    this.folded = this.opened() ? new Set(this.files.map((file) => `f:${file.path}`)) : new Set();
    this.arrange(cx);
  }

  opened() {
    return this.files.some((file) => !this.folded.has(`f:${file.path}`));
  }

  dismiss(row, cx) {
    const turn = ++this.turn, at = this.index();
    this.busy = false;
    cx.spawn(async (cx) => {
      if (await this.plant(cx, without(this.files, row), turn) && at >= 0 && this.index() < 0) this.at = this.rows[Math.min(at, this.rows.length - 1)]?.key ?? null;
      cx.notify();
    });
  }

  leave() {
    if (this.typing) return this.fields[this.typing].blur();
    const pane = focused()?.pane;
    if (pane) run("pane.focus", { pane });
  }

  key(e, cx) {
    const at = this.index(), row = this.rows[at];
    if (e.key === "escape") this.leave();
    else if (this.typing) {
      if (e.key === "down") this.enter(cx);
      else return;
    } else if (e.key === "down") this.select(Math.min(at + 1, this.rows.length - 1), cx);
    else if (e.key === "up") at > 0 ? this.select(at - 1, cx) : this.focus("query");
    else if (!row) return;
    else if (e.key === "enter") row.kind === "hit" ? this.show(row, false, cx) : this.fold(row, cx);
    else if (e.key === "left") row.open ? this.fold(row, cx) : this.select(parentOf(this.rows, at), cx);
    else if (e.key === "right" && row.kind !== "hit") row.open ? this.select(at + 1, cx) : this.fold(row, cx);
    else if (e.key === "backspace" || e.key === "delete") this.dismiss(row, cx);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(row, t) {
    const { key, kind, depth } = row, hot = this.hot === key, picked = this.at === key;
    const line = h_flex().id(`ft-${key}`).h(ROW).flex_none().w_full().pl(6 + depth * 12).pr(8).gap(6).items_center().rounded(6).overflow_hidden().cursor_pointer()
      .when(picked, (e) => e.bg(t.selected)).when(!picked, (e) => e.hover((s) => s.bg(t.hover)))
      .on_hover((over, cx) => {
        const next = over ? key : this.hot === key ? null : this.hot;
        if (next !== this.hot) { this.hot = next; cx.notify(); }
      });
    const end = (e) => e.when(hot, (el) => el.child(iconButton(`ft-x-${key}`, "close", "Dismiss", t, (cx) => this.dismiss(row, cx))))
      .when(!hot && kind !== "hit", (el) => el.child(div().flex_none().px(6).rounded(8).bg(t.raised).text_size(11).text_color(t.muted).child(thousands(row.count))));
    if (kind === "hit") return end(line.pl(24 + depth * 12).on_click((e, cx) => { this.at = key; this.show(row, e.click_count < 2, cx); cx.notify(); }).child(this.hit(row.hit, t)));
    const part = line.on_click((_e, cx) => { this.at = key; this.fold(row, cx); }).child(glyph(row.open ? "chevron-down" : "chevron-right").size(12).flex_none().text_color(t.dim));
    if (kind === "dir") return end(part.child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(row.name)));
    const inside = this.options.flat ? folder(row.path) : "";
    return end(part.tooltip(row.path).child(image(fileIcon(row.path)).size(15).flex_none())
      .child(div().min_w(0).truncate().when(!inside, (e) => e.flex_1()).child(row.name))
      .when(Boolean(inside), (e) => e.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(inside))));
  }

  hit(hit, t) {
    if (hit.more) return div().flex_1().min_w(0).truncate().text_color(t.dim).child(`${many(hit.more, "more result")} further along line ${hit.line}`);
    const { before, match, after } = preview(hit);
    return h_flex().id(`ft-t-${hit.line}-${hit.start}`).flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_color(t.muted).tooltip(`Line ${thousands(hit.line)}`)
      .when(Boolean(before), (e) => e.child(div().flex_none().child(before)))
      .when(Boolean(match), (e) => e.child(div().flex_none().rounded(2).bg(FOUND).text_color(t.foreground).child(match)))
      .child(div().flex_1().min_w(0).truncate().child(after));
  }

  box(name, t, ...extra) {
    return h_flex().id(`ft-${name}`).flex_1().min_w(0).h(30).pl(10).pr(4).gap(2).items_center().rounded(8).border_1().border_color(this.typing === name ? t.accent : t.border).cursor_text()
      .child(Input.new(this.fields[name]).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground)).children(extra);
  }

  labelled(text, box, t) {
    return v_flex().gap(3).child(div().px(2).text_size(11).text_color(t.dim).child(text)).child(h_flex().child(box));
  }

  status() {
    if (this.error) return this.error;
    if (!this.fields.query.value()) return null;
    if (!this.place) return "No folder to search";
    if (this.busy && !this.asked) return "Searching…";
    if (!this.asked) return this.place.repo ? null : `Press Enter to search ${base(this.place.root) || this.place.root}`;
    if (!this.files.length && acrossLines(this.asked)) return "No results. A search can't go across lines.";
    if (!this.files.length) return this.asked.ignored ? "No results" : "No results. Files that git ignores aren't searched.";
    if (this.limited) return `Showing the first ${thousands(MOST)} results. Type more to narrow them.`;
    return `${many(this.tree.root.count, "result")} in ${many(this.files.length, "file")}${this.asked.ignored ? ", ignored files too" : ""}`;
  }

  render(cx) {
    const ask = shared(`${MOD}.ask`);
    if (ask && ask.at !== this.seen) {
      this.seen = ask.at;
      if (Date.now() - ask.at < FRESH) cx.spawn(async (cx) => { await cx.sleep(0); this.take(ask, cx); });
    }
    const t = theme(), bare = props()?.bare === true, { cased, word, regex, ignored, details, flat } = this.options, status = this.status(), some = this.files.length > 0;
    const option = (id, face, tip, on, name) => toggle(`ft-${id}`, face, tip, t, Boolean(on), (cx) => this.option(name, cx));
    return v_flex().id("find-text").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13).track_focus(this.handle)
      .when(!bare, (e) => e.rounded(10).bg(t.background).border_1().border_color(t.border))
      .on_key_down((e, cx) => this.key(e, cx))
      .child(h_flex().h(bare ? 32 : 42).flex_none().pl(14).pr(10).gap(4).items_center().text_size(12.5)
        .child(div().flex_none().font_medium().child("Search"))
        .child(div().flex_1().min_w(0).truncate().px(6).text_color(t.dim).child(this.place ? base(this.place.root) : ""))
        .child(iconButton("ft-refresh", "refresh", "Search again", t, (cx) => this.search(cx), Boolean(this.fields.query.value())))
        .child(iconButton("ft-clear", "clear", "Clear the search", t, (cx) => { this.fields.query.set_value(""); this.turn++; this.clear(); this.focus("query"); cx.notify(); }, Boolean(this.fields.query.value())))
        .child(iconButton("ft-view", flat ? "tree" : "list", flat ? "View as tree" : "View as list", t, (cx) => this.option("flat", cx)))
        .child(iconButton("ft-fold", some && !this.opened() ? "expand" : "collapse", some && !this.opened() ? "Expand all" : "Collapse all", t, (cx) => this.foldAll(cx), some)))
      .child(v_flex().flex_none().px(10).pb(8).gap(6)
        .child(h_flex().gap(4).items_center()
          .child(this.box("query", t,
            option("case", "Aa", "Match case", cased, "cased"),
            option("word", div().underline().child("ab"), "Match whole word", word, "word"),
            option("regex", ".*", "Use regular expression", regex, "regex")))
          .child(option("details", glyph("more").size(14), details ? "Hide the file filters" : "Choose which files to search", details, "details")))
        .when(Boolean(details), (e) => e
          .child(this.labelled("files to include", this.box("include", t), t))
          .child(this.labelled("files to exclude", this.box("exclude", t, option("ignored", glyph("filter").size(13), ignored ? "Ignored files are searched too. Click to leave them out" : "Files that git ignores are left out. Click to search them too", !ignored, "ignored")), t)))
        .when(Boolean(status), (e) => e.child(div().px(4).pt(2).text_size(12).text_color(this.error ? t.blocked : t.dim).child(status))))
      .child(this.list.render(this.rows, (row) => this.row(row, t), (e) => e.p(6)).border_t(1).border_color(t.border));
  }
}
