import { div, svg } from "gpui-kit";

const ICONS = {
  cls: "salesforce", trigger: "salesforce", apex: "salesforce", soql: "salesforce", json: "json", xml: "xml", js: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "react", jsx: "react", html: "html", css: "css", scss: "css", md: "markdown", py: "python", yml: "yaml", yaml: "yaml",
  sh: "console", zsh: "console", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "svg",
};

export const fileIcon = (path) => `mods/find-text/icons/${ICONS[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "file"}.svg`;
export const glyph = (name) => svg(`mods/find-text/icons/ui/${name}.svg`);

function button(id, tip, t, act, enabled) {
  return div().id(id).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).size(22).flex_none().flex().items_center().justify_center().rounded(5).tooltip(tip)
    .when(enabled, (e) => e.cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); act(cx); }))
    .when(!enabled, (e) => e.opacity(0.35));
}

export function iconButton(id, icon, tip, t, act, enabled = true) {
  return button(id, tip, t, act, enabled).when(enabled, (e) => e.hover((s) => s.bg(t.raised))).child(glyph(icon).size(14).text_color(t.foreground));
}

export function toggle(id, face, tip, t, on, act) {
  return button(id, tip, t, act, true).border_1().border_color(on ? t.accent : "#00000000").text_size(11.5).text_color(on ? t.foreground : t.muted)
    .when(on, (e) => e.bg(t.selected)).when(!on, (e) => e.hover((s) => s.bg(t.raised))).child(face);
}
