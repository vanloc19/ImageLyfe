"use client";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import UploadPostUi from "@/components/post/upload/UploadPostFlow";
import type { StorySlideConfig } from "@/components/post/upload/steps/StoryMusicStep";
import LoadingComponent, { SUCCESS_HOLD_MS } from "@/components/common/LoadingOverlay";
import { enqueue, legacy, backgroundUpload } from '@/upload/engine';
import { originalAspect, previewSrcToFile } from '@/upload/policy';
import { createStoryApi, getStoryMusicList } from "@/services/StoryService";
import { optimizeVideoForUpload } from "@/utils/videoOptimize";
import type { StoryMusicTrack } from "@/types/Story";
import { createPortal } from "react-dom";
import { getSessionUsername } from "@/utils/authSession";
import { cropImageFromPixels } from "@/utils/cropImageFromPixels";

interface CreateStoryModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

type AspectKey = "original" | "1:1" | "4:5" | "16:9" | "9:16";

const MAX_STORY_ITEMS = 10;

function createDefaultSlideConfig(): StorySlideConfig {
  return {
    caption: "",
    captionPos: { x: 0.5, y: 0.72 },
    videoDuration: 0,
    selectedMusic: null,
    audioStart: 0,
    imageAudioDuration: 15,
    muteOriginalAudio: true,
    showMusicCard: true,
  };
}

