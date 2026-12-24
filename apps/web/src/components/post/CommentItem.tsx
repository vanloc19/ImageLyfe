"use client";

import { memo } from "react";
import { useRouter } from "next/navigation";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/store";
import {
  Comment as CommentType,
  toggleCommentLikeOptimistic,
} from "@/store/comment";
import styles from "./PostModal.module.scss";
import Image from "next/image";
import { useTime } from "@/hooks/useTime";
import { Heart } from "lucide-react";
import { MentionText } from "@/components/common/MentionText";
import { socketService } from "@/libs/SocketClient";
import { useHandleUserClick } from "@/hooks/useHandleUserClick";
import { getSessionUserId, hasClientAuthSession } from "@/utils/authSession";

export interface ReplyData {
  commentId: string;
  username: string;
  fullname?: string;
}

export const CommentItem = memo(({
  comment,
  itemId,
  isReply = false,
  onReply,
  variant = "default",
  isHighlighted = false,
}: {
  comment: CommentType;
  itemId?: string;
  isReply?: boolean;
  onReply: (replyData: ReplyData) => void;
  variant?: "default" | "reels";
  isHighlighted?: boolean;
}) => {
  const { fromNow } = useTime();
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const handleUserClick = useHandleUserClick();
  const activeItemId = useSelector(
    (state: RootState) => state.comments.activeItem?.id
  );
  const resolvedItemId = itemId || activeItemId || "";

  const marginLeft = isReply ? 20 : 0;
  const showBorder = isReply;

  const likeCount =
    typeof comment.likeCount === "number"
      ? comment.likeCount
      : typeof comment.likes === "number"
      ? comment.likes
      : Array.isArray(comment.likes)
      ? comment.likes.length
      : 0;

  const handleReplyClick = () => {
    if (!hasClientAuthSession()) {
      router.push("/accounts/login");
      return;
    }
    onReply({
      commentId: comment._id,
      username: comment.author.username,
      fullname: comment.author.fullname || comment.author.fullName,
    });
  };

  const handleLikeComment = (e: React.MouseEvent) => {
    e.stopPropagation();
    const userId =
      typeof window !== "undefined" ? getSessionUserId() : null;
    if (!userId) {
      router.push("/accounts/login");
      return;
    }
    if (!resolvedItemId) return;

    dispatch(
      toggleCommentLikeOptimistic({
        itemId: resolvedItemId,
        commentId: comment._id,
      })
    );
    socketService.emitCommentLike({
      commentId: comment._id,
      userId,
      itemId: resolvedItemId,
      itemType: "post",
    });
  };

  const isReels = variant === "reels";
  const compactTime = fromNow(comment.createdAt).replace(/\s+trước$/i, "");

  const rowHighlightStyle: React.CSSProperties = isHighlighted
    ? {
        backgroundColor: "var(--ig-comment-highlight-bg)",
        boxShadow: "inset 2px 0 0 var(--ig-comment-highlight-accent)",
        borderRadius: "10px",
        padding: "8px 10px",
        margin: isReply ? "-6px -10px -6px -8px" : "-6px -10px",
        transition: "background-color 0.3s ease",
      }
    : {
        transition: "background-color 0.3s ease",
      };

  const focusMetaLabel = isHighlighted ? (
    <span
      style={{
        fontSize: "var(--ig-text-meta-size)",
        fontWeight: 500,
        color: "#8e949d",
        whiteSpace: "nowrap",
      }}
    >
      · Nổi bật
    </span>
  ) : null;

  if (isReels) {
    const avatarSize = isReply ? 26 : 32;
    return (
      <div
        className={styles.commentItem}
        data-comment-id={!isReply ? comment._id : undefined}
        data-reply-id={isReply ? comment._id : undefined}
        data-highlighted={isHighlighted ? "true" : undefined}
        style={{
          marginLeft: isReply ? "16px" : "0",
          paddingLeft: isReply ? "14px" : "0",
          position: "relative",
          marginBottom: isReply ? "10px" : "0",
        }}
      >
        {isReply && (
          <div
            style={{
              position: "absolute",
              left: "0",
              top: "0",
              width: "14px",
              height: "18px",
              borderBottom: "2px solid var(--ig-comment-tree-branch)",
              borderBottomLeftRadius: "8px",
            }}
          />
        )}

        <div
          style={{
            display: "flex",
            gap: "10px",
            alignItems: "flex-start",
            ...rowHighlightStyle,
          }}
        >
          <div
            className={styles.commentAvatar}
            style={{ cursor: "pointer", flexShrink: 0, marginTop: "2px" }}
            onClick={() => handleUserClick(comment.author.username)}
          >
            <Image
              src={comment.author.profilePicture || "/Images/imagelyfe-icon.png"}
              alt={comment.author.username}
              width={avatarSize}
              height={avatarSize}
              className="rounded-full object-cover"
              style={{
                width: avatarSize,
                height: avatarSize,
                border: "1px solid var(--ig-border-light)",
              }}
            />
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: "6px",
                flexWrap: "wrap",
                lineHeight: "var(--ig-text-meta-line)",
              }}
            >
              <span
                className={styles.commentAuthor}
                onClick={() => handleUserClick(comment.author.username)}
                style={{
                  fontSize: "var(--ig-text-meta-size)",
                  fontWeight: "600",
                  color: "var(--ig-primary-text, #f5f5f5)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  cursor: "pointer",
                }}
              >
                {comment.author.username ||
                  comment.author.fullname ||
                  comment.author.fullName}
                {comment.author.checkMark && (
                  <svg
                    aria-label="Đã xác minh"
                    fill="#0095F6"
                    height="12"
                    role="img"
                    viewBox="0 0 40 40"
                    width="12"
                  >
                    <title>Đã xác minh</title>
                    <path
                      d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                      fillRule="evenodd"
                    />
                  </svg>
                )}
              </span>
              <span
                style={{
                  fontSize: "var(--ig-text-meta-size)",
                  color: "var(--ig-secondary-text, #a8a8a8)",
                  whiteSpace: "nowrap",
                }}
              >
                {compactTime}
              </span>
            </div>

            <MentionText
              text={comment.text || ""}
              className={styles.text}
              style={{
                fontSize: "var(--ig-text-meta-size)",
                lineHeight: "var(--ig-text-meta-line)",
                color: "var(--ig-primary-text, #f5f5f5)",
                marginTop: "2px",
                marginBottom: "5px",
                display: "block",
                wordBreak: "break-word",
              }}
            />

            <div
              className={styles.commentTime}
              style={{
                fontSize: "var(--ig-text-meta-size)",
                color: "var(--ig-secondary-text, #a8a8a8)",
                display: "flex",
                alignItems: "center",
                gap: "12px",
                lineHeight: "var(--ig-text-meta-line)",
              }}
            >
              {likeCount > 0 && (
                <span style={{ fontWeight: "600" }}>
                  {likeCount.toLocaleString("vi-VN")} lượt thích
                </span>
              )}
              <button
                type="button"
                onClick={handleReplyClick}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  color: "var(--ig-secondary-text, #a8a8a8)",
                  cursor: "pointer",
                  fontSize: "inherit",
                  fontWeight: "600",
                }}
              >
                Trả lời
              </button>
              {focusMetaLabel}
            </div>
          </div>

          <button
            type="button"
            onClick={handleLikeComment}
            aria-label={
              comment.isLiked ? "Bỏ thích bình luận" : "Thích bình luận"
            }
            style={{
              background: "none",
              border: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              padding: "6px 2px 2px 6px",
              flexShrink: 0,
            }}
          >
            <Heart
              size={14}
              fill={comment.isLiked ? "#ff3040" : "none"}
              color={
                comment.isLiked
                  ? "#ff3040"
                  : "var(--ig-secondary-text, #a8a8a8)"
              }
              style={{
                transition: "transform 0.15s ease, color 0.15s ease",
              }}
            />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={styles.commentItem}
      data-comment-id={!isReply ? comment._id : undefined}
      data-reply-id={isReply ? comment._id : undefined}
      data-highlighted={isHighlighted ? "true" : undefined}
      style={{
        marginLeft: marginLeft + "px",
        paddingLeft: showBorder ? "16px" : "0",
        position: "relative",
        marginBottom: "16px",
      }}
    >
      {isReply && (
        <div
          style={{
            position: "absolute",
            left: "0",
            top: "0",
            width: "16px",
            height: "24px",
            borderBottom: "2px solid var(--ig-comment-tree-branch)",
            borderBottomLeftRadius: "8px",
          }}
        />
      )}

      <div style={{ display: "flex", gap: "12px", ...rowHighlightStyle }}>
        <div
          className={styles.commentAvatar}
          style={{ cursor: "pointer", flexShrink: 0 }}
          onClick={() => handleUserClick(comment.author.username)}
        >
          <Image
            src={comment.author.profilePicture || "/Images/imagelyfe-icon.png"}
            alt={comment.author.username}
            width={isReply ? 32 : 40}
            height={isReply ? 32 : 40}
            className="rounded-full object-cover"
            style={{
              width: isReply ? 32 : 40,
              height: isReply ? 32 : 40,
              border: "1px solid var(--ig-border-light)",
            }}
          />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "4px",
            }}
          >
            <span
              className={styles.commentAuthor}
              onClick={() => handleUserClick(comment.author.username)}
              style={{
                fontSize: "var(--ig-text-body-size)",
                fontWeight: isReply ? "500" : "600",
                color: "var(--ig-primary-text, #f5f5f5)",
                display: "inline-flex",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "6px",
                cursor: "pointer",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                {comment.author.username ||
                  comment.author.fullname ||
                  comment.author.fullName}
                {comment.author.checkMark && (
                  <svg
                    aria-label="Đã xác minh"
                    fill="#0095F6"
                    height="12"
                    role="img"
                    viewBox="0 0 40 40"
                    width="12"
                    style={{ marginLeft: 2 }}
                  >
                    <title>Đã xác minh</title>
                    <path
                      d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                      fillRule="evenodd"
                    />
                  </svg>
                )}
              </span>
            </span>
            <button
              type="button"
              onClick={handleLikeComment}
              aria-label={
                comment.isLiked ? "Bỏ thích bình luận" : "Thích bình luận"
              }
              style={{
                background: "none",
                border: "none",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "2px",
                justifyContent: "flex-start",
                cursor: "pointer",
                padding: "2px 4px",
              }}
            >
              <Heart
                size={isReply ? 15 : 17}
                fill={comment.isLiked ? "#ff3040" : "none"}
                color={
                  comment.isLiked
                    ? "#ff3040"
                    : "var(--ig-secondary-text, #a8a8a8)"
                }
                style={{
                  transition: "transform 0.15s ease, color 0.15s ease",
                }}
              />
              {likeCount > 0 && (
                <span
                  style={{
                    fontSize: "var(--ig-text-meta-size)",
                    fontWeight: "600",
                    color: comment.isLiked
                      ? "#ff3040"
                      : "var(--ig-secondary-text, #a8a8a8)",
                    lineHeight: "1",
                    textAlign: "center",
                  }}
                >
                  {likeCount}
                </span>
              )}
            </button>
          </div>

          <MentionText
            text={comment.text || ""}
            className={styles.text}
            style={{
              fontSize: "var(--ig-text-body-size)",
              lineHeight: "1.4",
              color: "var(--ig-primary-text, #f5f5f5)",
              marginBottom: "8px",
              display: "block",
            }}
          />

          <div
            className={styles.commentTime}
            style={{
              fontSize: "var(--ig-text-meta-size)",
              color: "var(--ig-secondary-text, #a8a8a8)",
              marginBottom: "8px",
              display: "flex",
              alignItems: "center",
              gap: "10px",
            }}
          >
            {fromNow(comment.createdAt)}
            <button
              type="button"
              onClick={handleReplyClick}
              style={{
                background: "none",
                border: "none",
                color: "var(--ig-secondary-text, #a8a8a8)",
                cursor: "pointer",
                fontSize: "inherit",
                fontWeight: "600",
              }}
            >
              Trả lời
            </button>
            {focusMetaLabel}
          </div>
        </div>
      </div>
    </div>
  );
});

CommentItem.displayName = "CommentItem";
