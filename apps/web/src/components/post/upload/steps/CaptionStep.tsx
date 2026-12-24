import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./CaptionStep.module.scss";
import type { UploadPostProps } from "@/components/post/upload/UploadPostFlow";
import { useUser } from "@/hooks/useUser";
import { searchTagCandidatesApi, type TagCandidateUser } from "@/services/UserService";
import {
  MapPin,
  UserPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Smile,
  Accessibility,
  X,
} from "lucide-react";

const QUICK_EMOJIS = [
  "✨", "🔥", "❤️", "😍", "😊", "🙌", "🎉", "☀️",
  "🌸", "☕", "🎶", "📸", "🎬", "💫", "🤍", "🫶",
];

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

export default function CaptionStep({
  mediaType,
  mediaPreview,
  mediaPreviews = [],
  currentIndex = 0,
  onSelectIndex,
  videoEdit,
  croppedAreaPixels,
  username,
  caption,
  setCaption,
  taggedUsers = [],
  setTaggedUsers,
  croppedMediaPreview,
  editedMediaPreview,
}: Pick<
  UploadPostProps,
  | "mediaType"
  | "mediaPreview"
  | "mediaPreviews"
  | "currentIndex"
  | "onSelectIndex"
  | "edit"
  | "videoEdit"
  | "croppedAreaPixels"
  | "username"
  | "caption"
  | "setCaption"
  | "taggedUsers"
  | "setTaggedUsers"
  | "handleSubmit"
  | "isUploading"
  | "croppedMediaPreview"
  | "editedMediaPreview"
>) {
  const [isFacebookShareEnabled, setIsFacebookShareEnabled] = useState(true);
  const [showEmojiTray, setShowEmojiTray] = useState(false);
  const [showLocationInput, setShowLocationInput] = useState(false);
  const [locationText, setLocationText] = useState("");
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [tagQuery, setTagQuery] = useState("");
  const [tagCandidates, setTagCandidates] = useState<TagCandidateUser[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [showAccessibility, setShowAccessibility] = useState(false);
  const [altText, setAltText] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [hideLikes, setHideLikes] = useState(false);
  const [disableComments, setDisableComments] = useState(false);
  const [detectedVideoDur, setDetectedVideoDur] = useState(0);
  const [detectedDims, setDetectedDims] = useState({ width: 0, height: 0 });
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [stageDims, setStageDims] = useState({ width: 510, height: 510 });
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const { user } = useUser();

  useEffect(() => {
    if (!showTagPicker) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingTags(true);
      void searchTagCandidatesApi(tagQuery)
        .then((list) => {
          if (!cancelled) setTagCandidates(list);
        })
        .catch(() => {
          if (!cancelled) setTagCandidates([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingTags(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showTagPicker, tagQuery]);

  const toggleTagUser = (candidate: TagCandidateUser) => {
    if (!setTaggedUsers) return;
    setTaggedUsers((prev) => {
      const exists = prev.some((u) => u._id === candidate._id);
      if (exists) return prev.filter((u) => u._id !== candidate._id);
      if (prev.length >= 20) return prev;
      return [...prev, candidate];
    });
  };

  const finalPreview = editedMediaPreview || croppedMediaPreview || mediaPreview || "";
  const displayUsername = username || user?.username || "Người dùng";

  const videoDuration =
    videoEdit?.config.duration && videoEdit.config.duration > 0
      ? videoEdit.config.duration
      : detectedVideoDur;
  const trimStart = videoEdit?.config.trimStart ?? 0;
  const trimEnd =
    videoEdit && videoEdit.config.trimEnd > 0
      ? Math.min(videoEdit.config.trimEnd, videoDuration || videoEdit.config.trimEnd)
      : videoDuration;
  const clipDuration = Math.max(
    0,
    trimEnd > trimStart ? trimEnd - trimStart : videoDuration
  );
  const muteOriginalAudio = Boolean(videoEdit?.config.muteOriginalAudio);
  const coverTime = videoEdit?.config.coverTime ?? 0;
  const customCoverUrl = videoEdit?.config.customCoverUrl || null;
  const videoW = videoEdit?.config.width || detectedDims.width;
  const videoH = videoEdit?.config.height || detectedDims.height;

  // Measure left preview stage so Step 3 displays video in the EXACT same cropped aspect box as Step 1 & Step 2
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageDims({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const videoAspect = useMemo(() => {
    const key = videoEdit?.aspectKey || "1:1";
    if (key === "1:1") return 1;
    if (key === "9:16") return 9 / 16;
    if (key === "16:9") return 16 / 9;
    if (key === "4:5") return 4 / 5;
    if (videoW > 0 && videoH > 0) return videoW / videoH;
    return videoEdit?.aspect && videoEdit.aspect > 0 ? videoEdit.aspect : 9 / 16;
  }, [videoEdit?.aspectKey, videoEdit?.aspect, videoW, videoH]);

  const { videoBoxW, videoBoxH } = useMemo(() => {
    const { width: sw, height: sh } = stageDims;
    if (sw <= 0 || sh <= 0) return { videoBoxW: 510, videoBoxH: 510 };
    if (sw / sh > videoAspect) {
      return { videoBoxW: sh * videoAspect, videoBoxH: sh };
    }
    return { videoBoxW: sw, videoBoxH: sw / videoAspect };
  }, [stageDims, videoAspect]);

  const videoCroppedStyle = useMemo<React.CSSProperties>(() => {
    if (
      !croppedAreaPixels ||
      croppedAreaPixels.width <= 0 ||
      croppedAreaPixels.height <= 0 ||
      videoW <= 0 ||
      videoH <= 0
    ) {
      return { width: "100%", height: "100%", objectFit: "cover" };
    }
    const scale = Math.max(
      videoBoxW / croppedAreaPixels.width,
      videoBoxH / croppedAreaPixels.height
    );
    return {
      position: "absolute",
      left: `${-croppedAreaPixels.x * scale}px`,
      top: `${-croppedAreaPixels.y * scale}px`,
      width: `${videoW * scale}px`,
      height: `${videoH * scale}px`,
      maxWidth: "none",
      maxHeight: "none",
      objectFit: "fill",
    };
  }, [croppedAreaPixels, videoW, videoH, videoBoxW, videoBoxH]);

  const relativeElapsed = Math.max(
    0,
    Math.min(clipDuration, currentTime - trimStart)
  );
  const progressPct =
    clipDuration > 0 ? Math.min(100, (relativeElapsed / clipDuration) * 100) : 0;

  return (
    <div className={styles.captionContent}>
      <div
        ref={stageContainerRef}
        className={`${styles.captionImageContainer} ${
          mediaType === "video" ? styles.captionVideoStage : ""
        }`}
      >
        {mediaType === "image" && finalPreview && (
          <div className={styles.captionImageWrapper}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={finalPreview}
              alt="Xem trước bài viết"
              className={styles.captionImage}
            />
          </div>
        )}
        {mediaType === "video" && mediaPreview && (
          <div
            className={styles.captionVideoCropBox}
            style={{
              width: `${videoBoxW}px`,
              height: `${videoBoxH}px`,
            }}
            onClick={() => {
              const v = videoRef.current;
              if (!v) return;
              if (v.paused) {
                if (v.currentTime < trimStart || (trimEnd > trimStart && v.currentTime >= trimEnd)) {
                  v.currentTime = trimStart;
                }
                v.play().catch(() => {});
              } else {
                v.pause();
              }
            }}
          >
            <video
              ref={videoRef}
              src={mediaPreview}
              loop
              muted={muteOriginalAudio}
              playsInline
              style={videoCroppedStyle}
              onPlay={() => setIsVideoPlaying(true)}
              onPause={() => setIsVideoPlaying(false)}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                const dur = Number.isFinite(v.duration) ? v.duration : 0;
                if (dur > 0) setDetectedVideoDur(dur);
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setDetectedDims({ width: v.videoWidth, height: v.videoHeight });
                }
                // Show exact selected cover frame before user clicks Play
                const initialFrame = coverTime > 0 ? coverTime : trimStart;
                if (initialFrame > 0 && (dur <= 0 || initialFrame < dur)) {
                  v.currentTime = initialFrame;
                  setCurrentTime(initialFrame);
                }
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                setCurrentTime(v.currentTime || 0);
                if (trimEnd > trimStart + 0.5) {
                  if (v.currentTime >= trimEnd || v.currentTime < trimStart - 0.25) {
                    v.currentTime = trimStart;
                    setCurrentTime(trimStart);
                  }
                }
              }}
            />

            {/* Show selected custom cover image when paused */}
            {customCoverUrl && !isVideoPlaying && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={customCoverUrl}
                alt="Ảnh bìa video"
                className={styles.captionCoverOverlay}
              />
            )}

            {!isVideoPlaying && (
              <span className={styles.captionPlayTriangle} aria-hidden="true">
                <svg width="54" height="54" viewBox="0 0 24 24" fill="#ffffff">
                  <path d="M6.5 4.2c0-1.1 1.2-1.8 2.2-1.2l11.6 7.8c.8.5.8 1.8 0 2.4L8.7 21c-1 .6-2.2-.1-2.2-1.2V4.2z" />
                </svg>
              </span>
            )}

            {/* Accurate trimmed-relative duration bar */}
            {clipDuration > 0 && isVideoPlaying && (
              <div
                className={styles.captionTrimProgress}
                onClick={(e) => e.stopPropagation()}
              >
                <span className={styles.captionTrimTime}>
                  {formatDuration(relativeElapsed)} / {formatDuration(clipDuration)}
                </span>
                <div className={styles.captionTrimTrack}>
                  <div
                    className={styles.captionTrimFill}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {mediaPreviews.length > 1 && currentIndex > 0 && (
          <button
            type="button"
            className={`${styles.slideNavBtn} ${styles.slideNavPrev}`}
            aria-label="Ảnh trước"
            onClick={() => onSelectIndex?.(currentIndex - 1)}
          >
            <ChevronLeft size={18} strokeWidth={2.4} />
          </button>
        )}
        {mediaPreviews.length > 1 && currentIndex < mediaPreviews.length - 1 && (
          <button
            type="button"
            className={`${styles.slideNavBtn} ${styles.slideNavNext}`}
            aria-label="Ảnh tiếp theo"
            onClick={() => onSelectIndex?.(currentIndex + 1)}
          >
            <ChevronRight size={18} strokeWidth={2.4} />
          </button>
        )}
        {mediaPreviews.length > 1 && (
          <div className={styles.slideDots}>
            {mediaPreviews.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`${styles.slideDot} ${
                  idx === currentIndex ? styles.slideDotActive : ""
                }`}
                aria-label={`Ảnh ${idx + 1}`}
                onClick={() => onSelectIndex?.(idx)}
              />
            ))}
          </div>
        )}
      </div>
      <div className={styles.captionPanel}>
        <div className={styles.captionUserInfo}>
          <div className={styles.captionAvatar}>
            {user?.profilePicture ? (
              <Image
                src={user.profilePicture}
                alt="avatar"
                width={32}
                height={32}
                unoptimized={
                  user.profilePicture.startsWith("data:") ||
                  user.profilePicture.startsWith("blob:")
                }
                className={styles.captionAvatarImage}
              />
            ) : (
              <span className={styles.captionAvatarFallback}>
                {displayUsername.charAt(0).toUpperCase()}
              </span>
            )}
          </div>
          <span className={styles.captionUsername}>{displayUsername}</span>
        </div>
        <textarea
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Viết chú thích..."
          className={styles.captionTextarea}
          rows={5}
          maxLength={2200}
        />
        <div className={styles.textareaFooter}>
          <button
            type="button"
            className={styles.emojiTriggerBtn}
            aria-label="Chèn biểu tượng cảm xúc"
            onClick={() => setShowEmojiTray((prev) => !prev)}
          >
            <Smile size={20} color="#a3a3a3" className={styles.emojiIcon} />
          </button>
          <span className={styles.captionCounter}>{caption.length}/2,200</span>
        </div>

        {showEmojiTray && (
          <div className={styles.emojiTray}>
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                className={styles.emojiBtn}
                onClick={() => {
                  if (caption.length + em.length <= 2200) {
                    setCaption(`${caption}${em}`);
                  }
                }}
              >
                {em}
              </button>
            ))}
          </div>
        )}

        <div className={styles.captionOptions}>
          <button
            type="button"
            className={styles.captionOption}
            onClick={() => setShowLocationInput((prev) => !prev)}
          >
            <span>{locationText ? `📍 ${locationText}` : "Thêm vị trí"}</span>
            <MapPin size={20} color="#a3a3a3" />
          </button>
          {showLocationInput && (
            <div className={styles.inlineOptionBox}>
              <input
                type="text"
                className={styles.inlineOptionInput}
                placeholder="VD: TP. Hồ Chí Minh, Đà Lạt..."
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                maxLength={80}
              />
            </div>
          )}
          <button
            type="button"
            className={`${styles.captionOption} cursor-pointer`}
            onClick={() => setShowTagPicker((prev) => !prev)}
          >
            <span>
              {taggedUsers.length > 0
                ? `Gắn thẻ mọi người (${taggedUsers.length})`
                : "Gắn thẻ mọi người"}
            </span>
            <UserPlus size={20} color="#a3a3a3" />
          </button>
          {(showTagPicker || taggedUsers.length > 0) && (
            <div className={styles.inlineOptionBox}>
              {taggedUsers.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {taggedUsers.map((t) => (
                    <span
                      key={t._id}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-ig-meta font-medium"
                      style={{
                        backgroundColor: "var(--ig-secondary-background)",
                        color: "var(--ig-primary-text)",
                        border: "1px solid var(--ig-elevated-separator)",
                      }}
                    >
                      <span>@{t.username}</span>
                      <button
                        type="button"
                        aria-label={`Bỏ gắn thẻ ${t.username}`}
                        onClick={() => toggleTagUser(t)}
                        className="cursor-pointer inline-flex items-center"
                        style={{ color: "var(--ig-secondary-text)" }}
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {showTagPicker && (
                <>
                  <input
                    type="text"
                    className={styles.inlineOptionInput}
                    placeholder="Tìm tên người dùng để gắn thẻ..."
                    value={tagQuery}
                    onChange={(e) => setTagQuery(e.target.value)}
                    maxLength={60}
                  />
                  <div
                    className="mt-2 max-h-40 overflow-y-auto rounded-lg"
                    style={{
                      backgroundColor: "var(--ig-secondary-background)",
                      border: "1px solid var(--ig-separator)",
                    }}
                  >
                    {loadingTags ? (
                      <div
                        className="px-3 py-2 text-ig-meta"
                        style={{ color: "var(--ig-secondary-text)" }}
                      >
                        Đang tìm...
                      </div>
                    ) : tagCandidates.length === 0 ? (
                      <div
                        className="px-3 py-2 text-ig-meta"
                        style={{ color: "var(--ig-secondary-text)" }}
                      >
                        Không tìm thấy người dùng phù hợp
                      </div>
                    ) : (
                      tagCandidates.map((cand) => {
                        const selected = taggedUsers.some(
                          (u) => u._id === cand._id
                        );
                        return (
                          <button
                            key={cand._id}
                            type="button"
                            onClick={() => toggleTagUser(cand)}
                            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-ig-meta cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
                            style={{ color: "var(--ig-primary-text)" }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className="w-7 h-7 rounded-full overflow-hidden shrink-0 flex items-center justify-center relative"
                                style={{
                                  backgroundColor: "var(--ig-elevated-background)",
                                }}
                              >
                                {cand.profilePicture ? (
                                  <Image
                                    src={cand.profilePicture}
                                    alt={cand.username}
                                    fill
                                    sizes="28px"
                                    className="object-cover"
                                  />
                                ) : (
                                  <span>
                                    {cand.username.charAt(0).toUpperCase()}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold truncate">
                                  {cand.username}
                                </p>
                                {cand.fullName && (
                                  <p
                                    className="truncate text-ig-micro"
                                    style={{
                                      color: "var(--ig-secondary-text)",
                                    }}
                                  >
                                    {cand.fullName}
                                  </p>
                                )}
                              </div>
                            </div>
                            <span
                              className="text-ig-micro font-semibold shrink-0"
                              style={{
                                color: selected
                                  ? "var(--ig-success)"
                                  : "var(--ig-borderless-button-text)",
                              }}
                            >
                              {selected ? "Đã gắn" : "Gắn thẻ"}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        <div className={styles.shareSection}>
          <span className={styles.shareSectionTitle}>Chia sẻ lên</span>
          <div className={styles.shareOption}>
            <div
              className={
                styles.shareOptionInfo + " flex items-center space-x-2"
              }
            >
              <div className={styles.shareAvatarWrap}>
                {user?.profilePicture ? (
                  <Image
                    src={user.profilePicture}
                    alt={user?.fullName || displayUsername}
                    width={36}
                    height={36}
                    unoptimized={
                      user.profilePicture.startsWith("data:") ||
                      user.profilePicture.startsWith("blob:")
                    }
                    className={styles.shareIcon}
                  />
                ) : (
                  <span className={styles.captionAvatarFallback}>
                    {displayUsername.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
              <div className="flex flex-col">
                <span className="font-medium">
                  {user?.fullName || displayUsername}
                </span>
                <span className="text-ig-body text-gray-500">
                  Facebook • Tùy chỉnh
                </span>
              </div>
            </div>
            <div
              className={`${styles.shareToggle} ${
                isFacebookShareEnabled ? styles.enabled : ""
              }`}
              onClick={() => setIsFacebookShareEnabled(!isFacebookShareEnabled)}
            >
              <div className={styles.shareToggleThumb}></div>
            </div>
          </div>
        </div>

        <button
          type="button"
          className={styles.captionOption}
          onClick={() => setShowAccessibility((prev) => !prev)}
        >
          <span>Trợ năng</span>
          <Accessibility size={20} color="#a3a3a3" />
        </button>
        {showAccessibility && (
          <div className={styles.inlineOptionBox}>
            <input
              type="text"
              className={styles.inlineOptionInput}
              placeholder="Viết văn bản thay thế mô tả nội dung..."
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              maxLength={200}
            />
          </div>
        )}

        <button
          type="button"
          className={styles.captionOption}
          onClick={() => setShowAdvanced((prev) => !prev)}
        >
          <span>Cài đặt nâng cao</span>
          {showAdvanced ? (
            <ChevronDown size={20} color="#a3a3a3" />
          ) : (
            <ChevronRight size={20} color="#a3a3a3" />
          )}
        </button>
        {showAdvanced && (
          <div className={styles.advancedBox}>
            <div className={styles.advancedRow}>
              <span>Ẩn lượt thích và lượt xem</span>
              <div
                className={`${styles.shareToggle} ${
                  hideLikes ? styles.enabled : ""
                }`}
                onClick={() => setHideLikes((prev) => !prev)}
              >
                <div className={styles.shareToggleThumb}></div>
              </div>
            </div>
            <div className={styles.advancedRow}>
              <span>Tắt tính năng bình luận</span>
              <div
                className={`${styles.shareToggle} ${
                  disableComments ? styles.enabled : ""
                }`}
                onClick={() => setDisableComments((prev) => !prev)}
              >
                <div className={styles.shareToggleThumb}></div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
