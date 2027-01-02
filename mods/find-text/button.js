import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, nextCommand, theme } from "herdr";
import { asked, enable, hide, placed, show, shown } from "./place.js";
import { glyph } from "./ui.js";

export class Button {
  init(cx) {
    if (checking()) return;
    enable();
    cx.spawn(async () => {
      for (;;) if (["open", "toggle"].includes(await nextCommand())) show(asked());
    });
  }

  render() {
    const t = theme(), on = placed() && shown();
    return h_flex().id("find-text-button").size_full().items_end().justify_end().pr(12)
      .child(h_flex().h(35).items_center().child(h_flex().id("ft-show").h(28).px(9).gap(6).flex_none().items_center().rounded(7).text_size(12.5)
        .accessibility_label("Search").when(on, (e) => e.bg(t.selected)).text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => (on ? hide() : show()))
        .child(glyph("search").size(14)).child(div().child("Search"))));
  }
}
