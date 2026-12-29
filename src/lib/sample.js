// A photo to try things on (CC0, raw.pixls.us), one of those in the manual.
// Read through an <img> and a canvas: the page is not allowed to fetch, not even its own files.
import url from '../../docs/static/play/hills.webp?url';

export async function samplePhoto() {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext('2d').drawImage(img, 0, 0);
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.95));
  if (!blob) throw new Error('no picture');
  return new File([blob], 'sample.jpg', { type: 'image/jpeg', lastModified: 0 }); // always the same, so it is added once
}
