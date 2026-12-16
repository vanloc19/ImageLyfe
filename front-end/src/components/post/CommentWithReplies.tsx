"use client";

import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Comment as CommentType } from "@/store/comment";
import { CommentItem, ReplyData } from "./CommentItem";
import { flattenReplies } from "@/utils/commentUtils";
import styles from "./PostModal.module.scss";

const INITIAL_REPLY_BATCH = 10;
const REPLY_EXPAND_STEP = 15;

// Compact ImageLyfedash button when collapsed (>= 1 reply), preserving the signature tree-line UI with a crisp right-angle bottom arm when expanded,
// plus O(1) reply windowing for notification-focused threads so even 100k-reply threads open instantaneously.
export const CommentWithReplies = memo(
  ({
    comment,
    itemId,
    onReply,
    variant = "default",
    highlightCommentId = null,
    activeHighlightId = null,
  }: {
    comment: CommentType;
    itemId?: string;
    onReply: (replyData: ReplyData) => void;
    variant?: "default" | "reels";
    highlightCommentId?: string | null;
    activeHighlightId?: string | null;
  }) => {
    const flattenedReplies = useMemo(() => flattenReplies(comment), [comment]);
    const hasReplies = flattenedReplies.length > 0;

    const targetReplyIndex = useMemo(() => {
      if (!highlightCommentId) return -1;
      return flattenedReplies.findIndex(
        (r) => String(r._id) === String(highlightCommentId),
      );
    }, [highlightCommentId, flattenedReplies]);

    const isFocusedParent = Boolean(
      highlightCommentId && String(comment._id) === String(highlightCommentId),
    );
    const containsTargetReply = targetReplyIndex >= 0;
    const isFocusedThread = isFocusedParent || containsTargetReply;

    const [showReplies, setShowReplies] = useState(containsTargetReply);
    const [replyRange, setReplyRange] = useState<{
      start: number;
      end: number;
    }>(() => {
      if (targetReplyIndex >= 0) {
        return {
          start: Math.max(0, targetReplyIndex - 1),
          end: Math.min(flattenedReplies.length, targetReplyIndex + 4),
        };
      }
      return { start: 0, end: INITIAL_REPLY_BATCH };
    });

    const isReels = variant === "reels";

    useEffect(() => {
      if (targetReplyIndex >= 0) {
        setShowReplies(true);
        setReplyRange({
          start: Math.max(0, targetReplyIndex - 1),
          end: Math.min(flattenedReplies.length, targetReplyIndex + 4),
        });
      }
    }, [targetReplyIndex, flattenedReplies.length]);

    // When a newly posted reply arrives at the tail while expanded, keep it visible immediately
    useEffect(() => {
      if (!showReplies) return;
      setReplyRange((prev) => {
        if (
          prev.end >= flattenedReplies.length - 1 &&
          prev.end < flattenedReplies.length
        ) {
          return { ...prev, end: flattenedReplies.length };
        }
        return prev;
      });
    }, [flattenedReplies.length, showReplies]);

    const toggleReplies = useCallback(() => {
      setShowReplies((prev) => {
        const next = !prev;
        if (next && targetReplyIndex < 0) {
          setReplyRange({ start: 0, end: INITIAL_REPLY_BATCH });
        }
        return next;
      });
    }, [targetReplyIndex]);

    const visibleStart = Math.max(
      0,
      Math.min(replyRange.start, flattenedReplies.length),
    );
    const visibleEnd = Math.max(
      visibleStart,
      Math.min(replyRange.end, flattenedReplies.length),
    );
    const visibleReplies = useMemo(
      () =>
        showReplies ? flattenedReplies.slice(visibleStart, visibleEnd) : [],
      [showReplies, flattenedReplies, visibleStart, visibleEnd],
    );
    const hiddenBefore = visibleStart;
    const hiddenAfter = Math.max(0, flattenedReplies.length - visibleEnd);

    return (
      <div
        className={isFocusedThread ? styles.focusedThreadCard : undefined}
        style={{
          position: "relative",
          paddingBottom: isReels ? "14px" : "16px",
        }}
      >
        {/* Tree connector lines shown when replies are expanded: crisp straight vertical + 90-degree square bottom arm */}
        {hasReplies && showReplies && (
          <>
            <div
              style={{
                position: "absolute",
                left: isFocusedThread ? (isReels ? 26 : 30) : isReels ? 16 : 20,
                top: isFocusedThread ? (isReels ? 48 : 56) : isReels ? 38 : 46,
                bottom: isReels ? 18 : 26,
                width: 0,
                borderLeft: "2px solid var(--ig-comment-tree-line)",
                zIndex: 0,
              }}
            />
            <div
              style={{
                position: "absolute",
                left: isFocusedThread ? (isReels ? 26 : 30) : isReels ? 16 : 20,
                bottom: isReels ? 18 : 26,
                width: isReels ? 22 : 26,
                height: 0,
                borderBottom: "2px solid var(--ig-comment-tree-line)",
                borderRadius: 0,
                zIndex: 1,
              }}
            />
          </>
        )}

        {/* Parent comment */}
        <CommentItem
          comment={comment}
          itemId={itemId}
          isReply={false}
          onReply={onReply}
          variant={variant}
          isHighlighted={Boolean(
            activeHighlightId &&
            String(comment._id) === String(activeHighlightId),
          )}
        />

        {/* Collapsed state (>= 1 reply): clean ImageLyfedash button */}
        {hasReplies && !showReplies && (
          <div
            style={
              isReels
                ? { marginLeft: "42px", marginTop: "6px" }
                : { marginLeft: "52px", marginTop: "-6px", marginBottom: "6px" }
            }
          >
            <button
              type="button"
              onClick={toggleReplies}
              className={styles.repliesToggleBtn}
            >
              <span className={styles.repliesDash} aria-hidden="true" />
              <span>
                {isReels
                  ? `Xem tất cả ${flattenedReplies.length} phản hồi`
                  : `Xem câu trả lời (${flattenedReplies.length})`}
              </span>
            </button>
          </div>
        )}

        {/* Expanded state: O(1) windowed replies around target reply with progressive expand */}
        {hasReplies && showReplies && (
          <div
            className={styles.repliesExpand}
            style={isReels ? { marginTop: "10px" } : undefined}
          >
            {hiddenBefore > 0 && (
              <div
                style={{
                  marginLeft: isReels ? "42px" : "52px",
                  marginBottom: "8px",
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setReplyRange((prev) => ({
                      ...prev,
                      start: Math.max(0, prev.start - REPLY_EXPAND_STEP),
                    }))
                  }
                  className={styles.repliesToggleBtn}
                >
                  <span className={styles.repliesDash} aria-hidden="true" />
                  <span>Xem {hiddenBefore} phản hồi trước đó</span>
                </button>
              </div>
            )}

            {visibleReplies.map((reply) => (
              <CommentItem
                key={reply._id}
                comment={reply}
                itemId={itemId}
                isReply={true}
                onReply={onReply}
                variant={variant}
                isHighlighted={Boolean(
                  activeHighlightId &&
                  String(reply._id) === String(activeHighlightId),
                )}
              />
            ))}

            {hiddenAfter > 0 && (
              <div
                style={{
                  marginLeft: isReels ? "42px" : "52px",
                  marginTop: "4px",
                  marginBottom: "6px",
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setReplyRange((prev) => ({
                      ...prev,
                      end: Math.min(
                        flattenedReplies.length,
                        prev.end + REPLY_EXPAND_STEP,
                      ),
                    }))
                  }
                  className={styles.repliesToggleBtn}
                >
                  <span className={styles.repliesDash} aria-hidden="true" />
                  <span>Xem thêm {hiddenAfter} phản hồi</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Collapse button meeting the straight 90-degree bottom tree arm directly */}
        {hasReplies && showReplies && (
          <div
            style={{ marginLeft: isReels ? "42px" : "52px", marginTop: "2px" }}
          >
            <button
              type="button"
              onClick={toggleReplies}
              className={styles.repliesToggleBtn}
            >
              <span>{isReels ? "Ẩn phản hồi" : "Ẩn câu trả lời"}</span>
            </button>
          </div>
        )}
      </div>
    );
  },
);

CommentWithReplies.displayName = "CommentWithReplies";
