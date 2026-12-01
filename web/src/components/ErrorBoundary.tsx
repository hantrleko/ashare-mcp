/** Route-level error boundary. Render errors in any page no longer whiteout
 *  the whole app; a failed lazy-chunk fetch (stale tab after a deploy)
 *  triggers one automatic reload, with a manual fallback after that. */
import { Component, type ReactNode } from "react";

const RELOAD_KEY = "ashare.chunkreload";
const RELOAD_WINDOW_MS = 5 * 60_000;

function isChunkError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /dynamically imported module|Loading chunk|Importing a module script failed|error loading dynamically imported/i.test(msg);
}

/** Clear the reload guard once the app has mounted successfully. */
export function clearChunkReloadFlag() {
  try { sessionStorage.removeItem(RELOAD_KEY); } catch { /* private mode */ }
}

export class ErrorBoundary extends Component<
  { children: ReactNode },
  { err: unknown | null }
> {
  state = { err: null as unknown | null };

  static getDerivedStateFromError(err: unknown) {
    return { err };
  }

  componentDidCatch(err: unknown) {
    if (!isChunkError(err)) return;
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
      if (Date.now() - last > RELOAD_WINDOW_MS) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        location.reload();
      }
    } catch { /* private mode — manual fallback shows */ }
  }

  render() {
    const { err } = this.state;
    if (err == null) return this.props.children;
    const chunk = isChunkError(err);
    const msg = err instanceof Error ? err.message : String(err);
    return (
      <div className="mx-auto max-w-md py-16 text-center" role="alert">
        <h2 className="text-base font-semibold text-foreground">
          {chunk ? "应用已更新" : "页面出错了"}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {chunk
            ? "检测到有新版本发布，刷新页面即可加载。"
            : "渲染过程中出现异常，刷新或返回首页重试。"}
        </p>
        <p className="mt-2 break-all text-xs text-muted-foreground/70">{msg}</p>
        <div className="mt-4 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => location.reload()}
            className="rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/85"
          >
            刷新页面
          </button>
          <a
            href="#/"
            onClick={() => this.setState({ err: null })}
            className="rounded-md border border-border px-4 py-1.5 text-sm text-foreground hover:bg-muted"
          >
            返回首页
          </a>
        </div>
      </div>
    );
  }
}
