# Source Control for Herdr

A mod for the [Herdr](https://herdr.dev) app that turns the Changes panel into a source control view like the one in VS Code. Click a changed file to see the old and new version side by side, and edit the new one right there.

![Changed files and commits on the right with the branch list open, and an editable side-by-side diff in the middle](preview.png)

## Features

- Edit the live file inside the diff and save with `cmd-s`.
- Both sides scroll together, down and sideways, and the exact words that changed are highlighted inside each changed line.
- When lines are wider than the view, a scrollbar under each side moves both sideways.
- Long files open fast and scroll smoothly: only the part near the screen is drawn.
- A minimap on the right shows the whole file in small, with added lines in green and removed ones in red. Click it to jump there, or drag the shaded part to scroll. The strip beside it marks every change in the file: removed on the left, added on the right.
- Revert or stage a single change with the buttons between the two sides.
- Open, discard, stage or unstage whole files from the list.
- Discard, stage or unstage a whole folder at once. Discarding a folder includes its new files.
- Undo your last discard. New files go to the Trash.
- Commit from the panel.
- Click the branch name to switch to another branch, local or remote. Type a new name to create a branch from the current one. It stays on your computer until you click Publish branch.
- Browse the branch's commits. Expand one to see its files, and click a file to see what that commit changed.
- Drag the line above Commits to resize it. Double-click the line to go back to half.
- Step through a file's history with the previous and next revision buttons above the diff. Renames are followed.
- Click a line on either side of the diff to see who last changed it, when and why. Rest the pointer on that text for the change itself, with buttons to copy the commit's hash, open the file's changes in that commit, and open the commit on GitHub, GitLab or Bitbucket.
- Get both from a file open in the editor: a ‹ button to what last changed in it, and who changed the line you're on. This needs [a small patch](#history-and-blame-in-the-editor).
- See how many commits wait to be pulled and pushed beside the branch name, like `10↓ 0↑`. The refresh button checks the remote for new ones.
- Fetch, pull and push. Push asks first.
- Unsaved edits are kept when you switch files. If a file changes on disk while you edit it, the mod asks which version to keep.

## Install

Ask your agent in Herdr:

```
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/prayogateguh/source-control
Show it in my layout in place of the built-in changes mod.
```

Or by hand:

1. Copy `mods/source-control` to `~/.config/herdr-app/mods/source-control`.
2. Merge `keys.json` into `~/.config/herdr-app/keys.json`.
3. In your layout file in `~/.config/herdr-app/layouts/`, find the block that shows the `changes` mod and make it `{ "mod": "source-control", "props": { "bare": true } }`.

To go back, change that block's mod to `changes` again.

## Shortcuts

| Keys | Action |
| --- | --- |
| `cmd-s` | Save the file |
| `alt-f5` | Next change |
| `alt-shift-f5` | Previous change |
| `alt-f6` | Next revision |
| `alt-shift-f6` | Previous revision |
| `cmd-shift-b` | Switch branch |

They work while the panel or the diff has the keyboard. Switching branch, both revisions and undoing a discard are in the command palette too, under "Source Control".

## Good to know

- **With nothing staged, Commit takes every change**, new files included. The button says how many files it will commit.
- Reverting one change saves the file at once, unless it already had unsaved edits.
- Switching branches keeps your uncommitted changes. If they would be overwritten, git refuses, and the mod says how many files are in the way.
- In the diff, blame is written after the line. When the line leaves no room for it, it's in the header.
- The card says "Not pushed yet" in place of the web button when no remote branch has the commit.
- Pull only fast-forwards. If both sides have new commits, git refuses and the mod shows its message.
- Only the last discard can be undone, and only until Herdr restarts.
- The cursor and a selection can't cross a hatched gap on the right side.
- Commits, staged versions, deleted files, links, files with mixed line endings and files on other machines are read-only.
- Binary files, files over 200,000 lines and files over 8 MB aren't shown. Files over 1 MB are read-only.
- In a stretch of more than 800 lines, a selection covers only the part near the screen. After you edit such a part, the cursor stops at its ends: click past them to go on.
- "Open in the editor" needs the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools).

Built and tried on Herdr 0.1.21 for macOS. New files can be discarded only on a Mac.

The mod runs `git`, `sh`, `test` and `/usr/bin/trash`, and reads and writes files in the repository you're working in. It reaches the network only through git, when you refresh, fetch, pull or push. A commit, a push or a branch switch also runs your repository's own git hooks.

## Find File

A second mod in this repository, `mods/find-file`: press `cmd-p`, type part of a file's name or path, and press Enter to open it. It lists your tabs too, so it takes the place of Herdr's own "Go to…".

- Words can come in any order: `html add` finds `popupCardAdd.html`. Letters in order work too: `pcadd`.
- Paste a path, whole or from the project's folder. A folder's path lists the files in it.
- End with `:12` or `:12:5` to go to that line and column.
- Files you opened lately come first.
- The file you open is selected in the Files panel too, which opens if it was closed. This needs the `file-explorer` mod from herdr-powertools. A file outside the folder that the panel shows can't be selected there.
- Type a tab's, space's or agent's name to go to that tab. Tabs are listed above files, and spaces that need you come first. `ctrl-d` closes the selected tab.
- New tab and New space are in the list, with one New space for each connected machine.

It lists what git knows in the repository of the focused pane, new files included and ignored files left out. Outside a repository it lists only tabs. Files open in the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools), which it needs. It runs `git`, `test` and `hc`, and doesn't use the network.

To install it, copy `mods/find-file` to `~/.config/herdr-app/mods/find-file` and set `"cmd-p": "mod.open:find-file"` in `global` in `~/.config/herdr-app/keys.json`. That key opens Herdr's own picker until then; `mod.open:picker` still does. It needs no place in your layout.

## History and blame in the editor

`patches/file-editor.patch` adds a ‹ button to the toolbar of the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools), next to Wrap. It opens the Changes tab on the file's uncommitted changes, or on the last commit that touched it. From there ‹ and › go through the rest of its history, and "Open in the editor" goes back.

```
patch -p1 -d ~/.config/herdr-app/mods/file-editor < patches/file-editor.patch
```

It also shows who last changed the line the cursor is on, at the right of the status bar, with the same card as in the diff. It's there and not beside the line because Herdr's editor doesn't tell a mod how far it is scrolled.

Then merge `keys.json` again for `alt-shift-f6`, which does the same from the keyboard. Updating `file-editor` removes all this, so apply the patch again afterwards. If you applied an earlier version of the patch, undo that version with `patch -R` first. The patch changes files of herdr-powertools, which is under the Apache License 2.0.

## Development

```
node --test mods/source-control/test/*.mjs
herdr-app check mods/source-control
node --test mods/find-file/test/*.mjs
herdr-app check mods/find-file
```

[RECIPE.md](RECIPE.md) describes the design in enough detail to build the mod from scratch.

## License

[MIT](LICENSE). The file icons come from Material Icon Theme, also MIT; see [their license](mods/source-control/icons/LICENSE).
