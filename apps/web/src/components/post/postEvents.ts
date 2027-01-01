import { useEffect, useRef } from "react";
import { invalidateSWR } from "@/utils/fastCache";
import type { Post } from "@/types/Home";

const UPDATED = "imagelyfe:post-updated";
const BLOCKED = "imagelyfe:author-blocked";
type Changes = Partial<Pick<Post, "caption" | "hideLikes" | "commentsDisabled">>;

const refresh = () => ["home:", "reels:", "profilePosts:", "profile:"].forEach((key) => invalidateSWR(key));

export function emitPostUpdated(postId: string, changes: Changes) {
  refresh();
  window.dispatchEvent(new CustomEvent(UPDATED, { detail: { postId, changes } }));
}

export function emitAuthorBlocked(authorId: string) {
  refresh();
  window.dispatchEvent(new CustomEvent(BLOCKED, { detail: { authorId } }));
}

export function usePostEvents(
  onUpdated: (postId: string, changes: Changes) => void,
  onBlocked?: (authorId: string) => void,
) {
  const handlers = useRef({ onUpdated, onBlocked });
  handlers.current = { onUpdated, onBlocked };

  useEffect(() => {
    const updated = (e: Event) => {
      const { postId, changes } = (e as CustomEvent).detail;
      handlers.current.onUpdated(postId, changes);
    };
    const blocked = (e: Event) => handlers.current.onBlocked?.((e as CustomEvent).detail.authorId);
    window.addEventListener(UPDATED, updated);
    window.addEventListener(BLOCKED, blocked);
    return () => {
      window.removeEventListener(UPDATED, updated);
      window.removeEventListener(BLOCKED, blocked);
    };
  }, []);
}
