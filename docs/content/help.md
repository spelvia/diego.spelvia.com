---
sidebar_label: Questions and problems
---
# Questions and problems

## My photos are gone

Browsers can clear stored data, for example when space runs low, when you clear your history, or in a private window. Pandora keeps copies to work with, so your own files are still where they were. Edits that were cleared cannot be brought back.

## HEIC does not open

Only Safari can read HEIC. In another browser, convert the photo to JPEG first.

## A RAW photo looks different from my camera

The camera shows its own finished JPEG. A RAW file is the plain data, so it often looks flatter. Start with a little contrast and vibrance.

## Two RAW photos with the same settings look different

Since version 0.11, exposure and highlights work better on RAW photos. A photo that was already in your library before that keeps the look it had. **Reset all** starts it again in the new way. A [manifest](/export#save-what-you-did-as-a-manifest) remembers which of the two it is.

## It ran out of memory

Large RAW files need a lot of it. Close other tabs and try again. On phones and computers with little memory, RAW photos over 40 megapixels are opened at half size.

## The photo does not follow my code

Look at **Problems**. While there is a mistake, the photo keeps its last good look. A file changes the photo only after **Apply to this photo**. If it is on the photo and a setting still does nothing, a later file has the same setting: look in **Settings**.

## My old Aureliano files do not work

The format changed on 28 December 2026. A file now starts with `apiVersion: aureliano/v1`, and the old settings go under `spec`. See [Write your first preset](/ide/first-preset).

## Where are the examples?

The list of files no longer has them. **Add starter files** gives you a better base, and there is more to copy in the [recipes](/ide/recipes). If one of your files or photos was built on an example, that example is now in **Your files**.

## It says a name is also the name of another file

Two files on the photo have the same `name` under `metadata`, and a photo can have each name once. Type another name in one of them, or take one off. Files that only extend each other may share a name.

## Pandora asks whether to replace a file

The file was changed since this photo took it, perhaps from another photo. Choose cancel and **Save as** to keep both.

## It says it could not load

Pandora was probably being updated at that moment. It tries again by itself once. After that, wait a moment and choose **Try again**. Photos and edits kept in this browser are not touched.

## Which browsers work

Current versions of Chrome, Edge, Safari and Firefox. It needs WebGL 2.
