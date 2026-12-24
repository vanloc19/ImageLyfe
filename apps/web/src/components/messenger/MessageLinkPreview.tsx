"use client";

import React, { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import styles from "./MessageLinkPreview.module.scss";

export interface LinkPreviewMetadata {
  ok: true;
  url: string;
  domain: string;
  title: string;
  description: string;
  image: string | null;
  favicon: string;
  siteName: string;
}

type ResolvedImageMode = "banner" | "logo";

const LEGACY_STORAGE_KEY = "ig_link_preview_cache_v1";
const MAX_MEMORY_ENTRIES = 100;

// In-memory LRU caches only (rely on browser HTTP Cache + Vercel edge Cache-Control from /api/link-preview
// so client localStorage never bloats or blocks the main thread).
const previewCache = new Map<string, LinkPreviewMetadata | null>();
const imageModeCache = new Map<string, ResolvedImageMode>();
const inflightRequests = new Map<string, Promise<LinkPreviewMetadata | null>>();
let legacyStorageCleaned = false;

function cleanupLegacyStorageOnce(): void {
  if (legacyStorageCleaned || typeof window === "undefined") return;
  legacyStorageCleaned = true;
  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore private-mode storage errors.
  }
}

function setMemoryCache<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > MAX_MEMORY_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function getCachedPreview(url: string): LinkPreviewMetadata | null | undefined {
  cleanupLegacyStorageOnce();
  if (!previewCache.has(url)) return undefined;
  const value = previewCache.get(url) ?? null;
  // Touch LRU order
  previewCache.delete(url);
  previewCache.set(url, value);
  return value;
}

function getCachedImageMode(url: string): ResolvedImageMode | undefined {
  return imageModeCache.get(url);
}

function saveImageMode(url: string, mode: ResolvedImageMode): void {
  if (imageModeCache.get(url) === mode) return;
  setMemoryCache(imageModeCache, url, mode);
}

async function fetchLinkPreview(url: string): Promise<LinkPreviewMetadata | null> {
  cleanupLegacyStorageOnce();
  if (previewCache.has(url)) {
    return getCachedPreview(url) ?? null;
  }
  const existing = inflightRequests.get(url);
  if (existing) {
    return existing;
  }

  const req = fetch(`/api/link-preview?url=${encodeURIComponent(url)}`, {
    method: "GET",
    cache: "force-cache",
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as Partial<LinkPreviewMetadata>;
      if (!json || !json.ok || !json.domain) return null;
      return json as LinkPreviewMetadata;
    })
    .catch(() => null)
    .then((data) => {
      setMemoryCache(previewCache, url, data);
      inflightRequests.delete(url);
      return data;
    });

  inflightRequests.set(url, req);
  return req;
}

interface MessageLinkPreviewProps {
  url: string;
  isOwn?: boolean;
  compact?: boolean;
}

export default function MessageLinkPreview({
  url,
  isOwn = false,
  compact = false,
}: MessageLinkPreviewProps) {
  const [data, setData] = useState<LinkPreviewMetadata | null | undefined>(() =>
    getCachedPreview(url),
  );
  const [imageMode, setImageMode] = useState<"pending" | ResolvedImageMode>(
    () => getCachedImageMode(url) ?? "pending",
  );
  const [primaryImageError, setPrimaryImageError] = useState(false);
  const [faviconError, setFaviconError] = useState(false);

  useEffect(() => {
    setPrimaryImageError(false);
    setFaviconError(false);

    const cached = getCachedPreview(url);
    const cachedMode = getCachedImageMode(url);
    setImageMode(cachedMode ?? "pending");

    if (cached !== undefined) {
      setData(cached);
      return;
    }

    let cancelled = false;
    setData(undefined);
    void fetchLinkPreview(url).then((result) => {
      if (!cancelled) {
        setData(result);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [url]);

  // Eagerly probe primary image dimensions via Image() (never throttled like display:none)
  // and cache the resolved layout mode in localStorage so re-opens render immediately.
  useEffect(() => {
    const imageUrl = data?.image;
    if (!imageUrl || primaryImageError || imageMode !== "pending") return;

    let cancelled = false;
    const probe = new window.Image();
    probe.decoding = "async";
    probe.onload = () => {
      if (cancelled) return;
      const resolved: ResolvedImageMode =
        probe.naturalWidth > probe.naturalHeight * 1.2 &&
        probe.naturalWidth >= 240
          ? "banner"
          : "logo";
      saveImageMode(url, resolved);
      setImageMode(resolved);
    };
    probe.onerror = () => {
      if (cancelled) return;
      setPrimaryImageError(true);
      saveImageMode(url, "logo");
      setImageMode("logo");
    };
    probe.src = imageUrl;

    return () => {
      cancelled = true;
    };
  }, [url, data?.image, primaryImageError, imageMode]);

  const cardClassName = `${styles.previewCard} ${
    compact ? styles.previewCardCompact : ""
  } ${isOwn ? styles.previewCardOwn : ""}`;

  if (data === undefined) {
    return (
      <div
        aria-hidden="true"
        className={`${cardClassName} ${styles.skeletonCard} ig-skeleton`}
      />
    );
  }

  if (!data) {
    return null;
  }

  const hasValidPrimaryImage = Boolean(data.image) && !primaryImageError;
  const showBanner = hasValidPrimaryImage && imageMode === "banner";
  const logoSrc =
    hasValidPrimaryImage && data.image
      ? data.image
      : !faviconError && data.favicon
        ? data.favicon
        : null;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      data-link-preview="true"
      className={cardClassName}
      onClick={(e) => e.stopPropagation()}
    >
      {showBanner && data.image ? (
        <>
          <div className={styles.bannerWrap}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={data.image}
              alt={data.title || data.domain}
              className={styles.bannerImg}
              decoding="async"
              onError={() => {
                setPrimaryImageError(true);
                saveImageMode(url, "logo");
                setImageMode("logo");
              }}
            />
          </div>
          <div className={styles.metaBody}>
            <div className={styles.domainRow}>
              {!faviconError && data.favicon ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={data.favicon}
                  alt=""
                  aria-hidden="true"
                  className={styles.faviconSmall}
                  decoding="async"
                  onError={() => setFaviconError(true)}
                />
              ) : (
                <Globe size={13} className={styles.logoFallbackIcon} />
              )}
              <span className={styles.domainText}>{data.domain}</span>
            </div>
            {data.title && <span className={styles.titleText}>{data.title}</span>}
            {data.description && (
              <span className={styles.descText}>{data.description}</span>
            )}
          </div>
        </>
      ) : (
        <div className={styles.logoRow}>
          <div className={styles.logoBox}>
            {logoSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoSrc}
                alt={data.title || data.domain}
                className={styles.logoImg}
                decoding="async"
                onError={() => {
                  if (hasValidPrimaryImage && logoSrc === data.image) {
                    setPrimaryImageError(true);
                  } else {
                    setFaviconError(true);
                  }
                }}
              />
            ) : (
              <Globe
                size={compact ? 20 : 22}
                className={styles.logoFallbackIcon}
              />
            )}
          </div>
          <div className={styles.logoMeta}>
            {data.title && <span className={styles.titleText}>{data.title}</span>}
            {data.description && (
              <span className={styles.descText}>{data.description}</span>
            )}
            <span className={styles.domainText}>{data.domain}</span>
          </div>
        </div>
      )}
    </a>
  );
}
