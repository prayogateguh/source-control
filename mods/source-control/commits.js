import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { notify, settings, shared, spaces } from "herdr";
import { askPush } from "./confirm.js";
import * as git from "./git.js";
import { ago, commitUrl } from "./log.js";
import { LongList } from "./longlist.js";
import { LEAST, ROW, savedShare, shareOf } from "./rows.js";
import { fileIcon, glyph, iconButton, statusColor, statusWord } from "./ui.js";

const PAGE = 50;
const EMPTY = { commits: [], more: false, upstream: "", remote: "", remoteRef: "", ahead: 0, behind: 0, unpushed: new Set() };
const amount = (n) => `${n} ${n === 1 ? "commit" : "commits"}`;

function tintOf(t, text) {
  const tints = [t.ansi4, t.ansi2, t.ansi5, t.ansi3, t.ansi6, t.ansi1];
  let sum = 0;
  for (const c of text) sum = (sum * 31 + c.codePointAt(0)) >>> 0;
  return tints[sum % tints.length];
}

export class Commits {
  constructor(panel) {
    this.panel = panel;
    this.list = new LongList("sc-log");
    this.open = localStorage.getItem("commits") !== "closed";
    this.share = savedShare(localStorage.getItem("commits-share"));
    this.sizing = false;
    this.reset();
  }

  reset() {
    this.info = EMPTY;
    this.branch = null;
    this.limit = PAGE;
    this.opened = new Set();
    this.files = new Map();
    this.ready = false;
    this.error = null;
  }

  async read(root, on, branch) {
    const { open } = this;
    try {
      this.info = await git.history(root, on, branch, open ? this.limit : 1);
      this.branch = branch;
      this.error = null;
    } catch (e) { this.error = git.message(e); }
    this.ready = open;
  }

  toggle(cx) {
    this.open = !this.open;
    localStorage.setItem("commits", this.open ? "open" : "closed");
    if (this.open) this.panel.refresh(cx);
    cx.notify();
  }

  expand(commit, cx) {
    const { hash } = commit, { root, on } = this.panel, { files } = this;
    cx.notify();
    if (this.opened.delete(hash)) return;
    this.opened.add(hash);
    if (files.get(hash)?.list) return;
    files.set(hash, {});
    cx.spawn(async (cx) => {
      try { files.set(hash, { list: await git.commitFiles(root, on, commit) }); }
      catch (e) { files.set(hash, { error: git.message(e) }); }
      cx.notify();
    });
  }

  sync(cx, what, work) {
    const { panel } = this, { root, on } = panel;
    cx.spawn((cx) => panel.act(cx, async () => { await work(root, on); git.changed(root, on); }, `Couldn't ${what}`));
  }

  get unpublished() {
    const { info, panel } = this;
    return Boolean(panel.root && panel.branch && this.branch === panel.branch && info.remote && !info.upstream && info.commits.length);
  }

  get pending() {
    const { info, panel } = this;
    return Boolean(panel.root && panel.branch && this.branch === panel.branch && info.upstream && (info.ahead || info.behind));
  }

  check(cx) {
    const { remote } = this.info;
    if (remote && !this.panel.locked) this.sync(cx, `check ${remote}`, (root, on) => git.fetchFrom(root, on, remote));
    else this.panel.refresh(cx);
  }

  counts(t) {
    const { ahead, behind, upstream } = this.info;
    return h_flex().id("sc-pending").h(22).px(4).gap(5).items_center().flex_none().text_color(t.muted).tooltip(`${this.state()} (${upstream})`)
      .child(`${behind}↓`).child(`${ahead}↑`);
  }

  push() {
    const { panel, info } = this, { branch } = panel;
    const request = { owner: panel.id, root: panel.root, on: panel.on, branch, remote: info.remote, ref: info.remoteRef || `refs/heads/${branch}`, publish: !info.upstream };
    askPush(request, info.upstream ? `${amount(info.ahead)} on “${branch}” will be sent to ${info.upstream}.` : `“${branch}” isn't on ${info.remote} yet. This creates it there.`);
  }

