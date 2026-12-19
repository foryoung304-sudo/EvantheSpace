import { NextResponse } from "next/server";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getPrivateStorageDir } from "@/server/config";
import { getDb } from "@/server/db";
import { MAX_JOURNAL_VIDEO_BYTES, PrivateFileStore } from "@/server/storage/files";

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "仅支持 multipart/form-data 上传" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const journalEntryId = formData.get("journalEntryId");
  const fileEntry = formData.get("file");
  if (typeof journalEntryId !== "string" || !(fileEntry instanceof File)) {
    return NextResponse.json(
      { error: "缺少日记标识或媒体文件" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  if (fileEntry.size > MAX_JOURNAL_VIDEO_BYTES) {
    return NextResponse.json(
      { error: "文件体积超出 200 MiB 限制" },
      { status: 413, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const bytes = Buffer.from(await fileEntry.arrayBuffer());
  const db = await getDb();
  const store = new PrivateFileStore(getPrivateStorageDir());
  const result = await store.stageAndAttachJournalPhoto(db, {
    journalEntryId,
    originalName: fileEntry.name,
    mediaType: fileEntry.type || "application/octet-stream",
    bytes,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      photo: {
        id: result.file.id,
        originalName: result.file.originalName,
        mediaType: result.file.mediaType,
        byteSize: result.file.byteSize,
        sha256: result.file.sha256,
      },
    },
    { status: 201, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
