import { useId } from 'react';
import styles from './UploadPost.module.scss';

type Props = {
  isStory?: boolean;
  failed?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function DiscardDialog({isStory, failed, busy, onConfirm, onCancel}: Props) {
  const id = useId();
  return (
    <div className={styles.discardOverlay} style={failed ? {zIndex: 1300} : undefined}
      onMouseDown={e => { if (!busy && e.target === e.currentTarget) onCancel(); }}>
      <div className={styles.discardDialog} role="alertdialog" aria-modal="true"
        aria-labelledby={id} aria-describedby={`${id}-desc`}>
        <div className={styles.discardBody}>
          <h3 id={id}>{isStory ? 'Bỏ tin?' : 'Bỏ bài viết?'}</h3>
          <p id={`${id}-desc`}>{failed ? 'Bài viết này sẽ bị xóa khỏi hàng đợi và không được thử đăng lại.' : 'Nếu rời đi, bạn sẽ mất những gì vừa chỉnh sửa.'}</p>
        </div>
        <button type="button" className={styles.discardConfirmBtn} disabled={busy} onClick={onConfirm}>Bỏ</button>
        <button type="button" className={styles.discardCancelBtn} disabled={busy} autoFocus onClick={onCancel}>Hủy</button>
      </div>
    </div>
  );
}
