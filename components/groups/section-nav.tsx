"use client";

import { useEffect } from "react";

/** A browser scrolls to a folded <details> but does not open it; the link's target must be open. */
function openSection(id: string) {
  const target = document.getElementById(id);
  if (target instanceof HTMLDetailsElement) target.open = true;
}

/** In-page links to the statistics sections; following one (or loading its #hash) unfolds it. */
export function SectionNav({
  label,
  items,
}: {
  label: string;
  items: { id: string; label: string }[];
}) {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) openSection(id);
  }, []);
  return (
    <nav
      aria-label={label}
      className="border-lo flex flex-wrap gap-0.5 border-b pb-1"
    >
      {items.map((item) => (
        <a
          key={item.id}
          href={`#${item.id}`}
          onClick={() => openSection(item.id)}
          className="bevel bg-window text-dim hover:bg-hover hover:text-text px-2 py-1 text-[11px]"
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}
