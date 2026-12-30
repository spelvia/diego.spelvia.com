---
title: Edit (the manifest)
description: Every part of a manifest, the Aureliano file of the kind Edit, with examples.
---

# Edit, called a manifest

A manifest holds everything that was done to one photo, so the same picture can be made again. Diego Studio writes it, and you seldom need to change it.

In the file the kind is `Edit`. Everywhere else in this manual it is called a manifest. A [preset](/files/preset) is a recipe for any photo, and a manifest is about one finished picture. So it has plain numbers and no `values`.

## The smallest example

```yaml title="small.yaml"
apiVersion: aureliano/v1
kind: Edit
metadata:
  name: harbour
spec:
  process: 2
  photo:
    file: harbour.jpg
    sha256: 3f1c9a52d07be8646a1f0c7d95e2b8433f1c9a52d07be8646a1f0c7d95e2b843
    width: 6000
    height: 4000
  look:
    temperature: 15
  output:
    file: harbour-new.jpg
    format: jpeg
    quality: 90
    colours: srgb
    bits: 8
    keep: nothing
```

It says which photo, what to do, and how to save it. `sha256` is a code worked out from the file, 64 letters and numbers long. It shows whether somebody has exactly the same file.

## A fuller example

With a healed spot, a crop, a mask that was painted, and what came out:

```yaml title="harbour.yaml"
apiVersion: aureliano/v1
kind: Edit
metadata:
  name: harbour
spec:
  engine: "0.18.0"
  process: 2
  photo:
    file: harbour.jpg
    sha256: 3f1c9a52d07be8646a1f0c7d95e2b8433f1c9a52d07be8646a1f0c7d95e2b843
    width: 6000
    height: 4000
    iso: 200
    aperture: 8
  files:
    - file: evening.yaml
      sha256: 8b20e6f4915dca7308b20e6f4915dca7308b20e6f4915dca7308b20e6f4915dc
  heal:
    - at: [42.1%, 18.3%]
      size: 1.2%
      from: [45%, 18.9%]
  geometry:
    straighten: 1.5
    crop:
      from: [10%, 0%]
      to: [90%, 100%]
  look:
    temperature: 15
    contrast: 10
  masks:
    - name: Boat
      brush:
        - size: 8%
          soft: 50
          path: "20,30 40.5,35 42,36"
      look:
        exposure: 30
  output:
    file: harbour-new.jpg
    format: jpeg
    quality: 90
    colours: p3
    bits: 8
    keep: nothing
    sha256: c47a1e93b05f6d28c47a1e93b05f6d28c47a1e93b05f6d28c47a1e93b05f6d28
    pixels: 5d90b7c2e8f1a3465d90b7c2e8f1a3465d90b7c2e8f1a3465d90b7c2e8f1a346
```

## Every field

