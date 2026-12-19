import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseJpegExif } from "@/features/journal/exif";
import { createJournalEntry } from "@/features/journal/server/journal-service";
import { createPaper } from "@/features/research/server/research-service";
import { inspectJsonLocal } from "@/features/toolbox/registry";
import { initOwner } from "@/server/auth/service";
import { createDatabaseHandle } from "@/server/db";
import { applyMigrations } from "@/server/db/migrate";
import { PrivateFileStore } from "@/server/storage/files";
import { buildPrivateFileResponse } from "@/server/storage/http-stream";

const SYNTHETIC_PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "ascii");
const SYNTHETIC_MP4 = Buffer.from([
  0x00, 0x00, 0x00, 0x18, // box size 24
  0x66, 0x74, 0x79, 0x70, // "ftyp"
  0x69, 0x73, 0x6f, 0x6d, // "isom"
  0x00, 0x00, 0x02, 0x00, // minor version
  0x69, 0x73, 0x6f, 0x6d, // "isom"
  0x6d, 0x70, 0x34, 0x31, // "mp41"
]);
const SYNTHETIC_WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
const SYNTHETIC_AVIF = Buffer.from([
  0x00, 0x00, 0x00, 0x14,
  0x66, 0x74, 0x79, 0x70, // "ftyp"
  0x61, 0x76, 0x69, 0x66, // "avif"
  0x00, 0x00, 0x00, 0x00,
  0x6d, 0x69, 0x66, 0x31, // "mif1"
]);

/** Builds a minimal valid little-endian JPEG with APP1 Exif Make/Model/FNumber/ISO/Focal/Shutter tags. */
function makeSyntheticExifJpeg(): ArrayBuffer {
  const tiff = Buffer.alloc(256, 0);
  // TIFF header: "II", 42, IFD0 offset = 8
  tiff.write("II", 0, "ascii");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);

  // IFD0 at offset 8: 3 entries (Make, Model, ExifIFDPtr)
  tiff.writeUInt16LE(3, 8);
  const makeOff = 120;
  const modelOff = 136;
  const exifIfdOff = 52;
  tiff.write("SONY\0", makeOff, "ascii");
  tiff.write("ILCE-7M4\0", modelOff, "ascii");

  // Entry 0: Make (0x010f) ASCII len 5
  tiff.writeUInt16LE(0x010f, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(5, 14);
  tiff.writeUInt32LE(makeOff, 18);

  // Entry 1: Model (0x0110) ASCII len 9
  tiff.writeUInt16LE(0x0110, 22);
  tiff.writeUInt16LE(2, 24);
  tiff.writeUInt32LE(9, 26);
  tiff.writeUInt32LE(modelOff, 30);

  // Entry 2: ExifIFDPtr (0x8769) LONG
  tiff.writeUInt16LE(0x8769, 34);
  tiff.writeUInt16LE(4, 36);
  tiff.writeUInt32LE(1, 38);
  tiff.writeUInt32LE(exifIfdOff, 42);

  // ExifIFD at offset 52: 4 entries (ExposureTime, FNumber, ISO, FocalLength)
  tiff.writeUInt16LE(4, exifIfdOff);
  const expOff = 160;
  const fnOff = 168;
  const flOff = 176;
  // ExposureTime = 1/500s
  tiff.writeUInt32LE(1, expOff);
  tiff.writeUInt32LE(500, expOff + 4);
  // FNumber = 14/10 (f/1.4)
  tiff.writeUInt32LE(14, fnOff);
  tiff.writeUInt32LE(10, fnOff + 4);
  // FocalLength = 35/1 (35mm)
  tiff.writeUInt32LE(35, flOff);
  tiff.writeUInt32LE(1, flOff + 4);

  const e0 = exifIfdOff + 2;
  tiff.writeUInt16LE(0x829a, e0);
  tiff.writeUInt16LE(5, e0 + 2);
  tiff.writeUInt32LE(1, e0 + 4);
  tiff.writeUInt32LE(expOff, e0 + 8);

  const e1 = e0 + 12;
  tiff.writeUInt16LE(0x829d, e1);
  tiff.writeUInt16LE(5, e1 + 2);
  tiff.writeUInt32LE(1, e1 + 4);
  tiff.writeUInt32LE(fnOff, e1 + 8);

  const e2 = e1 + 12;
  tiff.writeUInt16LE(0x8827, e2);
  tiff.writeUInt16LE(3, e2 + 2);
  tiff.writeUInt32LE(1, e2 + 4);
  tiff.writeUInt16LE(100, e2 + 8);

  const e3 = e2 + 12;
  tiff.writeUInt16LE(0x920a, e3);
  tiff.writeUInt16LE(5, e3 + 2);
  tiff.writeUInt32LE(1, e3 + 4);
  tiff.writeUInt32LE(flOff, e3 + 8);

  const exifHeader = Buffer.from("Exif\0\0", "ascii");
  const app1Payload = Buffer.concat([exifHeader, tiff]);
  const app1Len = Buffer.alloc(2);
  app1Len.writeUInt16BE(app1Payload.length + 2, 0);
  const full = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
    app1Len,
    app1Payload,
    Buffer.from([0xff, 0xd9]),
  ]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

