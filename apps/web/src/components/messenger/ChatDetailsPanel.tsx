"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useMemo } from "react";
import {
  Bell,
  BellOff,
  ChevronLeft,
  ChevronRight,
  Lock,
  MoreHorizontal,
  Search,
  UserRound,
  X,
} from "lucide-react";
import type { User, Message } from "@/types/User";
import {
  clearDirectConversation,
  reportChatUser,
  updateChatPreferences,
  type ChatPreferences,
} from "@/services/MessengerService";
import { CreateGroupIcon } from "./ComposerIcons";
import styles from "./ChatDetailsPanel.module.scss";

const REPORT_REASONS = [
  "Spam hoặc tin nhắn rác",
  "Quấy rối hoặc bắt nạt",
  "Giả mạo người khác",
  "Nội dung không phù hợp",
  "Lừa đảo hoặc gian lận",
];

type Props = {
  targetUser: User;
  isSelfChat: boolean;
  messages?: Message[];
  preferences: ChatPreferences;
  onPreferencesChange: (next: ChatPreferences) => void;
  onConversationCleared: () => void;
  onCreateGroup?: () => void;
  onClose: () => void;
};

export default function ChatDetailsPanel({
  targetUser,
  isSelfChat,
  messages = [],
  preferences,
  onPreferencesChange,
  onConversationCleared,
  onCreateGroup,
  onClose,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    text: string;
    error?: boolean;
  } | null>(null);
  const [modal, setModal] = useState<
    "nickname" | "block" | "report" | "delete" | "search" | "options" | null
  >(null);
  const [nicknameDraft, setNicknameDraft] = useState(
    preferences.nickname || "",
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState("");

  const displayName =
    preferences.nickname?.trim() ||
    targetUser.fullName?.trim() ||
    targetUser.username;

  const matchedMessages = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [];
    return messages
      .filter(
        (m) => !m.isRecalled && (m.message || "").toLowerCase().includes(q),
      )
      .slice(-25)
      .reverse();
  }, [messages, searchTerm]);

  const showMessage = (text: string, error = false) => {
    setFeedback({ text, error });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const handleToggleMute = async () => {
    if (busy) return;
    const nextMuted = !preferences.muted;
    onPreferencesChange({ ...preferences, muted: nextMuted });
    setBusy(true);
    try {
      const saved = await updateChatPreferences(targetUser._id, {
        muted: nextMuted,
      });
      onPreferencesChange(saved);
    } catch (err) {
      onPreferencesChange(preferences);
      showMessage(
        err instanceof Error ? err.message : "Không thể cập nhật thông báo",
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNickname = async (value: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await updateChatPreferences(targetUser._id, {
        nickname: value.trim(),
      });
      onPreferencesChange(saved);
      setModal(null);
      showMessage(value.trim() ? "Đã cập nhật biệt danh" : "Đã xóa biệt danh");
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : "Không thể lưu biệt danh",
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBlock = async () => {
    if (busy || isSelfChat) return;
    setBusy(true);
    try {
      const nextBlocked = !preferences.isBlockedByMe;
      const saved = await updateChatPreferences(targetUser._id, {
        blocked: nextBlocked,
      });
      onPreferencesChange(saved);
      setModal(null);
      showMessage(
        nextBlocked ? `Đã chặn ${displayName}` : `Đã bỏ chặn ${displayName}`,
      );
    } catch (err) {
      showMessage(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật trạng thái chặn",
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReport = async () => {
    if (busy || isSelfChat || !reportReason) return;
    setBusy(true);
    try {
      const res = await reportChatUser(
        targetUser._id,
        reportReason,
        reportDetails,
      );
      setModal(null);
      setReportDetails("");
      showMessage(res.message || "Đã gửi báo cáo thành công");
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : "Không thể gửi báo cáo",
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteChat = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await clearDirectConversation(targetUser._id);
      setModal(null);
      onConversationCleared();
      showMessage("Đã xóa đoạn chat ở phía bạn");
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : "Không thể xóa đoạn chat",
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <aside className={styles.drawer} aria-label="Chi tiết đoạn chat">
        {/* Mobile ImageLyfeChat Info Header + Hero matching dff269b7 */}
        <header className={styles.mobileInfoHeader}>
          <button
            type="button"
            className={styles.mobileBackBtn}
            aria-label="Quay lại"
            onClick={onClose}
          >
            <ChevronLeft size={26} strokeWidth={2} />
          </button>
        </header>

        {/* Desktop header retained */}
        <header className={styles.header}>
          <h2>Chi tiết</h2>
          <button
            type="button"
            className={styles.closeMobileBtn}
            aria-label="Đóng chi tiết"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>

        <div className={styles.body}>
          <div className={styles.mobileHero}>
            <div className={styles.mobileHeroAvatar}>
              {targetUser.profilePicture ? (
                <Image
                  src={targetUser.profilePicture}
                  alt={displayName}
                  fill
                  sizes="84px"
                  className="object-cover"
                />
              ) : (
                <span>{displayName.charAt(0).toUpperCase()}</span>
              )}
            </div>
            <h2 className={styles.mobileHeroName}>{displayName}</h2>

            <div className={styles.quickActionsGrid}>
              <Link
                href={`/${encodeURIComponent(targetUser.username)}`}
                className={styles.quickActionItem}
              >
                <span className={styles.quickActionIcon}>
                  <UserRound size={22} strokeWidth={1.85} />
                </span>
                <span>Trang cá nhân</span>
              </Link>

              <button
                type="button"
                className={styles.quickActionItem}
                onClick={() => {
                  setSearchTerm("");
                  setModal("search");
                }}
              >
                <span className={styles.quickActionIcon}>
                  <Search size={22} strokeWidth={1.85} />
                </span>
                <span>Tìm kiếm</span>
              </button>

              <button
                type="button"
                className={styles.quickActionItem}
                disabled={busy}
                onClick={() => void handleToggleMute()}
              >
                <span className={styles.quickActionIcon}>
                  {preferences.muted ? (
                    <BellOff size={22} strokeWidth={1.85} />
                  ) : (
                    <Bell size={22} strokeWidth={1.85} />
                  )}
                </span>
                <span>{preferences.muted ? "Bật" : "Tắt"}</span>
              </button>

              <button
                type="button"
                className={styles.quickActionItem}
                onClick={() => setModal("options")}
              >
                <span className={styles.quickActionIcon}>
                  <MoreHorizontal size={22} strokeWidth={1.85} />
                </span>
                <span>Lựa chọn</span>
              </button>
            </div>
          </div>

          {feedback && (
            <div
              role="status"
              className={`${styles.feedback} ${feedback.error ? styles.feedbackError : ""}`}
            >
              {feedback.text}
            </div>
          )}

          {/* ImageLyfeMobile Info Rows matching dff269b7 */}
          <div className={styles.mobileRows}>
            <button
              type="button"
              className={styles.mobileSettingRow}
              onClick={() =>
                showMessage("Chủ đề mặc định của Imagelyfe đang được áp dụng.")
              }
            >
              <span className={styles.themeSwatch} aria-hidden="true" />
              <span className={styles.mobileSettingText}>
                <strong>Tùy chỉnh</strong>
                <small>Chủ đề và phông chữ</small>
              </span>
              <ChevronRight
                size={18}
                className={styles.rowChevron}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              className={styles.mobileSettingRow}
              onClick={() => {
                setNicknameDraft(preferences.nickname || "");
                setModal("nickname");
              }}
            >
              <span className={styles.rowIcon} aria-hidden="true">
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="9.5" cy="7.5" r="3.5" />
                  <path d="M3 19.5a6.5 6.5 0 0 1 11.2-4.5" />
                  <path d="M16.5 19.5 19 13l2.5 6.5M17.2 17.6h3.6" />
                </svg>
              </span>
              <span className={styles.mobileSettingText}>
                <strong>Biệt danh</strong>
                {preferences.nickname && <small>{preferences.nickname}</small>}
              </span>
              <ChevronRight
                size={18}
                className={styles.rowChevron}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              className={styles.mobileSettingRow}
              onClick={() =>
                showMessage("Chế độ tin nhắn tự hủy hiện đang tắt.")
              }
            >
              <span className={styles.rowIcon} aria-hidden="true">
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="9" strokeDasharray="3 3" />
                  <path d="M12 7.5v4.8l3 1.7" />
                </svg>
              </span>
              <span className={styles.mobileSettingText}>
                <strong>Tin nhắn tự hủy</strong>
                <small>Tắt</small>
              </span>
              <ChevronRight
                size={18}
                className={styles.rowChevron}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              className={styles.mobileSettingRow}
              onClick={() => setModal("options")}
            >
              <span className={styles.rowIcon} aria-hidden="true">
                <Lock size={21} strokeWidth={1.85} />
              </span>
              <span className={styles.mobileSettingText}>
                <strong>Quyền riêng tư và an toàn</strong>
              </span>
              <ChevronRight
                size={18}
                className={styles.rowChevron}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              className={styles.mobileSettingRow}
              onClick={() => {
                onClose();
                onCreateGroup?.();
              }}
            >
              <span className={styles.rowIcon} aria-hidden="true">
                <CreateGroupIcon size={22} />
              </span>
              <span className={styles.mobileSettingText}>
                <strong>Tạo nhóm chat</strong>
              </span>
              <ChevronRight
                size={18}
                className={styles.rowChevron}
                aria-hidden="true"
              />
            </button>

            {!isSelfChat && (
              <button
                type="button"
                className={styles.mobileSettingRow}
                onClick={() => {
                  setReportReason(REPORT_REASONS[0]);
                  setReportDetails("");
                  setModal("report");
                }}
              >
                <span className={styles.rowIcon} aria-hidden="true">
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.85"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 12a8.5 8.5 0 0 1-12.5 7.5L3.5 21l1.5-4.7A8.5 8.5 0 1 1 21 12Z" />
                    <path d="M12 8.2v4.3" />
                    <circle
                      cx="12"
                      cy="15.8"
                      r=".8"
                      fill="currentColor"
                      stroke="none"
                    />
                  </svg>
                </span>
                <span className={styles.mobileSettingText}>
                  <strong>Đã xảy ra lỗi</strong>
                </span>
                <ChevronRight
                  size={18}
                  className={styles.rowChevron}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>

          {/* Desktop detail drawer blocks (hidden on mobile <= 1024px) */}
          <div className={styles.desktopBlocks}>
            <div
              className={styles.muteRow}
              onClick={() => {
                void handleToggleMute();
              }}
            >
              <span className={styles.muteLeft}>
                <Bell size={22} strokeWidth={1.8} />
                <span>Tắt thông báo về tin nhắn</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.muted}
                aria-label="Tắt thông báo về tin nhắn"
                disabled={busy}
                className={`${styles.toggle} ${preferences.muted ? styles.toggleOn : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleToggleMute();
                }}
              />
            </div>

            {!isSelfChat && (
              <div className={styles.membersSection}>
                <h3 className={styles.sectionTitle}>Thành viên</h3>
                <Link
                  href={`/${encodeURIComponent(targetUser.username)}`}
                  className={styles.memberRow}
                >
                  <span className={styles.memberAvatar}>
                    {targetUser.profilePicture ? (
                      <Image
                        src={targetUser.profilePicture}
                        alt={displayName}
                        fill
                        sizes="44px"
                        className="object-cover"
                      />
                    ) : (
                      displayName.charAt(0).toUpperCase()
                    )}
                  </span>
                  <span className={styles.memberMeta}>
                    <strong>{displayName}</strong>
                    <span>{targetUser.username}</span>
                  </span>
                </Link>
              </div>
            )}

            <div
              className={`${styles.actionsBlock} ${!isSelfChat ? styles.actionsFooter : ""}`}
            >
              <button
                type="button"
                className={styles.actionBtn}
                onClick={() => {
                  setNicknameDraft(preferences.nickname || "");
                  setModal("nickname");
                }}
              >
                <span>Biệt danh</span>
                {preferences.nickname && (
                  <span className={styles.actionSub}>
                    {preferences.nickname}
                  </span>
                )}
              </button>

              {!isSelfChat && (
                <>
                  <button
                    type="button"
                    className={styles.actionBtn}
                    onClick={() => setModal("block")}
                  >
                    <span>
                      {preferences.isBlockedByMe ? "Bỏ chặn" : "Chặn"}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={`${styles.actionBtn} ${styles.danger}`}
                    onClick={() => {
                      setReportReason(REPORT_REASONS[0]);
                      setReportDetails("");
                      setModal("report");
                    }}
                  >
                    <span>Báo cáo</span>
                  </button>
                </>
              )}

              <button
                type="button"
                className={`${styles.actionBtn} ${styles.danger}`}
                onClick={() => setModal("delete")}
              >
                <span>Xóa đoạn chat</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {modal === "options" && (
        <div
          className={styles.modalOverlay}
          onClick={() => !busy && setModal(null)}
        >
          <div
            className={styles.modalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHead}>
              <h3>Lựa chọn</h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>
            <div className={styles.actionsBlock}>
              {!isSelfChat && (
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={() => setModal("block")}
                >
                  <span>
                    {preferences.isBlockedByMe
                      ? "Bỏ chặn tài khoản"
                      : "Chặn tài khoản"}
                  </span>
                </button>
              )}
              {!isSelfChat && (
                <button
                  type="button"
                  className={`${styles.actionBtn} ${styles.danger}`}
                  onClick={() => {
                    setReportReason(REPORT_REASONS[0]);
                    setReportDetails("");
                    setModal("report");
                  }}
                >
                  <span>Báo cáo</span>
                </button>
              )}
              <button
                type="button"
                className={`${styles.actionBtn} ${styles.danger}`}
                onClick={() => setModal("delete")}
              >
                <span>Xóa đoạn chat</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "search" && (
        <div className={styles.modalOverlay} onClick={() => setModal(null)}>
          <div
            className={styles.modalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHead}>
              <h3>Tìm kiếm trong cuộc trò chuyện</h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <input
                type="text"
                placeholder="Nhập từ khóa tin nhắn..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                autoFocus
              />
              {searchTerm.trim() ? (
                matchedMessages.length > 0 ? (
                  <div className={styles.searchMatchesList}>
                    {matchedMessages.map((m) => (
                      <div key={m._id} className={styles.searchMatchItem}>
                        <span>{m.message}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p>
                    Không tìm thấy tin nhắn khớp với &ldquo;{searchTerm.trim()}
                    &rdquo;.
                  </p>
                )
              ) : (
                <p>
                  Nhập nội dung để lọc tin nhắn đã tải trong cuộc trò chuyện.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {modal === "nickname" && (
        <div
          className={styles.modalOverlay}
          onClick={() => !busy && setModal(null)}
        >
          <div
            className={styles.modalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHead}>
              <h3>Chỉnh sửa biệt danh</h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <p>
                Biệt danh chỉ hiển thị với bạn trong đoạn chat với {displayName}
                .
              </p>
              <input
                type="text"
                maxLength={50}
                placeholder={`Đặt biệt danh cho ${displayName}...`}
                value={nicknameDraft}
                onChange={(e) => setNicknameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSaveNickname(nicknameDraft);
                  }
                }}
                autoFocus
              />
            </div>
            <div className={styles.modalActions}>
              {preferences.nickname && (
                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={busy}
                  onClick={() => void handleSaveNickname("")}
                >
                  Xóa biệt danh
                </button>
              )}
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={busy}
                onClick={() => setModal(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={busy}
                onClick={() => void handleSaveNickname(nicknameDraft)}
              >
                {busy ? "Đang lưu..." : "Lưu"}
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "block" && !isSelfChat && (
        <div
          className={styles.modalOverlay}
          onClick={() => !busy && setModal(null)}
        >
          <div
            className={styles.modalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHead}>
              <h3>
                {preferences.isBlockedByMe
                  ? `Bỏ chặn ${displayName}?`
                  : `Chặn ${displayName}?`}
              </h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <p>
                {preferences.isBlockedByMe
                  ? "Sau khi bỏ chặn, hai bạn có thể tiếp tục nhắn tin cho nhau."
                  : "Người này sẽ không thể gửi tin nhắn cho bạn và bạn cũng không thể nhắn tin cho họ cho đến khi bỏ chặn."}
              </p>
            </div>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={busy}
                onClick={() => setModal(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                className={
                  preferences.isBlockedByMe
                    ? styles.btnPrimary
                    : styles.btnDanger
                }
                disabled={busy}
                onClick={() => void handleToggleBlock()}
              >
                {busy
                  ? "Đang xử lý..."
                  : preferences.isBlockedByMe
                    ? "Bỏ chặn"
                    : "Chặn"}
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "report" && !isSelfChat && (
        <div
          className={styles.modalOverlay}
          onClick={() => !busy && setModal(null)}
        >
          <div
            className={styles.modalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHead}>
              <h3>Báo cáo {displayName}</h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <p>Chọn lý do bạn muốn báo cáo cuộc trò chuyện này:</p>
              <div className={styles.reasonList}>
                {REPORT_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    className={`${styles.reasonBtn} ${
                      reportReason === reason ? styles.reasonSelected : ""
                    }`}
                    onClick={() => setReportReason(reason)}
                  >
                    <span>{reason}</span>
                  </button>
                ))}
              </div>
              <textarea
                placeholder="Mô tả thêm chi tiết (không bắt buộc)..."
                maxLength={1000}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
              />
            </div>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={busy}
                onClick={() => setModal(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={busy}
                onClick={() => void handleSubmitReport()}
              >
                {busy ? "Đang gửi..." : "Gửi báo cáo"}
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "delete" && (
        <div
          className={styles.modalOverlay}
          onClick={() => !busy && setModal(null)}
        >
          <div
            className={styles.modalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHead}>
              <h3>Xóa đoạn chat?</h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <p>
                {isSelfChat
                  ? "Toàn bộ tin nhắn trong đoạn chat với chính bạn sẽ bị xóa vĩnh viễn khỏi danh sách tin nhắn của bạn."
                  : "Đoạn chat này sẽ chỉ bị xóa ở phía bạn. Người kia vẫn có thể xem lịch sử tin nhắn của họ."}
              </p>
            </div>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={busy}
                onClick={() => setModal(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={busy}
                onClick={() => void handleDeleteChat()}
              >
                {busy ? "Đang xóa..." : "Xóa đoạn chat"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
