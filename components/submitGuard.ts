"use client";

import { useRef, useState } from "react";

/**
 * Duplicate-submit guard for add forms (2026-12-18).
 *
 * One intended entry gets one client_key. The key travels with the form;
 * the server action and the database unique index make sure the same key
 * can only ever create one entry, however many times Save is clicked on
 * a slow connection. After a successful save the key is replaced, so the
 * next genuine entry is a new one.
 *
 * `begin()` also flips a ref synchronously — before React re-renders the
 * disabled button — so a second click in the same instant is ignored.
 */
export function useSubmitGuard() {
  const [clientKey, setClientKey] = useState<string>(() => newClientKey());
  const submittingRef = useRef(false);

  return {
    clientKey,
    /** Call at the top of submit. False = already saving, ignore. */
    begin(): boolean {
      if (submittingRef.current) return false;
      submittingRef.current = true;
      return true;
    },
    /** Call when the submit finishes (success or failure). */
    end(): void {
      submittingRef.current = false;
    },
    /** Fresh key for the next entry, after a successful save. */
    renewKey(): void {
      setClientKey(newClientKey());
    },
  };
}

function newClientKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}
