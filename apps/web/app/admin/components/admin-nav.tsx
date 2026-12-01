"use client";

import { useEffect, useRef, useState } from "react";

type NavItem = {
  id: string;
  index: string;
  label: string;
};

export const AdminNav = ({ items }: { items: readonly NavItem[] }) => {
  const [active, setActive] = useState(items[0]?.id ?? "");
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const ids = items.map((item) => item.id);
    const targets = ids
      .map((id) => document.getElementById(id))
      .filter((target): target is HTMLElement => Boolean(target));

    if (targets.length === 0 || !("IntersectionObserver" in window)) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-14% 0px -72% 0px", threshold: 0 },
    );

    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [items]);

  useEffect(() => {
    const list = listRef.current;
    if (!list || list.scrollWidth <= list.clientWidth + 1) return;

    const activeLink = list.querySelector<HTMLElement>('a[aria-current="location"]');
    if (!activeLink) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollTo({
      left: Math.max(0, activeLink.offsetLeft - 12),
      behavior: reduced ? "auto" : "smooth",
    });
  }, [active]);

  return (
    <nav className="pd-nav" aria-label="Admin sections">
      <div className="pd-nav__caption">
        <span>sections</span>
        <span>{String(items.length).padStart(2, "0")}</span>
      </div>
      <ol ref={listRef}>
        {items.map((item) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              className={active === item.id ? "is-active" : undefined}
              aria-current={active === item.id ? "location" : undefined}
              onClick={() => setActive(item.id)}
            >
              <span className="pd-nav__index">{item.index}</span>
              <span className="pd-nav__label">{item.label}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
};
