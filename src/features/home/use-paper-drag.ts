import { useEffect, useRef, useState, type PointerEvent } from "react";

export type Paper = { id?: number; text: string };
type Tracking = { pointer: number; x: number; y: number; paper: Paper; active: boolean };

// Both the task handle and the note pin can be picked up. Only the handle
// owns the pointer, leaving the rest of the page available for touch scrolling.
export function usePaperDrag(drop: (paper: Paper, day: string) => void) {
  const [active, setActive] = useState<Paper | null>(null);
  const [target, setTarget] = useState("");
  const ghost = useRef<HTMLDivElement>(null);
  const gesture = useRef<Tracking | null>(null);
  const moved = useRef(false);

  function clear() {
    gesture.current = null;
    setTarget("");
    setActive(null);
  }

  useEffect(() => {
    function cancel(e: KeyboardEvent) {
      if (e.key === "Escape") clear();
    }
    window.addEventListener("keydown", cancel);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("blur", clear);
    };
  }, []);

  function hit(e: PointerEvent) {
    return (
      document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-date]")?.dataset
        .date ?? ""
    );
  }

  function handle(paper: Paper, click: () => void) {
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || e.button !== 0) return;
        moved.current = false;
        if (!paper.text.trim()) return;
        gesture.current = {
          pointer: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          paper,
          active: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        const g = gesture.current;
        if (!g || e.pointerId !== g.pointer) return;
        if (!g.active) {
          if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 7) return;
          g.active = moved.current = true;
          setActive(g.paper);
        }
        if (ghost.current) {
          const width = Math.min(230, window.innerWidth * 0.65);
          const x = Math.max(10, Math.min(e.clientX - 28, window.innerWidth - width - 12));
          const y = e.clientY > 82 ? e.clientY - 76 : e.clientY + 30;
          ghost.current.style.transform = `translate3d(${x}px,${y}px,0) rotate(-3deg)`;
        }
        setTarget(hit(e));
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        const g = gesture.current;
        if (!g || g.pointer !== e.pointerId) return;
        const date = hit(e);
        if (g.active && date) drop(g.paper, date);
        clear();
      },
      onPointerCancel: clear,
      onLostPointerCapture: clear,
      onClick(e: { detail: number }) {
        if (!moved.current || !e.detail) click();
        moved.current = false;
      },
    };
  }
  return { handle, active, target, ghost };
}
export type DragHandle = ReturnType<typeof usePaperDrag>["handle"];
