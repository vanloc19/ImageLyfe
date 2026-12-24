export interface ImageLyfeFilterPreset {
  id: string;
  label: string;
  brightness: number;
  contrast: number;
  saturate: number;
  sepia: number;
  grayscale: number;
  hueRotate: number;
}

export interface ImageAdjustments {
  brightness: number; // -100..100
  contrast: number; // -100..100
  fade: number; // 0..100
  saturation: number; // -100..100
  temperature: number; // -100..100
  vignette: number; // 0..100
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  fade: 0,
  saturation: 0,
  temperature: 0,
  vignette: 0,
};

export interface AdjustmentControlMeta {
  key: keyof ImageAdjustments;
  label: string;
  min: number;
  max: number;
}

export const ADJUSTMENT_CONTROLS: AdjustmentControlMeta[] = [
  { key: "brightness", label: "Độ sáng", min: -100, max: 100 },
  { key: "contrast", label: "Độ tương phản", min: -100, max: 100 },
  { key: "fade", label: "Phai màu", min: 0, max: 100 },
  { key: "saturation", label: "Độ bão hòa", min: -100, max: 100 },
  { key: "temperature", label: "Nhiệt độ màu", min: -100, max: 100 },
  { key: "vignette", label: "Họa tiết viền tối", min: 0, max: 100 },
];

export const ImageLyfe_FILTERS: ImageLyfeFilterPreset[] = [
  {
    id: "original",
    label: "Gốc",
    brightness: 1,
    contrast: 1,
    saturate: 1,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
  },
  {
    id: "aden",
    label: "Aden",
    brightness: 1.15,
    contrast: 0.9,
    saturate: 0.85,
    sepia: 0.08,
    grayscale: 0,
    hueRotate: -20,
  },
  {
    id: "clarendon",
    label: "Clarendon",
    brightness: 1.05,
    contrast: 1.24,
    saturate: 1.35,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
  },
  {
    id: "crema",
    label: "Crema",
    brightness: 1.08,
    contrast: 1.15,
    saturate: 0.9,
    sepia: 0.34,
    grayscale: 0,
    hueRotate: -4,
  },
  {
    id: "gingham",
    label: "Gingham",
    brightness: 1.08,
    contrast: 0.92,
    saturate: 0.88,
    sepia: 0.08,
    grayscale: 0,
    hueRotate: -10,
  },
  {
    id: "juno",
    label: "Juno",
    brightness: 1.08,
    contrast: 1.16,
    saturate: 1.48,
    sepia: 0.16,
    grayscale: 0,
    hueRotate: 0,
  },
  {
    id: "lark",
    label: "Lark",
    brightness: 1.13,
    contrast: 0.94,
    saturate: 1.24,
    sepia: 0,
    grayscale: 0,
    hueRotate: 0,
  },
  {
    id: "ludwig",
    label: "Ludwig",
    brightness: 1.05,
    contrast: 1.1,
    saturate: 1.3,
    sepia: 0.14,
    grayscale: 0,
    hueRotate: 0,
  },
  {
    id: "moon",
    label: "Moon",
    brightness: 1.08,
    contrast: 1.16,
    saturate: 1,
    sepia: 0,
    grayscale: 1,
    hueRotate: 0,
  },
  {
    id: "perpetua",
    label: "Perpetua",
    brightness: 1.06,
    contrast: 1.05,
    saturate: 1.14,
    sepia: 0.06,
    grayscale: 0,
    hueRotate: 8,
  },
  {
    id: "reyes",
    label: "Reyes",
    brightness: 1.14,
    contrast: 0.88,
    saturate: 0.78,
    sepia: 0.24,
    grayscale: 0,
    hueRotate: 0,
  },
  {
    id: "slumber",
    label: "Slumber",
    brightness: 0.96,
    contrast: 0.92,
    saturate: 0.72,
    sepia: 0.28,
    grayscale: 0,
    hueRotate: -4,
  },
];

export function getPresetById(filterId: string): ImageLyfeFilterPreset {
  return (
    ImageLyfe_FILTERS.find((f) => f.id === filterId) || ImageLyfe_FILTERS[0]
  );
}

export function hasAnyImageEdits(
  filterId: string,
  filterStrength: number,
  adjustments: ImageAdjustments,
): boolean {
  if (filterId !== "original" && filterStrength > 0) return true;
  return (
    adjustments.brightness !== 0 ||
    adjustments.contrast !== 0 ||
    adjustments.fade !== 0 ||
    adjustments.saturation !== 0 ||
    adjustments.temperature !== 0 ||
    adjustments.vignette !== 0
  );
}

export function buildPresetPreviewCss(preset: ImageLyfeFilterPreset): string {
  return buildFilterCss(preset.id, 100, DEFAULT_ADJUSTMENTS);
}

