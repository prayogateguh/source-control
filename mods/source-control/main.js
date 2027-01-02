import { View } from "gpui-kit";
import { props } from "herdr";
import { Branches } from "./branches.js";
import { Confirm } from "./confirm.js";
import { Diff } from "./diff.js";
import { Panel } from "./panel.js";

export default class SourceControl extends View {
  init(_props, cx) {
    const p = props();
    this.view = p?.confirm ? new Confirm() : p?.branches ? new Branches() : p?.view === "diff" ? new Diff() : new Panel();
    this.view.init(cx);
  }

  close() {
    this.view.close?.();
  }

  render(cx) {
    return this.view.render(cx);
  }
}
