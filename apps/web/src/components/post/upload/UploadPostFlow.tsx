import { X, ArrowLeft, Plus, Film } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBodyScrollLock } from "@/utils/bodyScrollLock";
import type { ImageAdjustments } from "@/utils/imageFilters";
import styles from "./UploadPost.module.scss";
import DiscardDialog from './DiscardDialog';
import SelectStep from "@/components/post/upload/steps/SelectStep";
import CropStep, { MediaThumb } from "@/components/post/upload/steps/CropStep";
import FilterStep from "@/components/post/upload/steps/FilterStep";
import CaptionStep from "@/components/post/upload/steps/CaptionStep";
import StoryMusicStep, { type StorySlideConfig } from "@/components/post/upload/steps/StoryMusicStep";
import type { StoryMusicTrack } from "@/types/Story";
import type { TagCandidateUser } from "@/services/UserService";

export interface PostVideoEditConfig {
  duration: number;
  width: number;
  height: number;
  trimStart: number;
  trimEnd: number;
  muteOriginalAudio: boolean;
  coverTime: number;
  customCoverUrl?: string | null;
}

export type UploadPostProps = {
  mode?: "post" | "story";
  step: "select" | "crop" | "filter" | "caption" | "storyMusic";
  isVisible: boolean;
  isClosing: boolean;
  handleBack: () => void;
  handleClose: () => void;
  handleNext: () => void;
  mediaType: "image" | "video" | null;
  mediaPreview: string | null;
  mediaPreviews?: string[];
  mediaTypes?: ("image" | "video")[];
  currentIndex?: number;
  onSelectIndex?: (index: number) => void;
  onAddMoreFiles?: (files: FileList | null) => void;
  onRemoveMedia?: (index: number) => void;
  onReorderMedia?: (fromIndex: number, toIndex: number) => void;
  maxItems?: number;
  caption: string;
  setCaption: (value: string) => void;
  taggedUsers?: TagCandidateUser[];
  music?: StoryMusicTrack | null;
  setMusic?: (track: StoryMusicTrack | null) => void;
  setTaggedUsers?: React.Dispatch<React.SetStateAction<TagCandidateUser[]>>;
  handleSubmit: () => void;
  isUploading: boolean;
  username: string | null;
  onSelectFiles: (files: File[]) => void;
  crop?: {
    crop: { x: number; y: number };
    zoom: number;
    aspect: number;
    aspectKey: "original" | "1:1" | "4:5" | "16:9" | "9:16";
    rotation?: number;
    flipH?: boolean;
    setAspect(
      aspect: number,
      key?: "original" | "1:1" | "4:5" | "16:9" | "9:16",
    ): void;
    setCrop: (c: { x: number; y: number }) => void;
    setZoom: (z: number) => void;
    setRotation?: (deg: number) => void;
    setFlipH?: (flip: boolean) => void;
    setCroppedAreaPixels: (area: {
      width: number;
      height: number;
      x: number;
      y: number;
    }) => void;
  };
  videoEdit?: {
    config: PostVideoEditConfig;
    aspectKey?: "original" | "1:1" | "4:5" | "16:9" | "9:16";
    aspect?: number;
    onUpdate: (patch: Partial<PostVideoEditConfig>) => void;
  };
  storyMusic?: {
    slideConfig: StorySlideConfig;
    onUpdateSlideConfig: (patch: Partial<StorySlideConfig>) => void;
    onApplyMusicToAllSlides?: (config: StorySlideConfig) => void;
    musicList: StoryMusicTrack[];
    loadingMusic: boolean;
    aspect: number;
    stageSize?: { width: number; height: number } | null;
  };
  cropStageSize?: { width: number; height: number } | null;
  edit?: {
    filterId: string;
    setFilterId: (id: string) => void;
    filterStrength: number;
    setFilterStrength: (value: number) => void;
    adjustments: ImageAdjustments;
    setAdjustment: (key: keyof ImageAdjustments, value: number) => void;
    resetAdjustments: () => void;
  };
  isProcessingCrop?: boolean;
  isProcessingEdit?: boolean;
  cropError?: string;
  croppedMediaPreview?: string | null;
  editedMediaPreview?: string | null;
  croppedAreaPixels?: {
    width: number;
    height: number;
    x: number;
    y: number;
  } | null;
};

