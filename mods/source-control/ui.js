import { div, svg } from "gpui-kit";
import { window } from "herdr";

const ICONS = {
  cls: "salesforce", trigger: "salesforce", apex: "salesforce", soql: "salesforce", json: "json", xml: "xml", js: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "react", jsx: "react", html: "html", css: "css", scss: "css", md: "markdown", py: "python", yml: "yaml", yaml: "yaml",
  sh: "console", zsh: "console", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "svg",
};
const extension = (path) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();

export const fileIcon = (path) => `mods/source-control/icons/${ICONS[extension(path)] ?? "file"}.svg`;
export const glyph = (name) => svg(`mods/source-control/icons/ui/${name}.svg`);

const LANGUAGES = {
  cls: "java", trigger: "java", apex: "java", ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", yml: "yaml",
  jsonc: "json", svelte: "html", vue: "html", page: "html", cmp: "html", svg: "xml", markdown: "md", mdx: "md",
};
export const language = (path) => LANGUAGES[extension(path)] ?? extension(path);

export const statusColor = (t, status) => (status === "A" || status === "U" ? t.ansi2 : status === "D" || status === "!" ? t.ansi1 : t.ansi3);
export const statusWord = { A: "Added", U: "New", D: "Deleted", M: "Modified", R: "Renamed", "!": "Conflict" };

export function iconButton(id, icon, tip, t, act, { size = 22, enabled = true } = {}) {
  return div().id(id).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).size(size).flex_none().flex().items_center().justify_center().rounded(5)
    .when(enabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.raised)).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }))
    .when(!enabled, (e) => e.opacity(0.35))
    .tooltip(tip).child(glyph(icon).size(14).text_color(t.foreground));
}

export function toggle(id, face, tip, t, on, act) {
  return div().id(id).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer().tooltip(tip)
    .border_1().border_color(on ? t.accent : "#00000000").text_size(11.5).text_color(on ? t.foreground : t.muted)
    .when(on, (e) => e.bg(t.selected)).when(!on, (e) => e.hover((s) => s.bg(t.raised)))
    .on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(face);
}

const MAC = { main: "⌘", shift: "⇧", enter: "↩", escape: "Esc" }, OTHERS = { main: "Ctrl", shift: "Shift", enter: "Enter", escape: "Esc" };
export function keyLabel(...keys) {
  const mac = window()?.platform === "macos", names = mac ? MAC : OTHERS;
  return keys.map((key) => names[key] ?? key.toUpperCase()).join(mac ? "" : "+");
}
