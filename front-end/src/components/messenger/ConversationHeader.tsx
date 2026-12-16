import type { ReactNode } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import styles from './MessengerWorkspace.module.scss';

export default function ConversationHeader({
  avatar,
  title,
  badge,
  metadata,
  actions,
  preview = false,
  showMobileChevron = false,
  onBack,
  onAvatarClick,
  avatarAriaLabel,
  onTitleClick,
  onMetaClick,
}: {
  avatar: ReactNode;
  title: string;
  badge?: ReactNode;
  metadata?: ReactNode;
  actions?: ReactNode;
  preview?: boolean;
  showMobileChevron?: boolean;
  onBack: () => void;
  onAvatarClick?: () => void;
  avatarAriaLabel?: string;
  onTitleClick?: () => void;
  onMetaClick?: () => void;
}) {
  return (
    <header
      className={`flex justify-between items-center p-4 border-b border-[var(--ig-separator)] ${styles.chatHeader}`}
      onDragStart={(event) => event.preventDefault()}
    >
      <div className="flex items-center min-w-0 flex-1">
        <button
          type="button"
          aria-label="Quay lại danh sách"
          className={`${styles.conversationBack} ${preview ? styles.previewBack : ''}`}
          onClick={onBack}
        >
          <ArrowLeft size={24} />
        </button>
        {onAvatarClick ? (
          <button
            type="button"
            aria-label={avatarAriaLabel || `Xem trang cá nhân ${title}`}
            className={`${styles.headerAvatar} ${preview ? styles.miniHeaderAvatar : ''} ${styles.headerAvatarBtn}`}
            onClick={onAvatarClick}
          >
            {avatar}
          </button>
        ) : (
          <div className={`${styles.headerAvatar} ${preview ? styles.miniHeaderAvatar : ''}`}>
            {avatar}
          </div>
        )}
        <div className={styles.headerIdentity}>
          <div className="flex items-center gap-1 min-w-0">
            {onTitleClick ? (
              <button
                type="button"
                className={`${styles.username} inline-flex items-center gap-0.5`}
                onClick={onTitleClick}
              >
                <span className="truncate">{title}</span>
                {showMobileChevron && (
                  <ChevronRight className="w-4 h-4 text-[var(--ig-secondary-text)] flex-shrink-0 md:hidden" aria-hidden="true" />
                )}
              </button>
            ) : (
              <span className={styles.username}>{title}</span>
            )}
            {badge}
          </div>
          {metadata &&
            (onMetaClick ? (
              <button
                type="button"
                className={`${styles.headerMeta} ${styles.headerMetaBtn}`}
                onClick={onMetaClick}
              >
                {metadata}
              </button>
            ) : (
              <div className={styles.headerMeta}>{metadata}</div>
            ))}
        </div>
      </div>
      {actions &&
        (preview ? (
          <details className={styles.miniActions}>
            <summary aria-label="Tùy chọn hội thoại">⋯</summary>
            {actions}
          </details>
        ) : (
          actions
        ))}
    </header>
  );
}
