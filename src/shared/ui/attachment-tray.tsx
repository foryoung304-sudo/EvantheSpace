"use client";

import {
  Download,
  ExternalLink,
  Eye,
  FileCode,
  FileImage,
  FileText,
  Film,
  Paperclip,
  Trash2,
  Upload,
} from "lucide-react";
import { type ChangeEvent, type DragEvent, useCallback, useEffect, useState } from "react";
import { Modal } from "@/shared/ui/modal";

export interface AttachmentDto {
  id: string;
  itemId: string;
  originalName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
}

const DEFAULT_ACCEPT =
  ".pdf,application/pdf,image/png,image/jpeg,image/webp,image/avif,.md,.txt,.json,.csv,text/plain,text/markdown,application/json,text/csv";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function mediaBadge(mediaType: string): string {
  if (mediaType === "application/pdf") return "PDF";
  if (mediaType.startsWith("image/")) return mediaType.slice(6).toUpperCase();
  if (mediaType.startsWith("video/")) return "VIDEO";
  if (mediaType === "text/markdown") return "MD";
  if (mediaType === "application/json") return "JSON";
  if (mediaType === "text/csv") return "CSV";
  return "TXT";
}

function canInlinePreview(mediaType: string): boolean {
  return (
    mediaType === "application/pdf" ||
    mediaType.startsWith("image/") ||
    mediaType.startsWith("video/")
  );
}

function MediaIcon({ mediaType }: { mediaType: string }) {
  if (mediaType.startsWith("image/")) return <FileImage size={15} aria-hidden="true" />;
  if (mediaType.startsWith("video/")) return <Film size={15} aria-hidden="true" />;
  if (mediaType === "application/json" || mediaType === "text/csv") {
    return <FileCode size={15} aria-hidden="true" />;
  }
  return <FileText size={15} aria-hidden="true" />;
}