  state() {
    const { info, panel } = this;
    if (!panel.branch) return "No branch checked out";
    if (!info.remote) return "No remote";
    if (!info.upstream) return `Not on ${info.remote} yet`;
    const parts = [info.ahead && `${info.ahead} to push`, info.behind && `${info.behind} to pull`].filter(Boolean);
    return parts.join(", ") || `Up to date with ${info.remote}`;
  }

  header(t) {
    const { info, panel, open } = this, free = Boolean(panel.root && this.ready && !panel.locked), branch = Boolean(panel.branch && info.remote);
    return h_flex().id("sc-commits").h(32).flex_none().pl(12).pr(10).gap(4).items_center().cursor_pointer().on_click((_e, cx) => this.toggle(cx))
      .child(glyph(open ? "chevron-down" : "chevron-right").size(12).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().font_medium().child("Commits"))
      .when(open, (e) => e
        .child(iconButton("sc-push", "up", info.upstream ? "Push" : "Publish this branch", t, () => this.push(), { enabled: free && branch && info.commits.length > 0 && (!info.upstream || info.ahead > 0) }))
        .child(iconButton("sc-pull", "down", "Pull (fast-forward only)", t, (cx) => this.sync(cx, "pull", git.pull), { enabled: free && Boolean(info.upstream) }))
        .child(iconButton("sc-fetch", "refresh", "Fetch", t, (cx) => this.sync(cx, "fetch", (root, on) => git.fetchFrom(root, on, info.remote)), { enabled: free && Boolean(info.remote) })));
  }

  commitRow(commit, t) {
    const { info, panel } = this, { hash, short, author, email, subject, time } = commit, key = `@${hash}`;
    const open = this.opened.has(hash), hot = panel.hot === key, waiting = info.unpushed.has(hash);
    const who = email && email === info.me ? "You" : author, name = [...who].length > 12 ? `${[...who].slice(0, 11).join("").trim()}…` : who, tip = Boolean(info.upstream) && commit.refs.includes(`refs/remotes/${info.upstream}`);
    const link = waiting || !info.url ? null : commitUrl(info.url, hash);
    return h_flex().id(`sc-${key}`).h(ROW).flex_none().px(6).gap(6).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_hover((over, cx) => panel.hover(key, over, cx)).on_click((_e, cx) => this.expand(commit, cx))
      .tooltip(`${subject}\n${author}, ${new Date(time * 1000).toLocaleString()}\n${short}${waiting ? ", not pushed yet" : ""}`)
      .child(glyph(open ? "chevron-down" : "chevron-right").size(12).flex_none().text_color(t.dim))
      .child(div().size(16).flex_none().flex().items_center().justify_center().rounded(8).bg(tintOf(t, email || author)).text_size(9.5).font_semibold().text_color(t.background).child(([...author.trim()][0] ?? "?").toUpperCase()))
      .when(waiting, (e) => e.child(glyph("up").size(12).flex_none().text_color(t.accent)))
      .when(tip, (e) => e.child(h_flex().flex_none().h(16).px(5).gap(3).items_center().rounded(4).bg(t.raised).text_size(10.5).text_color(t.muted).child(glyph("cloud").size(10)).child(info.remote)))
      .child(div().flex_1().min_w(0).truncate().child(subject))
      .when(!hot, (e) => e.child(div().flex_none().text_size(11).text_color(t.dim).child(`${name}, ${ago(time)}`)))
      .when(hot, (e) => e.child(iconButton(`sc-copy-${hash}`, "copy", `Copy ${short}`, t, (cx) => { cx.write_to_clipboard(hash); notify({ title: `Copied ${short}`, level: "success", timeout: 2000 }); })))
      .when(hot && Boolean(link), (e) => e.child(iconButton(`sc-web-${hash}`, "globe", "Open on the web", t, (cx) => cx.open_url(link))));
  }

