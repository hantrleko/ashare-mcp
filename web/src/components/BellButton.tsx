/** Conditional-order notification toggle. `variant="icon"` for the header,
 *  `variant="row"` for the mobile more-menu. Desktop builds send native
 *  Windows notifications, so the browser permission is irrelevant there. */
import { useState } from "react";
import { Bell, BellOff } from "lucide-react";

function useNotifState() {
  const [perm, setPerm] = useState<NotificationPermission>(
    typeof Notification === "undefined" ? "denied" : Notification.permission);
  const inDesktop = typeof window !== "undefined" &&
    Boolean((window as unknown as { pywebview?: unknown }).pywebview);

  const label = inDesktop ? "桌面通知已开启（由程序发送）"
    : perm === "granted" ? "条件单通知已开启"
    : perm === "denied" ? "通知已被浏览器拒绝 — 请在地址栏站点设置中重新允许"
    : "开启条件单通知";

  const click = () => {
    if (inDesktop) return;
    if (perm === "default" && typeof Notification !== "undefined")
      Notification.requestPermission().then(setPerm);
  };
  const Icon = perm === "granted" || inDesktop ? Bell : BellOff;
  return { perm, inDesktop, label, click, Icon };
}

const ICON_BTN =
  "inline-flex h-8 w-8 cursor-pointer items-center justify-center " +
  "rounded-md border border-border text-muted-foreground " +
  "transition-colors hover:bg-muted hover:text-foreground";

export function BellButton({ variant = "icon" }: { variant?: "icon" | "row" }) {
  const { perm, inDesktop, label, click, Icon } = useNotifState();
  if (variant === "row") {
    return (
      <button
        type="button"
        onClick={click}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <Icon className="size-4" />
        条件单通知
        <span className="ml-auto text-xs text-muted-foreground/70">
          {inDesktop ? "桌面" : perm === "granted" ? "已开启" : perm === "denied" ? "被拒绝" : "未开启"}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={click}
      className={ICON_BTN}
      aria-label={label}
      title={label}
    >
      <Icon className="size-4" />
    </button>
  );
}
