"use client";

import React, { useEffect, useRef, useState } from "react";
import { isMobileVideoEnvironment } from "@/utils/iosVideoPool";
import styles from "./AmbientGlow.module.scss";

interface AmbientGlowProps {
  src?: string;
  type?: "image" | "video";
  videoElement?: HTMLVideoElement | null;
  variant?: "feed" | "reels" | "modal" | "story";
  active?: boolean;
}

const PROBE_W = 24;
const PROBE_H = 32;

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function lerp(curr: number, target: number, alpha: number) {
  return curr + (target - curr) * alpha;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

interface VideoGeometry {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  // Rendered video footprint fraction relative to the ambient host box (<= 1 when centered vertically)
  fracX: number;
  fracY: number;
  coveredFully: boolean;
}

/**
 * Exact visible source rectangle + rendered content fraction relative to the ambient container.
 * Handles object-fit: cover, object-fit: contain, and exact-aspect centered vertical frames.
 */
function getVisibleVideoGeometry(
  video: HTMLVideoElement,
  hostEl: HTMLElement | null,
  glowEl: HTMLElement | null
): VideoGeometry {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const vRect = video.getBoundingClientRect();
  const rw = vRect.width || vw;
  const rh = vRect.height || vh;

  if (vw <= 0 || vh <= 0 || rw <= 0 || rh <= 0) {
    return { sx: 0, sy: 0, sw: vw, sh: vh, fracX: 1, fracY: 1, coveredFully: false };
  }

  const hostRect = hostEl?.getBoundingClientRect();
  const hostW = hostRect && hostRect.width > 0 ? hostRect.width : rw;
  const hostH = hostRect && hostRect.height > 0 ? hostRect.height : rh;

  const videoRatio = vw / vh;
  const boxRatio = rw / rh;
  const fit =
    typeof window !== "undefined"
      ? window.getComputedStyle(video).objectFit
      : "cover";

  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;
  let renderedW = rw;
  let renderedH = rh;

  if (fit === "contain") {
    if (videoRatio < boxRatio) {
      renderedW = rh * videoRatio;
    } else {
      renderedH = rw / videoRatio;
    }
  } else {
    if (videoRatio > boxRatio) {
      sw = vh * boxRatio;
      sx = (vw - sw) / 2;
    } else {
      sh = vw / boxRatio;
      sy = (vh - sh) / 2;
    }
  }

  const glowRect = glowEl?.getBoundingClientRect();
  const contentLeft = vRect.left + (rw - renderedW) / 2;
  const contentTop = vRect.top + (rh - renderedH) / 2;
  const coveredFully = Boolean(
    glowRect &&
      glowRect.width > 0 &&
      glowRect.height > 0 &&
      contentLeft <= glowRect.left + 0.5 &&
      contentTop <= glowRect.top + 0.5 &&
      contentLeft + renderedW >= glowRect.right - 0.5 &&
      contentTop + renderedH >= glowRect.bottom - 0.5
  );

  return {
    sx,
    sy,
    sw,
    sh,
    fracX: clamp(renderedW / hostW, 0.38, 1),
    fracY: clamp(renderedH / hostH, 0.45, 1),
    coveredFully,
  };
}

/**
 * Measure frame-to-frame visual beat / motion / flash kick ("nhịp giật video")
 * directly from the 24x32 probe buffer — works smoothly even when muted.
 */
function computeFrameBeatKick(
  curr: Uint8ClampedArray,
  prev: Uint8ClampedArray | null
): number {
  if (!prev || prev.length !== curr.length) return 0;

  let diffSum = 0;
  let peakBlock = 0;
  const pixels = curr.length / 4;

  for (let i = 0; i < curr.length; i += 4) {
    const dr = Math.abs(curr[i] - prev[i]);
    const dg = Math.abs(curr[i + 1] - prev[i + 1]);
    const db = Math.abs(curr[i + 2] - prev[i + 2]);
    const d = (dr + dg + db) / 3;
    diffSum += d;
    if (d > peakBlock) peakBlock = d;
  }

  const avgDiff = diffSum / Math.max(1, pixels);
  const motionEnergy = clamp((avgDiff - 1.1) / 12.5, 0, 1);
  const flashEnergy = clamp((peakBlock - 14) / 68, 0, 1);
  return clamp(motionEnergy * 0.78 + flashEnergy * 0.42, 0, 1);
}

/**
 * Process the live 24x32 video frame into a smooth, vibrant, dot-free cinema light map:
 * - Boosts true hues organically while softening washed-out white glare.
 * - Dark/black pixels stay transparent (no dark halo).
 */
function updateSmoothLightBuffer(
  raw: Uint8ClampedArray,
  smoothBuf: Float32Array,
  outData: Uint8ClampedArray,
  blend: number,
  beatPulse: number,
  variant: "feed" | "reels" | "modal" | "story"
): void {
  const variantGain =
    variant === "story"
      ? 0.96
      : variant === "modal"
      ? 0.92
      : variant === "reels"
      ? 0.88
      : 0.86;

  for (let i = 0; i < raw.length; i += 4) {
    const r = raw[i];
    const g = raw[i + 1];
    const b = raw[i + 2];

    const rf = r / 255;
    const gf = g / 255;
    const bf = b / 255;

    const max = Math.max(rf, gf, bf);
    const min = Math.min(rf, gf, bf);
    const chroma = max - min;
    const sat = max > 0.001 ? chroma / max : 0;
    const lum = 0.2126 * rf + 0.7152 * gf + 0.0722 * bf;

    // Preserve natural color hue with subtle cinema saturation lift
    const avg = (r + g + b) / 3;
    const satBoost = 1.34;
    const cr = clamp(avg + (r - avg) * satBoost, 0, 255);
    const cg = clamp(avg + (g - avg) * satBoost, 0, 255);
    const cb = clamp(avg + (b - avg) * satBoost, 0, 255);

    // Gently tame bright flat white/gray glare so light stays warm and natural
    const washedScale =
      lum > 0.72 && sat < 0.22
        ? 0.54
        : lum > 0.6 && sat < 0.32
        ? 0.72
        : 1.0;

    const beatLift = 1 + beatPulse * 0.14;

    // Per-pixel alpha: vivid chromatic edges glow richly; dark pixels stay fully transparent
    const colorAlpha = clamp(
      (0.32 + Math.pow(chroma, 0.9) * 0.56) *
        smoothstep(0.04, 0.22, lum) *
        washedScale,
      0,
      0.86
    );
    const targetAlpha = clamp(
      colorAlpha * variantGain * beatLift * 255,
      0,
      230
    );

    smoothBuf[i] = lerp(smoothBuf[i], cr, blend);
    smoothBuf[i + 1] = lerp(smoothBuf[i + 1], cg, blend);
    smoothBuf[i + 2] = lerp(smoothBuf[i + 2], cb, blend);
    smoothBuf[i + 3] = lerp(smoothBuf[i + 3], targetAlpha, blend);

    outData[i] = Math.round(clamp(smoothBuf[i], 0, 255));
    outData[i + 1] = Math.round(clamp(smoothBuf[i + 1], 0, 255));
    outData[i + 2] = Math.round(clamp(smoothBuf[i + 2], 0, 255));
    outData[i + 3] = Math.round(clamp(smoothBuf[i + 3], 0, 255));
  }
}

/**
 * Render continuous, organic, dot-free cinema ambience:
 * - Projects the smoothed live video frame seamlessly across the glow canvas
 * - Feathers all 4 edges cleanly to exact 0 alpha via ONE smooth elliptical mask (zero polka dots, zero box seams)
 */
function applyFourSideFeatherMask(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
) {
  ctx.globalCompositeOperation = "destination-in";

  // Horizontal smooth fade (0 -> 1 -> 1 -> 0): preserves all 4 corners unlike an ellipse
  const hGrad = ctx.createLinearGradient(0, 0, w, 0);
  hGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
  hGrad.addColorStop(0.08, "rgba(255, 255, 255, 0.24)");
  hGrad.addColorStop(0.2, "rgba(255, 255, 255, 0.8)");
  hGrad.addColorStop(0.3, "rgba(255, 255, 255, 1)");
  hGrad.addColorStop(0.7, "rgba(255, 255, 255, 1)");
  hGrad.addColorStop(0.8, "rgba(255, 255, 255, 0.8)");
  hGrad.addColorStop(0.92, "rgba(255, 255, 255, 0.24)");
  hGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, w, h);

  // Vertical smooth fade (0 -> 1 -> 1 -> 0): gives rich top, bottom, and all 4 corner illumination
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
  vGrad.addColorStop(0.07, "rgba(255, 255, 255, 0.28)");
  vGrad.addColorStop(0.17, "rgba(255, 255, 255, 0.84)");
  vGrad.addColorStop(0.26, "rgba(255, 255, 255, 1)");
  vGrad.addColorStop(0.74, "rgba(255, 255, 255, 1)");
  vGrad.addColorStop(0.83, "rgba(255, 255, 255, 0.84)");
  vGrad.addColorStop(0.93, "rgba(255, 255, 255, 0.28)");
  vGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = "source-over";
}

