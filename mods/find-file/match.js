export const base = (path) => path.slice(path.lastIndexOf("/") + 1);
export const folder = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

export function parseQuery(typed, root = "", home = "") {
  let text = typed.trim().replace(/^(["'`])(.*)\1$/, "$2");
  const place = /^(.*?):(\d+)(?::(\d+))?:?$/.exec(text);
  const line = place ? Number(place[2]) || null : null, column = line ? Number(place[3]) || null : null;
  if (place) text = place[1];
  if (home && text.startsWith("~/")) text = home + text.slice(1);
  if (root && `${text}/` === `${root}/`) text = "";
  else if (root && text.startsWith(`${root}/`)) text = text.slice(root.length + 1);
  if (text.startsWith("./")) text = text.slice(2);
  return { words: text.toLowerCase().split(/\s+/).filter(Boolean), line, column };
}

function inOrder(word, text) {
  let at = -1;
  for (const letter of word) {
    at = text.indexOf(letter, at + 1);
    if (at < 0) return false;
  }
  return true;
}

function rankWord(word, path, name) {
  if (!path.includes(word)) return !word.includes("/") && word.length > 1 && inOrder(word, name) ? 5 : -1;
  if (word.includes("/")) return path === word ? 0 : path.startsWith(word) || path.endsWith(word) ? 1 : 2;
  if (name === word || name.startsWith(`${word}.`)) return 0;
  if (name.startsWith(word)) return 1;
  return name.includes(word) ? 2 : 4;
}

export function score(words, path) {
  const low = path.toLowerCase(), name = base(low);
  let total = 0;
  for (const word of words) {
    const rank = rankWord(word, low, name);
    if (rank < 0) return -1;
    total += rank;
  }
  return total * 1000 + Math.min(path.length, 999);
}

export function order(hits, recent) {
  const lately = new Set(recent);
  const value = (hit) => hit.score - (lately.has(hit.path) ? 500 : 0);
  return hits.sort((a, b) => value(a) - value(b) || (a.path < b.path ? -1 : 1));
}

export function parseFiles(listed, deleted) {
  const gone = new Set(deleted.split("\0"));
  return [...new Set(listed.split("\0"))].filter((path) => path && !gone.has(path));
}

export function rootOf(cwd, said) {
  const [top, prefix = ""] = said.split("\n"), inside = prefix.replace(/\/$/, "");
  if (!inside) return cwd.replace(/(.)\/+$/, "$1");
  return cwd.endsWith(`/${inside}`) ? cwd.slice(0, -inside.length - 1) : top;
}

export const within = (folder, path) => path.startsWith(`${folder.replace(/\/+$/, "")}/`);
