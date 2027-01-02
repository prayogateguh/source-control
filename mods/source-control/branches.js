import { div } from "gpui-kit";
import { Input, InputState, ScrollHandle, Scrollbar, h_flex, v_flex } from "gpui-base";
import { closeOverlay, notify, openOverlay, props, setShared, theme } from "herdr";
import { explain } from "./errors.js";
import * as git from "./git.js";
import { ago, newBranchName } from "./log.js";
import { glyph } from "./ui.js";

const { MOD } = git;
const ROW = 28, MOST = 200, TALL = 336;

export const panels = new Set();
export const switchFailed = (b) => `Couldn't ${b.create ? "create" : "switch to"} “${b.name}”`;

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
    this.input = InputState.new({ placeholder: "Find or create a branch…" });
    this.input.on("change", (_e, cx) => { this.at = 0; this.scroll.scroll_to_item(0); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.pick(this.choices(this.found())[this.at], cx));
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
    return (this.all ?? []).filter((b) => !b.here && words.every((w) => b.name.toLowerCase().includes(w)));
  }

  choices(found) {
    const shown = found.slice(0, MOST), name = this.all && newBranchName(this.input.value());
    if (!name || this.all.some((b) => b.name === name || b.short === name)) return shown;
    return [...shown, { name, create: true, from: this.all.find((b) => b.current)?.name ?? (this.all.length ? "this commit" : null) }];
  }

  pick(branch, cx) {
    if (!branch || this.working) return;
    const { overlay, branches } = props(), owner = branches.owner ?? [...panels][0]?.id;
    const request = { ...branches, owner, name: branch.name, remote: branch.remote, create: branch.create, at: Date.now() };
    if (branch.current || owner) {
      closeOverlay(overlay);
      if (!branch.current) setShared(`${MOD}.switch`, request);
      return;
    }
    this.working = `${branch.create ? "Creating" : "Switching to"} “${branch.name}”…`;
    cx.notify();
    cx.spawn(async () => {
      try {
        await git.switchTo(request);
        git.changed(request.root, request.on);
      } catch (e) { notify({ title: switchFailed(request), body: explain(git.message(e)), level: "error" }); }
      closeOverlay(overlay);
    });
  }

  row(branch, i, t) {
    const note = branch.create ? (branch.from ? `from ${branch.from}` : "") : branch.current ? "Current" : ago(branch.time);
    return h_flex().id(`sc-branch-${i}`).h(ROW).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer().tooltip(branch.create ? `Create “${branch.name}” ${note} and switch to it` : branch.name)
      .when(i === this.at, (e) => e.bg(t.selected)).when(i !== this.at, (e) => e.hover((s) => s.bg(t.hover))).on_click((_e, cx) => this.pick(branch, cx))
      .child(glyph(branch.create ? "plus" : branch.current ? "check" : branch.remote ? "cloud" : "branch").size(13).flex_none().text_color(branch.current ? t.accent : t.dim))
      .child(div().flex_1().min_w(0).truncate().when(branch.current, (e) => e.font_medium()).child(branch.create ? `Create “${branch.name}”` : branch.name))
      .child(div().flex_none().max_w(140).truncate().text_size(11).text_color(t.dim).child(note));
  }

  render() {
    const t = theme(), found = this.found(), shown = this.choices(found), typed = this.input.value().trim();
    const say = (text) => div().p(8).text_size(12).text_color(t.dim).child(text);
    const rows = shown.map((branch, i) => this.row(branch, i, t));
    if (this.error) rows.push(say(this.error));
    else if (!this.all) rows.push(say("Loading branches…"));
    else if (!shown.length) rows.push(say(!typed ? "No branches yet" : newBranchName(typed) ? "No branch matches" : "No branch matches, and git doesn't allow this name"));
    else if (found.length > MOST) rows.push(say(`And ${found.length - MOST} more: type to find one`));
    if (this.working) rows.splice(0, rows.length, say(this.working));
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
