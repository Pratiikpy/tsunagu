/**
 * A .ico file holding one PNG image. ICO has carried PNG entries since Windows Vista and every
 * current browser reads them: a 6-byte header, one 16-byte directory entry, then the PNG.
 */
export function icoFromPng(png: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(6 + 16 + png.length);
  const v = new DataView(out.buffer);
  v.setUint16(0, 0, true); // reserved
  v.setUint16(2, 1, true); // type: icon
  v.setUint16(4, 1, true); // one image
  v.setUint8(6, size >= 256 ? 0 : size); // width (0 means 256)
  v.setUint8(7, size >= 256 ? 0 : size); // height
  v.setUint8(8, 0); // no palette
  v.setUint8(9, 0); // reserved
  v.setUint16(10, 1, true); // colour planes
  v.setUint16(12, 32, true); // bits per pixel
  v.setUint32(14, png.length, true); // image size
  v.setUint32(18, 22, true); // image offset
  out.set(png, 22);
  return out;
}
