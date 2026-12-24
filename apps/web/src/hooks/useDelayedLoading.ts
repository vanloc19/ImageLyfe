"use client";

import { useEffect, useState } from "react";

/**
 * Only returns true when `loading` stays true continuously for at least `delayMs`.
 * Prevents skeleton flashing during fast responses or cached updates.
 */
export function useDelayedLoading(loading: boolean, delayMs = 180): boolean {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!loading) {
      setShow(false);
      return;
    }
    const timer = setTimeout(() => {
      setShow(true);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [loading, delayMs]);

  return loading && show;
}
