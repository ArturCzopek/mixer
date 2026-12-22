"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const MIN_AWAY_MS = 3_000;

/**
 * Phones suspend the realtime socket with the screen, and missed events are not replayed. Coming
 * back to the tab (or back online) re-reads the page, so nobody votes on a stale lineup.
 */
export function useRefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let hiddenAt: number | null = document.hidden ? Date.now() : null;
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= MIN_AWAY_MS)
        router.refresh();
      hiddenAt = null;
    };
    const onOnline = () => router.refresh();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) router.refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [router]);
}
