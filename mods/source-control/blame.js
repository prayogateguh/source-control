import { div, svg } from "gpui-kit";
import { HoverCard, h_flex, v_flex } from "gpui-base";
import { exec, notify } from "herdr";
import { ago, around, commitUrl, hostName, parseBlame, parseHunk } from "./log.js";

const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "--literal-pathspecs"];
const WAIT = 120, MOST_TEXT = 400000, MOST_LINES = 6;
const NEW = /no such path|no such ref|bad revision|ambiguous argument 'HEAD'/i;
const PIPED = 'text=$1; shift; printf %s "$text" | git "$@"';

const git = (cwd, on, args) => exec("git", [...READ, ...args], { cwd, on, timeout: 60000 });
const said = async (cwd, on, args) => {
  const r = await git(cwd, on, args);
  return r.code === 0 ? r.stdout.trim() : "";
};

async function blame({ cwd, on, path, line, rev, text }) {
  const args = ["blame", "--porcelain", "-L", `${line},${line}`];
  if (text != null && text.length > MOST_TEXT) return null;
  const r = text != null ? await exec("sh", ["-c", PIPED, "sh", text, ...READ, ...args, "--contents", "-", "--", path], { cwd, on, timeout: 60000 })
    : await git(cwd, on, [...args, ...(rev ? [rev] : []), "--", path]);
  if (r.code === 0) return parseBlame(r.stdout);
  return NEW.test(r.stderr) ? { committed: false } : null;
}

async function details({ cwd, on }, found) {
  const { hash, path, previous, line } = found;
  const [root, short, parent, remotes, pushed, patch] = await Promise.all([
    said(cwd, on, ["rev-parse", "--show-toplevel"]),
    said(cwd, on, ["rev-parse", "--short", hash]),
    said(cwd, on, ["rev-parse", "-q", "--verify", `${hash}^`]),
    said(cwd, on, ["remote"]),
    said(cwd, on, ["for-each-ref", "--count=1", "--format=%(refname)", "--contains", hash, "refs/remotes"]),
    previous ? said(cwd, on, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "-U0", `${previous.hash}:${previous.path}`, `${hash}:${path}`]) : "",
  ]);
  const names = remotes.split("\n"), remote = names.includes("origin") ? "origin" : names[0];
  const url = remote ? await said(cwd, on, ["remote", "get-url", remote]) : "";
  const moved = previous && previous.path !== path;
  return {
    root, short: short || hash.slice(0, 9), before: previous ? previous.hash.slice(0, (short || "123456789").length) : null, link: url ? commitUrl(url, hash) : null, pushed: Boolean(pushed),
    hunk: parseHunk(patch, line) ?? { old: [], fresh: [found.text], at: 0 },
    file: { group: "commit", status: !previous ? "A" : moved ? "R" : "M", path, from: moved ? previous.path : undefined, hash, short: short || hash.slice(0, 9), parent: parent || null },
  };
}

export class Blame {
  look(cx, key, ask) {
    if (key === this.key) return;
    const shown = Boolean(this.found);
    this.key = key;
    this.found = null;
    if (shown) cx.notify();
    if (key === null) return;
    cx.timer.after(WAIT, (cx) => {
      if (this.key !== key) return;
      cx.spawn(async (cx) => {
        const where = ask(), found = await blame(where).catch(() => null);
        if (this.key !== key || !found) return;
        this.found = found;
        cx.notify();
        if (!found.committed) return;
        found.more = await details(where, found).catch(() => null);
        if (this.key === key) cx.notify();
      });
    });
  }

  label(id, t, { short = false, anchor = "top_left", open } = {}) {
    const found = this.found;
    if (!found) return null;
    const text = !found.committed ? "Not committed yet" : short ? `${found.author}, ${ago(found.time)}` : `${found.author}, ${ago(found.time)} • ${found.subject}`;
    const label = div().id(id).min_w(0).truncate().text_color(t.dim).child(text);
    if (!found.committed) return label;
    return HoverCard.new(`${id}-card`).anchor(anchor).open_delay(250).close_delay(250)
      .trigger(label.cursor_pointer().hover((s) => s.text_color(t.muted))).content(card(id, t, found, open));
  }
}

function action(id, icon, label, tip, t, act) {
  return h_flex().id(id).h(22).px(5).gap(5).items_center().rounded(5).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(tip).text_color(t.accent)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); act(cx); })
    .child(svg(`mods/source-control/icons/ui/${icon}.svg`).size(13).flex_none().text_color(t.accent)).when(Boolean(label), (e) => e.child(label));
}

function card(id, t, found, open) {
  const { more } = found, when = new Date(found.time * 1000).toLocaleString();
  const copy = (cx) => { cx.write_to_clipboard(found.hash); notify({ title: `Copied ${more.short}`, level: "success", timeout: 2000 }); };
  const side = (lines, sign, color, at) => [
    ...around(lines, at, MOST_LINES).map(({ line, here }) => div().w_full().truncate().text_color(color).when(here && sign === "+" && lines.length > 1, (e) => e.bg(t.selected)).child(`${sign} ${line.replaceAll("\t", "    ")}`)),
    ...(lines.length > MOST_LINES ? [div().text_color(t.dim).child(`${sign} ${lines.length - MOST_LINES} more`)] : []),
  ];
  const box = v_flex().id(`${id}-box`).w(440).p(12).gap(8).rounded(8).border_1().border_color(t.border).bg(t.popover).text_size(12.5).text_color(t.foreground).shadow_lg()
    .child(h_flex().gap(6).items_center()
      .child(div().min_w(0).truncate().font_semibold().text_color(t.accent).child(found.author))
      .child(div().flex_none().child(ago(found.time))).child(div().flex_none().text_color(t.dim).child(`(${when})`)))
    .child(div().w_full().child(found.subject));
  if (!more) return box;
  return box
    .child(h_flex().pt(6).gap(4).items_center().border_t(1).border_color(t.border)
      .child(action(`${id}-copy`, "copy", more.short, "Copy the commit's hash", t, copy))
      .child(action(`${id}-open`, "columns", "Open changes", "What this commit changed in the file", t, () => open(more.root, more.file)))
      .when(Boolean(more.link) && more.pushed, (e) => e.child(action(`${id}-web`, "globe", `Open on ${hostName(more.link)}`, more.link, t, (cx) => cx.open_url(more.link))))
      .when(Boolean(more.link) && !more.pushed, (e) => e.child(div().px(5).text_color(t.dim).child("Not pushed yet"))))
    .child(v_flex().w_full().p(8).rounded(6).bg(t.background).text_size(12).font_family("JetBrains Mono").children([...side(more.hunk.old, "-", t.ansi1, more.hunk.at), ...side(more.hunk.fresh, "+", t.ansi2, more.hunk.at)]))
    .child(div().text_size(11.5).text_color(t.dim).child(more.before ? `Changes ${more.before} → ${more.short}` : `Added in ${more.short}`));
}