export function AttachmentTray({
  itemId,
  title = "私有附件（PDF / 图片 / 文档）",
  emptyHint = "可直接拖拽或选择 PDF、图片、Markdown、JSON、CSV（单文件 ≤ 50 MiB，私有加密目录存储）。",
  accept = DEFAULT_ACCEPT,
  onUnauthorized,
  onNotice,
}: {
  itemId: string;
  title?: string;
  emptyHint?: string;
  accept?: string;
  onUnauthorized: () => void;
  onNotice?: (message: string) => void;
}) {
  const [files, setFiles] = useState<AttachmentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingText, setUploadingText] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [previewFile, setPreviewFile] = useState<AttachmentDto | null>(null);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/files?itemId=${encodeURIComponent(itemId)}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        setFiles([]);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { files?: AttachmentDto[] };
      setFiles(data.files ?? []);
    } finally {
      setLoading(false);
    }
  }, [itemId, onUnauthorized]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  async function uploadBatch(list: FileList | File[]) {
    const arr = Array.from(list);
    if (arr.length === 0 || uploadingText) return;
    let okCount = 0;
    let lastError: string | null = null;
    try {
      for (let i = 0; i < arr.length; i++) {
        const file = arr[i];
        setUploadingText(`校验上传 ${i + 1}/${arr.length}…`);
        const form = new FormData();
        form.set("itemId", itemId);
        form.set("file", file);
        const res = await fetch("/api/files", { method: "POST", body: form });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          lastError = `${file.name}：${data.error || "上传失败"}`;
        } else {
          okCount++;
        }
      }
      await loadFiles();
      if (lastError && okCount > 0) {
        onNotice?.(`已上传 ${okCount} 个附件；部分失败（${lastError}）`);
      } else if (lastError) {
        onNotice?.(lastError);
      } else if (okCount > 0) {
        onNotice?.(okCount === 1 ? "附件已校验并存入私有目录" : `已上传 ${okCount} 个私有附件`);
      }
    } finally {
      setUploadingText(null);
    }
  }

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files;
    if (selected && selected.length > 0) {
      void uploadBatch(selected);
    }
    e.target.value = "";
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void uploadBatch(e.dataTransfer.files);
    }
  }

  async function handleDelete(file: AttachmentDto) {
    const res = await fetch(`/api/files/${encodeURIComponent(file.id)}`, { method: "DELETE" });
    if (res.status === 401) {
      onUnauthorized();
      return;
    }
    if (!res.ok) {
      onNotice?.("移除附件失败");
      return;
    }
    if (previewFile?.id === file.id) setPreviewFile(null);
    await loadFiles();
    onNotice?.(`已删除附件 ${file.originalName}`);
  }

  return (
    <section
      className={`link-picker-box attachment-tray${dragOver ? " drag-over" : ""}`}
      aria-label={title}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <div className="pane-bar">
        <span className="kicker">
          <Paperclip size={12} aria-hidden="true" /> {title}（{files.length}）
        </span>
        <label className="btn" style={{ cursor: "pointer" }}>
          <Upload size={14} aria-hidden="true" />
          {uploadingText ?? "上传 PDF / 附件"}
          <input
            type="file"
            multiple
            accept={accept}
            aria-label={`上传${title}`}
            style={{ display: "none" }}
            disabled={!!uploadingText}
            onChange={handleInputChange}
          />
        </label>
      </div>

      {loading ? (
        <p className="hint mt-2">正在读取私有附件清单…</p>
      ) : files.length === 0 ? (
        <p className="hint mt-2">{emptyHint}</p>
      ) : (
        <ul className="attachment-list">
          {files.map((f) => (
            <li key={f.id} className="attachment-row">
              <span className="attachment-icon">
                <MediaIcon mediaType={f.mediaType} />
              </span>
              <span className="attachment-badge mono">{mediaBadge(f.mediaType)}</span>
              <span className="attachment-name" title={f.originalName}>
                {f.originalName}
              </span>
              <span className="attachment-size mono">{formatBytes(f.byteSize)}</span>
              <div className="attachment-actions">
                {canInlinePreview(f.mediaType) && (
                  <button
                    type="button"
                    className="btn compact-btn"
                    onClick={() => setPreviewFile(f)}
                  >
                    <Eye size={13} aria-hidden="true" />
                    预览
                  </button>
                )}
                <a
                  href={`/api/files/${encodeURIComponent(f.id)}`}
                  download={f.originalName}
                  className="icon-btn"
                  aria-label={`下载 ${f.originalName}`}
                  title="下载原件"
                >
                  <Download size={14} />
                </a>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`删除附件 ${f.originalName}`}
                  title="删除附件"
                  onClick={() => void handleDelete(f)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {previewFile && (
        <Modal
          title={previewFile.originalName}
          close={() => setPreviewFile(null)}
          wide
        >
          <div className="file-preview-bar">
            <span className="mono">
              {mediaBadge(previewFile.mediaType)} · {formatBytes(previewFile.byteSize)}
            </span>
            <div className="file-preview-links">
              <a
                href={`/api/files/${encodeURIComponent(previewFile.id)}?inline=1`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn compact-btn"
              >
                <ExternalLink size={13} aria-hidden="true" />
                新标签页打开
              </a>
              <a
                href={`/api/files/${encodeURIComponent(previewFile.id)}`}
                download={previewFile.originalName}
                className="btn compact-btn"
              >
                <Download size={13} aria-hidden="true" />
                下载原件
              </a>
            </div>
          </div>
          <div className="file-preview-stage">
            {previewFile.mediaType === "application/pdf" ? (
              <iframe
                title={previewFile.originalName}
                src={`/api/files/${encodeURIComponent(previewFile.id)}?inline=1`}
                className="pdf-frame"
              />
            ) : previewFile.mediaType.startsWith("image/") ? (
              <img
                src={`/api/files/${encodeURIComponent(previewFile.id)}?inline=1`}
                alt={previewFile.originalName}
                className="preview-img"
              />
            ) : (
              <video
                src={`/api/files/${encodeURIComponent(previewFile.id)}?inline=1`}
                controls
                playsInline
                className="preview-video"
              >
                <track kind="captions" />
              </video>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
