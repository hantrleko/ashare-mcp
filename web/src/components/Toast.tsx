import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

interface Toast { id: number; kind: "ok" | "err"; text: string }
const ToastCtx = createContext<(kind: "ok" | "err", text: string) => void>(() => {});

export function useToast() {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((kind: "ok" | "err", text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite"
           className="fixed bottom-16 right-3 z-50 max-w-[calc(100vw-1.5rem)] space-y-2 sm:bottom-4 sm:right-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === "err" ? "alert" : "status"}
            className={`rounded border bg-popover px-4 py-2 text-sm shadow-lg ${
              t.kind === "ok"
                ? "border-success-line text-success"
                : "border-danger-line text-danger"
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
