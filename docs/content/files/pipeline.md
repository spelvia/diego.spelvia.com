---
title: Pipeline
description: Every part of an Aureliano file of the kind Pipeline, with examples.
---

# Pipeline

A pipeline makes one or more finished pictures from one photo. It has jobs that use your other files, and each job can start from the finished picture of another, or put two of them together.

## The smallest example

```yaml title="one-picture.yaml"
apiVersion: aureliano/v1
kind: Pipeline
metadata:
  name: one-picture
spec:
  jobs:
    warm:
      use: [evening.yaml]
```

One job, called `warm`, uses the preset [evening.yaml](/files/preset#the-smallest-example) from the same folder. The first lines are [the same in every file](/files#the-parts-every-file-has).

## A fuller example

One photo, two pictures: a small square for a phone, and a large one for print. Photos with a high ISO get less noise first.

```yaml title="two-pictures.yaml"
apiVersion: aureliano/v1
kind: Pipeline
metadata:
  name: two-pictures
  description: A square for the phone, and a large one for print.
spec:
  jobs:
    base:
      use:
        - file: blue-hour.yaml
          values: { mood: 60 }
        - sky.yaml
    clean:
      from: base
      when: = photo.iso > 3200
      use: [less-noise.yaml]
    square:
      from: clean
      use: [square.yaml]
  outputs:
    phone: { from: square, longSide: 1080, quality: 85 }
    print: { from: clean, format: png, bits: 16 }
```

The files it uses are the examples of the other pages: [blue-hour](/files/preset#a-fuller-example), [sky](/files/mask#the-smallest-example) and [square](/files/geometry#a-fuller-example). This is the last one:

```yaml title="less-noise.yaml"
apiVersion: aureliano/v1
kind: Preset
metadata:
  name: less-noise
spec:
  look:
    noise: 40
    noiseColour: 50
```

## Every field

### In spec

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `jobs` | 1 to 20 jobs, each under a name of yours | **Required** | The steps. |
| `outputs` | 1 to 20 pictures, each under a name of yours | Every job that nothing builds on | The pictures to save. |

Names have small letters, numbers and dashes, at most 40. The name of an output goes in the file name: `phone` makes `photo-phone.jpg`.

### A job

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `use` | A list of 1 to 40 files | **Required**, unless there is a `blend` | The presets, masks and geometries of this job. |
| `blend` | [A blend](#a-blend) | None | In place of `use`: puts a second picture on the one the job starts from. At most 8 jobs have one. |
| `from` | The name of another job | The photo | What the job starts from. This decides the order, not the place in the file. |
| `when` | `true`, `false` or a [formula](/ide/reference#formulas) | `true` | When it is false, the job does nothing, and the next one gets the picture from before it. |
| `off` | `true` or `false` | `false` | `true` switches the job off by hand. |

### A file in use

A path such as `sky.yaml` is enough. It starts from the folder of the pipeline. To set values too, write it like this:

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `file` | A path | **Required** | Which file. |
| `values` | Names and what they are set to | Those of the file | Moves the sliders of that file, such as `{ mood: 60 }`. |

### A blend

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `with` | The name of a job, or `null` for the photo | **Required** | The picture that goes on top. Not the same as `from`. |
| `amount` | A whole number, 0 to 100 | 100, if there is a `mask` | How much of it, in %. |
| `mask` | A [mask](/files/mask), as a path or [with values](#a-file-in-use) | Everywhere | Where. Only its shape and `invert` count, not its look. |

Here the sky comes from a blue version, and the ground from a warm one:

```yaml title="two-moods.yaml"
apiVersion: aureliano/v1
kind: Pipeline
metadata:
  name: two-moods
spec:
  jobs:
    warm:
      use: [evening.yaml]
    blue:
      use: [blue-hour.yaml]
    both:
      from: warm
      blend: { with: blue, amount: 80, mask: sky.yaml }
```

Light is what is mixed, so the result is always between the two pictures. They need the same size. Turn or crop the photo before both jobs, or after the blend.

### An output

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `from` | The name of a job | **Required** | Which job it shows. |
| `format` | `jpeg` or `png` | `jpeg` | What kind of picture. |
| `quality` | A whole number, 1 to 100 | 90 | For a JPEG only. |
| `longSide` | Pixels, 1 to 65535 | As large as it is | Makes it smaller: its longer side. |
| `colours` | `srgb` or `p3` | Those of the photo | Which colours it can hold. See [Colours](/export#colours). |
| `bits` | 8, or 16 for a PNG | 8 | Detail for each colour. |
| `keep` | `nothing`, `no-location` or `all` | `nothing` | What stays of the photo's details, such as the camera and the date. |

## With other files

- A pipeline uses [presets](/files/preset), [masks](/files/mask) and [geometries](/files/geometry). It cannot use another pipeline or a manifest.
- Files in one job work as they do [on one photo](/ide/reference#several-files-on-one-photo). To have one thing happen after another, put them in two jobs.
- In a job, `photo.width` and `photo.height` are of the picture it starts from. After a crop, they are of the crop.
- Everything is drawn with [process 2](/ide/reference#process), also files that do not ask for it.
- `run --manifests` writes a [manifest](/files/manifest) beside each picture.

## In the app

Choose **IDE**, then **New**, then **Pipeline**. Jobs are boxes and `from` is the line between them. The files it uses have to be under **Your files**. [Pipelines](/ide/pipelines) shows what you can do there.

To open one from a file, choose **Open** or **Import**, or drop it on the page, together with the files it uses. What is missing is listed, with a button to choose each file. Nothing you have is replaced. [A manifest](/files/manifest) of a pipeline, or a finished photo that holds one, opens as a pipeline too.

## In the terminal

```sh
mkdir finished
aureliano check two-pictures.yaml
aureliano run two-pictures.yaml photo.jpg -o finished
aureliano run two-pictures.yaml photo.jpg -o finished --only base
```

The folder has to be there first. `--only` saves the picture after one job, to see what it does.

## Common mistakes

- `A pipeline needs "jobs": each has a name, and "use" with Aureliano files.` There are no jobs under `spec`.
- `A job needs "use": a list of 1 to 40 Aureliano files, like [film.yaml].` Even one file goes in `[ ]`.
- `Cannot find "skye.yaml".` The path is wrong. In the app, the file has to be under **Your files**.
- `There is no job "bse". Did you mean "base"?` `from` names a job that is not there.
- `"clean" builds on itself, through the "from" of the jobs before it.` The jobs go in a circle. One has to start from the photo.
- `An output needs "from": the job it shows.` Say which job the picture is of.
- `Only a JPEG has a quality.` Remove `quality`, or the `format: png`.
- `"bits" is 8, or 16 for a PNG.` For 16 bits, add `format: png`.
- `blue-hour.yaml: "mood" goes from 0 to 100.` A value is outside the range that its file allows.
- `A pipeline cannot use another pipeline.` Copy the jobs into this one.
- `A blend needs two pictures, but "from" and "with" are the same one.` Without `from` a job starts from the photo.
- `A blend needs an "amount" from 0 to 100, a "mask", or both.` Say how much of the picture on top you want.
- `evening.yaml: the mask of a blend is a file of "kind: Mask".` To change the look too, make a job of it.

[Mistakes in any file](/files#mistakes-in-any-file) has the ones about names and spaces.
