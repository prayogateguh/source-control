import { div } from "gpui-kit";
import { Input, InputState, h_flex } from "gpui-base";
import { MOST_HITS, finding, firstFrom, hitsIn, patternOf, sameHit } from "./search.js";
import { settle } from "./steps.js";
import { iconButton, keyLabel, toggle } from "./ui.js";

const MOST_KEPT = 2000, WIDTH = 440;

export class Finder {
  constructor(diff) {
    this.diff = diff;
    this.open = false;
    this.options = { cased: false, word: false, regex: false };
    this.clear();
    this.input = InputState.new({ placeholder: "Find" });
    this.input.on("change", (_e, cx) => { if (this.input.value() !== this.asked) this.search(cx, true); });
    this.input.on("submit", (e, cx) => this.step(e?.shift ? -1 : 1, cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
  }

  clear() {
    this.turn = null;
    this.hits = [];
    this.at = -1;
    this.asked = null;
    this.due = false;
    this.wish = null;
    this.find = null;
    this.error = null;
    this.of = null;
    this.anchor = null;
    this.kept = new Map();
  }

  show(cx) {
    if (!this.diff.searchable()) return;
    const { diff } = this, hit = this.hits[this.at], picked = diff.picked();
    const again = sameHit(hit, picked) && hit.end === picked.end;
    if (picked && !again) this.input.set_value(picked.text);
    if (!this.open) this.anchor = null;
    this.open = true;
    this.input.focus();
    this.input.set_selected_range({ start: 0, end: this.input.value().length });
    this.search(cx, false, picked);
  }

  close(cx) {
    const hit = this.hits[this.at];
    this.open = false;
    if (!hit || !this.diff.stand(hit)) this.diff.back();
    cx.notify();
  }

  search(cx, go, wish = null) {
    const { diff } = this, turn = this.turn = {}, asked = this.input.value(), { find, error } = patternOf(asked, this.options);
    Object.assign(this, { asked, find, error, of: diff.hunks, both: diff.split(), kept: new Map() });
    this.due = go || this.due;
    this.wish = wish ?? this.wish ?? this.hits[this.at];
    cx.notify();
    if (!find || !diff.layout) { this.hits = []; this.at = -1; this.due = false; this.wish = null; return; }
    const steps = finding(diff.doc.left, diff.lines(), diff.hunks, find, this.both);
    cx.spawn(async (cx) => {
      const hits = await settle(cx, steps);
      if (this.turn !== turn) return;
      this.hits = hits;
      this.at = this.wish ? hits.findIndex((hit) => sameHit(hit, this.wish)) : -1;
      if (this.due && hits.length) this.go(this.at >= 0 ? this.at : this.next() % hits.length, cx);
      this.due = false;
      this.wish = null;
      cx.notify();
    });
  }

  next() {
    return firstFrom(this.hits, this.anchor ??= this.diff.standing(), (hit) => this.diff.rowAt(hit.side, hit.line));
  }

  go(at, cx) {
    const hit = this.hits[this.at = at];
    this.anchor = this.diff.rowAt(hit.side, hit.line);
    this.diff.showHit(hit, cx);
  }

  step(by, cx) {
    if (!this.open) return this.show(cx);
    const n = this.hits.length;
    if (!n || !this.diff.layout) return;
    this.go((this.at >= 0 ? this.at + by + n : this.next() + (by > 0 ? 0 : n - 1)) % n, cx);
    cx.notify();
  }

  moved(cx) {
    this.anchor = null;
    if (this.open && this.at >= 0) { this.at = -1; cx.notify(); }
  }

  keepUp(cx) {
    if (this.open && this.diff.layout && (this.of !== this.diff.hunks || this.both !== this.diff.split())) this.search(cx, false);
  }

  marksOf(text) {
    if (!this.open || !this.find || !text) return [];
    if (this.kept.size > MOST_KEPT) this.kept = new Map();
    if (!this.kept.has(text)) this.kept.set(text, hitsIn(text, this.find));
    return this.kept.get(text);
  }

  isAt(side, line, start) {
    return sameHit(this.hits[this.at], { side, line, start });
  }

  count() {
    const n = this.hits.length, total = `${n}${n >= MOST_HITS ? "+" : ""}`;
    if (this.error) return "Not a pattern";
    if (!this.input.value()) return "";
    return !n ? "No results" : this.at >= 0 ? `${this.at + 1} of ${total}` : `${total} found`;
  }

  box(t, width) {
    const some = this.hits.length > 0, wrong = Boolean(this.error);
    const option = (name, face, tip) => toggle(`sc-find-${name}`, face, tip, t, this.options[name], (cx) => { this.options[name] = !this.options[name]; this.search(cx, true); });
    return h_flex().id("sc-find-bar").absolute().top(8).right(16).w(Math.min(WIDTH, width)).h(36).px(6).gap(2).items_center().rounded(8).bg(t.popover).border_1().border_color(t.border).shadow_lg().text_size(12.5)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.close(cx);
        cx.stop_propagation();
      })
      .child(h_flex().id("sc-find-box").flex_1().min_w(60).h(26).px(8).items_center().rounded(6).border_1().border_color(wrong ? t.blocked : this.typing ? t.accent : t.input).bg(t.background).cursor_text()
        .child(Input.new(this.input).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground)))
      .child(div().id("sc-find-count").w(84).flex_none().text_right().pr(4).text_size(11.5).text_color(wrong ? t.blocked : t.dim).child(this.count()))
      .child(option("cased", "Aa", "Match case"))
      .child(option("word", div().underline().child("ab"), "Match whole word"))
      .child(option("regex", ".*", "Use regular expression"))
      .child(iconButton("sc-find-prev", "up", `Previous match (${keyLabel("shift", "enter")})`, t, (cx) => this.step(-1, cx), { enabled: some }))
      .child(iconButton("sc-find-next", "down", `Next match (${keyLabel("enter")})`, t, (cx) => this.step(1, cx), { enabled: some }))
      .child(iconButton("sc-find-close", "close", `Close (${keyLabel("escape")})`, t, (cx) => this.close(cx)));
  }
}