export function buildFilterCss(
  filterId: string,
  filterStrength: number,
  adjustments: ImageAdjustments,
): string {
  const preset = getPresetById(filterId);
  const t = Math.max(0, Math.min(1, filterStrength / 100));

  const lerp = (neutral: number, target: number) =>
    neutral + (target - neutral) * t;

  let brightness = lerp(1, preset.brightness);
  let contrast = lerp(1, preset.contrast);
  let saturate = lerp(1, preset.saturate);
  let sepia = lerp(0, preset.sepia);
  const grayscale = lerp(0, preset.grayscale);
  let hueRotate = lerp(0, preset.hueRotate);

  brightness *= 1 + adjustments.brightness * 0.005;
  contrast *= 1 + adjustments.contrast * 0.005;
  if (adjustments.fade > 0) {
    contrast *= 1 - adjustments.fade * 0.0022;
    brightness *= 1 + adjustments.fade * 0.0012;
  }
  saturate *= Math.max(0, 1 + adjustments.saturation * 0.0085);

  if (adjustments.temperature > 0) {
    sepia = Math.min(1, sepia + adjustments.temperature * 0.0028);
    hueRotate -= adjustments.temperature * 0.05;
  } else if (adjustments.temperature < 0) {
    hueRotate += Math.abs(adjustments.temperature) * 0.08;
  }

  const parts: string[] = [];
  if (Math.abs(brightness - 1) > 0.002)
    parts.push(`brightness(${brightness.toFixed(3)})`);
  if (Math.abs(contrast - 1) > 0.002)
    parts.push(`contrast(${contrast.toFixed(3)})`);
  if (Math.abs(saturate - 1) > 0.002)
    parts.push(`saturate(${saturate.toFixed(3)})`);
  if (sepia > 0.002) parts.push(`sepia(${sepia.toFixed(3)})`);
  if (grayscale > 0.002) parts.push(`grayscale(${grayscale.toFixed(3)})`);
  if (Math.abs(hueRotate) > 0.1)
    parts.push(`hue-rotate(${hueRotate.toFixed(1)}deg)`);

  return parts.length > 0 ? parts.join(" ") : "none";
}

export function getFadeOverlayColor(fade: number): string | null {
  if (fade <= 0) return null;
  const alpha = Math.min(0.32, fade * 0.003);
  return `rgba(235, 238, 244, ${alpha.toFixed(3)})`;
}

export function getTemperatureOverlayColor(temperature: number): string | null {
  if (temperature === 0) return null;
  const alpha = Math.min(0.28, Math.abs(temperature) * 0.0028);
  return temperature > 0
    ? `rgba(255, 166, 74, ${alpha.toFixed(3)})`
    : `rgba(74, 154, 255, ${alpha.toFixed(3)})`;
}

export function getVignetteBackground(vignette: number): string | null {
  if (vignette <= 0) return null;
  const alpha = Math.min(0.84, vignette * 0.0084);
  return `radial-gradient(circle, rgba(0, 0, 0, 0) 44%, rgba(0, 0, 0, ${alpha.toFixed(
    3,
  )}) 100%)`;
}

export async function renderEditedImage(
  imageSrc: string,
  filterId: string,
  filterStrength: number,
  adjustments: ImageAdjustments,
): Promise<string> {
  if (!hasAnyImageEdits(filterId, filterStrength, adjustments)) {
    return imageSrc;
  }

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.crossOrigin = "anonymous";
    img.src = imageSrc;
  });

  const rawW = image.naturalWidth || image.width;
  const rawH = image.naturalHeight || image.height;
  const scale = Math.min(1, 1440 / Math.max(rawW || 1, rawH || 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(rawW * scale));
  canvas.height = Math.max(1, Math.round(rawH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2d canvas context");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const cssFilter = buildFilterCss(filterId, filterStrength, adjustments);
  ctx.filter = cssFilter;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  ctx.filter = "none";

  const fadeColor = getFadeOverlayColor(adjustments.fade);
  if (fadeColor) {
    ctx.save();
    ctx.fillStyle = fadeColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  const tempColor = getTemperatureOverlayColor(adjustments.temperature);
  if (tempColor) {
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = tempColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  if (adjustments.vignette > 0) {
    ctx.save();
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const outerRadius = Math.hypot(cx, cy);
    const innerRadius = outerRadius * 0.44;
    const alpha = Math.min(0.84, adjustments.vignette * 0.0084);
    const grad = ctx.createRadialGradient(
      cx,
      cy,
      innerRadius,
      cx,
      cy,
      outerRadius,
    );
    grad.addColorStop(0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(1, `rgba(0, 0, 0, ${alpha.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  return canvas.toDataURL("image/jpeg", 0.9);
}
