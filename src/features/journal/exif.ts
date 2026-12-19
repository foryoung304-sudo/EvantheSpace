export interface PhotoExifSummary {
  camera: string | null;
  lens: string | null;
  focalLength: string | null;
  aperture: string | null;
  shutter: string | null;
  iso: string | null;
  dateTaken: string | null;
}

function readAscii(view: DataView, offset: number, length: number): string {
  const end = Math.min(offset + length, view.byteLength);
  let out = "";
  for (let i = offset; i < end; i++) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    if (ch >= 32 && ch <= 126) out += String.fromCharCode(ch);
  }
  return out.trim();
}

function readRational(view: DataView, offset: number, littleEndian: boolean): number | null {
  if (offset + 8 > view.byteLength) return null;
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  if (den === 0) return null;
  return num / den;
}

function formatShutter(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds >= 1) {
    return `${Number(seconds.toFixed(1))}s`;
  }
  const denom = Math.round(1 / seconds);
  return denom > 0 ? `1/${denom}s` : `${seconds.toFixed(3)}s`;
}

function readIfdString(
  view: DataView,
  tiffStart: number,
  entryOffset: number,
  count: number,
  littleEndian: boolean,
): string {
  if (count <= 0) return "";
  if (count <= 4) {
    return readAscii(view, entryOffset + 8, count);
  }
  const valueOffset = view.getUint32(entryOffset + 8, littleEndian);
  if (tiffStart + valueOffset >= view.byteLength) return "";
  return readAscii(view, tiffStart + valueOffset, count);
}

/**
 * Pure-local, zero-dependency JPEG EXIF (APP1) parser for photography metadata.
 * Reads camera model, lens, focal length, aperture, shutter speed, ISO, and capture timestamp.
 */
export function parseJpegExif(buffer: ArrayBuffer): PhotoExifSummary | null {
  const view = new DataView(buffer);
  if (view.byteLength < 12) return null;
  if (view.getUint16(0, false) !== 0xffd8) return null; // Not JPEG

  let offset = 2;
  let tiffStart = -1;

  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;
    if (marker === 0xffda || marker === 0xffd9) break; // SOS / EOI
    if ((marker & 0xff00) !== 0xff00) break;

    const segLen = view.getUint16(offset, false);
    if (segLen < 2 || offset + segLen > view.byteLength) break;

    if (marker === 0xffe1 && segLen >= 14) {
      const header = readAscii(view, offset + 2, 6);
      if (header === "Exif") {
        tiffStart = offset + 8;
        break;
      }
    }
    offset += segLen;
  }

  if (tiffStart < 0 || tiffStart + 8 > view.byteLength) return null;

  const endianMark = view.getUint16(tiffStart, false);
  const littleEndian = endianMark === 0x4949;
  if (!littleEndian && endianMark !== 0x4d4d) return null;
  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return null;

  const ifd0Rel = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Start = tiffStart + ifd0Rel;
  if (ifd0Start + 2 > view.byteLength) return null;

  let make = "";
  let model = "";
  let exifIfdRel = 0;

  const ifd0Count = view.getUint16(ifd0Start, littleEndian);
  for (let i = 0; i < ifd0Count; i++) {
    const entry = ifd0Start + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, littleEndian);
    const type = view.getUint16(entry + 2, littleEndian);
    const count = view.getUint32(entry + 4, littleEndian);

    if (tag === 0x010f && type === 2) {
      make = readIfdString(view, tiffStart, entry, count, littleEndian);
    } else if (tag === 0x0110 && type === 2) {
      model = readIfdString(view, tiffStart, entry, count, littleEndian);
    } else if (tag === 0x8769 && (type === 4 || type === 3)) {
      exifIfdRel = view.getUint32(entry + 8, littleEndian);
    }
  }

  let lens = "";
  let focal: number | null = null;
  let focal35: number | null = null;
  let fNumber: number | null = null;
  let exposureTime: number | null = null;
  let iso: number | null = null;
  let dateTaken = "";

  if (exifIfdRel > 0 && tiffStart + exifIfdRel + 2 <= view.byteLength) {
    const exifStart = tiffStart + exifIfdRel;
    const exifCount = view.getUint16(exifStart, littleEndian);
    for (let i = 0; i < exifCount; i++) {
      const entry = exifStart + 2 + i * 12;
      if (entry + 12 > view.byteLength) break;
      const tag = view.getUint16(entry, littleEndian);
      const type = view.getUint16(entry + 2, littleEndian);
      const count = view.getUint32(entry + 4, littleEndian);

      if (tag === 0x829a && type === 5) {
        const valOff = view.getUint32(entry + 8, littleEndian);
        exposureTime = readRational(view, tiffStart + valOff, littleEndian);
      } else if (tag === 0x829d && type === 5) {
        const valOff = view.getUint32(entry + 8, littleEndian);
        fNumber = readRational(view, tiffStart + valOff, littleEndian);
      } else if (tag === 0x8827 && type === 3) {
        iso = view.getUint16(entry + 8, littleEndian);
      } else if (tag === 0x9003 && type === 2) {
        dateTaken = readIfdString(view, tiffStart, entry, count, littleEndian);
      } else if (tag === 0x920a && type === 5) {
        const valOff = view.getUint32(entry + 8, littleEndian);
        focal = readRational(view, tiffStart + valOff, littleEndian);
      } else if (tag === 0xa405 && type === 3) {
        focal35 = view.getUint16(entry + 8, littleEndian);
      } else if (tag === 0xa434 && type === 2) {
        lens = readIfdString(view, tiffStart, entry, count, littleEndian);
      }
    }
  }

  let camera = "";
  if (make && model) {
    camera = model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
  } else {
    camera = model || make;
  }

  const summary: PhotoExifSummary = {
    camera: camera || null,
    lens: lens || null,
    focalLength:
      focal !== null && focal > 0
        ? `${Number(focal.toFixed(1))}mm${focal35 && Math.round(focal35) !== Math.round(focal) ? ` (${focal35}mm eq)` : ""}`
        : focal35
          ? `${focal35}mm`
          : null,
    aperture: fNumber !== null && fNumber > 0 ? `f/${Number(fNumber.toFixed(1))}` : null,
    shutter: exposureTime !== null && exposureTime > 0 ? formatShutter(exposureTime) : null,
    iso: iso !== null && iso > 0 ? `ISO ${iso}` : null,
    dateTaken: dateTaken ? dateTaken.replace(/^(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3") : null,
  };

  if (
    !summary.camera &&
    !summary.lens &&
    !summary.focalLength &&
    !summary.aperture &&
    !summary.shutter &&
    !summary.iso &&
    !summary.dateTaken
  ) {
    return null;
  }
  return summary;
}