describe("PDF attachments, Journal photography/video Range streaming, and local EXIF parsing", () => {
  it("attaches verified PDFs to Research papers, rejects spoofed PDFs, and serves inline PDF + Range streams", async () => {
    const handle = await createDatabaseHandle("pglite://memory");
    await applyMigrations(handle);
    await initOwner(handle.db, "media-test-passphrase", "Asia/Shanghai");
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "evanthe-media-test-"));

    try {
      const store = new PrivateFileStore(path.join(tmpDir, "files"));
      const paperRes = await createPaper(handle.db, { title: "Attention Is All You Need" });
      expect(paperRes.ok).toBe(true);
      if (!paperRes.ok) return;

      // Reject spoofed PDF
      const badPdf = await store.stageAndAttach(handle.db, {
        itemId: paperRes.paper.id,
        originalName: "fake.pdf",
        mediaType: "application/pdf",
        bytes: Buffer.from("<html>not pdf</html>"),
      });
      expect(badPdf.ok).toBe(false);
      if (!badPdf.ok) expect(badPdf.status).toBe(415);

      // Upload valid PDF with fallback octet-stream mime
      const pdfRes = await store.stageAndAttach(handle.db, {
        itemId: paperRes.paper.id,
        originalName: "attention.pdf",
        mediaType: "application/octet-stream",
        bytes: SYNTHETIC_PDF,
      });
      expect(pdfRes.ok).toBe(true);
      if (!pdfRes.ok) return;
      expect(pdfRes.file.mediaType).toBe("application/pdf");

      const listRes = await store.listReadyFilesForItem(handle.db, paperRes.paper.id);
      expect(listRes.ok).toBe(true);
      if (listRes.ok) {
        expect(listRes.files).toHaveLength(1);
        expect(listRes.files[0].originalName).toBe("attention.pdf");
      }

      // Inline PDF preview header
      const located = await store.locateReadyFile(handle.db, pdfRes.file.id);
      expect(located).not.toBeNull();
      if (!located) return;
      const inlineResp = buildPrivateFileResponse(
        new Request("http://127.0.0.1/api/files/x?inline=1"),
        located.file,
        located.filePath,
        "GET",
      );
      expect(inlineResp.status).toBe(200);
      expect(inlineResp.headers.get("content-disposition")).toContain("inline;");
      expect(inlineResp.headers.get("accept-ranges")).toBe("bytes");
    } finally {
      await handle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("supports AVIF, MP4, WebM in Journal with strict isolation and HTTP 206 Range streaming", async () => {
    const handle = await createDatabaseHandle("pglite://memory");
    await applyMigrations(handle);
    await initOwner(handle.db, "journal-video-passphrase", "Asia/Shanghai");
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "evanthe-jvid-test-"));

    try {
      const store = new PrivateFileStore(path.join(tmpDir, "files"));
      const diaryRes = await createJournalEntry(
        handle.db,
        { kind: "diary", localDate: "2026-12-19", body: "傍晚海边拍的一段 4K 延时和照片" },
        { timeZone: "Asia/Shanghai" },
      );
      expect(diaryRes.ok).toBe(true);
      if (!diaryRes.ok) return;

      // Reject PDF in Journal (still photography/video only)
      const pdfBlocked = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: "paper.pdf",
        mediaType: "application/pdf",
        bytes: SYNTHETIC_PDF,
      });
      expect(pdfBlocked.ok).toBe(false);
      if (!pdfBlocked.ok) expect(pdfBlocked.status).toBe(415);

      // Reject PDF even when misnamed as .png in Journal
      const pdfAsPng = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: "disguised.png",
        mediaType: "image/png",
        bytes: SYNTHETIC_PDF,
      });
      expect(pdfAsPng.ok).toBe(false);
      if (!pdfAsPng.ok) expect(pdfAsPng.status).toBe(415);

      // Accept real JPEG/WebP bytes misnamed as .png (common from wallpaper sites / WeChat),
      // storing them with their true sniffed Content-Type.
      const misnamedJpeg = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: "sunset-wallpaper.png",
        mediaType: "image/png",
        bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
      });
      expect(misnamedJpeg.ok).toBe(true);
      if (misnamedJpeg.ok) expect(misnamedJpeg.file.mediaType).toBe("image/jpeg");

      // Accept AVIF, MP4, WebM
      const avifRes = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: "sunset.avif",
        mediaType: "image/avif",
        bytes: SYNTHETIC_AVIF,
      });
      expect(avifRes.ok).toBe(true);

      const webmRes = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: "clip.webm",
        mediaType: "video/webm",
        bytes: SYNTHETIC_WEBM,
      });
      expect(webmRes.ok).toBe(true);

      const mp4Res = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: "sunset.mp4",
        mediaType: "video/mp4",
        bytes: SYNTHETIC_MP4,
      });
      expect(mp4Res.ok).toBe(true);
      if (!mp4Res.ok) return;

      // Strict isolation from generic /api/files
      expect(await store.locateReadyFile(handle.db, mp4Res.file.id)).toBeNull();

      // Range 206 partial content & invalid range 416 & HEAD
      const located = await store.locateReadyJournalFile(handle.db, mp4Res.file.id);
      expect(located).not.toBeNull();
      if (!located) return;

      const rangeResp = buildPrivateFileResponse(
        new Request("http://127.0.0.1/api/journal/files/x?inline=1", {
          headers: { Range: "bytes=4-11" },
        }),
        located.file,
        located.filePath,
        "GET",
      );
      expect(rangeResp.status).toBe(206);
      expect(rangeResp.headers.get("content-range")).toBe(`bytes 4-11/${SYNTHETIC_MP4.length}`);
      expect(rangeResp.headers.get("content-length")).toBe("8");
      const sliceBuf = Buffer.from(await rangeResp.arrayBuffer());
      expect(sliceBuf.toString("ascii")).toBe("ftypisom");

      const headResp = buildPrivateFileResponse(
        new Request("http://127.0.0.1/api/journal/files/x?inline=1"),
        located.file,
        located.filePath,
        "HEAD",
      );
      expect(headResp.status).toBe(200);
      expect(headResp.headers.get("accept-ranges")).toBe("bytes");

      const badRangeResp = buildPrivateFileResponse(
        new Request("http://127.0.0.1/api/journal/files/x?inline=1", {
          headers: { Range: "bytes=9999-10000" },
        }),
        located.file,
        located.filePath,
        "GET",
      );
      expect(badRangeResp.status).toBe(416);
    } finally {
      await handle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("parses JPEG EXIF camera/aperture/shutter/ISO/focal metadata locally", () => {
    const exif = parseJpegExif(makeSyntheticExifJpeg());
    expect(exif).not.toBeNull();
    expect(exif?.camera).toBe("SONY ILCE-7M4");
    expect(exif?.aperture).toBe("f/1.4");
    expect(exif?.shutter).toBe("1/500s");
    expect(exif?.iso).toBe("ISO 100");
    expect(exif?.focalLength).toBe("35mm");
  });

  it("reports JSON syntax errors in Chinese with exact line/column and pointer snippet", () => {
    const bad = inspectJsonLocal('{\n  "a": 1,\n}');
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.line).toBe(3);
      expect(bad.error).toContain("第 3 行");
      expect(bad.snippet).toContain("^");
    }
  });
});