### In spec

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `process` | `1` or `2` | **Required** | Which way of drawing was used. See [process](/ide/reference#process). |
| `develop` | `2` | The earlier way | How a RAW photo starts. Only for RAW, and needs process 2. A manifest without it is from before version 0.11, and keeps the look it had. See [How a RAW photo starts](/ide/reference#how-a-raw-photo-starts). |
| `photo` | [The photo](#the-photo) | **Required** | Which photo it is for. |
| `output` | [The picture](#the-picture) | **Required** | How the picture is saved, and what came out. |
| `look` | The settings of a [preset](/files/preset#light-colour-effects-and-detail) | Nothing changes | Light and colour. |
| `geometry` | The settings of a [geometry](/files/geometry#every-field) | Nothing changes | Lens, turning and cropping. Needs process 2. |
| `masks` | A list of [masks](#a-mask) | None | At most 8, or 32 with process 2. |
| `heal` | A list of at most 100 [spots](#a-healed-spot) | None | What was healed. Needs process 2. |
| `jobs` | A list of 1 to 20 [jobs](#a-job) | None | For a picture from a [pipeline](/files/pipeline). Needs process 2. |
| `files` | A list of [files](#a-file-it-came-from) | None | Where the look came from. Only to know. |
| `engine` | Text, at most 40 characters | Empty | The version of Aureliano that made the picture. |

### The photo

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `file` | Text, at most 200 characters | Empty | Its name, without the folder. |
| `sha256` | 64 letters and numbers | **Required** | The code of the file. |
| `width` | Pixels, 1 to 65535 | **Required** | Its width when it is upright. |
| `height` | Pixels, 1 to 65535 | **Required** | Its height when it is upright. |
| `iso` | A number | Not known | The ISO. |
| `aperture` | A number | Not known | The aperture, such as 2.8. |
| `shutter` | A number | Not known | The shutter speed in seconds. |
| `focalLength` | A number | Not known | The focal length in mm. |

The camera, the date and the place are never in it.

### A file it came from

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `file` | Text, at most 200 characters | Empty | The name of the preset, mask or geometry. |
| `sha256` | 64 letters and numbers | **Required** | Its code, to see later whether it was changed. |

### A healed spot

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `at` | A place, such as `[42.1%, 18.3%]` | **Required** | The middle of the spot. |
| `size` | 0.1% to 15% | **Required** | Its radius, in % of the longer side. |
| `from` | A place | **Required** | Where its new pixels come from. |
| `method` | `heal` or `clone` | `heal` | `heal` fits the copy to what is around it. `clone` only copies. |

### A mask

Masks here are written as in a [mask file](/files/mask#every-field), with two differences: each has its own `name`, and it can be painted.

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `name` | Text, at most 200 characters | Empty | What it is called in the app. |
| `linear` | As in a [mask file](/files/mask#linear) | **One shape is required** | A straight fade. |
| `radial` | As in a [mask file](/files/mask#radial) | **One shape is required** | A circle or an ellipse. |
| `brush` | A list of at most 500 strokes | **One shape is required** | What was painted. Needs process 2. |
| `invert` | `true` or `false` | `false` | `true` changes what is outside. |
| `look` | The [settings of a mask](/files/mask#the-look-of-a-mask) | Nothing changes | What happens in that part. |

### A stroke of the brush

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `size` | 0.01% to 100% | **Required** | The radius, in % of the longer side. |
| `soft` | A number, 0 to 100 | **Required** | How soft the edge is. 0 is hard. |
| `erase` | `true` or `false` | `false` | `true` takes away what was painted before. |
| `path` | 1 to 2000 points, such as `"20,30 40.5,35"` | **Required** | Where the brush went: across and down, in % of the photo. |

### A job

The jobs are in order, and each starts from the picture of the one before, unless it has a `from`. With `jobs`, the `look`, `geometry` and `masks` are inside them and not under `spec`.

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `name` | Text, at most 200 characters | Empty | The name it has in the pipeline. |
| `from` | The name of an earlier job, or `null` for the photo | The job before it | What it starts from. |
| `blend` | [A blend](#a-blend) | None | In place of `look`, `geometry` and `masks`: a second picture on top. At most 8 jobs have one. |
| `look` | As under `spec` | Nothing changes | Light and colour of this job. |
| `geometry` | As under `spec` | Nothing changes | Its turning and cropping. |
| `masks` | As under `spec` | None | Its masks. |

### A blend

As in a [pipeline](/files/pipeline#a-blend), with finished numbers.

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `with` | The name of an earlier job, or `null` for the photo | **Required** | The picture that goes on top. |
| `amount` | A whole number, 0 to 100 | **Required** | How much of it, in %. |
| `mask` | [A shape](#the-mask-of-a-blend) | Everywhere | Where. |

### The mask of a blend

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `linear` | As in a [mask file](/files/mask#linear) | **One shape is required** | A straight fade. |
| `radial` | As in a [mask file](/files/mask#radial) | **One shape is required** | A circle or an ellipse. |
| `invert` | `true` or `false` | `false` | `true` takes what is outside. |

### The picture

These are under `output`.

| Field | What goes in | Default | What it does |
| --- | --- | --- | --- |
| `file` | Text, at most 200 characters | Empty | The name of the picture. |
| `format` | `jpeg` or `png` | **Required** | What kind of picture. |
| `quality` | A whole number, 1 to 100 | **Required for a JPEG** | Only for a JPEG. |
| `colours` | `srgb` or `p3` | **Required** | Which colours it can hold. |
| `bits` | 8, or 16 for a PNG with process 2 | **Required** | Detail for each colour. |
| `keep` | `nothing`, `no-location` or `all` | **Required** | What stays of the photo's details. |
| `longSide` | Pixels, 1 to 65535 | As large as it is | Made smaller at the end. |
| `sha256` | 64 letters and numbers | Not made yet | The code of the finished file. |
| `pixels` | 64 letters and numbers | Not made yet | The code of its pixels alone. |

`sha256` and `pixels` go together. Leave out both when nobody has made the picture yet, as in the smallest example.

## With other files

It needs none. The numbers of your [presets](/files/preset), [masks](/files/mask) and [geometries](/files/geometry) are in it, and you can change or delete those files afterwards. You do need the original photo.

It cannot be used in a [pipeline](/files/pipeline), or on another photo. To use a look again, keep the preset.

## In the app

- **Save manifest** in the **Export** tab writes one.
- **Open** reads it, and puts the edits on the photo it was made for. You can also drop it on the page.
- One with `jobs` opens in IDE mode, as a [pipeline](/files/pipeline) with its files in a folder of their own. Any other does not go there, as it is not a look for other photos.

[Save what you did as a manifest](/export#save-what-you-did-as-a-manifest) has the details, also about storing it in the photo itself.

## In the terminal

```sh
aureliano apply photo.jpg evening.yaml -o new.jpg --manifest new.yaml
aureliano reproduce new.yaml photo.jpg
aureliano reproduce new.yaml photo.jpg -o again.jpg
```

The first line writes a manifest. The second makes the picture again and says whether it is the same. The third saves it too. [Manifests](/ide/reference#manifests) explains when two pictures count as the same, and how a photo can carry its own manifest.

## Common mistakes

- `A manifest starts with "apiVersion: aureliano/v1" and "kind: Edit".` The file is of another kind, such as a preset.
- `The sha256 of the photo is 64 letters and numbers.` It was cut off. Copy the whole line.
- `A manifest says which "process" it is for.` The line `process: 2` is missing.
- `"brush" needs "process: 2".` Painted masks, healed spots and geometry need the new way of drawing.
- `The spec of a manifest has no "values".` Values and formulas belong in a preset. Here only the numbers count.
- `With "jobs", all looks, masks and geometry are in the jobs.` Move them into a job.
- `The sha256 of the pixels is 64 letters and numbers.` You removed one of `sha256` and `pixels`. Remove both or none.

`aureliano check` is for the other kinds and for photos that hold a manifest, not for a manifest in a file of its own. `reproduce` checks that one.

In the app it can say `This manifest is for harbour.jpg. Open that photo first.` It looks for the original by name and by its code. A copy that was saved again by another program is a different file.
