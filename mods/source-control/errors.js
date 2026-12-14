const MOST_LINES = 5, MOST_LETTERS = 300;
const base = (path) => path.slice(path.lastIndexOf("/") + 1);
const some = (names) => (names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);

const KNOWN = [
  [/'([^']+)' is already (?:checked out|used by worktree) at '([^']+)'/, (m) => `“${m[1]}” is open in another folder: ${m[2]}`],
  [/'refs\/heads\/([^']+)' exists; cannot create/, (m) => `A branch named “${m[1]}” is in the way. Choose another name.`],
  [/a branch named '([^']+)' already exists/i, (m) => `“${m[1]}” already exists.`],
  [/Repository not found|repository '[^']*' not found/i, () => "The remote repository wasn't found, or the account git is signed in with can't see it. Check which account you're using."],
  [/Authentication failed|could not read (?:Username|Password)|Permission denied \(|Permission to \S+ denied|returned error: 403/i, () => "The remote refused the account git is signed in with. Check that it's the right one and has access."],
  [/Could not resolve host|Failed to connect|Connection (?:timed out|refused)|Network is unreachable/i, () => "Couldn't reach the remote. Check your internet connection."],
  [/\[rejected\].*\((?:fetch first|non-fast-forward)\)/, () => "The remote has commits you don't have yet. Pull first, then push again."],
  [/Not possible to fast-forward|Diverging branches can't be fast-forwarded/i, () => "You and the remote both have new commits, so this can't be a simple pull. Merge or rebase in the terminal."],
  [/you need to resolve your current index first|cannot switch branch while|Exiting because of an unresolved conflict/i, () => "Finish the merge, rebase or conflict in progress first."],
  [/index\.lock': File exists/, () => "Another git command is running here. Wait for it to finish and try again."],
];

function blocked(text) {
  const names = { changed: [], fresh: [] };
  let into = null;
  for (const line of text.split("\n")) {
    if (/local changes to the following files would be overwritten/i.test(line)) into = names.changed;
    else if (/untracked working tree files would be (?:overwritten|removed)/i.test(line)) into = names.fresh;
    else if (into && /^\s+\S/.test(line)) into.push(base(line.trim().replace(/^"(.*)"$/, "$1")));
    else into = null;
  }
  const all = [...names.changed, ...names.fresh];
  if (!all.length) return null;
  const what = names.changed.length && names.fresh.length ? "changed and new " : names.fresh.length ? "new " : "changed ";
  return `${all.length} ${what}${all.length === 1 ? "file" : "files"} here would be overwritten: ${some(all)}.\nCommit, stash or discard ${all.length === 1 ? "it" : "them"} first. Nothing was changed.`;
}

export function explain(text) {
  const told = blocked(text);
  if (told) return told;
  for (const [pattern, say] of KNOWN) {
    const match = pattern.exec(text);
    if (match) return say(match);
  }
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !/^hint:/.test(l));
  const first = lines.findIndex((l) => /^(?:error|fatal):/.test(l));
  const kept = (first < 0 ? lines.slice(-MOST_LINES) : lines.slice(first, first + MOST_LINES)).map((l) => l.replace(/^(?:error|fatal|remote):\s*/, ""));
  const short = kept.join("\n");
  return short.length > MOST_LETTERS ? `${short.slice(0, MOST_LETTERS).trimEnd()}…` : short;
}
