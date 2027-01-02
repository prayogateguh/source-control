# Source Control

Click a changed file and it opens as a side-by-side diff you can type in. The Changes panel lists staged and unstaged files as a tree, with buttons to open, discard, stage and commit. Below it, a Commits section lists the branch's history. In the diff, the old version is on the left, the live file is on the right, and every change has its own revert and stage button between the two.

![Source Control](preview.png)

## What you see

**The panel**, for a narrow column (about 300 to 380 px):

- A header, 32 px when `bare` and 42 px otherwise: "Changes", a branch button on the right (branch icon, name, chevron; "No branch" when none is checked out), a cloud button with an up arrow while the branch isn't on the remote yet, the commits to pull and push ("10↓ 0↑", hidden when both are 0), and a refresh button.
- A commit message field, 32 px high, and under it a full-width button, 30 px high. Its label says what it will do: "Commit 3 staged" when anything is staged, "Commit all 5" when nothing is, "Commit merge" when a merge is open with nothing staged, and "Committing…" until the list shows the result. Without a message it is dimmed, and a click puts the cursor in the field.
- The list, in 26 px rows: "Conflicts", "Staged changes" and "Changes", each with a count. A group with no files isn't shown. Files sit in a tree, and folders with a single child share one row (`src/main/classes`).
- A file row has a colored file icon, the name and a status letter: M, A, D, U for a new file, `!` for a conflict. A deleted file's name is struck through.

**Commits**, the lower half of the panel until its top edge is dragged; folded, only its 32 px header stays:

- The header: a chevron, "Commits", and push, pull and fetch buttons.
- A line with a cloud: "Up to date with origin", "2 to push, 1 to pull", "Not on origin yet" or "No remote", then when it was last fetched. A branch that isn't on the remote has a "Publish branch" button there instead of the time.
- A 26 px row per commit: a chevron, a 16 px circle with the author's initial in a color of their own, an up arrow if it isn't pushed, a cloud chip with the remote's name on the commit the remote is at, the subject, then "You, 2 days ago" in dim 11 px text.
- Under an open commit, its files: icon, name, folder in dim text, status letter.

**The diff**, in its own tab named "Changes":

- A 38 px header: icon, file name, a dot while there are unsaved edits, the status word, the folder, the number of changes, then buttons for previous change, next change, previous revision, next revision, hide or show the old version, open in the editor, discard, stage and save.
- Old version on the left, live file on the right, a 50 px strip between them. Code uses the app's font and size; a row is `ceil(size * 1.55)` px, so 21 px at size 13.
- Removed lines sit on a red band (`#f85149`) and added lines on a green band (`#2ea043`), both at alpha `4d`, with the same color again at alpha `40` behind the line numbers. These are fixed, GitHub-like colors: a theme's own red and green are often too pale to see here. Where one side has fewer lines, a diagonal hatch fills the gap so both sides stay level.
- At the right edge, a 100 px minimap: the right side's text in 2 px rows with its syntax colors, a green band on added lines and a red one where lines were only removed, and a shaded slider over the part on screen. A deleted file shows its old text. The minimap is hidden when the diff is narrower than 700 px. After it a 14 px strip holds the scrollbar, with no marks and no border. Only when the minimap is hidden does the strip mark every change over the whole height, red in the left half and green in the right, at least 3 px high, under the scrollbar.
- When a line is wider than the view, a 14 px strip under the code holds a scrollbar for each side, always visible. Either one moves both sides.
- In the strip between the sides, beside each change: an arrow to revert it and a plus to stage it.

All colors come from `theme()`, so it follows the person's theme.

## How it behaves

Agent statuses (working, blocked, done, idle) aren't shown. The panel follows the git repository of the focused pane.

