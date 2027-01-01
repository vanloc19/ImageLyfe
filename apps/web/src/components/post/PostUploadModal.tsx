"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { enqueue, legacy, backgroundUpload } from '@/upload/engine';
import { originalAspect, previewSrcToFile, REEL_LIMIT, reelTrim, validatePostFiles } from '@/upload/policy';
import { createPost } from "@/services/PostService";
import type { TagCandidateUser } from "@/services/UserService";
import UploadPostUi, { type PostVideoEditConfig } from "@/components/post/upload/UploadPostFlow";
import type { StoryMusicTrack } from "@/types/Story";
import LoadingComponent, { SUCCESS_HOLD_MS } from "@/components/common/LoadingOverlay";
import { cropImageFromPixels } from "@/utils/cropImageFromPixels";
import { optimizeVideoForUpload } from "@/utils/videoOptimize";
import { POST_CREATED_EVENT, usePostContext } from "@/contexts/PostContext";
import { getSessionUsername } from "@/utils/authSession";
import type { Post } from "@/types/Home";
import {
  DEFAULT_ADJUSTMENTS,
  renderEditedImage,
  type ImageAdjustments,
} from "@/utils/imageFilters";

export interface CreatePostModalProps {
  onClose: () => void;
  username?: string;
  onPostCreated?: () => void;
}

type AspectKey = "original" | "1:1" | "4:5" | "16:9" | "9:16";

const MAX_CAROUSEL_ITEMS = 10;

function createDefaultVideoConfig(
  meta?: { width: number; height: number; duration: number } | null
): PostVideoEditConfig {
  const dur = meta && meta.duration > 0 ? meta.duration : 0;
  return {
    duration: dur,
    width: meta?.width || 0,
    height: meta?.height || 0,
    trimStart: 0,
    trimEnd: Math.min(dur, REEL_LIMIT),
    muteOriginalAudio: false,
    coverTime: dur > 1 ? Math.min(1, dur * 0.15) : 0,
  };
}

