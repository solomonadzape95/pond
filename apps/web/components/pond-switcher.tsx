"use client";

import { Archive, ChevronDown, Plus } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { Pond } from "@pinboard/core";
import styles from "./pond-switcher.module.css";

export type PondSwitcherProps = {
  ponds: Pond[];
  activePondId: string;
  onSelect: (id: string) => void;
  onCreateLocal: () => void;
  onArchive: (id: string) => void;
  onUnarchive: (id: string) => void;
};

const menuItemSelector = '[role="menuitem"], [role="menuitemradio"]';

const isArchived = (pond: Pond): boolean => typeof pond.archivedAt === "number";

const pondName = (pond: Pond): string => pond.name.trim() || "untitled pond";

export const PondSwitcher = ({
  ponds,
  activePondId,
  onSelect,
  onCreateLocal,
  onArchive,
  onUnarchive,
}: PondSwitcherProps) => {
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const activePond = ponds.find((pond) => pond.id === activePondId && !isArchived(pond)) ?? null;
  const visiblePonds = ponds.filter((pond) => !isArchived(pond));
  const archivedPonds = ponds.filter(isArchived);

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };

  // Move focus into the menu when it opens, preferring the active pond.
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const menu = menuRef.current;
      if (!menu) return;
      const items = Array.from(menu.querySelectorAll<HTMLElement>(menuItemSelector));
      const target =
        items.find((item) => item.getAttribute("aria-checked") === "true") ?? items[0];
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // Close on outside pointer/focus, and on Escape anywhere.
  useEffect(() => {
    if (!open) return;

    const handleOutside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && rootRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Node && rootRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };

    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      event.preventDefault();
      closeMenu(true);
      return;
    }

    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }

    const menu = menuRef.current;
    if (!menu) return;

    const items = Array.from(menu.querySelectorAll<HTMLElement>(menuItemSelector)).filter(
      (item) => !item.hasAttribute("disabled"),
    );
    if (!items.length) return;

    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    let nextIndex = 0;

    if (event.key === "ArrowDown") {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    } else if (event.key === "ArrowUp") {
      nextIndex = currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    }

    items[nextIndex]?.focus({ preventScroll: true });
  };

  const act = (action: () => void) => {
    action();
    closeMenu(true);
  };

  const triggerLabel = activePond
    ? `Switch pond. Current pond: ${pondName(activePond)}, ${activePond.link.mode}.`
    : "Switch pond. No active pond.";

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={triggerLabel}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.triggerName}>
          {activePond ? pondName(activePond) : "ponds"}
        </span>
        {activePond ? (
          <span
            className={`${styles.badge} ${
              activePond.link.mode === "local" ? styles.badgeLocal : styles.badgeSynced
            }`}
          >
            {activePond.link.mode}
          </span>
        ) : null}
        <ChevronDown
          size={12}
          strokeWidth={1.6}
          aria-hidden="true"
          className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`}
        />
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          className={styles.menu}
          role="menu"
          aria-label="Ponds"
          onKeyDown={handleMenuKeyDown}
        >
          <div className={styles.section} role="group" aria-label="Ponds">
            <p className={styles.sectionLabel} aria-hidden="true">
              ponds
            </p>
            {visiblePonds.length ? (
              visiblePonds.map((pond) => {
                const active = pond.id === activePondId;
                const name = pondName(pond);
                return (
                  <div key={pond.id} className={styles.row} role="none">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      tabIndex={-1}
                      className={styles.item}
                      data-active={active ? "true" : undefined}
                      onClick={() => act(() => onSelect(pond.id))}
                    >
                      <span className={styles.itemName}>{name}</span>
                      <span
                        className={`${styles.badge} ${
                          pond.link.mode === "local" ? styles.badgeLocal : styles.badgeSynced
                        }`}
                      >
                        {pond.link.mode}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className={styles.rowAction}
                      aria-label={`Archive ${name}`}
                      title="archive"
                      onClick={() => act(() => onArchive(pond.id))}
                    >
                      <Archive size={13} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            ) : (
              <p className={styles.empty} role="none">
                No active ponds.
              </p>
            )}
          </div>

          {archivedPonds.length ? (
            <div className={styles.section} role="group" aria-label="Archived ponds">
              <p className={styles.sectionLabel} aria-hidden="true">
                archived
              </p>
              {archivedPonds.map((pond) => {
                const name = pondName(pond);
                return (
                  <div key={pond.id} className={styles.archivedRow} role="none">
                    <span className={styles.archivedName}>{name}</span>
                    <span
                      className={`${styles.badge} ${
                        pond.link.mode === "local" ? styles.badgeLocal : styles.badgeSynced
                      }`}
                    >
                      {pond.link.mode}
                    </span>
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className={styles.restore}
                      aria-label={`Unarchive ${name}`}
                      onClick={() => act(() => onUnarchive(pond.id))}
                    >
                      restore
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className={styles.footer} role="none">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.create}
              onClick={() => act(onCreateLocal)}
            >
              <Plus size={13} strokeWidth={1.6} aria-hidden="true" />
              new local pond
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default PondSwitcher;
