---
sidebar_label: A tour of IDE mode
---
# A tour of IDE mode

In IDE mode a look is a text file. Choose **IDE** at the top, or press `I`.

![IDE mode: files on the left, code in the middle, the photo on the right](/img/ide.webp)

| Part | What it is |
| --- | --- |
| Explorer | The file of this photo, your files, and the examples. |
| Tabs | The files you have open. |
| Editor | Suggestions while you type. `Ctrl + Space` asks for them. |
| Problems | Mistakes, each with its line. Click one to go there. |
| Photo facts | What a formula can know about this photo, such as its ISO. |
| Photo | Changes while you type. Drag the line beside it to make it larger. |
| Values | Sliders that the file itself defines. |

## The photo's file and other files

The **first tab is the code of the open photo**. What you type there changes the photo at once, and it is kept with the photo.

Other files open in tabs beside it. Looking at one changes nothing. To put its look on the photo, choose **Use on this photo**, or press `Cmd/Ctrl + Enter`.

A dot marks a file that is not saved yet. `Cmd/Ctrl + S` saves it. If the photo's file [extends](/ide/reference#extends) that file, the photo changes when you save.

You can change the examples too. Saving one makes your own copy, and deleting that copy brings the example back.

## Mistakes

While the code has a mistake, the photo keeps its last good look. Nothing breaks while you type.

## Sliders and code together

Switch to Manual and move a slider: only that line of the code changes. Your comments and the other formulas stay. A slider that had a formula gets a plain number instead, and undo brings the formula back.

## Finding things

`Cmd/Ctrl + P` goes to a file or a command by name. `Shift + Cmd/Ctrl + F` searches in all files.

![The box for going to a file or a command](/img/palette.webp)

## Where files live

Files are kept in this browser. Use **Download** to keep a copy or give one to somebody, and **Import** to bring one in. You can also drop a `.yaml` file on the page.
