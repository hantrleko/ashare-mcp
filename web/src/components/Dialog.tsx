/** Accessible modal dialog: role/aria-modal, labelled-by title, Esc and
 *  backdrop close, focus trap, focus restore, background scroll lock. */
import { useEffect, useId, useRef, type ReactNode } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), ' +
  'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({ open, onClose, title, children, className = "",
                         align = "center" }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  className?: string;
  align?: "center" | "top";
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const box = boxRef.current;

    // initial focus: an [autofocus] element if present, else the first
    // focusable control, else the dialog itself
    const auto = box?.querySelector<HTMLElement>("[autofocus]");
    const first = box?.querySelector<HTMLElement>(FOCUSABLE);
    (auto ?? first ?? box)?.focus();

    // background scroll lock
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !box) return;
      // focus trap: keep Tab/Shift-Tab inside the dialog
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !box.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !box.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center bg-black/60 p-4 ${
        align === "top" ? "items-start pt-[10vh]" : "items-center"}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`w-full rounded-xl border border-border bg-card p-5 text-card-foreground shadow-2xl outline-none ${className}`}
      >
        <h3 id={titleId} className="mb-3 text-sm font-semibold text-foreground">
          {title}
        </h3>
        {children}
      </div>
    </div>
  );
}