function renderContinuousAmbient(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  w: number,
  h: number,
  variant: "feed" | "reels" | "modal" | "story",
  fracX: number,
  fracY: number,
  beatPulse: number
) {
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const pulseExpand = 1 + beatPulse * 0.04;
  let drawW: number;
  let drawH: number;

  if (variant === "feed") {
    // Stretch continuously across all 4 sides + corners of the vertical/square video
    drawW = w * clamp(fracX * 1.24 * pulseExpand, 0.8, 0.98);
    drawH = h * clamp(fracY * 0.98 * pulseExpand, 0.92, 0.99);
  } else if (variant === "modal") {
    drawW = w * clamp(fracX * 1.28 * pulseExpand, 0.84, 0.98);
    drawH = h * clamp(fracY * 0.98 * pulseExpand, 0.92, 0.99);
  } else if (variant === "story") {
    // Story viewer keeps the expansive 3D backdrop: wide lateral throw + lush corner cinema wash
    drawW = w * clamp(0.92 * pulseExpand, 0.88, 0.98);
    drawH = h * clamp(0.95 * pulseExpand, 0.9, 0.99);
  } else {
    // Reels (and default): balanced continuous aura around the centered 9:16 video
    drawW = w * clamp(0.88 * pulseExpand, 0.84, 0.97);
    drawH = h * clamp(0.92 * pulseExpand, 0.88, 0.98);
  }

  const dx = (w - drawW) / 2;
  const dy = (h - drawH) / 2;

  ctx.drawImage(sourceCanvas, dx, dy, drawW, drawH);

  // Separable 4-side soft-rectangle feather mask -> smooth glow on top, bottom, left, right & all 4 corners
  applyFourSideFeatherMask(ctx, w, h);
}

