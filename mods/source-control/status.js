const letter = (c) => (c === "?" ? "U" : c === "T" ? "M" : c);

export function parseStatus(text, most = 2000) {
  const groups = { conflicts: [], staged: [], changes: [] };
  const entries = text.split("\0").filter(Boolean);
  for (const entry of entries.slice(0, most)) {
    const x = entry[0], y = entry[1], path = entry.slice(3);
    if (!path || path.endsWith("/")) continue;
    if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) {
      groups.conflicts.push({ path, group: "conflicts", status: "!" });
      continue;
    }
    if (x !== " " && x !== "?") groups.staged.push({ path, group: "staged", status: letter(x) });
    if (y !== " ") groups.changes.push({ path, group: "changes", status: letter(y), untracked: x === "?" });
  }
  return { ...groups, limited: entries.length > most };
}

export function batchesOf(items, sizeOf = (item) => item.length, room = 60000, most = 1000) {
  const out = [];
  let some = [], used = 0;
  for (const item of items) {
    const size = sizeOf(item) + 1;
    if (some.length && (some.length >= most || used + size > room)) { out.push(some); some = []; used = 0; }
    some.push(item);
    used += size;
  }
  if (some.length) out.push(some);
  return out;
}

export function parseKept(text, count) {
  const all = text.trim().split("\n"), marks = all.slice(0, count), hashes = all.slice(count);
  let next = 0;
  const kept = marks.map((mark) => (mark[0] === "=" ? `${hashes[next++]}${mark.slice(1)}` : mark));
  if (marks.length !== count || next !== hashes.length) throw new Error("Git didn't answer for every file");
  return kept;
}

export const filesIn = (files, dir) => files.filter((f) => f.path.startsWith(`${dir}/`));

export function parseTrashed(text, places) {
  const moved = text.split("\n").filter((l) => l.startsWith('# Moved "')), found = [];
  for (const { path, full } of places) {
    const start = `# Moved "${full}" to "`.normalize(), line = moved.find((l) => l.normalize().startsWith(start));
    if (line) found.push({ path, from: line.normalize() === line ? line.slice(start.length, -1) : line.slice(line.lastIndexOf('" to "') + 6, -1) });
  }
  return found;
}

export function treeRows(files, folded, prefix = "") {
  const root = { dirs: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split("/"), name = parts.pop();
    let node = root;
    for (const part of parts) {
      if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    node.files.push({ name, file });
  }
  const rows = [], byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const walk = (node, path, depth) => {
    for (const [first, child] of [...node.dirs].sort((a, b) => byName(a[0], b[0]))) {
      let name = first, inner = child;
      while (!inner.files.length && inner.dirs.size === 1) {
        const [next, only] = [...inner.dirs][0];
        name += `/${next}`;
        inner = only;
      }
      const full = path ? `${path}/${name}` : name, key = `${prefix}:${full}`, open = !folded.has(key);
      rows.push({ dir: true, name, path: full, key, depth, open });
      if (open) walk(inner, full, depth + 1);
    }
    for (const { name, file } of node.files.sort((a, b) => byName(a.name, b.name))) rows.push({ name, file, depth, key: `${prefix}:${file.path}` });
  };
  walk(root, "", 0);
  return rows;
}
