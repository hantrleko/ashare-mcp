/** API Key entry — paste a key (localStorage `ashare.key`), shows the role
 *  reported by /api/auth/me. `variant="icon"` is the header button;
 *  `variant="row"` is a full-width menu row for the mobile more-menu. */
import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { api, getApiKey, setApiKey, type AuthMe } from "../api";
import { useToast } from "./Toast";
import { Dialog } from "./Dialog";

function useMe(open: boolean) {
  const [me, setMe] = useState<AuthMe | null>(null);
  useEffect(() => {
    api.authMe().then(setMe).catch(() => setMe(null));
  }, []);
  useEffect(() => {
    if (open) api.authMe().then(setMe).catch(() => setMe(null));
  }, [open]);
  return { me, refresh: () => api.authMe().then(setMe).catch(() => setMe(null)) };
}

function roleText(me: AuthMe | null): string {
  return !me?.public ? "本地" :
    me.role === "admin" ? "管理员" :
    me.role === "agent" ? `Agent:${me.account}` : "匿名";
}

export function KeyButton({ variant = "icon" }: { variant?: "icon" | "row" }) {
  const [open, setOpen] = useState(false);
  const { me, refresh } = useMe(open);
  const [draft, setDraft] = useState(getApiKey());
  const toast = useToast();

  const roleLabel = roleText(me);
  const anonymous = !!me?.public && me.role === "anonymous";

  return (
    <>
      {variant === "row" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <KeyRound className={`size-4 ${anonymous ? "text-up" : ""}`} />
          API Key
          <span className={`ml-auto text-xs ${anonymous ? "text-up" : "text-muted-foreground/70"}`}>
            {roleLabel}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border transition-colors hover:bg-muted ${
            anonymous
              ? "border-up/60 text-up" : "border-border text-muted-foreground hover:text-foreground"}`}
          title={`API Key — ${roleLabel}`}
          aria-label={`API Key — ${roleLabel}`}
        >
          <KeyRound className="size-4" />
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="API Key"
              className="max-w-sm">
        <div className="mb-3 text-xs text-muted-foreground">
          状态：{me?.public ? "公开模式" : "本地模式"} · 角色 {roleLabel}
        </div>
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="ak_…"
          aria-label="API Key"
          className="num mb-3 w-full rounded-md border border-border bg-muted px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              setApiKey(draft);
              refresh().then(() => setOpen(false));
              toast("ok", draft.trim() ? "已保存 API Key" : "已清除 API Key");
            }
          }}
        />
        <div className="flex justify-end gap-2">
          {getApiKey() && (
            <button
              type="button"
              className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted"
              onClick={() => { setApiKey(""); setDraft(""); refresh();
                               toast("ok", "已清除 API Key"); }}
            >
              清除
            </button>
          )}
          <button
            type="button"
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/85"
            onClick={() => {
              setApiKey(draft);
              refresh().then(() => setOpen(false));
              toast("ok", draft.trim() ? "已保存 API Key" : "已清除 API Key");
            }}
          >
            保存
          </button>
        </div>
      </Dialog>
    </>
  );
}