/**
 * Taint-safe fallback for cross-origin videos without ACAO headers (e.g. pub-*.r2.dev):
 * draws the live frame straight into the output canvas. drawImage + destination-in gradients
 * are allowed on a tainted canvas (only readback is blocked), and `mix-blend-mode: screen`
 * lets black pixels drop out while CSS filter restores the saturation lift.
 */
function renderDirectAmbient(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  w: number,
  h: number,
  variant: "feed" | "reels" | "modal" | "story",
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  fracX: number,
  fracY: number,
  nowMs: number
) {
  const beatPulse = 0.08 * (0.5 + 0.5 * Math.sin(nowMs * 0.0028));
  const pulseExpand = 1 + beatPulse * 0.04;

  let drawW: number;
  let drawH: number;
  if (variant === "feed") {
    drawW = w * clamp(fracX * 1.24 * pulseExpand, 0.8, 0.98);
    drawH = h * clamp(fracY * 0.98 * pulseExpand, 0.92, 0.99);
  } else if (variant === "modal") {
    drawW = w * clamp(fracX * 1.28 * pulseExpand, 0.84, 0.98);
    drawH = h * clamp(fracY * 0.98 * pulseExpand, 0.92, 0.99);
  } else if (variant === "story") {
    drawW = w * clamp(0.92 * pulseExpand, 0.88, 0.98);
    drawH = h * clamp(0.95 * pulseExpand, 0.9, 0.99);
  } else {
    drawW = w * clamp(0.88 * pulseExpand, 0.84, 0.97);
    drawH = h * clamp(0.92 * pulseExpand, 0.88, 0.98);
  }

  const dx = (w - drawW) / 2;
  const dy = (h - drawH) / 2;

  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "low";
  ctx.drawImage(video, sx, sy, sw, sh, dx, dy, drawW, drawH);
  applyFourSideFeatherMask(ctx, w, h);
}

