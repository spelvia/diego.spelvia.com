---
sidebar_label: Questions and problems
---
# Questions and problems

## My photos are gone

Browsers can clear stored data, for example when space runs low, when you clear your history, or in a private window. Diego Studio keeps copies to work with, so your own files are still where they were. Edits that were cleared cannot be brought back.

## HEIC does not open

Only Safari can read HEIC. In another browser, convert the photo to JPEG first.

## A RAW photo looks different from my camera

The camera shows its own finished JPEG. A RAW file is the plain data, so it often looks flatter. Start with a little contrast and vibrance.

## Two RAW photos with the same settings look different

Since version 0.11, exposure and highlights work better on RAW photos. A photo edited with a [manifest](/export#save-what-you-did-as-a-manifest) from before that keeps the look it had. **Reset all** starts it again in the new way.

## It ran out of memory

Large RAW files need a lot of it. Close other tabs and try again. On phones and computers with little memory, RAW photos over 40 megapixels are opened at half size.

## The photo does not follow my code

Look at **Problems**. While there is a mistake, the photo keeps its last good look. A file changes the photo only after **Apply to this photo**. If it is on the photo and a setting still does nothing, a later file has the same setting: look in **Settings**.

## Where are my photos from Pandora?

Diego Studio is the new name of Pandora. It has a new address too, and a browser keeps the data of every address apart, so your library starts empty here. Your photos and edits from before are still at [pandora.spelvia.com](https://pandora.spelvia.com), in the browser you used. Open them there and save what you want to keep.

## My files from Pandora do not open

They start with another word now. In a preset, mask, pipeline or manifest, change `apiVersion: pandora/v1` to `apiVersion: aureliano/v1`. In a file with presets that ends in `.json`, change `"app": "pandora"` to `"app": "diego-studio"`. The rest can stay as it is.

A file that has no `apiVersion` at all is from before 28 December 2026. Its settings go under `spec` now, see [Write your first preset](/ide/first-preset).

A manifest that Pandora stored inside a photo is not found here. If you need it, save it as a file with **Save manifest** at the old address.

## Where are the examples?

The list of files no longer has them. **Add starter files** gives you a better base, and there is more to copy in the [recipes](/ide/recipes). If one of your files or photos was built on an example, that example is now in **Your files**.

## It says a name is also the name of another file

Two files on the photo have the same `name` under `metadata`, and a photo can have each name once. Type another name in one of them, or take one off. Files that only extend each other may share a name.

## Diego Studio asks whether to replace a file

The file was changed since this photo took it, perhaps from another photo. Choose cancel and **Save as** to keep both.

## It says it could not load

Diego Studio was probably being updated at that moment. It tries again by itself once. After that, wait a moment and choose **Try again**. Photos and edits kept in this browser are not touched.

## Which browsers work

Current versions of Chrome, Edge, Safari and Firefox. It needs WebGL 2.
