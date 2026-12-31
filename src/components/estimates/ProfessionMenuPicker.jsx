"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { groupProfessionMenuItems } from "@/lib/trade-profession-menu.js";
import styles from "./ProfessionMenuPicker.module.css";

export default function ProfessionMenuPicker({
  items = [],
  value = "",
  onChange,
  disabled = false,
  searchPlaceholder = "Search professions",
  emptyLabel = "No matching professions",
  selectedLabel = "Selected",
  groupLabels = {},
  variant = "estimate",
  id,
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const selected = items.find((item) => item.value === value) || null;
  const groups = useMemo(
    () => groupProfessionMenuItems(items, query),
    [items, query],
  );
  const searching = query.trim().length > 0;
  const expanded = open || searching;
  const listId = id ? `${id}-list` : undefined;

  const closeMenu = () => {
    setOpen(false);
    setQuery("");
  };

  useEffect(() => {
    if (!expanded) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) closeMenu();
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") closeMenu();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded]);

  const handleMenuClick = () => {
    if (disabled) return;
    if (expanded) closeMenu();
    else setOpen(true);
  };

  const handleSearchChange = (event) => {
    const next = event.target.value;
    setQuery(next);
    if (next.trim()) setOpen(true);
  };

  const handlePick = (nextValue) => {
    onChange?.(nextValue);
    closeMenu();
  };

  return (
    <div
      ref={rootRef}
      className={`${styles.picker} ${variant === "signup" ? styles.signup : styles.estimate}`}
      data-testid="profession-menu-picker"
      data-expanded={expanded ? "true" : "false"}
    >
      <button
        type="button"
        className={styles.selectedBar}
        onClick={handleMenuClick}
        disabled={disabled}
        aria-expanded={expanded}
        aria-haspopup="listbox"
        aria-controls={listId}
        data-testid="profession-menu-toggle"
      >
        <span className={styles.selectedKicker}>{selectedLabel}</span>
        <strong className={styles.selectedName}>{selected?.label || "—"}</strong>
        <span className={styles.chevron} aria-hidden="true">
          {expanded ? "▴" : "▾"}
        </span>
      </button>
      <input
        id={id}
        type="search"
        className={styles.search}
        value={query}
        onChange={handleSearchChange}
        onFocus={() => {
          if (!disabled) setOpen(true);
        }}
        placeholder={searchPlaceholder}
        disabled={disabled}
        aria-label={searchPlaceholder}
        aria-expanded={expanded}
        aria-controls={listId}
        autoComplete="off"
      />
      {expanded ? (
        <div
          id={listId}
          className={styles.groups}
          role="listbox"
          aria-label="Profession list"
        >
          {groups.length ? (
            groups.map((group) => (
              <section key={group.id} className={styles.group}>
                <h3 className={styles.groupTitle}>
                  {groupLabels[group.labelKey] || groupLabels[group.id] || group.id}
                </h3>
                <div className={styles.options}>
                  {group.items.map((item) => {
                    const active = item.value === value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`${styles.option} ${active ? styles.optionActive : ""}`}
                        disabled={disabled}
                        onClick={() => handlePick(item.value)}
                      >
                        <span>{item.label}</span>
                        {item.hint ? <small>{item.hint}</small> : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))
          ) : (
            <p className={styles.empty}>{emptyLabel}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
