import { View } from "gpui-kit";
import { props } from "herdr";
import { Button } from "./button.js";
import { Panel } from "./panel.js";

export default class FindText extends View {
  init(_props, cx) {
    this.view = props()?.button ? new Button() : new Panel();
    this.view.init(cx);
  }

  render(cx) {
    return this.view.render(cx);
  }
}
