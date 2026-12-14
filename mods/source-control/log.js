const FIELD = "\x1f", RECORD = "\x1e";
export const LOG_FORMAT = `--format=${RECORD}${["%H", "%h", "%P", "%an", "%ae", "%at", "%D", "%s"].join(FIELD)}`;

export const BRANCH_FORMAT = "--format=%(upstream:short)%1f%(upstream:track,nobracket)%1f%(upstream:remotename)%1f%(upstream:remoteref)";

export function parseLog(text) {
  return text.split(RECORD).slice(1).map((record) => {
    const [hash, short, parents, author, email, time, refs, ...subject] = record.replace(/\n$/, "").split(FIELD);
    return { hash, short, parents: parents ? parents.split(" ") : [], author, email, time: Number(time), refs: refs ? refs.split(", ") : [], subject: subject.join(FIELD) };
  });
}

export function parseBranch(text) {
  const [upstream = "", track = "", remote = "", remoteRef = ""] = text.replace(/\n$/, "").split(FIELD);
  return {
    upstream: track === "gone" ? "" : upstream, remote, remoteRef,
    ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0), behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
  };
}

export const BRANCHES_FORMAT = "--format=%(refname)%1f%(HEAD)%1f%(committerdate:unix)%1f%(symref)";

export function parseBranches(text) {
  const local = [], remote = [];
  for (const line of text.split("\n")) {
    const [ref, head, time, symbolic] = line.split(FIELD);
    if (!ref || symbolic) continue;
    if (ref.startsWith("refs/heads/")) local.push({ name: ref.slice(11), current: head === "*", remote: false, time: Number(time) });
    else remote.push({ name: ref.slice(13), current: false, remote: true, time: Number(time) });
  }
  const here = new Set(local.map((b) => b.name));
  local.sort((a, b) => b.current - a.current);
  return [...local, ...remote.map((b) => ({ ...b, short: b.name.slice(b.name.indexOf("/") + 1) })).map((b) => ({ ...b, here: here.has(b.short) }))];
}

const BAD_NAME = /[\x00-\x20\x7f~^:?*[\\]|\.\.|@\{|\/\/|^[-/]|^@$|^HEAD$|^refs\/|[/.]$|(^|\/)\.|\.lock(\/|$)/;

export function newBranchName(text) {
  const name = text.trim().replace(/\s+/g, "-");
  return name && !BAD_NAME.test(name) ? name : null;
}

export function parseNames(text) {
  const parts = text.split("\0"), files = [];
  for (let i = 0; i + 1 < parts.length; i += 2) files.push({ status: parts[i][0] === "T" ? "M" : parts[i][0], path: parts[i + 1] });
  return files;
}

export function parseRenames(text) {
  const parts = text.split("\0"), files = [];
  for (let i = 0; i + 1 < parts.length;) {
    const status = parts[i++][0], path = parts[i++];
    if (status === "R") files.push({ status, path: parts[i++], from: path });
    else files.push({ status: status === "T" ? "M" : status, path });
  }
  return files;
}

const STEPS = [[31536000, "year"], [2592000, "month"], [604800, "week"], [86400, "day"], [3600, "hour"], [60, "minute"]];
export function ago(time, now = Date.now() / 1000) {
  const seconds = Math.max(0, now - time);
  for (const [size, word] of STEPS) {
    const n = Math.floor(seconds / size);
    if (n) return `${n} ${word}${n === 1 ? "" : "s"} ago`;
  }
  return "just now";
}

export function commitUrl(remote, hash) {
  const m = /^(?:https?|ssh):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(remote) ?? /^(?:[^@/]*@)?([^/:]+):(?!\/)(.+?)(?:\.git)?\/?$/.exec(remote);
  const host = m?.[1].toLowerCase();
  if (!/(^|\.)(github|gitlab|bitbucket)\./.test(host ?? "")) return null;
  const part = host.includes("bitbucket") ? "commits" : host.includes("gitlab") ? "-/commit" : "commit";
  return `https://${host}/${m[2].split("/").map(encodeURIComponent).join("/")}/${part}/${hash}`;
}