export default function UploadPostUi(props: UploadPostProps) {
  useBodyScrollLock(true);
  const addInput = useRef<HTMLInputElement>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [panelWidth, setPanelWidth] = useState(340);
  const [discardIntent, setDiscardIntent] = useState<"close" | "back" | null>(
    null,
  );

  const isStory = props.mode === "story";
  const stepToRender = props.step;
  const isBusy = Boolean(
    props.isProcessingCrop || props.isProcessingEdit || props.isUploading,
  );
  const hasDraft = stepToRender !== "select";

  const requestClose = useCallback(() => {
    if (isBusy) return;
    if (hasDraft) {
      setDiscardIntent("close");
    } else {
      props.handleClose();
    }
  }, [isBusy, hasDraft, props]);

  const requestBack = useCallback(() => {
    if (isBusy) return;
    if (stepToRender === "crop") {
      setDiscardIntent("back");
    } else {
      props.handleBack();
    }
  }, [isBusy, stepToRender, props]);

  const confirmDiscard = () => {
    const intent = discardIntent;
    setDiscardIntent(null);
    if (intent === "back") {
      props.handleBack();
    } else {
      props.handleClose();
    }
  };

  useEffect(() => {
    const checkViewport = () => {
      setIsMobile(window.innerWidth <= 768);
      setPanelWidth(window.innerWidth <= 960 ? 300 : 340);
    };
    checkViewport();
    window.addEventListener("resize", checkViewport);
    return () => window.removeEventListener("resize", checkViewport);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isBusy) return;
      if (discardIntent) {
        setDiscardIntent(null);
      } else {
        requestClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBusy, discardIntent, requestClose]);

  const getModalClasses = () => {
    const baseClasses = [styles.modal];

    if (props.isVisible && !props.isClosing) {
      baseClasses.push(styles.modalVisible);
    }

    switch (stepToRender) {
      case "select":
        baseClasses.push(styles.stepSelect);
        break;
      case "crop":
        baseClasses.push(styles.stepCrop);
        break;
      case "filter":
        baseClasses.push(styles.stepFilter);
        break;
      case "caption":
      case "storyMusic":
        baseClasses.push(styles.stepCaption);
        break;
    }

    return baseClasses.join(" ");
  };

  return (
    <div
      className={`${styles.modalOverlay} ${
        props.isVisible && !props.isClosing ? styles.visible : ""
      } ${props.isClosing ? styles.closing : ""}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          requestClose();
        }
      }}
    >
      {/* Close button fixed at top right of overlay */}
      {!isMobile && (
        <button
          type="button"
          onClick={requestClose}
          disabled={isBusy}
          className={styles.overlayCloseButton}
          style={{ position: "fixed", top: 20, right: 24, zIndex: 100 }}
          aria-label="Đóng"
        >
          <X size={28} />
        </button>
      )}
      <div
        className={getModalClasses()}
        style={
          !isMobile && stepToRender === "crop" && props.cropStageSize
            ? {
                width: `${props.cropStageSize.width}px`,
                height: `${Math.max(props.cropStageSize.height, 260) + 42}px`,
              }
            : !isMobile &&
                stepToRender === "storyMusic" &&
                props.storyMusic?.stageSize
              ? {
                  width: `${props.storyMusic.stageSize.width + panelWidth}px`,
                  height: `${Math.max(props.storyMusic.stageSize.height, 340) + 42}px`,
                }
              : undefined
        }
        role="dialog"
        aria-modal="true"
        aria-label={isStory ? "Tạo tin mới" : "Tạo bài viết mới"}
      >
        {/* Header */}
        <div className={styles.header}>
          {stepToRender === "select" && isMobile && (
            <button
              type="button"
              onClick={requestClose}
              className={styles.closeButtonMobile}
              aria-label="Đóng"
            >
              <X size={22} />
            </button>
          )}
          {stepToRender !== "select" ? (
            <button
              type="button"
              onClick={requestBack}
              disabled={isBusy}
              aria-label="Quay lại"
              className={styles.backButton}
            >
              <ArrowLeft size={22} />
            </button>
          ) : (
            <div className={styles.headerSpacer} />
          )}
          <h2 key={stepToRender} className={styles.headerTitle}>
            {stepToRender === "select" &&
              (isStory ? "Tạo tin mới" : "Tạo bài viết mới")}
            {stepToRender === "crop" && "Cắt"}
            {stepToRender === "filter" && "Chỉnh sửa"}
            {stepToRender === "caption" && "Tạo bài viết mới"}
            {stepToRender === "storyMusic" && "Tạo tin mới"}
          </h2>
          {stepToRender === "caption" || stepToRender === "storyMusic" ? (
            <button
              type="button"
              onClick={props.handleSubmit}
              disabled={props.isUploading}
              className={styles.shareButton}
            >
              {props.isUploading ? "Đang đăng..." : "Chia sẻ"}
            </button>
          ) : stepToRender === "crop" || stepToRender === "filter" ? (
            <button
              type="button"
              onClick={props.handleNext}
              className={styles.nextButton}
              disabled={isBusy}
            >
              {props.isProcessingCrop || props.isProcessingEdit
                ? "Đang xử lý..."
                : "Tiếp"}
            </button>
          ) : (
            <div className={styles.headerSpacer} />
          )}
        </div>

        {/* Step stage wrapper for smooth crossfade/glide transitions */}
        <div key={stepToRender} className={styles.stepStage}>
          {stepToRender === "select" && (
            <SelectStep onSelectFiles={props.onSelectFiles} isMobile={isMobile} />
          )}
          {props.cropError && (
            <p role="alert" className={styles.cropError}>
              {props.cropError}
            </p>
          )}
          {stepToRender === "crop" && (
            <CropStep
              key={`${props.currentIndex ?? 0}-${props.mediaPreview || "crop-stage"}`}
              mediaType={props.mediaType}
              mediaPreview={props.mediaPreview}
              mediaPreviews={props.mediaPreviews}
              mediaTypes={props.mediaTypes}
              currentIndex={props.currentIndex}
              onSelectIndex={props.onSelectIndex}
              onAddMoreFiles={props.onAddMoreFiles}
              onRemoveMedia={props.onRemoveMedia}
              onReorderMedia={props.onReorderMedia}
              maxItems={props.maxItems}
              crop={props.crop}
              videoEdit={props.videoEdit}
              croppedAreaPixels={props.croppedAreaPixels}
              includeVerticalRatio={isStory || props.mediaType === "video"}
            />
          )}
          {isMobile && stepToRender === "crop" && (
            <section className={styles.library} aria-label="Ảnh và video đã chọn">
              <div className={styles.libraryHeader}>
                <strong>Đã chọn ({props.mediaPreviews?.length})</strong>
                {(props.mediaPreviews?.length ?? 0) < (props.maxItems ?? 10) && (
                  <button type="button" disabled={isBusy} aria-label="Thêm vào thư viện"
                    onClick={() => addInput.current?.click()}>
                    <Plus size={18} aria-hidden /> Thêm
                  </button>
                )}
                <input ref={addInput} type="file" accept="image/*,video/*" multiple hidden
                  onChange={({ currentTarget }) => {
                    if (currentTarget.files?.length) props.onAddMoreFiles?.(currentTarget.files);
                    currentTarget.value = "";
                  }} />
              </div>
              <div className={styles.mediaGrid}>
                {props.mediaPreviews?.map((src, index) => (
                  <button key={src} type="button" disabled={isBusy}
                    aria-label={`Xem ${props.mediaTypes?.[index] === "video" ? "video" : "ảnh"} ${index + 1}`}
                    aria-pressed={index === props.currentIndex}
                    onClick={() => props.onSelectIndex?.(index)}>
                    <MediaThumb src={src} video={props.mediaTypes?.[index] === "video"} />
                    {props.mediaTypes?.[index] === "video" && <Film size={16} aria-hidden />}
                    <span>{index + 1}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {stepToRender === "filter" && (
            <FilterStep
              mediaType={props.mediaType}
              mediaPreview={props.mediaPreview}
              mediaPreviews={props.mediaPreviews}
              currentIndex={props.currentIndex}
              onSelectIndex={props.onSelectIndex}
              edit={props.edit}
              videoEdit={props.videoEdit}
              croppedAreaPixels={props.croppedAreaPixels}
              croppedMediaPreview={props.croppedMediaPreview}
            />
          )}
          {stepToRender === "caption" && (
            <CaptionStep
              mediaType={props.mediaType}
              mediaPreview={props.mediaPreview}
              mediaPreviews={props.mediaPreviews}
              currentIndex={props.currentIndex}
              onSelectIndex={props.onSelectIndex}
              edit={props.edit}
              videoEdit={props.videoEdit}
              croppedAreaPixels={props.croppedAreaPixels}
              username={props.username}
              caption={props.caption}
              setCaption={props.setCaption}
              taggedUsers={props.taggedUsers}
              music={props.music}
              setMusic={props.setMusic}
              setTaggedUsers={props.setTaggedUsers}
              handleSubmit={props.handleSubmit}
              isUploading={props.isUploading}
              croppedMediaPreview={props.croppedMediaPreview}
              editedMediaPreview={props.editedMediaPreview}
            />
          )}
          {stepToRender === "storyMusic" && props.storyMusic && (
            <StoryMusicStep
              mediaType={props.mediaType}
              mediaPreview={props.mediaPreview}
              mediaPreviews={props.mediaPreviews}
              mediaTypes={props.mediaTypes}
              currentIndex={props.currentIndex}
              onSelectIndex={props.onSelectIndex}
              username={props.username}
              croppedMediaPreview={props.croppedMediaPreview}
              slideConfig={props.storyMusic.slideConfig}
              onUpdateSlideConfig={props.storyMusic.onUpdateSlideConfig}
              onApplyMusicToAllSlides={props.storyMusic.onApplyMusicToAllSlides}
              musicList={props.storyMusic.musicList}
              loadingMusic={props.storyMusic.loadingMusic}
              aspect={props.storyMusic.aspect}
              stageSize={props.storyMusic.stageSize}
            />
          )}
        </div>
      </div>

      {discardIntent && (
        <DiscardDialog isStory={isStory} onConfirm={confirmDiscard} onCancel={() => setDiscardIntent(null)} />
      )}
    </div>
  );
}
