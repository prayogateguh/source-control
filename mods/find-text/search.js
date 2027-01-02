export const MOST = 10000;
const WIDE = 2000, MOST_BYTES = 6000000, PART = 50, BEFORE = 26, MIDDLE = 250, AFTER = 250;
const MARK = "\x1b[0m\x1b[38;2;1;2;3m", PLAIN = "\x1b[0m";

export const SCRIPT = `command -v rg >/dev/null 2>&1 || exit 127
rg "$@" | head -n ${MOST + 1} | head -c ${MOST_BYTES}`;

function terms(text) {
  const out = [""];
  let depth = 0;
  for (const letter of text) {
    if (letter === "{") depth++;
    if (letter === "}" && depth) depth--;
    if (letter === "," && !depth) out.push("");
    else out[out.length - 1] += letter;
  }
  return out.map((term) => term.trim()).filter(Boolean);
}

export function globs(text, root = "") {
  return terms(text).flatMap((term) => {
    const near = root && `${term}/`.startsWith(`${root}/`) ? `.${term.slice(root.length)}` : term, path = near.replace(/\/+$/, "");
    if (!path || path === ".") return [];
    const glob = path.startsWith("./") ? path.slice(1) : /^(?:\/|\*\*\/)/.test(path) ? path : `**/${path}`;
    return [glob, `${glob}/**`];
  });
}

export function pattern({ query, word, regex }) {
  if (!word) return query;
  const body = regex ? `(?:${query})` : query.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  return `${/^\w/.test(query) ? "\\b" : ""}${body}${/\w$/.test(query) ? "\\b" : ""}`;
}

export function args(ask, root) {
  const plain = !ask.regex && !ask.word;
  const filters = [...globs(ask.include, root), ...globs(ask.exclude, root).map((glob) => `!${glob}`), ...(ask.ignored ? [] : ["!node_modules"]), "!.git"];
  return [
    "--no-config", "--no-messages", "--color=always", ...["path:none", "line:none", "column:none", "match:none", "match:fg:1,2,3"].map((color) => `--colors=${color}`),
    "--null", "--no-heading", "--with-filename", "--line-number", "--crlf", "--hidden", `--max-columns=${WIDE}`, "--max-columns-preview", "--engine=auto",
    ask.cased ? "--case-sensitive" : "--ignore-case", ...(plain ? ["--fixed-strings"] : []), ...(ask.ignored ? ["--no-ignore"] : []),
    ...filters.map((glob) => `--glob=${glob}`), `--regexp=${pattern(ask)}`, "--", "./",
  ];
}

export function explain(said) {
  const text = said.trim();
  const glob = /error parsing glob '([^']*)': (.+)/.exec(text);
  if (glob) return `The filter “${glob[1]}” isn't valid: ${glob[2]}`;
  const wrong = /PCRE2: error compiling pattern at offset \d+: (.+)/.exec(text) ?? /^error: (.+)/m.exec(text);
  if (wrong) return `That regular expression isn't valid: ${wrong[1]}`;
  return text.split("\n")[0].replace(/^rg: /, "") || "The search failed";
}

export const acrossLines = ({ query, regex }) => Boolean(regex) && /(?:^|[^\\])(?:\\\\)*\\n/.test(query);

export function readLine(raw, wide = WIDE) {
  let line = raw.endsWith("\r") ? raw.slice(0, -1) : raw, text = "", at = 0, more = 0;
  const cut = / \[\.\.\. (?:(\d+) more match(?:es)?|omitted end of long line)\]$/.exec(line), short = cut && cut.index * 3 >= wide, spans = [];
  if (short) { line = line.slice(0, cut.index); more = Number(cut[1] ?? 0); }
  for (let open = line.indexOf(MARK); open >= 0; open = line.indexOf(MARK, at)) {
    const from = open + MARK.length, close = line.indexOf(PLAIN, from), to = close < 0 ? line.length : close;
    text += line.slice(at, open);
    spans.push({ start: text.length, end: text.length + to - from });
    text += line.slice(from, to);
    at = close < 0 ? to : to + PLAIN.length;
  }
  text += line.slice(at);
  if (more && spans.at(-1)?.end === text.length) spans.pop();
  if (!spans.length && !more) spans.push({ start: 0, end: 0 });
  if (more) spans.push({ start: text.length, end: text.length, more });
  return { text, spans };
}

export function* reading(out, most = MOST) {
  const files = new Map();
  let at = 0, lines = 0, count = 0, limited = false;
  while (at < out.length) {
    const end = out.indexOf("\n", at);
    if (end < 0 || lines >= most || count >= most) { limited = true; break; }
    if (++lines % PART === 0) yield;
    const nul = out.indexOf("\0", at), from = at + PLAIN.length;
    if (nul > 0 && nul < end) {
      const path = out.slice(from, nul - PLAIN.length).replace(/^\.\//, ""), digits = nul + 1 + PLAIN.length, stop = out.indexOf(PLAIN, digits);
      const line = Number(out.slice(digits, stop)), { text, spans } = readLine(out.slice(stop + PLAIN.length + 1, end));
      if (!files.has(path)) files.set(path, { path, hits: [] });
      for (const span of spans) files.get(path).hits.push({ line, text, ...span });
      count += spans.reduce((sum, span) => sum + (span.more ?? 1), 0);
    }
    at = end + 1;
  }
  return { files: [...files.values()], limited };
}

const flat = (text) => text.replace(/[\x00-\x1f]/g, " ");

const inWord = (text, at) => /^\w\w$/.test(text.slice(at - 1, at + 1));

function tail(text) {
  const far = text.length - BEFORE;
  if (far <= 0) return text;
  let from = far;
  while (from > 0 && far - from < BEFORE && inWord(text, from)) from--;
  return from ? `…${text.slice(inWord(text, from) ? far : from).trimStart()}` : text;
}

export function preview({ text, start, end }) {
  return { before: flat(tail(text.slice(0, start).trimStart())), match: flat(text.slice(start, Math.min(end, start + MIDDLE))), after: flat(text.slice(end, end + AFTER)) };
}

export const thousands = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
export const many = (n, one) => `${thousands(n)} ${one}${n === 1 ? "" : "s"}`;
