import { X } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";

export function Modal({
  title,
  close,
  children,
  dirty = false,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  dirty?: boolean;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("input:not([type='date']), textarea")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "modal-wide" : undefined}
      aria-labelledby="modal-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onPointerDown={(event) => {
        // An accidental backdrop press must not take focus from an unfinished input.
        if (dirty && event.target === ref.current) event.preventDefault();
      }}
      onPointerUp={(event) => {
        if (!dirty && event.target === ref.current) close();
      }}
    >
      <div className="modal-content">
        <div className="modal-head">
          <h2 id="modal-title">{title}</h2>
          <button type="button" className="icon-btn" aria-label="关闭" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
