// Manifests stored inside pictures, and pictures that only pretend to hold one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { embedManifest, manifestIn, md5, tiffXmp } from '../src/lib/embed.js';
import { buildExif, buildTiff, embedExif, readMetadata } from '../src/lib/metadata.js';
import { MAX_MANIFEST, manifestFor, openManifest } from '../src/lib/manifest.js';
import { NEUTRAL_LOOK, cleanLook } from '../src/lib/presets.js';
import { freshGeo } from '../src/lib/geometry.js';

const enc = (s) => new TextEncoder().encode(s), join = (...p) => new Uint8Array(Buffer.concat(p.map((x) => Buffer.from(x))));
const u32be = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }, u32le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const jfif = [0xff, 0xe0, 0, 16, ...enc('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0], scan = [0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9];
const jpg = join([0xff, 0xd8], jfif, [0xff, 0xe2, 0, 4, 9, 9], scan);
const png = join([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10], u32be(13), enc('IHDR'), Buffer.alloc(13), u32be(0), u32be(0), enc('IEND'), u32be(0));
const webp = join(enc('RIFF'), u32le(16), enc('WEBPVP8 '), u32le(4), [1, 2, 3, 4]);
const files = { jpg, png, webp }, small = 'kind: Edit\nname: "a & b <c> ]]> é 🙂"\n', big = `kind: Edit\n${'# <many> strokes é & more\n'.repeat(9000)}`;
const exif = buildExif({ ifd0: new Map([[0x010f, { type: 2, count: 4, data: enc('Cam\0') }]]), exif: new Map(), gps: new Map() }, { location: false, w: 4, h: 3 });

test('MD5', () => {
  assert.deepEqual(['', 'abc', 'a'.repeat(55), 'a'.repeat(56), '1234567890'.repeat(8)].map((s) => md5(enc(s))), ['D41D8CD98F00B204E9800998ECF8427E', '900150983CD24FB0D6963F7D28E17F72', 'EF1772B6DFF9A122358552954AD0DF65', '3B0C8AC703F828B04C6C197006D17218', '57EDF4A22BE3C955AC49DA2E2107B67A']);
});

test('a manifest goes in and comes out, with EXIF or without', () => {
  for (const [ext, plain] of Object.entries(files)) for (const start of [plain, embedExif(plain, ext, exif, 4, 3)]) for (const text of [small, big]) {
    const out = embedManifest(start, ext, text, 4, 3);
    assert.equal(manifestIn(out), text, ext);
    assert.equal(manifestIn(start), null);
    if (start !== plain) assert.ok(readMetadata(out, { jpg: 'jpeg' }[ext] ?? ext).ifd0.has(0x010f), `${ext} keeps its EXIF`);
  }
  // All that was in the file is still there, in order.
  const out = Buffer.from(embedManifest(jpg, 'jpg', big, 4, 3));
  assert.deepEqual([...out.subarray(0, 20)], [...jpg.subarray(0, 20)]); assert.deepEqual([...out.subarray(-15)], [...jpg.subarray(-15)]);
  const seen = []; for (let at = 2; out[at + 1] !== 0xda; at += 2 + out.readUInt16BE(at + 2)) seen.push(out[at + 1]);
  assert.deepEqual(seen, [0xe0, 0xe1, ...Array(Math.ceil((Buffer.byteLength(big) + 9000 * 10) / 65400)).fill(0xe1), 0xe2]);
  const w = embedManifest(embedExif(webp, 'webp', exif, 4, 3), 'webp', small, 4, 3), v = new DataView(w.buffer);
  assert.equal(w[20] & 0x0c, 0x0c); assert.equal(v.getUint32(4, true), w.length - 8);
});

test('in a TIFF, and in one of a big-endian program', () => {
  const how = { location: false, w: 4, h: 3, rows: 512, icc: enc('icc') };
  assert.equal(manifestIn(buildTiff(null, { ...how, xmp: tiffXmp(big) })), big);
  assert.deepEqual(buildTiff(null, { ...how, xmp: undefined }), buildTiff(null, how));
  assert.equal(manifestIn(buildTiff(null, how)), null);
  const x = tiffXmp(small), b = Buffer.alloc(26); b.write('MM\0*', 0, 'latin1'); b.writeUInt32BE(8, 4); b.writeUInt16BE(1, 8); b.writeUInt16BE(700, 10); b.writeUInt16BE(1, 12); b.writeUInt32BE(x.length, 14); b.writeUInt32BE(26, 18);
  assert.equal(manifestIn(join(b, x)), small);
});

const xmp = (s) => { const body = join(enc('http://ns.adobe.com/xap/1.0/\0'), enc(s)); return join([0xff, 0xd8, 0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255], body, scan); };
test('written in another way by another program', () => {
  const ns = 'https://diego.spelvia.com/ns/manifest/1.0/';
  assert.equal(manifestIn(xmp(`<r xmlns:ns1 = '${ns}'><ns1:Manifest>a&#10;b &#x41;&quot;&apos;&nope;</ns1:Manifest></r>`)), 'a\nb A"\'&nope;');
  assert.equal(manifestIn(xmp(`<r xmlns:q="${ns}" q:Manifest="a&#xA;b"/>`)), 'a\nb');
  for (const s of ['', `<r xmlns:q="${ns}">`, `<r xmlns:q="${ns}"><q:Manifest>no end`, `<r xmlns:q="other"><q:Manifest>x</q:Manifest>`, ns, `xmlns:${'a'.repeat(60000)}="${ns}"`, `<r xmlns:q="${ns}"><q:Manifest></q:Manifest></r>`]) assert.equal(manifestIn(xmp(s)), null, s.slice(0, 80));
  assert.equal(manifestIn(xmp(`<r xmlns:q="${ns}" q:Manifest="&#x110000;&#9999999;"/>`)), '&#x110000;&#9999999;');
});

// Before 0.13 the app was called Pandora, and so was the manifest in a photo. An export is made
// anew from the pixels, so nothing of it stays: test/browser/embed.spec.mjs looks at that.
test('one from Pandora is not read, and is still there to be removed', () => {
  const old = `<r xmlns:pandora="https://pandora.spelvia.com/ns/manifest/1.0/"><pandora:Manifest>${small}</pandora:Manifest></r>`;
  assert.equal(manifestIn(xmp(old)), null);
  assert.equal(manifestIn(embedManifest(xmp(old), 'jpg', small, 4, 3)), small, 'a new one beside it is');
});

test('byte for byte as the engine writes it', () => {
  const text = new TextDecoder().decode(tiffXmp('a & b'));
  assert.equal(text, '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:aureliano="https://diego.spelvia.com/ns/manifest/1.0/"><aureliano:Manifest>a &amp; b</aureliano:Manifest></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="r"?>');
});

test('broken files give nothing, and quickly', () => {
  const start = performance.now();
  for (const [ext, plain] of Object.entries(files)) {
    const good = embedManifest(plain, ext, small, 4, 3);
    for (let cut = 0; cut < good.length; cut += 3) { const t = manifestIn(good.subarray(0, cut)); assert.ok(t === null || t === small); }
    for (let i = 0; i < good.length; i += 2) for (const x of [0, 255]) { const bad = good.slice(); bad[i] = x; const t = manifestIn(bad); assert.ok(t === null || typeof t === 'string'); }
  }
  const split = embedManifest(jpg, 'jpg', big, 4, 3), piece = Buffer.from(split).indexOf('http://ns.adobe.com/xmp/extension/');
  for (const [at, v] of [[35, 65], [67, 255], [71, 255], [74, 1], [80, 0]]) { const bad = split.slice(); bad[piece + at] = bad[piece + at] === v ? 66 : v; assert.equal(manifestIn(bad), null, `byte ${at}`); }
  // A claim of 4 GB, with nothing behind it.
  const huge = join(png.subarray(0, 33), u32be(0xffffffff), enc('iTXtXML:com.adobe.xmp\0\0\0\0\0'), enc('x'));
  assert.equal(manifestIn(huge), null);
  for (const b of [new Uint8Array(0), new Uint8Array([0xff, 0xd8]), enc('II*\0'), enc('MM\0*\xff\xff'), enc('RIFF....WEBP')]) assert.equal(manifestIn(b), null);
  assert.ok(performance.now() - start < 5000);
});

test('too large, or with letters XML does not have', () => {
  assert.throws(() => embedManifest(jpg, 'jpg', 'a\0b', 4, 3), /letters/);
  assert.throws(() => embedManifest(jpg, 'jpg', '&'.repeat(MAX_MANIFEST / 2), 4, 3), /too large/);
  assert.equal(manifestIn(embedManifest(png, 'png', 'x'.repeat(MAX_MANIFEST + 1), 4, 3)), null);
  const most = `kind: Edit\n#${'x'.repeat(MAX_MANIFEST - 12)}`, start = performance.now();
  assert.equal(manifestIn(embedManifest(jpg, 'jpg', most, 4, 3)), most);
  assert.ok(performance.now() - start < 8000);
});

test('what the stored manifest says about the photo', async () => {
  const loaded = { bitmap: {}, original: { w: 600, h: 400 }, format: 'jpeg' }, file = new Blob(['a photo']), facts = { iso: 100, aperture: 2.8, camera: 'secret', width: 600 };
  const make = (metaMode, adj = { process: 2, exposure: 5 }, geo = freshGeo()) => manifestFor(file, 'IMG 1.JPG', loaded, facts, { adj: cleanLook({ ...NEUTRAL_LOOK, ...adj }), geo, masks: [], spots: [], code: null }, { format: 'jpeg', quality: 0.9, scale: 1, metaMode, colours: 'photo' }, 'new');
  const bare = (await make('strip')).text, kept = (await make('noloc')).text;
  assert.doesNotMatch(bare, /iso|aperture|secret/); assert.match(kept, /iso: 100/); assert.doesNotMatch(kept, /secret/);
  assert.match(bare, /IMG 1\.JPG/);
  assert.equal(openManifest(manifestIn(embedManifest(jpg, 'jpg', bare, 4, 3)), 'x.jpg').edits(600, 400).adj.exposure, 5);
  await assert.rejects(make('strip', { exposure: 5 }, { ...freshGeo(), rot: 1 }), /^Error: Not exported, because its manifest cannot be stored: .*new processing.* Or turn off "Store the manifest in the photo"\.$/);
});
