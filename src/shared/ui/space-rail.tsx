"use client";

import {
  BookOpen,
  FlaskConical,
  FolderClosed,
  History,
  House,
  Moon,
  Notebook,
  Sun,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Space } from "@/features/home/preview";
import { SharedTimelineModal } from "@/shared/ui/timeline-modal";

export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" width={size} height={size} fill="none">
      <ellipse
        cx="16"
        cy="16"
        rx="13.2"
        ry="5.8"
        transform="rotate(-26 16 16)"
        stroke="var(--home)"
        strokeWidth="1.45"
      />
      <path
        d="M16 5.2L17.5 14.5L26.8 16L17.5 17.5L16 26.8L14.5 17.5L5.2 16L14.5 14.5Z"
        fill="var(--ink)"
      />
      <circle cx="24.8" cy="9.6" r="1.9" fill="var(--home)" />
    </svg>
  );
}

export function SpaceRail({
  active,
  dark,
  onToggleDark,
  onOpenTimeline,
  timeZone,
}: {
  active: "home" | "toolbox" | "learning" | "research" | "projects" | "journal";
  dark: boolean;
  onToggleDark: () => void;
  onOpenSpace?: (space: Space) => void;
  onOpenTimeline?: () => void;
  timeZone?: string;
}) {
  const [timelineOpen, setTimelineOpen] = useState(false);

  return (
    <aside className="rail">
      <Link href="/" aria-label="Evanthe Space" className="mark" title="Evanthe Space">
        <BrandMark size={28} />
      </Link>

      <nav aria-label="空间导航">
        <Link
          href="/"
          aria-current={active === "home" ? "page" : undefined}
          title="首页"
          aria-label="首页"
        >
          <House />
          <span>首页</span>
          <i />
        </Link>

        <Link
          href="/toolbox"
          style={{ "--c": "var(--toolbox)" } as React.CSSProperties}
          aria-current={active === "toolbox" ? "page" : undefined}
          title="工具箱"
          aria-label="工具箱"
        >
          <Wrench />
          <span>工具箱</span>
          <i />
        </Link>

        <Link
          href="/learning"
          style={{ "--c": "var(--learning)" } as React.CSSProperties}
          aria-current={active === "learning" ? "page" : undefined}
          title="学习"
          aria-label="学习"
        >
          <BookOpen />
          <span>学习</span>
          <i />
        </Link>

        <Link
          href="/research"
          style={{ "--c": "var(--research)" } as React.CSSProperties}
          aria-current={active === "research" ? "page" : undefined}
          title="科研"
          aria-label="科研"
        >
          <FlaskConical />
          <span>科研</span>
          <i />
        </Link>

        <Link
          href="/projects"
          style={{ "--c": "var(--projects)" } as React.CSSProperties}
          aria-current={active === "projects" ? "page" : undefined}
          title="项目"
          aria-label="项目"
        >
          <FolderClosed />
          <span>项目</span>
          <i />
        </Link>

        <Link
          href="/journal"
          prefetch={false}
          style={{ "--c": "var(--journal)" } as React.CSSProperties}
          aria-current={active === "journal" ? "page" : undefined}
          aria-label="日记"
          title="日记"
        >
          <Notebook />
          <span>日记</span>
          <i />
        </Link>

        <button
          type="button"
          className="timeline-btn"
          aria-label="时间线"
          title="时间线"
          onClick={() => {
            if (onOpenTimeline) onOpenTimeline();
            else setTimelineOpen(true);
          }}
        >
          <History />
          <span>时间线</span>
          <i />
        </button>
      </nav>

      <button
        type="button"
        className="theme-btn"
        aria-label={dark ? "切换浅色" : "切换深色"}
        title={dark ? "切换浅色" : "切换深色"}
        onClick={onToggleDark}
      >
        {dark ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <div className="ver" aria-hidden="true">
        EVANTHE SPACE · 2026
      </div>
      {timelineOpen && !onOpenTimeline && (
        <SharedTimelineModal close={() => setTimelineOpen(false)} timeZone={timeZone} />
      )}
    </aside>
  );
}
