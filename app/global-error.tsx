"use client";

import { useEffect, useState } from "react";
import "./globals.css";
import { ErrorPanel } from "@/components/vgui/error-panel";
import { DICTS, LANG_COOKIE, parseLang } from "@/lib/i18n/dict";

function cookieLang() {
  if (typeof document === "undefined") return parseLang(undefined);
  const value = document.cookie
    .split("; ")
    .find((item) => item.startsWith(`${LANG_COOKIE}=`))
    ?.slice(LANG_COOKIE.length + 1);
  return parseLang(value);
}

/** Replaces the root layout when it fails itself (menu bar, session), so it brings its own page. */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const [lang] = useState(cookieLang);
  const t = DICTS[lang].errorPage;
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang={lang}>
      <body>
        <title>{t.errorTitle}</title>
        <ErrorPanel
          title={t.errorTitle}
          message={t.error}
          homeLabel={t.home}
          retry={{ label: t.retry, onClick: retry }}
        />
      </body>
    </html>
  );
}
