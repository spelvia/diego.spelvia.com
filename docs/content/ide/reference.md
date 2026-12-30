# Pandora file reference

A Pandora file is YAML 1.2, ends in `.yaml`, and holds one preset, one mask,
one geometry or one pipeline. Its shape is that of Kubernetes:

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: night-street
  description: Cold shadows and warm lights.
spec:
  values:
    mood: 40
  look:
    contrast: = 10 + values.mood * 0.3
```

| Key | What it is |
| --- | --- |
| `apiVersion` | The version of the format: `pandora/v1`. Required. |
| `kind` | `Preset`, `Mask` for a [part of the photo](#masks), `Geometry` for [how it is turned and cropped](#geometry), or `Pipeline` for [several steps](#pipelines). Required. |
| `metadata.name` | Required. Small letters, numbers and dashes, at most 40. |
| `metadata.description` | Up to 500 characters. |
| `spec.process` | How the photo is drawn: `1` or `2`, see [process](#process). |
| `spec.extends` | The path of another preset to build on. |
| `spec.values` | What people can change. |
| `spec.look` | The settings. |

The examples below show only what goes in `spec`.

## Several files on one photo

A photo can have up to 20 files, in order:

- A later file replaces the settings it has itself, one by one, and each curve as
  a whole. The other settings stay. A setting of 0 also counts.
- Each file has its own values. `values.mood` is never the one of another file.
- The name says which preset is meant. Two files on one photo cannot have the
  same name; applying a name again replaces the file that had it.
- Geometry goes together part by part too: one file can crop and a later one turn.
- Masks go on top of all presets and add up, so their order does not matter. Up to
  8 fit on one photo.
- With a mistake in one of them there is no result.

This is different from `extends`, which makes one preset out of two.

## process

The maths behind the settings gets better, but a photo you finished should not
change. So a file says which maths it was made for:

```yaml
process: 2
look:
  contrast: 20
```

- `1` is what you get when it is left out.
- `2` works with light instead of with the numbers in the file. Bright places are
  eased in instead of cut off, a colour stays the same colour, and P3 photos from
  phones keep all their colours. Masks can have a whole look.

When several files are on one photo, one that says `2` is enough for all of them.
With `2`, 40 files and 32 masks fit on one photo.

## look

Everything is optional. A setting you leave out changes nothing, or is what the extended
preset gives it.

| Setting | Range |
| --- | --- |
| `exposure` | -100 to 100 |
| `brightness` | -100 to 100 |
| `contrast` | -100 to 100 |
| `highlights` | -100 to 100 |
| `shadows` | -100 to 100 |
| `whites` | -100 to 100 |
| `blacks` | -100 to 100 |
| `fade` | 0 to 100 |
| `temperature` | -100 to 100 |
| `tint` | -100 to 100 |
| `kelvin` | 2000 to 12000, 6500 when left out, see [white balance](#white-balance-in-kelvin) |
| `saturation` | -100 to 100 |
| `vibrance` | -100 to 100 |
| `hue` | -100 to 100 |
| `texture` | -100 to 100 |
| `clarity` | -100 to 100 |
| `dehaze` | -100 to 100 |
| `vignette` | -100 to 100 |
| `grain` | 0 to 100 |
| `sharpen` | 0 to 100 |
| `noise` | 0 to 100 |
| `noiseColour` | 0 to 100 |

```yaml
look:
  contrast: 12
  mixer:              # red orange yellow green aqua blue purple magenta
    red:
      hue: 5          # each -100 to 100
      saturation: -10
      brightness: 0
  grading:            # shadows midtones highlights all
    shadows:
      hue: 215        # 0 to 360
      strength: 30    # 0 to 100
      brightness: 0   # -100 to 100
    balance: 0        # -100 to 100
  curves:             # rgb red green blue
    rgb:
      - [0, 0.05]     # [before, after], each 0 to 1
      - [1, 0.95]
```

A curve has 2 to 16 points, from left to right and at least 0.01 apart.

### White balance in Kelvin

`kelvin` is the colour of the light in the photo that has to become white, as on a
camera. It works only with [process](#process) 2.

```yaml
process: 2
look:
  kelvin: 4000        # white under a lamp: the photo gets bluer
