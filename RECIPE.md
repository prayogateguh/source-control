# Source Control

Click a changed file and it opens as a side-by-side diff you can type in. The Changes panel lists staged and unstaged files as a tree, with buttons to open, discard, stage and commit. In the diff, the old version is on the left, the live file is on the right, and every change has its own revert and stage button between the two.

![Source Control](preview.png)

## What you see

**The panel**, for a narrow column (about 300 to 380 px):

- A header, 32 px when `bare` and 42 px otherwise: "Changes", the branch name in dim text on the right, and a refresh button.
- A commit message field, 32 px high, and under it a full-width button, 30 px high. Its label says what it will do: "Commit 3 staged" when anything is staged, "Commit all 5" when nothing is.
- The list, in 26 px rows: "Conflicts", "Staged changes" and "Changes", each with a count. A group with no files isn't shown. Files sit in a tree, and folders with a single child share one row (`src/main/classes`).
- A file row has a colored file icon, the name and a status letter: M, A, D, U for a new file, `!` for a conflict. A deleted file's name is struck through.

**The diff**, in its own tab named "Changes":

- A 38 px header: icon, file name, a dot while there are unsaved edits, the status word, the folder, the number of changes, then buttons for previous change, next change, hide or show the old version, open in the editor, discard, stage and save.
- Old version on the left, live file on the right, a 50 px strip between them. Code uses the app's font and size; a row is `ceil(size * 1.55)` px, so 21 px at size 13.
- Removed lines sit on a red band (`theme().ansi1`) and added lines on a green band (`theme().ansi2`), both at alpha `2e`. Where one side has fewer lines, a diagonal hatch fills the gap so both sides stay level.
- In the strip, beside each change: an arrow to revert it and a plus to stage it.

All colors come from `theme()`, so it follows the person's theme.

## How it behaves

Agent statuses (working, blocked, done, idle) aren't shown. The panel follows the git repository of the focused pane.

- **Click a file:** opens its diff. Each space keeps one Changes tab and reuses it.
- **Hover a file:** shows open in the editor, discard and stage, or unstage for a staged file. Hovering a group header shows stage all or unstage all, and discard all for Changes, which leaves new files alone.
- **Type on the right:** the bands and gaps follow as you type. Nothing is written until `cmd-s` or the save button. Unsaved edits are kept per file, also across a restart.
- **Revert a change:** puts the old lines back, and saves at once unless the file already had unsaved edits.
- **Stage a change:** stages only that change. In a staged file's diff the button is a minus and unstages it.
- **Discard:** asks first. Enter confirms, Escape cancels. A notification then offers undo for 12 seconds; the palette entry "Source Control: Undo Discard" works after that. New files go to the Trash.
- **Commit:** takes the staged files only. With nothing staged it takes every change, new files included.
- **The file changes on disk during an edit:** a bar offers "Use the file on disk" or "Save my version". Nothing is overwritten before the person picks.
- `alt-f5` and `alt-shift-f5` go to the next and previous change.

Nothing is animated.

## Built from

One mod, `source-control`, with `"place": "none"`. It draws one of three views, by its props:

| Props | View |
| --- | --- |
| `{ "bare": true }`, or none | the panel; `bare` drops its own frame |
| `{ "view": "diff", "space": <id> }` | the diff; the panel opens this itself |
| `{ "confirm": { ... } }` | the discard dialog; opened with `openOverlay` |

To show it, put the panel where the built-in `changes` mod is in the layout: `{ "mod": "source-control", "props": { "bare": true } }`. Merge `keys.json` into the person's keys.

| File | Job |
| --- | --- |
| `main.js` | picks the view |
| `panel.js` | the list and the commit box |
| `diff.js` | the editable diff |
| `confirm.js` | the discard dialog |
| `lines.js` | line diff, row layout, revert, line endings; no Herdr imports |
| `status.js` | reads `git status`, builds the tree |
| `git.js` | every git call, discard and undo |
| `ui.js` | icons, colors, languages, buttons |
| `test/` | `node --test mods/source-control/test/` |

**Programs it runs:** `git`, `sh` (to pass file contents to git and to undo a discard) and `/usr/bin/trash` (new files, macOS only). It doesn't reach the network itself, though a commit runs the repository's own git hooks.

**Files it touches:** it reads and writes files in the repository of the focused pane, and its git index.

**From `herdr`:** `exec`, `readTextFile`, `writeTextFile`, `watchFolder`, `openOverlay`, `closeOverlay`, `notify`, `nextCommand`, `run`, `shared`, `setShared`, `spaces`, `panes`, `focused`, `settings`, `theme`, `window`, `props`, `appHome`, `checking`. Commands: `tab.new`, `tab.select`, `pane.focus`, `pane.split`.

**Optional:** "Open in the editor" shows only when the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) is installed.

**Art:** small line icons in the mod folder, and file icons from Material Icon Theme (MIT, license in `icons/`).

How the diff is drawn: the native `Editor` is transparent, so the bands and hatches sit behind live text. Gaps can't be drawn inside an editor, so the right side is several editors stacked, split only where more lines were removed than added. All of them have their full height inside one shared scroll area, which keeps the sides in step.

## Watch out

- `line_height` with a plain number is a multiplier. Pass `"21px"`.
- Turn off the editor's own line numbers, folding and wrapping, and draw the numbers yourself, or the rows drift from the bands.
- Rebuild the stacked editors only after focus leaves them. Doing it while typing loses the cursor and the undo history.
- An editor can scroll past its last line by half its own height, so one as tall as its text still scrolls inside itself and the text slides off the bands. Make it more than twice as tall as its text and clip the rest; then the wheel scrolls the shared area.
- Editors at full height don't scroll to the cursor, so move the shared scroll area yourself.
- "Changes" compares the index with the file, and "Staged changes" compares HEAD with the index. Comparing HEAD with the file shows wrong changes for half-staged files.
- Keep CRLF line endings when saving and when staging one change.
- Before a discard, keep the old bytes (`git hash-object -w`). On undo, skip a file that changed since.
- Herdr writes `gpui-kit.d.ts` and `jsconfig.json` into the mod folder, so ignore both in git.

Limits:

- The cursor and a selection can't cross a hatched gap on the right side.
- Staged versions, deleted files, links, files with mixed line endings and files on other machines are read-only.
- Binary files and files over 12,000 lines aren't shown. The list stops at 2,000 changes.
- A very large rewrite shows as one big change.
- Only the last discard can be undone, and only until Herdr restarts.
- New files can be discarded only on a Mac.
- The old version hides itself when the diff is narrower than 560 px.

Built and tried on Herdr 0.1.21 for macOS.

## Done when

- `herdr-app check` passes, and so do the tests in `test/`.
- Clicking a changed file opens the diff, with unchanged lines level on both sides.
- Typing on the right changes nothing on disk until `cmd-s`.
- Reverting one change leaves the others alone.
- Staging one of two changes puts only that one in `git diff --cached`.
- Discarding a file and undoing it gives back the same bytes.
- Editing a file elsewhere while it has unsaved edits brings up the bar, and saving doesn't overwrite it.
- A CRLF file is still CRLF after an edit and a save.
- With something staged, a commit contains only that.