- **Click a file:** opens its diff. Each space keeps one Changes tab and reuses it.
- **Hover a file:** shows open in the editor, discard and stage, or unstage for a staged file. **Hover a folder:** shows discard and stage, or unstage in Staged changes, for every listed file under it, folded or not. Discarding a folder includes its new files, and the dialog says how many files go back and how many go to the Trash. Where there is no Trash (another machine, or not a Mac), new files stay. Folders under Conflicts have no buttons. Hovering a group header shows stage all or unstage all, and discard all for Changes, which leaves new files alone.
- **Type on the right:** the bands and gaps follow as you type. Nothing is written until `cmd-s` or the save button. Unsaved edits are kept per file, also across a restart.
- **Click the minimap** to put that place in the middle of the view, or drag its slider to scroll. The wheel works on it too. In a long file the minimap scrolls along, so the slider reaches both ends.
- **Revert a change:** puts the old lines back, and saves at once unless the file already had unsaved edits.
- **Stage a change:** stages only that change. In a staged file's diff the button is a minus and unstages it.
- **Discard:** asks first. Enter confirms, Escape cancels. A notification then offers undo for 12 seconds; the palette entry "Source Control: Undo Discard" works after that. New files go to the Trash.
- **Commit:** takes the staged files only. With nothing staged it takes every change, new files included. Git is asked what is staged at that moment, not the list on screen. The message is kept per repository until it is committed.
- **Staging while something else runs** waits its turn: stage, unstage and commit run one after another, in the order of the clicks. Staging doesn't dim the Commit button.
- **A staged file's diff after the commit** says "Nothing staged" and has no unstage button.
- **Click a commit:** shows or hides its files. Click one of them for a read-only diff against the commit's first parent; the header says "Modified in d9e3d7c".
- **Previous and next revision** (a left and a right chevron) walk one file through: its changes, its staged version, then each commit that touched it, newest first. They follow renames, are dimmed when there is nothing further, and their tooltips name the commit they lead to. Unsaved edits are kept.
- **Blame:** the line the cursor is on, on either side, is followed by "Teguh, 5 years ago • Update config" in the dim color, 120 ms after the cursor stops. It comes from `git blame --porcelain -L` for that line alone, on the text as it is in the diff: unsaved edits are piped in with `--contents -`, and say "Not committed yet". With less room than 20 font sizes it leaves out the subject; with less than 8 it goes to the header. It never covers code. A hover card shows the author, the time, the subject, up to 6 lines of that change around the line, with the line marked, and buttons: copy the hash, open the file in that commit, open the commit on the web. The card opens upward in the lower half of the view.
- **From the editor:** another mod can ask for a file's history by setting the shared value `source-control.history` to `{ [space id]: { path, on, at } }`, with an absolute path, and showing the diff. The diff opens the file's uncommitted change, else its staged one, else the last commit that touched it, and says so when there is none. With `root` and `file` (as `openDiff` takes it) it opens that commit's change instead. Requests older than 10 seconds are ignored. `patches/file-editor.patch` adds a button that does this to the `file-editor` mod, and blame for the cursor's line in its status bar. The patch carries copies of `blame.js` and `log.js`; a test checks that they match.
- **Hover a commit:** copy its hash, or open it on the web when the remote is on GitHub, GitLab or Bitbucket and the commit is pushed.
- **Click the branch name:** a 340 px popup with a search field and the branches: the current one first with a check, then local ones by latest commit, then remote ones that have no local branch, with a cloud. Click one, or use the arrow keys and Enter, to switch to it. A remote one gets a local branch that tracks it. When the typed name isn't a branch yet, the last row is "Create “name”" with "from main" in dim text; it makes the branch from the current one and switches to it. Spaces become dashes, and a name git doesn't allow isn't offered. Uncommitted changes come along; if git refuses, a notification says why and nothing changes. Another mod can open the same list without an `owner`: a running Changes panel then does the switch, after any commit that is running, and if there is none the list does it itself, says "Switching to …" and closes when it is done.
- **Push** asks first and says how many commits go where. A branch that isn't on the remote yet is published, with its upstream set: from the push button, "Publish branch" or the cloud beside the branch name, which shows even when Commits is folded. A new branch is never published by itself. **Pull** only fast-forwards. A refusal from git shows as a notification.
- **Refresh** reads the repository again and fetches from the remote, so the counts beside the branch name are current. Without a remote it only reads. Nothing is fetched by itself.
- **Errors from git** are put in plain words, at most a few lines: "60 new files here would be overwritten: a.js, b.js and 58 more. Commit, stash or discard them first." The same goes for a wrong account, no connection, a rejected push and a branch open in another worktree. Anything else shows git's own words, cut to five lines.
- 50 commits show at first; "Show more commits" adds 50. Whether the section is folded is remembered.
- **Drag the top edge of Commits** (a 6 px strip that only changes the pointer) to resize it; double-click it to go back to half. Both lists keep at least 84 px. The share of the height is remembered.
- **The file changes on disk during an edit:** a bar offers "Use the file on disk" or "Save my version". Nothing is overwritten before the person picks.
- **Find in the file:** `cmd-f` (`ctrl-f` on Windows) or the magnifier in the header opens a 440 by 36 px box that floats in the top right corner, left of the minimap, with the selected text in its field. A match is kept six rows from the edge, so the box doesn't cover it, except in the first lines of a file. It works the same for changes, staged versions and commits. Typing goes to the first match at or below the cursor, or the top of the view when the cursor is off screen. Enter and Shift+Enter step and go round; `cmd-g` and `cmd-shift-g` (`f3`, `shift-f3`) do so from the text too. All matches are lit orange on both sides, and the current one yellow; the count, like "3 of 28", takes a line that didn't change once. Clicking elsewhere in the text makes the next step start there. `Aa`, `ab` and `.*` are match case, whole word and regular expression. Edits, another file and hiding the old version search again without moving the view. Escape or × closes it, with the match selected and the keyboard in the text.
- **Keys**, while the panel or the diff has the keyboard: `cmd-s` saves, `alt-f5` and `alt-shift-f5` go to the next and previous change, `alt-f6` and `alt-shift-f6` to the next and previous revision, and `cmd-shift-b` opens the branch list in the middle of the window.
- **Command palette:** "Source Control: Find in File", "Switch Branch", "Previous Revision", "Next Revision" and "Undo Discard".

