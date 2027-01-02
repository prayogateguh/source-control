# Source Control for Herdr

A mod for the [Herdr](https://herdr.dev) app that turns the Changes panel into a source control view like the one in VS Code. Click a changed file to see the old and new version side by side, and edit the new one right there.

![Changed files and commits on the right with the branch list open, and an editable side-by-side diff in the middle](preview.png)

## Features

- Edit the live file inside the diff and save with `cmd-s`.
- Find text in the file with `cmd-f`, in your changes and in any commit. It searches the old and the new version.
- Both sides scroll together, down and sideways, and the exact words that changed are highlighted inside each changed line.
- When lines are wider than the view, a scrollbar under each side moves both sideways.
- Long files open fast and scroll smoothly: only the part near the screen is drawn.
- A minimap on the right shows the whole file in small, with added lines in green and removed ones in red. Click it to jump there, or drag the shaded part to scroll. When the view is too narrow for it, a thin strip marks the changes instead: removed on the left, added on the right.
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
2. Merge `keys.json` into `~/.config/herdr-app/keys.json`. On Windows, merge `keys.windows.json` too.
3. In your layout file in `~/.config/herdr-app/layouts/`, find the block that shows the `changes` mod and make it `{ "mod": "source-control", "props": { "bare": true } }`.

To go back, change that block's mod to `changes` again.

## Shortcuts

| Keys | Windows | Action |
| --- | --- | --- |
| `cmd-s` | `ctrl-s` | Save the file |
| `cmd-f` | `ctrl-f` | Find text in the file |
| `cmd-g`, `cmd-shift-g` | `f3`, `shift-f3` | Next and previous match |
| `alt-f5` | the same | Next change |
| `alt-shift-f5` | the same | Previous change |
| `alt-f6` | the same | Next revision |
| `alt-shift-f6` | the same | Previous revision |
| `cmd-shift-b` | `ctrl-shift-b` | Switch branch |

They work while the panel or the diff has the keyboard. Find works in the diff only.

The find box opens in the top right corner. In it, `enter` and `shift-enter` go to the next and previous match too, and `escape` closes it with the match selected. `Aa` matches case, `ab` whole words, and `.*` takes a regular expression. Select text before you press `cmd-f` to look for that.

Switching branch, both revisions and undoing a discard are in the command palette too, under "Source Control".

## Good to know

- **With nothing staged, Commit takes every change**, new files included. The button says how many files it will commit.
- With anything staged, a commit takes only that, even when you press Commit right after staging.
- A commit message is kept per repository until you commit it, also across a restart.
- Reverting one change saves the file at once, unless it already had unsaved edits.
- Switching branches keeps your uncommitted changes. If they would be overwritten, git refuses, and the mod says how many files are in the way.
- Find counts a line that didn't change once, though it shows on both sides. With the old version hidden, only the new one is searched. A match can't go across lines, and at most 20,000 are listed.
- In the diff, blame is written after the line. When the line leaves no room for it, it's in the header.
- The card says "Not pushed yet" in place of the web button when no remote branch has the commit.
- Pull only fast-forwards. If both sides have new commits, git refuses and the mod shows its message.
- Only the last discard can be undone, and only until Herdr restarts.
- The cursor and a selection can't cross a hatched gap on the right side.
- Commits, staged versions, deleted files, links, files with mixed line endings and files on other machines are read-only.
- Binary files, files over 200,000 lines and files over 8 MB aren't shown. Files over 1 MB are read-only.
- In a stretch of more than 800 lines, a selection covers only the part near the screen. After you edit such a part, the cursor stops at its ends: click past them to go on.
- "Open in the editor" needs the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools).

Built and tried on Herdr 0.1.21 for macOS. The Windows keys haven't been tried on Windows. New files can be discarded only on a Mac.

The mod runs `git`, `sh`, `test` and `/usr/bin/trash`, and reads and writes files in the repository you're working in. It reaches the network only through git, when you refresh, fetch, pull or push. A commit, a push or a branch switch also runs your repository's own git hooks.

## Find File

A second mod in this repository, `mods/find-file`: press `cmd-p`, type part of a file's name or path, and press Enter to open it. It lists your tabs too, so it takes the place of Herdr's own "Go to…".

- Words can come in any order: `html add` finds `popupCardAdd.html`. Letters in order work too: `pcadd`.
- Paste a path, whole or from the project's folder. A folder's path lists the files in it.
- End with `:12` or `:12:5` to go to that line and column.
- Files you opened lately come first.
- The file you open is selected in the Files panel too, if that panel is on screen. If it isn't, it stays closed. This needs the `file-explorer` mod from herdr-powertools. With [its patch](#files-panel-branch-and-open-file), Files goes to the open file when you show it later. A file outside the folder that the panel shows can't be selected there.
- Type a tab's, space's or agent's name to go to that tab. Tabs are listed above files, and spaces that need you come first. `ctrl-d` closes the selected tab.
- New tab and New space are in the list, with one New space for each connected machine.

It lists what git knows in the repository of the focused pane, new files included and ignored files left out. Outside a repository it lists only tabs. Files open in the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools), which it needs. It runs `git`, `test` and `hc`, and doesn't use the network.

To install it, copy `mods/find-file` to `~/.config/herdr-app/mods/find-file` and set `"cmd-p": "mod.open:find-file"` in `global` in `~/.config/herdr-app/keys.json`. That key opens Herdr's own picker until then; `mod.open:picker` still does. It needs no place in your layout.

## Find Text

A third mod, `mods/find-text`: a Search panel like the one in VS Code, beside Files and Changes. Press `cmd-shift-f`, type, and click a result to open the file with that text selected.