/**
 * Continuous Cinematic Ambient Mode — strictly for VIDEO/image playback.
 * Projects a temporally smoothed, color-balanced live video frame through an organic
 * feathered mask (zero discrete dots or seams).
 */
export default function AmbientGlow({
  src,
  type = "video",
  videoElement = null,
  variant = "feed",
  active = true,
}: AmbientGlowProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const probeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothPixelsRef = useRef<Float32Array | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const beatPulseRef = useRef(0);
  const hasDrawnOnceRef = useRef(false);
  const [hasLiveFrame, setHasLiveFrame] = useState(false);
  const [useCssImageFallback, setUseCssImageFallback] = useState(false);
  const [useDirectVideoDraw, setUseDirectVideoDraw] = useState(false);

  useEffect(() => {
    setHasLiveFrame(false);
    setUseCssImageFallback(false);
    setUseDirectVideoDraw(false);
    // A canvas tainted by a non-CORS video stays tainted; drop the probe so the new source starts clean
    probeCanvasRef.current = null;
    hasDrawnOnceRef.current = false;
    prevFrameRef.current = null;
    smoothPixelsRef.current = null;
    beatPulseRef.current = 0;
  }, [src, type]);

  // One-shot static cinema ambient glow for IMAGE posts (zero RAF loop; falls back to CSS blur if CORS blocks readback)
  useEffect(() => {
    if (type !== "image" || !src || !active) return;
    let cancelled = false;

    const canvas = canvasRef.current;
    if (!canvas) {
      setUseCssImageFallback(true);
      return;
    }
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) {
      setUseCssImageFallback(true);
      return;
    }

    if (!probeCanvasRef.current) {
      const p = document.createElement("canvas");
      p.width = PROBE_W;
      p.height = PROBE_H;
      probeCanvasRef.current = p;
    }
    if (!sourceCanvasRef.current) {
      const s = document.createElement("canvas");
      s.width = PROBE_W;
      s.height = PROBE_H;
      sourceCanvasRef.current = s;
    }

    const probeCtx = probeCanvasRef.current.getContext("2d", {
      willReadFrequently: true,
    });
    const sourceCtx = sourceCanvasRef.current.getContext("2d", { alpha: true });
    if (!probeCtx || !sourceCtx) {
      setUseCssImageFallback(true);
      return;
    }

    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      try {
        probeCtx.clearRect(0, 0, PROBE_W, PROBE_H);
        probeCtx.drawImage(img, 0, 0, PROBE_W, PROBE_H);
        const { data } = probeCtx.getImageData(0, 0, PROBE_W, PROBE_H);
        const outImageData = sourceCtx.createImageData(PROBE_W, PROBE_H);
        const smoothBuf = new Float32Array(data.length);
        for (let i = 0; i < data.length; i++) smoothBuf[i] = data[i];

        updateSmoothLightBuffer(
          data,
          smoothBuf,
          outImageData.data,
          1,
          0.08,
          variant
        );
        sourceCtx.putImageData(outImageData, 0, 0);

        const ratio =
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? img.naturalWidth / img.naturalHeight
            : 1;
        const fracX = clamp(ratio < 1 ? Math.max(0.58, ratio) : 1, 0.48, 1);
        const fracY = clamp(ratio > 1 ? Math.max(0.62, 1 / ratio) : 1, 0.52, 1);

        renderContinuousAmbient(
          ctx,
          sourceCanvasRef.current!,
          canvas.width,
          canvas.height,
          variant,
          fracX,
          fracY,
          0.08
        );
        hasDrawnOnceRef.current = true;
        setHasLiveFrame(true);
        setUseCssImageFallback(false);
      } catch {
        if (!cancelled) setUseCssImageFallback(true);
      }
    };
    img.onerror = () => {
      if (!cancelled) setUseCssImageFallback(true);
    };
    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [type, src, active, variant]);

  useEffect(() => {
    // Never run 2D canvas GPU->CPU video readback loops on mobile/iOS viewports
    if (type !== "video" || !videoElement || !active || isMobileVideoEnvironment()) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    if (!probeCanvasRef.current) {
      const p = document.createElement("canvas");
      p.width = PROBE_W;
      p.height = PROBE_H;
      probeCanvasRef.current = p;
    }
    if (!sourceCanvasRef.current) {
      const s = document.createElement("canvas");
      s.width = PROBE_W;
      s.height = PROBE_H;
      sourceCanvasRef.current = s;
    }

    const probeCtx = probeCanvasRef.current.getContext("2d", {
      willReadFrequently: true,
    });
    const sourceCtx = sourceCanvasRef.current.getContext("2d", {
      alpha: true,
    });
    if (!probeCtx || !sourceCtx) return;

    const outImageData = sourceCtx.createImageData(PROBE_W, PROBE_H);

    let rafId = 0;
    let lastSample = 0;
    // Latched per effect run: set when the video is cross-origin with no ACAO (R2) and
    // canvas readback throws SecurityError. Direct draw never reads pixels back.
    let tainted = false;

    const sampleAndRender = (instant = false, nowMs = performance.now()) => {
      if (videoElement.readyState >= 2 && videoElement.videoWidth > 0) {
        const hostEl = wrapperRef.current?.parentElement || null;
        const { sx, sy, sw, sh, fracX, fracY, coveredFully } =
          getVisibleVideoGeometry(videoElement, hostEl, wrapperRef.current);
        if (coveredFully) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          hasDrawnOnceRef.current = false;
          setHasLiveFrame(false);
          return true;
        }

        if (tainted) {
          try {
            renderDirectAmbient(
              ctx,
              videoElement,
              canvas.width,
              canvas.height,
              variant,
              sx,
              sy,
              sw,
              sh,
              fracX,
              fracY,
              nowMs
            );
            if (!hasDrawnOnceRef.current) {
              hasDrawnOnceRef.current = true;
              setHasLiveFrame(true);
              setUseDirectVideoDraw(true);
            }
          } catch {
            // Ignore decode errors before the first frame
          }
          return false;
        }

        try {
          probeCtx.drawImage(
            videoElement,
            sx,
            sy,
            sw,
            sh,
            0,
            0,
            PROBE_W,
            PROBE_H
          );
          const { data } = probeCtx.getImageData(0, 0, PROBE_W, PROBE_H);

          // Beat / motion envelope: fast attack on cuts & shakes, smooth cinematic release
          const rawKick = computeFrameBeatKick(data, prevFrameRef.current);
          prevFrameRef.current = new Uint8ClampedArray(data);
          const idleBreath = 0.08 * (0.5 + 0.5 * Math.sin(nowMs * 0.0028));
          const targetBeat = Math.max(rawKick, idleBreath);
          beatPulseRef.current = lerp(
            beatPulseRef.current,
            targetBeat,
            targetBeat > beatPulseRef.current ? 0.62 : 0.14
          );

          if (!smoothPixelsRef.current) {
            smoothPixelsRef.current = new Float32Array(data.length);
            for (let i = 0; i < data.length; i++) {
              smoothPixelsRef.current[i] = data[i];
            }
          }

          const blend =
            instant || !hasDrawnOnceRef.current
              ? 1
              : 0.18 + beatPulseRef.current * 0.22;

          updateSmoothLightBuffer(
            data,
            smoothPixelsRef.current,
            outImageData.data,
            blend,
            beatPulseRef.current,
            variant
          );

          sourceCtx.putImageData(outImageData, 0, 0);

          renderContinuousAmbient(
            ctx,
            sourceCanvasRef.current!,
            canvas.width,
            canvas.height,
            variant,
            fracX,
            fracY,
            beatPulseRef.current
          );
          hasDrawnOnceRef.current = true;
          setHasLiveFrame(true);
        } catch {
          // Cross-origin video without ACAO (e.g. pub-*.r2.dev) taints the probe canvas so
          // getImageData throws SecurityError. Fall back to taint-safe direct drawing.
          tainted = true;
          sampleAndRender(true, nowMs);
        }
      }
      return false;
    };

    let rafRunning = false;
    const tick = (now: number) => {
      rafRunning = false;
      if (now - lastSample >= 65) {
        lastSample = now;
        if (videoElement.readyState >= 2 && !videoElement.paused) {
          if (sampleAndRender(false, now)) return;
        }
      }
      rafRunning = true;
      rafId = window.requestAnimationFrame(tick);
    };
    const restartIfVisible = () => {
      if (!rafRunning && !sampleAndRender(true)) {
        rafRunning = true;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onFrameEvent = () => sampleAndRender(!hasDrawnOnceRef.current);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(restartIfVisible)
        : null;
    if (wrapperRef.current) resizeObserver?.observe(wrapperRef.current);
    resizeObserver?.observe(videoElement);
    window.addEventListener("resize", restartIfVisible);
    videoElement.addEventListener("resize", restartIfVisible);
    if (!sampleAndRender(true)) {
      rafRunning = true;
      rafId = window.requestAnimationFrame(tick);
    }
    videoElement.addEventListener("loadeddata", onFrameEvent);
    videoElement.addEventListener("canplay", onFrameEvent);
    videoElement.addEventListener("play", onFrameEvent);
    videoElement.addEventListener("playing", onFrameEvent);
    videoElement.addEventListener("timeupdate", onFrameEvent);
    videoElement.addEventListener("seeked", onFrameEvent);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", restartIfVisible);
      videoElement.removeEventListener("resize", restartIfVisible);
      window.cancelAnimationFrame(rafId);
      videoElement.removeEventListener("loadeddata", onFrameEvent);
      videoElement.removeEventListener("canplay", onFrameEvent);
      videoElement.removeEventListener("play", onFrameEvent);
      videoElement.removeEventListener("playing", onFrameEvent);
      videoElement.removeEventListener("timeupdate", onFrameEvent);
      videoElement.removeEventListener("seeked", onFrameEvent);
    };
  }, [type, videoElement, active, variant, src]);

  if ((type !== "video" && type !== "image") || (!src && !videoElement)) return null;

  const variantClass =
    variant === "story"
      ? styles.story
      : variant === "modal"
      ? styles.modal
      : variant === "reels"
      ? styles.reels
      : styles.feed;

  return (
    <div
      ref={wrapperRef}
      className={`${styles.ambientLayer} ${variantClass}`}
      aria-hidden="true"
    >
      {type === "image" && useCssImageFallback && src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          decoding="async"
          className={styles.fallbackImageGlow}
        />
      ) : (
        <canvas
          ref={canvasRef}
          width={160}
          height={220}
          className={`${styles.glowCanvas} ${
            useDirectVideoDraw ? styles.directVideoGlow : ""
          }`}
          style={{ opacity: hasLiveFrame ? 1 : 0 }}
        />
      )}
    </div>
  );
}