Nothing is animated.

## Built from

One mod, `source-control`, with `"place": "none"`. It draws one of four views, by its props:

| Props | View |
| --- | --- |
| `{ "bare": true }`, or none | the panel; `bare` drops its own frame |
| `{ "view": "diff", "space": <id> }` | the diff; the panel opens this itself |
| `{ "confirm": { ... } }` | the discard and push dialogs; opened with `openOverlay` |
| `{ "branches": { "owner", "root", "on" } }` | the branch list; opened with `openOverlay`. `owner` is the panel that does the switch, and may be left out |

To show it, put the panel where the built-in `changes` mod is in the layout: `{ "mod": "source-control", "props": { "bare": true } }`. Merge `keys.json` into the person's keys, and on Windows `keys.windows.json` too.

| File | Job |
| --- | --- |
| `main.js` | picks the view |
| `panel.js` | the list and the commit box |
| `diff.js` | the editable diff |
| `finder.js` | the diff's find box |
| `search.js` | finds text on both sides, in reading order; no Herdr imports |
| `steps.js` | runs long work in slices of 6 ms |
| `branches.js` | the branch list |
| `commits.js` | the Commits section |
| `confirm.js` | the discard and push dialogs |
| `lines.js` | line diff, row layout, revert, line endings; no Herdr imports |
| `minimap.js` | works out the minimap's text, slider and marks; no Herdr imports |
| `log.js` | reads `git log`, branch and branch list output, ages, web links; no Herdr imports |
| `blame.js` | asks git who last changed a line, and draws that text and its card |
| `revisions.js` | finds the revision before and after the one shown; no Herdr imports |
| `longlist.js` | a scrolling list that draws only the rows near the ones on screen |
| `rows.js` | works out which rows those are, and the height Commits gets; no Herdr imports |
| `status.js` | reads `git status`, builds the tree |
| `git.js` | every git call, discard and undo |
| `errors.js` | puts git's errors in plain words; no Herdr imports |
| `ui.js` | icons, colors, languages, buttons |
| `test/` | `node --test mods/source-control/test/*.mjs` |

