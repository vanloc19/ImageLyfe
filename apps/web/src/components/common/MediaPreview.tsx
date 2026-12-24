import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { X } from "lucide-react";
import VideoPlayer, {
  acquireVideoModalLock,
  releaseVideoModalLock,
} from "./VideoPlayer";
import AmbientGlow from "./AmbientGlow";
import { acquireBodyScrollLock, releaseBodyScrollLock } from "@/utils/bodyScrollLock";

interface ImageVideoPreviewProps {
  src: string;
  type: "image" | "video";
  initialTime?: number;
  onClose: () => void;
}

export default function ImageVideoPreview({
  src,
  type,
  initialTime = 0,
  onClose,
}: ImageVideoPreviewProps) {
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [videoDims, setVideoDims] = useState<{ width: number; height: number } | null>(
    null
  );

  useEffect(() => {
    acquireVideoModalLock();
    acquireBodyScrollLock();
    return () => {
      releaseVideoModalLock();
      releaseBodyScrollLock();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleLoadedMetadata = useCallback(
    (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        setVideoDims({ width: v.videoWidth, height: v.videoHeight });
      }
    },
    []
  );

  const aspectRatio =
    videoDims && videoDims.height > 0 ? videoDims.width / videoDims.height : 9 / 16;

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center p-4 sm:p-10"
      style={{
        backgroundColor: "rgba(0, 0, 0, 0.84)",
        backdropFilter: "blur(18px)",
        WebkitBackdropFilter: "blur(18px)",
        zIndex: 1100,
      }}
      onClick={onClose}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
      role="dialog"
      aria-modal="true"
      aria-label={type === "video" ? "Xem video phóng to" : "Xem ảnh phóng to"}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Đóng"
        className="fixed top-4 right-4 sm:top-5 sm:right-6 z-[1110] w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer transition-colors"
      >
        <X size={22} />
      </button>

      {type === "image" ? (
        <Image
          src={src}
          alt="preview"
          width={1200}
          height={1200}
          className="max-h-[90dvh] max-w-[90vw] object-contain rounded-lg shadow-lg"
          style={{ zIndex: 1 }}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          priority
          unoptimized
        />
      ) : (
        <div
          className="relative flex items-center justify-center"
          style={{
            width: `min(88vw, calc(86dvh * ${aspectRatio.toFixed(4)}))`,
            height: `min(86dvh, calc(88vw / ${aspectRatio.toFixed(4)}))`,
            maxWidth: "1040px",
            maxHeight: "86dvh",
            zIndex: 1,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <AmbientGlow
            src={src}
            type="video"
            videoElement={videoEl}
            variant="modal"
            active
          />

          <div
            className="relative z-[1] w-full h-full overflow-hidden rounded-ig-media bg-black shadow-2xl"
          >
            <VideoPlayer
              src={src}
              initialTime={initialTime}
              autoPlay
              isModalPlayer
              showFullscreen
              showProgressBar
              showVolumeSlider
              objectFit="contain"
              onVideoElement={setVideoEl}
              onLoadedMetadata={handleLoadedMetadata}
            />
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
