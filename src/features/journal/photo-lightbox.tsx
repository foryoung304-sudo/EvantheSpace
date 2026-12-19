"use client";

import { Camera, ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { parseJpegExif, type PhotoExifSummary } from "@/features/journal/exif";
import type { JournalPhotoDto } from "@/features/journal/server/types";
import { formatBytes } from "@/shared/ui/attachment-tray";

export interface LightboxItem {
  media: JournalPhotoDto;
  entryId: string;
  entryDate: string;
  entryMood?: string | null;
}

export function PhotoLightbox({
  items,
  index,
  onChangeIndex,
  onClose,
}: {
  items: LightboxItem[];
  index: number;
  onChangeIndex: (next: number) => void;
  onClose: () => void;
}) {
  const current = items[index];
  const [exif, setExif] = useState<PhotoExifSummary | null>(null);
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && items.length > 1) {
        e.preventDefault();
        onChangeIndex((index - 1 + items.length) % items.length);
      } else if (e.key === "ArrowRight" && items.length > 1) {
        e.preventDefault();
        onChangeIndex((index + 1) % items.length);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, items.length, onChangeIndex, onClose]);

  useEffect(() => {
    setExif(null);
    setDimensions(null);
    if (current?.media.mediaType !== "image/jpeg") return;

    let cancelled = false;
    // Fetch only the first 128 KiB via Range request to parse JPEG APP1 EXIF locally.
    void fetch(`/api/journal/files/${encodeURIComponent(current.media.id)}?inline=1`, {
      headers: { Range: "bytes=0-131071" },
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        if (cancelled || !buf) return;
        setExif(parseJpegExif(buf));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [current]);

  if (!current) return null;

  const isVideo = current.media.mediaType.startsWith("video/");
  const mediaUrl = `/api/journal/files/${encodeURIComponent(current.media.id)}?inline=1`;
  const downloadUrl = `/api/journal/files/${encodeURIComponent(current.media.id)}`;

  const exifParts = exif
    ? [exif.camera, exif.lens, exif.focalLength, exif.aperture, exif.shutter, exif.iso].filter(
        (v): v is string => Boolean(v),
      )
    : [];

  return (
    <div
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`媒体灯箱：${current.media.originalName}`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lightbox-top">
        <div className="lightbox-title">
          <span className="mono">{current.entryDate}</span>
          {current.entryMood && <span className="lightbox-mood">{current.entryMood}</span>}
          <span className="excerpt">{current.media.originalName}</span>
          {items.length > 1 && (
            <span className="mono lightbox-counter">
              {index + 1} / {items.length}
            </span>
          )}
        </div>
        <div className="lightbox-top-actions">
          <a
            href={downloadUrl}
            download={current.media.originalName}
            className="lightbox-btn"
            title="下载原件"
          >
            <Download size={15} aria-hidden="true" />
            <span>原件</span>
          </a>
          <button type="button" className="lightbox-btn" aria-label="关闭灯箱" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="lightbox-stage">
        {items.length > 1 && (
          <button
            type="button"
            className="lightbox-nav prev"
            aria-label="上一张"
            onClick={() => onChangeIndex((index - 1 + items.length) % items.length)}
          >
            <ChevronLeft size={24} />
          </button>
        )}

        {isVideo ? (
          <video key={current.media.id} src={mediaUrl} controls autoPlay playsInline className="lightbox-video">
            <track kind="captions" />
          </video>
        ) : (
          <img
            key={current.media.id}
            src={mediaUrl}
            alt={current.media.originalName}
            className="lightbox-img"
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth && el.naturalHeight) {
                setDimensions({ w: el.naturalWidth, h: el.naturalHeight });
              }
            }}
          />
        )}

        {items.length > 1 && (
          <button
            type="button"
            className="lightbox-nav next"
            aria-label="下一张"
            onClick={() => onChangeIndex((index + 1) % items.length)}
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>

      <div className="lightbox-meta">
        <div className="exif-strip">
          {exifParts.length > 0 && (
            <span className="exif-main">
              <Camera size={13} aria-hidden="true" />
              {exifParts.join(" · ")}
            </span>
          )}
          <span className="mono exif-tech">
            {current.media.mediaType.replace(/^(image|video)\//, "").toUpperCase()}
            {dimensions ? ` · ${dimensions.w} × ${dimensions.h}` : ""}
            {` · ${formatBytes(current.media.byteSize)}`}
            {exif?.dateTaken ? ` · 拍摄于 ${exif.dateTaken}` : ""}
          </span>
        </div>
      </div>
    </div>
  );
}
