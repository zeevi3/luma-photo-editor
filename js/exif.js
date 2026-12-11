// Carries the original photo's EXIF block (date taken, GPS, camera) into the
// edited JPEG, so the gallery keeps it in the right place on the timeline.
// Orientation is reset (the pixels are already upright), the pixel size is
// updated, and the embedded preview of the unedited photo is dropped.

export async function readExif(file) {
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  if (head[0] !== 0xff || head[1] !== 0xd8) return null; // not a JPEG
  let i = 2;
  while (i + 4 < head.length) {
    if (head[i] !== 0xff) return null;
    const marker = head[i + 1];
    const len = (head[i + 2] << 8) | head[i + 3];
    if (marker === 0xda || marker === 0xd9) return null;
    if (marker === 0xe1 && String.fromCharCode(...head.slice(i + 4, i + 10)) === 'Exif\0\0') {
      if (i + 2 + len > head.length) return null;
      return head.slice(i + 4 + 6, i + 2 + len); // the TIFF block
    }
    i += 2 + len;
  }
  return null;
}

function patchTiff(src, width, height) {
  const t = new Uint8Array(src);
  const dv = new DataView(t.buffer);
  const le = t[0] === 0x49;
  const u16 = (o) => dv.getUint16(o, le);
  const u32 = (o) => dv.getUint32(o, le);
  const ifd0 = u32(4);
  const n = u16(ifd0);
  let exifIfd = 0;
  for (let k = 0; k < n; k++) {
    const e = ifd0 + 2 + k * 12;
    const tag = u16(e);
    if (tag === 0x0112) dv.setUint16(e + 8, 1, le); // Orientation = normal
    if (tag === 0x8769) exifIfd = u32(e + 8);
  }
  dv.setUint32(ifd0 + 2 + n * 12, 0, le); // drop IFD1 (old thumbnail)
  if (exifIfd && exifIfd + 2 < t.length) {
    const m = u16(exifIfd);
    for (let k = 0; k < m; k++) {
      const e = exifIfd + 2 + k * 12;
      const tag = u16(e);
      const type = u16(e + 2);
      const val = tag === 0xa002 ? width : tag === 0xa003 ? height : null;
      if (val === null) continue;
      if (type === 3) dv.setUint16(e + 8, Math.min(val, 65535), le);
      else if (type === 4) dv.setUint32(e + 8, val, le);
    }
  }
  return t;
}

export async function withExif(jpegBlob, tiff, width, height) {
  if (!tiff) return jpegBlob;
  try {
    const out = new Uint8Array(await jpegBlob.arrayBuffer());
    const body = patchTiff(tiff, width, height);
    const segLen = 2 + 6 + body.length;
    if (segLen > 0xffff) return jpegBlob;
    // skip the encoder's JFIF APP0 so EXIF sits right after SOI
    let rest = 2;
    if (out[2] === 0xff && out[3] === 0xe0) rest = 4 + ((out[4] << 8) | out[5]);
    const app1 = new Uint8Array(2 + segLen);
    app1.set([0xff, 0xe1, segLen >> 8, segLen & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]);
    app1.set(body, 10);
    return new Blob([out.subarray(0, 2), app1, out.subarray(rest)], { type: 'image/jpeg' });
  } catch (e) {
    console.warn('exif', e);
    return jpegBlob;
  }
}
