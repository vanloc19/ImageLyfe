"use client";

import { useEffect } from "react";
import { createPortal } from 'react-dom';
import LoadingOverlay, { type LoadingOverlayProps } from "./LoadingOverlay";
import {
  acquireVideoModalLock,
  releaseVideoModalLock,
} from "./videoPlayerCoordinator";

export { SUCCESS_HOLD_MS } from './LoadingOverlay';

type ActionOverlayProps = Omit<LoadingOverlayProps, "label"> & {
  label: string;
  active?: boolean;
};

export default function ActionOverlay({
  active = true,
  ...props
}: ActionOverlayProps) {
  useEffect(() => {
    if (!active) return;
    acquireVideoModalLock();
    return () => releaseVideoModalLock();
  }, [active]);

  if (!active || typeof document === 'undefined') return null;
  return createPortal(<LoadingOverlay {...props} />, document.body);
}
