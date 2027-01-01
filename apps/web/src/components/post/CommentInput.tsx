import {
  FormEvent,
  ChangeEvent,
  KeyboardEvent,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { useDispatch, useSelector } from "react-redux";
import { useRouter } from "next/navigation";
import { AppDispatch, RootState } from "@/store";
import { useUser } from "@/hooks/useUser";
import { addComment } from "@/store/comment";
import EmojiPanel from "@/components/common/EmojiPanel";
import styles from "./PostModal.module.scss";
import { Smile, X } from "lucide-react";
import { Post } from "@/types/Home";
import { hasClientAuthSession } from "@/utils/authSession";

interface ReplyData {
  commentId: string;
  username: string;
  fullname?: string;
}

interface CommentInputProps {
  post: Post;
  comment?: string;
  handleCommentChange?: (
    e: ChangeEvent<HTMLTextAreaElement | HTMLInputElement>
  ) => void;
  handleSubmitComment?: (e: FormEvent) => void;
  isSubmitting?: boolean;
  replyTo?: ReplyData | null;
  onReplyCancel?: () => void;
  inputStyle?: React.CSSProperties;
  variant?: "default" | "reels" | "feed";
}

export default function CommentInput({
  post,
  comment: externalComment,
  handleCommentChange: externalHandleChange,
  handleSubmitComment,
  isSubmitting = false,
  replyTo,
  onReplyCancel,
  inputStyle,
  detail = false,
  variant = "default",
}: CommentInputProps & { detail?: boolean }) {
  const dispatch = useDispatch<AppDispatch>();
  const { user } = useUser();
  const avatarUrl = user?.profilePicture;
  // Reels and the Home feed keep one slot on the right: emoji until there is text, then post.
  const swapsEmoji = variant !== "default";
  const router = useRouter();
  const [commentText, setCommentText] = useState(externalComment || "");

  const ensureAuth = useCallback(() => {
    if (hasClientAuthSession()) return true;
    inputRef.current?.blur();
    router.push("/accounts/login");
    return false;
  }, [router]);
  const [showEmoji, setShowEmoji] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const loading = useSelector(
    (state: RootState) =>
      (state.comments as RootState["comments"]).loading[`add_${post._id}`] ||
      false
  );
  const error = useSelector(
    (state: RootState) =>
      (state.comments as RootState["comments"]).error[`add_${post._id}`]
  );

  const isCurrentlySubmitting = isSubmitting || loading;

  useEffect(() => {
    if (replyTo) {
      const mentionText = `@${replyTo.username} `;
      setCommentText(mentionText);
      inputRef.current?.focus();
    } else if (externalComment === undefined) {
      setCommentText("");
    }
  }, [replyTo, externalComment]);

  const handleInputChange = useCallback(
    (e: ChangeEvent<HTMLTextAreaElement>) => {
      const value = e.target.value;
      if (replyTo) {
        const mentionText = `@${replyTo.username} `;
        if (!value.startsWith(mentionText)) {
          setCommentText(mentionText);
          return;
        }
      }
      setCommentText(value);
      if (externalHandleChange) {
        externalHandleChange(e);
      }
    },
    [externalHandleChange, replyTo]
  );

  const handleReduxSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ensureAuth()) return;
    if (commentText.trim().length === 0 || isCurrentlySubmitting) return;

    const actualCommentText = commentText.trim();
    if (replyTo) {
      const mentionText = `@${replyTo.username} `;
      if (actualCommentText.startsWith(mentionText)) {
        const contentAfterMention = actualCommentText
          .slice(mentionText.length)
          .trim();
        if (contentAfterMention.length === 0) return;
      }
    }

    try {
      await dispatch(
        addComment({
          itemId: post._id,
          itemType: post.type,
          text: actualCommentText,
          parentId: replyTo?.commentId,
        })
      ).unwrap();

      setCommentText("");
      setShowEmoji(false);
      onReplyCancel?.();
    } catch {
      // handled silently
    }
  };

  const submitHandler = (e: FormEvent) => {
    if (!ensureAuth()) {
      e.preventDefault();
      return;
    }
    if (handleSubmitComment) {
      handleSubmitComment(e);
    } else {
      void handleReduxSubmit(e);
    }
  };
  const inputValue =
    externalComment !== undefined ? externalComment : commentText;
  const inputChangeHandler = externalHandleChange || handleInputChange;

  const canSubmit = replyTo
    ? inputValue.length > `@${replyTo.username} `.length
    : inputValue.trim().length > 0;

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const resize = () => {
      el.style.height = "0px";
      el.style.height = `${el.scrollHeight}px`;
    };
    resize();
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        resize();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [inputValue]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      e.keyCode !== 229
    ) {
      e.preventDefault();
      if (canSubmit && !isCurrentlySubmitting) {
        formRef.current?.requestSubmit();
      }
    }
  };

  const insertEmoji = (emoji: string) => {
    if (!ensureAuth()) return;
    if (externalHandleChange) return;
    setCommentText((prev) => `${prev}${emoji}`);
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
  };

  if (post.commentsDisabled) {
    return (
      <p className="px-3 py-3 text-center text-ig-body text-[var(--ig-secondary-text)]">
        Bình luận về bài viết này đã bị hạn chế.
      </p>
    );
  }

  return (
    <div className={styles.composerWrap}>
      {replyTo && variant !== "reels" && (
        <div className={styles.replyBanner}>
          <span>
            Đang trả lời <strong>@{replyTo.username}</strong>
          </span>
          <button
            type="button"
            onClick={onReplyCancel}
            aria-label="Hủy trả lời"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {showEmoji && (
        <div
          className={`${styles.emojiPopover} ${
            variant === "feed" ? styles.emojiPopoverEnd : ""
          }`}
          // Not a dialog: dialogMedia would pause the video behind it.
          role="group"
          data-no-tab-swipe="true"
          aria-label="Biểu tượng cảm xúc"
        >
          <EmojiPanel onSelect={insertEmoji} onClose={() => setShowEmoji(false)} />
        </div>
      )}

      <form
        ref={formRef}
        onSubmit={submitHandler}
        className={`${detail ? styles.commentFormDetail : styles.commentForm} ${
          variant === "feed" ? styles.commentFormFeed : ""
        }`}
      >
        {!swapsEmoji && (
          <button
            type="button"
            data-emoji-trigger
            className={styles.emojiBtn}
            aria-label="Chọn biểu tượng cảm xúc"
            onClick={() => {
              if (!ensureAuth()) return;
              setShowEmoji((prev) => !prev);
            }}
          >
            <Smile size={22} strokeWidth={1.75} />
          </button>
        )}

        {variant === "feed" &&
          (avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className={styles.feedAvatar} />
          ) : (
            <span className={styles.feedAvatar} />
          ))}

        <div className={styles.commentInputPill}>
          <textarea
            ref={inputRef}
            rows={1}
            placeholder={
              replyTo ? `Trả lời @${replyTo.username}...` : "Bình luận..."
            }
            value={inputValue}
            onChange={inputChangeHandler}
            onFocus={() => {
              ensureAuth();
            }}
            onClick={() => {
              ensureAuth();
            }}
            onKeyDown={handleKeyDown}
            className={styles.commentInput}
            disabled={isCurrentlySubmitting}
            autoFocus={Boolean(replyTo)}
            style={inputStyle}
          />
        </div>

        {(!swapsEmoji || canSubmit) && (
          <button
            type="submit"
            className={`${styles.postButton} ${canSubmit ? styles.active : ""}`}
            disabled={!canSubmit || isCurrentlySubmitting}
            aria-label="Đăng bình luận"
          >
            {isCurrentlySubmitting ? "Đang đăng..." : "Đăng"}
          </button>
        )}

        {swapsEmoji && !canSubmit && (
          <button
            type="button"
            data-emoji-trigger
            className={styles.emojiBtn}
            aria-label="Chọn biểu tượng cảm xúc"
            onClick={() => {
              if (!ensureAuth()) return;
              setShowEmoji((prev) => !prev);
            }}
          >
            <Smile size={20} strokeWidth={1.75} />
          </button>
        )}
      </form>
      {error && <div className={styles.errorMessage}>{error}</div>}
    </div>
  );
}
