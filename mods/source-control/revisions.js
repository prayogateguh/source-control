import { LOG_FORMAT, parseLog, parseRenames } from "./log.js";
import { parseStatus } from "./status.js";

const LOG = ["-c", "log.follow=false", "log", "--no-show-signature", LOG_FORMAT];

async function inCommit(run, commit, path, forward) {
  const [parent] = commit.parents, args = ["diff-tree", "-r", "-z", "-M", "--no-commit-id", "--name-status"];
  const files = parseRenames(await run(parent ? [...args, parent, commit.hash] : [...args, "--root", commit.hash]));
  const moved = files.find((f) => f.from === path);
  const file = files.find((f) => f.path === path) ?? (forward ? moved : moved && { status: "D", path });
  return file ? { ...file, group: "commit", hash: commit.hash, short: commit.short, subject: commit.subject, parent: parent ?? null } : null;
}

async function before(run, doc, staged) {
  if (doc.group === "changes" && staged) return staged;
  const commit = doc.group === "commit";
  if (commit && !doc.parent) return null;
  let path = doc.from ?? doc.path;
  if (doc.status === "A" && !doc.from) {
    const out = commit ? await run(["diff-tree", "-r", "-z", "-M", "--name-status", doc.parent, doc.hash]) : await run(["diff-index", "--cached", "-z", "-M", "--name-status", "HEAD"]);
    path = parseRenames(out).find((f) => f.path === path)?.from ?? path;
  }
  const [last] = parseLog(await run([...LOG, "-1", commit ? doc.parent : "HEAD", "--", path]));
  return last ? inCommit(run, last, path, false) : null;
}

async function after(run, doc, staged, changes) {
  if (doc.group === "staged") return changes;
  if (doc.group !== "commit") return null;
  const [first] = parseLog(await run([...LOG, "--reverse", "--topo-order", "--ancestry-path", `${doc.hash}..HEAD`, "--", doc.path]));
  return first ? inCommit(run, first, doc.path, true) : staged ?? changes;
}

const STATUS = ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--"];

export async function latest(run, path) {
  const { changes, conflicts, staged } = parseStatus(await run([...STATUS, path]));
  return changes[0] ?? conflicts[0] ?? staged[0] ?? before(run, { path, group: "changes", status: "M" }, null);
}

export async function revisions(run, doc, was) {
  const [head, status] = await Promise.all([run(["rev-parse", "--verify", "-q", "HEAD"]), run([...STATUS, doc.path])]);
  const seen = `${doc.status}:${head}${status}`;
  if (was?.seen === seen) return was;
  const now = parseStatus(status), staged = now.staged[0] ?? null, changes = now.changes[0] ?? now.conflicts[0] ?? null;
  const [previous, next] = await Promise.all([before(run, doc, staged), after(run, doc, staged, changes)]);
  return { seen, previous, next };
}
