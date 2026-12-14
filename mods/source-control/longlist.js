import { div } from "gpui-kit";
import { ScrollHandle, Scrollbar, v_flex } from "gpui-base";
import { ROW, covers, rowsInView } from "./rows.js";

export class LongList {
  constructor(name) {
    this.name = name;
    this.scroll = ScrollHandle.new();
    this.count = 0;
    this.drawn = { start: 0, end: 0 };
  }

  follow(cx) {
    if (!covers(this.drawn, this.count, this.scroll.offset().y, this.scroll.viewport_size().height)) cx.notify();
  }

  render(rows, style) {
    const { start, end } = this.drawn = rowsInView(rows.length, this.scroll.offset().y, this.scroll.viewport_size().height);
    this.count = rows.length;
    const space = (n) => div().h(n * ROW).flex_none();
    const soon = (cx) => cx.timer.after(0, (cx) => this.follow(cx));
    return div().flex_1().min_h(0).relative()
      .on_scroll_wheel((_e, cx) => soon(cx))
      .on_window_mouse_move((e, cx) => { if (e.pressed_button === "left") soon(cx); })
      .child(style(v_flex().id(this.name).absolute().inset_0().overflow_y_scroll().track_scroll(this.scroll))
        .when(start > 0, (e) => e.child(space(start)))
        .children(rows.slice(start, end).map((row) => row()))
        .when(end < rows.length, (e) => e.child(space(rows.length - end))))
      .child(Scrollbar.vertical(this.name).absolute().inset_0());
  }
}
