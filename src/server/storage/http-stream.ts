import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/auth/guard";
import { INLINE_PREVIEW_TYPES, type StoredFileRecord, sha256Hex } from "./files";

const FULL_CHECKSUM_VERIFY_MAX_BYTES = 25 * 1024 * 1024; // 25 MiB

interface ByteRange {
  start: number;
  end: number;
}

function parseSingleByteRange(header: string, totalSize: number): ByteRange | "invalid" {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return "invalid";
  if (totalSize <= 0) return "invalid";

  if (!rawStart) {
    // Suffix range: bytes=-500
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return "invalid";
    const start = Math.max(0, totalSize - suffix);
    return { start, end: totalSize - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd ? Math.min(Number(rawEnd), totalSize - 1) : totalSize - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return "invalid";
  }
  return { start, end };
}

function nodeStreamToWebStream(stream: fs.ReadStream): ReadableStream<Uint8Array> {
  return Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>;
}

/**
 * Serves an authenticated private file with optional inline preview, HEAD support,
 * and RFC 9110 HTTP 206 Partial Content byte-range streaming for smooth video playback.
 */
export function buildPrivateFileResponse(
  request: Request,
  file: StoredFileRecord,
  filePath: string,
  method: "GET" | "HEAD",
): NextResponse {
  const url = new URL(request.url);
  const wantInline =
    url.searchParams.get("inline") === "1" && INLINE_PREVIEW_TYPES.has(file.mediaType);
  const encodedName = encodeURIComponent(file.originalName);
  const disposition = wantInline
    ? `inline; filename*=UTF-8''${encodedName}`
    : `attachment; filename*=UTF-8''${encodedName}`;

  const rangeHeader = request.headers.get("range");
  const baseHeaders: Record<string, string> = {
    ...PRIVATE_NO_STORE_HEADERS,
    "Content-Type": file.mediaType,
    "Content-Disposition": disposition,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  };

  if (rangeHeader) {
    const parsed = parseSingleByteRange(rangeHeader, file.byteSize);
    if (parsed === "invalid") {
      return new NextResponse(null, {
        status: 416,
        headers: {
          ...PRIVATE_NO_STORE_HEADERS,
          "Content-Range": `bytes */${file.byteSize}`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const chunkLen = parsed.end - parsed.start + 1;
    const headers = {
      ...baseHeaders,
      "Content-Range": `bytes ${parsed.start}-${parsed.end}/${file.byteSize}`,
      "Content-Length": String(chunkLen),
    };
    if (method === "HEAD") {
      return new NextResponse(null, { status: 206, headers });
    }
    const readStream = fs.createReadStream(filePath, { start: parsed.start, end: parsed.end });
    return new NextResponse(nodeStreamToWebStream(readStream), { status: 206, headers });
  }

  // Non-range request
  const headers = {
    ...baseHeaders,
    "Content-Length": String(file.byteSize),
  };

  if (method === "HEAD") {
    return new NextResponse(null, { status: 200, headers });
  }

  // Full SHA-256 verification before returning full small/medium files
  if (file.byteSize <= FULL_CHECKSUM_VERIFY_MAX_BYTES) {
    const bytes = fs.readFileSync(filePath);
    if (bytes.length !== file.byteSize || sha256Hex(bytes) !== file.sha256) {
      return NextResponse.json(
        { error: "文件完整性校验失败" },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
    return new NextResponse(new Uint8Array(bytes), { status: 200, headers });
  }

  // Stream large files directly from disk without buffering entire payload in memory
  const readStream = fs.createReadStream(filePath);
  return new NextResponse(nodeStreamToWebStream(readStream), { status: 200, headers });
}