**Programs it runs:** `git`, `sh` (to pass file contents to git, to discard, to undo a discard and to read when the last fetch was), `test` (is a file still there) and `/usr/bin/trash` (new files, macOS only). It reaches the network only through git, on refresh, fetch, pull and push. A commit, a push or a branch switch also runs the repository's own git hooks.

**Files it touches:** it reads and writes files in the repository of the focused pane, and its git index.

**From `herdr`:** `exec`, `readTextFile`, `writeTextFile`, `watchFolder`, `openOverlay`, `closeOverlay`, `notify`, `nextCommand`, `run`, `shared`, `setShared`, `spaces`, `panes`, `focused`, `settings`, `theme`, `window`, `props`, `appHome`, `checking`. Commands: `tab.new`, `tab.select`, `pane.focus`, `pane.split`.

**Optional:** "Open in the editor" shows only when the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) is installed.

**Art:** small line icons in `icons/ui/`, and file icons from Material Icon Theme (MIT, license in `icons/`).

How the diff is drawn: the native `Editor` is transparent, so the bands and hatches sit behind live text. Gaps can't be drawn inside an editor, so the right side is several editors stacked, split only where more lines were removed than added. All of them have their full height inside one shared scroll area, which keeps the sides in step. Sideways, each editor is as wide as the longest line of either side, inside a scroll area per side, and both areas track one `ScrollHandle`. The changed words are bands too: the line's text drawn again in a clear color behind the editor, with a background on the changed parts, so they fit any font. Find lights its matches the same way.

An editor shapes all its lines on every frame, on screen or not: about 9 ms per 1,000 lines. So each side only has editors near the screen. An unchanged stretch longer than 800 lines gets one editor of about 800 lines around the view, and a new one when the view comes within 60 rows of its end, or within 200 once scrolling has paused. A part with unsaved typing keeps its editor, and with it its undo history. Line numbers, bands and buttons are drawn for the same rows. Before a jump, the rows at the target are made ready too, so it never shows an empty view.

The minimap is made of read-only `Editor`s of 400 rows at font size 1.8, the text laid out in the diff's rows with empty lines in the gaps. Only the ones in view are drawn. They get new text at most every 150 ms while typing. A transparent layer on top takes the mouse.

## Watch out