  fileRow(commit, { path, status }, t) {
    const { panel } = this, { root, on } = panel, key = `@${commit.hash}:${path}`, hot = panel.hot === key;
    const shown = shared(`${git.MOD}.open`)?.[spaces().find((s) => s.active)?.id];
    const picked = shown?.root === root && shown.group === "commit" && shown.hash === commit.hash && shown.path === path;
    return h_flex().id(`sc-${key}`).h(ROW).flex_none().pl(30).pr(8).gap(6).items_center().rounded(6).cursor_pointer().tooltip(path)
      .when(picked, (e) => e.bg(t.selected)).when(!picked, (e) => e.hover((s) => s.bg(t.hover)))
      .on_hover((over, cx) => panel.hover(key, over, cx))
      .on_click(() => git.openDiff(root, on, { path, status, group: "commit", hash: commit.hash, short: commit.short, parent: commit.parents[0] ?? null }))
      .child(image(fileIcon(path)).size(15).flex_none())
      .child(div().flex_none().max_w(hot ? 210 : 240).truncate().when(status === "D", (e) => e.line_through().text_color(t.muted)).child(git.base(path)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(git.folder(path)))
      .when(hot && panel.editor && status !== "D", (e) => e.child(iconButton(`sc-now-${key}`, "open", "Open the file as it is now", t, (cx) => git.openIfThere(cx, root, on, path))))
      .child(div().id(`sc-how-${key}`).w(14).flex_none().text_right().text_size(11.5).text_color(statusColor(t, status)).tooltip(statusWord[status] ?? "Changed").child(status));
  }

  rows(t) {
    const { info, panel } = this, out = [], note = (text, left = 8) => () => h_flex().h(ROW).flex_none().pl(left).text_size(12).text_color(t.dim).child(text);
    if (this.error) return [note(this.error)];
    if (!panel.root) return [];
    if (!this.ready) return [note("Loading commits…")];
    out.push(() => h_flex().h(ROW).flex_none().px(6).gap(6).items_center().text_color(t.muted)
      .child(glyph("cloud").size(14).flex_none().text_color(t.dim))
      .child(div().flex_none().child(this.state()))
      .when(this.unpublished, (e) => e.child(div().flex_1()).child(h_flex().id("sc-publish").h(20).px(8).gap(5).items_center().flex_none().rounded(5).bg(t.solid).text_color(t.solid_foreground).text_size(11.5)
        .tooltip(`Create “${panel.branch}” on ${info.remote}`).when(panel.locked, (e) => e.opacity(0.5)).when(!panel.locked, (e) => e.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(() => this.push()))
        .child(glyph("publish").size(12).flex_none().text_color(t.solid_foreground)).child("Publish branch")))
      .when(!this.unpublished && Boolean(info.fetched), (e) => e.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`Last fetched ${ago(info.fetched)}`))));
    if (!info.commits.length) out.push(note("No commits yet"));
    for (const commit of info.commits) {
      out.push(() => this.commitRow(commit, t));
      if (!this.opened.has(commit.hash)) continue;
      const { list, error } = this.files.get(commit.hash) ?? {};
      if (!list) out.push(note(error ?? "Loading files…", 30));
      else if (!list.length) out.push(note("No changed files", 30));
      else out.push(...list.slice(0, 500).map((file) => () => this.fileRow(commit, file, t)));
      if (list?.length > 500) out.push(note(`And ${list.length - 500} more files`, 30));
    }
    if (info.more) out.push(() => div().id("sc-more").h(ROW).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.limit += PAGE; panel.refresh(cx); }).child("Show more commits"));
    return out;
  }

  drag(e, cx) {
    if (!this.sizing) return;
    if (e.pressed_button !== "left") return this.drop(cx);
    const zoom = settings().zoom || 1, share = shareOf(e.local_position.y / zoom, e.bounds.height / zoom);
    if (share === this.share) return;
    this.share = share;
    cx.notify();
  }

  drop(cx) {
    if (!this.sizing) return;
    this.sizing = false;
    localStorage.setItem("commits-share", String(this.share));
    cx.notify();
  }

  grip() {
    return div().id("sc-commits-grip").absolute().top(0).left(0).right(0).h(6).cursor_row_resize()
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.sizing = true;
        if (e.click_count === 2) { this.share = 0.5; this.drop(cx); }
        cx.notify();
      });
  }

  render(t) {
    return v_flex().relative().flex_none().border_t(1).border_color(t.border)
      .when(this.open, (e) => e.h(`${this.share * 100}%`).min_h(LEAST))
      .child(this.header(t))
      .when(this.open, (e) => e.child(this.list.render(this.rows(t), (e) => e.px(6).pb(6))).child(this.grip()));
  }
}
