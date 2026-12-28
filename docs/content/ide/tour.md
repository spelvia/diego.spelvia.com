---
sidebar_label: A tour of IDE mode
---
# A tour of IDE mode

In IDE mode a look is a text file. Choose **IDE** at the top, or press `I`.

![IDE mode: files on the left, code in the middle, the photo on the right](/img/ide.webp)

| Part | What it is |
| --- | --- |
| Explorer | The files on this photo, and your files. |
| Tabs | The files you have open. |
| Editor | Suggestions while you type. `Ctrl + Space` asks for them. |
| Problems | Mistakes, each with its line. Click one to go there. |
| Settings | What the photo gets, and from which file. |
| Photo facts | What a formula can know about this photo, such as its ISO. |
| Photo | Changes while you type. Drag the line beside it to make it larger. |
| Values | Sliders that the files themselves define. |

## Files on the photo

Think of the photo as a canvas. You apply files to it, as many as you like, up to 20. They are the **first tabs**, marked **photo**, and what you type there changes the photo at once. Each photo keeps its own copy of them.

Other files open in tabs beside them. Looking at one changes nothing. To put it on the photo, choose **Apply to this photo**, or press `Cmd/Ctrl + Enter`.

- **The last file wins.** When two files set the same slider, the photo gets the one of the later file. The other settings of both stay. With two files or more, the explorer numbers them in that order.
- **Masks go on top.** They have a list of their own, and their effects add up, so their order does not matter.
- **Earlier** and **Later** change the order. **Take off** removes a file and what it did.
- **A photo has each name once.** The name is the one under `metadata`. Applying a second file with the same name replaces the first, and the app says so. A new file gets its name from its whole path: `looks/evening.yaml` becomes `looks-evening`. Files that extend each other may share a name.
- **Settings**, below the code, lists every setting and the file it comes from.

A photo you edited with sliders has a file of its own, `photo.yaml`.

## Starter files

With no files of your own yet, choose **Add starter files** in the explorer. It is also in the **File** menu. You get three files that build on each other:

| File | What is in it |
| --- | --- |
| `values/defaults.yaml` | The basic sliders: where each starts, its range and its label. |
| `looks/everyday.yaml` | What each slider does. Curves, the mixer and grading are there as notes to switch on. |
| `main.yaml` | The one to apply. Change a default here for a look of your own. |

Apply `main.yaml` and the sliders appear under the photo. The photo stays as it is until you move one. Your own files are never replaced: when a name is taken, the set goes in a folder called `starter`.

## Saving

A dot marks a file that is not saved yet. `Cmd/Ctrl + S` saves it. If a file on the photo [extends](/ide/reference#extends) that file, the photo changes when you save.

**Save as** makes a copy under another name.

## Mistakes

While the code has a mistake, the photo keeps its last good look. Nothing breaks while you type.

## Sliders and code together

Switch to Manual and move a slider: only that line changes, in the file the setting comes from. A setting that no file has goes in `photo.yaml`, or else in the last preset. Your comments and the other formulas stay. A slider that had a formula gets a plain number instead, and undo brings the formula back.

## Masks

A file with `kind: Mask` changes a part of the photo, such as the sky. Choose **New**, then **Mask**, and apply it.

![A mask file in the editor, with its handles on the photo](/img/ide-mask.webp)

While its tab is open, the handles are on the photo. Drag them and the numbers in the file change. The mask is also in the **Masks** tab in Manual, under its own name. Places are in % of the photo, so one file works on photos of any size. All the parts are in the [reference](/ide/reference#masks).

Masks from the brush cannot be files. They stay in Manual.

## Finding things

`Cmd/Ctrl + P` goes to a file or a command by name. `Shift + Cmd/Ctrl + F` searches in all files.

![The box for going to a file or a command](/img/palette.webp)

## Vim keys

If your fingers know Vim, choose **View**, then **Vim keys**. The setting is off at first and stays as you leave it. The mode is in the bar at the bottom. It is for computers, not for phones.

| Kind | Keys |
| --- | --- |
| Move | `h` `j` `k` `l`, `w` `b` `e`, `0` `^` `$`, `gg` `G`, `{` `}`, `f` `F` `t` `T` `;` `,`, `%`, `Ctrl + D` `Ctrl + U` |
| Insert | `i` `I` `a` `A` `o` `O` |
| Change | `d` `c` `y` `>` `<` with any move, or twice for the line; `x` `X` `s` `S` `D` `C` `r` `J` `p` `P` |
| Parts | `iw` `aw` `ip` `ap`, and `i` or `a` with a quote or a bracket, such as `ci"` |
| Select | `v` for letters, `V` for lines |
| Again and back | `.`, `u`, `Ctrl + R`, and numbers such as `3dd` |
| Search | `/` `?` `n` `N` `*` `#`; `:noh` hides the marks |
| Commands | `:w` saves, `:q` closes the tab, `:q!` closes it without asking, `:wq` does both, `:12` goes to line 12 |

- What you type until `Esc` is one step for undo.
- Text you cut or copy with these keys stays in Pandora and goes from one file to another. For the clipboard of your computer, use `Cmd/Ctrl + C` and `Cmd/Ctrl + V`.
- Searching is for plain text. Small letters also find capitals.
- Files on the photo keep their tab, so `:q` leaves them open.
- `Esc`, then `Tab` leaves the editor.

There are no macros, marks, named registers or block selection.

## Where files live

Files are kept in this browser. Use **Download** to keep a copy or give one to somebody, and **Import** to bring one in. You can also drop a `.yaml` file on the page.