- Herdr stops a render that takes too long ("interrupted"), and a thousand rows is enough. Draw only the rows near the ones on screen. `v_virtual_list` does that too, but its rows can't have their own buttons. Every row must be exactly 26 px high, or the list jumps.
- A render gets about 50 ms, and building the tree of 4,000 files takes longer. Build it outside the render, about 6 ms at a time with `cx.sleep(0)` in between. `herdr-app check` has no files to show, so it doesn't catch this.
- `line_height` with a plain number is a multiplier. Pass `"21px"`.
- Turn off the editor's own line numbers, folding and wrapping, and draw the numbers yourself, or the rows drift from the bands.
- Rebuild the stacked editors only after focus leaves them. Doing it while typing loses the cursor and the undo history.
- Herdr gives a mod's pane no keyboard when its tab is selected: keys keep going to the terminal that had it, out of sight. Take the keyboard when `focused().pane` becomes this pane. Only then, not whenever the diff is without it, or text meant for the commit box lands in the file.
- An editor can scroll past its last line by half its own height, so one as tall as its text still scrolls inside itself and the text slides off the bands. Make it more than twice as tall as its text and clip the rest; then the wheel scrolls the shared area.
- An editor keeps the syntax colors it was made with. Make the editors again when the theme changes, or text can vanish when light and dark mode switch.
- Editors at full height and width don't scroll to the cursor, so move the shared scroll areas yourself, down and sideways.
- `overflow_x_scroll` also takes a vertical wheel, and `overflow_y_scroll` a sideways one. Nested, one gesture moves both. Use `overflow_scroll` for both areas, with content that only overflows one way.
- Making an editor highlights all its text, and JavaScript takes about 15 ms per 100 lines. Do it while the view rests, not during a scroll.
- A `Scrollbar` for a sideways area inside a taller scroll area draws nothing until it has `viewport_from_layout()`.
- `exec` cuts output at 8 MiB without an error, and `readTextFile` refuses files over 1 MiB. Check the size before showing long output.
- Pass long text to `sh` in parts: one argument can hold 128 KB on Linux, and all of them together 1 MB on macOS.
- Measure the longest line while loading, in slices. In `render` it takes too long for a file of a few MB.
- Work out the changed words only for the rows near the ones on screen, or a large diff is interrupted.
- "Changes" compares the index with the file, and "Staged changes" compares HEAD with the index. Comparing HEAD with the file shows wrong changes for half-staged files.
- After a git command, read the status again before you let the next one start. Otherwise a commit right after staging still sees an empty staged list, and "commit everything" takes files nobody picked.
- `git --literal-pathspecs` also reaches the hooks that git starts, where patterns like `*.js` then find nothing. Use it only for commands that get paths, not for commit, switch, pull or push.
- Push with an explicit branch and target, so a `push.default` setting can't send more than the dialog says.
- Remote addresses can hold a password. Build web links from the host and path only.
- Keep CRLF line endings when saving and when staging one change.
- Before a discard, keep the old bytes (`git hash-object -w`). On undo, skip a file that changed since. Hash a whole batch in one `git hash-object --stdin-paths`: one process per file takes 17 seconds for 2,000 files.
- Keep the list of files to discard in the module's memory and pass only its id through `setShared`. Shared state goes to every mod and is saved to disk.
- Herdr writes `gpui-kit.d.ts` and `jsconfig.json` into the mod folder, so ignore both in git.

Limits:

- The cursor and a selection can't cross a hatched gap on the right side.
- Commits, staged versions, deleted files, links, files with mixed line endings and files on other machines are read-only.
- Binary files, files over 200,000 lines and files over 8 MB aren't shown. Files over 1 MB are read-only.
- In a stretch of more than 800 lines, a selection covers only the part near the screen, and the cursor can't leave a part that was edited.
- The list stops at 10,000 changes, and says how many there are.
- Past 1,000 edits, a diff is lined up on the lines that occur once on both sides. A rewrite without any shows as one big change.
- Only the last discard can be undone, and only until Herdr restarts.
- New files can be discarded only on a Mac.
- The old version hides itself when the diff is narrower than 560 px.

Built and tried on Herdr 0.1.21 for macOS.

## Done when

- `herdr-app check` passes, and so do the tests in `test/`.
- Clicking a changed file opens the diff, with unchanged lines level on both sides.
- A changed file of 24,000 lines opens within a second, and stays level on both sides after a jump to its end.
- With a long line, the scrollbar under the code shows and moves both sides.
- Typing on the right changes nothing on disk until `cmd-s`.
- Reverting one change leaves the others alone.
- Staging one of two changes puts only that one in `git diff --cached`.
- Discarding a file and undoing it gives back the same bytes.
- Discarding a folder with changed and new files leaves everything outside it alone, also a folder whose name starts the same, and undoing it gives back the same bytes.
- Editing a file elsewhere while it has unsaved edits brings up the bar, and saving doesn't overwrite it.
- A CRLF file is still CRLF after an edit and a save.
- With something staged, a commit contains only that, also when Commit is pressed right after the stage button.
- A message typed in one repository is still there after looking at another one.
- Opening a commit lists the same files as `git show --name-status`, the first commit of a repository too.
- Switching to a branch that would overwrite an uncommitted change says how many files are in the way and leaves the branch and the file as they were.
- Choosing a branch that is only on the remote creates a local one that tracks it.
- Typing a name that isn't a branch and pressing Enter creates it at the current commit, with uncommitted changes still there and no upstream.
- The branch list opened from another mod switches too when the Changes panel has never been shown, and waits for a commit that is running when it has.
- After a local commit the section says "1 to push"; after the push, "Up to date with origin".
