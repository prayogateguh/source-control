import assert from "node:assert/strict";
import { test } from "node:test";
import { order, parseFiles, parseQuery, rootOf, score, within } from "../match.js";

const FILES = [
  "README.md",
  "lwc/popupCard/popupCard.js",
  "lwc/popupCardAdd/popupCardAdd.html",
  "lwc/popupCardAdd/popupCardAdd.js",
  "lwc/popupCardAdd/labels.js",
  "classes/AddonSelector.cls",
  "classes/AddonSelector.cls-meta.xml",
  "classes/ReservationAddonSelector.cls",
];
const find = (typed, recent = []) => {
  const { words } = parseQuery(typed, "/work/app", "/home/me");
  return order(FILES.map((path) => ({ path, score: score(words, path) })).filter((hit) => hit.score >= 0), recent).map((hit) => hit.path);
};

test("a folder path lists the files in it", () => {
  assert.deepEqual(find("lwc/popupCardAdd/").sort(), FILES.filter((path) => path.startsWith("lwc/popupCardAdd/")).sort());
});

test("a name that starts with the word comes before one that only contains it", () => {
  assert.deepEqual(find("addonselector"), ["classes/AddonSelector.cls", "classes/AddonSelector.cls-meta.xml", "classes/ReservationAddonSelector.cls"]);
});

test("words count in any order and anywhere in the path", () => {
  assert.deepEqual(find("html add"), ["lwc/popupCardAdd/popupCardAdd.html"]);
});

test("letters in order find a name, after the plain matches", () => {
  assert.equal(find("pcadd")[0], "lwc/popupCardAdd/popupCardAdd.js");
  assert.deepEqual(find("zzz"), []);
});

test("a file opened lately wins among equals", () => {
  assert.equal(find("popupcardadd")[0], "lwc/popupCardAdd/popupCardAdd.js");
  assert.equal(find("popupcardadd", ["lwc/popupCardAdd/popupCardAdd.html"])[0], "lwc/popupCardAdd/popupCardAdd.html");
});

test("pasted paths lose what isn't part of the project's own path", () => {
  for (const typed of ["/work/app/README.md", "./README.md", "'README.md'", " README.md "]) assert.deepEqual(parseQuery(typed, "/work/app").words, ["readme.md"], typed);
  assert.deepEqual(parseQuery("~/app/README.md", "/home/me/app", "/home/me").words, ["readme.md"]);
  assert.deepEqual(parseQuery("/work/app-two/README.md", "/work/app").words, ["/work/app-two/readme.md"]);
  assert.deepEqual(parseQuery("/work/app", "/work/app").words, []);
});

test("a line and a column are read off the end", () => {
  assert.deepEqual(parseQuery("labels.js:12"), { words: ["labels.js"], line: 12, column: null });
  assert.deepEqual(parseQuery("labels.js:12:5"), { words: ["labels.js"], line: 12, column: 5 });
  assert.deepEqual(parseQuery("labels.js"), { words: ["labels.js"], line: null, column: null });
});

test("deleted files and repeats are left out", () => {
  assert.deepEqual(parseFiles("a b.js\0gone.js\0c.js\0c.js\0", "gone.js\0"), ["a b.js", "c.js"]);
});

test("the root keeps the spelling of the folder", () => {
  assert.equal(rootOf("/link/app/src/lib", "/real/app\nsrc/lib/\n"), "/link/app");
  assert.equal(rootOf("/link/app", "/real/app\n\n"), "/link/app");
  assert.equal(rootOf("/elsewhere", "/real/app\nsrc/\n"), "/real/app");
});

test("only a file under the folder that Files shows can be selected there", () => {
  assert.equal(within("/r/core", "/r/core/a/b.js"), true);
  assert.equal(within("/r/core/", "/r/core/a.js"), true);
  assert.equal(within("/r/core", "/r/core-old/a.js"), false);
  assert.equal(within("/r/core/sub", "/r/core/a.js"), false);
});
