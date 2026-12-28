// Examples the app used to list beside your files. They are not in the list any
// more, but a file or a photo can still be built on one: see usedExamples().
import film from 'pandorabox/examples/base/film.yaml?raw';
import cleanRaw from 'pandorabox/examples/clean-raw.yaml?raw';
import night from 'pandorabox/examples/night-street.yaml?raw';
import sky from 'pandorabox/examples/masks/darken-sky.yaml?raw';
import spotlight from 'pandorabox/examples/masks/spotlight.yaml?raw';
import twoTone from 'pandorabox/examples/two-tone.yaml?raw';

export const EXAMPLES = Object.freeze({ 'base/film.yaml': film, 'masks/darken-sky.yaml': sky, 'masks/spotlight.yaml': spotlight, 'clean-raw.yaml': cleanRaw, 'night-street.yaml': night, 'two-tone.yaml': twoTone });