- Match case (`Aa`), whole words (`ab`) and regular expressions (`.*`).
- Results come as you type, with the found text highlighted, as a tree of folders or as a list of files. Folders and files fold, and each says how many results it has. The × that shows on a row under the pointer takes it off the list.
- The `…` button adds "files to include" and "files to exclude": `src, *.js` counts at any depth, `./src` only at the top of the project.
- Files that git ignores are left out. The funnel beside "files to exclude" adds them.
- One click opens a result in the editor's preview tab, which the next one takes over. A double click keeps the file open.

| Keys | Action |
| --- | --- |
| `cmd-shift-f` | Open Search |
| `f4`, `shift-f4` | Next and previous result, from the panel or the editor |
| `cmd-alt-c`, `cmd-alt-w`, `cmd-alt-r` | Match case, whole words, regular expression |
| `tab`, `shift-tab` | Go through the fields, then to the list |
| arrow keys, `enter` | Move through the list, fold, open |
| `backspace` | Take the selected row off the list |

It searches the repository of the focused pane. In a folder outside git, press Enter to search. At most 10,000 results are listed. A search can't go across lines, doesn't see unsaved text, and doesn't replace anything.

It needs [ripgrep](https://github.com/BurntSushi/ripgrep) (`brew install ripgrep`), on another machine too when the project is there, and the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools). It runs `rg`, `git`, `sh` and `test`, and doesn't use the network. herdr-powertools has a search panel of its own, `project-search`, which can replace too.

To install it, copy `mods/find-text` to `~/.config/herdr-app/mods/find-text`, merge `keys.json`, and change two places in your layout file:

1. In the `panel-body` stack, after the blocks for Files and Changes, add the panel:

   ```json
   { "id": "search", "type": "block", "content": { "mod": "find-text", "props": { "bare": true } } }
   ```

2. Put the `tabs` block in a row with the Search button, and move its `size` to the row:

   ```json
   {
     "id": "top", "type": "row", "size": { "px": 46 }, "window_drag": true, "resizable": false,
     "children": [
       { "id": "tabs", "type": "block", "content": { "mod": "sheet-tabs" }, "window_drag": true },
       { "id": "search-button", "type": "block", "size": { "px": 92 }, "content": { "mod": "find-text", "props": { "button": true } } }
     ]
   }
   ```

The button also listens for `cmd-shift-f`, so it's needed even if you only use the keyboard. It adds `search` to Herdr's own list of panels (`workspace.panels`), so that each space remembers whether Search was open.

`patches/find-text.patch` connects the search buttons that `file-editor` and `file-explorer` already have, which otherwise look for `project-search`: the lens in the Files panel, "Find in folder" when you right-click a folder, and searching for the text selected in the editor.

```
patch -p1 -d ~/.config/herdr-app/mods < patches/find-text.patch
```

Then set `"cmd-shift-f": "file-editor.search-project"` in `mod:file-editor` and in `mod:file-editor > Input` in your `keys.json`. Updating those mods removes the patch, so apply it again afterwards.

An agent can open a search too: `herdr-app do tab.new --mod find-text --props '{"query": "getRecords\\(", "options": {"regex": true}}'`.

## History and blame in the editor

`patches/file-editor.patch` adds a ‹ button to the toolbar of the `file-editor` mod from [herdr-powertools](https://github.com/stefanoginella/herdr-powertools), next to Wrap. It opens the Changes tab on the file's uncommitted changes, or on the last commit that touched it. From there ‹ and › go through the rest of its history, and "Open in the editor" goes back.

```
patch -p1 -d ~/.config/herdr-app/mods/file-editor < patches/file-editor.patch
```

It also shows who last changed the line the cursor is on, at the right of the status bar, with the same card as in the diff. It's there and not beside the line because Herdr's editor doesn't tell a mod how far it is scrolled.

Then merge `keys.json` again for `alt-shift-f6`, which does the same from the keyboard. The patch fits `file-editor` as it is in herdr-powertools since 1 January 2027 (commit `533d7a3`). Updating `file-editor` removes all this, so apply the patch again afterwards. If you applied an earlier version of the patch, undo that version with `patch -R` first. The patch changes files of herdr-powertools, which is under the Apache License 2.0.

## Files panel: branch and open file

`patches/file-explorer.patch` changes the Files panel of herdr-powertools in two ways:

- Its header shows the branch instead of the folder's name. Click it to switch to another branch or make a new one, with the same list as in Changes. Outside a git repository the folder's name stays. This needs `source-control` from this repository.
- It goes to the file open in the editor each time the panel appears: it unfolds the folders around the file, scrolls to it and selects it. The keyboard stays where it was. While the panel is open it doesn't move on its own.

```
patch -p1 -d ~/.config/herdr-app/mods/file-explorer < patches/file-explorer.patch
```

It fits `file-explorer` as it is in herdr-powertools since 25 December 2026 (commit `7e4186c`), with or without `patches/find-text.patch`. Updating `file-explorer` removes it, so apply it again afterwards. If you applied an earlier version of the patch, undo that version with `patch -R` first.

## Development

```
node --test mods/source-control/test/*.mjs
herdr-app check mods/source-control
node --test mods/find-file/test/*.mjs
herdr-app check mods/find-file
node --test mods/find-text/test/*.mjs
herdr-app check mods/find-text
```

[RECIPE.md](RECIPE.md) describes the design in enough detail to build the mod from scratch.

## License

[MIT](LICENSE). The file icons come from Material Icon Theme, also MIT; see [their license](mods/source-control/icons/LICENSE).
