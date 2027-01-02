const PART = 100;
const sizeOf = (file) => file.hits.reduce((sum, hit) => sum + (hit.more ?? 1), 0);
const byName = (nameOf) => (a, b) => (nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : 0);
const fresh = () => ({ dirs: new Map(), files: [], count: 0 });

export const base = (path) => path.slice(path.lastIndexOf("/") + 1);
export const folder = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

export function finish(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export function* planting(files) {
  const root = fresh(), every = [];
  for (const file of files) {
    if (every.length % PART === PART - 1) yield;
    const parts = file.path.split("/"), name = parts.pop(), leaf = { name, path: file.path, hits: file.hits, count: sizeOf(file) };
    let node = root;
    node.count += leaf.count;
    for (const part of parts) {
      if (!node.dirs.has(part)) node.dirs.set(part, fresh());
      node = node.dirs.get(part);
      node.count += leaf.count;
    }
    node.files.push(leaf);
    every.push(leaf);
  }
  return { root, files: every.sort(byName((file) => file.path)) };
}

export function* listing({ root, files }, folded, flat = false) {
  const rows = [];
  const leaf = function* (file, depth) {
    const key = `f:${file.path}`, open = !folded.has(key);
    rows.push({ kind: "file", key, depth, open, name: file.name, path: file.path, count: file.count });
    if (!open) return;
    for (const hit of file.hits) {
      rows.push({ kind: "hit", key: `h:${file.path}:${hit.line}:${hit.start}`, depth: depth + 1, path: file.path, hit });
      if (rows.length % PART === 0) yield;
    }
  };
  const walk = function* (node, path, depth) {
    for (const [first, child] of [...node.dirs].sort(byName((dir) => dir[0]))) {
      let name = first, inner = child;
      while (!inner.files.length && inner.dirs.size === 1) {
        const [next, only] = [...inner.dirs][0];
        name += `/${next}`;
        inner = only;
      }
      const full = path ? `${path}/${name}` : name, key = `d:${full}`, open = !folded.has(key);
      rows.push({ kind: "dir", key, depth, open, name, path: full, count: inner.count });
      if (open) yield* walk(inner, full, depth + 1);
    }
    for (const file of node.files.sort(byName((one) => one.name))) yield* leaf(file, depth);
  };
  if (flat) for (const file of files) yield* leaf(file, 0);
  else yield* walk(root, "", 0);
  return rows;
}

export function without(files, row) {
  if (row.kind === "dir") return files.filter((file) => !file.path.startsWith(`${row.path}/`));
  if (row.kind === "file") return files.filter((file) => file.path !== row.path);
  return files.map((file) => (file.path === row.path ? { ...file, hits: file.hits.filter((hit) => hit !== row.hit) } : file)).filter((file) => file.hits.length);
}

export function nextHit(rows, at, by) {
  for (let i = 1; i <= rows.length; i++) {
    const next = (((at < 0 && by < 0 ? 0 : at) + by * i) % rows.length + rows.length) % rows.length;
    if (rows[next].kind === "hit") return next;
  }
  return -1;
}

export function parentOf(rows, at) {
  for (let i = at - 1; i >= 0; i--) if (rows[i].depth < rows[at].depth) return i;
  return at;
}