```

- 6500 is daylight, the white of a finished photo, and changes nothing. A lower number makes
  the photo bluer, a higher one warmer.
- The number is about the photo as it opens, not about the place where you took it. The
  camera already made a white in a JPEG, and nobody can read from the picture which light
  that was. So 4000 means: what still looks like light of 4000 K becomes white.
- For a RAW photo it is the same: it starts with the white balance of the camera, and 6500
  keeps that. What the camera chose is not shown as a number, because cameras store it in ways
  that do not give one sure number of Kelvin.
- It adds to `temperature` and `tint`, which work as before. `temperature` moves along nearly
  the same colours: -100 is about 3650 K.
- In a mask it adds to what the photo has, and 6500 leaves the area as it is.
- From 5000 K it follows daylight (CIE), up to 4000 K a glowing body like a lamp, and between
  them it goes from one to the other. The change is made to light, in the way of ICC
  profiles (Bradford).

### Film looks

In `examples/film` are eight finished looks that feel like film. They are ordinary presets,
so you can read them, change them and build on them:

| File | What it looks like |
| --- | --- |
| `gentle.yaml` | Soft and light, with calm greens and warm skin. Good for people. |
| `sunny.yaml` | Warm and full of colour, like prints of a summer holiday. |
| `rich.yaml` | Deep colours, dark shadows and hardly any grain, like a slide on a screen. |
| `overcast.yaml` | Cool greens in the shadows and quiet colours, for grey days and streets. |
| `neon.yaml` | Blue shadows and glowing lights, for the city after dark. |
| `old-print.yaml` | Faded and a little brown, like a print from an old album. |
| `grey.yaml` | Black and white with many greys and fine grain. |
| `grit.yaml` | Hard black and white with dark skies and strong grain. |

```yaml
extends: film/overcast.yaml
values:
  strength: 60        # 0 is nothing, 100 is all of it
```

- They bend the light at both ends with a curve, move some colours with `mixer`, colour dark
  and bright places with `grading`, and add `grain`. All values are our own: no look is a
  copy of a film you can buy.
- They are made for [process](#process) 2.
- `grain` is always the same for the same photo, and a part of the photo: a smaller copy has
  the same grain, only smaller.
- To use one in a part of the photo, copy its `values` and `look` into a mask.

## Masks

A mask changes a part of the photo. It has a shape, `linear` or `radial`, and its
settings add to what the photo already has.

```yaml
apiVersion: pandora/v1
kind: Mask
metadata:
  name: darken-sky
spec:
  linear:
    from: [50%, 0%]     # full effect at this place: across, down
    to: [50%, 45%]      # no effect from here on
  look:
    exposure: -30
```

```yaml
apiVersion: pandora/v1
kind: Mask
metadata:
  name: spotlight
spec:
  radial:
    at: [50%, 45%]      # the middle; [50%, 50%] when left out
    size: 60%           # a circle; [60%, 40%] is an ellipse
    turn: 0             # degrees, -360 to 360
    feather: 80         # how soft the edge is, 0 to 100; 50 when left out
  invert: true          # outside the shape instead of inside
  look:
    exposure: -35
```

- A place is in % of the width and the height of the photo, so a file fits photos
  of any size. It can be outside the photo, from -400% to 500%.
- `size` is in % of the longer side, so a circle stays a circle: 0.4% to 1600%.
- Places are on the whole photo, before it is cropped or turned.
- Formulas give the number without the %: `size: = values.width`.
- `look` can have `exposure`, `contrast`, `highlights`, `shadows`, `whites`,
  `blacks`, `temperature`, `tint`, `saturation`, `texture`, `clarity`, `dehaze` and
  `sharpen`, each -100 to 100.
- With `process: 2` a mask can have every setting a preset has, curves, mixer and
  grading too, but not the `vignette`: that is about the whole photo.
- `values` and `extends` work as in a preset. A mask can only extend a mask.

## Geometry

The faults of the lens, and how the photo is turned, cropped and made smaller, for
any look:

```yaml
apiVersion: pandora/v1
kind: Geometry
metadata:
  name: small-and-level
