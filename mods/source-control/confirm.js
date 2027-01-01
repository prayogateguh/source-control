import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, openOverlay, props, setShared, theme } from "herdr";
import { MOD, base, canTrash, holdFiles } from "./git.js";

export function askDiscard(owner, root, on, files, dir) {
  if (!files.length) return;
  const fresh = files.filter((f) => f.untracked).length, one = files.length === 1;
  const kept = files.length - fresh, count = (n, what) => `${n} ${what}${n === 1 ? " file" : " files"}`;
  const title = dir ? `Discard all changes in “${base(dir)}”?` : one ? (fresh ? `Delete “${base(files[0].path)}”?` : `Discard changes in “${base(files[0].path)}”?`) : `Discard changes in ${files.length} files?`;
  const detail = dir ? [
    kept && `${count(kept, "changed")} ${kept === 1 ? "goes" : "go"} back to the last staged or committed version.`,
    fresh && `${count(fresh, "new")} ${fresh === 1 ? "goes" : "go"} to the Trash.`,
    "You can undo this from the notification, until you discard something else or restart Herdr.",
  ].filter(Boolean).join(" ") : fresh
    ? (canTrash(on) ? "This file is new, so git has no copy of it. It goes to the Trash." : "New files can only be discarded on this Mac.")
    : `${one ? "The file goes" : "The files go"} back to the last staged or committed version. You can undo this from the notification, until you discard something else or restart Herdr.`;
  openOverlay({ mod: MOD, kind: "dialog", width: 460, height: 190, props: { confirm: { title, detail, button: fresh && !kept ? "Move to Trash" : "Discard", request: { owner, root, on, held: holdFiles(files) } } } });
}

export function askPush(request, detail) {
  openOverlay({ mod: MOD, kind: "dialog", width: 460, height: 170, props: { confirm: {
    title: request.publish ? `Publish “${request.branch}”?` : `Push to ${request.remote}?`, detail, button: request.publish ? "Publish" : "Push", calm: true, signal: "push", request,
  } } });
}

export class Confirm {
  init(cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  yes() {
    const p = props();
    closeOverlay(p.overlay);
    setShared(`${MOD}.${p.confirm.signal ?? "discard"}`, { ...p.confirm.request, at: Date.now() });
  }

  render() {
    const t = theme(), p = props() ?? {}, c = p.confirm ?? {}, close = () => closeOverlay(p.overlay);
    const button = (id, label, bg, fg, border, act) => h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1().border_color(border)
      .bg(bg).text_color(fg).text_size(12.5).cursor_pointer().hover((s) => s.opacity(0.88)).on_click(act).child(label);
    return v_flex().id("sc-confirm").track_focus(this.handle).size_full().min_h(0).p(18).gap(12).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "enter" && !e.is_held) this.yes();
        else if (e.key === "escape") close();
        else return;
        cx.stop_propagation();
      })
      .child(div().truncate().text_size(15).font_semibold().text_color(t.foreground).child(c.title ?? ""))
      .child(div().flex_1().min_h(0).text_color(t.muted).child(c.detail ?? ""))
      .child(h_flex().justify_end().gap(8)
        .child(button("sc-no", "Cancel", t.raised, t.foreground, t.input, close))
        .child(button("sc-yes", c.button ?? "Discard", c.calm ? t.solid : t.ansi1, c.calm ? t.solid_foreground : t.background, c.calm ? t.solid : t.ansi1, () => this.yes())));
  }
}