function measureMediaMeta(
  src: string,
  mediaType: "image" | "video"
): Promise<{ width: number; height: number; duration: number } | null> {
  return new Promise((resolve) => {
    if (mediaType === "video") {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.muted = true;
      const done = () => {
        resolve({
          width: video.videoWidth || 0,
          height: video.videoHeight || 0,
          duration: Number.isFinite(video.duration) ? video.duration : 0,
        });
      };
      video.onloadedmetadata = done;
      video.onerror = () => resolve(null);
      video.src = src;
      return;
    }
    const img = new window.Image();
    img.onload = () => {
      resolve(
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight, duration: 0 }
          : null
      );
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function computeDefaultCropArea(
  src: string,
  targetAspect: number,
  rotation = 0
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const swap = ((rotation % 360) + 360) % 360 === 90 || ((rotation % 360) + 360) % 360 === 270;
      const nw = swap ? img.naturalHeight : img.naturalWidth;
      const nh = swap ? img.naturalWidth : img.naturalHeight;
      if (!nw || !nh) {
        resolve(null);
        return;
      }
      const safeAspect = targetAspect > 0 ? targetAspect : nw / nh;
      const natAspect = nw / nh;
      if (natAspect > safeAspect) {
        const w = Math.max(1, Math.round(nh * safeAspect));
        resolve({ x: Math.round((nw - w) / 2), y: 0, width: w, height: nh });
      } else {
        const h = Math.max(1, Math.round(nw / safeAspect));
        resolve({ x: 0, y: Math.round((nh - h) / 2), width: nw, height: h });
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function moveItem<T>(arr: T[], from: number, to: number): T[] {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= arr.length ||
    to >= arr.length
  ) {
    return arr;
  }
  const next = [...arr];
  const [picked] = next.splice(from, 1);
  next.splice(to, 0, picked);
  return next;
}

export default function UploadPost({
  onClose,
  onPostCreated,
}: CreatePostModalProps) {
  const { prependPost } = usePostContext();
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [step, setStep] = useState<"select" | "crop" | "filter" | "caption">(
    "select"
  );
  const [mediaPreviews, setMediaPreviews] = useState<string[]>([]);
  const [mediaTypes, setMediaTypes] = useState<("image" | "video")[]>([]);
  const [caption, setCaption] = useState("");
  const [taggedUsers, setTaggedUsers] = useState<TagCandidateUser[]>([]);
  const [music, setMusic] = useState<StoryMusicTrack | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const filesRef = useRef<File[]>([]);
  const createdUrlsRef = useRef<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Per-slide crop & orientation state
  const [crops, setCrops] = useState<{ x: number; y: number }[]>([]);
  const [zooms, setZooms] = useState<number[]>([]);
  const [aspects, setAspects] = useState<number[]>([]);
  const [aspectKeys, setAspectKeys] = useState<AspectKey[]>([]);
  const [rotations, setRotations] = useState<number[]>([]);
  const [flipHs, setFlipHs] = useState<boolean[]>([]);
  const [videoEditConfigs, setVideoEditConfigs] = useState<PostVideoEditConfig[]>(
    []
  );

  const [isProcessingCrop, setIsProcessingCrop] = useState(false);
  const [isProcessingEdit, setIsProcessingEdit] = useState(false);
  const cropInFlight = useRef(false);
  const [cropError, setCropError] = useState("");
  const [croppedAreaPixelsArr, setCroppedAreaPixelsArr] = useState<
    ({
      width: number;
      height: number;
      x: number;
      y: number;
    } | null)[]
  >([]);
  const [croppedMediaPreviews, setCroppedMediaPreviews] = useState<
    (string | null)[]
  >([]);
  const [editedMediaPreviews, setEditedMediaPreviews] = useState<
    (string | null)[]
  >([]);

  // Per-slide Step 3 edits (filter preset, strength, 6 adjustments)
  const [filterIds, setFilterIds] = useState<string[]>([]);
  const [filterStrengths, setFilterStrengths] = useState<number[]>([]);
  const [adjustmentsArr, setAdjustmentsArr] = useState<ImageAdjustments[]>([]);

  const [showLoading, setShowLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<
    "uploading" | "success" | "error" | null
  >(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [showUi, setShowUi] = useState(true);

  const username =
    typeof window !== "undefined" ? getSessionUsername() : null;

  const [isVisible, setIsVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const revokeAllCreatedUrls = useCallback(() => {
    createdUrlsRef.current.forEach((u) => {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // Ignore already revoked URLs
      }
    });
    createdUrlsRef.current = [];
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsVisible(true);
    }, 10);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    return () => {
      revokeAllCreatedUrls();
    };
  }, [revokeAllCreatedUrls]);

  const handleCloseLoading = useCallback(() => {
    if (uploadStatus === "uploading") return;
    setShowLoading(false);
    const wasSuccess = uploadStatus === "success";
    setUploadStatus(null);
    if (wasSuccess) {
      onPostCreated?.();
      onClose();
    } else {
      setShowUi(true);
    }
  }, [uploadStatus, onPostCreated, onClose]);

  // Auto-close smoothly after publishing succeeds — ZERO page reload!
  useEffect(() => {
    if (uploadStatus === "success") {
      const timer = setTimeout(() => {
        setShowLoading(false);
        setUploadStatus(null);
        onPostCreated?.();
        onClose();
      }, SUCCESS_HOLD_MS);
      return () => clearTimeout(timer);
    }
  }, [uploadStatus, onPostCreated, onClose]);

  useEffect(() => {
    if (!selectedFiles.length) return;
    const validFiles = selectedFiles
      .filter((file) => {
        const fileType = file.type.split("/")[0];
        if (fileType !== "image" && fileType !== "video") {
          alert("Chỉ hỗ trợ tệp hình ảnh hoặc video");
          return false;
        }
        return true;
      })
      .slice(0, MAX_CAROUSEL_ITEMS);

    if (validFiles.length === 0) return;
    revokeAllCreatedUrls();
    const previews = validFiles.map((file) => {
      const url = URL.createObjectURL(file);
      createdUrlsRef.current.push(url);
      return url;
    });
    const types = validFiles.map(
      (file) => file.type.split("/")[0] as "image" | "video"
    );
    let cancelled = false;
    Promise.all(previews.map((src, idx) => measureMediaMeta(src, types[idx]))).then(measuredMetas => {
      if (cancelled) return;
      const initialAspectKeys: AspectKey[] = validFiles.map(() => "original");
      const initialAspects: number[] = measuredMetas.map(originalAspect);
      filesRef.current = validFiles;
      setMediaPreviews(previews);
      setMediaTypes(types);
      setCurrentIndex(0);
      setStep("crop");
      setCrops(validFiles.map(() => ({ x: 0, y: 0 })));
      setZooms(Array(validFiles.length).fill(1));
      setAspects(initialAspects);
      setAspectKeys(initialAspectKeys);
      setRotations(Array(validFiles.length).fill(0));
      setFlipHs(Array(validFiles.length).fill(false));
      setVideoEditConfigs(measuredMetas.map((m) => createDefaultVideoConfig(m)));
      setCropError("");
      setCroppedAreaPixelsArr(Array(validFiles.length).fill(null));
      setCroppedMediaPreviews(Array(validFiles.length).fill(null));
      setEditedMediaPreviews(Array(validFiles.length).fill(null));
      setFilterIds(Array(validFiles.length).fill("original"));
      setFilterStrengths(Array(validFiles.length).fill(100));
      setAdjustmentsArr(validFiles.map(() => ({ ...DEFAULT_ADJUSTMENTS })));
    });
    return () => { cancelled = true; };
  }, [selectedFiles, revokeAllCreatedUrls]);

  const handleAddMoreFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = MAX_CAROUSEL_ITEMS - filesRef.current.length;
    if (remaining <= 0) return;

    const validFiles = Array.from(files)
      .filter((file) => {
        const fileType = file.type.split("/")[0];
        if (fileType !== "image" && fileType !== "video") {
          alert("Chỉ hỗ trợ tệp hình ảnh hoặc video");
          return false;
        }
        return true;
      })
      .slice(0, remaining);

    if (validFiles.length === 0) return;
    const newPreviews = validFiles.map((file) => {
      const url = URL.createObjectURL(file);
      createdUrlsRef.current.push(url);
      return url;
    });
    const newTypes = validFiles.map(
      (file) => file.type.split("/")[0] as "image" | "video"
    );
    const measuredMetas = await Promise.all(
      newPreviews.map((src, idx) => measureMediaMeta(src, newTypes[idx]))
    );
    const nextKeys: AspectKey[] = validFiles.map(() => "original");
    const nextAspects: number[] = measuredMetas.map(originalAspect);
    const startIndex = filesRef.current.length;

    filesRef.current = [...filesRef.current, ...validFiles];
    setMediaPreviews((prev) => [...prev, ...newPreviews]);
    setMediaTypes((prev) => [...prev, ...newTypes]);
    setCrops((prev) => [
      ...prev,
      ...Array.from({ length: validFiles.length }, () => ({ x: 0, y: 0 })),
    ]);
    setZooms((prev) => [...prev, ...Array(validFiles.length).fill(1)]);
    setAspects((prev) => [...prev, ...nextAspects]);
    setAspectKeys((prev) => [...prev, ...nextKeys]);
    setRotations((prev) => [...prev, ...Array(validFiles.length).fill(0)]);
    setFlipHs((prev) => [...prev, ...Array(validFiles.length).fill(false)]);
    setVideoEditConfigs((prev) => [
      ...prev,
      ...measuredMetas.map((m) => createDefaultVideoConfig(m)),
    ]);
    setCroppedAreaPixelsArr((prev) => [
      ...prev,
      ...Array(validFiles.length).fill(null),
    ]);
    setCroppedMediaPreviews((prev) => [
      ...prev,
      ...Array(validFiles.length).fill(null),
    ]);
    setEditedMediaPreviews((prev) => [
      ...prev,
      ...Array(validFiles.length).fill(null),
    ]);
    setFilterIds((prev) => [...prev, ...Array(validFiles.length).fill("original")]);
    setFilterStrengths((prev) => [
      ...prev,
      ...Array(validFiles.length).fill(100),
    ]);
    setAdjustmentsArr((prev) => [
      ...prev,
      ...Array.from({ length: validFiles.length }, () => ({
        ...DEFAULT_ADJUSTMENTS,
      })),
    ]);
    setCurrentIndex(startIndex);
  };

  const handleRemoveMedia = (index: number) => {
    if (filesRef.current.length <= 1) return;
    filesRef.current = filesRef.current.filter((_, i) => i !== index);
    setMediaPreviews((prev) => prev.filter((_, i) => i !== index));
    setMediaTypes((prev) => prev.filter((_, i) => i !== index));
    setCrops((prev) => prev.filter((_, i) => i !== index));
    setZooms((prev) => prev.filter((_, i) => i !== index));
    setAspects((prev) => prev.filter((_, i) => i !== index));
    setAspectKeys((prev) => prev.filter((_, i) => i !== index));
    setRotations((prev) => prev.filter((_, i) => i !== index));
    setFlipHs((prev) => prev.filter((_, i) => i !== index));
    setVideoEditConfigs((prev) => prev.filter((_, i) => i !== index));
    setCroppedAreaPixelsArr((prev) => prev.filter((_, i) => i !== index));
    setCroppedMediaPreviews((prev) => prev.filter((_, i) => i !== index));
    setEditedMediaPreviews((prev) => prev.filter((_, i) => i !== index));
    setFilterIds((prev) => prev.filter((_, i) => i !== index));
    setFilterStrengths((prev) => prev.filter((_, i) => i !== index));
    setAdjustmentsArr((prev) => prev.filter((_, i) => i !== index));
    setCurrentIndex((prev) =>
      Math.max(0, Math.min(prev > index ? prev - 1 : prev, filesRef.current.length - 1))
    );
  };

  const handleReorderMedia = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= filesRef.current.length ||
        toIndex >= filesRef.current.length
      ) {
        return;
      }

      filesRef.current = moveItem(filesRef.current, fromIndex, toIndex);
      setMediaPreviews((prev) => moveItem(prev, fromIndex, toIndex));
      setMediaTypes((prev) => moveItem(prev, fromIndex, toIndex));
      setCrops((prev) => moveItem(prev, fromIndex, toIndex));
      setZooms((prev) => moveItem(prev, fromIndex, toIndex));
      setAspects((prev) => moveItem(prev, fromIndex, toIndex));
      setAspectKeys((prev) => moveItem(prev, fromIndex, toIndex));
      setRotations((prev) => moveItem(prev, fromIndex, toIndex));
      setFlipHs((prev) => moveItem(prev, fromIndex, toIndex));
      setVideoEditConfigs((prev) => moveItem(prev, fromIndex, toIndex));
      setCroppedAreaPixelsArr((prev) => moveItem(prev, fromIndex, toIndex));
      setCroppedMediaPreviews((prev) => moveItem(prev, fromIndex, toIndex));
      setEditedMediaPreviews((prev) => moveItem(prev, fromIndex, toIndex));
      setFilterIds((prev) => moveItem(prev, fromIndex, toIndex));
      setFilterStrengths((prev) => moveItem(prev, fromIndex, toIndex));
      setAdjustmentsArr((prev) => moveItem(prev, fromIndex, toIndex));

      setCurrentIndex((prev) => {
        if (prev === fromIndex) return toIndex;
        if (fromIndex < prev && prev <= toIndex) return prev - 1;
        if (toIndex <= prev && prev < fromIndex) return prev + 1;
        return prev;
      });
    },
    []
  );

  const handleClose = () => {
    if (isUploading || uploadStatus === "uploading") return;
    setIsClosing(true);
    setTimeout(() => {
      onClose();
    }, 180);
  };

  const handleCropChange = (crop: { x: number; y: number }) => {
    setCrops((prev) => prev.map((c, i) => (i === currentIndex ? crop : c)));
  };
  const handleZoomChange = (zoom: number) => {
    setZooms((prev) => prev.map((z, i) => (i === currentIndex ? zoom : z)));
  };
  const handleRotationChange = (deg: number) => {
    setRotations((prev) => prev.map((r, i) => (i === currentIndex ? deg : r)));
  };
  const handleFlipHChange = (flip: boolean) => {
    setFlipHs((prev) => prev.map((f, i) => (i === currentIndex ? flip : f)));
  };
  const handleAspectChange = (aspect: number, key?: AspectKey) => {
    setAspects((prev) =>
      prev.map((value, i) => (i === currentIndex ? aspect : value))
    );
    if (key) {
      setAspectKeys((prev) =>
        prev.map((value, i) => (i === currentIndex ? key : value))
      );
    }
  };
  const handleCroppedAreaPixels = (area: {
    width: number;
    height: number;
    x: number;
    y: number;
  }) => {
    setCroppedAreaPixelsArr((prev) =>
      prev.map((a, i) => (i === currentIndex ? area : a))
    );
  };

  const handleUpdateVideoEdit = useCallback(
    (patch: Partial<PostVideoEditConfig>) => {
      setVideoEditConfigs((prev) =>
        prev.map((cfg, i) => {
          if (i !== currentIndex) return cfg;
          const next = { ...cfg, ...patch };
          return { ...next, ...reelTrim(next.trimStart, next.trimEnd, 'start') };
        })
      );
    },
    [currentIndex]
  );

  const handleSelectFilter = (id: string) => {
    setFilterIds((prev) =>
      prev.map((val, i) => (i === currentIndex ? id : val))
    );
    if (id !== "original" && (filterStrengths[currentIndex] ?? 100) === 0) {
      setFilterStrengths((prev) =>
        prev.map((val, i) => (i === currentIndex ? 100 : val))
      );
    }
  };

  const handleSetFilterStrength = (value: number) => {
    setFilterStrengths((prev) =>
      prev.map((val, i) => (i === currentIndex ? value : val))
    );
  };

  const handleSetAdjustment = (key: keyof ImageAdjustments, value: number) => {
    setAdjustmentsArr((prev) =>
      prev.map((adj, i) => (i === currentIndex ? { ...adj, [key]: value } : adj))
    );
  };

  const handleResetAdjustments = () => {
    setAdjustmentsArr((prev) =>
      prev.map((adj, i) =>
        i === currentIndex ? { ...DEFAULT_ADJUSTMENTS } : adj
      )
    );
  };

  const handleNext = async () => {
    if (step === "crop") {
      if (cropInFlight.current) return;
      cropInFlight.current = true;
      setIsProcessingCrop(true);
      setCropError("");
      try {
        const nextCropped = await Promise.all(
          mediaPreviews.map(async (src, idx) => {
            if (mediaTypes[idx] !== "image") return null;
            const rot = rotations[idx] || 0;
            const flip = Boolean(flipHs[idx]);
            let area = croppedAreaPixelsArr[idx];
            if (!area) {
              const targetAsp =
                aspectKeys[idx] === "original" ? 0 : aspects[idx] || 1;
              area = await computeDefaultCropArea(src, targetAsp, rot);
            }
            if (!area) return src;
            return cropImageFromPixels(src, area, {
              rotation: rot,
              flipH: flip,
            });
          })
        );
        setCroppedMediaPreviews(nextCropped);
        setStep("filter");
        setCurrentIndex(0);
      } catch {
        setCropError("Không thể cắt ảnh. Vui lòng thử lại.");
      } finally {
        cropInFlight.current = false;
        setIsProcessingCrop(false);
      }
    } else if (step === "filter") {
      if (isProcessingEdit) return;
      setIsProcessingEdit(true);
      setCropError("");
      try {
        const nextEdited = await Promise.all(
          mediaPreviews.map(async (src, idx) => {
            if (mediaTypes[idx] !== "image") return null;
            const baseSrc = croppedMediaPreviews[idx] || src;
            return renderEditedImage(
              baseSrc,
              filterIds[idx] || "original",
              filterStrengths[idx] ?? 100,
              adjustmentsArr[idx] || DEFAULT_ADJUSTMENTS
            );
          })
        );
        setEditedMediaPreviews(nextEdited);
        setStep("caption");
        setCurrentIndex(0);
      } catch {
        setCropError("Không thể áp dụng chỉnh sửa ảnh. Vui lòng thử lại.");
      } finally {
        setIsProcessingEdit(false);
      }
    }
  };

  const handleBack = () => {
    if (cropInFlight.current || isProcessingEdit) return;
    setCropError("");
    if (step === "caption") {
      setStep("filter");
      setCurrentIndex(0);
    } else if (step === "filter") {
      setStep("crop");
      setCurrentIndex(0);
    } else {
      revokeAllCreatedUrls();
      setSelectedFiles([]);
      setStep("select");
      setMediaPreviews([]);
      setMediaTypes([]);
      setVideoEditConfigs([]);
      filesRef.current = [];
    }
  };

  const submission = useRef<{key:string;id:string} | null>(null);
  const handleSubmit = async () => {
    if (isUploading) return;
    if (!filesRef.current.length) {
      alert("Vui lòng chọn file");
      return;
    }
    try {
      setIsUploading(true);
      setUploadStatus("uploading");
      setShowUi(false);
      setShowLoading(true);
      if (!legacy) {
        // Music is offered for photo posts only; video posts keep their own sound.
        const musicId = mediaTypes.every((t) => t === 'image') ? music?._id : undefined;
        const data = { caption, taggedUsers: taggedUsers.map(u => u._id), ...(musicId ? { musicId } : {}) };
        const edits = videoEditConfigs.map((cfg, i) => {
          const area = croppedAreaPixelsArr[i];
          const cropped = area && cfg.width && cfg.height && (area.x > 2 || area.y > 2 || area.width < cfg.width - 4 || area.height < cfg.height - 4);
          return { trimStart: cfg.trimStart, trimEnd: cfg.trimEnd, muteAudio: cfg.muteOriginalAudio,
            coverTime: cfg.coverTime, customCoverUrl: cfg.customCoverUrl, cropArea: cropped ? area : null };
        });
        const key = JSON.stringify([mediaPreviews, data, edits, filterIds, filterStrengths, adjustmentsArr, croppedAreaPixelsArr, rotations, flipHs]);
        if (submission.current?.key !== key) submission.current = { key, id: crypto.randomUUID() };
        const files = await Promise.all(filesRef.current.map((file, i) => {
          const src = editedMediaPreviews[i] || croppedMediaPreviews[i];
          return mediaTypes[i] === 'image' && src ? previewSrcToFile(src, `photo_${i}`) : file;
        }));
        validatePostFiles(files, videoEditConfigs);
        const ticket = await enqueue({ purpose: 'post', id: submission.current.id, files, data, edits }, true);
        backgroundUpload('post', [ticket.completion], onPostCreated, [submission.current.id], true);
        onClose();
        return;
      }
      validatePostFiles(filesRef.current, videoEditConfigs);
      const formData = new FormData();
      const videoPosterDataUrls: (string | null)[] = [];
      const videoDurations: number[] = [];

      for (let i = 0; i < filesRef.current.length; i++) {
        const rawFile = filesRef.current[i];
        const finalPreview =
          mediaTypes[i] === "image"
            ? editedMediaPreviews[i] || croppedMediaPreviews[i]
            : null;
        if (finalPreview) {
          const baseName = rawFile.name.replace(/\.[^.]+$/, "") || `photo_${i + 1}`;
          const editedFile = await previewSrcToFile(finalPreview, baseName);
          formData.append("files", editedFile);
        } else if (mediaTypes[i] === "video") {
          // Client-side 720p H.264/AAC faststart + poster capture (R2 stores raw file, no Cloudinary transforms).
          const cfg = videoEditConfigs[i];
          const area = croppedAreaPixelsArr[i];
          const hasRealVideoDims = Boolean(cfg && cfg.width > 0 && cfg.height > 0);
          const isCropped =
            hasRealVideoDims && Boolean(area) &&
            (area!.x > 2 || area!.y > 2 || area!.width < cfg.width - 4 || area!.height < cfg.height - 4);
          const optimized = await optimizeVideoForUpload(rawFile, {
            trimStart: cfg?.trimStart || 0,
            trimEnd: cfg?.trimEnd || 0,
            muteAudio: Boolean(cfg?.muteOriginalAudio),
            cropArea: isCropped ? area : null,
          });
          videoPosterDataUrls[i] = optimized.posterDataUrl || null;
          videoDurations[i] = optimized.duration || cfg?.duration || 0;
          formData.append("files", optimized.file);
        } else {
          formData.append("files", rawFile);
        }
      }

      const serializedVideoOptions = mediaTypes.map((kind, i) => {
        if (kind !== "video") return null;
        const cfg = videoEditConfigs[i];
        if (!cfg) return null;
        return {
          duration: videoDurations[i] || cfg.duration,
          trimStart: 0,
          trimEnd: 0,
          muteOriginalAudio: false,
          coverTime: Number(cfg.coverTime.toFixed(2)),
          customCoverDataUrl: cfg.customCoverUrl || null,
          posterDataUrl: videoPosterDataUrls[i] || null,
          // Trim/crop/mute are already baked into the uploaded file by optimizeVideoForUpload.
          aspectKey: aspectKeys[i] || "original",
          cropArea: null,
        };
      });
      if (serializedVideoOptions.some(Boolean)) {
        formData.append("videoOptions", JSON.stringify(serializedVideoOptions));
      }

      formData.append("caption", caption);
      if (music && mediaTypes.every((t) => t === "image")) formData.append("musicId", music._id);
      formData.append("type", mediaTypes[0] || "image");
      if (taggedUsers.length > 0) {
        formData.append(
          "taggedUsers",
          JSON.stringify(taggedUsers.map((u) => u._id))
        );
      }
      const createdRes = await createPost(formData);
      const createdPost = createdRes?.post as Post | undefined;
      if (createdPost?._id) {
        prependPost(createdPost);
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(POST_CREATED_EVENT, { detail: createdPost })
          );
        }
      }
      setUploadStatus("success");
    } catch (error) {
      setUploadStatus("error");
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Đăng bài thất bại. Vui lòng thử lại sau."
      );
      setShowUi(false);
      setShowLoading(true);
    } finally {
      setIsUploading(false);
    }
  };

  const activeVideoConfig =
    videoEditConfigs[currentIndex] || createDefaultVideoConfig(null);

  const content = (
    <>
      {showUi && !showLoading && (
        <UploadPostUi
          step={step}
          isVisible={isVisible}
          isClosing={isClosing}
          handleBack={handleBack}
          handleClose={handleClose}
          handleNext={handleNext}
          mediaType={mediaTypes[currentIndex] || null}
          mediaPreview={mediaPreviews[currentIndex] || null}
          mediaPreviews={mediaPreviews}
          mediaTypes={mediaTypes}
          currentIndex={currentIndex}
          onSelectIndex={setCurrentIndex}
          onAddMoreFiles={handleAddMoreFiles}
          onRemoveMedia={handleRemoveMedia}
          onReorderMedia={handleReorderMedia}
          maxItems={MAX_CAROUSEL_ITEMS}
          caption={caption}
          setCaption={setCaption}
          handleSubmit={handleSubmit}
          isUploading={isUploading}
          onSelectFiles={setSelectedFiles}
          username={username}
          taggedUsers={taggedUsers}
          music={music}
          setMusic={mediaTypes.every((t) => t === "image") ? setMusic : undefined}
          setTaggedUsers={setTaggedUsers}
          crop={
            step === "crop"
              ? {
                  crop: crops[currentIndex] || { x: 0, y: 0 },
                  zoom: zooms[currentIndex] || 1,
                  aspect: aspects[currentIndex] || 1,
                  aspectKey: aspectKeys[currentIndex] || "original",
                  rotation: rotations[currentIndex] || 0,
                  flipH: Boolean(flipHs[currentIndex]),
                  setAspect: handleAspectChange,
                  setCrop: handleCropChange,
                  setZoom: handleZoomChange,
                  setRotation: handleRotationChange,
                  setFlipH: handleFlipHChange,
                  setCroppedAreaPixels: handleCroppedAreaPixels,
                }
              : undefined
          }
          videoEdit={
            mediaTypes[currentIndex] === "video"
              ? {
                  config: activeVideoConfig,
                  aspectKey: aspectKeys[currentIndex] || "original",
                  aspect: aspects[currentIndex] || 1,
                  onUpdate: handleUpdateVideoEdit,
                }
              : undefined
          }
          croppedAreaPixels={croppedAreaPixelsArr[currentIndex]}
          edit={
            step === "filter" || step === "caption"
              ? {
                  filterId: filterIds[currentIndex] || "original",
                  setFilterId: handleSelectFilter,
                  filterStrength: filterStrengths[currentIndex] ?? 100,
                  setFilterStrength: handleSetFilterStrength,
                  adjustments:
                    adjustmentsArr[currentIndex] || DEFAULT_ADJUSTMENTS,
                  setAdjustment: handleSetAdjustment,
                  resetAdjustments: handleResetAdjustments,
                }
              : undefined
          }
          croppedMediaPreview={croppedMediaPreviews[currentIndex]}
          editedMediaPreview={editedMediaPreviews[currentIndex]}
          isProcessingCrop={isProcessingCrop}
          isProcessingEdit={isProcessingEdit}
          cropError={cropError}
        />
      )}
      {showLoading && (
        <LoadingComponent
          status={uploadStatus}
          uploadingText={legacy ? undefined : 'Đang kiểm tra ảnh và video...'}
          errorMessage={errorMessage}
          onClose={uploadStatus === "error" ? handleCloseLoading : undefined}
        />
      )}
    </>
  );

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(content, document.body);
}