spec:
  lens:
    distortion: 20      # straight lines that bulge get straight; -100 to 100
    darkCorners: 30     # light for the corners, -100 to 100
    purpleFringes: 40   # and greenFringes: colour beside hard edges, 0 to 100
  turn: 90              # clockwise: 0, 90, 180 or 270
  flip:
    horizontal: true    # and vertical
  straighten: 1.5       # degrees clockwise, -45 to 45
  perspective:
    vertical: 20        # and horizontal, -100 to 100
  crop:
    from: [10%, 0%]     # the top left corner
    to: [90%, 100%]     # the bottom right corner
  longSide: 2048        # pixels; a smaller photo is not made larger
```

- Everything can be left out. It happens in this order.
- Turning, flipping and cropping only move pixels: nothing gets less sharp. The same
  goes for `darkCorners` and fringes.
- A crop is in % of the photo once it is turned. After `straighten`,
  `perspective` and `distortion` it shrinks until there are no empty corners in it. With
  `emptyEdges: true` they stay, see-through in a PNG and white in a JPEG.
- Every part can be a formula, also what is true or false:

```yaml
apiVersion: pandora/v1
kind: Geometry
metadata:
  name: upright
spec:
  turn: = if(photo.width > photo.height, 90, 0)
  flip:
    horizontal: = contains(photo.camera, "webcam")
  lens:
    distortion: = if(contains(photo.lens, "16mm"), 25, 0)
  longSide: '= if(photo.width == 300 && photo.height == 300, 0, 1200)'
```

- `photo.width` and `photo.height` are those of the photo itself, upright, before
  any of this. A `longSide` of 0 leaves the size alone.
- It works only with [process](#process) 2, so all files on the photo are drawn
  with it.
- A mask stays on its place in the photo. The vignette and the grain belong to the
  picture that is left.

## Formulas

A setting that starts with `=` is a formula, like in a spreadsheet:

```yaml
contrast: = 10 + values.mood * 0.3
```

Settings and the numbers in curves can be formulas. The result is rounded for
settings, and stops at the end of the range. (A plain number outside the range is
a mistake.)

| | |
| --- | --- |
| Maths | `+ - * / %` and brackets |
| Compare | `== != < <= > >=` |
| Combine | `&&` and, `\|\|` or, `!` not |
| Fallback | `photo.iso ?? 100` |
| `if(question, a, b)` | `a` when true, else `b` |
| `min(…)` `max(…)` | The smallest or largest |
| `clamp(x, low, high)` | `x`, kept between two limits |
| `mix(a, b, t)` | From `a` (t = 0) to `b` (t = 1) |
| `ramp(x, from, to, a, b)` | `a` while x is before `from`, `b` after `to`, even in between |
| `round` `floor` `ceil` `abs` `sqrt` `log2` | Of one number |
| `contains(text, part)` | Ignores capitals |

Text goes in single or double quotes. If a formula contains `: ` or ` #`, YAML
needs quotes around all of it: `noise: '= if(contains(photo.lens, "a: b"), 1, 2)'`.
The same goes for a formula with commas inside `{ }` or `[ ]`.

## photo

What a formula can know about the photo:

| Name | Type |
| --- | --- |
| `photo.iso` | number |
| `photo.aperture` | number |
| `photo.shutter` | number, in seconds |
| `photo.focalLength` | number, in mm |
| `photo.width` | number |
| `photo.height` | number |
| `photo.camera` | text |
| `photo.lens` | text |
| `photo.raw` | yes/no |

Any of them can be missing. A comparison with `<`, `<=`, `>`, `>=` or `contains()`
is then false. Anywhere else a fallback is needed, and the checker tells you so:
`(photo.iso ?? 100) / 100`.

### RAW photos

The command opens the RAW files of most cameras: DNG, CR2, CR3, NEF, ARW, RAF, RW2, ORF, PEF
and more. `photo.raw` is true for them.

