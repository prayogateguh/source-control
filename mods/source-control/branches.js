import { div } from "gpui-kit";
import { Input, InputState, ScrollHandle, Scrollbar, h_flex, v_flex } from "gpui-base";
import { closeOverlay, openOverlay, props, setShared, theme } from "herdr";
import * as git from "./git.js";
import { ago } from "./log.js";
import { glyph } from "./ui.js";

const { MOD } = git;
const ROW = 28, MOST = 200, TALL = 336;

let last = null;

export function pickBranch(owner, root, on, kind = "popup") {
  if (last) closeOverlay(last);
  last = openOverlay({ mod: MOD, kind, width: 340, props: { branches: { owner, root, on } } });
}

export class Branches {
  init(cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.all = null;
    this.error = null;
    this.at = 0;
    this.input = InputState.new({ placeholder: "Switch to a branch…" });
    this.input.on("change", (_e, cx) => { this.at = 0; this.scroll.scroll_to_item(0); cx.notify(); });
    this.input.on("submit", () => this.pick(this.shown()[this.at]));
    this.input.focus();
    const { root, on } = props().branches;
    cx.spawn(async (cx) => {
      try { this.all = await git.branches(root, on); }
      catch (e) { this.error = git.message(e); }
      cx.notify();
    });
  }

  found() {
    const words = this.input.value().toLowerCase().split(/\s+/).filter(Boolean);
    return (this.all ?? []).filter((b) => words.every((w) => b.name.toLowerCase().includes(w)));
  }

  shown() { return this.found().slice(0, MOST); }

  pick(branch) {
    if (!branch) return;
    const p = props();
    closeOverlay(p.overlay);
    if (!branch.current) setShared(`${MOD}.switch`, { ...p.branches, name: branch.name, remote: branch.remote, at: Date.now() });
  }

  row(branch, i, t) {
    return h_flex().id(`sc-branch-${i}`).h(ROW).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer().tooltip(branch.name)
      .when(i === this.at, (e) => e.bg(t.selected)).when(i !== this.at, (e) => e.hover((s) => s.bg(t.hover))).on_click(() => this.pick(branch))
      .child(glyph(branch.current ? "check" : branch.remote ? "cloud" : "branch").size(13).flex_none().text_color(branch.current ? t.accent : t.dim))
      .child(div().flex_1().min_w(0).truncate().when(branch.current, (e) => e.font_medium()).child(branch.name))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(branch.current ? "Current" : ago(branch.time)));
  }

  render() {
    const t = theme(), found = this.found(), shown = found.slice(0, MOST);
    const say = (text) => div().p(8).text_size(12).text_color(t.dim).child(text);
    const rows = shown.map((branch, i) => this.row(branch, i, t));
    if (this.error) rows.push(say(this.error));
    else if (!this.all) rows.push(say("Loading branches…"));
    else if (!found.length) rows.push(say(this.all.length ? "No branch matches" : "No branches yet"));
    else if (found.length > MOST) rows.push(say(`And ${found.length - MOST} more: type to find one`));
    return v_flex().id("sc-branches").track_focus(this.handle).w_full().p(8).gap(6).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if ((e.key === "down" || e.key === "up") && shown.length) {
          this.at = (this.at + (e.key === "down" ? 1 : shown.length - 1)) % shown.length;
          this.scroll.scroll_to_item(this.at);
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(div().id("sc-find").h(32).flex_none().px(10).flex().items_center().rounded(8).border_1().border_color(t.accent)
        .child(Input.new(this.input).h_full().text_size(12.5).text_color(t.foreground)))
      .child(div().flex_none().h(Math.max(34, Math.min(TALL, rows.length * ROW))).relative()
        .child(v_flex().id("sc-branch-list").absolute().inset_0().overflow_y_scroll().track_scroll(this.scroll).children(rows))
        .child(Scrollbar.vertical("sc-branch-list").absolute().inset_0()));
  }
}