function computeDefaultCropArea(
  src: string,
  targetAspect: number,
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      if (!nw || !nh) {
        resolve(null);
        return;
      }
      const natAspect = nw / nh;
      if (natAspect > targetAspect) {
        const w = Math.max(1, Math.round(nh * targetAspect));
        resolve({ x: Math.round((nw - w) / 2), y: 0, width: w, height: nh });
      } else {
        const h = Math.max(1, Math.round(nw / targetAspect));
        resolve({ x: 0, y: Math.round((nh - h) / 2), width: nw, height: h });
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function measureMediaDimensions(
  src: string,
  mediaType: "image" | "video",
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (mediaType === "video") {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.muted = true;
      video.onloadedmetadata = () => {
        resolve(
          video.videoWidth > 0 && video.videoHeight > 0
            ? { width: video.videoWidth, height: video.videoHeight }
            : null,
        );
      };
      video.onerror = () => resolve(null);
      video.src = src;
      return;
    }
    const img = new Image();
    img.onload = () => {
      resolve(
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null,
      );
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function computeStageBoxForAspect(
  natSize: { width: number; height: number } | null,
  aspectKey: AspectKey,
  aspectValue: number,
  maxBoxCap = 510,
): { width: number; height: number } {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const panelW = vw <= 960 ? 300 : 340;
  const maxW = Math.max(240, Math.min(maxBoxCap, vw - panelW - 48));
  const maxH = Math.max(320, Math.min(maxBoxCap, vh - 128));

  if (
    aspectKey === "original" &&
    natSize &&
    natSize.width > 0 &&
    natSize.height > 0
  ) {
    const scale = Math.min(1, maxW / natSize.width, maxH / natSize.height);
    return {
      width: Math.max(220, Math.round(natSize.width * scale)),
      height: Math.max(180, Math.round(natSize.height * scale)),
    };
  }

  const ratio =
    aspectKey === "9:16"
      ? 9 / 16
      : aspectKey === "4:5"
        ? 4 / 5
        : aspectKey === "16:9"
          ? 16 / 9
          : aspectKey === "1:1"
            ? 1
            : aspectValue > 0
              ? aspectValue
              : 1;

  // Avoid upscaling small photos while preserving exact chosen ratio
  const maxScaleW =
    natSize && natSize.width > 0 && natSize.height > 0
      ? Math.min(maxW, Math.max(320, natSize.width))
      : maxW;
  const maxScaleH =
    natSize && natSize.width > 0 && natSize.height > 0
      ? Math.min(maxH, Math.max(320, natSize.height))
      : maxH;

  if (maxScaleW / maxScaleH > ratio) {
    return {
      width: Math.max(220, Math.round(maxScaleH * ratio)),
      height: maxScaleH,
    };
  }
  return {
    width: maxScaleW,
    height: Math.max(180, Math.round(maxScaleW / ratio)),
  };
}

function fitStageToContent(
  natSize: { width: number; height: number } | null,
  fallbackAspect: number,
): { width: number; height: number } {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const panelW = vw <= 960 ? 300 : 340;
  const maxW = Math.max(240, Math.min(510, vw - panelW - 48));
  const maxH = Math.max(320, Math.min(510, vh - 128));

  if (natSize && natSize.width > 0 && natSize.height > 0) {
    const scale = Math.min(1, maxW / natSize.width, maxH / natSize.height);
    return {
      width: Math.max(220, Math.round(natSize.width * scale)),
      height: Math.max(180, Math.round(natSize.height * scale)),
    };
  }

  const aspect = fallbackAspect > 0 ? fallbackAspect : 1;
  if (maxW / maxH > aspect) {
    return { width: Math.round(maxH * aspect), height: maxH };
  }
  return { width: maxW, height: Math.round(maxW / aspect) };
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

function computeEffectiveDuration(
  cfg: StorySlideConfig,
  mediaType: "image" | "video",
): number {
  if (!cfg.selectedMusic) return 0;
  const totalDur =
    Number.isFinite(Number(cfg.selectedMusic.duration)) &&
    Number(cfg.selectedMusic.duration) > 0
      ? Number(cfg.selectedMusic.duration)
      : 30;
  const remaining = Math.max(3, totalDur - cfg.audioStart);
  if (mediaType === "video" && cfg.videoDuration > 0) {
    return Math.round(Math.min(cfg.videoDuration, remaining, 60) * 10) / 10;
  }
  return Math.round(Math.min(cfg.imageAudioDuration, remaining, 30) * 10) / 10;
}

export default function CreateStoryModal({
  open,
  onClose,
  onCreated,
}: CreateStoryModalProps) {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);

  const [step, setStep] = useState<"select" | "crop" | "storyMusic">("select");
  const [isVisible, setIsVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const filesRef = useRef<File[]>([]);
  const createdUrlsRef = useRef<string[]>([]);

  const [mediaPreviews, setMediaPreviews] = useState<string[]>([]);
  const [mediaTypes, setMediaTypes] = useState<("image" | "video")[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Per-slide crop state (defaults to 9:16 vertical Story frame)
  const [crops, setCrops] = useState<{ x: number; y: number }[]>([]);
  const [zooms, setZooms] = useState<number[]>([]);
  const [aspects, setAspects] = useState<number[]>([]);
  const [aspectKeys, setAspectKeys] = useState<AspectKey[]>([]);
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
  const [croppedNaturalSizes, setCroppedNaturalSizes] = useState<
    ({ width: number; height: number } | null)[]
  >([]);
  const [sourceNaturalSizes, setSourceNaturalSizes] = useState<
    ({ width: number; height: number } | null)[]
  >([]);
  const [isProcessingCrop, setIsProcessingCrop] = useState(false);
  const cropInFlight = useRef(false);
  const [cropError, setCropError] = useState("");

  // Per-slide Story Music & Draggable Caption configs
  const [slideConfigs, setSlideConfigs] = useState<StorySlideConfig[]>([]);
  const [musicList, setMusicList] = useState<StoryMusicTrack[]>([]);
  const [loadingMusic, setLoadingMusic] = useState(false);

  // Publishing status using shared ImageLyfeLoadingComponent
  const [isUploading, setIsUploading] = useState(false);
  const [showLoading, setShowLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<
    "uploading" | "success" | "error" | null
  >(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [showUi, setShowUi] = useState(true);

  const username = typeof window !== "undefined" ? getSessionUsername() : null;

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

  const slides = useRef(new Map<File,{id:string;done:boolean}>());
  const resetAllState = useCallback(() => {
    slides.current.clear();
    setSelectedFiles([]);
    revokeAllCreatedUrls();
    filesRef.current = [];
    setStep("select");
    setMediaPreviews([]);
    setMediaTypes([]);
    setCurrentIndex(0);
    setCrops([]);
    setZooms([]);
    setAspects([]);
    setAspectKeys([]);
    setCroppedAreaPixelsArr([]);
    setCroppedMediaPreviews([]);
    setCroppedNaturalSizes([]);
    setSourceNaturalSizes([]);
    setSlideConfigs([]);
    setCropError("");
    setIsUploading(false);
    setShowLoading(false);
    setUploadStatus(null);
    setErrorMessage("");
    setShowUi(true);
    setIsClosing(false);
  }, [revokeAllCreatedUrls]);

  // Animate modal entry and load Story Music catalog whenever opened
  useEffect(() => {
    if (!open) {
      resetAllState();
      setIsVisible(false);
      return;
    }

    resetAllState();
    const rafId = window.requestAnimationFrame(() => setIsVisible(true));

    let cancelled = false;
    setLoadingMusic(true);
    getStoryMusicList()
      .then((list) => {
        if (!cancelled) setMusicList(list);
      })
      .finally(() => {
        if (!cancelled) setLoadingMusic(false);
      });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [open, resetAllState]);

  useEffect(() => {
    return () => {
      revokeAllCreatedUrls();
    };
  }, [revokeAllCreatedUrls]);

  useEffect(() => {
    if (uploadStatus === "success") {
      const timer = window.setTimeout(() => {
        setShowLoading(false);
        onCreated?.();
        onClose();
      }, SUCCESS_HOLD_MS);
      return () => window.clearTimeout(timer);
    }
  }, [uploadStatus, onCreated, onClose]);

  const handleClose = useCallback(() => {
    if (isUploading || uploadStatus === "uploading") return;
    setIsClosing(true);
    window.setTimeout(() => {
      resetAllState();
      onClose();
    }, 180);
  }, [isUploading, uploadStatus, resetAllState, onClose]);

  useEffect(() => {
    if (!selectedFiles?.length) return;
    const validFiles = selectedFiles
      .filter((file) => {
        const fileType = file.type.split("/")[0];
        if (fileType !== "image" && fileType !== "video") {
          setCropError("Chỉ hỗ trợ tệp hình ảnh hoặc video.");
          return false;
        }
        return true;
      })
      .slice(0, MAX_STORY_ITEMS);

    if (validFiles.length === 0) return;

    revokeAllCreatedUrls();
    const previews = validFiles.map((file) => {
      const url = URL.createObjectURL(file);
      createdUrlsRef.current.push(url);
      return url;
    });
    const types = validFiles.map(
      (file) => file.type.split("/")[0] as "image" | "video",
    );
    let cancelled = false;
    Promise.all(previews.map((src, idx) => measureMediaDimensions(src, types[idx]))).then(measuredSizes => {
      if (cancelled) return;
      const initialAspectKeys: AspectKey[] = measuredSizes.map(() => "original");
      const initialAspects: number[] = measuredSizes.map(originalAspect);
      filesRef.current = validFiles;
      setMediaPreviews(previews);
      setMediaTypes(types);
      setCurrentIndex(0);
      setStep("crop");
      setCrops(validFiles.map(() => ({ x: 0, y: 0 })));
      setZooms(Array(validFiles.length).fill(1));
      setAspects(initialAspects);
      setAspectKeys(initialAspectKeys);
      setCroppedAreaPixelsArr(Array(validFiles.length).fill(null));
      setCroppedMediaPreviews(Array(validFiles.length).fill(null));
      setCroppedNaturalSizes(Array(validFiles.length).fill(null));
      setSourceNaturalSizes(measuredSizes);
      setSlideConfigs(validFiles.map(createDefaultSlideConfig));
      setCropError("");
    });
    return () => { cancelled = true; };
  }, [selectedFiles, revokeAllCreatedUrls]);

  const handleAddMoreFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = MAX_STORY_ITEMS - filesRef.current.length;
    if (remaining <= 0) return;

    const validFiles = Array.from(files)
      .filter((file) => {
        const fileType = file.type.split("/")[0];
        if (fileType !== "image" && fileType !== "video") {
          setCropError("Chỉ hỗ trợ tệp hình ảnh hoặc video.");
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
      (file) => file.type.split("/")[0] as "image" | "video",
    );
    const measuredSizes = await Promise.all(
      newPreviews.map((src, idx) => measureMediaDimensions(src, newTypes[idx])),
    );
    const nextKeys: AspectKey[] = measuredSizes.map(() => "original");
    const nextAspects: number[] = measuredSizes.map(originalAspect);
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
    setCroppedAreaPixelsArr((prev) => [
      ...prev,
      ...Array(validFiles.length).fill(null),
    ]);
    setCroppedMediaPreviews((prev) => [
      ...prev,
      ...Array(validFiles.length).fill(null),
    ]);
    setCroppedNaturalSizes((prev) => [
      ...prev,
      ...Array(validFiles.length).fill(null),
    ]);
    setSourceNaturalSizes((prev) => [...prev, ...measuredSizes]);
    setSlideConfigs((prev) => [
      ...prev,
      ...Array.from({ length: validFiles.length }, createDefaultSlideConfig),
    ]);
    setCurrentIndex(startIndex);
    setCropError("");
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
    setCroppedAreaPixelsArr((prev) => prev.filter((_, i) => i !== index));
    setCroppedMediaPreviews((prev) => prev.filter((_, i) => i !== index));
    setCroppedNaturalSizes((prev) => prev.filter((_, i) => i !== index));
    setSourceNaturalSizes((prev) => prev.filter((_, i) => i !== index));
    setSlideConfigs((prev) => prev.filter((_, i) => i !== index));
    setCurrentIndex((prev) =>
      Math.max(
        0,
        Math.min(prev > index ? prev - 1 : prev, filesRef.current.length - 1),
      ),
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
      setCroppedAreaPixelsArr((prev) => moveItem(prev, fromIndex, toIndex));
      setCroppedMediaPreviews((prev) => moveItem(prev, fromIndex, toIndex));
      setCroppedNaturalSizes((prev) => moveItem(prev, fromIndex, toIndex));
      setSourceNaturalSizes((prev) => moveItem(prev, fromIndex, toIndex));
      setSlideConfigs((prev) => moveItem(prev, fromIndex, toIndex));

      setCurrentIndex((prev) => {
        if (prev === fromIndex) return toIndex;
        if (fromIndex < prev && prev <= toIndex) return prev - 1;
        if (toIndex <= prev && prev < fromIndex) return prev + 1;
        return prev;
      });
    },
    [],
  );

  const handleCropChange = (crop: { x: number; y: number }) => {
    setCrops((prev) => prev.map((c, i) => (i === currentIndex ? crop : c)));
  };
  const handleZoomChange = (zoom: number) => {
    setZooms((prev) => prev.map((z, i) => (i === currentIndex ? zoom : z)));
  };
  const handleAspectChange = (aspect: number, key?: AspectKey) => {
    setAspects((prev) =>
      prev.map((value, i) => (i === currentIndex ? aspect : value)),
    );
    if (key) {
      setAspectKeys((prev) =>
        prev.map((value, i) => (i === currentIndex ? key : value)),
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
      prev.map((a, i) => (i === currentIndex ? area : a)),
    );
  };

  const handleUpdateSlideConfig = useCallback(
    (patch: Partial<StorySlideConfig>) => {
      setSlideConfigs((prev) =>
        prev.map((cfg, i) => (i === currentIndex ? { ...cfg, ...patch } : cfg)),
      );
    },
    [currentIndex],
  );

  const handleApplyMusicToAllSlides = useCallback(
    (source: StorySlideConfig) => {
      setSlideConfigs((prev) =>
        prev.map((cfg) => ({
          ...cfg,
          selectedMusic: source.selectedMusic,
          audioStart: source.audioStart,
          imageAudioDuration: source.imageAudioDuration,
          muteOriginalAudio: source.muteOriginalAudio,
          showMusicCard: source.showMusicCard,
        })),
      );
    },
    [],
  );

  const handleNext = async () => {
    if (step !== "crop" || cropInFlight.current) return;
    cropInFlight.current = true;
    setIsProcessingCrop(true);
    setCropError("");

    try {
      const nextCropped = await Promise.all(
        mediaPreviews.map(async (src, idx) => {
          if (mediaTypes[idx] !== "image") return null;
          let area = croppedAreaPixelsArr[idx];
          if (!area && aspectKeys[idx] !== "original") {
            area = await computeDefaultCropArea(src, aspects[idx] || 1);
          }
          if (!area) return null;
          return cropImageFromPixels(src, area);
        }),
      );
      const nextNaturalSizes = await Promise.all(
        mediaPreviews.map((src, idx) => {
          const targetSrc = nextCropped[idx] || src;
          return measureMediaDimensions(targetSrc, mediaTypes[idx] || "image");
        }),
      );
      setCroppedMediaPreviews(nextCropped);
      setCroppedNaturalSizes(nextNaturalSizes);
      setStep("storyMusic");
      setCurrentIndex(0);
    } catch {
      setCropError("Không thể cắt ảnh. Vui lòng thử lại.");
    } finally {
      cropInFlight.current = false;
      setIsProcessingCrop(false);
    }
  };

  const handleBack = () => {
    if (cropInFlight.current || isUploading) return;
    setCropError("");
    if (step === "storyMusic") {
      setStep("crop");
      setCurrentIndex(0);
    } else {
      resetAllState();
    }
  };

  const handleSubmit = async () => {
    if (filesRef.current.length === 0 || isUploading) return;

    for (let i = 0; i < filesRef.current.length; i += 1) {
      const cfg = slideConfigs[i] || createDefaultSlideConfig();
      if (
        mediaTypes[i] === "video" &&
        cfg.videoDuration > 60.5 &&
        !cfg.selectedMusic
      ) {
        setCurrentIndex(i);
        setCropError(`Video ở tin ${i + 1} không được vượt quá 60 giây.`);
        return;
      }
    }

    setCropError("");
    setIsUploading(true);
    setShowUi(false);
    setShowLoading(true);
    setUploadStatus("uploading");

    try {
      const batch = crypto.randomUUID();
      const pending: Promise<void>[] = [];
      for (let i = 0; i < filesRef.current.length; i += 1) {
        const original = filesRef.current[i];
        const slide = slides.current.get(original) || {id: `${batch}:${i}`, done: false};
        if (slide.done) continue;
        slides.current.set(original, slide);
        let uploadFile = original;
        let formDataPoster: string | null = null;
        const kind = mediaTypes[i] || "image";
        const cfg = slideConfigs[i] || createDefaultSlideConfig();

        if (kind === "image" && croppedMediaPreviews[i]) {
          uploadFile = await previewSrcToFile(croppedMediaPreviews[i] as string, `story-${i}`);
        } else if (legacy && kind === "video") {
          // Client-side 720p H.264/AAC faststart + poster capture before upload to R2/ImageKit.
          const optimized = await optimizeVideoForUpload(uploadFile, {
            trimStart: 0,
            trimEnd: cfg.selectedMusic ? computeEffectiveDuration(cfg, "video") : 0,
            muteAudio: Boolean(cfg.selectedMusic && cfg.muteOriginalAudio),
          });
          uploadFile = optimized.file;
          if (optimized.posterDataUrl) {
            formDataPoster = optimized.posterDataUrl;
          }
        }

        const formData = new FormData();
        formData.append("media", uploadFile);
        if (formDataPoster) formData.append("posterDataUrl", formDataPoster);

        if (cfg.caption.trim()) {
          formData.append("caption", cfg.caption.trim());
          formData.append("captionX", String(cfg.captionPos.x));
          formData.append("captionY", String(cfg.captionPos.y));
        }

        if (kind === "video" && cfg.videoDuration > 0) {
          formData.append(
            "videoDuration",
            String(Math.min(cfg.videoDuration, 60)),
          );
        }

        if (cfg.selectedMusic) {
          const clipDur = computeEffectiveDuration(cfg, kind);
          formData.append("musicId", cfg.selectedMusic._id);
          formData.append("audioUrl", cfg.selectedMusic.media);
          formData.append("audioStart", String(cfg.audioStart));
          formData.append("audioDuration", String(clipDur));
          formData.append("musicName", cfg.selectedMusic.nameMusic || "");
          formData.append("musicAuthor", cfg.selectedMusic.author || "");
          formData.append("musicImage", cfg.selectedMusic.image || "");
          formData.append(
            "showMusicCard",
            cfg.showMusicCard ? "true" : "false",
          );
          if (kind === "video") {
            formData.append(
              "muteOriginalAudio",
              cfg.muteOriginalAudio ? "true" : "false",
            );
          }
        }

        if (legacy) {
          await createStoryApi(formData);
          slide.done = true;
        } else {
          formData.delete('media');
          formData.delete('audioUrl');
          const data = { ...Object.fromEntries(formData), slideId: slide.id.split(':')[1] };
          const edits = [{ trimStart: 0, trimEnd: cfg.selectedMusic ? computeEffectiveDuration(cfg, kind) : 0, muteAudio: Boolean(cfg.selectedMusic && cfg.muteOriginalAudio) }];
          const ticket = await enqueue({ purpose: 'story', id: slide.id, files: [uploadFile], data, edits }, true);
          slide.done = true; // The durable queue now owns retries for this slide.
          pending.push(ticket.completion.then(() => undefined));
          void pending[pending.length - 1].catch(() => undefined);
        }
      }
      if (!legacy) {
        backgroundUpload('story', pending, undefined, Array.from(slides.current.values(), slide => slide.id));
        onClose();
        return;
      }
      setUploadStatus("success");
    } catch (err: unknown) {
      setUploadStatus("error");
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Không thể đăng tin, vui lòng thử lại.",
      );
      setShowUi(false);
      setShowLoading(true);
    } finally {
      setIsUploading(false);
    }
  };

  if (!open) return null;

  const activeSlideConfig =
    slideConfigs[currentIndex] || createDefaultSlideConfig();
  const activeCropStageSize =
    step === "crop"
      ? computeStageBoxForAspect(
          sourceNaturalSizes[currentIndex] || null,
          aspectKeys[currentIndex] || "original",
          aspects[currentIndex] || 1,
        )
      : null;
  const activeStageSize =
    step === "storyMusic"
      ? fitStageToContent(
          croppedNaturalSizes[currentIndex] || null,
          aspects[currentIndex] || 1,
        )
      : null;

  return createPortal(
    <>
      {showUi && !showLoading && (
        <UploadPostUi
          mode="story"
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
          maxItems={MAX_STORY_ITEMS}
          caption={activeSlideConfig.caption}
          setCaption={(value) => handleUpdateSlideConfig({ caption: value })}
          handleSubmit={handleSubmit}
          isUploading={isUploading}
          onSelectFiles={setSelectedFiles}
          username={username}
          crop={
            step === "crop"
              ? {
                  crop: crops[currentIndex] || { x: 0, y: 0 },
                  zoom: zooms[currentIndex] || 1,
                  aspect: aspects[currentIndex] || 1,
                  aspectKey: aspectKeys[currentIndex] || "original",
                  setAspect: handleAspectChange,
                  setCrop: handleCropChange,
                  setZoom: handleZoomChange,
                  setCroppedAreaPixels: handleCroppedAreaPixels,
                }
              : undefined
          }
          croppedAreaPixels={croppedAreaPixelsArr[currentIndex]}
          croppedMediaPreview={croppedMediaPreviews[currentIndex]}
          cropStageSize={activeCropStageSize}
          isProcessingCrop={isProcessingCrop}
          cropError={cropError}
          storyMusic={
            step === "storyMusic"
              ? {
                  slideConfig: activeSlideConfig,
                  onUpdateSlideConfig: handleUpdateSlideConfig,
                  onApplyMusicToAllSlides: handleApplyMusicToAllSlides,
                  musicList,
                  loadingMusic,
                  aspect: originalAspect(croppedNaturalSizes[currentIndex] ?? sourceNaturalSizes[currentIndex]),
                  stageSize: activeStageSize,
                }
              : undefined
          }
        />
      )}

      {showLoading && (
        <LoadingComponent
          status={uploadStatus}
          errorMessage={errorMessage}
          uploadingText={
            filesRef.current.length > 1
              ? `Đang đăng ${filesRef.current.length} tin...`
              : "Đang đăng tin..."
          }
          successTitle="Đã chia sẻ tin"
          successText={
            filesRef.current.length > 1
              ? `Đã đăng ${filesRef.current.length} tin của bạn.`
              : "Tin của bạn đã được chia sẻ."
          }
          errorTitle="Không thể đăng tin"
          onClose={
            uploadStatus === "error"
              ? () => {
                  setShowLoading(false);
                  setShowUi(true);
                  setUploadStatus(null);
                  setErrorMessage("");
                }
              : undefined
          }
        />
      )}
    </>,
    document.body,
  );
}