- They start as they do in the app: with the white balance of the camera, and upright.
- With `process: 2` they start from plain light. A photo that is exposed low starts
  brighter, but not as bright as one that is exposed well. All that the sensor saw is
  there: less `highlights` brings out more of what is nearly white.
- With process 1 every photo starts so bright that 1% of it is white. What is brighter than
  that is kept: less `highlights` or `exposure` brings it back.
- Edits from before Pandora 0.11 started from light with a curve too many. Their
  [manifests](#how-a-raw-photo-starts) still do, so they keep their look.
- With `process: 2` they keep all 16 bits and the wide colours a camera sees.
- The app reads RAW with another program than the command does. The colours and the light are
  the same, but fine detail and noise differ a little from pixel to pixel.
- When a camera packs its files in a way that is not known yet, the JPEG inside is opened
  instead, and the command says so. `photo.raw` is false then.
- The most is 160 million pixels and 200 MB. Above 64 million pixels a photo is made smaller.
- It takes a few seconds and a lot of memory: for 26 million pixels about 1 GB, for 100
  million about 3 GB.

Tested with photos from Canon (CR3: R5, R6), Nikon (NEF: Z 6), Sony (ARW: A7 IV, A7R V),
Fujifilm (RAF: X-T30 II, GFX100S), Olympus (ORF: E-M5), Panasonic (RW2: GH5S) and an iPhone (DNG).
The other formats, like CR2 and PEF, are read by the same program, but were not tested with
photos.

A RAW file is complicated, and a photo from a stranger can be made to break the program that
reads it. So that part runs in a sandbox. It is built as WebAssembly, and that is translated
to Rust without `unsafe` code. It has its own memory, at most 3 GB, and no way to
reach files, the network, or the rest of the command. What it gives back is checked. When it
does something it may not do, or works for too long (3 minutes at most), it is stopped, and
the command says so. The worst a bad file can do is give a wrong picture, or none.

## values

```yaml
values:
  mood: 40                  # a number from 0 to 100
  zoom:
    default: 1.5
    min: 1
    max: 2
    label: Zoom
  film:
    options: [soft, hard]   # a choice; the first one is the default
  blackAndWhite: false
  note: some text
```

A name starts with a small letter and has only letters and numbers. `type` is
`number`, `text`, `yes/no` or `choice`, and is normally clear from the default.

## extends

```yaml
extends: base/film.yaml
values:
  strength: 30   # a new default for a value of base/film.yaml
look:
  grain: 0       # replaces one setting; the others stay
```

The path starts from the file it is in and cannot leave the project. Each setting
is replaced on its own, and each curve as a whole. A value keeps its type.
Formulas in the extended preset use the new values. The name and description are
not inherited. Up to 8 presets can build on each other.

## Pipelines

Files on one photo all start from that photo. In a pipeline, `kind: Pipeline`, a job starts
from the finished picture of another job, and one photo can become several pictures:

```
apiVersion: pandora/v1
kind: Pipeline
metadata:
  name: two-versions
spec:
  jobs:
    base:
      use:
        - file: night-street.yaml
          values: { mood: 60 }
        - masks/darken-sky.yaml
    clean:
      from: base
      when: = photo.iso > 3200
      use: [clean-raw.yaml]
    square:
      from: clean
      use: [square.yaml]
    two-tone:
      from: clean
      use: [two-tone.yaml]
  outputs:
    phone: { from: square, quality: 85 }
    print: { from: two-tone, format: png, bits: 16 }
```

```sh
pandorabox check two-versions.yaml
pandorabox run two-versions.yaml photo.jpg -o finished
```

This makes `finished/photo-phone.jpg` and `finished/photo-print.png`. The folder has to be
there. Pictures from last time are made again.

| Key of a job | What it is |
| --- | --- |
| `use` | Presets, masks and geometries, by path, or as `file` with its `values`. Required, unless the job has a `blend`. |
| `from` | The job it builds on. Without it: the photo. |
| `when` | `true`, `false`, or a [formula](#formulas). When it is false the job does nothing, and the jobs on top of it get the picture it would have started from. |
| `blend` | In place of `use`: [another picture on top](#two-pictures-in-one). |

- `off: true` switches a job off by hand, and keeps its `when` for later.
- `from` decides what comes first, not the place in the file. Jobs cannot go in a circle.
- Files in one job work as they do on one photo: a later preset replaces the settings
  of the ones before it, masks add up, and the order in which it all happens is fixed. To
  have something happen after something else, make a job of it.
- In a job, `photo.width` and `photo.height` are of the picture it starts from, so after a crop
  they are of the crop. The rest, like `photo.iso`, stays that of the photo.
- Masks are placed on the picture a job starts from.
- Everything in a pipeline is drawn with [process 2](#process), also files that do not ask for it.
  Between jobs the picture keeps 16 bits and the wide colours of Rec. 2020.
- A pipeline has at most 20 jobs, 8 of them with a `blend`, and 20 outputs, and cannot use
  another pipeline.

| Key of an output | What it is |
| --- | --- |
| `from` | The job it shows. Required. |
| `format` | `jpeg` or `png`. `jpeg` if you leave it out. |
| `quality` | 1 to 100, for a JPEG. 90 if you leave it out. |
| `longSide` | The most pixels of its longer side. |
| `colours` | `srgb` or `p3`. Those of the photo if you leave it out. |
| `bits` | `8`, or `16` for a PNG. |
| `keep` | What to keep of the photo's details: `nothing`, `no-location` or `all`. |

Without `outputs`, every job that nothing builds on is a picture. With them, `check` tells
you which jobs are in no picture; `run` skips those.

`--only base` shows the picture after that job in place of the outputs, and can be given
several times. `--manifests` writes a [manifest](#manifests) beside each picture, with every job
that made it.

### Two pictures in one

A job with `blend` puts the picture of a second job on the one it starts from. Here the sky
of a dark version goes on the ground of a bright one:

```
spec:
  jobs:
    bright:
      use: [{ file: lighter.yaml, values: { light: 30 } }]
    dark:
      use: [{ file: lighter.yaml, values: { light: -40 } }]
    both:
      from: bright
      blend:
        with: dark
        amount: 80
        mask: masks/darken-sky.yaml
```

| Key of `blend` | What it is |
| --- | --- |
| `with` | The job whose picture goes on top, or `null` for the photo. Required, and not the same as `from`. |
| `amount` | How much of it, 0 to 100. 100 if you leave it out, but then there has to be a `mask`. |
| `mask` | Where: a file of `kind: Mask`, by path, or as `file` with its `values`. Only its shape and `invert` count, not its look. Without it: everywhere. |

- Light is what is mixed, not the numbers in a file: 50 of black on white is half the light. The
  result is between the two pictures, so nothing gets too bright.
- Both pictures have the same size, or `run` stops and names both sizes. Turn and crop in a
  job before both, or after the blend.
- When `when` or `off` switches the job off, the jobs on top of it get the picture of `from`.
- To do more to the result, make a job on top of it.

## Manifests

A preset is a recipe for any photo. A manifest, `kind: Edit`, is about one finished
picture: which photo, how it was turned and cropped, every setting as a plain
number, every mask, how it was saved, and what came out. The command writes it, you do not:

```sh
pandorabox apply photo.jpg film.yaml sky.yaml -o new.jpg --manifest new.yaml
pandorabox reproduce new.yaml photo.jpg
```

`reproduce` makes the picture again and says whether it is the same, to the last
byte. It needs only the manifest and the photo, not the Pandora files.

- It works on any computer with the same version of Pandorabox. A newer version
  may give the same picture; `reproduce` tells you.
- "The same" is about pictures made by the command. A browser or a phone draws with
  its graphics card, and those round a little differently.
- The names of your files, and the ISO, aperture, shutter and focal length are in
  it. Folders, the camera, the date and the place are not.

### Stored in the photo

With `--store-manifest`, `apply`, `run` and `reproduce` store the manifest in the finished
photo, so there is no second file to lose. It is left out unless you ask. Pandora in the
browser can do the same when it exports.

```sh
pandorabox apply photo.jpg film.yaml -o new.jpg --store-manifest
pandorabox check new.jpg                    # is there one, and is it fine?
pandorabox reproduce new.jpg photo.jpg      # the finished photo, then the original
```

- You still need the original photo. The manifest only says what was done to it.
- Whoever gets the photo can read the manifest: every setting and mask, and the names of
  the original and of your files. The ISO, aperture, shutter and focal length are in it
  only when `--keep` or `keep` leaves the photo its details.
- `reproduce` reads it from JPEG, PNG, WebP and TIFF files. `sha256` in it is of the
  file without it. With `-o` the new photo has no manifest, unless you ask with
  `--store-manifest`; then it is the same file, to the last byte.
- For other programs: it is the property `Manifest` of
  `https://pandora.spelvia.com/ns/manifest/1.0/` in the XMP. A JPEG with a long one
  has it in pieces, as ExtendedXMP. Compressed XMP in a PNG is not read.

### Jobs

The manifest of a picture from a [pipeline](#pipelines) has `jobs` in place of `geometry`,
`look` and `masks`: a list, from the photo to the picture, with those three in each job. Jobs that were
off are not in it.

Each job is on top of the one before it in the list. If not, it has a `from`: the name of an
earlier job, or `null` for the photo. A [blend](#two-pictures-in-one) has its finished numbers:

```
spec:
  jobs:
    - name: "bright"
      look:
        exposure: 30
    - name: "dark"
      from: null
      look:
        exposure: -40
    - name: "both"
      from: "bright"
      blend:
        with: "dark"
        amount: 80
        mask:
          linear:
            from: [50%, 0%]
            to: [50%, 45%]
```

### How a RAW photo starts

In the manifest of a [RAW photo](#raw-photos) with `process: 2`, `develop: 2` says that it
starts from plain light:

```
spec:
  process: 2
  develop: 2
```

- Without it, the manifest is from before Pandora 0.11 and Pandorabox 0.16, when RAW photos
  started from light with a curve too many. Its picture is made as it was then. Taking the
  line away or adding it changes the picture.
- The command writes it for every new picture of a RAW photo with process 2, from `apply` and
  from `run`. Presets and pipelines are for any photo, so they do not have it.
- `2` is the only value. It says nothing about photos that are not RAW, or about process 1.
- Pandorabox before 0.16 refuses a manifest that has it, and does not draw it wrong.

### Healed spots

Dust or a pimple is on one photo only, so spots are in its manifest and not in a
preset. The most is 100:

```
spec:
  heal:
    - at: [42.1%, 18.3%]    # the middle of the spot
      size: 1.2%            # its radius, 0.1% to 15% of the longer side
      from: [45%, 18.9%]    # where its new pixels come from
    - at: [60%, 40%]
      size: 0.8%
      from: [62%, 41%]
      method: clone         # only copied; `heal` also fits it to what is around it
```

- Places are on the whole photo, before it is cropped or turned, in % of its width and
  height.
- Healing comes before everything else, one spot after the other: a spot can copy
  from one that is healed already.

### Painted masks

A mask painted with a brush follows what is on one photo, so it is only in a
manifest too, beside the `linear` and `radial` ones:

```
spec:
  masks:
    - name: "Face"
      brush:
        - size: 8%          # the radius, 0.01% to 100% of the longer side
          soft: 50          # 0 is a hard edge, 100 is all soft
          path: "20,30 40.5,35 42,36"
        - size: 2.5%
          soft: 0
          erase: true       # takes away what the strokes before it painted
          path: "35,33"
      invert: true
      look:
        exposure: 30
```

- A path is a list of points: across and down, in % of the width and height of the
  whole photo, before it is cropped or turned. One point alone is a dot.
- A mask has up to 500 strokes, and a stroke up to 2000 points. A manifest can be 8 MB.
  More very big strokes than anyone paints by hand are refused.

### A manifest without a result

Another program, such as Pandora in the browser, can write a manifest before the
picture is made: leave out both
`sha256` and `pixels` under `output`. `reproduce` then needs to know where the picture
goes, has nothing to compare it with, and says so. With `--manifest` it writes the
manifest again, with what came out:

```sh
pandorabox reproduce plan.yaml photo.jpg -o new.jpg --manifest new.yaml
```
