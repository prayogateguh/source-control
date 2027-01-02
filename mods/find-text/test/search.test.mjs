import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { SCRIPT, acrossLines, args, explain, globs, many, pattern, preview, readLine, reading } from "../search.js";
import { finish } from "../tree.js";

const installed = spawnSync("rg", ["--version"]).status === 0, real = { skip: !installed && "ripgrep isn't installed" };
const FILES = {
  "src/app.js": "const a = getRecords(one);\n\tgetrecords(two); getRecords(three);\n",
  "src/deep/src/more.ts": "x.getRecords(\n",
  "docs/notes.md": "getRecords in text\nnaïve 😀 getRecords(emoji)\n",
  "docs/windows.txt": "first\r\ngetRecords(crlf)\r\n",
  "node_modules/lib/index.js": "getRecords(lib)\n",
  "skipped.log": "getRecords(log)\n",
  ".hidden/file.js": "getRecords(hidden)\n",
  "my file, with {odd} name.js": "getRecords(odd)\n",
  "min.js": `${"x".repeat(1500)}needle${"y".repeat(1000)}needle needle\n`,
  ".gitignore": "*.log\n",
};
let root;

before(() => {
  root = mkdtempSync(join(tmpdir(), "find-text-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  for (const [path, text] of Object.entries(FILES)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
});
after(() => rmSync(root, { recursive: true, force: true }));

const run = (ask) => spawnSync("sh", ["-c", SCRIPT, "find-text", ...args({ include: "", exclude: "", ...ask }, root)], { cwd: root, encoding: "utf8" });
const search = (ask) => {
  const r = run(ask);
  assert.equal(r.stderr, "");
  return Object.fromEntries(finish(reading(r.stdout)).files.map((file) => [file.path, file.hits]));
};
const found = (ask) => Object.keys(search(ask)).sort();

test("plain text is searched as it is typed, in any case, without what git ignores", real, () => {
  const hits = search({ query: "getRecords(" });
  assert.deepEqual(Object.keys(hits).sort(), [".hidden/file.js", "docs/notes.md", "docs/windows.txt", "my file, with {odd} name.js", "src/app.js", "src/deep/src/more.ts"]);
  assert.deepEqual(hits["src/app.js"].map(({ line, start, end }) => [line, start, end]), [[1, 10, 21], [2, 1, 12], [2, 18, 29]]);
});

test("each result says where it is in the line, past letters that take more bytes", real, () => {
  for (const [path, hits] of Object.entries(search({ query: "getRecords", cased: true }))) {
    const lines = FILES[path].split(/\r?\n/);
    for (const hit of hits) {
      assert.equal(hit.text, lines[hit.line - 1]);
      assert.equal(hit.text.slice(hit.start, hit.end), "getRecords");
    }
  }
});

test("match case, whole word and regular expression", real, () => {
  assert.equal(search({ query: "getRecords(", cased: true })["src/app.js"].length, 2);
  assert.deepEqual(found({ query: "getRec", word: true }), []);
  assert.equal(search({ query: "getRecords(", word: true })["src/app.js"].length, 3);
  assert.deepEqual(search({ query: "get\\w+\\((one|three)\\)", regex: true })["src/app.js"].map((hit) => hit.line), [1, 2]);
  assert.deepEqual(found({ query: "one|lgo", regex: true, word: true }), ["src/app.js"]);
  assert.deepEqual(found({ query: "crlf\\)$", regex: true }), ["docs/windows.txt"]);
});

test("files to include and to exclude", real, () => {
  assert.deepEqual(found({ query: "getRecords", include: "src" }), ["src/app.js", "src/deep/src/more.ts"]);
  assert.deepEqual(found({ query: "getRecords", include: "./src/deep" }), ["src/deep/src/more.ts"]);
  assert.deepEqual(found({ query: "getRecords", include: "./deep" }), []);
  assert.deepEqual(found({ query: "getRecords", include: "*.{ts,md}, ./docs/windows.txt" }), ["docs/notes.md", "docs/windows.txt", "src/deep/src/more.ts"]);
  assert.deepEqual(found({ query: "getRecords", include: `${root}/src`, exclude: "deep" }), ["src/app.js"]);
  assert.deepEqual(found({ query: "getRecords", exclude: "*.js, docs/" }), ["src/deep/src/more.ts"]);
});

test("ignored files are searched when asked, and git's own folder never", real, () => {
  const all = found({ query: "getRecords", ignored: true });
  assert.ok(all.includes("skipped.log") && all.includes("node_modules/lib/index.js"));
  assert.deepEqual(found({ query: "repositoryformatversion", ignored: true }), []);
});

test("a very long line is cut, and the results after the cut are counted", real, () => {
  const hits = search({ query: "needle" })["min.js"];
  assert.deepEqual(hits.map(({ start, end, more }) => [start, end, more]), [[1500, 1506, undefined], [2000, 2000, 2]]);
});

test("an empty match shows its line", real, () => {
  assert.deepEqual(search({ query: "^", regex: true })["docs/windows.txt"].map(({ line, start, end }) => [line, start, end]), [[1, 0, 0], [2, 0, 0]]);
});

test("what ripgrep refuses is said in plain words", real, () => {
  assert.match(explain(run({ query: "a(", regex: true }).stderr), /^That regular expression isn't valid: /);
  assert.match(explain(run({ query: "a", include: "a[" }).stderr), /^The filter “.*a\[” isn't valid: /);
  assert.equal(explain(""), "The search failed");
});

test("a list that is too long stops, and says so", () => {
  const line = (n) => `\x1b[0m./a.js\x1b[0m\0\x1b[0m${n}\x1b[0m:\x1b[0m\x1b[38;2;1;2;3mx\x1b[0m\n`, out = [1, 2, 3].map(line).join("");
  assert.equal(finish(reading(out, 3)).limited, false);
  assert.equal(finish(reading(out, 2)).limited, true);
  assert.equal(finish(reading(out, 2)).files[0].hits.length, 2);
  assert.equal(finish(reading(out.slice(0, -1), 9)).limited, true);
  assert.deepEqual(finish(reading("")), { files: [], limited: false });
});

test("text that only looks cut stays as it is", () => {
  assert.equal(readLine("a [... 2 more matches]").text, "a [... 2 more matches]");
});

test("filters keep a comma inside braces", () => {
  assert.deepEqual(globs("*.{a,b} , ./c/,, ."), ["**/*.{a,b}", "**/*.{a,b}/**", "/c", "/c/**"]);
  assert.deepEqual(globs("/work/app/src,/work/app", "/work/app"), ["/src", "/src/**"]);
});

test("a whole word ends only where the text has a letter", () => {
  assert.equal(pattern({ query: "a.b(", word: true }), "\\ba\\.b\\(");
  assert.equal(pattern({ query: "a|b", word: true, regex: true }), "\\b(?:a|b)\\b");
});

test("a result is shown with a little of the line before it", () => {
  const text = "\t\tMap<Id, Account> accountMap = new Map<Id, Account>(AccountController.getRecords(params));", start = text.indexOf("getRecords(");
  assert.deepEqual(preview({ text, start, end: start + 11 }), { before: "…Account>(AccountController.", match: "getRecords(", after: "params));" });
  assert.equal(preview({ text: "\treturn x", start: 8, end: 9 }).before, "return ");
  assert.equal(preview({ text: "  global static List<Translation> x", start: 34, end: 35 }).before, "…static List<Translation> ");
});

test("a long word before a result is cut", () => {
  const text = `${"w".repeat(90)}x`;
  assert.equal(preview({ text, start: 90, end: 91 }).before, `…${"w".repeat(26)}`);
});

test("a pattern that asks for a line break is noticed", () => {
  assert.ok(acrossLines({ query: "a\\nb", regex: true }));
  assert.ok(!acrossLines({ query: "a\\\\nb", regex: true }));
  assert.ok(!acrossLines({ query: "a\\nb", regex: false }));
});

test("numbers read well", () => {
  assert.equal(many(1, "file"), "1 file");
  assert.equal(many(1234567, "result"), "1,234,567 results");
});
