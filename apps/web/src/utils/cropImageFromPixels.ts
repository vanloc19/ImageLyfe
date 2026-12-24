import { Area } from "react-easy-crop";

const MAX_UPLOAD_EDGE = 1440;

export interface CropTransformOptions {
  rotation?: number; // 0, 90, 180, 270
  flipH?: boolean;
}

export async function cropImageFromPixels(
  imageSrc: string,
  pixelCrop: Area,
  options?: CropTransformOptions
): Promise<string> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.crossOrigin = "anonymous";
    img.src = imageSrc;
  });

  const rotation = (((options?.rotation || 0) % 360) + 360) % 360;
  const flipH = Boolean(options?.flipH);

  // If rotated or flipped, first bake the orientation into a clean oriented source canvas
  let source: CanvasImageSource = image;
  if (rotation !== 0 || flipH) {
    const natW = image.naturalWidth || image.width;
    const natH = image.naturalHeight || image.height;
    const swap = rotation === 90 || rotation === 270;
    const orientCanvas = document.createElement("canvas");
    orientCanvas.width = swap ? natH : natW;
    orientCanvas.height = swap ? natW : natH;
    const octx = orientCanvas.getContext("2d");
    if (!octx) throw new Error("No 2d context");
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = "high";
    octx.translate(orientCanvas.width / 2, orientCanvas.height / 2);
    if (flipH) octx.scale(-1, 1);
    if (rotation !== 0) octx.rotate((rotation * Math.PI) / 180);
    octx.drawImage(image, -natW / 2, -natH / 2, natW, natH);
    source = orientCanvas;
  }

  // Cap max edge to 1440px and export high-quality JPEG so uploads are 20-50x faster than raw PNG
  const scale = Math.min(
    1,
    MAX_UPLOAD_EDGE / Math.max(pixelCrop.width || 1, pixelCrop.height || 1)
  );
  const outW = Math.max(1, Math.round(pixelCrop.width * scale));
  const outH = Math.max(1, Math.round(pixelCrop.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2d context");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    source,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    outW,
    outH
  );
  return canvas.toDataURL("image/jpeg", 0.9);
}
