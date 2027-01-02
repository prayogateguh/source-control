import { div } from "gpui-kit";
import { ScrollHandle, Scrollbar, v_flex } from "gpui-base";
import { ROW, covers, rowsInView } from "./rows.js";

const SETTLE = 60;

export class LongList {
  constructor(name) {
    this.name = name;
    this.scroll = ScrollHandle.new();
    this.count = 0;
    this.goal = null;
    this.drawn = { start: 0, end: 0 };
  }

  offset() {
    if (this.goal === null) return this.scroll.offset().y;
    return Math.max(0, this.goal * ROW - this.scroll.viewport_size().height / 2);
  }

  follow(cx) {
    if (!covers(this.drawn, this.count, this.offset(), this.scroll.viewport_size().height)) cx.notify();
  }

  reveal(index, cx) {
    this.goal = index;
    cx.notify();
    cx.timer.after(0, (cx) => {
      if (this.goal !== index) return;
      const { start } = this.drawn;
      this.scroll.scroll_to_item(index - start + (start > 0 ? 1 : 0));
      cx.notify();
    });
    cx.timer.after(SETTLE, (cx) => {
      if (this.goal !== index) return;
      this.goal = null;
      this.follow(cx);
    });
  }

  render(rows, draw, style) {
    const { start, end } = this.drawn = rowsInView(rows.length, this.offset(), this.scroll.viewport_size().height);
    this.count = rows.length;
    const space = (n) => div().h(n * ROW).flex_none();
    const soon = (cx) => cx.timer.after(0, (cx) => this.follow(cx));
    return div().flex_1().min_h(0).relative()
      .on_scroll_wheel((_e, cx) => soon(cx))
      .on_window_mouse_move((e, cx) => { if (e.pressed_button === "left") soon(cx); })
      .child(style(v_flex().id(this.name).absolute().inset_0().overflow_y_scroll().track_scroll(this.scroll))
        .when(start > 0, (e) => e.child(space(start)))
        .children(rows.slice(start, end).map((row, i) => draw(row, start + i)))
        .when(end < rows.length, (e) => e.child(space(rows.length - end))))
      .child(Scrollbar.vertical(this.name).absolute().inset_0());
  }
}
