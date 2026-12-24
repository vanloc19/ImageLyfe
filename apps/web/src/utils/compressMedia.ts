const COMPRESS_MIN_BYTES = 280 * 1024;
const MAX_IMAGE_EDGE = 1600;
const IMAGE_QUALITY = 0.85;

/**
 * Downscales & re-encodes large JPEG/PNG/WebP images before upload so
 * Messenger sends complete much faster while preserving GIF animations & videos untouched.
 */
export async function compressImageIfNeeded(file: File): Promise<File> {
  if (
    typeof window === "undefined" ||
    file.size <= COMPRESS_MIN_BYTES ||
    !/^image\/(jpeg|png|webp)$/i.test(file.type)
  ) {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    const longest = Math.max(width, height);
    const scale = longest > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / longest : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const outputMime =
      file.type === "image/jpeg" ? "image/jpeg" : "image/webp";

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outputMime, IMAGE_QUALITY)
    );

    if (!blob || blob.size >= file.size * 0.92) {
      return file;
    }

    const ext = outputMime === "image/jpeg" ? "jpg" : "webp";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], `${baseName}.${ext}`, {
      type: outputMime,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Không đọc được tệp."));
    reader.readAsDataURL(file);
  });
}

export async function getMediaDimensions(
  file: File,
  objectUrl: string
): Promise<{ width: number; height: number } | null> {
  if (typeof window === "undefined") return null;

  if (file.type.startsWith("image/")) {
    try {
      const bitmap = await createImageBitmap(file);
      const dims = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      if (dims.width > 0 && dims.height > 0) return dims;
    } catch {
      // Fallback to HTMLImageElement
    }
    return new Promise((resolve) => {
      const img = new window.Image();
      const timer = window.setTimeout(() => resolve(null), 300);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve(
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? { width: img.naturalWidth, height: img.naturalHeight }
            : null
        );
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = objectUrl;
    });
  }

  if (file.type.startsWith("video/")) {
    return new Promise((resolve) => {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.muted = true;
      const timer = window.setTimeout(() => {
        video.removeAttribute("src");
        resolve(null);
      }, 350);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const dims =
          video.videoWidth > 0 && video.videoHeight > 0
            ? { width: video.videoWidth, height: video.videoHeight }
            : null;
        video.removeAttribute("src");
        resolve(dims);
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      video.src = objectUrl;
    });
  }

  return null;
}

export function preloadImageUrl(url: string, timeoutMs = 1500): Promise<void> {
  if (typeof window === "undefined" || !url) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new window.Image();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().catch(() => {}).finally(finish);
      } else {
        finish();
      }
    };
    img.onerror = finish;
    img.src = url;
  });
}

export function computeChatMediaBox(
  naturalW?: number,
  naturalH?: number,
  maxW = 200,
  maxH = 220,
  minEdge = 96
): { width: number; height: number } | null {
  if (!naturalW || !naturalH || naturalW <= 0 || naturalH <= 0) return null;
  const ratio = naturalW / naturalH;
  let w = maxW;
  let h = w / ratio;
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  if (w < minEdge && h < minEdge) {
    if (ratio >= 1) {
      w = minEdge;
      h = Math.max(minEdge * 0.65, w / ratio);
    } else {
      h = minEdge;
      w = Math.max(minEdge * 0.65, h * ratio);
    }
  }
  return {
    width: Math.round(Math.min(maxW, Math.max(minEdge * 0.65, w))),
    height: Math.round(Math.min(maxH, Math.max(minEdge * 0.65, h))),
  };
}
