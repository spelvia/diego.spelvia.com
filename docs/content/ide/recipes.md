# Recipes

Copy one into the editor and change it. Each is a complete file.

## Noise reduction that follows the ISO

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: clean-by-iso
spec:
  look:
    noise: = ramp(photo.iso ?? 100, 800, 12800, 0, 60)
    noiseColour: = ramp(photo.iso ?? 100, 800, 12800, 10, 60)
```

`ramp` gives 0 up to ISO 800, 60 from ISO 12800, and something in between for the rest. `?? 100` is what to use when the photo does not say.

## One slider for a whole look

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: old-print
spec:
  values:
    age:
      default: 50
      min: 0
      max: 100
      label: Age

  look:
    fade: = values.age * 0.5
    saturation: = 0 - values.age * 0.4
    grain: = values.age * 0.4
    temperature: = values.age * 0.2
```

## A choice

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: black-and-white
spec:
  values:
    film:
      options: [soft, hard]

  look:
    saturation: -100
    contrast: = if(values.film == "hard", 45, 5)
    grain: = if(values.film == "hard", 35, 10)
```

## Different for RAW

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: finish
spec:
  look:
    sharpen: = if(photo.raw ?? false, 40, 10)
    highlights: = if(photo.raw ?? false, -40, -10)
```

## Portrait or landscape shape

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: frame
spec:
  look:
    vignette: = if((photo.height ?? 1) > (photo.width ?? 1), 10, 25)
```

## Build on another file

Save a base once, then change only what differs. This uses the [starter files](/ide/tour#starter-files):

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: soft-film
spec:
  extends: looks/everyday.yaml

  values:
    contrast: -10
    grain: 25

  look:
    clarity: 0        # no slider for this one any more
```

## Several small files

Keep files small and apply the ones a photo needs. This one only takes the edge off bright skies, so it goes on top of any look:

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: calm-sky
spec:
  look:
    highlights: -40
    mixer:
      blue:
        brightness: -15
```

Apply `main.yaml` first and `calm-sky.yaml` after it: the photo gets both.

## A softer sky on any photo

Drag the lower handle to the horizon after you apply it.

```yaml
apiVersion: pandora/v1
kind: Mask
metadata:
  name: soft-sky
spec:
  values:
    amount: 25
  linear:
    from: [50%, 0%]
    to: [50%, 45%]
  look:
    exposure: = -values.amount
    highlights: = -values.amount
    saturation: 10
```

## Light on the subject

`invert` makes the mask work outside the circle, so everything around the subject gets darker.

```yaml
apiVersion: pandora/v1
kind: Mask
metadata:
  name: light-on-subject
spec:
  radial:
    at: [50%, 45%]
    size: 60%
    feather: 80
  invert: true
  look:
    exposure: -30
    clarity: -10
```
