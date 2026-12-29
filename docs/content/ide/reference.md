# Pandora file reference

A Pandora file is YAML 1.2, ends in `.yaml`, and holds one preset or one
mask. Its shape is that of Kubernetes:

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
| `kind` | `Preset`, or `Mask` for a [part of the photo](#masks). Required. |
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

Everything is optional. A setting you leave out is 0, or what the extended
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

## Manifests

A preset is a recipe for any photo. A manifest, `kind: Edit`, is about one finished
picture: which photo, every setting as a plain number, every mask, how it was
saved, and what came out. The command writes it, you do not:

```sh
pandorabox apply photo.jpg film.yaml sky.yaml -o new.jpg --manifest new.yaml
pandorabox reproduce new.yaml photo.jpg
```

`reproduce` makes the picture again and says whether it is the same, to the last
byte. It needs only the manifest and the photo, not the Pandora files.

- It works on any computer with the same version of Pandorabox. A newer version
  may give the same picture; `reproduce` tells you.
- It is about pictures made by the command. A browser or a phone draws with its
  graphics card, and those round a little differently.
- The names of your files, and the ISO, aperture, shutter and focal length are in
  it. Folders, the camera, the date and the place are not.
