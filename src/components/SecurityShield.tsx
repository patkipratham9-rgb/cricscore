"use client";

import { useEffect } from "react";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

/**
 * Production runtime hardening:
 * - Frame-busting against clickjacking
 * - Silences console inspection methods in production
 * - Blocks DevTools, view-source, save-page, and context-menu inspection outside inputs
 * - Prevents drag-extraction of protected assets
 */
export function SecurityShield() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;

    // Frame-busting defense in depth alongside CSP frame-ancestors 'none'
    try {
      if (window.top && window.top !== window.self) {
        window.top.location.href = window.self.location.href;
      }
    } catch {
      // Cross-origin frame access blocked by browser SOP
    }

    // Neutralize React DevTools inspection hook in production
    try {
      const hookKey = String.fromCharCode(
        95, 95, 82, 69, 65, 67, 84, 95, 68, 69, 86, 84, 79, 79, 76, 83,
        95, 71, 76, 79, 66, 65, 76, 95, 72, 79, 79, 75, 95, 95
      );
      const w = window as unknown as Record<string, unknown>;
      const hook = w[hookKey] as Record<string, unknown> | undefined;
      if (hook && typeof hook === "object") {
        for (const prop of Object.keys(hook)) {
          if (typeof hook[prop] === "function") {
            hook[prop] = () => undefined;
          }
        }
      }
    } catch {
      // Ignore if hook is non-configurable
    }

    // Silence console inspection methods in production
    const noop = () => undefined;
    try {
      console.log = noop;
      console.info = noop;
      console.warn = noop;
      console.debug = noop;
      console.table = noop;
      console.dir = noop;
      console.dirxml = noop;
      console.trace = noop;
      console.group = noop;
      console.groupCollapsed = noop;
      console.assert = noop;
      console.count = noop;
    } catch {
      // Ignore if console properties are frozen
    }

    const handleContextMenu = (e: MouseEvent) => {
      if (!isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    const handleDragStart = (e: DragEvent) => {
      if (e.target instanceof HTMLImageElement) {
        e.preventDefault();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      // F12
      if (e.key === "F12") {
        e.preventDefault();
        return;
      }

      // DevTools shortcuts: Ctrl+Shift+I/J/C/K or Cmd+Opt+I/J/C/K
      if (
        (e.ctrlKey && e.shiftKey && (key === "I" || key === "J" || key === "C" || key === "K")) ||
        (e.metaKey && e.altKey && (key === "I" || key === "J" || key === "C" || key === "K"))
      ) {
        e.preventDefault();
        return;
      }

      // View Source (Ctrl/Cmd+U) or Save Page (Ctrl/Cmd+S)
      if (ctrlOrMeta && (key === "U" || key === "S") && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("dragstart", handleDragStart);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("dragstart", handleDragStart);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return null;
}
