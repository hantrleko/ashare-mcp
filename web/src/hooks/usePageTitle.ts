/** Keep document.title in sync with the current page. */
import { useEffect } from "react";

export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · A股研究台`;
    return () => { document.title = "A股研究台"; };
  }, [title]);
}
