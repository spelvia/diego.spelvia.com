# Export

Open the **Export** tab, choose a format, then **Export image**.

![The export settings](/img/export.webp)

| Format | Use it for |
| --- | --- |
| JPEG | Sharing and the web. Small files. |
| PNG | Exact pixels, larger files. |
| WebP | The web. Often smaller than JPEG. |
| TIFF | Printing, or more editing elsewhere. 16 bits per colour. Computers only. |

- **Quality** is for JPEG and WebP. 90 is a good start.
- **100%, 75%, 50% and 25%** set the size.
- **File name** is yours to choose.
- A [Geometry file](/ide/tour#turning-and-cropping) on the photo can also limit the size with `longSide`. The smaller of the two counts.

TIFF holds more detail only when the photo is a RAW file. Other photos have 8 bits per colour to begin with, so TIFF makes them larger and not better.

The Brave browser seems to change the pixels of JPEG, PNG and WebP files very slightly, a little differently each session, as part of its protection against tracking. You cannot see it.

On a phone, **Share or save to Photos** sends the finished photo to another app.

## Colours

iPhones and many cameras record richer colours than older screens could show. This is called P3, and Pandora keeps it from opening to export. RAW photos have it too.

For such photos you can choose:

| Colours | Use it for |
| --- | --- |
| P3 | Phones, Macs and current browsers. Nothing is lost. |
| sRGB | Old programs, and print shops that ask for it. |

Other photos are sRGB to begin with, so there is nothing to choose. A photo that is still drawn [the earlier way](/edit/light-and-colour#how-the-photo-is-drawn) is always sRGB.

## Save what you did as a manifest

**Save manifest** writes a small text file with everything you did to the photo: sliders, curves, masks, healed spots, crop, lens fixes, and how it is exported. The photo itself is not in it.

- **Get your edits back:** choose **Open** and pick the manifest, or drop it on the page. It goes on the photo it was made for. If that photo is not in your library yet, open it first, or drop both together. **Undo** takes it back. The manifest of a picture made by a pipeline [opens as a pipeline](/ide/pipelines#from-a-manifest-or-a-finished-photo).
- **Make the picture in a terminal:** [Pandorabox](https://github.com/spelvia/pandorabox) makes it from the manifest and the original photo, on any computer:

```sh
pandorabox reproduce photo-pandora.yaml photo.jpg -o photo-pandora.jpg
```

Good to know:

- It needs the original file. A copy that was saved again by another program is a different file.
- Pandorabox opens JPEG, PNG and RAW photos, and saves JPEG and PNG. Pandora tells you when something is different.
- For a RAW photo it has to be version 0.16 or newer. It reads RAW with another program than the browser, so fine detail and noise differ a little.
- The browser draws with your graphics card, so a few pixels can differ by a step or two.
- Photos drawn [the earlier way](/edit/light-and-colour#how-the-photo-is-drawn) can have only sliders and linear or radial masks in a manifest.
- The name of your photo, and its ISO, aperture, shutter speed and focal length are in the file. The camera, date and place are not.

[Edit, called a manifest](/files/manifest) shows what is in the file.

### In the photo itself

Turn on **Store the manifest in the photo** and every export carries its own manifest, also when you export many photos. The picture looks the same, and the file is a little larger. It is off at first.

- **Get the edits back:** open the exported photo, go to **Export** and choose **Use the manifest in this photo**. Pandora finds the original in your library and puts the edits on it. Nothing happens until you choose that.
- **You still need the original.** The manifest says what was done, not what the photo looked like before.
- **Others can read it.** It has your sliders, masks, crop and healed spots, the names of your masks and preset files, the size and the name of the original photo, and a code that tells whether somebody has that exact file. With **Remove** below, the ISO, aperture, shutter speed and focal length stay out of it too. The camera, date and place are never in it.
- Many apps and websites remove it when they save the photo again. If another program changed the picture, the manifest does not know about that.
- **Make the picture again in a terminal:** [Pandorabox](https://github.com/spelvia/pandorabox) 0.15.0 or newer reads the manifest from the photo: `pandorabox reproduce finished.jpg original.jpg -o again.jpg`.

## Camera details and location

By default the new file has no details about the camera, date or place. You can keep them:

| Choice | What stays in the file |
| --- | --- |
| Remove | Nothing. |
| Keep, no location | Camera, lens, settings and date. |
| Keep all | All of that and the location. |

A **Remove** export is the safe one to post in public, with **Store the manifest in the photo** turned off.
