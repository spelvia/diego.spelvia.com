---
slug: /files
title: What an Aureliano file is
sidebar_label: What an Aureliano file is
description: The parts every Aureliano file has, which kind to use when, and how files work together.
---

# What an Aureliano file is

An Aureliano file is a small text file that says what to do with a photo. Its name ends in `.yaml`. There are five kinds, and each has a page of its own.

This is a whole file. It makes a photo a little warmer:

```yaml title="warmer.yaml"
apiVersion: aureliano/v1
kind: Preset
metadata:
  name: warmer
spec:
  look:
    temperature: 15
```

## Which kind to use

| Kind | Use it to | Made by |
| --- | --- | --- |
| [Preset](/files/preset) | Change light and colour. This is the one to start with. | You, or the sliders |
| [Mask](/files/mask) | Change one part of the photo, such as the sky. | You |
| [Geometry](/files/geometry) | Turn, straighten, crop or shrink the photo, and correct the lens. | You |
| [Pipeline](/files/pipeline) | Make several pictures from one photo, or do things one after the other. | You, or the pipeline view |
| [Edit](/files/manifest), called a manifest | Keep everything that was done to one photo, to make the same picture again. | Diego Studio |

## The parts every file has

| Part | What goes in | What it is |
| --- | --- | --- |
| `apiVersion` | Always `aureliano/v1`. Required | The version of the format. |
| `kind` | `Preset`, `Mask`, `Geometry`, `Pipeline` or `Edit`. Required | What the rest of the file is about. |
| `metadata` | Two settings, below. Required | About the file itself. |
| `spec` | Depends on the kind | What to do. This is the part you work on. |

And under `metadata`:

| Setting | What goes in | What it is |
| --- | --- | --- |
| `name` | Small letters, numbers and dashes, at most 40. Required | What this file is called on a photo. A photo can have each name once. |
| `description` | Text, at most 500 characters | A note for people. It changes nothing. |

In a manifest the name is free text of up to 200 characters.

## How to write one

You do not need to know YAML. These rules are enough:

- One setting on each line: a name, a colon, a space, and what you want.
- Two spaces in front of a line put it inside the line above. Use spaces, not tabs.
- What comes after a space and a `#` is a note for you.
- A line that starts with `- ` is one thing of a list. `[a, b]` is a list on one line.
- `{ from: square, quality: 85 }` is the same as those two settings on lines of their own.

One file can be up to 64 KB, a manifest up to 8 MB.

## Several files on one photo

Keep files small and put the ones a photo needs together. These three are the first examples of the other pages:

| File | Kind | What the photo gets from it |
| --- | --- | --- |
| `evening.yaml` | [Preset](/files/preset#the-smallest-example) | Warm light |
| `sky.yaml` | [Mask](/files/mask#the-smallest-example) | A darker sky |
| `level.yaml` | [Geometry](/files/geometry#the-smallest-example) | A straight horizon |

In the app, open each file and choose **Apply to this photo**. In a terminal, name them one after the other:

```sh
aureliano apply photo.jpg evening.yaml sky.yaml level.yaml -o finished.jpg
```

What happens then:

- **Presets:** a later one replaces the settings it has itself. The others stay.
- **Masks:** they add up, on top of all presets.
- **Geometry:** goes together part by part. One file can crop and another can turn.

A [pipeline](/files/pipeline) is for when the order matters more than that, or when you want more than one picture. A [manifest](/files/manifest) is what you keep when the photo is finished.

All the rules and limits are in [Several files on one photo](/ide/reference#several-files-on-one-photo).

## What the kinds share

These work the same in more than one kind, so they are explained once:

| Topic | What it is for | Works in |
| --- | --- | --- |
| [Values](/files/preset#one-of-your-values) | Sliders of your own | Preset, Mask, Geometry |
| [Formulas](/ide/reference#formulas) | Numbers that are worked out, such as `= values.mood / 2` | Preset, Mask, Geometry, and `when` in a Pipeline |
| [Facts about the photo](/ide/reference#photo) | What a formula can know, such as `photo.iso` | The same |
| [extends](/ide/reference#extends) | Building on another file of the same kind | Preset, Mask, Geometry |
| [process](/ide/reference#process) | Which way of drawing the file was made for | Preset, Mask, Edit |

[Everything on one page](/ide/reference) is the full text that comes with [Aureliano](https://github.com/spelvia/aureliano), the command for the terminal. It is good for searching, and it has the topics above.

## Mistakes in any file

The app shows a mistake under **Problems**, with its line. The terminal shows the same words after the name of the file, the line and the place in the line: `warmer.yaml:7:18`. To look for mistakes without touching a photo:

```sh
aureliano check warmer.yaml
```

- `Start the file with "apiVersion: aureliano/v1".` The first line is missing or different. A file from Pandora needs [one word changed](/help#my-files-from-pandora-do-not-open).
- `The second line is "kind: Preset", "kind: Mask" or "kind: Geometry".` The kind has a typing mistake. Kinds start with a capital.
- `Give it a name under "metadata", like "name: night-street".` The name is missing.
- `A name has small letters, numbers and dashes, at most 40, like "warm-evening".` The name had a capital or a space. The message says what would be fine.
- `The spec of a preset has no "lok". Did you mean "look"?` A name has a typing mistake.
- `The spec of a preset has no "temperature".` The setting is in the wrong place. Here two spaces are missing in front of it, so it is beside `look` and not inside it.
- `Map keys must be unique.` The same setting is there twice. Remove one.
- `Tabs disallowed within this context (block indentation).` There is a tab in front of the line. Use spaces.
