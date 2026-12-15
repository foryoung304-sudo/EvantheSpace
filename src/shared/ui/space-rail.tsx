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
import { type Space, spaces } from "@/features/home/preview";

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

const plannedIcons = {
  research: FlaskConical,
  projects: FolderClosed,
  journal: Notebook,
} as const;

const spaceVars = {
  tools: "var(--toolbox)",
  learn: "var(--learning)",
  research: "var(--research)",
  projects: "var(--projects)",
  journal: "var(--journal)",
} as const;

export function SpaceRail({
  active,
  dark,
  onToggleDark,
  onOpenSpace,
  onOpenTimeline,
}: {
  active: "home" | "toolbox" | "learning";
  dark: boolean;
  onToggleDark: () => void;
  onOpenSpace: (space: Space) => void;
  onOpenTimeline?: () => void;
}) {
  const planned = spaces.filter((s) => s.key === "research" || s.key === "projects" || s.key === "journal");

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
          style={{ "--c": spaceVars.tools } as React.CSSProperties}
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
          style={{ "--c": spaceVars.learn } as React.CSSProperties}
          aria-current={active === "learning" ? "page" : undefined}
          title="学习"
          aria-label="学习"
        >
          <BookOpen />
          <span>学习</span>
          <i />
        </Link>

        {planned.map((space) => {
          const Icon = plannedIcons[space.key as keyof typeof plannedIcons];
          return (
            <button
              key={space.key}
              type="button"
              style={{ "--c": spaceVars[space.key] } as React.CSSProperties}
              onClick={() => onOpenSpace(space)}
              aria-label={space.name}
              title={space.name}
            >
              <Icon />
              <span>{space.name}</span>
              <i />
            </button>
          );
        })}

        {onOpenTimeline ? (
          <button
            type="button"
            className="timeline-btn"
            aria-label="时间线"
            title="时间线"
            onClick={onOpenTimeline}
          >
            <History />
            <span>时间线</span>
            <i />
          </button>
        ) : (
          <Link
            href="/?open=timeline"
            className="timeline-btn"
            aria-label="时间线"
            title="时间线"
          >
            <History />
            <span>时间线</span>
            <i />
          </Link>
        )}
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
        EVANTHE SPACE · M3
      </div>
    </aside>
  );
}
