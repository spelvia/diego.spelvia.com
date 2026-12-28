---
sidebar_label: Write your first preset
---
# Write your first preset

Open a photo, switch to IDE, and replace the code with this:

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: evening
spec:
  look:
    temperature: 15
    contrast: 10
    shadows: 20
```

The first two lines say what kind of file this is and are always the same. The name has small letters, numbers and dashes. Everything under `look` is a slider you know from Manual. Leave out what you do not need.

If you know Kubernetes, this looks familiar: it is the same shape, with the photo as the cluster.

## Add your own slider

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: evening
spec:
  values:
    warmth: 40

  look:
    temperature: = values.warmth / 2
    contrast: 10
    shadows: 20
    grading:
      highlights:
        hue: 40
        strength: = values.warmth
```

A **warmth** slider appears under the photo. It moves the temperature and the colour of the highlights together. A setting that starts with `=` is a formula, as in a spreadsheet.

## Let it look at the photo

```yaml
apiVersion: pandora/v1
kind: Preset
metadata:
  name: evening
spec:
  values:
    warmth: 40

  look:
    temperature: = values.warmth / 2
    contrast: 10
    shadows: 20
    noise: = if(photo.iso > 3200, 50, 10)
```

Photos above ISO 3200 now get more noise reduction. Copy this look to a hundred photos, and each gets the amount it needs.

## Save it

Press `Cmd/Ctrl + S` and give it a name, such as `evening.yaml`. It is now under **Your files**, ready for any photo: open it and choose **Apply to this photo**.

Next: [recipes](/ide/recipes) to copy, or [everything a file can have](/ide/reference).
