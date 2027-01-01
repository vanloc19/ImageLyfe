"use client";

import dynamic from "next/dynamic";
import type { EmojiPanelProps } from "./EmojiPanelInner";

// Loaded only when a picker is first opened.
export default dynamic<EmojiPanelProps>(() => import("./EmojiPanelInner"), { ssr: false });
